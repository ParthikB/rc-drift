import * as THREE from 'three';
import { POWERS, TOKEN_LIFE } from './rules.js';
import { coneGeometry, weld } from './car.js';
import { GLOW, floorRing } from './particles.js';

const FACE = 'italic 900 92px "Arial Black", Arial, sans-serif';
function label(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle'; draw(g);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; return map;
}
const adder = g => (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };

function nitroBottle() {
  const g = new THREE.Group(), add = adder(g);
  const blue = new THREE.MeshStandardMaterial({ color: '#1565f5', roughness: 0.22, metalness: 0.45, emissive: '#0a3cff', emissiveIntensity: 0.35 });
  const steel = new THREE.MeshStandardMaterial({ color: '#e4e8ee', roughness: 0.2, metalness: 0.9 });
  const map = label(512, 128, x => {
    x.fillStyle = '#fff'; x.fillRect(0, 0, 512, 128); x.fillStyle = '#1565f5'; x.font = FACE;
    for (const at of [128, 384]) x.fillText('N₂O', at, 68);
  });
  add(new THREE.CapsuleGeometry(0.034, 0.078, 10, 28), blue);
  add(new THREE.CylinderGeometry(0.0348, 0.0348, 0.034, 28, 1, true), new THREE.MeshStandardMaterial({ map, roughness: 0.35 }));
  add(new THREE.CylinderGeometry(0.010, 0.014, 0.022, 16), steel, 0, 0.080);
  add(new THREE.CylinderGeometry(0.017, 0.017, 0.007, 8), steel, 0, 0.094);
  add(new THREE.CylinderGeometry(0.004, 0.004, 0.030, 8), steel, 0, 0.082).rotation.z = Math.PI / 2;
  g.rotation.z = 0.32; return g;
}

function goldCoin(gold) {
  const g = new THREE.Group(), add = adder(g);
  add(new THREE.CylinderGeometry(0.058, 0.058, 0.012, 48).rotateX(Math.PI / 2), gold);
  for (const z of [0.006, -0.006]) add(new THREE.TorusGeometry(0.053, 0.005, 10, 48), gold, 0, 0, z);
  const map = label(256, 256, x => {
    x.font = 'italic 900 150px "Arial Black", Arial, sans-serif';
    x.fillStyle = 'rgba(255,244,190,.9)'; x.fillText('×2', 122, 136); x.fillStyle = '#7a4300'; x.fillText('×2', 118, 132);
  });
  const ink = new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.4, depthWrite: false });
  for (const s of [1, -1]) add(new THREE.PlaneGeometry(0.088, 0.088), ink, 0, 0, 0.0066 * s).rotation.y = s > 0 ? 0 : Math.PI;
  return g;
}

function shieldBadge() {
  const g = new THREE.Group(), add = adder(g);
  const outline = k => {
    const s = new THREE.Shape();
    s.moveTo(0, 0.066 * k); s.quadraticCurveTo(0.028 * k, 0.050 * k, 0.054 * k, 0.050 * k);
    s.bezierCurveTo(0.056 * k, 0, 0.040 * k, -0.044 * k, 0, -0.068 * k); s.bezierCurveTo(-0.040 * k, -0.044 * k, -0.056 * k, 0, -0.054 * k, 0.050 * k);
    s.quadraticCurveTo(-0.028 * k, 0.050 * k, 0, 0.066 * k); return s;
  };
  const slab = (k, depth) => new THREE.ExtrudeGeometry(outline(k), { depth, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 3, curveSegments: 16 }).translate(0, 0, -depth / 2);
  add(slab(1, 0.010), new THREE.MeshStandardMaterial({ color: '#ece6ff', roughness: 0.2, metalness: 0.9 }));
  add(slab(0.80, 0.018), new THREE.MeshStandardMaterial({ color: '#7a2cff', roughness: 0.25, metalness: 0.5, emissive: '#6a1cff', emissiveIntensity: 0.6 }));
  const bolt = new THREE.Shape([[0.010, 0.036], [-0.020, -0.006], [-0.003, -0.006], [-0.010, -0.038], [0.020, 0.006], [0.003, 0.006]].map(p => new THREE.Vector2(...p)));
  add(new THREE.ExtrudeGeometry(bolt, { depth: 0.027, bevelEnabled: false }).translate(0, 0, -0.0135), new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#fff', emissiveIntensity: 0.7 }));
  return g;
}

function snowflake() {
  const g = new THREE.Group(), add = adder(g);
  const ice = new THREE.MeshStandardMaterial({ color: '#c9f3ff', roughness: 0.12, metalness: 0.25, emissive: '#4fc4ff', emissiveIntensity: 0.55 });
  const bar = (length, width, x, y, turn) => {
    const m = add(new THREE.BoxGeometry(width, length, 0.010), ice, x, y); m.rotation.z = turn;
  };
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3, out = (d, side = 0) => [-Math.sin(a) * d + Math.cos(a) * side, Math.cos(a) * d + Math.sin(a) * side];
    bar(0.066, 0.009, ...out(0.033), a);
    for (const [d, l] of [[0.034, 0.026], [0.054, 0.018]]) for (const s of [1, -1]) bar(l, 0.007, ...out(d + l * 0.32, s * l * 0.36), a - s * 0.85);
  }
  add(new THREE.OctahedronGeometry(0.015), ice).rotation.z = Math.PI / 4;
  return g;
}

function rainCloud(cone) {
  const g = new THREE.Group(), add = adder(g);
  const fluff = new THREE.MeshStandardMaterial({ color: '#f4f6fb', roughness: 0.95, emissive: '#aab4cc', emissiveIntensity: 0.25 });
  // Round from every side, since it spins.
  for (const [x, y, z, r] of [[-0.036, 0.030, 0.010, 0.026], [0, 0.046, 0, 0.036], [0.036, 0.032, -0.008, 0.028], [0.008, 0.028, 0.036, 0.026], [-0.008, 0.030, -0.036, 0.027]])
    add(new THREE.SphereGeometry(r, 20, 14).scale(1, 0.85, 1), fluff, x, y, z);
  for (const [x, y, z, tilt] of [[-0.034, -0.046, 0.016, 0.35], [0.002, -0.074, -0.026, -0.2], [0.034, -0.042, 0.010, -0.45]]) {
    const m = add(coneGeometry(), cone, x, y, z); m.scale.setScalar(0.5); m.rotation.z = tilt;
  }
  return g;
}

// Two linked rings, one for each end.
function portalRings() {
  const g = new THREE.Group(), add = adder(g);
  for (const [color, x, turn] of [['#ff3fc8', -0.026, 0.5], ['#1fd8ff', 0.026, -0.5]]) {
    const lit = new THREE.MeshStandardMaterial({ color, roughness: 0.3, emissive: color, emissiveIntensity: 0.9 });
    const ring = add(new THREE.TorusGeometry(0.043, 0.0075, 14, 44).scale(0.86, 1.15, 1), lit, x); ring.rotation.y = turn;
    const film = add(new THREE.CircleGeometry(0.040, 36).scale(0.86, 1.15, 1), new THREE.MeshStandardMaterial({ color: '#12001f', emissive: color, emissiveIntensity: 0.28, side: THREE.DoubleSide, roughness: 0.2 }), x); film.rotation.y = turn;
  }
  return g;
}

// A floating model over a glowing ring, in a soft column of light. There is one per power.
export class Tokens {
  constructor({ gold, cone }) {
    this.group = new THREE.Group();
    const models = { nitro: nitroBottle(), double: goldCoin(gold), shield: shieldBadge(), ice: snowflake(), portals: portalRings(), rain: rainCloud(cone) };
    this.all = Object.entries(POWERS).map(([power, { color: hex }]) => {
      const root = new THREE.Group(), spin = new THREE.Group(), color = new THREE.Color(hex);
      weld(models[power]); models[power].traverse(m => { m.castShadow = false; });
      spin.add(models[power]); root.add(spin);
      const ring = floorRing(0.36, `smoothstep(.10, .0, abs(r - .66 - .05 * sin(now * 4.))) + .28 * smoothstep(.75, .0, r)
        + .7 * smoothstep(.05, .0, abs(r - .9)) * smoothstep(.55, 1., sin(turn * 18.85 + now * 3.))`);
      ring.material.uniforms.color.value.copy(color); ring.position.y = 0.004;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.42, 32, 1, true).translate(0, 0.21, 0), new THREE.ShaderMaterial({ ...GLOW,
        uniforms: { color: { value: color }, now: ring.material.uniforms.now },
        vertexShader: 'varying float h, turn; void main() { h = uv.y; turn = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `varying float h, turn; uniform float now; uniform vec3 color;
          void main() { float rise = smoothstep(.75, 1., sin(turn * 75.4) * sin(h * 9. - now * 5. + turn * 31.));
          float a = pow(1. - h, 2.2) * (.36 + .5 * rise); gl_FragColor = vec4(color * a, a * .6); }`,
      }));
      beam.renderOrder = 4; root.add(ring, beam); this.group.add(root);
      return { power, root, spin, ring };
    });
  }

  update(now, tokens, scale, warm) {
    for (const { power, root, spin, ring } of this.all) {
      const token = tokens.find(t => t.power === power);
      root.visible = !!token || warm;
      if (!token) { root.scale.setScalar(1e-4); continue; }
      const grow = Math.min(1, token.age / 0.35), left = TOKEN_LIFE - token.age;
      const blink = left < 3 ? 0.8 + 0.2 * Math.sin(left * 14) : 1;
      root.scale.setScalar(Math.max(1e-4, grow * (1 + 0.5 * Math.sin(grow * Math.PI)) * Math.min(1, left / 0.3) * blink * Math.max(0.7, scale)));
      root.position.set(token.x, 0, token.z);
      spin.rotation.y = now * 2.2; spin.position.y = 0.145 + 0.016 * Math.sin(now * 3);
      ring.material.uniforms.now.value = now;
    }
  }
}
