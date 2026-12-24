// Ramps: their shapes, where they stand, and what the car feels under its wheels. No graphics in here.
import { CAR } from './physics.js';
import { gap, lineGap } from './rules.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const curve = (v, length, height) => { const t = clamp(v / length, 0, 1); return [height * t ** 1.5, 1.5 * height / length * Math.sqrt(t)]; };

export const MOST = 4;
// Sizes are for the full-size car. at(v) gives the height and steepness, v metres in from the front edge.
export const SHAPES = {
  kicker: { name: 'Kicker', width: 0.46, length: 0.62, height: 0.16, at: v => curve(v, 0.62, 0.16) },
  table: { name: 'Tabletop', width: 0.46, length: 1.3, height: 0.14, at: v => v < 0.5 ? curve(v, 0.5, 0.14) : v < 0.8 ? [0.14, 0] : [0.14 * (1 - (v - 0.8) / 0.5), -0.28] },
};
const PIECES = 6; // how finely the sloping sides are cut up

export class Ramp {
  constructor(kind, x, z, yaw, scale = 1) {
    Object.assign(this, { kind, x, z, yaw, scale, shape: SHAPES[kind], sin: Math.sin(yaw), cos: Math.cos(yaw) });
    this.half = this.shape.width / 2 * scale; this.long = this.shape.length / 2 * scale; this.reach = Math.hypot(this.half, this.long);
  }
  spot(side, along) { return [this.x + this.cos * side + this.sin * along, this.z - this.sin * side + this.cos * along]; }
  along(x, z) { return (x - this.x) * this.sin + (z - this.z) * this.cos; }
  side(x, z) { return (x - this.x) * this.cos - (z - this.z) * this.sin; }
  has(x, z, spare = 0) { return Math.abs(this.along(x, z)) <= this.long + spare && Math.abs(this.side(x, z)) <= this.half + spare; }
  height(x, z) { return this.shape.at((this.along(x, z) + this.long) / this.scale)[0] * this.scale; }
  get corners() { return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, a]) => this.spot(s * this.half, a * this.long)); }
  get outline() { const c = this.corners; return c.map(([ax, az], i) => ({ ax, az, bx: c[(i + 1) % 4][0], bz: c[(i + 1) % 4][1], ramp: this })); }

  // Its sides and ends as walls that are only as high as the ramp is there, so a car up on it drives over them.
  get edges() {
    const list = [], add = (s0, a0, s1, a1) => {
      const [ax, az] = this.spot(s0, a0), [bx, bz] = this.spot(s1, a1), rise = a => this.shape.at((a + this.long) / this.scale)[0] * this.scale, ha = rise(a0), hb = rise(a1);
      if (Math.max(ha, hb) > 0.03 * this.scale) list.push({ ax, az, bx, bz, ha, hb, ramp: this });
    };
    for (const s of [-this.half, this.half]) for (let i = 0; i < PIECES; i++) add(s, this.long * (2 * i / PIECES - 1), s, this.long * (2 * (i + 1) / PIECES - 1));
    add(-this.half, this.long, this.half, this.long); return list;
  }
}

export class Course {
  constructor() { this.list = []; this.made = {}; }
  #changed() { this.made = {}; }
  add(ramp) { this.list.push(ramp); this.#changed(); return ramp; }
  remove(ramp) { this.list = this.list.filter(r => r !== ramp); this.#changed(); }
  clear() { this.list = []; this.#changed(); }
  find(x, z) { return this.list.find(r => r.has(x, z)) ?? null; }

  // Room walls with the ramps added. The same list comes back until something changes.
  // For the player's car (edges it can drive over), or as solid blocks for everything that stays on the floor.
  #join(key, walls, pick) { const m = this.made[key]; return !this.list.length ? walls : m?.walls === walls ? m.all : (this.made[key] = { walls, all: walls.concat(this.list.flatMap(pick)) }).all; }
  forCar(walls) { return this.#join('car', walls, r => r.edges); }
  asBlocks(walls) { return this.#join('blocks', walls, r => r.outline); }
  roofs(roofs) { return this.list.length ? roofs.concat(this.list.map(r => r.corners)) : roofs; }

  near(x, z, reach) { return this.list.some(r => Math.hypot(r.x - x, r.z - z) < r.reach + reach); }
  // The highest surface at a point that isn't above `limit`. Fills and returns `out`: height, and how steep it is each way.
  surface(x, z, limit, out) {
    out.h = out.gx = out.gz = 0;
    for (const r of this.list) {
      if (!r.has(x, z)) continue;
      const [h, steep] = r.shape.at((r.along(x, z) + r.long) / r.scale), high = h * r.scale;
      if (high <= limit && high > out.h) { out.h = high; out.gx = steep * r.sin; out.gz = steep * r.cos; }
    }
    return out;
  }

  // Why a ramp can't go there, or null if it can.
  blocked(ramp, walls, car) {
    if (this.list.length >= MOST) return 'most';
    if (this.list.some(r => Math.hypot(r.x - ramp.x, r.z - ramp.z) < r.reach + ramp.reach && (r.has(ramp.x, ramp.z) || ramp.has(r.x, r.z) || r.outline.some(a => ramp.outline.some(b => lineGap(a, b.ax, b.az, b.bx, b.bz) < 0.02))))) return 'ramp';
    if (car && ramp.has(car.x, car.z, CAR.length / 2 * car.scale)) return 'car';
    const near = walls.filter(w => gap(w, ramp.x, ramp.z) < ramp.reach + 0.05), outline = ramp.outline;
    return near.some(w => ramp.has(w.ax, w.az) || outline.some(b => lineGap(w, b.ax, b.az, b.bx, b.bz) < 0.02)) ? 'wall' : null;
  }
}
