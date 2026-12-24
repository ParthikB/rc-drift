import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR } from './physics.js';

export const PAINTS = [
  { base: '#f2f0ea', stripe: '#e5261f', second: '#15161a', glow: '#ff3b2e' },
  { base: '#1246e0', stripe: '#ffd21a', second: '#0a1c5c', glow: '#2f7bff' },
  { base: '#16171b', stripe: '#b8ff2c', second: '#3a3d45', glow: '#a4ff1f' },
  { base: '#ff5a1f', stripe: '#fff3e0', second: '#1b1b1f', glow: '#ff8a3d' },
  { base: '#7b2ff2', stripe: '#2ff2d0', second: '#1d0b45', glow: '#2ff2d0' },
];

const R = CAR.wheelRadius;

// Skin a row of cross-sections, each an array of [x, y] points at depth z.
function loft(rows) {
  const n = rows[0].points.length, pos = [], uv = [], index = [];
  for (const { z, points } of rows)
    for (const [x, y] of points) { pos.push(x, y, z); uv.push(0.5 - x / 0.2, 0.5 + z / 0.44); }
  for (let i = 0; i < rows.length - 1; i++)
    for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + (j + 1) % n;
      index.push(a, b, a + n, b, b + n, a + n);
    }
  const cap = (row, front) => {
    const shape = rows[row].points.map(([x, y]) => new THREE.Vector2(x, y));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(shape, [])) {
      const faces = THREE.ShapeUtils.area([shape[a], shape[b], shape[c]]) > 0; // seen from the front
      index.push(row * n + a, row * n + (faces === front ? b : c), row * n + (faces === front ? c : b));
    }
  };
  cap(0, false); cap(rows.length - 1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return toCreasedNormals(g, 0.55);
}

function shell() {
  //      z      halfW  bottom  shoulder crown
  return loft([
    [-0.214, 0.076, 0.034, 0.076, 0.002], [-0.206, 0.086, 0.026, 0.083, 0.003],
    [-0.170, 0.092, 0.020, 0.085, 0.004], [-0.125, 0.093, 0.018, 0.083, 0.004],
    [-0.060, 0.089, 0.016, 0.077, 0.004], [0.020, 0.088, 0.016, 0.074, 0.005],
    [0.085, 0.090, 0.016, 0.076, 0.004], [0.132, 0.093, 0.018, 0.077, 0.002],
    [0.178, 0.090, 0.018, 0.067, 0.002], [0.204, 0.082, 0.020, 0.053, 0.003],
    [0.215, 0.068, 0.024, 0.042, 0.002],
  ].map(([z, w, b, t, c]) => {
    const half = [[w * 0.9, b], [w, b + (t - b) * 0.35], [w, t - 0.011], [w * 0.94, t - 0.002], [w * 0.5, t + c * 0.8]];
    return { z, points: [...half, [0, t + c], ...half.slice().reverse().map(([x, y]) => [-x, y])] };
  }));
}

// A sloped-sided block: used for the windows and the roof panel.
function cabin(z0, z1, w0, y0, zt0, zt1, w1, y1) {
  const g = new THREE.BufferGeometry();
  const p = [
    [w0, y0, z0], [-w0, y0, z0], [-w0, y0, z1], [w0, y0, z1],
    [w1, y1, zt0], [-w1, y1, zt0], [-w1, y1, zt1], [w1, y1, zt1],
  ];
  const quads = [[0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [3, 0, 4, 7], [4, 5, 6, 7]];
  const pos = quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap(i => p[i]));
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// Join a group's fixed parts into one mesh per material, so the headset has less to draw.
export function weld(group) {
  const byMaterial = new Map();
  for (const m of group.children.filter(c => c.isMesh)) {
    m.updateMatrix();
    const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!byMaterial.has(m.material)) byMaterial.set(m.material, []);
    byMaterial.get(m.material).push(g); group.remove(m);
  }
  for (const [material, list] of byMaterial) {
    const mesh = new THREE.Mesh(mergeGeometries(list), material);
    mesh.castShadow = !material.transparent; group.add(mesh);
  }
}

// Bake flat colours into the shapes, so parts that differ only in colour are drawn together.
function bake(group, colours, material) {
  for (const m of group.children) {
    if (!colours.includes(m.material)) continue;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(), n = g.attributes.position.count, c = m.material.color.toArray();
    m.geometry = g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => c[i % 3]), 3)); m.material = material;
  }
}

function paintTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 1024;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const draw = p => {
    const g = canvas.getContext('2d');
    if (p.police) { g.fillStyle = p.second; g.fillRect(0, 0, 512, 1024); g.fillStyle = p.base; g.fillRect(0, 395, 512, 330); map.needsUpdate = true; return; }
    g.fillStyle = p.base; g.fillRect(0, 0, 512, 1024);
    const slash = (y, h, color) => {
      g.fillStyle = color; g.beginPath();
      g.moveTo(0, y + 190); g.lineTo(512, y - 60); g.lineTo(512, y - 60 + h); g.lineTo(0, y + 190 + h); g.fill();
    };
    slash(560, 210, p.second); slash(790, 26, p.second); slash(505, 34, p.stripe); slash(735, 90, p.stripe);
    g.fillStyle = p.stripe; g.fillRect(212, 0, 26, 400);
    g.fillStyle = p.second; g.fillRect(250, 0, 50, 400);
    map.needsUpdate = true;
  };
  return { map, draw };
}

function decal(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.font = `italic 900 ${text.length > 3 ? 58 : 104}px "Arial Black", Arial, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 14; g.strokeStyle = '#111'; g.strokeText(text, 128, 68);
  g.fillStyle = '#fff'; g.fillText(text, 128, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 });
}

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,.9)'); r.addColorStop(0.5, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

// simple: far fewer things to draw, for cars that come in numbers. It can't be repainted.
export function createCar({ paints = PAINTS, number = '07', simple = false } = {}) {
  // root stays flat on the floor. tilt holds the car itself, which climbs, leans and flies.
  const root = new THREE.Group(), tilt = new THREE.Group(), body = new THREE.Group();
  root.add(tilt); tilt.add(body); tilt.rotation.order = 'YXZ';
  const paint = paintTexture();
  const mat = {
    paint: new THREE.MeshPhysicalMaterial({ map: paint.map, roughness: 0.38, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08 }),
    trim: new THREE.MeshPhysicalMaterial({ roughness: 0.38, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08 }),
    black: new THREE.MeshStandardMaterial({ color: '#121316', roughness: 0.6 }),
    void: new THREE.MeshStandardMaterial({ color: '#050506', roughness: 1 }),
    glass: new THREE.MeshStandardMaterial({ color: '#0b0e13', roughness: 0.08, metalness: 0.6 }),
    tyre: new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 0.85 }),
    rim: new THREE.MeshStandardMaterial({ color: '#e9ebee', roughness: 0.22, metalness: 0.85 }),
    accent: new THREE.MeshStandardMaterial({ roughness: 0.4 }),
    gold: new THREE.MeshPhysicalMaterial({ color: '#ffcb3d', roughness: 0.17, metalness: 0.78, clearcoat: 1, clearcoatRoughness: 0.05, emissive: '#c47a00', emissiveIntensity: 0.55 }),
    head: new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#eaf3ff', emissiveIntensity: 2 }),
    tail: new THREE.MeshStandardMaterial({ color: '#500', emissive: '#ff1408', emissiveIntensity: 0.8 }),
  };
  const plain = simple && new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15 }), flats = [mat.trim, mat.black, mat.void, mat.tyre, mat.rim, mat.accent];
  if (simple) { mat.trim.color.set(paints[0].base); mat.accent.color.set(paints[0].stripe); }
  const join = group => { if (simple) bake(group, flats, plain); weld(group); };
  // Bands of light sweep along the gold, and it flashes as it turns.
  const shine = { shineNow: { value: 0 }, shineFlash: { value: 0 } };
  mat.gold.onBeforeCompile = s => {
    Object.assign(s.uniforms, shine);
    s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec3 vShine;\nvoid main() { vShine = position;');
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform float shineNow, shineFlash; varying vec3 vShine;\nvoid main() {')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float sweep = fract((vShine.z + vShine.y * .9 + vShine.x * .3) * 1.5 - shineNow * .8);
        totalEmissiveRadiance += vec3(1., .80, .38) * (smoothstep(.10, .0, abs(sweep - .5)) * .85 + shineFlash * 3.);`);
  };
  const add = (parent, geometry, material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
  };
  const box = (w, h, d, material, x, y, z, parent = body) => add(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z);
  const beam = (a, b, t, material) => {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b);
    const m = box(t, t, p.distanceTo(q), material, 0, 0, 0);
    m.position.lerpVectors(p, q, 0.5); m.lookAt(q); return m;
  };

  add(body, shell(), mat.paint);
  add(body, cabin(-0.140, 0.082, 0.079, 0.074, -0.082, 0.012, 0.061, 0.119), mat.glass);
  add(body, cabin(-0.084, 0.014, 0.0625, 0.117, -0.076, 0.006, 0.057, 0.1235), mat.trim);
  for (const s of [1, -1]) {
    beam([0.079 * s, 0.073, 0.083], [0.0615 * s, 0.119, 0.012], 0.006, mat.trim);
    beam([0.079 * s, 0.076, -0.141], [0.0615 * s, 0.119, -0.083], 0.008, mat.trim);
    beam([0.0795 * s, 0.074, -0.045], [0.0618 * s, 0.119, -0.038], 0.006, mat.trim);
    box(0.010, 0.008, 0.170, mat.black, 0.090 * s, 0.017, 0.003);                 // side skirt
    const mirror = box(0.016, 0.010, 0.009, mat.trim, 0.092 * s, 0.084, 0.056); mirror.rotation.y = 0.2 * s;
    const lamp = box(0.034, 0.0085, 0.012, mat.head, 0.056 * s, 0.0525, 0.2045); lamp.rotation.set(0.25, 0.42 * s, 0.10 * s);
    const bezel = box(0.042, 0.0135, 0.012, mat.void, 0.056 * s, 0.0525, 0.2035); bezel.rotation.copy(lamp.rotation);
    box(0.040, 0.010, 0.006, mat.tail, 0.055 * s, 0.069, -0.2125).rotation.y = -0.1 * s;
    box(0.022, 0.0015, 0.030, mat.void, 0.038 * s, 0.0795, 0.108).rotation.x = -0.02; // bonnet vent
    const num = add(body, new THREE.PlaneGeometry(0.066, 0.033), mat.number ??= decal(number), 0.0896 * s, 0.049, 0.018);
    num.rotation.y = Math.PI / 2 * s; num.castShadow = false;
    for (const z of [CAR.front, -CAR.rear]) {
      const well = add(body, new THREE.CylinderGeometry(0.0355, 0.0355, 0.03, 28), mat.void, 0.0775 * s, R + 0.002, z);
      well.rotation.z = Math.PI / 2;
      const flare = add(body, new THREE.TorusGeometry(0.0385, 0.0048, 8, 24, Math.PI), mat.trim, 0.0925 * s, R + 0.002, z);
      flare.rotation.y = Math.PI / 2;
    }
    box(0.004, 0.046, 0.010, mat.black, 0.045 * s, 0.104, -0.186);                 // wing stand
    box(0.003, 0.024, 0.050, mat.accent, 0.0955 * s, 0.128, -0.192);               // wing end plate
    box(0.003, 0.018, 0.026, mat.accent, 0.088 * s, 0.026, 0.200).rotation.y = 0.25 * s;
    const pipe = add(body, new THREE.CylinderGeometry(0.007, 0.007, 0.018, 16), mat.rim, 0.048 * s, 0.030, -0.213);
    pipe.rotation.x = Math.PI / 2;
  }
  box(0.190, 0.004, 0.040, mat.black, 0, 0.128, -0.192).rotation.x = 0.16;         // wing
  box(0.172, 0.004, 0.034, mat.black, 0, 0.016, 0.205);                            // splitter
  box(0.104, 0.016, 0.006, mat.void, 0, 0.031, 0.2125);                            // grille
  box(0.120, 0.014, 0.012, mat.black, 0, 0.026, -0.211);                           // diffuser
  for (const x of [-0.03, -0.01, 0.01, 0.03]) box(0.002, 0.014, 0.022, mat.black, x, 0.021, -0.212);

  const antenna = new THREE.Group(); antenna.position.set(-0.045, 0.121, -0.066); body.add(antenna);
  add(antenna, new THREE.CylinderGeometry(0.0009, 0.0012, 0.12, 6), mat.black, 0, 0.06);
  add(antenna, new THREE.SphereGeometry(0.004, 10, 8), mat.accent, 0, 0.121);

  const tyre = new THREE.LatheGeometry([
    [0.020, -0.013], [R - 0.003, -0.013], [R, -0.009], [R, 0.009], [R - 0.003, 0.013], [0.020, 0.013],
  ].map(([x, y]) => new THREE.Vector2(x, y)), 32).rotateZ(Math.PI / 2);
  const rimRing = new THREE.TorusGeometry(0.0215, 0.0022, 8, 32).rotateY(Math.PI / 2);
  const disc = new THREE.CylinderGeometry(0.021, 0.021, 0.008, 24).rotateZ(Math.PI / 2);
  const spoke = new THREE.BoxGeometry(0.004, 0.021, 0.0046).translate(0, 0.0105, 0);
  const wheels = [];
  for (const [x, z] of [[1, CAR.front], [-1, CAR.front], [1, -CAR.rear], [-1, -CAR.rear]]) {
    const pivot = new THREE.Group(), spin = new THREE.Group();
    pivot.position.set(0.083 * x, R, z); pivot.add(spin); tilt.add(pivot);
    add(spin, tyre, mat.tyre); add(spin, disc, mat.void); add(spin, rimRing, mat.rim, 0.0125 * x);
    for (let i = 0; i < 6; i++) add(spin, spoke, mat.rim, 0.0105 * x).rotation.x = i * Math.PI / 3;
    add(spin, new THREE.SphereGeometry(0.0045, 10, 8), mat.accent, 0.0125 * x);
    join(spin); wheels.push({ pivot, spin });
  }
  join(body); join(antenna);
  const painted = body.children.filter(m => m.material === mat.paint || m.material === mat.trim).map(m => [m, m.material]);

  const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.40, 0.62).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, opacity: 0.55 }));
  const under = new THREE.Group(); root.add(under); // the light and the dark on the ground below
  glow.position.y = 0.003; glow.renderOrder = 2; under.add(glow);

  // The dark where the car all but touches the floor, whatever the light: under the body, and tighter at each tyre.
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.62).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, uniforms: { near: { value: 1 } },
    vertexShader: 'varying vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 at; uniform float near;
      float patch_(vec2 p, vec2 size, float blur) { vec2 e = smoothstep(vec2(-blur), vec2(blur), size - abs(p)); return e.x * e.y; }
      void main() {
        float body = patch_(at, vec2(.084, .200), .052) * .50, z = at.y > 0. ? at.y - ${CAR.front.toFixed(4)} : at.y + ${CAR.rear.toFixed(4)};
        float tyre = patch_(vec2(abs(at.x) - .083, z), vec2(.012, .011), .013) * .85, a = (1. - (1. - body) * (1. - tyre)) * near;
        if (a < .004) discard; gl_FragColor = vec4(0., 0., 0., a);
      }`,
  }));
  contact.position.y = 0.0014; under.add(contact);

  let paintIndex = -1, golden = false, rainbow = false;
  const setPaint = i => {
    paintIndex = (i + paints.length) % paints.length;
    const p = paints[paintIndex];
    paint.draw(p); mat.trim.color.set(p.base); mat.accent.color.set(p.stripe); if (!golden) glow.material.color.set(p.glow);
  };
  setPaint(0);

  let sway = 0, swayV = 0, shine_ = 0.55;
  return {
    root, body, tilt, setPaint, nextPaint: () => setPaint(paintIndex + 1), gold: mat.gold,
    get glowColor() { return paints[paintIndex].glow; },
    // The underglow swells with the drift (level 0 to 5) and the beat, and cycles colours at full heat.
    setHeat(level, hue, beat) {
      glow.scale.setScalar(1 + level * (0.05 + beat * 0.05)); shine_ = Math.min(1, 0.55 + level * (0.05 + beat * 0.04));
      const all = level > 4.4 && !golden;
      if (all) glow.material.color.setHSL(hue, 1, 0.55);
      else if (rainbow && !golden) glow.material.color.set(paints[paintIndex].glow);
      rainbow = all;
    },
    setGold(on, dt) {
      shine.shineNow.value += dt; shine.shineFlash.value *= Math.exp(-dt * 6);
      if (on === golden) return;
      golden = on; shine.shineFlash.value = 1;
      for (const [m, normal] of painted) m.material = on ? mat.gold : normal;
      mat.rim.color.set(on ? '#ffc43a' : '#e9ebee'); glow.material.color.set(on ? '#ffb700' : paints[paintIndex].glow);
    },
    get paint() { return paintIndex; },
    // ground: the height and steepness of whatever is below the car.
    sync(car, input, dt, ground = null) {
      root.position.set(car.x, 0, car.z);
      root.rotation.y = car.yaw;
      root.scale.setScalar(car.scale);
      tilt.position.y = car.y; tilt.rotation.set(-Math.atan(car.pitch), 0, Math.atan(car.roll));
      // The shadow and the glow stay on the ground, and fade as the car leaves it.
      const h = ground ? ground.h / car.scale : 0, near = 1 / (1 + Math.max(0, car.y - h) * 14), s = Math.sin(car.yaw), c = Math.cos(car.yaw);
      under.position.y = h; under.rotation.set(ground ? -Math.atan(ground.gx * s + ground.gz * c) : 0, 0, ground ? Math.atan(ground.gx * c - ground.gz * s) : 0);
      contact.material.uniforms.near.value = near * near; glow.material.opacity = shine_ * (0.35 + 0.65 * near);
      body.rotation.set(-car.accelForward * 0.010, 0, car.accelLeft * 0.012);
      wheels.forEach(({ pivot, spin }, i) => {
        pivot.rotation.y = i < 2 ? car.steer : 0;
        spin.rotation.x = i < 2 ? car.frontTurn : car.wheelTurn;
      });
      mat.tail.emissiveIntensity = input.brake > 0.05 || input.handbrake ? 4 : 0.8;
      const step = Math.min(dt, 0.03);
      swayV += (car.accelLeft * 14 - sway * 420 - swayV * 7) * step; sway += swayV * step;
      antenna.rotation.set(-0.12 - car.accelForward * 0.02, 0, THREE.MathUtils.clamp(sway, -0.7, 0.7));
    },
  };
}

// One coloured shape, so a cone is a single thing to draw.
export function coneGeometry() {
  const part = (g, color, y) => {
    g = g.toNonIndexed().translate(0, y, 0); const c = new THREE.Color(color), n = g.attributes.position.count;
    return g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => c.toArray()[i % 3]), 3));
  };
  return mergeGeometries([
    part(new THREE.BoxGeometry(0.075, 0.006, 0.075), '#ff5a14', 0.003),
    part(new THREE.CylinderGeometry(0.006, 0.028, 0.095, 20), '#ff5a14', 0.053),
    part(new THREE.CylinderGeometry(0.0150, 0.0212, 0.025, 20), '#f6f6f2', 0.055),
  ]);
}
let coneParts;
export function createCone() {
  coneParts ??= [coneGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52 })];
  const m = new THREE.Mesh(...coneParts); m.castShadow = true; return m;
}
