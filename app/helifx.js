// What the police helicopter looks and sounds like: the machine, its searchlight and its rotor.
import * as THREE from 'three';
import { weld } from './car.js';
import { GLOW } from './particles.js';

const RED = '#ff1a1a', BLUE = '#1f55ff', LAMP = new THREE.Vector3(0, -0.052, 0.085); // where the searchlight hangs
const WIDE = 1.3; // the light is drawn wider than its middle, which is what has to touch the middle of the car
const glow = (vertexShader, fragmentShader, uniforms) => new THREE.ShaderMaterial({ ...GLOW, vertexShader, fragmentShader, uniforms });
const FLAT = 'varying vec2 q; void main() { q = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';

function lettering() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.font = '800 104px "Avenir Next", "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('POLICE', 256, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

class Rotor {
  constructor(sound) { this.sound = sound; }

  #start(c) {
    this.pan = new PannerNode(c, { panningModel: 'HRTF', refDistance: 1, rolloffFactor: 0.8 }); this.pan.connect(this.sound.out);
    this.gain = new GainNode(c, { gain: 0 }); this.gain.connect(this.pan);
    // Air, chopped up by the blades, over a low thump and a turbine's whine.
    const air = new AudioBufferSourceNode(c, { buffer: this.sound.noise, loop: true, playbackRate: 0.7 }), low = new BiquadFilterNode(c, { type: 'lowpass', frequency: 620, Q: 0.8 }), chop = new GainNode(c, { gain: 0.5 });
    this.beat = new OscillatorNode(c, { type: 'sawtooth', frequency: 12.5 }); this.beat.connect(new GainNode(c, { gain: -0.5 })).connect(chop.gain);
    air.connect(low).connect(chop).connect(this.gain);
    const thump = new OscillatorNode(c, { type: 'triangle', frequency: 62 }); thump.connect(new GainNode(c, { gain: 0.5 })).connect(chop);
    const whine = new OscillatorNode(c, { type: 'triangle', frequency: 1180 }); whine.connect(new GainNode(c, { gain: 0.018 })).connect(this.gain);
    for (const s of [air, this.beat, thump, whine]) s.start();
  }

  update(loud, push, at) {
    const c = this.sound.ctx; if (!c || (!this.gain && !loud)) return;
    if (!this.gain) this.#start(c);
    const t = c.currentTime, set = (p, v, k = 0.05) => p.setTargetAtTime(v, t, k);
    set(this.gain.gain, loud * 0.62, 0.15); set(this.beat.frequency, 12.5 + push * 1.6, 0.2);
    set(this.pan.positionX, at.x); set(this.pan.positionY, at.y); set(this.pan.positionZ, at.z);
  }
}

export class HelicopterFX {
  constructor(sound) {
    this.rotor = new Rotor(sound); this.group = new THREE.Group(); this.at = new THREE.Vector3(); this.lamp = new THREE.Vector3(); this.on = 0; this.red = 0; this.turn = 0;
    const model = this.model = new THREE.Group(), shell = new THREE.Group(); model.add(shell); model.rotation.order = 'YXZ'; this.group.add(model);
    const paint = (color, roughness = 0.35, metalness = 0.1) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
    const navy = paint('#22408f'), white = paint('#f1f3f6'), black = paint('#14161a', 0.6), glass = paint('#0a0f18', 0.08, 0.5);
    const put = (geometry, material, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); shell.add(m); return m; };
    const ball = (w, h, d) => new THREE.SphereGeometry(1, 28, 20).scale(w, h, d), box = (w, h, d) => new THREE.BoxGeometry(w, h, d), tube = (a, b, l) => new THREE.CylinderGeometry(a, b, l, 14);
    put(ball(0.050, 0.048, 0.092), navy, 0, 0, 0); put(ball(0.0455, 0.0415, 0.064), glass, 0, 0.0075, 0.040); // cabin, windscreen
    put(box(0.0035, 0.066, 0.012), navy, 0, 0.018, 0.086, -0.75);
    put(ball(0.030, 0.021, 0.062), white, 0, 0.046, -0.020); put(tube(0.0065, 0.009, 0.026), black, 0, 0.072, -0.008); put(tube(0.011, 0.011, 0.006), black, 0, 0.084, -0.008); // engine and mast
    put(tube(0.0075, 0.019, 0.185), navy, 0, 0.018, -0.162, -Math.PI / 2 + 0.03); put(box(0.0045, 0.062, 0.030), white, 0, 0.040, -0.258, -0.42); put(box(0.088, 0.0035, 0.021), white, 0, 0.022, -0.214);
    for (const s of [1, -1]) {
      put(tube(0.0033, 0.0033, 0.165), black, s * 0.043, -0.070, 0.004, Math.PI / 2); put(tube(0.0033, 0.0033, 0.024), black, s * 0.043, -0.0655, 0.092, 1.0);
      for (const z of [0.036, -0.036]) put(tube(0.0028, 0.0028, 0.040), black, s * 0.037, -0.054, z, 0, 0, s * 0.42);
    }
    put(tube(0.0135, 0.0175, 0.020), black, LAMP.x, LAMP.y + 0.006, LAMP.z - 0.006, 0.5);
    weld(shell);
    const words = new THREE.MeshBasicMaterial({ map: lettering(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const s of [1, -1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.074, 0.0185), words); m.position.set(s * 0.0505, -0.008, -0.022); m.rotation.y = s * (Math.PI / 2 + 0.10); model.add(m); }
    // Blades too fast to see one by one: a faint disc with a few smears in it.
    const blur = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { turn: { value: 0 } }, vertexShader: FLAT,
      fragmentShader: `varying vec2 q; uniform float turn; void main() { float r = length(q); if (r > 1.) discard; float w = fract((atan(q.x, q.y) + turn) / 6.2832 * 3.), smear = pow(w, 7.) * .62;
        float edge = smoothstep(.95, .985, r) * (1. - smoothstep(.985, 1., r)); gl_FragColor = vec4(mix(vec3(.05), vec3(.95, .85, .3), edge), (.10 + smear) * (1. - smoothstep(.985, 1., r)) + edge * .22); }` });
    this.disc = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46).rotateX(-Math.PI / 2), blur()); this.disc.position.set(0, 0.088, -0.008); this.disc.renderOrder = 7;
    this.tail = new THREE.Mesh(new THREE.PlaneGeometry(0.078, 0.078).rotateY(Math.PI / 2), blur()); this.tail.position.set(0.009, 0.042, -0.262); this.tail.renderOrder = 7; model.add(this.disc, this.tail);
    // Lights that always face you: the searchlight's glare, then a red and a blue strobe.
    const flare = (color, x, y, z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), glow(
        'varying vec2 q; uniform float size; void main() { q = uv * 2. - 1.; vec4 at = modelViewMatrix * vec4(0., 0., 0., 1.); at.xy += position.xy * size; at.z += .02; gl_Position = projectionMatrix * at; }',
        'varying vec2 q; uniform vec3 color; uniform float k; void main() { float r = length(q), a = (exp(-r * r * 9.) * .8 + exp(-r * r * 90.)) * (1. - smoothstep(.75, 1., r)) * k; if (a < .004) discard; gl_FragColor = vec4(mix(color, vec3(1.), exp(-r * r * 40.) * .8) * a, a * .35); }',
        { color: { value: new THREE.Color(color) }, k: { value: 0 }, size: { value: 0.15 } }));
      m.position.set(x, y, z); m.renderOrder = 9; m.frustumCulled = false; model.add(m); return m.material.uniforms;
    };
    this.glare = flare('#dfeaff', LAMP.x, LAMP.y, LAMP.z); this.strobes = [flare(RED, 0.030, -0.046, -0.02), flare(BLUE, -0.030, -0.046, -0.02)];

    // The beam: a cone from the lamp to the floor. Then the pool of light where it lands, ringed in red while it has you.
    const u = this.beam = { from: { value: new THREE.Vector3() }, to: { value: new THREE.Vector3() }, wide: { value: 0.3 }, k: { value: 0 }, now: { value: 0 }, red: { value: 0 } };
    this.cone = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 48, 1, true), glow(
      `uniform vec3 from, to; uniform float wide; varying float t, face; varying vec3 at;
       void main() { t = 1. - uv.y; vec3 ring = vec3(position.x, 0., position.z); at = mix(from, to, t) + ring * mix(.010, wide, t); vec4 mv = modelViewMatrix * vec4(at, 1.);
       vec3 axis = normalize(to - from), n = normalize(ring - axis * dot(ring, axis)); vec3 e = normalize(-mv.xyz), a = normalize(normalMatrix * axis); e = normalize(e - a * dot(e, a)); face = dot(normalize(normalMatrix * n), e); gl_Position = projectionMatrix * mv; }`,
      `uniform float k, now, red; varying float t, face; varying vec3 at;
       void main() { float dust = .85 + .15 * sin(at.x * 31. + now * 1.1) * sin(at.y * 23. - now * 1.7) * sin(at.z * 29. + now), a = pow(abs(face), 1.6) * (.20 * pow(1. - t, 1.4) + .050) * smoothstep(1., .9, t) * dust * k;
       if (a < .003) discard; gl_FragColor = vec4(mix(vec3(.86, .93, 1.), vec3(1., .72, .66), red * t) * a, a * .25); }`, u));
    this.cone.frustumCulled = false; this.cone.renderOrder = 7;
    this.pool = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2), glow(FLAT,
      `uniform float k, red, now; varying vec2 q; void main() { float r = length(q) * 1.3, light = (1. - smoothstep(.82, 1.02, r)) * (.46 + .16 * exp(-r * r * 3.)) + exp(-max(0., r - .9) * 9.) * step(.9, r) * .06;
       float ring = (smoothstep(.06, .015, abs(r - .96)) + .35 * smoothstep(.2, .0, abs(r - .96))) * red * (.75 + .25 * sin(now * 14.)); vec3 c = vec3(.93, .97, 1.) * light + vec3(1., .14, .08) * ring * 1.2; c *= k * (1. - smoothstep(1.2, 1.3, r)); float a = max(c.r, max(c.g, c.b)); if (a < .004) discard; gl_FragColor = vec4(c, a * .45); }`, u));
    this.pool.position.y = 0.0028; this.pool.renderOrder = 2;
    // Real light, so the car and the ramps shine in it. Always there, only dark, because adding a light makes everything stutter.
    this.sun = new THREE.SpotLight('#e8f0ff', 0, 4, 0.25, 0.45, 2); this.group.add(this.cone, this.pool, this.sun, this.sun.target);
    // Hides the half that is still inside the wall.
    this.mask = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.6), new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })); this.mask.renderOrder = -10; this.group.add(this.mask);
    this.clear();
  }

  clear() { this.on = this.red = 0; this.sun.intensity = 0; this.model.visible = this.cone.visible = this.pool.visible = this.mask.visible = false; }

  // playing: false while a menu is open. y: the floor's height, for the sound. warm: draw it unseen, to get it ready.
  update(dt, now, heli, { car, playing, y, warm }) {
    const { here, spot, door } = heli, { model, beam } = this; model.visible = this.cone.visible = this.pool.visible = here || warm; this.mask.visible = here && !!door;
    this.on += ((here && heli.mode !== 'leave' ? 1 : 0) - this.on) * Math.min(1, dt * 4); this.red += ((heli.lit ? 1 : 0) - this.red) * Math.min(1, dt * 14);
    this.rotor.update(here ? heli.size * (playing ? 1 : 0.25) : 0, Math.hypot(heli.vx, heli.vz), this.at.set(heli.x, y + heli.y, heli.z));
    if (!here) { this.sun.intensity = 0; if (warm) { model.position.set(car.x, 0, car.z); model.scale.setScalar(0.001); beam.k.value = 0.01; beam.wide.value = 0.001; beam.from.value.set(car.x, 0.01, car.z); beam.to.value.set(car.x, 0, car.z); this.pool.position.x = car.x; this.pool.position.z = car.z; this.pool.scale.setScalar(0.001); } return; }
    const size = Math.max(0.001, heli.size) * Math.max(0.8, car.scale); this.turn += dt * 31;
    model.position.set(heli.x, heli.y, heli.z); model.rotation.set(heli.pitch, heli.yaw, -heli.roll); model.scale.setScalar(size); model.updateMatrix();
    this.disc.material.uniforms.turn.value = this.turn; this.tail.material.uniforms.turn.value = this.turn * 1.7;
    const beat = now * 1.3 % 1, k = this.on * (0.96 + 0.04 * Math.sin(now * 47));
    [beat < 0.07 || (beat > 0.13 && beat < 0.2), beat > 0.5 && (beat < 0.57 || (beat > 0.63 && beat < 0.7))].forEach((lit, i) => { const s = this.strobes[i]; s.k.value += ((lit ? 1 : 0.06) - s.k.value) * Math.min(1, dt * 40); s.size.value = 0.13 * size; });
    this.glare.k.value = k; this.glare.size.value = 0.2 * size;
    this.lamp.copy(LAMP).applyMatrix4(model.matrix); beam.from.value.copy(this.lamp); beam.to.value.set(spot.x, 0.002, spot.z); beam.wide.value = heli.radius * WIDE; beam.k.value = k; beam.now.value = now; beam.red.value = this.red;
    this.pool.position.x = spot.x; this.pool.position.z = spot.z; this.pool.scale.setScalar(heli.radius * WIDE);
    this.sun.position.copy(this.lamp); this.sun.target.position.set(spot.x, 0, spot.z); this.sun.angle = Math.atan(heli.radius * WIDE * 1.05 / this.lamp.distanceTo(this.sun.target.position)); this.sun.intensity = 9 * k;
    if (door) { this.mask.position.set(door.x + door.nx * 0.01, heli.y + 0.05, door.z + door.nz * 0.01); this.mask.rotation.y = Math.atan2(door.nx, door.nz); }
  }
}
