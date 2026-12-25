import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createCar } from './car.js';
import { MEDALS } from './race.js';

// How racing looks: the road, the start gate with its lights, and the see-through ghost cars.

const ROAD = {
  vertex: `attribute vec4 info; varying vec4 at; void main() { at = info; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  // at: metres round the lap (for the full-size car), across (-1 to 1), bend, and how wrong it is here.
  fragment: `varying vec4 at; uniform float now, lap, show; uniform vec3 strips;
    float band(float v, float lo, float hi, float soft) { return smoothstep(lo - soft, lo + soft, v) * (1. - smoothstep(hi - soft, hi + soft, v)); }
    void main() {
      float s = at.x, side = abs(at.y), soft = max(fwidth(at.y), .004), along = max(fwidth(s), .002);
      vec3 color = vec3(.045, .05, .065); float a = .80;
      // Kerbs on the bends, a bright line everywhere else.
      float kerb = smoothstep(.75, 1.05, abs(at.z)), edge = smoothstep(.87 - soft, .87 + soft, side), stripe = smoothstep(-.06, .06, sin(s * 6.2832 / .17));
      vec3 rim = mix(vec3(.21, .88, 1.) * (.55 + .45 * smoothstep(.87, 1., side)), mix(vec3(.80, .05, .04), vec3(.92), stripe), kerb);
      color = mix(color, rim, edge); a = mix(a, .95, edge);
      color = mix(color, vec3(.75), band(side, .815, .845, soft) * .8);
      // Arrows drifting the way you should go.
      float arrow = fract((s + side * .30) / 1.05 - now * .42), chevron = band(arrow, .10, .19, along * 1.2) * (1. - smoothstep(.40, .46, side));
      color += vec3(.21, .88, 1.) * chevron * .30;
      // Boost strips.
      for (int i = 0; i < 3; i++) {
        float d = i == 0 ? s - strips.x : i == 1 ? s - strips.y : s - strips.z; if (d < -.05 || d > .55) continue;
        float in_ = band(d, 0., .5, .012) * (1. - smoothstep(.60, .64, side)), rush = fract((d + side * .16) / .125 - now * 3.2);
        color = mix(color, mix(vec3(.10, .05, 0.), vec3(1., .72, .12) * 1.25, smoothstep(.45, .6, rush) * (1. - smoothstep(.9, 1., rush))), in_); a = mix(a, .96, in_);
      }
      // The line.
      float line = min(s, lap - s); if (line < .075 && side < .87) { float c = mod(floor((s < 1. ? s : s - lap) / .0375 + 8.) + floor((at.y + 1.) * 7.), 2.); color = vec3(c * .9 + .03); a = .97; }
      if (at.w > .01) { float pulse = .75 + .25 * sin(now * 7.); color = mix(color, vec3(1., .13, .08) * pulse, .85 * at.w); a = mix(a, .95, at.w); }
      a *= show * (1. - smoothstep(1. - soft * 1.5, 1., side)); gl_FragColor = vec4(color, a);
      #include <colorspace_fragment>
    }`,
};
const GHOST = {
  vertex: `varying vec3 n, v; void main() { vec4 p = modelViewMatrix * vec4(position, 1.); n = normalMatrix * normal; v = -p.xyz; gl_Position = projectionMatrix * p; }`,
  fragment: `varying vec3 n, v; uniform vec3 tint; uniform float show; void main() {
    float rim = pow(1. - abs(dot(normalize(n), normalize(v))), 1.7), top = .5 + .5 * normalize(n).y;
    gl_FragColor = vec4(tint * (.55 + rim * .9 + top * .12), show * (.20 + rim * .75));
    #include <colorspace_fragment>
  }`,
};
const LOOKS = [{ tint: '#7fe9ff', show: 1 }, { tint: '#c9a6ff', show: 0.6 }, { tint: '#ffb27d', show: 0.45 }];

// The whole car as one plain shape.
function outline() {
  const { root, tilt } = createCar(), parts = []; root.updateMatrixWorld(true);
  tilt.traverse(m => {
    if (!m.isMesh || m.material.transparent) return; const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld);
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name); g.morphAttributes = {}; parts.push(g);
  });
  return mergeGeometries(parts);
}

export class TrackFX {
  constructor() {
    this.group = new THREE.Group(); this.track = null; this.age = 0; this.flash = 0; this.where = {};
    this.look = new THREE.ShaderMaterial({ vertexShader: ROAD.vertex, fragmentShader: ROAD.fragment, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      uniforms: { now: { value: 0 }, lap: { value: 1 }, show: { value: 1 }, strips: { value: new THREE.Vector3(-9, -9, -9) } } });
    this.road = new THREE.Mesh(new THREE.BufferGeometry(), this.look); this.road.frustumCulled = false; this.road.position.y = 0.0007; this.road.visible = false;
    this.pen = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: '#35e0ff', size: 0.028, transparent: true, opacity: 0.95 })); this.pen.frustumCulled = false; this.pen.visible = false;
    this.group.add(this.road, this.pen); this.#gate(); this.#ghosts();
  }

  #gate() {
    const gate = this.gate = new THREE.Group(), dark = new THREE.MeshStandardMaterial({ color: '#23272f', roughness: 0.55, metalness: 0.3 }), box = (w, h, d, x, y, z, m = dark) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); gate.add(b); return b; };
    this.posts = [box(0.018, 0.37, 0.018, 1, 0.185, 0), box(0.018, 0.37, 0.018, -1, 0.185, 0)]; this.beam = box(1, 0.062, 0.03, 0, 0.355, 0);
    this.lamps = [0.075, 0, -0.075].map(x => { const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.021, 20, 14), new THREE.MeshBasicMaterial({ color: '#2a0f0f' })); lamp.position.set(x, 0.355, -0.016); lamp.scale.z = 0.5; gate.add(lamp); return lamp; });
    const c = document.createElement('canvas'); c.width = 128; c.height = 32; const g = c.getContext('2d'); g.fillStyle = '#f4f5f7'; g.fillRect(0, 0, 128, 32); g.fillStyle = '#14161b'; for (let x = 0; x < 8; x++) for (let y = 0; y < 2; y++) if ((x + y) % 2) g.fillRect(x * 16, y * 16, 16, 16);
    const flag = new THREE.CanvasTexture(c); flag.colorSpace = THREE.SRGBColorSpace; const cloth = new THREE.MeshBasicMaterial({ map: flag });
    this.flags = [-1, 1].map(side => { const f = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.04).rotateY(Math.PI), cloth); f.position.set(side * 0.19, 0.355, -0.0155); gate.add(f); return f; });
    this.back = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.04), cloth); this.back.position.set(0, 0.355, 0.0155); gate.add(this.back); gate.visible = false; this.group.add(gate);
  }

  #ghosts() {
    const shape = outline(), hide = new THREE.MeshBasicMaterial({ colorWrite: false });
    this.ghosts = LOOKS.map(({ tint, show }, i) => {
      const material = new THREE.ShaderMaterial({ vertexShader: GHOST.vertex, fragmentShader: GHOST.fragment, transparent: true, depthWrite: false, uniforms: { tint: { value: new THREE.Color(tint) }, show: { value: show } } });
      // Drawn first without colour, so you see only its near side.
      const g = new THREE.Group(), solid = new THREE.Mesh(shape, hide), skin = new THREE.Mesh(shape, material); solid.renderOrder = 4 + i * 0.1; skin.renderOrder = 4.05 + i * 0.1; hide.transparent = true; hide.polygonOffset = true; hide.polygonOffsetFactor = hide.polygonOffsetUnits = 1;
      g.add(solid, skin); g.visible = false; g.skin = material; g.show = show; this.group.add(g); return g;
    });
  }

  // faults: what is wrong at each point, for a track that is still being drawn.
  set(track, faults = null) {
    this.track = track; this.age = 0; this.road.visible = !!track; this.gate.visible = !!track && !faults; for (const g of this.ghosts) g.visible = false; if (!track) return;
    const { points, way, bends, half, scale, count, step } = track, n = count, pos = new Float32Array((n + 1) * 6), info = new Float32Array((n + 1) * 8), index = [];
    const soft = i => { let k = 0; if (faults) for (let j = -3; j <= 3; j++) k = Math.max(k, faults[(i + j + n) % n] ? 1 - Math.abs(j) * 0.25 : 0); return k; };
    for (let r = 0; r <= n; r++) {
      const i = r % n, [x, z] = points[i], [wx, wz] = way[i], bad = soft(i), s = r * step / scale;
      pos.set([x + wz * half, 0, z - wx * half, x - wz * half, 0, z + wx * half], r * 6); info.set([s, 1, bends[i] * scale, bad, s, -1, bends[i] * scale, bad], r * 8);
      if (r < n) index.push(r * 2, r * 2 + 1, r * 2 + 2, r * 2 + 1, r * 2 + 3, r * 2 + 2);
    }
    this.road.geometry.dispose(); const g = this.road.geometry = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('info', new THREE.BufferAttribute(info, 4)); g.setIndex(index);
    const u = this.look.uniforms, at = i => track.boosts[i] === undefined || faults ? -9 : track.boosts[i] / scale; u.lap.value = track.length / scale; u.strips.value.set(at(0), at(1), at(2));
    const start = track.at(0), wide = half / scale + 0.012; this.gate.position.set(start.x, 0, start.z); this.gate.rotation.y = start.yaw; this.gate.scale.setScalar(scale);
    this.posts[0].position.x = wide; this.posts[1].position.x = -wide; this.beam.scale.x = wide * 2 + 0.018;
  }

  // The line being drawn by hand.
  line(points) { this.pen.visible = points.length > 0; if (!points.length) return; this.pen.geometry.dispose(); this.pen.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap(([x, z]) => [x, 0.006, z]), 3)); }
  celebrate(medal) { this.flash = 2.5; this.glow = MEDALS[medal]?.color ?? '#7dff9a'; }

  // show: 0 no ghosts, 1 the best, 2 all of them.
  update(dt, { race, car, show, warm }) {
    this.look.uniforms.now.value += dt; this.age += dt; this.flash -= dt; this.look.uniforms.show.value = Math.min(1, this.age * 2.5);
    if (warm && !this.track) { // drawn once, far too small to see, so that the first race doesn't stutter
      for (const g of [this.gate, ...this.ghosts]) { g.visible = true; g.scale.setScalar(1e-4); } this.cold = true; return;
    }
    if (this.cold) { this.cold = false; for (const g of [this.gate, ...this.ghosts]) g.visible = false; if (this.track) this.gate.visible = true; }
    if (!race) return;
    this.lamps.forEach((lamp, i) => lamp.material.color.set(this.flash > 0 ? ((this.flash * 7 + i) % 3 < 1.5 ? this.glow : '#ffffff') : race.lit > 3 ? '#35ff6a' : race.lit > i ? '#ff2a1c' : '#2a0f0f'));
    this.ghosts.forEach((g, i) => {
      const lap = race.laps[i]; g.visible = !!lap && race.running && i < [0, 1, 3][show] && race.time < lap.time + 0.4; if (!g.visible) return;
      const p = lap.at(race.time, this.where); g.position.set(p.x, p.y, p.z); g.rotation.y = p.yaw; g.scale.setScalar(race.track.scale);
      // It fades when it's on top of you, so you can always see your own car, and after it finishes.
      const close = Math.hypot(p.x - car.x, p.z - car.z) / race.track.scale; g.skin.uniforms.show.value = g.show * (0.28 + 0.72 * THREE.MathUtils.smoothstep(close, 0.12, 0.5)) * THREE.MathUtils.clamp((lap.time + 0.4 - race.time) / 0.4, 0, 1) * Math.min(1, race.time * 4);
    });
  }
}
