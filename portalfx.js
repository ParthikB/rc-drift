import * as THREE from 'three';
import { GLOW, floorRing } from './particles.js';

const COLORS = ['#ff3fc8', '#1fd8ff'];
const rand = (lo, hi) => lo + Math.random() * (hi - lo);

// A swirling hole in the wall. Its stars and far light sit deeper than its rim, so it looks
// like you can see into it. `far` is the colour of the portal it leads to.
function hole(color, far) {
  const u = { now: { value: 0 }, flash: { value: 0 }, color: { value: new THREE.Color(color) }, far: { value: new THREE.Color(far) } };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.8).translate(0, 0.255, 0), new THREE.ShaderMaterial({ ...GLOW, uniforms: u,
    vertexShader: `varying vec3 at, eye; void main() { at = position; eye = (inverse(modelViewMatrix) * vec4(0., 0., 0., 1.)).xyz - position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec3 at, eye; uniform float now, flash; uniform vec3 color, far;
      float rnd(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      void main() { if (at.y < .002) discard;
      vec2 size = vec2(.30, .24), q = (at.xy - vec2(0., .255)) / size;
      float r = length(q), a = atan(q.y, q.x), rim = 1. + .030 * sin(a * 7. + now * 4.) + .022 * sin(a * 12. - now * 6.);
      vec2 look = -eye.xy / max(abs(eye.z), .12) / size;
      vec2 mid = q + look * .10, deep = q + look * .34;
      float mr = length(mid) + .03, ma = atan(mid.y, mid.x), dr = length(deep) + .03, da = atan(deep.y, deep.x);
      float arm = pow(.5 + .5 * sin(ma * 3. + log(mr) * 6. + now * 5.), 3.), thin = pow(.5 + .5 * sin(ma * 5. - log(mr) * 9. - now * 3.), 6.);
      vec3 c = vec3(.03, .0, .07) + color * (arm * .85 + thin * .35) * smoothstep(.05, .9, mr);
      vec2 cell = vec2(da * 3.8197, log(dr) * 5. + now * 2.6), id = floor(cell), f = fract(cell) - .5; id.x = mod(id.x, 24.);
      c += smoothstep(.22, .0, length(f)) * step(.80, rnd(id)) * mix(vec3(1.), far, rnd(id + 7.)) * smoothstep(.04, .5, dr);
      c += far * exp(-dr * 3.4) * 1.5 + exp(-dr * 9.) * .9 + mix(color, vec3(1.), .6) * flash * 1.1;
      float inside = smoothstep(rim + .01, rim - .05, r), e = abs(r - rim);
      float glow = exp(-e * 9.) * .75 * (1. + flash) * smoothstep(1.62, 1.2, r), line = exp(-e * 44.);
      vec3 edge = color * glow + mix(color, vec3(1.), .75) * line * (1.2 + flash);
      float alpha = max(inside * .97, clamp(glow * .6 + line, 0., 1.));
      if (alpha < .004) discard; gl_FragColor = vec4(c * inside + edge, alpha); }`,
  }));
  m.renderOrder = 4; return { m, u };
}

export class PortalFX {
  constructor(fx, model) {
    this.fx = fx; this.model = model; this.group = new THREE.Group();
    const hide = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.gates = COLORS.map((color, i) => {
      const root = new THREE.Group(), { m, u } = hole(color, COLORS[1 - i]);
      const spill = floorRing(1.1, '.8 * pow(max(0., 1. - r), 1.7) * smoothstep(-.02, .10, -q.y) * (1. + k)'); // light on the floor
      spill.material.uniforms.color.value.set(color); spill.position.y = 0.003;
      // Hides whatever part of the car is still inside the wall. Only there while it goes through.
      const cover = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.5).translate(0, 0.6, -0.006), hide); cover.renderOrder = -10; cover.visible = false;
      root.add(m, spill, cover); this.group.add(root);
      return { root, u, spill, cover, color: new THREE.Color(color), at: null, open: 0, flash: 0 };
    });
    // A second copy of the car, sharing all its parts, for the half that hasn't gone in yet.
    this.twin = model.root.clone(); this.twin.visible = false; this.group.add(this.twin);
    const parts = o => { const list = []; o.traverse(p => list.push(p)); return list; };
    const mine = parts(this.twin); this.parts = parts(model.root).map((p, i) => [p, mine[i]]).slice(1);
  }

  // A jet of sparks out of a portal, or a ring of them around its edge.
  spray(gate, count, speed) {
    const g = gate.at, k = gate.size ?? 1;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.283, w = Math.cos(a) * 0.30 * k, h = (0.255 + Math.sin(a) * 0.24) * k, v = speed * rand(0.3, 1), side = rand(-0.5, 0.5) + Math.cos(a) * 0.5;
      this.fx.sparks.emit(g.x + g.nz * w, Math.max(0.02, h), g.z - g.nx * w, g.nx * v + g.nz * side, Math.sin(a) * 0.6 + rand(0, 0.8), g.nz * v - g.nx * side, i % 3 ? gate.color : this.fx.white, rand(0.3, 0.8));
    }
  }

  opened(gates) { gates.forEach((at, i) => { Object.assign(this.gates[i], { at, open: 0, flash: 1 }); this.spray(this.gates[i], 36, 0.9); }); }
  through(e) { const g = this.gates.find(g => g.at === e.from); if (g) { g.flash = 1.4; this.spray(g, 26, 0.7); } const o = this.gates.find(g => g.at === e.to); if (o) o.flash = 1; }
  out(e) {
    const g = this.gates.find(g => g.at === e.gate); if (!g) return;
    g.flash = 1.4; this.spray(g, 60, 2.6); this.fx.burst(e.gate.x + e.gate.nx * 0.3, e.gate.z + e.gate.nz * 0.3, g.color, 0.9, 12);
  }
  clear() { for (const g of this.gates) g.open = 0; this.twin.visible = false; }

  // Call after the car model has moved. cover: whether the real walls need something to hide the car.
  update(dt, now, portals, car, cover, warm) {
    const t = portals.transit;
    this.gates.forEach((g, i) => {
      const at = portals.gates?.[i]; if (at) g.at = at;
      g.open = at ? Math.min(1, g.open + dt * 2) : Math.max(0, g.open - dt * 3.2); g.flash *= Math.exp(-dt * 5);
      g.root.visible = g.open > 0 || warm; g.cover.visible = !!t && cover;
      if (!g.at || !g.open) { g.root.scale.setScalar(1e-4); return; }
      g.size = Math.max(car.scale, 0.6);
      const o = g.open, grow = at ? 1 + 2.2 * (o - 1) ** 3 + 1.2 * (o - 1) ** 2 : o * o; // springs open past full size
      g.root.position.set(g.at.x, 0, g.at.z); g.root.rotation.y = Math.atan2(g.at.nx, g.at.nz);
      g.root.scale.set(g.size * Math.max(grow, 1e-3), g.size * Math.max(grow, 1e-3), g.size);
      g.u.now.value = now + i * 3; g.u.flash.value = g.flash; g.spill.material.uniforms.k.value = g.flash + 0.15 * Math.sin(now * 6 + i);
      if (at && Math.random() < dt * 16) this.spray(g, 1, 0.5);
    });
    this.twin.visible = !!t;
    if (!t) return;
    for (const [from, to] of this.parts) { to.position.copy(from.position); to.quaternion.copy(from.quaternion); to.scale.copy(from.scale); to.visible = from.visible; if (from.isMesh) to.material = from.material; }
    const ghost = portals.ghost(car);
    this.twin.position.set(ghost.x, 0, ghost.z); this.twin.rotation.y = ghost.yaw; this.twin.scale.copy(this.model.root.scale);
  }
}
