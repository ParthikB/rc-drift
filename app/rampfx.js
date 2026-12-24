// What the ramps look like: a printed deck, painted sides and a strip of light along each edge.
import * as THREE from 'three';
import { MOST, SHAPES } from './ramps.js';

const ROWS = 24, LEDS = { kicker: '#ff7a1a', table: '#2fd0ff' };

function deckTexture(color, arrows) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 1024; const g = c.getContext('2d');
  g.fillStyle = '#26292f'; g.fillRect(0, 0, 512, 1024);
  for (let i = 0; i < 5200; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.09})`; g.fillRect(Math.random() * 512, Math.random() * 1024, 3, 3); } // grip
  g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, 22, 1024); g.fillRect(490, 0, 22, 1024);
  g.lineWidth = 46; g.lineJoin = 'miter'; g.strokeStyle = color;
  for (const [y, a] of arrows) { g.globalAlpha = a; g.beginPath(); g.moveTo(130, y + 110); g.lineTo(256, y); g.lineTo(382, y + 110); g.stroke(); }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// The shapes, built once for each kind at full size.
function build(kind) {
  const { width, length, at } = SHAPES[kind], w = width / 2, rows = Array.from({ length: ROWS + 1 }, (_, i) => { const v = length * i / ROWS; return [v - length / 2, at(v)[0], i / ROWS]; });
  const mesh = (pos, uv) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g; };
  const deck = [], deckUv = [], side = [], leds = [], T = 0.012;
  const quad = (list, a, b, c, d) => list.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < ROWS; i++) {
    const [z0, y0, v0] = rows[i], [z1, y1, v1] = rows[i + 1];
    quad(deck, [w, y0 + 0.001, z0], [-w, y0 + 0.001, z0], [-w, y1 + 0.001, z1], [w, y1 + 0.001, z1]); deckUv.push(0, v0, 1, v0, 1, v1, 0, v0, 1, v1, 0, v1);
    quad(side, [w, 0, z0], [w, y0, z0], [w, y1, z1], [w, 0, z1]); quad(side, [-w, 0, z1], [-w, y1, z1], [-w, y0, z0], [-w, 0, z0]);
    for (const s of [1, -1]) { const x = (w + 0.002) * s, lo = [x, Math.max(0, y0 - T), z0], hi = [x, y0, z0], hi1 = [x, y1, z1], lo1 = [x, Math.max(0, y1 - T), z1]; if (s > 0) quad(leds, lo, hi, hi1, lo1); else quad(leds, lo1, hi1, hi, lo); }
  }
  const [zb, yb] = rows[ROWS];
  if (yb > 0.01) { quad(side, [w, 0, zb], [w, yb, zb], [-w, yb, zb], [-w, 0, zb]); quad(leds, [w, yb - T, zb + 0.002], [w, yb, zb + 0.002], [-w, yb, zb + 0.002], [-w, yb - T, zb + 0.002]); }
  return { deck: mesh(deck, deckUv), side: mesh(side), leds: mesh(leds), width, length };
}

export class RampFX {
  constructor() {
    this.group = new THREE.Group(); this.kinds = {};
    const wall = new THREE.MeshStandardMaterial({ color: '#e9eaec', roughness: 0.55, side: THREE.DoubleSide });
    // The dark where it sits on the floor.
    const shade = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, uniforms: { size: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 at; varying vec2 half_; uniform vec2 size; void main() { at = position.xz * (size + .16); half_ = size * .5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x * (size.x + .16), position.y, position.z * (size.y + .16), 1.); }',
      fragmentShader: 'varying vec2 at; varying vec2 half_; void main() { vec2 d = max(abs(at) - half_, 0.); float a = .42 * pow(max(0., 1. - length(d) / .08), 2.); if (a < .004) discard; gl_FragColor = vec4(0., 0., 0., a); }' });
    const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (const kind in SHAPES) {
      const made = build(kind), arrows = kind === 'kicker' ? [[640, 0.35], [450, 0.65], [260, 1]] : [[810, 0.5], [690, 1]], dark = shade.clone(); dark.uniforms.size.value.set(made.width, made.length);
      this.kinds[kind] = { ...made, flat, dark, wall, print: new THREE.MeshStandardMaterial({ map: deckTexture(LEDS[kind], arrows), roughness: 0.8, side: THREE.DoubleSide }), light: new THREE.MeshBasicMaterial({ color: LEDS[kind], toneMapped: false, side: THREE.DoubleSide }) };
    }
    this.pool = Array.from({ length: MOST }, () => { const g = new THREE.Group(); g.visible = false; this.group.add(g); return g; });
    // While placing: see-through, blue where it fits and red where it doesn't.
    this.plan = new THREE.Group(); this.plan.visible = false; this.group.add(this.plan);
    this.tint = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
  }

  #stand(group, ramp, ghost) {
    const k = this.kinds[ramp.kind];
    if (group.kind !== ramp.kind) {
      group.clear(); group.kind = ramp.kind;
      const parts = ghost ? [[k.deck, ghost], [k.side, ghost]] : [[k.deck, k.print], [k.side, k.wall], [k.leds, k.light], [k.flat, k.dark]];
      for (const [geometry, material] of parts) { const m = new THREE.Mesh(geometry, material); m.receiveShadow = !ghost && (material === k.print || material === k.wall); if (material === k.dark) { m.position.y = 0.0006; m.frustumCulled = false; } group.add(m); }
    }
    group.position.set(ramp.x, 0, ramp.z); group.rotation.y = ramp.yaw; group.scale.setScalar(ramp.scale); group.visible = true;
  }
  sync(list) { this.pool.forEach((g, i) => { if (list[i]) this.#stand(g, list[i]); else g.visible = false; }); }

  // ghost: the ramp being placed. over: one that is being pointed at, to pick up.
  preview(ghost, over) {
    const show = ghost ?? over; this.plan.visible = !!show; if (!show) return;
    this.tint.color.set(over && !ghost ? '#ffd23e' : ghost.why ? '#ff4b3e' : '#35e0ff');
    this.#stand(this.plan, show, this.tint); if (!ghost) this.plan.scale.multiplyScalar(1.02);
  }
}
