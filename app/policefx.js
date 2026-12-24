// What the police look and sound like: the car, its light bar, the light on your floor and walls, and the siren.
import * as THREE from 'three';
import { createCar, weld } from './car.js';
import { SkidMarks } from './effects.js';
import { GLOW } from './particles.js';

const LIVERY = { police: true, base: '#f3f4f6', stripe: '#1b1d22', second: '#0c0d10', glow: '#3d6bff' };
const RED = '#ff1a1a', BLUE = '#1f55ff';
const shader = (vertexShader, fragmentShader, uniforms) => new THREE.ShaderMaterial({ ...GLOW, vertexShader, fragmentShader, uniforms });
const FLAT = 'varying vec2 q; void main() { q = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';

// Real police lights double-flash one side, then the other.
const flash = (t, side) => { const p = (t * 1.7 + side * 0.5) % 1; return p < 0.09 || (p > 0.16 && p < 0.25) || (p > 0.32 && p < 0.41) ? 1 : 0; };

class Siren {
  constructor(sound, index) { this.sound = sound; this.turn = index * 0.37; this.pitch = 1 + index * 0.06; }

  #start(c) {
    this.pan = new PannerNode(c, { panningModel: 'HRTF', refDistance: 0.9, rolloffFactor: 0.9 });
    this.pan.connect(this.sound.out);
    const horn = new BiquadFilterNode(c, { type: 'bandpass', frequency: 1500, Q: 0.9 });
    this.gain = new GainNode(c, { gain: 0 }); horn.connect(this.gain).connect(this.pan);
    this.voices = [['sawtooth', 0.6, 1], ['square', 0.25, 1.006]].map(([type, gain, ratio]) => {
      const o = new OscillatorNode(c, { type, frequency: 600 }); o.connect(new GainNode(c, { gain })).connect(horn); o.start(); return { o, ratio };
    });
    const low = new BiquadFilterNode(c, { type: 'lowpass', frequency: 700, Q: 1 });
    this.hum = new GainNode(c, { gain: 0 }); low.connect(this.hum).connect(this.pan);
    this.motor = new OscillatorNode(c, { type: 'sawtooth', frequency: 80 }); this.motor.connect(low); this.motor.start();
  }

  // loud: 0 to 1. close: 0 to 1, from a long wail to a quick yelp.
  update(dt, loud, close, speed, at) {
    const c = this.sound.ctx; if (!c || (!this.gain && !loud)) return;
    if (!this.gain) this.#start(c);
    this.turn += dt * (0.32 + (close > 0.5 ? 2.6 : 0));
    const t = c.currentTime, set = (p, v, k = 0.03) => p.setTargetAtTime(v, t, k), sweep = 0.5 - 0.5 * Math.cos(this.turn * 6.283);
    for (const { o, ratio } of this.voices) set(o.frequency, (620 + 760 * sweep) * ratio * this.pitch, 0.015);
    set(this.gain.gain, loud * 0.42, 0.08); set(this.hum.gain, speed ? Math.min(0.12, 0.03 + speed * 0.035) * Math.min(1, loud * 2) : 0, 0.05); set(this.motor.frequency, 75 + speed * 95);
    set(this.pan.positionX, at.x); set(this.pan.positionY, at.y); set(this.pan.positionZ, at.z);
  }
}

// One police car and everything that moves with it.
class Cruiser {
  constructor(index, sound) {
    this.index = index; this.group = new THREE.Group(); this.siren = new Siren(sound, index); this.model = createCar({ paints: [LIVERY], number: 'POLICE', simple: true });
    this.rub = 0; this.marks = new SkidMarks(300); this.group.add(this.model.root, this.marks.mesh); this.at = new THREE.Vector3();
    const { body, root } = this.model, bar = new THREE.Group(), bumper = new THREE.Group(); bar.position.set(0, 0.1235, -0.035); body.add(bar, bumper);
    const box = (w, h, d, material, x, y, z, parent = bar) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); m.position.set(x, y, z); parent.add(m); };
    const black = new THREE.MeshStandardMaterial({ color: '#101114', roughness: 0.5 });
    box(0.112, 0.005, 0.026, black, 0, 0.0035, 0); box(0.010, 0.012, 0.022, black, 0, 0.011, 0);
    for (const x of [-0.034, 0.034]) box(0.005, 0.030, 0.006, black, x, 0.038, 0.221, bumper);
    for (const y of [0.030, 0.050]) box(0.092, 0.005, 0.005, black, 0, y, 0.224, bumper);
    weld(bar); weld(bumper);
    this.lamps = [[RED, 1], [BLUE, -1]].map(([color, side]) => {
      const lens = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.3, roughness: 0.25 });
      box(0.045, 0.013, 0.023, lens, 0.029 * side, 0.0125, 0);
      // A soft bloom that always faces you.
      const bloom = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shader(
        'varying vec2 q; uniform float size; void main() { q = uv * 2. - 1.; vec4 at = modelViewMatrix * vec4(0., 0., 0., 1.); at.xy += position.xy * size; at.z += .02; gl_Position = projectionMatrix * at; }',
        'varying vec2 q; uniform vec3 color; uniform float k; void main() { float r = length(q), a = exp(-r * r * 7.) * (1. - smoothstep(.75, 1., r)) * k; if (a < .004) discard; gl_FragColor = vec4(mix(color, vec3(1.), exp(-r * r * 45.) * .7) * a, a * .35); }',
        { color: { value: new THREE.Color(color) }, k: { value: 0 }, size: { value: 0.2 } }));
      bloom.position.set(0.029 * side, 0.015, 0); bloom.renderOrder = 8; bloom.frustumCulled = false; bar.add(bloom);
      return { lens, bloom, lit: 0 };
    });
    root.traverse(m => { m.castShadow = false; }); // the shadow only covers the floor by your own car
    root.visible = false;

    // Red and blue sweeping over the floor, and flashing on the wall they are about to come through.
    const light = { red: { value: 0 }, blue: { value: 0 }, turn: { value: 0 }, k: { value: 0 } };
    const colors = 'varying vec2 q; uniform float red, blue, turn, k; const vec3 R = vec3(1., .05, .04), B = vec3(.05, .20, 1.);';
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4).rotateX(-Math.PI / 2), shader(FLAT, `${colors}
      void main() { float r = length(q), way = atan(q.x, q.y) - turn, fall = pow(max(0., 1. - r), 1.7) * k;
      float beamR = pow(max(0., cos(way)), 5.), beamB = pow(max(0., -cos(way)), 5.);
      vec3 c = R * (beamR * .62 + red * .34) + B * (beamB * .75 + blue * .42); c *= fall;
      float a = max(c.r, max(c.g, c.b)); if (a < .004) discard; gl_FragColor = vec4(c, a * .30); }`, { ...light, k: { value: 0 } }));
    this.floor.position.y = 0.0025; this.floor.renderOrder = 2;
    this.wall = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.9).translate(0, 0.45, 0), shader(FLAT, `${colors}
      void main() { vec2 p = vec2(q.x, (q.y + 1.) * .5); float side = smoothstep(-.25, .25, q.x), fall = pow(max(0., 1. - length(p)), 1.4) * k;
      vec3 c = (R * red * (1. - side) + B * blue * side) * 1.25 * fall;
      float gap = smoothstep(.02, .0, abs(length(vec2(q.x * 1.3, p.y * .9)) - .2)) * k * .5; c += vec3(gap) * (red + blue) * .6;
      float a = max(c.r, max(c.g, c.b)); if (a < .004) discard; gl_FragColor = vec4(c, a * .35); }`, { ...light, k: { value: 0 } }));
    this.wall.renderOrder = 3; this.light = light; this.group.add(this.floor, this.wall); this.floor.visible = this.wall.visible = false;
    // Hides the part of the car that is still inside the wall.
    this.mask = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.4).translate(0, 1.15, 0), new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
    this.mask.renderOrder = -10; this.mask.visible = false; this.group.add(this.mask);
  }

  clear() { this.marks.clear(); this.marks.last = [null, null]; this.model.root.visible = this.floor.visible = this.wall.visible = this.mask.visible = false; this.wall.material.uniforms.k.value = 0; }

  // unit: its place in the chase. loud: 0 to 1. waiting: the siren before anyone is in sight.
  update(dt, now, unit, { car, head, smoke, playing, y, warm, loud, waiting }) {
    const cop = unit.car, { root } = this.model, { here, door } = unit, k = Math.max(0.001, unit.size) * cop.scale, beat = now + this.index * 0.21;
    const red = flash(beat, 0), blue = flash(beat, 1); this.light.red.value = red; this.light.blue.value = blue; this.light.turn.value = beat * 7;
    root.visible = this.floor.visible = here || warm;
    if (here) {
      this.model.sync(cop, unit.input, playing ? dt : 0); root.scale.setScalar(k);
      const s = Math.sin(cop.yaw), c = Math.cos(cop.yaw), slide = unit.spin > 0 || unit.whip > 0 ? 2 : Math.abs(cop.slip) * 5 + cop.rearSlip * 0.6, hard = unit.mode === 'hunt' ? Math.min(1, Math.max(0, slide - 0.9)) : 0;
      this.rub += (hard - this.rub) * Math.min(1, dt * 6); const rub = this.rub > 0.12 ? this.rub : 0; // eased, so the marks don't break up
      if (playing) for (const i of [0, 1]) {
        const side = (i ? -0.083 : 0.083) * cop.scale, back = -0.125 * cop.scale, x = cop.x + c * side + s * back, z = cop.z - s * side + c * back;
        this.marks.add(i, x, z, c * 0.012 * cop.scale, -s * 0.012 * cop.scale, rub * 0.4, now);
        if (Math.random() < rub * dt * 12) smoke.emit(x, z, cop.vx * cop.scale, cop.vz * cop.scale, 0.5, cop.scale);
      }
    } else if (warm) { root.position.set(car.x, 0, car.z); root.scale.setScalar(0.001); }
    this.lamps.forEach((lamp, i) => {
      lamp.lit += ((i ? blue : red) - lamp.lit) * Math.min(1, dt * 40);
      lamp.lens.emissiveIntensity = 0.35 + lamp.lit * 4.5; lamp.bloom.material.uniforms.k.value = lamp.lit * 0.95; lamp.bloom.material.uniforms.size.value = 0.24 * k;
    });
    this.floor.position.x = here ? cop.x : car.x; this.floor.position.z = here ? cop.z : car.z; this.floor.scale.setScalar(here ? Math.max(0.5, cop.scale) : 0.001);
    this.floor.material.uniforms.k.value = here ? unit.size : 0.01;

    // The wall it comes through lights up first.
    const u = this.wall.material.uniforms, open = door && !door.open && (unit.mode === 'door' || unit.mode === 'enter');
    u.k.value += ((open ? 1 : 0) - u.k.value) * Math.min(1, dt * (open ? 6 : 2.5)); this.wall.visible = u.k.value > 0.01 || warm;
    this.mask.visible = !!open && here;
    if (open) for (const [mesh, out] of [[this.mask, 0.01], [this.wall, 0.03]]) { mesh.position.set(door.x + door.nx * out, 0, door.z + door.nz * out); mesh.rotation.y = Math.atan2(door.nx, door.nz); }
    if (open) this.wall.scale.setScalar(Math.max(0.6, car.scale)); else if (warm) this.wall.position.set(car.x, 0, car.z);

    // Until you can see them, the siren comes from behind you.
    const { at } = this;
    if (here) at.set(cop.x, y + 0.1, cop.z);
    else if (door) at.set(door.x, y + 0.1, door.z);
    else if (waiting) { at.set(0, 0, 1).applyQuaternion(head.quaternion).setY(0).normalize().multiplyScalar(2.2).add(head.position); at.y = y + 0.3; }
    this.siren.update(dt, here || door || waiting ? loud : 0, unit.mode === 'hunt' ? 1 - Math.min(1, unit.gap / 1.1) : 0, here && playing ? cop.speed : 0, at);
  }
}

export class PoliceFX {
  constructor(sound) {
    this.cars = [0, 1, 2].map(i => new Cruiser(i, sound)); this.group = new THREE.Group(); this.group.add(...this.cars.map(c => c.group));
    this.white = new THREE.Color('#fff'); this.hot = new THREE.Color('#ffb347');
  }

  clear() { for (const c of this.cars) c.clear(); }

  #cloud(smoke, x, z, k, count, speed) { for (let i = 0; i < count; i++) { const a = Math.random() * 6.283, s = speed * (0.3 + Math.random() * 0.7); smoke.emit(x, z, Math.sin(a) * s, Math.cos(a) * s, 1, k * 1.5); } }
  arrive(door, index, car, smoke) { for (let i = 0; i < 20; i++) { const out = Math.random() * 4, across = (Math.random() - 0.5) * 4; smoke.emit(door.x, door.z, door.nx * out + door.nz * across, door.nz * out - door.nx * across, 1, 1.4 * car.scale); } this.cars[index].marks.last = [null, null]; }
  vanish(car, smoke) { this.#cloud(smoke, car.x, car.z, car.scale, 34, 6); }
  puff({ x, z }, scale, smoke) { this.#cloud(smoke, x, z, scale, 10, 3); }
  clash({ x, z, power }, sparks) { for (let i = 0; i < 10 + power * 14; i++) { const a = Math.random() * 6.283, s = 0.4 + Math.random() * 1.6; sparks.emit(x, 0.05, z, Math.sin(a) * s, 0.3 + Math.random() * 1.4, Math.cos(a) * s, i % 3 ? this.hot : this.white, 0.25 + Math.random() * 0.4); } }

  update(dt, now, chase, view) {
    const { units } = chase, count = Math.max(1, units.filter(u => u.here || u.door).length);
    const loud = (!chase.taking ? 0 : !view.playing ? 0.12 : chase.state === 'siren' ? Math.min(1, 0.25 + chase.age * 0.35) : 0.75) / Math.sqrt(count);
    this.cars.forEach((c, i) => c.update(dt, now, units[i], { ...view, loud, waiting: i === 0 && chase.state === 'siren' }));
  }
}
