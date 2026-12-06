import * as THREE from "three";

/* ================= SETUP ================= */

const canvas = document.getElementById("space");

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: "high-performance"
});

renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);

const camera = new THREE.PerspectiveCamera(
  65,
  window.innerWidth / window.innerHeight,
  0.1,
  1000
);

const homeScene = new THREE.Scene();
const tunnelScene = new THREE.Scene();
const worldScene = new THREE.Scene();

homeScene.background = new THREE.Color(0x03010a);
tunnelScene.background = new THREE.Color(0x02000a);
worldScene.background = new THREE.Color(0x010a14);


/* ================= HELPERS ================= */

function makeGlowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;

  const g = c.getContext("2d");
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);

  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,255,255,0.7)");
  grad.addColorStop(1, "rgba(255,255,255,0)");

  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);

  return new THREE.CanvasTexture(c);
}

const glowTexture = makeGlowTexture();

function makePoints(positions, color, size) {
  const geo = new THREE.BufferGeometry();

  geo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3)
  );

  const mat = new THREE.PointsMaterial({
    color,
    size,
    map: glowTexture,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  return new THREE.Points(geo, mat);
}

function makeStars(count, spread) {
  const p = [];

  for (let i = 0; i < count * 3; i++) {
    p.push((Math.random() - 0.5) * spread);
  }

  return makePoints(p, 0xbfcaff, 0.35);
}

function makeGlow(color, size, opacity = 1) {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color,
      opacity,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );

  sprite.scale.set(size, size, 1);
  return sprite;
}

const smooth = (t) => t * t * (3 - 2 * t);
const clamp = (t) => Math.min(Math.max(t, 0), 1);


/* ==================================================
   SCENE 1: DIMENSIONAL GATEWAY
================================================== */

const homeStars = makeStars(1500, 160);
homeScene.add(homeStars);

const portal = new THREE.Group();
homeScene.add(portal);

const portalUniforms = {
  time: { value: 0 },
  power: { value: 0 }
};

const swirl = new THREE.Mesh(
  new THREE.CircleGeometry(2.6, 128),

  new THREE.ShaderMaterial({
    uniforms: portalUniforms,
    transparent: true,
    depthWrite: false,

    vertexShader: `
      varying vec2 vUv;

      void main() {
        vUv = uv;
        gl_Position = projectionMatrix *
          modelViewMatrix * vec4(position, 1.0);
      }
    `,

    fragmentShader: `
      uniform float time;
      uniform float power;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;

        float r = length(p);
        float a = atan(p.y, p.x);

        float spiral1 = sin(a * 5.0 + r * 16.0 - time * 2.0);
        float spiral2 = sin(a * 9.0 - r * 22.0 + time * 3.0);
        float waves = sin(r * 35.0 - time * 4.0);

        float energy = spiral1 * 0.45 +
                       spiral2 * 0.25 +
                       waves * 0.15;

        energy = smoothstep(-0.45, 0.65, energy);

        vec3 purple = vec3(0.12, 0.015, 0.4);
        vec3 violet = vec3(0.55, 0.18, 1.0);
        vec3 cyan = vec3(0.1, 0.65, 1.0);

        vec3 col = mix(purple, violet, energy);
        col = mix(col, cyan, pow(r, 3.0) * 0.65);

        float centre = 1.0 - smoothstep(0.0, 0.55, r);
        col += vec3(0.35, 0.2, 0.8) * centre;

        float edgeGlow = exp(-pow((r - 0.88) * 12.0, 2.0));
        col += vec3(0.4, 0.65, 1.0) * edgeGlow * 0.9;

        col *= 1.0 + power * 1.2;

        float alpha = 1.0 - smoothstep(0.82, 1.0, r);

        gl_FragColor = vec4(col, alpha);
      }
    `
  })
);

portal.add(swirl);

const outerGlow = makeGlow(0x672bff, 12, 0.28);
outerGlow.position.z = -0.2;
portal.add(outerGlow);

const innerGlow = makeGlow(0x9b55ff, 5, 0.25);
innerGlow.position.z = 0.15;
portal.add(innerGlow);


// PORTAL RINGS

const rings = [];

const ringSettings = [
  [2.72, 0.045, 0x9d6bff, 1],
  [2.95, 0.025, 0x55caff, -1],
  [3.22, 0.035, 0xd08bff, 1],
  [3.48, 0.018, 0x6c8dff, -1],
  [3.75, 0.025, 0xa56cff, 1],
  [4.05, 0.015, 0x42dfff, -1]
];

ringSettings.forEach(([radius, thickness, color, direction], i) => {
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(
      radius,
      thickness,
      10,
      160,
      i % 2 === 0 ? Math.PI * 2 : Math.PI * 1.7
    ),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending
    })
  );

  ring.rotation.x = i * 0.13;
  ring.rotation.y = i * 0.08;
  ring.userData.direction = direction;
  ring.userData.speed = 0.15 + i * 0.07;

  portal.add(ring);
  rings.push(ring);
});


// ORBITING ENERGY POINTS

const orbitPoints = [];

for (let i = 0; i < 12; i++) {
  const point = makeGlow(
    i % 2 === 0 ? 0x75dfff : 0xc58aff,
    0.35 + Math.random() * 0.2,
    0.9
  );

  point.userData.angle = (i / 12) * Math.PI * 2;
  point.userData.radius = 3.1 + Math.random() * 0.8;
  point.userData.speed = 0.2 + Math.random() * 0.25;

  portal.add(point);
  orbitPoints.push(point);
}


// PORTAL PARTICLES

const SPARKS = 500;

const sparkData = Array.from({ length: SPARKS }, () => ({
  angle: Math.random() * Math.PI * 2,
  radius: 2.7 + Math.random() * 4.5,
  z: (Math.random() - 0.5) * 2,
  speed: 0.3 + Math.random() * 0.8
}));

const sparks = makePoints(
  new Array(SPARKS * 3).fill(0),
  0xc4a5ff,
  0.16
);

sparks.frustumCulled = false;
portal.add(sparks);


function updateSparks(dt, power) {
  const pos = sparks.geometry.attributes.position;

  sparkData.forEach((s, i) => {
    s.angle += dt * (0.4 + power * 3) * s.speed;
    s.radius -= dt * (0.3 + power * 4) * s.speed;

    if (s.radius < 2.4) {
      s.radius = 6.5 + Math.random() * 1.5;
      s.angle = Math.random() * Math.PI * 2;
    }

    pos.setXYZ(
      i,
      Math.cos(s.angle) * s.radius,
      Math.sin(s.angle) * s.radius,
      s.z
    );
  });

  pos.needsUpdate = true;
}


function updateOrbitPoints(time) {
  orbitPoints.forEach((point, i) => {
    const angle = point.userData.angle + time * point.userData.speed;

    point.position.set(
      Math.cos(angle) * point.userData.radius,
      Math.sin(angle) * point.userData.radius,
      Math.sin(angle * 2) * 0.35
    );

    const pulse = 0.8 + Math.sin(time * 3 + i) * 0.2;
    point.scale.setScalar(pulse);
  });
}


/* ==================================================
   HOME: HALL OF LIGHT
================================================== */

homeScene.background = new THREE.Color(0x05021a);
homeScene.fog = new THREE.FogExp2(0x0a0420, 0.018);
homeStars.renderOrder = -3;

const FLOOR_Y = -4.5;
const PILLAR_H = 70;
const NEON = [0xff4fd8, 0xa56bff, 0x4fd2ff, 0xb77bff, 0xff7ab8, 0x6f8bff];
const rand = (a, b) => a + Math.random() * (b - a);

const hall = new THREE.Group();
homeScene.add(hall);

// glossy floor (draws after the mirrored pillars, before the real ones)
const hallFloor = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200),
  new THREE.MeshBasicMaterial({
    color: 0x140836,
    transparent: true,
    opacity: 0.88,
    depthWrite: false
  })
);

hallFloor.rotation.x = -Math.PI / 2;
hallFloor.position.set(0, FLOOR_Y, -50);
hallFloor.renderOrder = -1;
hall.add(hallFloor);

const floorGlow = makeGlow(0x7a3cff, 40, 0.35);
floorGlow.position.set(0, FLOOR_Y + 0.2, -6);
hall.add(floorGlow);


// GLASS PILLARS WITH FALLING LIGHT

const pillars = [];

function addPillar(x, z, radius, withMirror) {
  const color = NEON[Math.floor(Math.random() * NEON.length)];
  const topY = FLOOR_Y + PILLAR_H;

  const glassGeo = new THREE.CylinderGeometry(radius, radius, PILLAR_H, 18, 1, true);

  const glassMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.13,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false
  });

  const glass = new THREE.Mesh(glassGeo, glassMat);
  glass.position.set(x, FLOOR_Y + PILLAR_H / 2, z);

  // thin vertical light fibres
  const fibreData = [];

  for (let i = 0; i < 40; i++) {
    const a = Math.random() * Math.PI * 2;
    const y0 = rand(FLOOR_Y, topY - 10);
    const y1 = Math.min(y0 + rand(8, 30), topY);
    const px = Math.cos(a) * radius * 1.02;
    const pz = Math.sin(a) * radius * 1.02;

    fibreData.push(px, y0, pz, px, y1, pz);
  }

  const fibreGeo = new THREE.BufferGeometry();

  fibreGeo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(fibreData, 3)
  );

  const fibreMat = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity: 0.4,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  const fibres = new THREE.LineSegments(fibreGeo, fibreMat);
  fibres.position.set(x, 0, z);
  fibres.frustumCulled = false;

  // glowing dots that fall down the glass
  const COUNT = 100;

  const data = Array.from({ length: COUNT }, () => ({
    a: rand(0, Math.PI * 2),
    y: rand(FLOOR_Y, topY),
    v: rand(1.5, 5)
  }));

  const dotGeo = new THREE.BufferGeometry();

  dotGeo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3)
  );

  const dotMat = new THREE.PointsMaterial({
    color,
    size: 0.2,
    map: glowTexture,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  const dots = new THREE.Points(dotGeo, dotMat);
  dots.position.set(x, 0, z);
  dots.frustumCulled = false;

  // glowing ring on the floor
  const base = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.9, radius * 1.5, 40),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );

  base.rotation.x = -Math.PI / 2;
  base.position.set(x, FLOOR_Y + 0.03, z);

  hall.add(glass, fibres, dots, base);

  // reflection in the floor
  if (withMirror) {
    const mirror = new THREE.Group();

    mirror.position.y = 2 * FLOOR_Y;
    mirror.scale.y = -1;

    const mGlassMat = glassMat.clone();
    mGlassMat.opacity = 0.07;

    const mFibreMat = fibreMat.clone();
    mFibreMat.opacity = 0.2;

    const mDotMat = dotMat.clone();
    mDotMat.opacity = 0.35;

    const mGlass = new THREE.Mesh(glassGeo, mGlassMat);
    mGlass.position.copy(glass.position);

    const mFibres = new THREE.LineSegments(fibreGeo, mFibreMat);
    mFibres.position.copy(fibres.position);
    mFibres.frustumCulled = false;

    const mDots = new THREE.Points(dotGeo, mDotMat);
    mDots.position.copy(dots.position);
    mDots.frustumCulled = false;

    [mGlass, mFibres, mDots].forEach((m) => {
      m.renderOrder = -2;
      mirror.add(m);
    });

    hall.add(mirror);
  }

  pillars.push({ data, geo: dotGeo, radius: radius * 1.02 });
}

// two rows leading towards the portal
for (let r = 0; r < 8; r++) {
  const z = 3 - r * 5;

  [-1, 1].forEach((side) => {
    addPillar(
      side * (6.5 + (r % 2) * 2.2 + Math.random() * 1.5),
      z - Math.random() * 1.5,
      rand(0.7, 1.35),
      z > -22
    );
  });
}

// wider outer columns
for (let r = 0; r < 4; r++) {
  [-1, 1].forEach((side) => {
    addPillar(
      side * rand(15, 22),
      -r * 8 - rand(0, 3),
      rand(1, 1.8),
      r < 2
    );
  });
}

// far columns behind the portal
for (let k = 0; k < 4; k++) {
  addPillar(rand(-4, 4), rand(-48, -38), rand(0.8, 1.4), false);
}


// FLOATING GLOW ORBS

const ORB_COLORS = [0xff5fd0, 0xa56bff, 0xff9a5c, 0x6f8bff, 0xd35bff];
const orbs = [];

for (let i = 0; i < 14; i++) {
  let x;
  let z;

  do {
    x = rand(-17, 17);
    z = rand(-34, 4);
  } while (Math.abs(x) < 5.2 && z > -12);

  const radius = rand(0.5, 2.0);
  const color = ORB_COLORS[i % ORB_COLORS.length];

  const orb = new THREE.Group();
  orb.position.set(x, rand(-1.5, 9), z);

  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 20, 14),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );

  // dots spread evenly over the sphere
  const surface = [];
  const N = 100;

  for (let k = 0; k < N; k++) {
    const yy = 1 - (k / (N - 1)) * 2;
    const rr = Math.sqrt(1 - yy * yy);
    const a = k * 2.39996;

    surface.push(
      Math.cos(a) * rr * radius,
      yy * radius,
      Math.sin(a) * rr * radius
    );
  }

  const dotColor = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.6);
  const orbDots = makePoints(surface, dotColor, 0.13 + radius * 0.04);

  const halo = makeGlow(color, radius * 3.5, 0.35);

  const thread = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, radius, 0),
      new THREE.Vector3(0, 60, 0)
    ]),
    new THREE.LineBasicMaterial({
      color: 0xcfa8ff,
      transparent: true,
      opacity: 0.25
    })
  );

  orb.add(shell, orbDots, halo, thread);

  orb.userData = {
    baseY: orb.position.y,
    phase: rand(0, 6),
    dots: orbDots
  };

  hall.add(orb);
  orbs.push(orb);
}


// SPARKLING CEILING

const DUST = 1400;
const dustPos = new Float32Array(DUST * 3);
const dustCol = new Float32Array(DUST * 3);
const tint = new THREE.Color();

for (let i = 0; i < DUST; i++) {
  dustPos.set([rand(-40, 40), rand(2, 40), rand(-60, 8)], i * 3);

  tint.setHex(NEON[i % NEON.length]).lerp(new THREE.Color(0xffffff), 0.35);
  dustCol.set([tint.r, tint.g, tint.b], i * 3);
}

const dustGeo = new THREE.BufferGeometry();

dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
dustGeo.setAttribute("color", new THREE.BufferAttribute(dustCol, 3));

const dust = new THREE.Points(
  dustGeo,
  new THREE.PointsMaterial({
    size: 0.22,
    map: glowTexture,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  })
);

hall.add(dust);


// ANIMATE THE HALL

function updateHall(dt, t) {
  pillars.forEach((p) => {
    const pos = p.geo.attributes.position;

    p.data.forEach((d, i) => {
      d.y -= d.v * dt;

      if (d.y < FLOOR_Y) {
        d.y = FLOOR_Y + PILLAR_H;
      }

      pos.setXYZ(
        i,
        Math.cos(d.a) * p.radius,
        d.y,
        Math.sin(d.a) * p.radius
      );
    });

    pos.needsUpdate = true;
  });

  orbs.forEach((orb) => {
    const u = orb.userData;

    orb.position.y = u.baseY + Math.sin(t * 0.6 + u.phase) * 0.45;
    u.dots.rotation.y += dt * 0.15;
  });

  dust.rotation.y = t * 0.01;
}


/* ==================================================
   SCENE 2: BEYOND THE VEIL
================================================== */

const veilGroup = new THREE.Group();
tunnelScene.add(veilGroup);

const veilStars = makeStars(1800, 100);
veilStars.position.z = -55;
tunnelScene.add(veilStars);

const veilGlow = makeGlow(0x6b36ff, 22, 0.4);
veilGlow.position.set(0, 0, -65);
tunnelScene.add(veilGlow);


// DIMENSIONAL GATEWAYS

const veilRings = [];

const veilRingColors = [
  0x9c65ff,
  0x53cfff,
  0xc38bff,
  0x6b9fff,
  0xffffff,
  0x7a4bff
];

for (let i = 0; i < 9; i++) {
  const radius = 3.2 + (i % 3) * 0.7;

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(
      radius,
      0.025 + Math.random() * 0.025,
      8,
      100
    ),
    new THREE.MeshBasicMaterial({
      color: veilRingColors[i % veilRingColors.length],
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending
    })
  );

  ring.position.z = -i * 8 - 5;
  ring.rotation.set(
    Math.random() * 0.8,
    Math.random() * 0.8,
    Math.random() * Math.PI
  );

  ring.userData.speed = (0.2 + Math.random() * 0.5) *
    (i % 2 === 0 ? 1 : -1);

  ring.userData.baseZ = ring.position.z;

  veilGroup.add(ring);
  veilRings.push(ring);
}


// FLOATING SHARDS

const shards = [];

const shardGeometry = new THREE.TetrahedronGeometry(0.45, 0);

for (let i = 0; i < 90; i++) {
  const material = new THREE.MeshBasicMaterial({
    color: i % 3 === 0 ? 0x9e7aff : 0x65dfff,
    wireframe: Math.random() > 0.45,
    transparent: true,
    opacity: 0.5 + Math.random() * 0.4
  });

  const shard = new THREE.Mesh(shardGeometry, material);

  const angle = Math.random() * Math.PI * 2;
  const radius = 3 + Math.random() * 12;

  shard.position.set(
    Math.cos(angle) * radius,
    Math.sin(angle) * radius,
    -Math.random() * 85
  );

  shard.rotation.set(
    Math.random() * Math.PI,
    Math.random() * Math.PI,
    Math.random() * Math.PI
  );

  const size = 0.35 + Math.random() * 1.4;
  shard.scale.setScalar(size);

  shard.userData = {
    speed: 10 + Math.random() * 22,
    spinX: (Math.random() - 0.5) * 2,
    spinY: (Math.random() - 0.5) * 2,
    spinZ: (Math.random() - 0.5) * 2,
    angle,
    radius
  };

  veilGroup.add(shard);
  shards.push(shard);
}


// DIMENSIONAL PARTICLES

const VEIL_PARTICLES = 1000;

const veilParticleData = Array.from(
  { length: VEIL_PARTICLES },
  () => ({
    angle: Math.random() * Math.PI * 2,
    radius: 2 + Math.random() * 13,
    z: -Math.random() * 100,
    speed: 12 + Math.random() * 35
  })
);

const veilParticlePositions = new Float32Array(VEIL_PARTICLES * 3);

const veilParticles = makePoints(
  veilParticlePositions,
  0xb6a0ff,
  0.2
);

veilParticles.frustumCulled = false;
veilGroup.add(veilParticles);


// ENERGY WAVES

const energyWaves = [];

for (let i = 0; i < 5; i++) {
  const wave = new THREE.Mesh(
    new THREE.TorusGeometry(2.5, 0.035, 8, 100),
    new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? 0x8d5cff : 0x59dfff,
      transparent: true,
      opacity: 0.6,
      blending: THREE.AdditiveBlending
    })
  );

  wave.position.z = -12 - i * 15;
  wave.userData.baseZ = wave.position.z;

  veilGroup.add(wave);
  energyWaves.push(wave);
}


// GRAVITY CORE

const gravityCore = new THREE.Group();
gravityCore.position.z = -75;
veilGroup.add(gravityCore);

const gravitySphere = new THREE.Mesh(
  new THREE.SphereGeometry(1.5, 32, 32),
  new THREE.MeshBasicMaterial({
    color: 0x080016
  })
);

gravityCore.add(gravitySphere);

const gravityHalo = makeGlow(0x9a56ff, 16, 0.8);
gravityCore.add(gravityHalo);

const gravityRing = new THREE.Mesh(
  new THREE.TorusGeometry(2.2, 0.055, 8, 100),
  new THREE.MeshBasicMaterial({
    color: 0x8c67ff,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending
  })
);

gravityRing.rotation.x = 0.8;
gravityCore.add(gravityRing);


// RESET VEIL

function resetVeil() {
  veilRings.forEach((ring) => {
    ring.position.z = ring.userData.baseZ;
    ring.rotation.z = Math.random() * Math.PI * 2;
  });

  shards.forEach((shard) => {
    const angle = Math.random() * Math.PI * 2;
    const radius = 3 + Math.random() * 12;

    shard.position.set(
      Math.cos(angle) * radius,
      Math.sin(angle) * radius,
      -Math.random() * 85
    );

    shard.userData.angle = angle;
    shard.userData.radius = radius;
  });

  energyWaves.forEach((wave) => {
    wave.position.z = wave.userData.baseZ;
    wave.scale.setScalar(1);
  });

  veilParticleData.forEach((p) => {
    p.angle = Math.random() * Math.PI * 2;
    p.radius = 2 + Math.random() * 13;
    p.z = -Math.random() * 100;
  });

  veilGroup.position.set(0, 0, 0);
  veilGroup.rotation.set(0, 0, 0);
}


// UPDATE VEIL

function updateVeil(dt, elapsed, direction = 1) {
  const intensity = direction === 1
    ? clamp(elapsed / 4.5)
    : 1 - clamp(elapsed / 3.1);

  veilRings.forEach((ring, i) => {
    ring.rotation.z += dt * ring.userData.speed *
      (1 + intensity * 2);

    ring.rotation.x += dt * 0.12;
    ring.rotation.y += dt * 0.08;

    ring.position.z += dt * (direction === 1 ? 13 : -13);

    if (direction === 1 && ring.position.z > 5) {
      ring.position.z = -65 - Math.random() * 20;
    }

    if (direction === -1 && ring.position.z < -85) {
      ring.position.z = 5 + Math.random() * 15;
    }

    const scale = 1 + Math.sin(elapsed * 2 + i) * 0.08;
    ring.scale.setScalar(scale);
  });

  shards.forEach((shard) => {
    shard.position.z += dt * shard.userData.speed * direction;

    shard.rotation.x += dt * shard.userData.spinX;
    shard.rotation.y += dt * shard.userData.spinY;
    shard.rotation.z += dt * shard.userData.spinZ;

    const pull = intensity * 0.35;

    shard.position.x +=
      -shard.position.x * pull * dt * 0.8;

    shard.position.y +=
      -shard.position.y * pull * dt * 0.8;

    if (direction === 1 && shard.position.z > 5) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 4 + Math.random() * 12;

      shard.position.set(
        Math.cos(angle) * radius,
        Math.sin(angle) * radius,
        -75 - Math.random() * 20
      );
    }

    if (direction === -1 && shard.position.z < -85) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 4 + Math.random() * 12;

      shard.position.set(
        Math.cos(angle) * radius,
        Math.sin(angle) * radius,
        5 + Math.random() * 20
      );
    }
  });

  const positions = veilParticles.geometry.attributes.position;

  veilParticleData.forEach((p, i) => {
    p.z += dt * p.speed * direction;

    const bend = intensity * 0.6;
    const radius = p.radius * (1 - bend * 0.3);

    const x = Math.cos(p.angle + elapsed * 0.3) * radius;
    const y = Math.sin(p.angle + elapsed * 0.3) * radius;

    positions.setXYZ(i, x, y, p.z);

    if (direction === 1 && p.z > 5) {
      p.z = -95 - Math.random() * 15;
    }

    if (direction === -1 && p.z < -100) {
      p.z = 5 + Math.random() * 15;
    }
  });

  positions.needsUpdate = true;

  energyWaves.forEach((wave, i) => {
    wave.rotation.z += dt * (0.5 + i * 0.12);
    wave.position.z += dt * 12 * direction;

    const waveScale =
      1 + Math.sin(elapsed * 2 + i) * 0.2 + intensity * 0.4;

    wave.scale.setScalar(waveScale);

    if (direction === 1 && wave.position.z > 5) {
      wave.position.z = -75 - Math.random() * 20;
    }

    if (direction === -1 && wave.position.z < -85) {
      wave.position.z = 5 + Math.random() * 20;
    }
  });

  gravityRing.rotation.z += dt * 0.8;
  gravityRing.rotation.x += dt * 0.3;

  gravityHalo.material.opacity =
    0.4 + Math.sin(elapsed * 4) * 0.15 + intensity * 0.3;

  gravityCore.scale.setScalar(
    1 + Math.sin(elapsed * 2) * 0.08 + intensity * 0.3
  );

  veilGroup.rotation.z = Math.sin(elapsed * 0.7) * 0.08;
  veilGroup.rotation.x = Math.cos(elapsed * 0.5) * 0.05;
}


/* ==================================================
   SCENE 3: KNOWLEDGE UNIVERSE
================================================== */

worldScene.add(makeStars(1200, 200));

const universe = new THREE.Group();
worldScene.add(universe);


// GALAXY FLOOR

const galaxyPos = [];

for (let i = 0; i < 4000; i++) {
  const r = Math.pow(Math.random(), 0.7) * 16;

  const a =
    (i % 3) * ((Math.PI * 2) / 3) +
    r * 0.45 +
    (Math.random() - 0.5) * 0.6;

  galaxyPos.push(
    Math.cos(a) * r,
    -4 + (Math.random() - 0.5) * 0.8,
    Math.sin(a) * r
  );
}

const galaxy = makePoints(galaxyPos, 0x2fb8e6, 0.12);
universe.add(galaxy);


// GLOWING CORE

const core = new THREE.Mesh(
  new THREE.IcosahedronGeometry(1, 1),
  new THREE.MeshBasicMaterial({
    color: 0x67e8f9,
    wireframe: true
  })
);

universe.add(core, makeGlow(0x22d3ee, 5, 0.6));


function makeLabel(text) {
  const c = document.createElement("canvas");

  c.width = 512;
  c.height = 96;

  const g = c.getContext("2d");

  g.font = "40px Segoe UI, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.shadowColor = "#000";
  g.shadowBlur = 10;
  g.fillStyle = "#e6fbff";
  g.fillText(text, 256, 48);

  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(c),
      transparent: true,
      depthWrite: false
    })
  );

  sprite.scale.set(3.2, 0.6, 1);
  return sprite;
}


// SAMPLE KNOWLEDGE NODES

const topics = [
  "Python",
  "Maths",
  "English",
  "AI",
  "JavaScript",
  "Algorithms",
  "Ideas",
  "Voice Notes",
  "PDFs",
  "Web Links",
  "Databases",
  "Three.js"
];

const nodes = topics.map((name, i) => {
  const y = 1 - (i / (topics.length - 1)) * 2;
  const r = Math.sqrt(1 - y * y);
  const a = i * 2.39996;

  const node = makeGlow(
    i % 2 ? 0xa78bfa : 0x67e8f9,
    1.1
  );

  node.position.set(
    Math.cos(a) * r * 7,
    y * 3.5,
    Math.sin(a) * r * 7
  );

  node.userData.name = name;

  const label = makeLabel(name);

  label.position.copy(node.position).add(
    new THREE.Vector3(0, -0.8, 0)
  );

  universe.add(node, label);

  return node;
});


// CONNECTIONS AND LIGHT PULSES

const links = [];

nodes.forEach((node, i) => {
  [
    nodes[(i + 1) % nodes.length],
    nodes[(i + 5) % nodes.length]
  ].forEach((other) => {
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        node.position,
        other.position
      ]),
      new THREE.LineBasicMaterial({
        color: 0x4fa8ff,
        transparent: true,
        opacity: 0.22
      })
    );

    const pulse = makeGlow(0xffffff, 0.25);

    universe.add(line, pulse);

    links.push({
      line,
      pulse,
      a: node,
      b: other,
      offset: Math.random()
    });
  });
});


/* ==================================================
   STATE AND TRANSITIONS
================================================== */

let state = "home";
let stateStart = performance.now();

const home = document.getElementById("home");
const world = document.getElementById("world");
const flash = document.getElementById("flash");
const travelText = document.getElementById("travelText");
const panel = document.getElementById("panel");

if (travelText) {
  travelText.textContent = "BEYOND THE VEIL";
}

function setState(next) {
  state = next;
  stateStart = performance.now();
}

document.getElementById("enterBtn").addEventListener("click", () => {
  if (state !== "home") return;

  home.classList.remove("active");
  travelText.classList.add("show");

  resetVeil();
  setState("charging");
});

document.getElementById("returnBtn").addEventListener("click", () => {
  if (state !== "world") return;

  world.classList.remove("active");
  panel.classList.remove("open");

  travelText.classList.add("show");

  resetVeil();
  setState("leaving");
});


/* ==================================================
   PANELS
================================================== */

function openPanel(title, text) {
  document.getElementById("panelTitle").textContent = title;
  document.getElementById("panelText").textContent = text;

  panel.classList.add("open");
}

const panelInfo = {
  gallery: [
    "Cosmic Memory Museum",
    "Explore your memories through a living constellation of knowledge."
  ],

  "knowledge-gallery": [
    "Knowledge Gallery",
    "Explore, organize and revisit everything you have saved."
  ],

  memories: [
    "Your Memories",
    "Your notes, PDFs, links and voice recordings will live here."
  ],

  galaxy: [
    "Knowledge Galaxy",
    "Each light is a concept. Click one to see its connections."
  ],

  mind: [
    "Ask Your Mind",
    "Ask questions about your saved knowledge."
  ],

  search: [
    "Explore Your Memories",
    "Search your saved knowledge using natural language."
  ]
};


/* ==================================================
   BACKEND CONNECTION
================================================== */

const API = "https://second-self-1-5z5i.onrender.com";


/* ==================================================
   COSMIC MEMORY MUSEUM
================================================== */

const galleryBox = document.getElementById("galleryBox");
const galleryGrid = document.getElementById("galleryGrid");
const galleryCount = document.getElementById("galleryCount");
const galleryStatus = document.getElementById("galleryStatus");
const refreshGallery = document.getElementById("refreshGallery");

async function loadGallery() {
  galleryStatus.textContent = "Discovering your memories...";
  galleryGrid.replaceChildren();

  if (refreshGallery) refreshGallery.disabled = true;

  try {
    const response = await fetch(API + "/notes");

    if (!response.ok) {
      throw new Error("Could not load saved memories.");
    }

    const notes = await response.json();

    galleryCount.textContent = notes.length;

    if (!notes.length) {
      galleryStatus.textContent = "";

      const empty = document.createElement("div");
      empty.className = "gallery-empty";
      empty.textContent =
        "Your museum is waiting for its first memory. Save a note or upload a PDF to begin.";

      galleryGrid.appendChild(empty);
      return;
    }

    notes.forEach((note, index) => {
      const card = document.createElement("article");
      card.className = "memory-card";
      card.tabIndex = 0;
      card.setAttribute("role", "button");

      const titleText = note.title || "Untitled Memory";
      const contentText =
        note.content || note.chunk_text || note.text || "";

      const isPDF = /\.pdf$/i.test(titleText);

      const icon = document.createElement("span");
      icon.className = "memory-icon";
      icon.textContent = isPDF ? "▤" : "✧";

      const title = document.createElement("h4");
      title.textContent = titleText;

      const preview = document.createElement("p");
      preview.textContent =
        contentText.slice(0, 110) +
        (contentText.length > 110 ? "..." : "");

      const category = document.createElement("small");
      category.textContent =
        (isPDF ? "PDF ARCHIVE" : "MEMORY") +
        "  ·  " +
        String(index + 1).padStart(2, "0");

      card.append(icon, title, preview, category);

      function openMemory() {
        galleryBox.hidden = true;
        panel.classList.remove("gallery-mode");

        openPanel(titleText, contentText || "No content available.");
      }

      card.addEventListener("click", openMemory);

      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openMemory();
        }
      });

      galleryGrid.appendChild(card);
    });

    galleryStatus.textContent =
      "Your collection is alive · " + notes.length + " memories discovered";

  } catch (error) {
    galleryStatus.textContent =
      error.message + " Check that your backend is running.";
  } finally {
    if (refreshGallery) refreshGallery.disabled = false;
  }
}

if (refreshGallery) {
  refreshGallery.addEventListener("click", loadGallery);
}


// OPEN AND CLOSE THE MUSEUM

document.querySelectorAll("#dock button").forEach((btn) => {
  btn.addEventListener("click", () => {
    const isGallery = btn.dataset.panel === "gallery";

    galleryBox.hidden = !isGallery;
    panel.classList.toggle("gallery-mode", isGallery);

    if (isGallery) {
      loadGallery();
    }
  });
});

canvas.addEventListener("click", () => {
  galleryBox.hidden = true;
  panel.classList.remove("gallery-mode");
});


/* ==================================================
   KNOWLEDGE GALLERY
================================================== */

const knowledgeGalleryBox =
  document.getElementById("knowledgeGalleryBox");

const knowledgeGrid =
  document.getElementById("knowledgeGrid");

const knowledgeStatus =
  document.getElementById("knowledgeStatus");

const knowledgeCount =
  document.getElementById("knowledgeCount");

const knowledgePdfCount =
  document.getElementById("knowledgePdfCount");

const knowledgeNoteCount =
  document.getElementById("knowledgeNoteCount");

const knowledgeSearch =
  document.getElementById("knowledgeSearch");

const refreshKnowledge =
  document.getElementById("refreshKnowledge");

const knowledgeFilters =
  document.querySelectorAll(".knowledge-filter");

let knowledgeNotes = [];
let activeKnowledgeFilter = "all";


// LOAD SAVED KNOWLEDGE

async function loadKnowledgeGallery() {
  knowledgeStatus.textContent = "Loading your knowledge...";
  knowledgeGrid.replaceChildren();

  if (refreshKnowledge) {
    refreshKnowledge.disabled = true;
  }

  try {
    const response = await fetch(API + "/notes");

    if (!response.ok) {
      throw new Error("Could not load your knowledge.");
    }

    knowledgeNotes = await response.json();

    updateKnowledgeStats();
    displayKnowledgeGallery();

  } catch (error) {
    knowledgeStatus.textContent =
      error.message + " Check that your backend is running.";

  } finally {
    if (refreshKnowledge) {
      refreshKnowledge.disabled = false;
    }
  }
}


// UPDATE GALLERY STATISTICS

function updateKnowledgeStats() {
  const pdfs = knowledgeNotes.filter(note =>
    /\.pdf$/i.test(note.title || "")
  );

  knowledgeCount.textContent = knowledgeNotes.length;
  knowledgePdfCount.textContent = pdfs.length;
  knowledgeNoteCount.textContent =
    knowledgeNotes.length - pdfs.length;
}


// DISPLAY KNOWLEDGE CARDS

function displayKnowledgeGallery() {
  knowledgeGrid.replaceChildren();

  const query = knowledgeSearch.value.trim().toLowerCase();

  const filteredNotes = knowledgeNotes.filter(note => {
    const title = note.title || "Untitled Memory";

    const content =
      note.content || note.chunk_text || note.text || "";

    const isPDF = /\.pdf$/i.test(title);

    const matchesFilter =
      activeKnowledgeFilter === "all" ||
      (activeKnowledgeFilter === "pdfs" && isPDF) ||
      (activeKnowledgeFilter === "notes" && !isPDF);

    const matchesSearch =
      title.toLowerCase().includes(query) ||
      content.toLowerCase().includes(query);

    return matchesFilter && matchesSearch;
  });


  // EMPTY STATE

  if (filteredNotes.length === 0) {
    const empty = document.createElement("div");

    empty.className = "knowledge-empty";

    empty.textContent = knowledgeNotes.length === 0
      ? "Your gallery is empty. Save a memory or upload a PDF to begin."
      : "No matching memories found.";

    knowledgeGrid.appendChild(empty);

    knowledgeStatus.textContent = "";
    return;
  }


  // CREATE KNOWLEDGE CARDS

  filteredNotes.forEach((note) => {
    const titleText = note.title || "Untitled Memory";

    const contentText =
      note.content || note.chunk_text || note.text || "";

    const isPDF = /\.pdf$/i.test(titleText);

    const card = document.createElement("article");

    card.className = "knowledge-card";
    card.tabIndex = 0;
    card.setAttribute("role", "button");

    const icon = document.createElement("span");

    icon.className = "knowledge-card-icon";
    icon.textContent = isPDF ? "▤" : "✧";

    const title = document.createElement("h4");
    title.textContent = titleText;

    const preview = document.createElement("p");

    preview.textContent =
      contentText.slice(0, 130) +
      (contentText.length > 130 ? "..." : "");

    const category = document.createElement("small");

    category.textContent = isPDF
      ? "PDF DOCUMENT"
      : "SAVED NOTE";

    const hint = document.createElement("small");

    hint.textContent = "Click to explore →";

    card.append(icon, title, preview, category, hint);


    // OPEN FULL MEMORY

    function openKnowledge() {
      knowledgeGalleryBox.hidden = true;

      panel.classList.remove("knowledge-gallery-mode");

      openPanel(
        titleText,
        contentText || "No content available."
      );
    }

    card.addEventListener("click", openKnowledge);

    card.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openKnowledge();
      }
    });

    knowledgeGrid.appendChild(card);
  });

  knowledgeStatus.textContent =
    filteredNotes.length + " memories in your collection";
}


// CATEGORY FILTERS

knowledgeFilters.forEach(button => {
  button.addEventListener("click", () => {
    activeKnowledgeFilter = button.dataset.filter;

    knowledgeFilters.forEach(filter => {
      filter.classList.toggle("active", filter === button);
    });

    displayKnowledgeGallery();
  });
});


// SEARCH INSIDE KNOWLEDGE GALLERY

knowledgeSearch.addEventListener("input", () => {
  displayKnowledgeGallery();
});


// REFRESH GALLERY

if (refreshKnowledge) {
  refreshKnowledge.addEventListener(
    "click",
    loadKnowledgeGallery
  );
}


// OPEN KNOWLEDGE GALLERY FROM EXISTING DOCK BUTTON

document.querySelectorAll("#dock button").forEach(button => {
  button.addEventListener("click", () => {
    const isKnowledgeGallery =
      button.dataset.panel === "knowledge-gallery";

    knowledgeGalleryBox.hidden = !isKnowledgeGallery;

    panel.classList.toggle(
      "knowledge-gallery-mode",
      isKnowledgeGallery
    );

    if (isKnowledgeGallery) {
      knowledgeSearch.value = "";
      activeKnowledgeFilter = "all";

      knowledgeFilters.forEach(filter => {
        filter.classList.toggle(
          "active",
          filter.dataset.filter === "all"
        );
      });

      loadKnowledgeGallery();
    }
  });
});


// CLOSE KNOWLEDGE GALLERY WHEN CLICKING THE CANVAS

canvas.addEventListener("click", () => {
  knowledgeGalleryBox.hidden = true;
  panel.classList.remove("knowledge-gallery-mode");
});


/* ==================================================
   SEMANTIC SEARCH
================================================== */

const searchBox = document.getElementById("searchBox");
const searchInput = document.getElementById("searchInput");
const searchBtn = document.getElementById("searchBtn");
const searchStatus = document.getElementById("searchStatus");
const searchResults = document.getElementById("searchResults");


document.querySelectorAll("#dock button").forEach((btn) => {
  btn.addEventListener("click", () => {
    searchBox.hidden = btn.dataset.panel !== "search";

    if (!searchBox.hidden) {
      document.getElementById("panelText").textContent =
        "Explore your saved knowledge using natural language.";

      searchStatus.textContent = "";
      searchResults.replaceChildren();
    }
  });
});


async function performSemanticSearch() {
  const query = searchInput.value.trim();

  if (!query) {
    searchStatus.textContent = "Enter something to search.";
    return;
  }

  searchBtn.disabled = true;
  searchStatus.textContent = "Exploring your memories...";
  searchResults.replaceChildren();

  try {
    const response = await fetch(
      API + "/search?q=" + encodeURIComponent(query)
    );

    if (!response.ok) {
      throw new Error("Search request failed.");
    }

    const results = await response.json();

    if (!Array.isArray(results) || results.length === 0) {
      searchStatus.textContent = "No related memories found.";
      return;
    }

    searchStatus.textContent =
      results.length + " related memories discovered.";

    results.forEach((note) => {
      const fullContent =
        note.content ||
        note.chunk_text ||
        note.text ||
        "No content available.";

      const card = document.createElement("div");

      card.style.padding = "14px";
      card.style.margin = "12px 0";
      card.style.border = "1px solid rgba(103,232,249,0.35)";
      card.style.borderRadius = "12px";
      card.style.background = "rgba(103,232,249,0.04)";
      card.style.cursor = "pointer";
      card.style.transition = "0.25s";

      card.setAttribute("role", "button");
      card.setAttribute("tabindex", "0");

      const title = document.createElement("h4");
      title.textContent = note.title || "Untitled Memory";

      title.style.margin = "0 0 8px";
      title.style.color = "#a5eaff";

      const content = document.createElement("p");

      content.textContent =
        fullContent.slice(0, 250) +
        (fullContent.length > 250 ? "..." : "");

      content.style.margin = "0";
      content.style.lineHeight = "1.6";
      content.style.color = "#d5e8f5";

      const hint = document.createElement("small");

      hint.textContent = "Click to open full memory →";
      hint.style.display = "block";
      hint.style.marginTop = "12px";
      hint.style.color = "#67e8f9";

      card.append(title, content, hint);

      function openFullMemory() {
        searchBox.hidden = true;
        openPanel(note.title || "Your Memory", fullContent);
      }

      card.addEventListener("click", openFullMemory);

      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openFullMemory();
        }
      });

      card.addEventListener("mouseenter", () => {
        card.style.background = "rgba(103,232,249,0.12)";
        card.style.borderColor = "#67e8f9";
        card.style.transform = "translateY(-2px)";
      });

      card.addEventListener("mouseleave", () => {
        card.style.background = "rgba(103,232,249,0.04)";
        card.style.borderColor = "rgba(103,232,249,0.35)";
        card.style.transform = "translateY(0)";
      });

      searchResults.appendChild(card);
    });

  } catch (error) {
    searchStatus.textContent =
      "Search failed: " + error.message;

  } finally {
    searchBtn.disabled = false;
  }
}


searchBtn.addEventListener("click", performSemanticSearch);

searchInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    performSemanticSearch();
  }
});

canvas.addEventListener("click", () => {
  searchBox.hidden = true;
});


/* ==================================================
   NAVIGATION PANELS
================================================== */

document.querySelectorAll("#dock button").forEach((btn) => {
  btn.addEventListener("click", () => {
    const selectedPanel = panelInfo[btn.dataset.panel];

    if (selectedPanel) {
      openPanel(...selectedPanel);
    }
  });
});

document.getElementById("closePanel").addEventListener("click", () => {
  panel.classList.remove("open");
  panel.classList.remove("gallery-mode");
  panel.classList.remove("knowledge-gallery-mode");

  galleryBox.hidden = true;
  knowledgeGalleryBox.hidden = true;
});


/* ==================================================
   MOUSE CONTROLS
================================================== */

const mouse = new THREE.Vector2();
const pointer = new THREE.Vector2(2, 2);
const raycaster = new THREE.Raycaster();

let dragging = false;
let moved = 0;

let lastX = 0;
let lastY = 0;

let spin = 0;
let tilt = 0.18;
let zoom = 17;

let selected = null;

function readPointer(e) {
  mouse.set(
    e.clientX / window.innerWidth - 0.5,
    e.clientY / window.innerHeight - 0.5
  );

  pointer.set(mouse.x * 2, -mouse.y * 2);
}

function nodeUnderPointer() {
  raycaster.setFromCamera(pointer, camera);

  const hit = raycaster.intersectObjects(nodes)[0];

  return hit ? hit.object : null;
}

canvas.addEventListener("pointerdown", (e) => {
  readPointer(e);

  dragging = true;
  moved = 0;

  lastX = e.clientX;
  lastY = e.clientY;
});

window.addEventListener("pointermove", (e) => {
  readPointer(e);

  if (!dragging || state !== "world") return;

  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;

  moved += Math.abs(dx) + Math.abs(dy);

  spin += dx * 0.005;

  tilt = Math.min(
    Math.max(tilt + dy * 0.003, -0.4),
    0.8
  );

  lastX = e.clientX;
  lastY = e.clientY;
});

window.addEventListener("pointerup", () => {
  dragging = false;
});

window.addEventListener("pointercancel", () => {
  dragging = false;
});

canvas.addEventListener("click", () => {
  if (state !== "world" || moved > 6) return;

  selected = nodeUnderPointer();

  if (!selected) {
    panel.classList.remove("open");
    return;
  }

  const names = links
    .filter((l) => l.a === selected || l.b === selected)
    .map((l) =>
      l.a === selected
        ? l.b.userData.name
        : l.a.userData.name
    );

  openPanel(
    selected.userData.name,
    "Connected to: " + [...new Set(names)].join(", ")
  );
});

canvas.addEventListener("wheel", (e) => {
  zoom = Math.min(
    Math.max(zoom + e.deltaY * 0.01, 10),
    28
  );
}, { passive: true });

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();

  renderer.setSize(
    window.innerWidth,
    window.innerHeight
  );
});


/* ==================================================
   ANIMATION LOOP
================================================== */

let last = performance.now();
let time = 0;

function setFov(fov) {
  camera.fov = fov;
  camera.updateProjectionMatrix();
}

const fit = () => Math.max(1, 1.1 / camera.aspect);

function animate(now) {
  const dt = Math.min((now - last) / 1000, 0.05);

  last = now;
  time += dt;

  const t = (now - stateStart) / 1000;

  let flashLevel = 0;
  let scene = homeScene;


  // HALL OF LIGHT

  if (
    state === "home" ||
    state === "charging" ||
    state === "entering" ||
    state === "returning"
  ) {
    updateHall(dt, time);
  }


  // HOME AND PORTAL

  if (
    state === "home" ||
    state === "charging" ||
    state === "entering"
  ) {
    const power =
      state === "home"
        ? 0
        : state === "charging"
          ? clamp(t / 1.4)
          : 1;

    portalUniforms.time.value += dt * (1 + power * 4);
    portalUniforms.power.value = power;

    rings.forEach((ring) => {
      ring.rotation.z +=
        dt *
        ring.userData.speed *
        ring.userData.direction *
        (1 + power * 5);
    });

    updateOrbitPoints(time);
    updateSparks(dt, power);

    const pulse = 1 + Math.sin(time * 2.2) * 0.025;

    portal.scale.setScalar(pulse + power * 0.12);

    outerGlow.material.opacity =
      0.22 + Math.sin(time * 2) * 0.06;

    innerGlow.material.opacity =
      0.2 + Math.sin(time * 3) * 0.08;

    homeStars.rotation.z += dt * (0.01 + power * 0.3);

    if (state === "home") {
      camera.position.set(
        mouse.x * 1.5,
        -mouse.y * 1.0,
        9 * fit()
      );

      setFov(65);
    }

    else if (state === "charging") {
      const shake = power * 0.05;

      camera.position.set(
        (Math.random() - 0.5) * shake,
        (Math.random() - 0.5) * shake,
        9 * fit()
      );

      if (t > 1.4) {
        setState("entering");
      }
    }

    else {
      const k = clamp(t / 1.6);

      camera.position.set(
        0,
        0,
        9 * fit() * (1 - k * k * k) + 0.3
      );

      setFov(65 + smooth(k) * 45);

      flashLevel = clamp((k - 0.75) / 0.25);

      if (k >= 1) {
        setState("tunnel-in");
      }
    }

    camera.lookAt(0, 0, 0);
  }


  // BEYOND THE VEIL

  else if (
    state === "tunnel-in" ||
    state === "tunnel-out"
  ) {
    scene = tunnelScene;

    const direction = state === "tunnel-in" ? 1 : -1;

    updateVeil(dt, t, direction);

    const cameraProgress = clamp(t / 4.5);

    const sway = Math.sin(t * 1.8) * 0.35;
    const drift = Math.cos(t * 1.4) * 0.25;

    camera.position.set(
      sway * (1 + cameraProgress),
      drift * (1 + cameraProgress),
      direction === 1 ? t * 3 : (4.5 - t) * 3
    );

    camera.rotation.set(
      Math.sin(t * 0.8) * 0.08,
      Math.cos(t * 0.7) * 0.08,
      Math.sin(t * 1.2) * 0.16
    );

    setFov(85 + Math.sin(t * 1.5) * 8 + cameraProgress * 15);

    const finalFlash = clamp((t - 3.7) / 0.9);

    flashLevel = Math.max(
      clamp(1 - t / 0.45) * 0.8,
      finalFlash
    );

    if (state === "tunnel-in" && t > 4.6) {
      travelText.classList.remove("show");

      spin = 0;
      tilt = 0.18;
      zoom = 17;

      universe.scale.setScalar(0.2);

      setState("arriving");
    }

    if (state === "tunnel-out" && t > 3.1) {
      travelText.classList.remove("show");

      home.classList.add("active");

      setState("returning");
    }
  }


  // RETURN TO HOMEPAGE

  else if (state === "returning") {
    const k = smooth(clamp(t / 1.5));

    portalUniforms.time.value += dt;
    portalUniforms.power.value = 1 - k;

    portal.scale.setScalar(1);

    updateSparks(dt, 0);
    updateOrbitPoints(time);

    rings.forEach((ring) => {
      ring.rotation.z +=
        dt *
        ring.userData.speed *
        ring.userData.direction;
    });

    camera.position.set(
      0,
      0,
      (1 + 8 * k) * fit()
    );

    camera.lookAt(0, 0, 0);

    setFov(105 - 40 * k);

    flashLevel = 1 - clamp(t / 0.8);

    if (t > 1.5) {
      setState("home");
    }
  }


  // ARRIVING, WORLD AND LEAVING

  else {
    scene = worldScene;

    let distance = zoom;
    let fov = 65;

    if (state === "arriving") {
      const k = smooth(clamp(t / 2.5));

      distance = 55 - (55 - zoom) * k;

      universe.scale.setScalar(0.2 + 0.8 * k);

      flashLevel = 1 - clamp(t / 1.2);

      if (t > 2.5) {
        world.classList.add("active");
        setState("world");
      }
    }

    else if (state === "leaving") {
      const k = clamp(t / 1.2);

      distance = zoom * (1 - k * k) + 1;
      fov = 65 + 45 * k;

      flashLevel = clamp((k - 0.6) / 0.4);

      if (k >= 1) {
        setState("tunnel-out");
      }
    }

    if (!dragging) {
      spin += dt * 0.06;
    }

    universe.rotation.y = spin;
    galaxy.rotation.y += dt * 0.05;

    core.rotation.x += dt * 0.4;
    core.rotation.y += dt * 0.6;

    const d = distance * fit();

    camera.position.set(
      0,
      Math.sin(tilt) * d,
      Math.cos(tilt) * d
    );

    camera.lookAt(0, 0, 0);

    setFov(fov);

    const hovered =
      state === "world"
        ? nodeUnderPointer()
        : null;

    canvas.style.cursor =
      hovered
        ? "pointer"
        : state === "world"
          ? "grab"
          : "default";

    if (!panel.classList.contains("open")) {
      selected = null;
    }

    const focus = hovered || selected;

    nodes.forEach((node, i) => {
      const size =
        (node === focus ? 1.9 : 1.1) +
        Math.sin(time * 2 + i) * 0.12;

      node.scale.set(size, size, 1);
    });

    links.forEach((l) => {
      l.line.material.opacity =
        focus && (l.a === focus || l.b === focus)
          ? 0.9
          : 0.22;

      l.pulse.position.lerpVectors(
        l.a.position,
        l.b.position,
        (time * 0.25 + l.offset) % 1
      );
    });
  }

  flash.style.opacity = flashLevel;

  renderer.render(scene, camera);
}

renderer.setAnimationLoop(animate);


/* ==================================================
   MEMORIES: BACKEND
================================================== */

const memoryBox = document.getElementById("memoryBox");
const noteStatus = document.getElementById("noteStatus");
const noteList = document.getElementById("noteList");

async function loadNotes() {
  try {
    const res = await fetch(API + "/notes");

    if (!res.ok) throw new Error();

    const notes = await res.json();

    noteList.replaceChildren(
      ...notes.map((n) => {
        const li = document.createElement("li");

        li.textContent =
          n.title + ": " + (n.content || "").slice(0, 100) + " ";

        const del = document.createElement("button");

        del.type = "button";
        del.textContent = "Delete";

        del.addEventListener("click", async () => {
          if (!confirm("Delete this memory?")) return;

          try {
            const r = await fetch(
              API + "/notes/" + n.id,
              { method: "DELETE" }
            );

            if (!r.ok) throw new Error();

            noteStatus.textContent = "Deleted";
            loadNotes();

            loadGallery();
            loadKnowledgeGallery();
            syncGalaxy();

          } catch {
            noteStatus.textContent =
              "Could not delete. Is the backend running?";
          }
        });

        li.appendChild(del);

        return li;
      })
    );
  } catch {
    noteStatus.textContent =
      "Cannot reach backend. Is it running?";
  }
}

document.querySelectorAll("#dock button").forEach((btn) => {
  btn.addEventListener("click", () => {
    memoryBox.hidden = btn.dataset.panel !== "memories";

    if (memoryBox.hidden) return;

    document.getElementById("panelText").textContent =
      "Save a new memory below.";

    noteStatus.textContent = "";

    loadNotes();
  });
});

canvas.addEventListener("click", () => {
  memoryBox.hidden = true;
});

memoryBox.addEventListener("submit", async (e) => {
  e.preventDefault();

  const title =
    document.getElementById("noteTitle").value.trim();

  const content =
    document.getElementById("noteContent").value.trim();

  if (!title || !content) return;

  try {
    const res = await fetch(API + "/notes", {
      method: "POST",

      headers: {
        "Content-Type": "application/json"
      },

      body: JSON.stringify({
        title,
        content
      })
    });

    if (!res.ok) throw new Error();

    memoryBox.reset();

    noteStatus.textContent = "Saved ✓";

    loadNotes();
    loadGallery();
    loadKnowledgeGallery();
    syncGalaxy();

  } catch {
    noteStatus.textContent =
      "Could not save. Is the backend running?";
  }
});


/* ==================================================
   NOTES AS GALAXY NODES
================================================== */

core.userData.name = "Your Mind";

let noteObjects = [];

async function syncGalaxy() {
  let notes;

  try {
    const res = await fetch(API + "/notes");

    if (!res.ok) return;

    notes = await res.json();
  } catch {
    return;
  }

  noteObjects.forEach(({ node, label, link }) => {
    universe.remove(
      node,
      label,
      link.line,
      link.pulse
    );

    label.material.map.dispose();
    label.material.dispose();

    link.line.geometry.dispose();
    link.line.material.dispose();

    const nodeIndex = nodes.indexOf(node);

    if (nodeIndex !== -1) {
      nodes.splice(nodeIndex, 1);
    }

    const linkIndex = links.indexOf(link);

    if (linkIndex !== -1) {
      links.splice(linkIndex, 1);
    }
  });

  noteObjects = notes.map((n, i) => {
    const angle = i * 2.39996;

    const node = makeGlow(0xffc66d, 1.1);

    node.position.set(
      Math.cos(angle) * 10,
      ((i % 5) - 2) * 1.3,
      Math.sin(angle) * 10
    );

    node.userData = {
      name: n.title,
      content: n.content
    };

    const label = makeLabel((n.title || "").slice(0, 18));

    label.position.copy(node.position).add(
      new THREE.Vector3(0, -0.8, 0)
    );

    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        node.position,
        core.position
      ]),
      new THREE.LineBasicMaterial({
        color: 0xffc66d,
        transparent: true,
        opacity: 0.22
      })
    );

    const link = {
      line,
      pulse: makeGlow(0xffffff, 0.25),
      a: node,
      b: core,
      offset: Math.random()
    };

    universe.add(node, label, line, link.pulse);

    nodes.push(node);
    links.push(link);

    return {
      node,
      label,
      link
    };
  });
}


// CLICK GOLDEN NOTE NODE

canvas.addEventListener("click", () => {
  if (
    state !== "world" ||
    moved > 6 ||
    !selected?.userData.content
  ) return;

  openPanel(
    selected.userData.name,
    selected.userData.content
  );
});


// UPDATE GALAXY WHEN NOTES CHANGE

new MutationObserver(syncGalaxy).observe(
  noteList,
  { childList: true }
);

syncGalaxy();


/* ==================================================
   PDF UPLOAD
================================================== */

const pdfInput = document.createElement("input");

pdfInput.type = "file";
pdfInput.accept = ".pdf";

const pdfBtn = document.createElement("button");

pdfBtn.type = "button";
pdfBtn.textContent = "Upload PDF";

memoryBox.insertBefore(pdfInput, noteStatus);
memoryBox.insertBefore(pdfBtn, noteStatus);

pdfBtn.addEventListener("click", async () => {
  const file = pdfInput.files[0];

  if (!file) {
    noteStatus.textContent = "Choose a PDF first.";
    return;
  }

  const data = new FormData();

  data.append("file", file);

  noteStatus.textContent = "Uploading...";
  pdfBtn.disabled = true;

  try {
    const res = await fetch(
      API + "/upload-pdf",
      {
        method: "POST",
        body: data
      }
    );

    const result = await res.json();

    if (!res.ok) {
      noteStatus.textContent =
        result.detail || "Upload failed.";

      return;
    }

    pdfInput.value = "";

    noteStatus.textContent = "PDF saved ✓";

    loadNotes();
    loadGallery();
    loadKnowledgeGallery();
    syncGalaxy();

  } catch {
    noteStatus.textContent =
      "Upload failed. Is the backend running?";
  } finally {
    pdfBtn.disabled = false;
  }
});


/* ==================================================
   ASK YOUR MIND: GEMINI AI + VOICE
================================================== */

const askBox = document.getElementById("askBox");
const questionInput = document.getElementById("questionInput");
const askBtn = document.getElementById("askBtn");
const answerStatus = document.getElementById("answerStatus");
const answerBox = document.getElementById("answerBox");

const micBtn = document.getElementById("micBtn");


// VOICE RECOGNITION

const SpeechRecognition =
  window.SpeechRecognition || window.webkitSpeechRecognition;

let recognition = null;
let isListening = false;

if (SpeechRecognition && micBtn) {
  recognition = new SpeechRecognition();

  recognition.lang = "en-IN";
  recognition.continuous = false;
  recognition.interimResults = false;

  recognition.onstart = () => {
    isListening = true;
    micBtn.textContent = "⏹ Stop Listening";
    answerStatus.textContent = "Listening to your question...";
  };

  recognition.onresult = (event) => {
    const transcript = event.results[0][0].transcript;

    questionInput.value = transcript;

    answerStatus.textContent =
      "Voice captured! Press Ask Your Mind.";
  };

  recognition.onerror = (event) => {
    answerStatus.textContent =
      "Microphone error: " + event.error;
  };

  recognition.onend = () => {
    isListening = false;
    micBtn.textContent = "🎙️ Speak";
  };

} else if (micBtn) {
  micBtn.disabled = true;
  micBtn.textContent = "Voice Not Supported";
}


// MICROPHONE BUTTON

if (micBtn) {
  micBtn.addEventListener("click", () => {
    if (!recognition) {
      answerStatus.textContent =
        "Voice recognition is not supported in this browser.";
      return;
    }

    if (isListening) {
      recognition.stop();
    } else {
      try {
        questionInput.value = "";
        recognition.start();
      } catch (error) {
        answerStatus.textContent =
          "Could not start microphone. Try again.";
      }
    }
  });
}


// SHOW ASK PANEL

document.querySelectorAll("#dock button").forEach((btn) => {
  btn.addEventListener("click", () => {
    askBox.hidden = btn.dataset.panel !== "mind";

    if (!askBox.hidden) {
      document.getElementById("panelText").textContent =
        "Ask questions about the knowledge you have saved.";

      answerStatus.textContent = "";
      answerBox.replaceChildren();
    }
  });
});


// HIDE ASK PANEL

canvas.addEventListener("click", () => {
  askBox.hidden = true;

  if (isListening && recognition) {
    recognition.stop();
  }

  window.speechSynthesis?.cancel();
});


// TEXT TO SPEECH

function speakAnswer(text, button) {
  if (!("speechSynthesis" in window)) {
    answerStatus.textContent =
      "Speech output is not supported in this browser.";
    return;
  }

  window.speechSynthesis.cancel();

  const speech = new SpeechSynthesisUtterance(text);

  speech.lang = "en-IN";
  speech.rate = 1;
  speech.pitch = 1;

  speech.onend = () => {
    button.textContent = "🔊 Listen to Answer";
  };

  speech.onerror = () => {
    button.textContent = "🔊 Listen to Answer";
  };

  button.textContent = "⏹ Stop Speaking";

  window.speechSynthesis.speak(speech);
}


// ASK GEMINI

askBtn.addEventListener("click", async () => {
  const question = questionInput.value.trim();

  if (!question) {
    answerStatus.textContent =
      "Please enter or speak a question.";
    return;
  }

  if (isListening && recognition) {
    recognition.stop();
  }

  window.speechSynthesis?.cancel();

  answerStatus.textContent = "Exploring your knowledge...";
  answerBox.replaceChildren();

  askBtn.disabled = true;

  try {
    const response = await fetch(API + "/ask", {
      method: "POST",

      headers: {
        "Content-Type": "application/json"
      },

      body: JSON.stringify({
        question: question
      })
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(
        typeof result.detail === "string"
          ? result.detail
          : "Something went wrong."
      );
    }

    const answerText =
      result.answer || "No answer received.";

    const answer = document.createElement("p");

    answer.textContent = answerText;

    answer.style.lineHeight = "1.7";

    answerBox.appendChild(answer);


    // LISTEN BUTTON

    const speakBtn = document.createElement("button");

    speakBtn.type = "button";
    speakBtn.textContent = "🔊 Listen to Answer";
    speakBtn.style.margin = "10px 0";
    speakBtn.style.padding = "10px 16px";
    speakBtn.style.cursor = "pointer";

    speakBtn.addEventListener("click", () => {
      if (window.speechSynthesis.speaking) {
        window.speechSynthesis.cancel();
        speakBtn.textContent = "🔊 Listen to Answer";
      } else {
        speakAnswer(answerText, speakBtn);
      }
    });

    answerBox.appendChild(speakBtn);


    // SOURCES

    if (result.sources && result.sources.length > 0) {
      const heading = document.createElement("h4");

      heading.textContent = "SOURCES";

      answerBox.appendChild(heading);

      result.sources.forEach((source) => {
        const item = document.createElement("p");

        item.textContent = "◈ " + source;

        answerBox.appendChild(item);
      });
    }

    answerStatus.textContent = "Answer generated ✓";

  } catch (error) {
    answerStatus.textContent =
      "Could not get an answer: " + error.message;

  } finally {
    askBtn.disabled = false;
  }
});

/* =========================================================
   SECOND SELF — 8 NEW FEATURES
   Add this entire module at the END of your existing script.js
========================================================= */

(() => {
  "use strict";

  const FEATURE_API = "http://127.0.0.1:8000";

  const STORAGE = {
    collections: "secondSelfCollections",
    thoughts: "secondSelfDailyThoughts"
  };

  const getStored = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  };

  const saveStored = (key, value) => {
    localStorage.setItem(key, JSON.stringify(value));
  };

  let featureNotes = [];
  let activeFeature = "timeline";

  let collections = getStored(STORAGE.collections, []);
  let thoughts = getStored(STORAGE.thoughts, []);

  const $ = (tag, className, content) => {
    const element = document.createElement(tag);

    if (className) element.className = className;
    if (content !== undefined) element.textContent = content;

    return element;
  };

  const button = (label, action, className = "") => {
    const element = $("button", className, label);
    element.type = "button";
    element.addEventListener("click", action);
    return element;
  };

  const input = (placeholder, type = "text") => {
    const element = $("input");
    element.type = type;
    element.placeholder = placeholder;
    return element;
  };

  const area = (placeholder) => {
    const element = $("textarea");
    element.placeholder = placeholder;
    return element;
  };

  const status = (parent, message) => {
    const element = $("p", "ss-status", message);
    parent.appendChild(element);
    return element;
  };

  async function fetchNotes() {
    const response = await fetch(FEATURE_API + "/notes");

    if (!response.ok) {
      throw new Error("Could not load memories. Check your backend.");
    }

    featureNotes = await response.json();
    return featureNotes;
  }

  async function askAI(question) {
    const response = await fetch(FEATURE_API + "/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question })
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.detail || "AI request failed.");
    }

    return result;
  }

  function createFeatureStyles() {
    if (document.getElementById("ss-feature-styles")) return;

    const style = $("style");
    style.id = "ss-feature-styles";

    style.textContent = `
      #ss-feature-hub {
        position: fixed;
        z-index: 1000;
        inset: 5% 5%;
        display: none;
        overflow: auto;
        padding: 25px;
        color: #e9eaff;
        background: rgba(5, 7, 24, .96);
        border: 1px solid rgba(125, 112, 255, .4);
        border-radius: 22px;
        backdrop-filter: blur(22px);
        box-shadow: 0 0 60px rgba(80, 65, 200, .2);
        font-family: Segoe UI, sans-serif;
      }

      #ss-feature-hub.active {
        display: block;
      }

      #ss-feature-hub h2 {
        color: #b8c6ff;
        margin-bottom: 8px;
      }

      #ss-feature-hub h3 {
        color: #a9dfff;
        margin: 20px 0 10px;
      }

      #ss-feature-hub p {
        line-height: 1.6;
        color: #c8cce5;
      }

      .ss-feature-nav {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin: 20px 0;
      }

      .ss-feature-nav button,
      .ss-action {
        color: #e9eaff;
        background: rgba(100, 100, 200, .13);
        border: 1px solid rgba(130, 140, 255, .3);
        padding: 10px 14px;
        border-radius: 10px;
        cursor: pointer;
      }

      .ss-feature-nav button.active,
      .ss-action:hover {
        background: rgba(115, 105, 255, .35);
        border-color: #a8a0ff;
      }

      .ss-feature-content {
        display: none;
        padding: 12px 0;
      }

      .ss-feature-content.active {
        display: block;
      }

      .ss-card {
        padding: 16px;
        margin: 12px 0;
        border-radius: 13px;
        border: 1px solid rgba(120, 145, 255, .22);
        background: rgba(120, 130, 255, .07);
      }

      .ss-card h4 {
        color: #b9dfff;
        margin-bottom: 8px;
      }

      .ss-card small {
        color: #999fc4;
      }

      .ss-field {
        display: block;
        width: 100%;
        box-sizing: border-box;
        margin: 10px 0;
        padding: 12px;
        border-radius: 9px;
        color: white;
        background: rgba(15, 20, 50, .9);
        border: 1px solid rgba(140, 150, 255, .3);
      }

      .ss-field::placeholder {
        color: #969bb9;
      }

      .ss-status {
        color: #9bdcff !important;
        margin: 12px 0;
      }

      .ss-close {
        float: right;
        font-size: 18px;
      }

      .ss-stats {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
        gap: 12px;
      }

      .ss-stat {
        padding: 18px;
        border-radius: 12px;
        background: rgba(110, 120, 255, .12);
        border: 1px solid rgba(130, 140, 255, .2);
      }

      .ss-stat strong {
        display: block;
        font-size: 26px;
        color: #b8caff;
      }

      .ss-stat span {
        font-size: 12px;
        color: #aeb4d3;
      }

      .ss-result {
        white-space: pre-wrap;
        line-height: 1.7;
        overflow-wrap: anywhere;
      }

      #ss-feature-hub button:disabled {
        opacity: .5;
        cursor: not-allowed;
      }

      @media(max-width: 650px) {
        #ss-feature-hub {
          inset: 2%;
          padding: 16px;
        }
      }
    `;

    document.head.appendChild(style);
  }

  function createFeatureHub() {
    if (document.getElementById("ss-feature-hub")) return;

    createFeatureStyles();

    const hub = $("section");
    hub.id = "ss-feature-hub";

    const close = button("✕ Close", () => {
      hub.classList.remove("active");
    }, "ss-action ss-close");

    const heading = $("h2", "", "SECOND SELF — MEMORY SYSTEM");
    const subtitle = $("p", "", "Explore, connect and grow your personal knowledge universe.");

    const nav = $("div", "ss-feature-nav");

    const features = [
      ["timeline", "◷ Memory Timeline"],
      ["connections", "✧ Smart Connections"],
      ["collections", "▤ Collections"],
      ["recall", "◉ AI Memory Recall"],
      ["dashboard", "▥ Growth Dashboard"],
      ["summarizer", "▧ PDF Summarizer"],
      ["thought", "✦ Daily Thought"],
      ["backup", "⇧ Export & Backup"]
    ];

    const contentArea = $("div");

    features.forEach(([id, label]) => {
      const navButton = button(label, () => showFeature(id));
      navButton.dataset.feature = id;
      nav.appendChild(navButton);

      const page = $("section", "ss-feature-content");
      page.id = "ss-page-" + id;
      contentArea.appendChild(page);
    });

    hub.append(close, heading, subtitle, nav, contentArea);
    document.body.appendChild(hub);
  }

  function showFeature(id) {
    activeFeature = id;

    const hub = document.getElementById("ss-feature-hub");
    hub.classList.add("active");

    hub.querySelectorAll(".ss-feature-content").forEach(page => {
      page.classList.toggle("active", page.id === "ss-page-" + id);
    });

    hub.querySelectorAll("[data-feature]").forEach(navButton => {
      navButton.classList.toggle(
        "active",
        navButton.dataset.feature === id
      );
    });

    const renderers = {
      timeline: renderTimeline,
      connections: renderConnections,
      collections: renderCollections,
      recall: renderRecall,
      dashboard: renderDashboard,
      summarizer: renderSummarizer,
      thought: renderThought,
      backup: renderBackup
    };

    renderers[id]?.();
  }

  function getPage(id) {
    return document.getElementById("ss-page-" + id);
  }

  function makeCard(title, description, extra = "") {
    const card = $("article", "ss-card");
    card.append(
      $("h4", "", title),
      $("p", "", description)
    );

    if (extra) card.append($("small", "", extra));

    return card;
  }

  function formatDate(value) {
    if (!value) return "Date unavailable";

    const date = new Date(value.replace(" ", "T") + "Z");

    return Number.isNaN(date.getTime())
      ? value
      : date.toLocaleString();
  }

  /* =====================================================
     1. MEMORY TIMELINE
  ===================================================== */

  async function renderTimeline() {
    const page = getPage("timeline");
    page.replaceChildren(
      $("h3", "", "Your Memory Timeline"),
      $("p", "", "Travel through the memories you have saved.")
    );

    const output = $("div");
    page.appendChild(output);

    try {
      await fetchNotes();

      const sorted = [...featureNotes].sort((a, b) =>
        String(b.created || "").localeCompare(String(a.created || ""))
      );

      if (!sorted.length) {
        output.appendChild(makeCard(
          "No memories yet",
          "Save your first note or PDF to begin your timeline."
        ));
        return;
      }

      sorted.forEach(note => {
        const card = makeCard(
          note.title || "Untitled memory",
          (note.content || "").slice(0, 220),
          formatDate(note.created)
        );

        output.appendChild(card);
      });

    } catch (error) {
      status(page, error.message);
    }
  }

  /* =====================================================
     2. SMART MEMORY CONNECTIONS
  ===================================================== */

  function extractKeywords(text) {
    const stopWords = new Set([
      "this", "that", "with", "from", "your", "have",
      "about", "there", "their", "what", "when", "where",
      "which", "will", "would", "could", "should", "into",
      "then", "than", "them", "they", "been", "being",
      "were", "was", "are", "the", "and", "for", "you",
      "not", "but", "can", "has", "had", "its", "our"
    ]);

    return new Set(
      String(text).toLowerCase()
        .match(/[a-z0-9]{4,}/g)
        ?.filter(word => !stopWords.has(word)) || []
    );
  }

  async function renderConnections() {
    const page = getPage("connections");
    page.replaceChildren(
      $("h3", "", "Smart Memory Connections"),
      $("p", "", "Find memories that share related words and concepts.")
    );

    const search = input("Search a topic or concept...");
    const find = button("Find Connections", findConnections, "ss-action");
    const output = $("div");

    page.append(search, find, output);

    async function findConnections() {
      output.replaceChildren();

      const query = search.value.trim().toLowerCase();

      try {
        await fetchNotes();

        const base = featureNotes.filter(note =>
          !query ||
          (note.title + " " + note.content).toLowerCase().includes(query)
        );

        if (!base.length) {
          output.appendChild(makeCard("No matching memories", "Try another topic."));
          return;
        }

        const keywordMap = base.map(note => ({
          note,
          words: extractKeywords(note.title + " " + note.content)
        }));

        let pairs = [];

        keywordMap.forEach((first, i) => {
          keywordMap.slice(i + 1).forEach(second => {
            const shared = [...first.words].filter(word =>
              second.words.has(word)
            );

            if (shared.length) {
              pairs.push({
                first: first.note,
                second: second.note,
                shared
              });
            }
          });
        });

        pairs.sort((a, b) => b.shared.length - a.shared.length);

        if (!pairs.length) {
          output.appendChild(makeCard(
            "No strong connections found",
            "Save more related memories to discover connections."
          ));
          return;
        }

        pairs.slice(0, 20).forEach(pair => {
          output.appendChild(makeCard(
            pair.first.title + " ↔ " + pair.second.title,
            "Shared concepts: " + pair.shared.slice(0, 12).join(", "),
            pair.shared.length + " shared keywords"
          ));
        });

      } catch (error) {
        status(output, error.message);
      }
    }

    find.addEventListener("click", findConnections);
    findConnections();
  }

  /* =====================================================
     3. PERSONAL COLLECTIONS
  ===================================================== */

  async function renderCollections() {
    const page = getPage("collections");
    page.replaceChildren(
      $("h3", "", "Personal Collections"),
      $("p", "", "Group your memories into your own collections.")
    );

    const name = input("Collection name...");
    const description = input("Short description...");
    const create = button("Create Collection", () => {
      if (!name.value.trim()) return;

      collections.push({
        id: Date.now(),
        name: name.value.trim(),
        description: description.value.trim(),
        noteIds: []
      });

      saveStored(STORAGE.collections, collections);
      renderCollections();
    }, "ss-action");

    page.append(name, description, create);

    try {
      await fetchNotes();
    } catch (error) {
      status(page, error.message);
    }

    const output = $("div");
    page.appendChild(output);

    collections.forEach(collection => {
      const card = $("article", "ss-card");

      card.append(
        $("h4", "", collection.name),
        $("p", "", collection.description || "Personal collection")
      );

      const select = $("select", "ss-field");
      select.appendChild($("option", "", "Choose a memory to add"));

      featureNotes.forEach(note => {
        const option = $("option", "", note.title);
        option.value = note.id;
        select.appendChild(option);
      });

      const add = button("Add Memory", () => {
        const id = Number(select.value);

        if (!id || collection.noteIds.includes(id)) return;

        collection.noteIds.push(id);
        saveStored(STORAGE.collections, collections);
        renderCollections();
      }, "ss-action");

      const remove = button("Delete Collection", () => {
        collections = collections.filter(item => item.id !== collection.id);
        saveStored(STORAGE.collections, collections);
        renderCollections();
      }, "ss-action");

      const saved = featureNotes.filter(note =>
        collection.noteIds.includes(note.id)
      );

      card.append(
        select,
        add,
        $("p", "", saved.length + " memories saved"),
        remove
      );

      saved.forEach(note => {
        card.append($("small", "", "◈ " + note.title));
      });

      output.appendChild(card);
    });

    if (!collections.length) {
      output.appendChild(makeCard(
        "Your collections are waiting",
        "Create your first collection above."
      ));
    }
  }

  /* =====================================================
     4. AI MEMORY RECALL
  ===================================================== */

  function renderRecall() {
    const page = getPage("recall");

    page.replaceChildren(
      $("h3", "", "AI Memory Recall"),
      $("p", "", "Ask questions about your saved knowledge.")
    );

    const question = area("What do you remember about...");
    const ask = button("Recall Memory", async () => {
      const q = question.value.trim();

      if (!q) return;

      answer.replaceChildren();
      status(answer, "Searching your memories...");

      ask.disabled = true;

      try {
        const result = await askAI(q);

        answer.replaceChildren(
          $("p", "ss-result", result.answer || "No answer received.")
        );

        if (result.sources?.length) {
          answer.appendChild($("h4", "", "Sources"));

          result.sources.forEach(source => {
            answer.appendChild($("p", "", "◈ " + source));
          });
        }

      } catch (error) {
        status(answer, error.message);
      } finally {
        ask.disabled = false;
      }
    }, "ss-action");

    const answer = $("div", "ss-card");

    page.append(question, ask, answer);
  }

  /* =====================================================
     5. KNOWLEDGE GROWTH DASHBOARD
  ===================================================== */

  async function renderDashboard() {
    const page = getPage("dashboard");

    page.replaceChildren(
      $("h3", "", "Knowledge Growth Dashboard"),
      $("p", "", "A snapshot of your growing knowledge universe.")
    );

    const stats = $("div", "ss-stats");
    page.appendChild(stats);

    try {
      await fetchNotes();

      const pdfs = featureNotes.filter(note =>
        /\.pdf$/i.test(note.title || "")
      );

      const noteCount = featureNotes.length - pdfs.length;

      const values = [
        ["Total Memories", featureNotes.length],
        ["PDF Documents", pdfs.length],
        ["Written Notes", noteCount],
        ["Collections", collections.length],
        ["Daily Thoughts", thoughts.length]
      ];

      values.forEach(([label, value]) => {
        const card = $("div", "ss-stat");
        card.append(
          $("strong", "", String(value)),
          $("span", "", label)
        );
        stats.appendChild(card);
      });

      page.appendChild($("h3", "", "Recently Saved"));

      featureNotes.slice(0, 8).forEach(note => {
        page.appendChild(makeCard(
          note.title,
          (note.content || "").slice(0, 100),
          formatDate(note.created)
        ));
      });

    } catch (error) {
      status(page, error.message);
    }
  }

  /* =====================================================
     6. AI PDF SUMMARIZER
  ===================================================== */

  async function renderSummarizer() {
    const page = getPage("summarizer");

    page.replaceChildren(
      $("h3", "", "AI PDF Summarizer"),
      $("p", "", "Generate an AI summary of a PDF already saved in your memories.")
    );

    const select = $("select", "ss-field");
    select.appendChild($("option", "", "Choose a saved PDF"));

    const output = $("div", "ss-card");

    try {
      await fetchNotes();

      const pdfs = featureNotes.filter(note =>
        /\.pdf$/i.test(note.title || "")
      );

      pdfs.forEach(note => {
        const option = $("option", "", note.title);
        option.value = note.id;
        select.appendChild(option);
      });

      if (!pdfs.length) {
        status(page, "Upload a PDF in Your Memories before using the summarizer.");
      }

    } catch (error) {
      status(page, error.message);
    }

    const summarize = button("Summarize PDF", async () => {
      const selected = featureNotes.find(note =>
        note.id === Number(select.value)
      );

      if (!selected) {
        status(output, "Choose a PDF first.");
        return;
      }

      output.replaceChildren();
      status(output, "Generating your summary...");

      summarize.disabled = true;

      try {
        const result = await askAI(
          "Summarize the saved PDF titled \"" +
          selected.title +
          "\". Give me the main topic, key points, important facts and a short conclusion. Use only information from my saved document."
        );

        output.replaceChildren(
          $("h4", "", "PDF Summary"),
          $("p", "ss-result", result.answer || "No summary received.")
        );

      } catch (error) {
        status(output, error.message);
      } finally {
        summarize.disabled = false;
      }
    }, "ss-action");

    page.append(select, summarize, output);
  }

  /* =====================================================
     7. DAILY THOUGHT
  ===================================================== */

  function renderThought() {
    const page = getPage("thought");

    page.replaceChildren(
      $("h3", "", "Daily Thought"),
      $("p", "", "Capture an idea, reflection or important moment.")
    );

    const title = input("Give your thought a title...");
    const content = area("Write your thought here...");

    const save = button("Save Today's Thought", () => {
      if (!content.value.trim()) return;

      thoughts.unshift({
        id: Date.now(),
        title: title.value.trim() || "Untitled Thought",
        content: content.value.trim(),
        date: new Date().toISOString()
      });

      saveStored(STORAGE.thoughts, thoughts);
      renderThought();
    }, "ss-action");

    page.append(title, content, save);

    page.appendChild($("h3", "", "Past Thoughts"));

    if (!thoughts.length) {
      page.appendChild(makeCard(
        "A new page begins",
        "Your saved daily thoughts will appear here."
      ));
    }

    thoughts.forEach(thought => {
      page.appendChild(makeCard(
        thought.title,
        thought.content,
        new Date(thought.date).toLocaleString()
      ));
    });
  }

  /* =====================================================
     8. EXPORT AND BACKUP
  ===================================================== */

  function downloadFile(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);

    const link = $("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function renderBackup() {
    const page = getPage("backup");

    page.replaceChildren(
      $("h3", "", "Export & Backup"),
      $("p", "", "Keep a portable copy of your Second Self memories and personal data.")
    );

    const exportNotes = button("Export Memories as JSON", async () => {
      try {
        await fetchNotes();

        downloadFile(
          "second-self-memories.json",
          JSON.stringify(featureNotes, null, 2),
          "application/json"
        );

      } catch (error) {
        status(page, error.message);
      }
    }, "ss-action");

    const exportEverything = button("Create Full Backup", async () => {
      try {
        await fetchNotes();

        const backup = {
          application: "SECOND SELF",
          version: 1,
          created: new Date().toISOString(),
          memories: featureNotes,
          collections,
          dailyThoughts: thoughts
        };

        downloadFile(
          "second-self-full-backup.json",
          JSON.stringify(backup, null, 2),
          "application/json"
        );

      } catch (error) {
        status(page, error.message);
      }
    }, "ss-action");

    const importInput = input("Choose a backup JSON file", "file");
    importInput.accept = ".json,application/json";

    const restore = button("Restore Personal Data", async () => {
      const file = importInput.files?.[0];

      if (!file) {
        status(page, "Choose a backup file first.");
        return;
      }

      try {
        const backup = JSON.parse(await file.text());

        if (backup.application !== "SECOND SELF") {
          throw new Error("This is not a Second Self backup.");
        }

        collections = Array.isArray(backup.collections)
          ? backup.collections
          : [];

        thoughts = Array.isArray(backup.dailyThoughts)
          ? backup.dailyThoughts
          : [];

        saveStored(STORAGE.collections, collections);
        saveStored(STORAGE.thoughts, thoughts);

        status(
          page,
          "Personal data restored. Memories in the backup are not automatically imported into the database."
        );

        renderBackup();

      } catch (error) {
        status(page, "Restore failed: " + error.message);
      }
    }, "ss-action");

    page.append(
      exportNotes,
      exportEverything,
      $("h3", "", "Restore Backup"),
      $("p", "", "Restore collections and daily thoughts from a Second Self backup."),
      importInput,
      restore
    );
  }

  /* =====================================================
     INITIALIZATION
  ===================================================== */

  function initializeSecondSelfFeatures() {
    createFeatureHub();

    const dock = document.getElementById("dock");

    if (!dock) {
      console.warn("SECOND SELF: Navigation dock not found.");
      return;
    }

    const featureButton = $("button", "", "✦ Memory Universe");
    featureButton.type = "button";
    featureButton.dataset.secondSelfFeatures = "true";

    featureButton.addEventListener("click", () => {
      showFeature("timeline");
    });

    dock.appendChild(featureButton);

    console.log("SECOND SELF: All 8 feature interfaces initialized.");
  }

  initializeSecondSelfFeatures();

})();
