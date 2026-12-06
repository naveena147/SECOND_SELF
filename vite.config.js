import { defineConfig } from "vite";

export default defineConfig({
  root: "frontend",
  server: {
    host: true
  },
  build: {
    outDir: "../dist",
    emptyOutDir: true
  }
});