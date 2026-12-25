import * as THREE from 'three';
import { Music } from './music.js';

// Tyre marks: a ring buffer of quads that fade with age. A custom `fragment` can use a (faded
// strength), strength, edge (0..1 across the mark), at (floor position) and now.
const RUBBER = { life: 30, fade: 10, fragment: 'if (a < .01) discard; gl_FragColor = vec4(.03, .03, .035, a);' };
export class SkidMarks {
  constructor(count = 1800, { life, fade, fragment, width, head = '', uniforms = {}, ...material } = RUBBER) {
    this.count = count; this.next = 0; this.last = [null, null];
    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(count * 18), 3).setUsage(THREE.DynamicDrawUsage);
    this.mark = new THREE.BufferAttribute(new Float32Array(count * 12).fill(-999), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.position); g.setAttribute('mark', this.mark);
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...material,
      uniforms: { now: { value: 0 }, ...uniforms },
      vertexShader: `attribute vec2 mark; uniform float now; varying float a, strength, edge; varying vec2 at;
        void main() { a = mark.y * clamp((${life.toFixed(2)} - (now - mark.x)) / ${fade.toFixed(2)}, 0., 1.);
        int corner = gl_VertexID % 6; edge = corner == 0 || corner == 2 || corner == 3 ? 0. : 1.;
        strength = mark.y; at = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `${head} uniform float now; varying float a, strength, edge; varying vec2 at; void main() { ${fragment} }`,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
  }

  // wheel: 0 or 1; strength 0 lifts the pen.
  add(wheel, x, z, sideX, sideZ, strength, now) {
    this.material.uniforms.now.value = now;
    const cur = [x + sideX, z + sideZ, x - sideX, z - sideZ, strength];
    const prev = this.last[wheel];
    if (strength <= 0) { this.last[wheel] = null; return; }
    if (!prev) { this.last[wheel] = cur; return; }
    const step = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
    if (step < 0.006) return;
    this.last[wheel] = cur;
    if (step > 0.4) return;
    const i = this.next; this.next = (i + 1) % this.count;
    const y = 0.0018, [a, b, c, d, s0] = prev, [e, f, g, h, s1] = cur;
    this.position.array.set([a, y, b, c, y, d, e, y, f, e, y, f, c, y, d, g, y, h], i * 18);
    this.mark.array.set([now, s0, now, s0, now, s1, now, s1, now, s0, now, s1], i * 12);
    this.position.addUpdateRange(i * 18, 18); this.position.needsUpdate = true;
    this.mark.addUpdateRange(i * 12, 12); this.mark.needsUpdate = true;
  }

  clear() {
    this.last = [null, null]; this.mark.array.fill(-999);
    this.mark.addUpdateRange(0, this.mark.array.length); this.mark.needsUpdate = true;
  }
}

const PALE = { fragment: `
  float r = length(q) * 2., lumps = .8 + .2 * sin(q.x * 13. + seed * 5.) * sin(q.y * 11. - seed * 3.);
  float alpha = a * smoothstep(1., .1, r) * lumps;
  if (alpha < .004) discard; gl_FragColor = vec4(vec3(.93, .94, .96), alpha);` };

export class Smoke {
  constructor(count = 220, { fragment, head = '', ...material } = PALE) {
    this.count = count; this.next = 0;
    this.p = Array.from({ length: count }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, a: 0 }));
    const g = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv);
    this.center = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('center', this.center); g.setAttribute('look', this.look);
    g.instanceCount = count;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, ...material,
      vertexShader: `attribute vec3 center; attribute vec3 look; varying vec2 q; varying float a; varying float seed;
        void main() { q = uv - .5; a = look.y; seed = look.z;
        float s = sin(look.z), c = cos(look.z);
        vec4 mv = modelViewMatrix * vec4(center, 1.);
        mv.xy += mat2(c, s, -s, c) * position.xy * look.x;
        gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `${head} varying vec2 q; varying float a; varying float seed; void main() { ${fragment} }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
  }

  emit(x, z, vx, vz, amount, scale) {
    const p = this.p[this.next]; this.next = (this.next + 1) % this.count;
    const j = () => Math.random() - 0.5;
    Object.assign(p, {
      age: 0, life: 0.7 + Math.random() * 0.8, x: x + j() * 0.03 * scale, y: 0.014 * scale, z: z + j() * 0.03 * scale,
      vx: vx * 0.25 + j() * 0.25, vy: 0.08 + Math.random() * 0.14, vz: vz * 0.25 + j() * 0.25,
      size: (0.05 + Math.random() * 0.03) * scale, grow: (0.16 + Math.random() * 0.14) * scale, a: 0.34 * amount, seed: Math.random() * 6.28,
    });
  }

  update(dt) {
    this.p.forEach((p, i) => {
      p.age += dt;
      const t = p.age / p.life;
      if (t < 1) {
        const k = Math.exp(-2.4 * dt);
        p.vx *= k; p.vz *= k; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        this.center.setXYZ(i, p.x, p.y, p.z);
        this.look.setXYZ(i, p.size + p.grow * Math.sqrt(t), p.a * (1 - t) * Math.min(1, t * 9), p.seed + t * 0.7);
      } else this.look.setXYZ(i, 0, 0, 0);
    });
    this.center.needsUpdate = this.look.needsUpdate = true;
  }
}

// All sound is synthesised, and placed in space at the car.
export class Sound {
  music = new Music();

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const c = this.ctx = new Ctx();
    c.resume();
    this.pan = new PannerNode(c, { panningModel: 'HRTF', refDistance: 0.8, rolloffFactor: 0.9 });
    const master = this.out = new GainNode(c, { gain: 0.8 });
    const mix = new DynamicsCompressorNode(c);
    this.pan.connect(master).connect(mix).connect(c.destination);
    this.music.start(c, mix);

    this.motorGain = new GainNode(c, { gain: 0 });
    this.motorTone = new BiquadFilterNode(c, { type: 'lowpass', frequency: 900, Q: 1.5 });
    this.motorTone.connect(this.motorGain).connect(this.pan);
    this.motor = [['sawtooth', 0.5], ['square', 0.22], ['triangle', 0.35]].map(([type, gain]) => {
      const o = new OscillatorNode(c, { type }); o.connect(new GainNode(c, { gain })).connect(this.motorTone); o.start(); return o;
    });

    const len = c.sampleRate * 2;
    this.noise = new AudioBuffer({ length: len, sampleRate: c.sampleRate });
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const hiss = new AudioBufferSourceNode(c, { buffer: this.noise, loop: true });
    this.squealTone = new BiquadFilterNode(c, { type: 'bandpass', frequency: 1500, Q: 5 });
    this.squealGain = new GainNode(c, { gain: 0 });
    hiss.connect(this.squealTone).connect(this.squealGain).connect(this.pan); hiss.start();
  }

  update(car, throttle, y, active, head) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime, set = (p, v, k = 0.03) => p.setTargetAtTime(v, t, k);
    const revs = Math.abs(car.wheel);
    const f = 70 + revs * 190;
    set(this.motor[0].frequency, f); set(this.motor[1].frequency, f * 2.01); set(this.motor[2].frequency, f * 5.03);
    set(this.motorTone.frequency, 500 + revs * 620);
    set(this.motorGain.gain, active ? Math.min(0.17, revs * 0.03 + throttle * 0.05) : 0);
    const scrub = active ? Math.min(1, Math.max(0, car.rearSlip - 0.7) / 2.2) * Math.min(1, car.speed * 1.6) : 0;
    set(this.squealGain.gain, scrub * (car.onIce ? 0.12 : 0.55), 0.05); set(this.squealTone.frequency, 1100 + car.speed * 420, 0.08);
    set(this.pan.positionX, car.x); set(this.pan.positionY, y); set(this.pan.positionZ, car.z);
    const L = c.listener;
    if (head && L.positionX) {
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(head.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(head.quaternion);
      L.positionX.value = head.position.x; L.positionY.value = head.position.y; L.positionZ.value = head.position.z;
      L.forwardX.value = fwd.x; L.forwardY.value = fwd.y; L.forwardZ.value = fwd.z;
      L.upX.value = up.x; L.upY.value = up.y; L.upZ.value = up.z;
    }
  }

  thud(power) {
    const c = this.ctx; if (!c) return;
    const src = new AudioBufferSourceNode(c, { buffer: this.noise });
    const tone = new BiquadFilterNode(c, { type: 'lowpass', frequency: 260 + power * 260 });
    const g = new GainNode(c, { gain: Math.min(1, power * 0.6) });
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.16);
    src.connect(tone).connect(g).connect(this.pan); src.start(0, Math.random(), 0.18);
  }

  // The steady roar of nitro, from 0 to 1.
  roar(power) {
    const c = this.ctx; if (!c) return;
    if (!this.roarGain) {
      if (!power) return;
      const src = new AudioBufferSourceNode(c, { buffer: this.noise, loop: true, playbackRate: 0.6 });
      this.roarTone = new BiquadFilterNode(c, { type: 'bandpass', frequency: 500, Q: 0.6 }); this.roarGain = new GainNode(c, { gain: 0 });
      src.connect(this.roarTone).connect(this.roarGain).connect(this.pan); src.start();
    }
    this.roarGain.gain.setTargetAtTime(power * 0.75, c.currentTime, 0.04);
    this.roarTone.frequency.setTargetAtTime(380 + power * 700, c.currentTime, 0.06);
  }

  ignite() {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime, src = new AudioBufferSourceNode(c, { buffer: this.noise });
    const tone = new BiquadFilterNode(c, { type: 'lowpass', frequency: 300, Q: 3 }), g = new GainNode(c, { gain: 0.001 });
    tone.frequency.exponentialRampToValueAtTime(4200, t + 0.22); tone.frequency.exponentialRampToValueAtTime(300, t + 0.75);
    g.gain.exponentialRampToValueAtTime(0.9, t + 0.07); g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
    src.connect(tone).connect(g).connect(this.pan); src.start(0, 0, 0.85);
  }

  chime(notes = [784, 1047, 1568]) {
    const c = this.ctx; if (!c) return;
    notes.forEach((frequency, i) => {
      const t = c.currentTime + i * 0.07, o = new OscillatorNode(c, { type: 'triangle', frequency }), g = new GainNode(c, { gain: 0 });
      g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      o.connect(g).connect(this.pan); o.start(t); o.stop(t + 0.3);
    });
  }

  // Building blocks for one-off sounds: a sliding note, and a sliding burst of noise.
  #note(from, to, length, gain, { type = 'sine', at = 0 } = {}) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + at, o = new OscillatorNode(c, { type, frequency: from }), g = new GainNode(c, { gain: 0 });
    o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + length);
    o.connect(g).connect(this.pan); o.start(t); o.stop(t + length + 0.02);
  }
  #hiss(type, from, to, length, gain, { at = 0, Q = 1 } = {}) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + at, src = new AudioBufferSourceNode(c, { buffer: this.noise }), tone = new BiquadFilterNode(c, { type, frequency: from, Q }), g = new GainNode(c, { gain: 0 });
    tone.frequency.setValueAtTime(from, t); tone.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(tone).connect(g).connect(this.pan); src.start(t, Math.random(), length + 0.02);
  }

  // Racing: the start lights, a boost strip, and the crowd when you beat your ghost.
  light(green) { const f = green ? 1175 : 587; this.#note(f, f, green ? 0.55 : 0.2, 0.16, { type: 'square' }); this.#note(f / 2, f / 2, green ? 0.55 : 0.2, 0.2); }
  strip() { this.#note(220, 1250, 0.28, 0.16, { type: 'sawtooth' }); this.#hiss('bandpass', 700, 4200, 0.35, 0.35, { Q: 1.5 }); }
  cheer(power = 1) {
    if (!this.ctx) return;
    for (const [at, f, g] of [[0, 900, 0.16], [0.12, 1400, 0.2], [0.35, 1100, 0.18], [0.7, 1500, 0.13], [1.1, 1000, 0.09]]) this.#hiss('bandpass', f, f * 1.15, 1.5, g * power, { at, Q: 0.8 });
    for (let i = 0; i < 34; i++) this.#hiss('bandpass', 1300 + Math.random() * 900, 900, 0.045, 0.16 * power * (1 - i / 50), { at: 0.1 + i * 0.055 + Math.random() * 0.05, Q: 1.4 });
    for (let i = 0; i < 6; i++) { const f = 430 + Math.random() * 330, at = 0.05 + Math.random() * 0.6; this.#note(f, f * 1.7, 0.5, 0.035 * power, { type: 'sawtooth', at }); }
    this.#note(1500, 2600, 0.22, 0.05 * power, { at: 0.5 }); this.#note(2600, 1700, 0.3, 0.05 * power, { at: 0.74 });
  }
  coin() { const f = 1900 + Math.random() * 500; this.#note(f, f, 0.05, 0.06, { type: 'square' }); this.#note(f * 1.34, f * 1.34, 0.18, 0.06, { type: 'square', at: 0.05 }); }
  jackpot() { for (let i = 0; i < 9; i++) { const f = [1568, 1976, 2349, 3136][i % 4]; this.#note(f, f, 0.16, 0.08, { type: 'square', at: 0.08 + i * 0.055 }); } }
  powerUp() { this.#note(140, 900, 0.5, 0.25, { type: 'sawtooth' }); this.#note(280, 1800, 0.55, 0.12, { at: 0.04 }); this.#hiss('bandpass', 500, 5000, 0.5, 0.25, { Q: 3 }); }
  powerDown() { this.#note(700, 130, 0.4, 0.14, { type: 'triangle' }); }
  zap() { this.#note(1500, 180, 0.16, 0.16, { type: 'sawtooth' }); this.#hiss('highpass', 5000, 1800, 0.12, 0.3); }
  shatter() {
    this.#hiss('highpass', 2500, 6500, 0.5, 0.7); this.#note(420, 60, 0.5, 0.4, { type: 'sawtooth' });
    for (let i = 0; i < 12; i++) { const f = 2000 + Math.random() * 4200; this.#note(f, f * 0.92, 0.12 + Math.random() * 0.25, 0.09, { at: 0.03 + Math.random() * 0.4 }); }
  }
  freeze() {
    this.#hiss('bandpass', 7500, 1400, 0.9, 0.5, { Q: 2 });
    for (let i = 0; i < 16; i++) this.#hiss('highpass', 4500, 7500, 0.03, 0.5, { at: Math.random() * 0.8 });
    [2637, 3136, 3951, 4699].forEach((f, i) => this.#note(f, f, 0.5, 0.06, { at: i * 0.09 }));
  }
  thunder() { this.#hiss('lowpass', 900, 60, 1.3, 1); this.#hiss('lowpass', 500, 50, 1.1, 0.6, { at: 0.25 }); }
  // Each smash in a row plays one step higher.
  pop(streak = 1, gain = 1) {
    const f = 392 * 2 ** ([0, 2, 4, 7, 9][streak % 5] / 12 + Math.min(2, Math.floor(streak / 5)));
    this.#hiss('bandpass', 1900, 500, 0.1, 0.7 * gain, { Q: 0.8 }); this.#note(f, f * 1.02, 0.22, 0.22 * gain, { type: 'triangle' }); this.#note(f * 2, f * 2, 0.16, 0.08 * gain, { at: 0.03 });
  }

  jump(power = 1) { this.#hiss('bandpass', 350, 1500, 0.32, 0.3 * power, { Q: 1.6 }); }
  land(power = 1) { this.thud(0.5 + power * 0.5); this.#hiss('bandpass', 1300, 500, 0.14, 0.22 * power, { Q: 1.2 }); this.#note(150, 62, 0.16, 0.3 * power); }

  portalOpen() { this.#hiss('bandpass', 200, 3200, 0.7, 0.6, { Q: 4 }); this.#note(90, 520, 0.7, 0.3, { type: 'sawtooth' }); this.#note(1175, 2349, 0.5, 0.07, { at: 0.2 }); }
  warp() {
    this.#hiss('bandpass', 5000, 300, 0.35, 0.9, { Q: 3 }); this.#note(1600, 90, 0.3, 0.3, { type: 'sawtooth' });
    this.#hiss('bandpass', 400, 6000, 0.3, 0.7, { Q: 3, at: 0.16 }); this.#note(120, 1400, 0.24, 0.2, { type: 'square', at: 0.16 });
  }
  // A rising run for each link, in the same key as the music.
  levelUp(level) { [0, 3, 7, 10, 12, 15, 19].slice(0, level + 2).forEach((n, i) => { const f = 392 * 2 ** (n / 12); this.#note(f, f * 1.01, 0.16, 0.13, { type: 'square', at: i * 0.045 }); }); }

  silence() { this.music.stop(); this.ctx?.suspend(); }
}
