// The police helicopter that joins at four stars: how it flies, and how its searchlight finds and loses you. No graphics in here.
import { inside } from './rules.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const HELI = {
  star: 4,                       // joins at this many wanted stars
  high: 1.35, head: 0.6,         // metres above the floor, and how far it keeps from your head
  beam: 0.24,                    // radius of the light on the floor, for a full-size car
  agile: 8.5, fast: 3.4,         // how hard the light can turn (m/s²) and how fast it can go, for a full-size car
  slip: 0.2, search: 1.1,        // seconds outside the light before it has lost you, and before it looks for you again
  portal: 2.4,                   // the same, after you went through a portal
  read: 0.14,                    // seconds it takes to read a change of direction
  slows: 0.5,                    // in the light, the escape bar fills at this rate
};

export class Helicopter {
  constructor(random = Math.random) { this.random = random; this.clear(); }

  clear() {
    Object.assign(this, { mode: 'off', age: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, roll: 0, size: 1, door: null, side: 1,
      spot: { x: 0, z: 0, vx: 0, vz: 0 }, radius: HELI.beam, lit: false, seen: 0, out: 0, lost: 0, last: null, evx: 0, evz: 0, turn: 0 });
  }
  get here() { return this.mode !== 'off'; }

  // A place on a wall to come in or go out by: far from the car to arrive, close to the helicopter to leave.
  #door(from, sides, far) {
    let best = null, top = -1e9;
    for (const w of sides) {
      const dx = w.bx - w.ax, dz = w.bz - w.az, length = Math.hypot(dx, dz); if (length < 0.8) continue;
      const t = clamp(((from.x - w.ax) * dx + (from.z - w.az) * dz) / (length * length), 0.4 / length, 1 - 0.4 / length), x = w.ax + dx * t, z = w.az + dz * t, d = Math.hypot(from.x - x, from.z - z);
      const flip = (from.x - w.ax) * dz - (from.z - w.az) * dx < 0 ? -1 : 1, value = far ? Math.min(d, 2.5) + this.random() * 0.3 : -d;
      if (value > top) { top = value; best = { x, z, nx: dz / length * flip, nz: -dx / length * flip }; }
    }
    return best;
  }

  // Where it wants to be: past the car as you see it, so it never hangs in front of your face, and on your side of the walls.
  #post(car, head, sides) {
    let dx = car.x - head.x, dz = car.z - head.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
    const sway = Math.sin(this.age * 0.5) * 0.35, ox = dx * 0.5 + dz * sway, oz = dz * 0.5 - dx * sway; let reach = 1;
    for (const w of sides) {
      const ex = w.bx - w.ax, ez = w.bz - w.az, cross = ox * ez - oz * ex; if (Math.abs(cross) < 1e-6) continue;
      const t = ((w.ax - car.x) * ez - (w.az - car.z) * ex) / cross, u = ((w.ax - car.x) * oz - (w.az - car.z) * ox) / cross;
      if (t > 0 && u > -0.05 && u < 1.05) reach = Math.min(reach, Math.max(-0.4, t - 0.35 / Math.hypot(ox, oz)));
    }
    const post = { x: car.x + ox * reach, z: car.z + oz * reach }, hx = post.x - head.x, hz = post.z - head.z, h = Math.hypot(hx, hz) || 1;
    if (h < HELI.head) { post.x = head.x + hx / h * HELI.head; post.z = head.z + hz / h * HELI.head; }
    return post;
  }

  #fly(dt, to, high, quick) {
    const pull = (p, v, goal) => clamp((goal - p) * quick * quick - v * quick * 1.8, -5, 5), ax = pull(this.x, this.vx, to.x), az = pull(this.z, this.vz, to.z), ay = pull(this.y, this.vy, high);
    this.vx += ax * dt; this.vz += az * dt; this.vy += ay * dt; this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
    // It leans the way it is pushing.
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), ease = 1 - Math.exp(-dt * 5);
    this.pitch += (clamp((ax * s + az * c) * 0.09 + (this.vx * s + this.vz * c) * 0.12, -0.45, 0.45) - this.pitch) * ease;
    this.roll += (clamp((ax * c - az * s) * 0.09, -0.45, 0.45) - this.roll) * ease;
  }

  // Never into a wall, or into you. Whatever it is pushed off, it stops flying towards.
  #clear(car, head, sides) {
    const push = (nx, nz, by) => { this.x += nx * by; this.z += nz * by; const v = this.vx * nx + this.vz * nz; if (v < 0) { this.vx -= nx * v; this.vz -= nz * v; } };
    for (let i = 0; i < 2; i++) {
      const hx = this.x - head.x, hz = this.z - head.z, h = Math.hypot(hx, hz) || 1e-6; if (h < HELI.head) push(hx / h, hz / h, HELI.head - h);
      for (const w of sides) {
        const ex = w.bx - w.ax, ez = w.bz - w.az, length = Math.hypot(ex, ez); if (length < 0.3) continue;
        const flip = (car.x - w.ax) * ez - (car.z - w.az) * ex < 0 ? -1 : 1, nx = ez / length * flip, nz = -ex / length * flip;
        const off = (this.x - w.ax) * nx + (this.z - w.az) * nz, t = ((this.x - w.ax) * ex + (this.z - w.az) * ez) / (length * length);
        if (off < 0.28 && off > -0.5 && t > 0 && t < 1) push(nx, nz, 0.28 - off);
      }
    }
  }

  // with: { wanted, sides, roofs, ceiling, head: { x, z }, away }
  //   wanted: the chase calls for it. roofs: table tops. away: the player is inside a portal.
  // Events: arrive, spotted, slipped (how: swerve, table or portal), gone.
  update(dt, car, w) {
    const events = [], k = Math.max(car.scale, 0.45), high = Math.min(HELI.high, w.ceiling - 0.4), { spot } = this; this.age += dt; this.radius = HELI.beam * k;
    if (this.mode === 'off') {
      if (!w.wanted) return events;
      const door = this.#door(car, w.sides, true), a = this.random() * 6.283; this.clear(); this.mode = 'arrive'; this.door = door; this.y = high;
      if (door) { this.x = door.x - door.nx * 0.6; this.z = door.z - door.nz * 0.6; this.vx = door.nx; this.vz = door.nz; this.yaw = Math.atan2(door.nx, door.nz); }
      else { this.x = car.x + Math.sin(a) * 1.6; this.z = car.z + Math.cos(a) * 1.6; this.y = w.ceiling - 0.2; this.size = 0; this.yaw = a + Math.PI; }
      Object.assign(spot, { x: this.x + (door?.nx ?? 0) * 1.1, z: this.z + (door?.nz ?? 0) * 1.1, vx: 0, vz: 0 }); events.push({ type: 'arrive' });
    }
    if (!w.wanted && this.mode !== 'leave') { this.mode = 'leave'; this.age = 0; this.lit = false; this.door = this.#door(this, w.sides, false); }

    if (this.mode === 'leave') {
      const { door } = this, to = door ? { x: door.x - door.nx * 0.9, z: door.z - door.nz * 0.9 } : this;
      if (this.age > 0.7) this.#fly(dt, to, high + 0.1, 1.9); else this.#fly(dt, this, high, 2);
      if (this.age > 0.7) this.#face(dt, door ? Math.atan2(-door.nx, -door.nz) : this.yaw, 3);
      if (!door) this.size = clamp((2.2 - this.age) * 2, 0, 1);
      if (door ? (this.x - door.x) * door.nx + (this.z - door.z) * door.nz < -0.5 || this.age > 6 : this.age > 2.2) { this.clear(); events.push({ type: 'gone' }); }
      return events;
    }
    this.size = Math.min(1, this.size + dt * 2);
    if (this.door && (this.x - this.door.x) * this.door.nx + (this.z - this.door.z) * this.door.nz > 0.45) this.door = null; // all the way in
    if (this.mode === 'arrive' && !this.door && this.size >= 1) this.mode = 'hover';

    // Through a portal or under a table, it can't see where you went, so it hangs over the last place it saw you.
    const under = w.roofs.some(r => inside(r, car.x, car.z)), hidden = under || w.away, seenAt = hidden || this.lost > 0 ? this.last ?? car : car;
    this.#fly(dt, this.#post(seenAt === car ? car : { ...seenAt, scale: car.scale }, w.head, w.sides), high + Math.sin(this.age * 1.7) * 0.025, 2.1);
    if (this.mode === 'hover') this.#clear(car, w.head, w.sides);
    this.#face(dt, Math.atan2(spot.x - this.x, spot.z - this.z), 2.6);

    // The light. It follows where you're heading, but it can only turn so hard.
    const ease = 1 - Math.exp(-dt / HELI.read); this.evx += (car.vx * car.scale - this.evx) * ease; this.evz += (car.vz * car.scale - this.evz) * ease;
    if (hidden) this.lost = Math.max(this.lost, w.away ? HELI.portal : 0.9); else this.lost = Math.max(0, this.lost - dt);
    let tx, tz, fx = 0, fz = 0, hard = HELI.agile * k;
    if (this.lost > 0) { // sweep around where it last saw you
      const c = this.last ?? spot; this.turn += dt * 2.6; const r = (0.35 + 0.15 * Math.sin(this.turn * 0.7)) * (0.6 + k * 0.4); tx = c.x + Math.sin(this.turn) * r; tz = c.z + Math.cos(this.turn) * r; hard *= 0.6;
    } else { fx = this.evx; fz = this.evz; tx = car.x + fx * 0.06; tz = car.z + fz * 0.06; }
    let ax = (fx + (tx - spot.x) * 4 - spot.vx) * 9, az = (fz + (tz - spot.z) * 4 - spot.vz) * 9; const a = Math.hypot(ax, az); if (a > hard) { ax *= hard / a; az *= hard / a; }
    spot.vx += ax * dt; spot.vz += az * dt; const v = Math.hypot(spot.vx, spot.vz), most = HELI.fast * k; if (v > most) { spot.vx *= most / v; spot.vz *= most / v; }
    spot.x += spot.vx * dt; spot.z += spot.vz * dt;

    const near = Math.hypot(car.x - spot.x, car.z - spot.z) < this.radius && !hidden && this.mode === 'hover';
    if (near) { this.out = 0; this.last = { x: car.x, z: car.z }; } else this.out += dt;
    if (!this.lit && near && this.lost <= 0) { this.lit = true; this.seen = 0; events.push({ type: 'spotted' }); }
    else if (this.lit && (hidden || this.out > HELI.slip)) {
      const how = w.away ? 'portal' : under ? 'table' : 'swerve', { seen } = this; this.lit = false; this.lost = Math.max(this.lost, HELI.search); this.turn = Math.atan2(spot.vx, spot.vz); events.push({ type: 'slipped', how, after: seen });
    }
    if (this.lit) this.seen += dt;
    return events;
  }
  #face(dt, way, quick) { const d = way - this.yaw; this.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * (1 - Math.exp(-dt * quick)); }
}
