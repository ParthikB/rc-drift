import * as THREE from 'three';

// Tyre marks: a ring buffer of quads that fade with age.
export class SkidMarks {
  constructor(count = 1800) {
    this.count = count; this.next = 0; this.last = [null, null];
    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(count * 18), 3).setUsage(THREE.DynamicDrawUsage);
    this.mark = new THREE.BufferAttribute(new Float32Array(count * 12).fill(-999), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.position); g.setAttribute('mark', this.mark);
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { now: { value: 0 } },
      vertexShader: `attribute vec2 mark; uniform float now; varying float a;
        void main() { a = mark.y * clamp((30. - (now - mark.x)) / 10., 0., 1.);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `varying float a; void main() { if (a < .01) discard; gl_FragColor = vec4(.03, .03, .035, a); }`,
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

export class Smoke {
  constructor(count = 220) {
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
      transparent: true, depthWrite: false,
      vertexShader: `attribute vec3 center; attribute vec3 look; varying vec2 q; varying float a; varying float seed;
        void main() { q = uv - .5; a = look.y; seed = look.z;
        float s = sin(look.z), c = cos(look.z);
        vec4 mv = modelViewMatrix * vec4(center, 1.);
        mv.xy += mat2(c, s, -s, c) * position.xy * look.x;
        gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 q; varying float a; varying float seed;
        void main() { float r = length(q) * 2.;
        float lumps = .8 + .2 * sin(q.x * 13. + seed * 5.) * sin(q.y * 11. - seed * 3.);
        float alpha = a * smoothstep(1., .1, r) * lumps;
        if (alpha < .004) discard; gl_FragColor = vec4(vec3(.93, .94, .96), alpha); }`,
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
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const c = this.ctx = new Ctx();
    c.resume();
    this.pan = new PannerNode(c, { panningModel: 'HRTF', refDistance: 0.8, rolloffFactor: 0.9 });
    const master = new GainNode(c, { gain: 0.8 });
    this.pan.connect(master).connect(new DynamicsCompressorNode(c)).connect(c.destination);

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
    set(this.squealGain.gain, scrub * 0.55, 0.05); set(this.squealTone.frequency, 1100 + car.speed * 420, 0.08);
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

  silence() { this.ctx?.suspend(); }
}
