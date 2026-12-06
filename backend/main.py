
import os
import re
import json
import math
import sqlite3

from pathlib import Path
from contextlib import closing
from datetime import date

from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from dotenv import load_dotenv
from google import genai
from pypdf import PdfReader


# ==========================================
# CONFIGURATION
# ==========================================

BASE_DIR = Path(__file__).resolve().parent
DB = BASE_DIR / "second_self.db"

load_dotenv(BASE_DIR / ".env")

API_KEY = os.getenv("GEMINI_API_KEY")

GEMINI_MODEL = "gemini-3.8-flash"
EMBEDDING_MODEL = "gemini-embedding-001"

client = genai.Client(api_key=API_KEY) if API_KEY else None

CHUNK_SIZE = 900
CHUNK_OVERLAP = 150
TOP_RESULTS = 5


# ==========================================
# FASTAPI
# ==========================================

app = FastAPI(title="SECOND SELF API")


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "https://second-self-woad.vercel.app"
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ==========================================
# DATABASE HELPER
# ==========================================

def run(sql, params=()):
    with closing(sqlite3.connect(DB)) as con:
        con.row_factory = sqlite3.Row

        with con:
            cur = con.execute(sql, params)
            return [dict(row) for row in cur.fetchall()], cur.lastrowid


def initialize_database():

    # Original notes table — preserved
    run("""
    CREATE TABLE IF NOT EXISTS notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        created TEXT DEFAULT CURRENT_TIMESTAMP
    )
    """)

    # Original embeddings table — preserved
    run("""
    CREATE TABLE IF NOT EXISTS note_embeddings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        note_id INTEGER NOT NULL,
        chunk_index INTEGER NOT NULL,
        chunk_text TEXT NOT NULL,
        embedding TEXT NOT NULL,
        UNIQUE(note_id, chunk_index)
    )
    """)

    # Additive migration for note type
    columns, _ = run("PRAGMA table_info(notes)")
    column_names = [column["name"] for column in columns]

    if "note_type" not in column_names:
        run("""
        ALTER TABLE notes
        ADD COLUMN note_type TEXT DEFAULT 'note'
        """)

    # Personal collections
    run("""
    CREATE TABLE IF NOT EXISTS collections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        created TEXT DEFAULT CURRENT_TIMESTAMP
    )
    """)

    run("""
    CREATE TABLE IF NOT EXISTS collection_notes (
        collection_id INTEGER NOT NULL,
        note_id INTEGER NOT NULL,
        created TEXT DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (collection_id, note_id)
    )
    """)

    # Daily thoughts
    run("""
    CREATE TABLE IF NOT EXISTS daily_thoughts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        thought_date TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        created TEXT DEFAULT CURRENT_TIMESTAMP
    )
    """)


initialize_database()


# ==========================================
# REQUEST MODELS
# ==========================================

class Note(BaseModel):
    title: str = Field(min_length=1, max_length=250)
    content: str = Field(min_length=1)
    kind: str = "note"


class Question(BaseModel):
    question: str = Field(min_length=1)


class CollectionInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = ""


class ThoughtInput(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1)
    thought_date: str | None = None


class RestoreInput(BaseModel):
    data: dict


# ==========================================
# TEXT CHUNKING
# ==========================================

def split_into_chunks(text):

    text = text.strip()

    if not text:
        return []

    chunks = []
    start = 0

    while start < len(text):

        end = start + CHUNK_SIZE
        chunk = text[start:end].strip()

        if chunk:
            chunks.append(chunk)

        if end >= len(text):
            break

        start = end - CHUNK_OVERLAP

    return chunks


# ==========================================
# GEMINI EMBEDDINGS
# ==========================================

def generate_embeddings(texts, task_type):

    if client is None:
        raise RuntimeError("Gemini API key is missing.")

    response = client.models.embed_content(
        model=EMBEDDING_MODEL,
        contents=texts,
        config={
            "task_type": task_type,
            "output_dimensionality": 768
        }
    )

    if not response.embeddings:
        raise RuntimeError("Gemini returned no embeddings.")

    return [
        embedding.values
        for embedding in response.embeddings
    ]


# ==========================================
# INDEX A NOTE
# ==========================================

def index_note(note_id, title, content):

    chunks = split_into_chunks(content)

    if not chunks:
        return

    texts = [
        f"Document title: {title}\nContent: {chunk}"
        for chunk in chunks
    ]

    for start in range(0, len(texts), 32):

        batch_texts = texts[start:start + 32]

        vectors = generate_embeddings(
            batch_texts,
            "RETRIEVAL_DOCUMENT"
        )

        with closing(sqlite3.connect(DB)) as con:
            with con:

                for i, vector in enumerate(vectors):

                    chunk_index = start + i

                    con.execute("""
                        INSERT OR REPLACE INTO note_embeddings
                        (note_id, chunk_index, chunk_text, embedding)
                        VALUES (?, ?, ?, ?)
                    """, (
                        note_id,
                        chunk_index,
                        chunks[chunk_index],
                        json.dumps(vector)
                    ))


def index_missing_notes():

    notes, _ = run("""
        SELECT id, title, content
        FROM notes
        WHERE id NOT IN (
            SELECT DISTINCT note_id
            FROM note_embeddings
        )
    """)

    for note in notes:
        try:
            index_note(
                note["id"],
                note["title"],
                note["content"]
            )
        except Exception as error:
            print("Indexing error:", error)


# ==========================================
# SIMILARITY
# ==========================================

def cosine_similarity(a, b):

    dot = sum(x * y for x, y in zip(a, b))

    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))

    if norm_a == 0 or norm_b == 0:
        return 0

    return dot / (norm_a * norm_b)


# ==========================================
# KEYWORD SEARCH
# ==========================================

STOP = {
    "a", "an", "the", "is", "are", "was",
    "what", "how", "my", "i", "of", "to",
    "in", "on", "and", "do", "did", "about",
    "me", "tell", "for", "you", "your"
}


def keyword_search(q):

    words = set(re.findall(r"\w+", q.lower())) - STOP

    if not words:
        return []

    notes, _ = run("SELECT * FROM notes")

    results = []

    for note in notes:

        text = (
            note["title"] + " " + note["content"]
        ).lower()

        found = set(re.findall(r"\w+", text))

        matched = words.intersection(found)

        if not matched:
            continue

        results.append({
            "id": note["id"],
            "title": note["title"],
            "snippet": note["content"][:250],
            "score": len(matched),
            "created": note["created"],
            "note_type": note.get("note_type", "note")
        })

    results.sort(
        key=lambda item: item["score"],
        reverse=True
    )

    return results[:TOP_RESULTS]


# ==========================================
# SEMANTIC SEARCH
# ==========================================

def find_notes(q):

    if client is None:
        return keyword_search(q)

    try:

        index_missing_notes()

        query_vector = generate_embeddings(
            [q],
            "RETRIEVAL_QUERY"
        )[0]

        rows, _ = run("""
            SELECT
                e.note_id,
                e.chunk_text,
                e.embedding,
                n.title,
                n.created,
                n.note_type
            FROM note_embeddings e
            JOIN notes n ON n.id = e.note_id
        """)

        scored = {}

        for row in rows:

            stored_vector = json.loads(row["embedding"])

            similarity = cosine_similarity(
                query_vector,
                stored_vector
            )

            note_id = row["note_id"]

            if (
                note_id not in scored
                or similarity > scored[note_id]["score"]
            ):

                scored[note_id] = {
                    "id": note_id,
                    "title": row["title"],
                    "snippet": row["chunk_text"][:300],
                    "score": round(similarity, 4),
                    "created": row["created"],
                    "note_type": row["note_type"]
                }

        results = sorted(
            scored.values(),
            key=lambda item: item["score"],
            reverse=True
        )

        return [
            item for item in results[:TOP_RESULTS]
            if item["score"] >= 0.25
        ]

    except Exception as error:

        print("Semantic search error:", error)
        return keyword_search(q)


# ==========================================
# NOTES
# ==========================================

@app.get("/notes")
def list_notes():

    rows, _ = run("""
        SELECT *
        FROM notes
        ORDER BY id DESC
    """)

    return rows


@app.post("/notes")
def add_note(note: Note):

    title = note.title.strip()
    content = note.content.strip()
    kind = note.kind.strip().lower()

    if not title or not content:
        raise HTTPException(
            status_code=400,
            detail="Title and content cannot be empty."
        )

    if kind not in {"note", "voice", "pdf"}:
        kind = "note"

    _, new_id = run("""
        INSERT INTO notes (title, content, note_type)
        VALUES (?, ?, ?)
    """, (title, content, kind))

    try:
        index_note(new_id, title, content)
    except Exception as error:
        print("Note embedding error:", error)

    return {
        "id": new_id,
        "message": "Saved",
        "note_type": kind
    }


@app.delete("/notes/{note_id}")
def delete_note(note_id: int):

    run(
        "DELETE FROM note_embeddings WHERE note_id = ?",
        (note_id,)
    )

    run(
        "DELETE FROM collection_notes WHERE note_id = ?",
        (note_id,)
    )

    run(
        "DELETE FROM notes WHERE id = ?",
        (note_id,)
    )

    return {"message": "Deleted"}


# ==========================================
# PDF TEXT EXTRACTION
# ==========================================

def extract_pdf_text(file):

    try:
        reader = PdfReader(file)

        text = "\n".join(
            page.extract_text() or ""
            for page in reader.pages
        ).strip()

    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Could not read this PDF."
        )

    if not text:
        raise HTTPException(
            status_code=400,
            detail="No text found. This may be a scanned PDF."
        )

    return text


# ==========================================
# PDF UPLOAD
# ==========================================

@app.post("/upload-pdf")
def upload_pdf(file: UploadFile = File(...)):

    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=400,
            detail="Please upload a PDF file."
        )

    text = extract_pdf_text(file.file)

    _, new_id = run("""
        INSERT INTO notes (title, content, note_type)
        VALUES (?, ?, 'pdf')
    """, (file.filename, text))

    try:
        index_note(new_id, file.filename, text)
    except Exception as error:
        print("PDF embedding error:", error)

    return {
        "id": new_id,
        "message": "PDF saved"
    }


# ==========================================
# PDF SUMMARIZER
# ==========================================

@app.post("/summarize-pdf")
def summarize_pdf(file: UploadFile = File(...)):

    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=400,
            detail="Please upload a PDF file."
        )

    text = extract_pdf_text(file.file)

    if client is None:
        raise HTTPException(
            status_code=503,
            detail="Gemini API key not found. Check your backend .env file."
        )

    # Limit the text sent to the AI
    document_text = text[:50000]

    prompt = f"""
You are the PDF reading assistant inside SECOND SELF.

Summarize the document in clear, student-friendly language.

Include:
1. A short overview
2. The most important points
3. Important terms and their meanings
4. Key takeaways
5. Any important examples mentioned in the document

Do not invent facts that are not in the document.

DOCUMENT:

{document_text}
"""

    try:

        response = client.models.generate_content(
            model=GEMINI_MODEL,
            contents=prompt
        )

        summary = response.text or "No summary was generated."

    except Exception as error:

        print("PDF summary error:", error)

        raise HTTPException(
            status_code=503,
            detail="Could not summarize this PDF. Check the backend terminal."
        )

    return {
        "filename": file.filename,
        "summary": summary
    }


# ==========================================
# SEARCH
# ==========================================

@app.get("/search")
def search(q: str):

    if not q.strip():
        raise HTTPException(
            status_code=400,
            detail="Please enter a search query."
        )

    return find_notes(q)


# ==========================================
# AI MEMORY RECALL
# ==========================================

def answer_from_memories(question):

    if client is None:
        raise HTTPException(
            status_code=503,
            detail="Gemini API key not found. Check your backend .env file."
        )

    hits = find_notes(question)

    if not hits:
        return {
            "answer": "I couldn't find relevant information in your saved memories.",
            "sources": []
        }

    parts = []

    for hit in hits:

        rows, _ = run(
            "SELECT title, content FROM notes WHERE id = ?",
            (hit["id"],)
        )

        if rows:

            note = rows[0]

            parts.append(
                "TITLE: " + note["title"] +
                "\nCONTENT: " + note["content"][:4000]
            )

    context = "\n\n".join(parts)

    prompt = f"""
You are SECOND SELF, a personal knowledge assistant.

Answer using the user's saved information below.

Rules:
1. Give clear and understandable answers.
2. Use saved memories as your source.
3. Do not invent personal information.
4. If the answer is unavailable, say so clearly.
5. Keep the answer relevant.

SAVED INFORMATION:

{context}

USER QUESTION:

{question}
"""

    try:

        response = client.models.generate_content(
            model=GEMINI_MODEL,
            contents=prompt
        )

        answer = response.text or "I couldn't generate an answer."

    except Exception as error:

        print("Gemini error:", error)

        raise HTTPException(
            status_code=503,
            detail="Gemini could not generate a response."
        )

    return {
        "answer": answer,
        "sources": [hit["title"] for hit in hits]
    }


@app.post("/ask")
def ask_gemini(data: Question):
    return answer_from_memories(data.question.strip())


@app.post("/recall")
def recall_memory(data: Question):
    return answer_from_memories(data.question.strip())


# ==========================================
# MEMORY TIMELINE
# ==========================================

@app.get("/timeline")
def memory_timeline():

    notes, _ = run("""
        SELECT
            id,
            title,
            content,
            created,
            note_type,
            'memory' AS entry_type
        FROM notes
        ORDER BY created DESC
    """)

    thoughts, _ = run("""
        SELECT
            id,
            title,
            content,
            created,
            thought_date,
            'thought' AS entry_type
        FROM daily_thoughts
        ORDER BY thought_date DESC
    """)

    entries = notes + thoughts

    entries.sort(
        key=lambda item: (
            item.get("thought_date") or item.get("created") or ""
        ),
        reverse=True
    )

    return entries


# ==========================================
# SMART MEMORY CONNECTIONS
# ==========================================

def keyword_overlap(text_a, text_b):

    words_a = set(re.findall(r"\w+", text_a.lower())) - STOP
    words_b = set(re.findall(r"\w+", text_b.lower())) - STOP

    if not words_a or not words_b:
        return 0

    return len(words_a.intersection(words_b)) / max(
        1,
        len(words_a.union(words_b))
    )


@app.get("/connections")
def memory_connections(q: str = ""):

    notes, _ = run("""
        SELECT id, title, content, created
        FROM notes
        ORDER BY id DESC
    """)

    if len(notes) < 2:
        return []

    embeddings, _ = run("""
        SELECT note_id, embedding
        FROM note_embeddings
    """)

    vectors = {}

    for row in embeddings:

        try:
            vector = json.loads(row["embedding"])
            vectors.setdefault(row["note_id"], []).append(vector)
        except Exception:
            continue

    query_note = None

    if q.strip():
        query_results = find_notes(q)
        if query_results:
            query_note = query_results[0]["id"]

    connections = []

    for i, first in enumerate(notes):

        for second in notes[i + 1:]:

            score = 0.0
            method = "keyword"

            first_vectors = vectors.get(first["id"], [])
            second_vectors = vectors.get(second["id"], [])

            if first_vectors and second_vectors:

                similarities = [
                    cosine_similarity(a, b)
                    for a in first_vectors
                    for b in second_vectors
                ]

                score = max(similarities)
                method = "semantic"

            else:

                score = keyword_overlap(
                    first["title"] + " " + first["content"][:2000],
                    second["title"] + " " + second["content"][:2000]
                )

            if score < 0.18:
                continue

            if query_note and (
                first["id"] != query_note
                and second["id"] != query_note
            ):
                continue

            connections.append({
                "source": {
                    "id": first["id"],
                    "title": first["title"]
                },
                "target": {
                    "id": second["id"],
                    "title": second["title"]
                },
                "score": round(score, 4),
                "method": method
            })

    connections.sort(
        key=lambda item: item["score"],
        reverse=True
    )

    return connections[:50]


# ==========================================
# PERSONAL COLLECTIONS
# ==========================================

@app.get("/collections")
def list_collections():

    collections, _ = run("""
        SELECT *
        FROM collections
        ORDER BY created DESC
    """)

    for collection in collections:

        notes, _ = run("""
            SELECT n.id, n.title, n.created, n.note_type
            FROM notes n
            JOIN collection_notes cn ON cn.note_id = n.id
            WHERE cn.collection_id = ?
            ORDER BY n.created DESC
        """, (collection["id"],))

        collection["notes"] = notes
        collection["note_count"] = len(notes)

    return collections


@app.post("/collections")
def create_collection(data: CollectionInput):

    name = data.name.strip()

    if not name:
        raise HTTPException(
            status_code=400,
            detail="Collection name cannot be empty."
        )

    _, new_id = run("""
        INSERT INTO collections (name, description)
        VALUES (?, ?)
    """, (name, data.description.strip()))

    return {
        "id": new_id,
        "message": "Collection created"
    }


@app.delete("/collections/{collection_id}")
def delete_collection(collection_id: int):

    run(
        "DELETE FROM collection_notes WHERE collection_id = ?",
        (collection_id,)
    )

    run(
        "DELETE FROM collections WHERE id = ?",
        (collection_id,)
    )

    return {"message": "Collection deleted"}


@app.post("/collections/{collection_id}/notes/{note_id}")
def add_note_to_collection(collection_id: int, note_id: int):

    collection, _ = run(
        "SELECT id FROM collections WHERE id = ?",
        (collection_id,)
    )

    note, _ = run(
        "SELECT id FROM notes WHERE id = ?",
        (note_id,)
    )

    if not collection:
        raise HTTPException(
            status_code=404,
            detail="Collection not found."
        )

    if not note:
        raise HTTPException(
            status_code=404,
            detail="Memory not found."
        )

    run("""
        INSERT OR IGNORE INTO collection_notes
        (collection_id, note_id)
        VALUES (?, ?)
    """, (collection_id, note_id))

    return {"message": "Memory added to collection"}


@app.delete("/collections/{collection_id}/notes/{note_id}")
def remove_note_from_collection(collection_id: int, note_id: int):

    run("""
        DELETE FROM collection_notes
        WHERE collection_id = ? AND note_id = ?
    """, (collection_id, note_id))

    return {"message": "Memory removed from collection"}


# ==========================================
# DAILY THOUGHT
# ==========================================

@app.get("/thoughts")
def list_thoughts():

    rows, _ = run("""
        SELECT *
        FROM daily_thoughts
        ORDER BY thought_date DESC
    """)

    return rows


@app.post("/thoughts")
def save_thought(data: ThoughtInput):

    thought_date = data.thought_date or date.today().isoformat()

    try:
        date.fromisoformat(thought_date)
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail="Use a valid date in YYYY-MM-DD format."
        )

    run("""
        INSERT INTO daily_thoughts
        (thought_date, title, content)
        VALUES (?, ?, ?)
        ON CONFLICT(thought_date)
        DO UPDATE SET
            title = excluded.title,
            content = excluded.content
    """, (
        thought_date,
        data.title.strip(),
        data.content.strip()
    ))

    rows, _ = run("""
        SELECT *
        FROM daily_thoughts
        WHERE thought_date = ?
    """, (thought_date,))

    return {
        "message": "Thought saved",
        "thought": rows[0] if rows else None
    }


@app.delete("/thoughts/{thought_id}")
def delete_thought(thought_id: int):

    run(
        "DELETE FROM daily_thoughts WHERE id = ?",
        (thought_id,)
    )

    return {"message": "Thought deleted"}


# ==========================================
# KNOWLEDGE GROWTH DASHBOARD
# ==========================================

@app.get("/dashboard")
def knowledge_dashboard():

    notes, _ = run("SELECT * FROM notes ORDER BY created DESC")
    thoughts, _ = run("SELECT * FROM daily_thoughts")
    collections, _ = run("SELECT * FROM collections")

    pdf_count = sum(
        1 for note in notes
        if note.get("note_type") == "pdf"
        or note["title"].lower().endswith(".pdf")
    )

    voice_count = sum(
        1 for note in notes
        if note.get("note_type") == "voice"
    )

    daily_counts = {}

    for note in notes:
        day = (note.get("created") or "")[:10]
        if day:
            daily_counts[day] = daily_counts.get(day, 0) + 1

    growth = [
        {"date": day, "count": count}
        for day, count in sorted(daily_counts.items())
    ]

    return {
        "memory_count": len(notes),
        "pdf_count": pdf_count,
        "voice_count": voice_count,
        "collection_count": len(collections),
        "thought_count": len(thoughts),
        "growth": growth,
        "recent": notes[:8]
    }


# ==========================================
# EXPORT AND BACKUP
# ==========================================

@app.get("/export")
def export_knowledge():

    notes, _ = run("SELECT * FROM notes ORDER BY id")
    collections, _ = run("SELECT * FROM collections ORDER BY id")
    memberships, _ = run("SELECT * FROM collection_notes")
    thoughts, _ = run("SELECT * FROM daily_thoughts ORDER BY id")

    return {
        "format": "SECOND_SELF_BACKUP",
        "version": 1,
        "notes": notes,
        "collections": collections,
        "collection_notes": memberships,
        "thoughts": thoughts
    }


@app.post("/restore")
def restore_knowledge(data: RestoreInput):

    backup = data.data

    if backup.get("format") != "SECOND_SELF_BACKUP":
        raise HTTPException(
            status_code=400,
            detail="This is not a SECOND SELF backup file."
        )

    imported_notes = {}
    note_count = 0
    collection_count = 0
    thought_count = 0

    # Import notes as new records. Existing notes are never overwritten.
    for item in backup.get("notes", []):

        title = str(item.get("title", "")).strip()
        content = str(item.get("content", "")).strip()
        kind = str(item.get("note_type", "note")).lower()

        if not title or not content:
            continue

        if kind not in {"note", "pdf", "voice"}:
            kind = "note"

        _, new_id = run("""
            INSERT INTO notes (title, content, note_type)
            VALUES (?, ?, ?)
        """, (title, content, kind))

        imported_notes[str(item.get("id"))] = new_id
        note_count += 1

        try:
            index_note(new_id, title, content)
        except Exception as error:
            print("Restored note indexing error:", error)

    # Import collections as new records
    imported_collections = {}

    for item in backup.get("collections", []):

        name = str(item.get("name", "")).strip()

        if not name:
            continue

        _, new_id = run("""
            INSERT INTO collections (name, description)
            VALUES (?, ?)
        """, (
            name,
            str(item.get("description", ""))
        ))

        imported_collections[str(item.get("id"))] = new_id
        collection_count += 1

    # Restore collection membership using the new IDs
    for item in backup.get("collection_notes", []):

        old_collection_id = str(item.get("collection_id"))
        old_note_id = str(item.get("note_id"))

        new_collection_id = imported_collections.get(old_collection_id)
        new_note_id = imported_notes.get(old_note_id)

        if new_collection_id and new_note_id:
            run("""
                INSERT OR IGNORE INTO collection_notes
                (collection_id, note_id)
                VALUES (?, ?)
            """, (new_collection_id, new_note_id))

    # Restore daily thoughts
    for item in backup.get("thoughts", []):

        title = str(item.get("title", "")).strip()
        content = str(item.get("content", "")).strip()
        thought_date = str(item.get("thought_date", "")).strip()

        if not title or not content or not thought_date:
            continue

        try:
            date.fromisoformat(thought_date)
        except ValueError:
            continue

        # Do not overwrite a thought already saved for that date.
        existing, _ = run("""
            SELECT id FROM daily_thoughts
            WHERE thought_date = ?
        """, (thought_date,))

        if existing:
            continue

        run("""
            INSERT INTO daily_thoughts
            (thought_date, title, content)
            VALUES (?, ?, ?)
        """, (thought_date, title, content))

        thought_count += 1

    return {
        "message": "Backup restored. Existing memories were preserved.",
        "notes_imported": note_count,
        "collections_imported": collection_count,
        "thoughts_imported": thought_count
    }


# ==========================================
# ROOT
# ==========================================

@app.get("/")
def home():

    return {
        "message": "SECOND SELF backend is running!",
        "features": [
            "Memory Timeline",
            "Smart Memory Connections",
            "Personal Collections",
            "AI Memory Recall",
            "Knowledge Growth Dashboard",
            "AI PDF Summarizer",
            "Daily Thought",
            "Export and Backup"
        ]
    }
