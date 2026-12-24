import * as THREE from 'three';
import { POWERS, RAIN, openReach } from './rules.js';
import { SkidMarks, Smoke } from './effects.js';
import { coneGeometry } from './car.js';
import { Debris, GLOW, Sparks, floorRing } from './particles.js';
import { Tokens } from './tokens.js';

const clamp = THREE.MathUtils.clamp;
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const CONFETTI = ['#ff3d6e', '#ffc62e', '#2f9bff', '#3fd67f', '#b06bff', '#ff7a1a', '#ffffff'].map(c => new THREE.Color(c));

// ---------- Nitro ----------
// Three crossed sheets per exhaust, shaped and animated in the shader.
function exhaustFlames() {
  const pos = [], uv = [], index = [], seed = [];
  for (const [n, x] of [[0, 0.048], [1, -0.048]]) for (let i = 0; i < 3; i++) {
    const a = i * Math.PI / 3, c = Math.cos(a) * 0.036, s = Math.sin(a) * 0.036, b = pos.length / 3;
    pos.push(x - c, 0.03 - s, 0, x + c, 0.03 + s, 0, x - c, 0.03 - s, -1, x + c, 0.03 + s, -1);
    uv.push(-1, 0, 1, 0, -1, 1, 1, 1); seed.push(n, n, n, n);
    index.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 1));
  g.setIndex(index);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...GLOW,
    uniforms: { power: { value: 0 }, now: { value: 0 } },
    vertexShader: `attribute float seed; uniform float power, now; varying vec2 q; varying float n;
      void main() { q = uv; n = seed;
      float flicker = .86 + .09 * sin(now * 61. + seed * 2.) + .07 * sin(now * 97. + seed * 5.);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, -.218 + position.z * .30 * power * flicker, 1.); }`,
    fragmentShader: `varying vec2 q; varying float n; uniform float power, now;
      void main() { float l = q.y, t = now * 34. + n * 9.;
      float x = q.x + l * (.16 * sin(l * 13. - t) + .09 * sin(l * 29. - t * 1.7));
      float wide = (.30 + .55 * smoothstep(0., .22, l)) * pow(max(0., 1. - l), .7) + .001;
      float d = abs(x) / wide, body = smoothstep(1., .15, d), core = smoothstep(.55, 0., d) * smoothstep(.72, .0, l);
      float diamonds = pow(.5 + .5 * cos(l * 42. - 1.), 5.) * smoothstep(.45, 0., d) * smoothstep(.6, .1, l);
      vec3 c = mix(vec3(.08, .20, 1.), vec3(.15, .70, 1.), body);
      c = mix(c, vec3(1., .42, .12), smoothstep(.62, 1., l) * .75) + core * vec3(.75, .8, .7) + diamonds * vec3(.8, .7, .5);
      float a = body * (1. - l * l) * min(1., power * 1.6);
      if (a < .004) discard; gl_FragColor = vec4(c * a, a * .75); }`,
  }));
  m.frustumCulled = false; m.renderOrder = 6; return m;
}

const FIRE_TRACK = { life: 2.4, fade: 2.4, width: 0.017, ...GLOW, fragment: `
  float heat = a / max(strength, .01), core = 1. - abs(edge * 2. - 1.);
  float lick = .62 + .38 * sin(at.x * 95. + now * 11.) * sin(at.y * 83. - now * 8.);
  vec3 c = mix(vec3(1., .26, .04), vec3(.18, .62, 1.), heat * heat) + core * heat * heat * vec3(.7, .75, .7);
  float s = strength * sqrt(heat) * lick * smoothstep(0., .5, core);
  if (s < .01) discard; gl_FragColor = vec4(c * s, s * .8);` };

const FLAME_PUFF = { ...GLOW, fragment: `
  float r = length(q) * 2., s = a * smoothstep(1., .0, r) * 1.5;
  if (s < .006) discard;
  vec3 c = mix(vec3(1., .33, .06), vec3(.25, .65, 1.), smoothstep(.10, .34, a)) + vec3(.6) * smoothstep(.5, 0., r) * a;
  gl_FragColor = vec4(c * s, s * .6);` };

// ---------- Shield ----------
// A bubble of glowing triangles. They ripple when hit, and fly apart when it breaks.
class Bubble {
  constructor(color) {
    const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position, n = p.count;
    const bary = new Float32Array(n * 3), mid = new Float32Array(n * 3), rnd = new Float32Array(n);
    for (let i = 0; i < n; i += 3) {
      const r = Math.random();
      for (let k = 0; k < 3; k++) {
        bary[(i + k) * 3 + k] = 1; rnd[i + k] = r;
        for (let c = 0; c < 3; c++) mid[(i + k) * 3 + c] = (p.array[i * 3 + c] + p.array[i * 3 + 3 + c] + p.array[i * 3 + 6 + c]) / 3;
      }
    }
    g.setAttribute('bary', new THREE.BufferAttribute(bary, 3)); g.setAttribute('mid', new THREE.BufferAttribute(mid, 3)); g.setAttribute('rnd', new THREE.BufferAttribute(rnd, 1));
    this.u = { power: { value: 0 }, burst: { value: 0 }, lift: { value: 0.4 }, now: { value: 0 }, hit: { value: new THREE.Vector3(0, 0, 1) }, hitAge: { value: 9 }, color: { value: new THREE.Color(color) } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...GLOW, uniforms: this.u,
      vertexShader: `attribute vec3 bary, mid; attribute float rnd; uniform float burst, lift;
        varying vec3 b, n, eye, dir; varying float id, y;
        void main() { b = bary; id = rnd; dir = normalize(position);
        vec3 out1 = normalize(mid), e = (position - mid) * (1. - .55 * burst), ax = normalize(cross(mid, vec3(.31, .9, .23)));
        float t = burst * (5. + 9. * rnd);
        e = e * cos(t) + cross(ax, e) * sin(t) + ax * dot(ax, e) * (1. - cos(t));
        vec3 p = mid + e + out1 * burst * (.5 + 1.5 * rnd); p.y -= burst * burst * 1.5;
        y = p.y + lift; if (burst > 0.) y = max(y, .02); p.y = y - lift;
        n = normalMatrix * position; vec4 mv = modelViewMatrix * vec4(p, 1.); eye = -mv.xyz;
        gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float power, burst, now, hitAge; uniform vec3 color, hit; varying vec3 b, n, eye, dir; varying float id, y;
        void main() { if (y < 0. || power < .004) discard;
        float wire = smoothstep(.085, .015, min(b.x, min(b.y, b.z)));
        float rim = pow(1. - abs(dot(normalize(n), normalize(eye))), 2.);
        float flick = .5 + .5 * sin(now * 2.6 + id * 44.);
        float d = acos(clamp(dot(normalize(dir), hit), -1., 1.)) - hitAge * 4.5;
        float wave = exp(-d * d * 14.) * max(0., 1. - hitAge * 1.3);
        float scan = smoothstep(.12, .0, abs(y - fract(now * .45) * 1.9));
        float base = smoothstep(.09, .0, y);
        float whole = rim * .60 + wire * (.20 + .55 * rim + .22 * flick * flick) + .05 * flick + wave * (.45 + wire) + scan * (.10 + .35 * wire) + base * .7;
        float a = mix(whole, .45 + .5 * flick + wire, step(.001, burst)) * power;
        gl_FragColor = vec4(mix(color, vec3(1.), clamp(.65 * wave + .35 * wire * rim + burst * .3, 0., 1.)) * a, a * .55); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 8; this.on = 0;
  }

  // Where the hit came from, as a direction on the floor.
  ripple(car) {
    const s = Math.sin(car.yaw), c = Math.cos(car.yaw);
    this.u.hit.value.set(car.hitX * c - car.hitZ * s, 0.25, car.hitX * s + car.hitZ * c).normalize(); this.u.hitAge.value = 0;
  }
  shatter() { this.u.burst.value = 0.001; this.u.power.value = 1; this.on = 0; }

  update(dt, now, car, active, left, warm) {
    const u = this.u; u.now.value = now; u.hitAge.value += dt;
    if (u.burst.value > 0) {
      u.burst.value += dt * 1.5; u.power.value = Math.max(0, 1 - u.burst.value) ** 0.7;
      if (u.burst.value >= 1) u.burst.value = u.power.value = 0;
    } else {
      this.on = active ? Math.min(1, this.on + dt * 3) : Math.max(0, this.on - dt * 4);
      // Pop open past full size, and flicker for the last two seconds.
      u.power.value = this.on * (active && left < 2 ? 0.55 + 0.45 * Math.sign(Math.sin(left * 22)) : 1);
      const k = car.scale * (this.on + 0.35 * Math.sin(this.on * Math.PI)) || 1e-4;
      this.mesh.scale.set(0.185 * k, 0.165 * k, 0.315 * k); u.lift.value = 0.36;
      this.mesh.position.set(car.x, 0.06 * k + car.y * car.scale, car.z); this.mesh.rotation.y = car.yaw;
    }
    this.mesh.visible = u.power.value > 0 || warm;
  }
}

// ---------- Ice ----------
// Red: crystals. Green: soft noise. Blue: a random value per speck. It repeats without seams.
function frostTexture(size = 512) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000'; g.fillRect(0, 0, size, size); g.lineCap = 'round';
  const line = (x0, y0, x1, y1, w, a) => {
    g.lineWidth = w; g.strokeStyle = `rgba(255,255,255,${a})`; g.beginPath();
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) { g.moveTo(x0 + ox, y0 + oy); g.lineTo(x1 + ox, y1 + oy); }
    g.stroke();
  };
  for (let i = 0; i < 34; i++) {
    const x = Math.random() * size, y = Math.random() * size, long = rand(30, 95), turn = Math.random() * 6.28, arms = i % 3 ? 6 : 3;
    for (let k = 0; k < arms; k++) {
      const a = turn + k * Math.PI * 2 / arms, dx = Math.cos(a), dy = Math.sin(a);
      line(x, y, x + dx * long, y + dy * long, 2, 0.6);
      for (let d = long * 0.18; d < long; d += 7) for (const s of [1, -1]) {
        const l = (long - d) * 0.42, bx = Math.cos(a + s * 1.05) * l, by = Math.sin(a + s * 1.05) * l;
        line(x + dx * d, y + dy * d, x + dx * d + bx, y + dy * d + by, 1.1, 0.34);
      }
    }
  }
  const image = g.getImageData(0, 0, size, size), d = image.data, T = Math.PI * 2 / size;
  const waves = Array.from({ length: 14 }, () => [Math.round(rand(-9, 9)), Math.round(rand(-9, 9)), Math.random() * 6.28]);
  const cols = waves.map(([fx, , p]) => Float32Array.from({ length: size }, (_, x) => fx * x * T + p)), rows = waves.map(([, fy]) => fy * T);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4; let v = 0;
    if (x % 2 === 0) { for (let k = 0; k < 14; k++) v += Math.sin(cols[k][x] + rows[k] * y); d[i + 1] = clamp(128 + v * 26, 0, 255); } else d[i + 1] = d[i - 3];
    d[i + 2] = Math.random() * 255;
  }
  g.putImageData(image, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}

const RAYS = 128, FROST = 3.2;
class Frost {
  constructor() {
    const g = new THREE.BufferGeometry(), index = [];
    this.position = new THREE.BufferAttribute(new Float32Array((RAYS + 1) * 3), 3);
    const rim = new Float32Array(RAYS + 1).fill(1); rim[0] = 0;
    for (let i = 0; i < RAYS; i++) index.push(0, i + 1, (i + 1) % RAYS + 1);
    g.setAttribute('position', this.position); g.setAttribute('rim', new THREE.BufferAttribute(rim, 1)); g.setIndex(index);
    this.u = { front: { value: 0 }, melt: { value: 1 }, now: { value: 0 }, ice: { value: frostTexture() } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...GLOW, uniforms: this.u, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      vertexShader: 'attribute float rim; varying vec2 at; varying float e; void main() { at = position.xz; e = rim; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform float front, melt, now; uniform sampler2D ice; varying vec2 at; varying float e;
        void main() { vec3 t = texture2D(ice, at * .85).rgb, u = texture2D(ice, at.yx * 2.1 + .37).rgb;
        float reach = front - melt * ${(FROST + 0.6).toFixed(1)} - length(at) + (t.g - .5) * .7 + (t.r + u.r) * .10;
        float on = smoothstep(0., .10, reach); if (on < .01) discard;
        float crystals = clamp(t.r * .9 + u.r * .55, 0., 1.), lead = on * smoothstep(.32, .0, reach);
        float glint = step(.965, u.b) * pow(.5 + .5 * sin(now * 4. + t.b * 60.), 6.);
        float a = on * (.30 + .10 * t.g + .55 * crystals) * smoothstep(1., .94, e);
        vec3 c = mix(vec3(.50, .78, .96), vec3(.96, 1., 1.), crystals);
        a = clamp(a + lead * .55, 0., .95); gl_FragColor = vec4(mix(c, vec3(1.), lead * .6) * a + glint * on, a * .9 + glint * .5); }`,
    }));
    this.mesh.position.y = 0.0012; this.mesh.frustumCulled = false; this.mesh.renderOrder = -1; this.active = false;
  }

  start(x, z, walls) {
    openReach(x, z, walls, FROST, RAYS).forEach((d, i) => {
      const a = i / RAYS * Math.PI * 2; this.position.setXYZ(i + 1, Math.sin(a) * d, 0, Math.cos(a) * d);
    });
    this.position.needsUpdate = true; this.mesh.position.x = x; this.mesh.position.z = z;
    this.u.front.value = 0; this.u.melt.value = 0;
  }
  clear() { this.u.melt.value = 1; }

  update(dt, now, active, warm) {
    this.u.now.value = now;
    if (active) this.u.front.value = Math.min(FROST - 0.25, this.u.front.value + dt * 2.8);
    else this.u.melt.value = Math.min(1, this.u.melt.value + dt / 1.1);
    this.mesh.visible = this.u.melt.value < 1 || warm;
  }
}

const ICE_TRACK = { life: 5, fade: 3, width: 0.012, ...GLOW, fragment: `
  float core = 1. - abs(edge * 2. - 1.), s = a * (.35 + .65 * core);
  if (s < .01) discard; gl_FragColor = vec4(mix(vec3(.25, .62, .95), vec3(1.), core * core) * s, s * .7);` };
const SNOW_PUFF = { fragment: `
  float r = length(q) * 2., s = a * smoothstep(1., .0, r) * (.75 + .25 * sin(q.x * 40. + seed * 9.) * sin(q.y * 37. - seed * 7.)) * 1.7;
  if (s < .006) discard; gl_FragColor = vec4(.90, .97, 1., s);` };

// ---------- Cone rain ----------
const ringTexture = () => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 7; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.stroke();
  g.lineWidth = 5; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, x = Math.cos(a), y = Math.sin(a); g.beginPath(); g.moveTo(64 + x * 22, 64 + y * 22); g.lineTo(64 + x * 54, 64 + y * 54); g.stroke(); }
  return new THREE.CanvasTexture(c);
};

class RainCones {
  constructor(material) {
    this.cones = new THREE.InstancedMesh(coneGeometry(), material, RAIN.most); this.cones.castShadow = true;
    this.marks = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.2, 0.2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: ringTexture(), color: '#ff8a2b', transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }), RAIN.most * 2);
    this.marks.renderOrder = 3;
    for (const m of [this.cones, this.marks]) { m.count = 0; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); }
    this.o = new THREE.Object3D(); this.axis = new THREE.Vector3();
  }

  update(list, scale) {
    let marks = 0; const o = this.o;
    list.forEach((c, i) => {
      // Tumbles on the way down, lands upright, then wobbles.
      const up = c.landed ? 0 : c.y / c.from, wobble = c.landed ? Math.sin(c.age * 26) * 0.3 * Math.exp(-(c.age - 0.9) * 4) : 0;
      this.axis.set(Math.cos(c.turn), 0, Math.sin(c.turn));
      o.position.set(c.x, c.y, c.z); o.quaternion.setFromAxisAngle(this.axis, up * c.flips * Math.PI * 2 + wobble);
      o.scale.setScalar(scale * Math.min(1, c.age * 6)); o.updateMatrix(); this.cones.setMatrixAt(i, o.matrix);
      if (c.landed) return;
      o.quaternion.identity(); o.rotation.y = c.age * 5; o.position.y = 0.005; o.scale.setScalar(scale * (0.45 + 0.9 * up)); o.updateMatrix(); this.marks.setMatrixAt(marks++, o.matrix);
      const open = Math.sin(Math.min(1, c.age * 2.4) * Math.PI); // the hole it fell out of
      if (open > 0.02) { o.position.y = c.from; o.scale.setScalar(scale * 1.5 * open); o.updateMatrix(); this.marks.setMatrixAt(marks++, o.matrix); }
    });
    this.cones.count = list.length; this.marks.count = marks;
    this.cones.instanceMatrix.needsUpdate = this.marks.instanceMatrix.needsUpdate = list.length > 0;
  }
}

// Numbers that float up from a smashed cone.
class Popups {
  constructor(texts, count = 8) {
    this.maps = Object.fromEntries(texts.map(text => {
      const c = document.createElement('canvas'); c.width = 256; c.height = 112; const g = c.getContext('2d');
      g.font = 'italic 900 78px "Arial Black", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      g.lineWidth = 16; g.strokeStyle = 'rgba(20,12,4,.9)'; g.strokeText(text, 128, 58); g.fillStyle = '#ffd23e'; g.fillText(text, 128, 58);
      const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; return [text, map];
    }));
    this.next = 0;
    this.list = Array.from({ length: count }, () => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.075), new THREE.MeshBasicMaterial({ map: this.maps[texts[0]], transparent: true, toneMapped: false, depthTest: false }));
      m.renderOrder = 19; m.visible = false; return { m, age: 9 };
    });
  }
  show(text, x, z) {
    const p = this.list[this.next]; this.next = (this.next + 1) % this.list.length;
    p.age = 0; p.m.material.map = this.maps[text]; p.m.position.set(x, 0.12, z);
  }
  update(dt, head, warm) {
    for (const p of this.list) {
      p.age += dt; p.m.visible = p.age < 0.9 || warm; if (!p.m.visible) continue;
      p.m.position.y = 0.12 + 0.24 * (1 - (1 - Math.min(1, p.age / 0.9)) ** 3); p.m.lookAt(head.position);
      p.m.scale.setScalar(Math.max(1e-4, Math.min(1, p.age * 9) + 0.3 * Math.sin(Math.min(1, p.age * 5) * Math.PI)));
      p.m.material.opacity = p.age < 0.9 ? Math.min(1, (0.9 - p.age) * 4) : 0;
    }
  }
}

// ---------- All of it together ----------
export class PowerFX {
  constructor(sound, model) {
    this.sound = sound; this.model = model;
    const coneMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52 });
    this.sparks = new Sparks(); this.tracks = new SkidMarks(700, FIRE_TRACK); this.fire = new Smoke(110, FLAME_PUFF); this.flames = exhaustFlames();
    this.coins = new Debris(new THREE.CylinderGeometry(0.015, 0.015, 0.0038, 20), new THREE.MeshStandardMaterial({ color: '#ffcb3d', roughness: 0.2, metalness: 0.75, emissive: '#d08300', emissiveIntensity: 0.6 }), 170);
    this.confetti = new Debris(new THREE.PlaneGeometry(0.013, 0.020).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.5, emissive: '#fff', emissiveIntensity: 0.06 }), 320, { gravity: 2.6, drag: 2.6, bounce: 0 });
    this.bubble = new Bubble(POWERS.shield.color);
    this.frost = new Frost(); this.grooves = new SkidMarks(600, ICE_TRACK); this.snow = new Smoke(130, SNOW_PUFF);
    this.rain = new RainCones(coneMaterial); this.popups = new Popups([`+${RAIN.points}`, `+${RAIN.points * 2}`]);
    this.tokens = new Tokens({ gold: model.gold, cone: coneMaterial });

    this.timers = Object.entries(POWERS).map(([power, { color }]) => {
      const ring = floorRing(0.74, 'smoothstep(.045, .0, abs(r - .9)) * step(turn, k) + .10 * smoothstep(.03, .0, abs(r - .9))');
      ring.material.uniforms.color.value.set(color); return { power, ring, size: 1 };
    });
    this.flare = floorRing(0.5, 'k * pow(max(0., 1. - r), 1.6)'); this.flare.material.uniforms.color.value.set('#2f8dff');
    this.bursts = Array.from({ length: 4 }, () => {
      const m = floorRing(1.5, '(1. - k) * smoothstep(.14, .0, abs(r - sqrt(k) * .84)) + (1. - k) * (1. - k) * .5 * smoothstep(sqrt(k) * .84, .0, r)');
      m.material.uniforms.k.value = 1; m.position.y = 0.006; return m;
    });
    this.group = new THREE.Group();
    this.group.add(this.sparks.mesh, this.tracks.mesh, this.fire.mesh, this.coins.mesh, this.confetti.mesh, this.bubble.mesh, this.frost.mesh, this.grooves.mesh, this.snow.mesh,
      this.rain.cones, this.rain.marks, this.flare, this.tokens.group, ...this.timers.map(t => t.ring), ...this.bursts, ...this.popups.list.map(p => p.m));
    this.power = 0; this.due = 0; this.nextBurst = 0; this.coinDue = 0; this.lastCoin = 0; this.now = 0;
    this.blue = new THREE.Color('#7fd0ff'); this.white = new THREE.Color('#ffffff'); this.orange = new THREE.Color('#ff8a2b'); this.goldy = new THREE.Color('#ffd257');
    this.warmUp();
  }

  // Draw everything once, too small or faint to see, so nothing stutters the first time it appears.
  warmUp() { this.warm = 4; }

  burst(x, z, color, scale = 1, sparks = 46) {
    const b = this.bursts[this.nextBurst]; this.nextBurst = (this.nextBurst + 1) % this.bursts.length;
    b.position.x = x; b.position.z = z; b.scale.setScalar(scale);
    b.material.uniforms.k.value = 0; b.material.uniforms.color.value.set(color);
    const c = new THREE.Color(color);
    for (let i = 0; i < sparks; i++) {
      const a = Math.random() * 6.283, s = rand(0.5, 2);
      this.sparks.emit(x, 0.09, z, Math.sin(a) * s, rand(0.5, 2.2), Math.cos(a) * s, i % 3 ? c : this.white, rand(0.45, 0.95));
    }
  }

  fountain(debris, x, y, z, count, { up = 2.4, out = 0.8, vx = 0, vz = 0, colors = null, life = 1.6, size = 1 } = {}) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.283, s = Math.random() * out;
      debris.emit(x, y, z, vx + Math.sin(a) * s, up * rand(0.45, 1), vz + Math.cos(a) * s, { life: life * rand(0.7, 1.2), size: size * rand(0.8, 1.2), color: colors ? colors[Math.floor(Math.random() * colors.length)] : undefined });
    }
  }

  pickup({ power, x, z }, walls) {
    this.burst(x, z, POWERS[power].color); this.sound.chime();
    if (power === 'nitro') this.sound.ignite();
    if (power === 'double') { this.fountain(this.coins, x, 0.08, z, 34, { up: 3, out: 1 }); this.sound.jackpot(); }
    if (power === 'shield') this.sound.powerUp();
    if (power === 'ice') { this.frost.start(x, z, walls); this.sound.freeze(); for (let i = 0; i < 22; i++) this.snow.emit(x, z, rand(-5, 5), rand(-5, 5), 1.2, 1.3); }
    if (power === 'portals') this.sound.powerUp();
    if (power === 'rain') { this.fountain(this.confetti, x, 0.1, z, 46, { up: 3.4, out: 1.9, colors: CONFETTI, life: 2 }); this.sound.thunder(); }
  }

  end(power, car) {
    if (power === 'nitro') { this.sound.thud(0.8); this.pop(car, 14); }
    else this.sound.powerDown();
  }

  // The shield took a crash.
  saved(car) {
    this.bubble.ripple(car); this.bubble.shatter(); this.sound.shatter();
    this.burst(car.x, car.z, POWERS.shield.color, 1.2, 60);
  }
  hit(car) { this.bubble.ripple(car); this.sound.zap(); }

  // A drift was banked while everything pays double: the bigger the drift, the bigger the payout.
  payout(car, points) { this.fountain(this.coins, car.x, 0.1 * car.scale, car.z, clamp(Math.round(points / 30), 14, 70), { up: 3.2, out: 1.1, vx: car.vx * car.scale * 0.6, vz: car.vz * car.scale * 0.6, life: 1.9 }); this.sound.jackpot(); }

  cone(e, car, double) {
    if (e.type === 'land') { this.sound.thud(0.22); for (let i = 0; i < 3; i++) this.snow.emit(e.x, e.z, rand(-1.5, 1.5), rand(-1.5, 1.5), 0.35, 0.7 * car.scale); return; }
    const smash = e.type === 'smash', k = car.scale;
    this.fountain(this.confetti, e.x, e.y + 0.05 * k, e.z, smash ? 36 : 8, { size: 1.25, up: smash ? 3.1 : 1.3, out: smash ? 1.6 : 0.7, vx: smash ? car.vx * k * 0.5 : 0, vz: smash ? car.vz * k * 0.5 : 0, colors: CONFETTI, life: 1.7 });
    if (!smash) { this.sound.pop(0, 0.35); return; }
    this.sound.pop(e.streak); this.popups.show(`+${RAIN.points * (double ? 2 : 1)}`, e.x, e.z);
    this.burst(e.x, e.z, POWERS.rain.color, 0.4 * k + 0.1, 12);
  }

  // A puff of fire and sparks out of the exhausts.
  pop(car, count) {
    const s = Math.sin(car.yaw), c = Math.cos(car.yaw), k = car.scale;
    for (let i = 0; i < count; i++) {
      const side = (i % 2 ? 0.048 : -0.048) * k, back = -0.23 * k, v = rand(0.8, 2.7), w = rand(-0.45, 0.45);
      this.sparks.emit(car.x + s * back + c * side, (0.03 + car.y) * k, car.z + c * back - s * side,
        car.vx * k - s * v + c * w, rand(0.1, 0.9), car.vz * k - c * v - s * w,
        [this.blue, this.white, this.orange][i % 3], rand(0.25, 0.7));
    }
  }

  lift() { this.tracks.last = [null, null]; this.grooves.last = [null, null]; }
  clear() {
    this.tracks.clear(); this.grooves.clear(); this.frost.clear(); this.coins.clear(); this.confetti.clear(); this.power = 0;
    for (const p of this.popups.list) p.age = 9;
  }

  // heat: how hard the rear tyres are sliding, 0 to 1.
  update(dt, now, car, powers, { throttle, playing, heat, head, rain }) {
    const warm = this.warm > 0; this.warm--; this.now = now;
    const nitro = powers.has('nitro'), ice = powers.has('ice'), double = powers.has('double'), k = car.scale;
    this.tokens.update(now, powers.tokens, k, warm);
    this.model.setGold(double, dt);
    this.bubble.update(dt, now, car, powers.has('shield'), powers.active.shield ?? 0, warm);
    this.frost.update(dt, now, ice, warm);
    this.rain.update(rain.cones, k); this.popups.update(dt, head, warm);

    const target = nitro ? 0.35 + 0.65 * throttle : 0;
    this.power += (target - this.power) * (1 - Math.exp(-dt * (nitro ? 16 : 22)));
    if (this.power < 0.01) this.power = 0;
    this.flames.visible = this.power > 0 || warm;
    this.flames.material.uniforms.power.value = this.power; this.flames.material.uniforms.now.value = now;

    const s = Math.sin(car.yaw), c = Math.cos(car.yaw);
    this.flare.visible = this.power > 0 || warm;
    this.flare.position.set(car.x - s * 0.33 * k, 0.005 + car.y * k, car.z - c * 0.33 * k); this.flare.scale.setScalar(k * (0.9 + 0.3 * this.power));
    this.flare.material.uniforms.k.value = this.power * (0.75 + 0.15 * Math.sin(now * 71) + 0.1 * Math.sin(now * 43));

    // One draining ring for each power that is on, the newest outside the others.
    let slot = 0;
    for (const t of this.timers) {
      const on = powers.has(t.power); t.ring.visible = on || warm;
      if (!on) { t.size = 1; t.ring.scale.setScalar(warm ? 1e-4 : k); continue; }
      t.size += (1 + slot++ * 0.13 - t.size) * (1 - Math.exp(-dt * 10));
      t.ring.position.set(car.x, 0.0045 + car.y * k, car.z); t.ring.scale.setScalar(k * t.size); t.ring.material.uniforms.k.value = powers.fraction(t.power);
    }

    const burning = nitro && playing && throttle > 0.1 && car.speed > 0.25, moving = playing && car.speed > 0.35 && !car.raised, scorch = burning && !car.raised;
    for (const i of [0, 1]) {
      const side = (i ? -0.083 : 0.083) * k, back = -0.125 * k;
      const x = car.x + c * side + s * back, z = car.z - s * side + c * back;
      const across = Math.abs(car.slip) > 0.9 ? [s, c] : [c, -s];
      this.tracks.add(i, x, z, across[0] * FIRE_TRACK.width * k, across[1] * FIRE_TRACK.width * k, scorch ? 0.55 + 0.45 * throttle : 0, now);
      this.grooves.add(i, x, z, across[0] * ICE_TRACK.width * k, across[1] * ICE_TRACK.width * k, ice && moving ? 0.45 + 0.4 * heat : 0, now);
      if (scorch && Math.random() < dt * 26) this.fire.emit(x, z, car.vx * k * 0.3, car.vz * k * 0.3, 1.15, 0.5 * k);
      if (ice && moving) {
        if (Math.random() < dt * (10 + 50 * heat)) this.snow.emit(x, z, car.vx * k * 0.8, car.vz * k * 0.8, 0.7 + 0.5 * heat, 0.9 * k);
        if (Math.random() < dt * (6 + 60 * heat)) this.sparks.emit(x, 0.01, z, car.vx * k * 0.5 + rand(-0.5, 0.5), rand(0.4, 1.5), car.vz * k * 0.5 + rand(-0.5, 0.5), Math.random() < 0.5 ? this.white : this.blue, rand(0.3, 0.7));
      }
    }
    this.due += burning ? dt * 85 * throttle : 0;
    if (this.due >= 2) { this.pop(car, Math.floor(this.due)); this.due %= 1; }

    // Coins pour off the tyres, most of all while drifting.
    this.coinDue += double && moving ? dt * (9 + 46 * heat) : 0;
    while (this.coinDue >= 1) {
      this.coinDue--; const i = Math.random() < 0.5 ? 1 : -1, side = 0.083 * i * k, back = -0.14 * k;
      this.coins.emit(car.x + c * side + s * back, 0.03 * k, car.z - s * side + c * back, car.vx * k * 0.45 - s * 0.4 + rand(-0.4, 0.4), rand(0.9, 2), car.vz * k * 0.45 - c * 0.4 + rand(-0.4, 0.4), { life: rand(0.9, 1.5), size: Math.max(0.6, k) });
      if (now - this.lastCoin > 0.09) { this.lastCoin = now; this.sound.coin(); }
    }

    for (const b of this.bursts) { const u = b.material.uniforms.k; u.value = Math.min(1, u.value + dt * 1.7); b.visible = u.value < 1 || warm; }
    this.sparks.update(dt); this.fire.update(dt); this.snow.update(dt); this.coins.update(dt); this.confetti.update(dt);
    this.sound.roar(playing ? this.power : 0);
  }
}
