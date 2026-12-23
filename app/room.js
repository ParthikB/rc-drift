import * as THREE from 'three';

// Turns the headset's room scan into floor-level walls for the car, and invisible
// shapes that hide the car when it goes behind real furniture.

const DRIVE_UNDER = /table|desk/;
const NOT_SOLID = /window|door|wall art|screen|lamp|plant|ceiling|floor|global/;

// Convex outline of points on the floor plane.
export function hull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = list => {
    const h = [];
    for (const q of list) { while (h.length > 1 && cross(h.at(-2), h.at(-1), q) <= 1e-9) h.pop(); h.push(q); }
    h.pop(); return h;
  };
  return [...half(p), ...half(p.reverse())];
}

const loop = outline => outline.map(([ax, az], i) => {
  const [bx, bz] = outline[(i + 1) % outline.length];
  return { ax, az, bx, bz };
});

function widest(points) {
  let best = 0, seg = null;
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
    const d = Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1]);
    if (d > best) { best = d; seg = { ax: points[i][0], az: points[i][1], bx: points[j][0], bz: points[j][1] }; }
  }
  return best > 0.15 ? seg : null;
}

export class Room {
  constructor() {
    this.walls = []; this.floorY = 0; this.found = false; this.timer = 0; this.signature = '';
    this.occluders = new THREE.Group();
    this.hide = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.outline = new THREE.LineSegments(new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: '#35e0ff', transparent: true, opacity: 0.9 }));
    this.outline.frustumCulled = false;
  }

  reset() { this.timer = 0; this.signature = ''; }

  setWalls(walls) {
    this.walls = walls;
    this.outline.geometry.dispose();
    this.outline.geometry = new THREE.BufferGeometry().setAttribute('position',
      new THREE.Float32BufferAttribute(walls.flatMap(w => [w.ax, 0.006, w.az, w.bx, 0.006, w.bz]), 3));
  }

  scan(frame, space, dt) {
    if ((this.timer -= dt) > 0) return;
    this.timer = 0.5;
    const shapes = [], matrix = new THREE.Matrix4();
    const collect = (set, spaceKey, read, kind) => {
      for (const item of set ?? []) {
        const pose = frame.getPose(item[spaceKey], space);
        if (!pose) continue;
        matrix.fromArray(pose.transform.matrix);
        const points = read(item).map(p => p.applyMatrix4(matrix));
        if (points.length > 2) shapes.push({ kind, item, points, label: (item.semanticLabel ?? '').toLowerCase() });
      }
    };
    collect(frame.detectedPlanes, 'planeSpace', p => [...p.polygon].map(q => new THREE.Vector3(q.x, q.y, q.z)), 'plane');
    collect(frame.detectedMeshes, 'meshSpace', m => {
      const v = []; for (let i = 0; i < m.vertices.length; i += 3) v.push(new THREE.Vector3(m.vertices[i], m.vertices[i + 1], m.vertices[i + 2]));
      return v;
    }, 'mesh');

    // Rebuild only when something moved by a centimetre or more.
    const signature = shapes.map(s => `${s.label}${s.points.length}:${s.points.slice(0, 3).map(p => p.toArray().map(n => n.toFixed(2)))}`).join('|');
    if (signature === this.signature) return;
    this.signature = signature;
    this.#build(shapes);
  }

  #build(shapes) {
    const level = s => s.points.reduce((a, p) => a + p.y, 0) / s.points.length;
    const flat = shapes.filter(s => s.kind === 'plane' && s.item.orientation === 'horizontal');
    const floors = flat.filter(s => s.label === 'floor');
    const lowest = (floors.length ? floors : flat.filter(s => Math.abs(level(s)) < 0.25)).map(level);
    this.floorY = lowest.length ? Math.min(...lowest) : 0;

    for (const o of this.occluders.children) o.geometry.dispose();
    this.occluders.clear();
    const hideBehind = (points, index) => {
      const g = new THREE.BufferGeometry().setFromPoints(points);
      g.setIndex(index);
      const m = new THREE.Mesh(g, this.hide); m.renderOrder = -10; this.occluders.add(m);
    };

    const walls = [];
    for (const s of shapes) {
      const ground = s.points.map(p => [p.x, p.z]);
      const bottom = Math.min(...s.points.map(p => p.y)) - this.floorY;
      if (s.kind === 'plane' && s.item.orientation === 'vertical') {
        const seg = !NOT_SOLID.test(s.label) && bottom < 0.3 && widest(ground);
        if (seg) walls.push(seg);
      } else if (s.kind === 'plane') {
        const height = level(s) - this.floorY;
        if (NOT_SOLID.test(s.label) || height < 0.05 || height > 1.6) continue;
        hideBehind(s.points, s.points.slice(2).flatMap((_, i) => [0, i + 1, i + 2]));
        if (!DRIVE_UNDER.test(s.label) && height < 1) walls.push(...loop(hull(ground)));
      } else if (!NOT_SOLID.test(s.label) && !DRIVE_UNDER.test(s.label) && !/wall/.test(s.label)) {
        if (bottom > 0.15) continue;
        hideBehind(s.points, [...s.item.indices]);
        walls.push(...loop(hull(ground)));
      }
    }
    this.found = walls.length > 0;
    this.setWalls(walls);
  }
}
