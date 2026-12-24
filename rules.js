// The rules of the game: drift scoring and power-ups. No graphics in here.
import { CAR } from './physics.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const round10 = n => Math.round(n / 10) * 10;

export const MAX_LINKS = 5, MAX_TOKENS = 2, TOKEN_LIFE = 16;
export const POWERS = {
  nitro: { name: 'NITRO', does: 'FULL SEND', seconds: 4, color: '#2f9bff' },
  double: { name: 'DOUBLE POINTS', does: 'EVERY DRIFT PAYS ×2', seconds: 10, color: '#ffc62e' },
  shield: { name: 'SHIELD', does: 'SURVIVES ONE CRASH', seconds: 15, color: '#b06bff' },
  ice: { name: 'ICE', does: 'HUGE SLIDES', seconds: 8, color: '#9fe8ff' },
  portals: { name: 'PORTALS', does: 'IN ONE, OUT THE OTHER', seconds: 14, color: '#ff3fc8' },
  rain: { name: 'CONE RAIN', does: 'SMASH THEM ALL', seconds: 12, color: '#ff7a1a' },
};
export const RAIN = { points: 100, every: 0.22, most: 18, gravity: 6 };

// Points build up while sideways and are banked when the drift ends. Swapping
// direction without stopping links the drifts, which multiplies the whole chain.
export class DriftScore {
  constructor() { this.grace = 0; this.reset(); }

  reset() { this.raw = 0; this.links = 1; this.side = 0; this.other = 0; this.idle = 0; }

  // How hot the drift is, for the effects and music: 0 when not drifting, then 1 to 5 with each link.
  get level() { return this.points >= 60 ? this.links : 0; }
  get points() { return round10(this.raw * this.links); }

  // Going through a portal mid-drift counts as a link.
  link() {
    if (!this.level) return false;
    this.links = Math.min(MAX_LINKS, this.links + 1); this.idle = 0; return true;
  }

  finish(type) {
    const points = this.points, links = this.links;
    this.reset();
    return points >= 100 ? { type, points, links } : null;
  }

  // flying: the car is in the air, so the drift is kept safe but earns nothing until it lands.
  update(dt, car, { double = false, shield = false, flying = false } = {}) {
    this.grace -= dt;
    if (car.impact > 0.5 && this.raw > 0 && this.grace <= 0) {
      if (!shield) return this.finish('crash');
      // Don't spend the shield on a drift too small to bank.
      if (this.points >= 100) { this.grace = 1; return { type: 'saved', points: this.points }; }
    }
    if (flying) return null;
    const angle = Math.abs(car.slip) * 180 / Math.PI;
    if (angle > 14 && car.speed > 0.6) {
      const side = Math.sign(car.slip);
      this.idle = 0;
      this.side ||= side;
      // Hold the new direction briefly, so a wobble doesn't count as a link.
      this.other = side === this.side ? 0 : this.other + dt;
      if (this.other > 0.2) { this.side = side; this.other = 0; this.links = Math.min(MAX_LINKS, this.links + 1); }
      this.raw += angle * car.speed * dt * 4 * (double ? 2 : 1);
      return this.points >= 60 ? { type: 'drift', points: this.points, links: this.links, angle: Math.round(angle / 5) * 5 } : null;
    }
    if (this.raw > 0 && (this.idle += dt) > 0.8) return this.finish('bank');
    return null;
  }
}

export const AIR = { least: 0.24, pays: 800, police: 500, moment: 0.45 };
// Points for air time. Landing in a drift, or catching one just after, pays double.
export class AirTime {
  constructor() { this.clear(); }
  clear() { this.jump = null; }

  // over: how many police cars the player is above right now.
  update(dt, car, over = 0) {
    const flying = car.flight > 0, drifting = Math.abs(car.slip) > 14 * Math.PI / 180 && car.speed > 0.6;
    if (car.flight >= AIR.least || (car.landing?.time ?? 0) >= AIR.least) this.jump = this.jump && this.jump.left === null ? this.jump : { time: 0, over: 0, left: null };
    const { jump } = this; if (!jump) return null;
    if (car.impact > 0.5) { this.clear(); return { type: 'spoiled' }; }
    if (flying && jump.left === null) { jump.time = car.flight; jump.over = Math.max(jump.over, over); return null; }
    if (jump.left === null) { jump.time = car.landing?.time ?? jump.time; jump.left = AIR.moment; }
    jump.left -= dt;
    if (!drifting && jump.left > 0) return null;
    this.clear();
    return { type: 'air', time: jump.time, over: jump.over, drift: drifting, points: round10(jump.time * AIR.pays * (drifting ? 2 : 1)) + jump.over * AIR.police };
  }
}

export const gap = (w, x, z) => {
  const ex = w.bx - w.ax, ez = w.bz - w.az;
  const t = clamp(((x - w.ax) * ex + (z - w.az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
  return Math.hypot(x - w.ax - ex * t, z - w.az - ez * t);
};
export const inside = (shape, x, z) => shape.reduce((odd, [ax, az], i) => {
  const [bx, bz] = shape[(i + 1) % shape.length];
  return (az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax ? !odd : odd;
}, false);

// Shortest distance between a wall and the straight line from (x0, z0) to (x1, z1).
export function lineGap(w, x0, z0, x1, z1) {
  const side = (ax, az, bx, bz, px, pz) => (bx - ax) * (pz - az) - (bz - az) * (px - ax);
  if (side(x0, z0, x1, z1, w.ax, w.az) * side(x0, z0, x1, z1, w.bx, w.bz) < 0 &&
      side(w.ax, w.az, w.bx, w.bz, x0, z0) * side(w.ax, w.az, w.bx, w.bz, x1, z1) < 0) return 0;
  const line = { ax: x0, az: z0, bx: x1, bz: z1 };
  return Math.min(gap(w, x0, z0), gap(w, x1, z1), gap(line, w.ax, w.az), gap(line, w.bx, w.bz));
}

// Open floor the car can drive straight to: clear of walls, not under a table, not on another token.
export function findSpot(car, { walls, roofs = [], taken = [], home = car, from = 0.7, to = 2.5, apart = 0.6, edge = 0.24 }, random = Math.random) {
  const near = walls.filter(w => gap(w, car.x, car.z) < to + edge);
  for (let tries = 0; tries < 24; tries++) {
    const a = random() * Math.PI * 2, d = from + random() * (to - from), sin = Math.sin(a), cos = Math.cos(a);
    const x = car.x + sin * d, z = car.z + cos * d;
    if (!walls.length && Math.hypot(x - home.x, z - home.z) > 1.6) continue; // no scan: stay close by
    if (taken.some(t => Math.hypot(t.x - x, t.z - z) < apart) || roofs.some(r => inside(r, x, z))) continue;
    if (near.some(w => gap(w, x, z) < edge)) continue;
    if (near.every(w => lineGap(w, car.x + sin * 0.2, car.z + cos * 0.2, x, z) > CAR.width * 0.55 * car.scale)) return { x, z };
  }
  return null;
}

// How far open floor stretches from a point in each direction, up to `max`. Thin things like
// table legs, and hairline gaps between walls, are smoothed over.
export function openReach(x, z, walls, max, rays = 128) {
  const step = Math.PI * 2 / rays, reach = new Float32Array(rays).fill(max);
  for (const w of walls) {
    if (gap(w, x, z) > max) continue;
    const ax = w.ax - x, az = w.az - z, ex = w.bx - w.ax, ez = w.bz - w.az;
    let a = Math.atan2(ax, az), turn = Math.atan2(w.bx - x, w.bz - z) - a;
    turn -= Math.PI * 2 * Math.round(turn / (Math.PI * 2));
    if (turn < 0) { a += turn; turn = -turn; }
    for (let i = Math.ceil(a / step); i * step <= a + turn; i++) {
      const dx = Math.sin(i * step), dz = Math.cos(i * step), across = dx * ez - dz * ex;
      if (Math.abs(across) < 1e-9) continue;
      const d = (ax * ez - az * ex) / across, k = (i % rays + rays) % rays;
      if (d > 0 && d < reach[k]) reach[k] = d;
    }
  }
  const pass = (list, size, pick) => list.map((_, i) => {
    let v = list[i];
    for (let o = -size; o <= size; o++) v = pick(v, list[(i + o + rays) % rays]);
    return v;
  });
  return pass(pass(pass(pass(reach, 1, Math.min), 1, Math.max), 2, Math.max), 2, Math.min);
}

export const touching = (car, x, z, radius) => {
  const s = Math.sin(car.yaw), c = Math.cos(car.yaw), dx = x - car.x, dz = z - car.z;
  const along = dx * s + dz * c, side = dx * c - dz * s;
  const l = CAR.length / 2 * car.scale, w = CAR.width / 2 * car.scale;
  return Math.hypot(along - clamp(along, -l, l), side - clamp(side, -w, w)) < radius;
};

// Tokens to drive through, and the powers they give.
export class PowerUps {
  constructor(random = Math.random) { this.random = random; this.clear(); }

  clear() { this.tokens = []; this.active = {}; this.next = 2.5; this.last = null; this.home = null; }

  has(power) { return (this.active[power] ?? 0) > 0; }
  use(power) { delete this.active[power]; }
  fraction(power) { return (this.active[power] ?? 0) / POWERS[power].seconds; }

  update(dt, car, { walls, roofs }) {
    const events = [];
    this.home ??= { x: car.x, z: car.z };
    for (const power in this.active)
      if ((this.active[power] -= dt) <= 0) { delete this.active[power]; events.push({ type: 'end', power }); }

    this.tokens = this.tokens.filter(t => {
      t.age += dt;
      if (!touching(car, t.x, t.z, 0.09 * Math.max(car.scale, 0.6))) return t.age < TOKEN_LIFE;
      this.active[t.power] = POWERS[t.power].seconds;
      this.next = Math.max(this.next, 2);
      events.push({ type: 'pickup', power: t.power, x: t.x, z: t.z });
      return false;
    });

    if ((this.next -= dt) <= 0 && this.tokens.length < MAX_TOKENS) {
      const spot = findSpot(car, { walls, roofs, taken: this.tokens, home: this.home }, this.random);
      this.next = spot ? 4 : 0.4;
      if (spot) {
        // Prefer something different from the last one and from what is already out.
        const all = Object.keys(POWERS), fresh = all.filter(p => p !== this.last && !this.tokens.some(t => t.power === p));
        const from = fresh.length ? fresh : all;
        this.last = from[Math.floor(this.random() * from.length)];
        this.tokens.push({ ...spot, power: this.last, age: 0 });
      }
    }
    return events;
  }
}

// Cones that drop from the ceiling during Cone Rain, to be smashed for points.
export class ConeRain {
  constructor(random = Math.random) { this.random = random; this.clear(); }

  clear() { this.cones = []; this.next = 0; this.streak = 0; }

  update(dt, car, raining, { walls, roofs, ceiling = 2.4 }, home) {
    const events = [], r = this.random;
    if (!raining) this.next = this.streak = 0;
    else if ((this.next -= dt) <= 0 && this.cones.length < RAIN.most) {
      const spot = findSpot(car, { walls, roofs, home, taken: this.cones, from: 0.35, to: 1.7, apart: 0.2, edge: 0.12 }, r);
      this.next = spot ? RAIN.every : 0.12;
      if (spot) this.cones.push({ ...spot, y: ceiling, from: ceiling, vy: 0, age: 0, landed: false, turn: r() * 6.28, flips: 1 + Math.floor(r() * 2) });
    }
    this.cones = this.cones.filter(o => {
      o.age += dt;
      if (o.y > 0 || o.vy > 0) {
        o.vy -= RAIN.gravity * dt; o.y += o.vy * dt;
        if (o.y <= 0) {
          if (!o.landed) events.push({ type: 'land', x: o.x, z: o.z });
          o.y = 0; o.landed = true; o.vy = o.vy < -0.8 ? -o.vy * 0.3 : 0;
        }
      }
      if (o.y < 0.12 * car.scale && touching(car, o.x, o.z, 0.036 * car.scale)) {
        events.push({ type: 'smash', x: o.x, y: o.y, z: o.z, streak: ++this.streak }); return false;
      }
      // When the rain stops, the leftovers pop one by one.
      if (!raining && (o.leave = (o.leave ?? r() * 0.9) - dt) <= 0) { events.push({ type: 'pop', x: o.x, y: o.y, z: o.z }); return false; }
      return true;
    });
    return events;
  }
}

const turned = (x, z, a) => ({ x: x * Math.cos(a) + z * Math.sin(a), z: z * Math.cos(a) - x * Math.sin(a) });
// Is anything closer than `room` to the straight line between two points?
const blocked = (walls, x0, z0, x1, z1, room) => {
  const left = Math.min(x0, x1) - room, right = Math.max(x0, x1) + room, back = Math.min(z0, z1) - room, front = Math.max(z0, z1) + room;
  return walls.some(w => Math.max(w.ax, w.bx) > left && Math.min(w.ax, w.bx) < right && Math.max(w.az, w.bz) > back && Math.min(w.az, w.bz) < front
    && lineGap(w, x0, z0, x1, z1) < room);
};

// With boundaries off, the last place the car reached without passing through anything, so it
// can go back there when they return. Gives back `last` while the car is in or behind something.
export function safeSpot(last, car, walls) {
  const reach = (CAR.length - CAR.width) / 2 * car.scale, x = Math.sin(car.yaw) * reach, z = Math.cos(car.yaw) * reach;
  if (last && (blocked(walls, last.x, last.z, car.x, car.z, 0.01) || blocked(walls, car.x - x, car.z - z, car.x + x, car.z + z, 0.01))) return last;
  return { x: car.x, z: car.z, yaw: car.yaw };
}

// Two places for portals, each { x, z, nx, nz } with (nx, nz) pointing out into the room.
// They go on real walls with clear floor in front, or stand free, facing the player, if `free`.
// view: where the player is and which way they look, { x, z, dx, dz }.
export function findPortals(car, { walls, sides = [], roofs = [] }, view = { x: car.x, z: car.z, dx: 0, dz: 0 }, free = false, random = Math.random) {
  const k = Math.max(car.scale, 0.6), good = [];
  const clear = s => !blocked(walls, s.x + s.nx * 0.14, s.z + s.nz * 0.14, s.x + s.nx * 0.8, s.z + s.nz * 0.8, 0.13 * k);
  if (free) {
    for (let i = 0; i < 12 && good.length < 2; i++) {
      const p = findSpot(car, { walls, roofs, taken: good, from: 0.8, to: 2.2, apart: 1.1, edge: 0.3 }, random); if (!p) continue;
      const d = Math.hypot(view.x - p.x, view.z - p.z) || 1, s = { ...p, nx: (view.x - p.x) / d, nz: (view.z - p.z) / d, free: true };
      if (clear(s)) good.push(s);
    }
    return good.length === 2 ? good : null;
  }
  const spots = [];
  sides.forEach((w, side) => {
    const length = Math.hypot(w.bx - w.ax, w.bz - w.az), edge = 0.32 * k; if (length < edge * 2) return;
    const ex = (w.bx - w.ax) / length, ez = (w.bz - w.az) / length, flip = (car.x - w.ax) * ez - (car.z - w.az) * ex < 0 ? -1 : 1;
    const nx = ez * flip, nz = -ex * flip, count = Math.min(8, Math.ceil(length / 0.35));
    for (let i = 0; i < count; i++) {
      const t = edge + (i + random()) / count * (length - edge * 2);
      spots.push({ x: w.ax + ex * t + nx * 0.05, z: w.az + ez * t + nz * 0.05, nx, nz, side, order: random() });
    }
  });
  for (const s of spots.sort((a, b) => a.order - b.order)) {
    if (good.length >= 12) break;
    if (clear(s) && !blocked(walls, car.x, car.z, s.x + s.nx * 0.4, s.z + s.nz * 0.4, 0.01)) good.push(s); // same room as the car
  }
  // Far apart, on different walls, and where the player is looking.
  let best = null, top = 0;
  const seen = s => (s.x - view.x) * view.dx + (s.z - view.z) * view.dz > 0 ? 0.7 : 0;
  good.forEach((a, i) => good.slice(i + 1).forEach(b => {
    const apart = Math.hypot(a.x - b.x, a.z - b.z); if (apart < 0.9) return;
    const value = Math.min(apart, 3) + (a.side !== b.side ? 0.8 : 0) + seen(a) + seen(b) + random() * 0.8;
    if (value > top) { top = value; best = [a, b]; }
  }));
  return best;
}

// A linked pair of portals. The car is moved by turning its position, heading and speed from one
// opening to the other, so what goes in one side comes out of the other without a jump.
export class Portals {
  constructor(random = Math.random) { this.random = random; this.clear(); }

  clear() { this.gates = null; this.transit = null; this.wait = 0; this.tries = 0; }

  // How far the car's body is from a portal's surface.
  gap(car, g) {
    const rad = CAR.width / 2, lean = Math.abs(Math.sin(car.yaw) * g.nx + Math.cos(car.yaw) * g.nz);
    return (car.x - g.x) * g.nx + (car.z - g.z) * g.nz - ((CAR.length / 2 - rad) * lean + rad) * car.scale;
  }

  update(dt, car, active, room, view) {
    const k = Math.max(car.scale, 0.6);
    if (this.transit) {
      const { to } = this.transit, out = car.vx * to.nx + car.vz * to.nz;
      // Keep moving out, and stay inside the opening.
      if (out < 1.6) { car.vx += (1.6 - out) * to.nx; car.vz += (1.6 - out) * to.nz; }
      const side = (car.x - to.x) * to.nz - (car.z - to.z) * to.nx, over = side - clamp(side, -0.13 * k, 0.13 * k);
      car.x -= over * to.nz; car.z += over * to.nx;
      if (this.gap(car, to) < 0.02) return [];
      this.transit = null; return [{ type: 'out', gate: to }];
    }
    if (!active) {
      const open = this.gates; this.clear();
      return open ? [{ type: 'close' }] : [];
    }
    if (!this.gates) {
      if ((this.wait -= dt) > 0) return [];
      this.wait = 0.25;
      this.gates = findPortals(car, room, view, !room.sides?.length || ++this.tries > 4, this.random);
      return this.gates ? [{ type: 'open' }] : [];
    }
    for (const [i, from] of this.gates.entries()) {
      const into = -(car.vx * from.nx + car.vz * from.nz), ahead = (car.x - from.x) * from.nx + (car.z - from.z) * from.nz;
      const side = (car.x - from.x) * from.nz - (car.z - from.z) * from.nx;
      if (into < 0.15 || ahead < 0 || Math.abs(side) > 0.2 * k || this.gap(car, from) > 0.09 + into * car.scale * dt * 1.5) continue;
      const to = this.gates[1 - i], turn = Math.atan2(to.nx, to.nz) - Math.atan2(-from.nx, -from.nz);
      const at = turned(car.x - from.x, car.z - from.z, turn), v = turned(car.vx, car.vz, turn);
      const speed = Math.hypot(v.x, v.z), boost = clamp(Math.max(speed * 1.2, 2.2), 0, Math.max(speed, 4.6)) / speed;
      Object.assign(car, { x: to.x + at.x, z: to.z + at.z, yaw: car.yaw + turn, vx: v.x * boost, vz: v.z * boost });
      this.transit = { from, to, turn };
      return [{ type: 'in', from, to }];
    }
    return [];
  }

  // Where the half of the car that hasn't gone in yet should be drawn.
  ghost(car) {
    const { from, to, turn } = this.transit, at = turned(car.x - to.x, car.z - to.z, -turn);
    return { x: from.x + at.x, z: from.z + at.z, yaw: car.yaw - turn };
  }
}
