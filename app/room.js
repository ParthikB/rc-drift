import * as THREE from 'three';
import { above, meshFloor, slice, withoutSpecks } from './slice.js';

// Turns the headset's room scan into floor-level walls for the car, and invisible
// shapes that hide the car when it goes behind real furniture.

const DRIVE_UNDER = /table|desk/;
const SLICES = [0.06, 0.11];   // heights to look for obstacles at: above scan noise, below the car's roof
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

// A headset may give the mesh of the whole room another name.
function wholeRoom(v) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < v.length; i++) { lo[i % 3] = Math.min(lo[i % 3], v[i]); hi[i % 3] = Math.max(hi[i % 3], v[i]); }
  return (hi[0] - lo[0]) * (hi[2] - lo[2]) > 5 && hi[1] - lo[1] > 1.7;
}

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
    this.walls = []; this.sides = []; this.roofs = []; this.floors = []; this.blocks = []; this.floorY = 0; this.ceiling = 2.4; this.found = false; this.timer = 0; this.seen = [];
    this.occluders = new THREE.Group();
    this.hide = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.outline = new THREE.LineSegments(new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: '#35e0ff', transparent: true, opacity: 0.9 }));
    this.outline.frustumCulled = false;
  }

  reset() { this.timer = 0; this.seen = []; }

  setWalls(walls) {
    this.walls = walls;
    this.outline.geometry.dispose();
    this.outline.geometry = new THREE.BufferGeometry().setAttribute('position',
      new THREE.Float32BufferAttribute(walls.flatMap(w => [w.ax, 0.006, w.az, w.bx, 0.006, w.bz]), 3));
  }

  scan(frame, space, dt) {
    if ((this.timer -= dt) > 0) return;
    this.timer = 0.5;
    const seen = [];
    const collect = (set, spaceKey, kind) => {
      for (const item of set ?? []) {
        const pose = frame.getPose(item[spaceKey], space);
        if (pose) seen.push({ kind, item, label: (item.semanticLabel ?? '').toLowerCase(), changed: item.lastChangedTime, at: pose.transform.matrix });
      }
    };
    collect(frame.detectedPlanes, 'planeSpace', 'plane');
    collect(frame.detectedMeshes, 'meshSpace', 'mesh');

    // Rebuild only when something is new, or has moved by about a centimetre.
    const same = seen.length === this.seen.length && seen.every((s, i) => {
      const o = this.seen[i];
      return s.label === o.label && s.changed === o.changed && s.at.every((v, k) => Math.abs(v - o.at[k]) < 0.01);
    });
    if (same) return;
    this.seen = seen.map(s => ({ label: s.label, changed: s.changed, at: Float32Array.from(s.at) }));

    const matrix = new THREE.Matrix4(), shapes = [], scans = [];
    for (const { kind, item, label, at } of seen) {
      matrix.fromArray(at);
      if (kind === 'mesh') {
        if (!item.vertices?.length || !item.indices?.length) continue; // still being scanned
        const v = new THREE.BufferAttribute(Float32Array.from(item.vertices), 3).applyMatrix4(matrix);
        if (/global/.test(label) || wholeRoom(v.array)) { scans.push({ v: v.array, index: item.indices }); continue; }
        shapes.push({ kind, item, label, points: Array.from({ length: v.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(v, i)) });
      } else if (item.polygon?.length > 2) {
        shapes.push({ kind, item, label, points: [...item.polygon].map(q => new THREE.Vector3(q.x, q.y, q.z).applyMatrix4(matrix)) });
      }
    }
    this.#build(shapes, scans);
  }

  #build(shapes, scans) {
    const level = s => s.points.reduce((a, p) => a + p.y, 0) / s.points.length;
    const flat = shapes.filter(s => s.kind === 'plane' && s.item.orientation === 'horizontal');
    const floors = flat.filter(s => s.label === 'floor');
    const lowest = (floors.length ? floors : flat.filter(s => Math.abs(level(s)) < 0.25)).map(level);
    this.floorY = lowest.length ? Math.min(...lowest) : 0;

    const tops = flat.filter(s => s.label === 'ceiling').map(s => level(s) - this.floorY).filter(h => h > 1.5);
    this.ceiling = tops.length ? Math.min(3, ...tops) : 2.4;

    for (const o of this.occluders.children) o.geometry.dispose();
    this.occluders.clear();
    const hideBehind = (points, index) => {
      const g = new THREE.BufferGeometry().setFromPoints(points);
      g.setIndex(index);
      const m = new THREE.Mesh(g, this.hide); m.renderOrder = -10; this.occluders.add(m);
    };

    const walls = [];
    this.sides = []; // the real walls, where portals can open
    this.floors = floors.map(s => s.points.map(p => [p.x, p.z]));
    this.blocks = []; // furniture that is solid all the way through
    this.roofs = []; // table tops: the car fits under them, but power-ups would be hidden
    for (const s of shapes) {
      const ground = s.points.map(p => [p.x, p.z]);
      const bottom = Math.min(...s.points.map(p => p.y)) - this.floorY;
      if (s.kind === 'plane' && s.item.orientation === 'vertical') {
        const seg = !NOT_SOLID.test(s.label) && bottom < 0.3 && widest(ground);
        if (seg) { walls.push(seg); this.sides.push(seg); }
      } else if (s.kind === 'plane') {
        const height = level(s) - this.floorY;
        if (NOT_SOLID.test(s.label) || height < 0.05 || height > 1.6) continue;
        hideBehind(s.points, s.points.slice(2).flatMap((_, i) => [0, i + 1, i + 2]));
        if (DRIVE_UNDER.test(s.label)) this.roofs.push(hull(ground));
        else if (height < 1) { walls.push(...loop(hull(ground))); this.blocks.push(hull(ground)); }
      } else if (!NOT_SOLID.test(s.label) && !DRIVE_UNDER.test(s.label) && !/wall/.test(s.label)) {
        if (bottom > 0.15) continue;
        hideBehind(s.points, [...s.item.indices]);
        walls.push(...loop(hull(ground))); this.blocks.push(hull(ground));
      }
    }
    // The whole-room mesh adds what has no label: boxes, chairs, table legs.
    for (const { v, index } of scans) {
      const floor = meshFloor(v, index, this.floorY);
      for (const h of SLICES) for (const w of withoutSpecks(slice(v, index, floor + h))) walls.push(w);
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(v, 3));
      g.setIndex(above(v, index, floor + 0.04));
      const m = new THREE.Mesh(g, this.hide); m.renderOrder = -10; this.occluders.add(m);
    }
    this.found = walls.length > 0;
    this.setWalls(walls);
  }
}
