// The police chase: cars that hunt the player round the room. No graphics in here.
import { CAR, DriftCar } from './physics.js';
import { round10 } from './rules.js';
import { HELI } from './helicopter.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

export const CHASE = {
  first: 1200, notice: 2500, rest: 12, // drift points that bring the police, and the least seconds between chases
  siren: 2.8, door: 1.3,               // seconds of warning, and how long the wall flashes before they come through it
  hold: 2, reach: 0.17,                // caught after this many seconds this close (metres between the cars)
  escape: 9, clear: 0.32,              // seconds of drifting to fill the escape bar, at least this far away
  star: 11, most: 5, known: 3,         // seconds of chase for each wanted star. The pot pays ×1 for each one.
                                       // Each getaway starts the next chase a star higher, up to `known`
  cars: [1, 1, 2, 2, 3],               // how many police cars at each star
  room: 14, least: 0.45,               // open floor a chase wants (m², for a full-size car), and the smallest car it will use
};
// What each star brings, from the first to the fifth.
const RANK = {
  fast: [2.6, 3.8], slow: [1.7, 2.5], // m/s: chasing from afar, and right behind you
  lead: [0.35, 0.85],                  // how many seconds ahead they read your slide
  blind: [1.5, 0.8], shy: [0.45, 0.15], // seconds lost in your smoke, and after ramming you
};
// Grippy tyres: quick to turn in, but the front gives up first, so it runs wide where a drift car slides round.
const POLICE = { gripFront: 0.72, gripRear: 0.92, slipFront: 0.2, slipRear: 0.24, wheelTop: 4.4, motor: 7.5, gyro: 0, yawDamp: 0.02, steer: 0.62, steerRate: 14 };

// ---------- Finding the way ----------
const CELL = 0.1, SIDE = 84, SPAN = CELL * SIDE;
const DI = [1, -1, 0, 0, 1, 1, -1, -1], DJ = [0, 0, 1, -1, 1, -1, 1, -1]; // the four sides, then the corners

// The floor as squares: which ones a car fits on, and how far each is from the player.
export class Floor {
  constructor(walls, x, z, room = 0.125) {
    this.walls = walls; this.x = x; this.z = z; this.left = x - SPAN / 2; this.back = z - SPAN / 2;
    this.solid = new Uint8Array(SIDE * SIDE); this.steps = new Int16Array(SIDE * SIDE).fill(-1); this.queue = new Int32Array(SIDE * SIDE); this.open = 0;
    for (const w of walls) {
      const i0 = this.#at(Math.min(w.ax, w.bx) - room - this.left), i1 = this.#at(Math.max(w.ax, w.bx) + room - this.left);
      const j0 = this.#at(Math.min(w.az, w.bz) - room - this.back), j1 = this.#at(Math.max(w.az, w.bz) + room - this.back);
      const ex = w.bx - w.ax, ez = w.bz - w.az, len = ex * ex + ez * ez || 1;
      for (let j = Math.max(0, j0); j <= Math.min(SIDE - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(SIDE - 1, i1); i++) {
        const px = this.left + (i + 0.5) * CELL - w.ax, pz = this.back + (j + 0.5) * CELL - w.az, t = clamp((px * ex + pz * ez) / len, 0, 1);
        if (Math.hypot(px - ex * t, pz - ez * t) < room) this.solid[j * SIDE + i] = 1;
      }
    }
    // Ramps are solid all the way through.
    for (const r of new Set(walls.map(w => w.ramp))) if (r) for (let c = 0; c < this.solid.length; c++) { const p = this.spot(c); if (r.has(p.x, p.z)) this.solid[c] = 1; }
  }
  #at(d) { return Math.floor(d / CELL); }
  cell(x, z) { const i = this.#at(x - this.left), j = this.#at(z - this.back); return i < 0 || j < 0 || i >= SIDE || j >= SIDE ? -1 : j * SIDE + i; }
  spot(c) { return { x: this.left + (c % SIDE + 0.5) * CELL, z: this.back + (Math.floor(c / SIDE) + 0.5) * CELL }; }
  // The nearest square that is free, for a car pressed against a wall.
  free(x, z, ok = c => !this.solid[c], far = 3) {
    const home = this.cell(x, z); if (home < 0 || ok(home)) return home;
    let best = -1, near = 1e9; const hi = home % SIDE, hj = Math.floor(home / SIDE);
    for (let j = Math.max(0, hj - far); j <= Math.min(SIDE - 1, hj + far); j++) for (let i = Math.max(0, hi - far); i <= Math.min(SIDE - 1, hi + far); i++) {
      const c = j * SIDE + i, d = (i - hi) ** 2 + (j - hj) ** 2; if (d < near && ok(c)) { near = d; best = c; }
    }
    return best;
  }

  // Whether a wall stands between a point and a square.
  #behind(x, z, to) {
    const side = (ax, az, bx, bz, px, pz) => (bx - ax) * (pz - az) - (bz - az) * (px - ax);
    return this.walls.some(w => !w.ramp && side(x, z, to.x, to.z, w.ax, w.az) * side(x, z, to.x, to.z, w.bx, w.bz) < 0 && side(w.ax, w.az, w.bx, w.bz, x, z) * side(w.ax, w.az, w.bx, w.bz, to.x, to.z) < 0);
  }

  // Work it out into `steps`, and give how many squares can be reached.
  flood(x, z, steps = this.steps) {
    const { queue, solid } = this, home = this.cell(x, z); let start = home;
    // Pressed against a wall, the nearest free square can be on the far side of it, so stay on the floor already known.
    if (home >= 0 && solid[home]) start = this.known ? this.free(x, z, c => this.steps[c] >= 0, 5) : this.free(x, z, c => !solid[c] && !this.#behind(x, z, this.spot(c)), 5); // 5: up on a ramp
    steps.fill(-1); if (start < 0) return 0;
    if (steps === this.steps) this.known = true;
    let head = 0, tail = 0; queue[tail++] = start; steps[start] = 0;
    while (head < tail) {
      const c = queue[head++], i = c % SIDE, j = (c - i) / SIDE;
      for (let k = 0; k < 8; k++) {
        const di = DI[k], dj = DJ[k], ni = i + di, nj = j + dj, n = nj * SIDE + ni;
        if (ni < 0 || nj < 0 || ni >= SIDE || nj >= SIDE || steps[n] >= 0 || solid[n]) continue;
        if (di && dj && (solid[j * SIDE + ni] || solid[nj * SIDE + i])) continue; // no cutting corners
        steps[n] = steps[c] + 1; queue[tail++] = n;
      }
    }
    return tail;
  }

  clear(x0, z0, x1, z1) {
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (CELL * 0.5));
    for (let i = 1; i <= n; i++) { const c = this.cell(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n); if (c < 0 || this.solid[c]) return false; }
    return true;
  }
}

// ---------- Two cars touching ----------
// Each car is three circles along its length. Gives the gap, and where they are closest.
export function between(a, b) {
  let best = { gap: 1e9 };
  for (const i of [1, 0, -1]) for (const j of [1, 0, -1]) {
    const ra = (CAR.length - CAR.width) / 2 * a.scale * i, rb = (CAR.length - CAR.width) / 2 * b.scale * j;
    const ax = Math.sin(a.yaw) * ra, az = Math.cos(a.yaw) * ra, bx = Math.sin(b.yaw) * rb, bz = Math.cos(b.yaw) * rb;
    const dx = b.x + bx - a.x - ax, dz = b.z + bz - a.z - az, d = Math.hypot(dx, dz) || 1e-6, gap = d - CAR.width / 2 * (a.scale + b.scale);
    if (gap < best.gap) best = { gap, nx: dx / d, nz: dz / d, ax, az, bx, bz };
  }
  return best;
}
// Pushes them apart, and gives how hard they hit.
function bump(a, b, t, floor) {
  if (t.gap >= 0) return 0;
  // Never squeeze a car into a wall.
  const push = (car, by) => { const x = car.x + t.nx * by, z = car.z + t.nz * by, at = floor.cell(x, z); if (at < 0 || !floor.solid[at]) { car.x = x; car.z = z; } };
  push(a, t.gap * 0.35); push(b, -t.gap * 0.65);
  const speed = (b.vx - a.vx) * t.nx + (b.vz - a.vz) * t.nz; if (speed >= 0) return 0;
  const j = -speed * 0.62; // the police car gives way a little more, so a ram nudges rather than wrecks
  a.vx -= j * 0.75 * t.nx; a.vz -= j * 0.75 * t.nz; b.vx += j * 1.25 * t.nx; b.vz += j * 1.25 * t.nz;
  a.yawRate += clamp((t.az * -t.nx + t.ax * t.nz) * j * 9, -3, 3); b.yawRate += clamp((t.bz * t.nx - t.bx * t.nz) * j * 9, -3, 3);
  return -speed;
}

// ---------- One police car ----------
// It pictures itself driving a few different ways for the next moment, and picks the one that ends up best.
const TURNS = [0, -0.35, 0.35, -0.7, 0.7, -1, 1], MOMENT = 0.08, MOMENTS = 14;

class Unit {
  constructor(index) { this.index = index; this.car = new DriftCar(POLICE); this.steps = new Int16Array(SIDE * SIDE); this.clear(); }
  // mode: off, door (the wall is flashing), enter, hunt, leave.
  clear() {
    Object.assign(this, { mode: 'off', age: 0, door: null, size: 0, gap: 9, input: {}, path: null, aim: null, sees: false, think: 0, route: 0,
      blind: 0, spin: 0, slow: 0, shy: 0, choke: 0, coneRest: 0, fog: 0, lost: 0, stuck: 0, whip: 0, keep: 0, backed: 0, free: 0, dawdle: 0, mark: null, wild: 1, gear: 1, turn: 0, pace: 1 });
  }
  get here() { return this.mode === 'enter' || this.mode === 'hunt' || this.mode === 'leave'; }
  get after() { return this.mode === 'enter' || this.mode === 'hunt'; }

  // How far it would still have to drive from here.
  #left(floor, x, z, moment = MOMENTS - 1) {
    if (this.sees) { const to = this.path[moment]; return Math.hypot(to.x - x, to.z - z); }
    const c = floor.cell(x, z), n = c < 0 ? -1 : this.steps[c]; return n < 0 ? 9 : n * CELL;
  }

  choose(floor, others, fast) {
    const { car } = this, k = car.scale, nose = 0.17 * k; let best = 1e9, pick = null;
    for (const gear of [1, -1]) for (const pace of gear > 0 ? [1, 0.6] : [1]) for (const turn of TURNS) {
      let x = car.x, z = car.z, yaw = car.yaw, u = car.forward, steer = 0, cost = 0, left = MOMENTS, near = 0;
      while (left--) {
        const back = gear < 0 && left > 7, want = back ? -1.2 : gear < 0 ? 1.4 : fast * pace; // backing up means a three-point turn: back, then off the other way
        u += clamp(want - u, -5 * MOMENT, 4 * MOMENT); steer = (gear < 0 && !back ? -turn : turn) * POLICE.steer;
        const grip = 5 / Math.max(Math.abs(u), 0.3); // the tyres only turn it so fast
        yaw += clamp(u * Math.tan(steer) / 0.257, -grip, grip) * MOMENT;
        const s = Math.sin(yaw), c = Math.cos(yaw), ahead = u < 0 ? -nose : nose;
        x += s * u * k * MOMENT; z += c * u * k * MOMENT;
        const at = floor.cell(x + s * ahead, z + c * ahead); if (at < 0 || floor.solid[at]) { cost += 0.5 + left * 0.16 + Math.abs(u) * 0.15; near += (left + 1) * this.#left(floor, x, z); break; }
        near += this.#left(floor, x, z, MOMENTS - 1 - left);
      }
      const s = Math.sin(yaw), c = Math.cos(yaw);
      cost += (1.2 * near / MOMENTS + 0.4 * this.#left(floor, x, z) + 0.6 * this.#left(floor, x + s * 0.25 * k, z + c * 0.25 * k)) / k;
      // It wants to end up facing you, not backing towards you.
      if (this.sees) { const to = this.path[MOMENTS - 1], dx = to.x - x, dz = to.z - z, d = Math.hypot(dx, dz); if (d > 0.1 * k) cost += 0.55 * (1 - (dx * s + dz * c) / d); }
      for (const o of others) { const d = Math.hypot(o.car.x - x, o.car.z - z) / k; if (d < 0.5) cost += (0.5 - d) * 2; } // give each other room
      if (gear !== this.gear) cost += this.keep > 0 ? 2 : 0.3;
      if (gear < 0) cost += 0.5 + this.backed * 0.8;
      if (turn !== this.turn) cost += 0.03;
      if (cost < best) { best = cost; pick = { gear, pace, turn }; }
    }
    if (pick.gear !== this.gear) this.keep = 0.45;
    Object.assign(this, pick);
  }
}

// ---------- The chase ----------
// The car size that gives a chase enough room, up to the size the player chose.
export function fitScale(walls, car, chosen) {
  if (!walls.length) return chosen;
  const floor = new Floor(walls, car.x, car.z, 0.07 + 0.06 * Math.min(chosen, 0.7)), open = floor.flood(car.x, car.z) * CELL * CELL;
  if (open < 0.5) return chosen; // boxed in: nothing sensible to measure
  return Math.min(chosen, Math.max(CHASE.least, Math.round(Math.sqrt(open / CHASE.room) * 20) / 20));
}

// state: quiet, siren, hunt, leave.
export class Chase {
  constructor(random = Math.random) { this.random = random; this.units = [0, 1, 2].map(i => new Unit(i)); this.seen = 0; this.from = 1; this.clear(); }

  clear() {
    for (const u of this.units) u.clear();
    Object.assign(this, { state: 'quiet', heat: 0, wait: 0, age: 0, time: 0, stars: 1, pot: 0, escape: 0, caught: 0, floor: null, open: 0, think: 0, bend: 0, way: null, under: 0 });
  }
  get on() { return this.state === 'hunt'; }
  // Points earned now go in the pot.
  get taking() { return this.state === 'siren' || this.on; }
  get here() { return this.units.some(u => u.here); }
  get cop() { return this.units[0].car; } // the first one in
  get gap() { return Math.min(...this.units.map(u => u.after ? u.gap : 9)); }
  get pays() { return this.stars; }
  get ready() { return this.on && this.escape >= 1; }

  // Points the player banked. During a chase they go in the pot. Gives what is left for the total.
  bank(points) {
    if (this.taking) { this.pot += round10(points * this.pays); return 0; }
    this.heat += points; return points;
  }
  getAway() { if (!this.ready) return null; const { pot, time, stars } = this; this.#finish(); this.from = Math.min(CHASE.known, this.from + 1); return { pot, time, stars }; }
  #finish() {
    Object.assign(this, { state: 'leave', age: 0, heat: 0, wait: CHASE.rest, pot: 0, caught: 0, escape: 0 }); this.seen++;
    for (const u of this.units) if (u.here) { u.mode = 'leave'; u.age = 0; } else u.clear();
  }
  #rank(name) { const [from, to] = RANK[name]; return from + (to - from) * (this.stars - 1) / 4; }

  // Where a police car comes in: a real wall if there is one, away from the player but on the same floor.
  #entrance(car, sides, unit) {
    const spots = [], k = Math.max(car.scale, 0.45), { floor } = this, others = this.units.filter(u => u !== unit && u.mode !== 'off');
    for (const w of sides) {
      const length = Math.hypot(w.bx - w.ax, w.bz - w.az), edge = 0.3 * k; if (length < edge * 2) continue;
      const ex = (w.bx - w.ax) / length, ez = (w.bz - w.az) / length, flip = (car.x - w.ax) * ez - (car.z - w.az) * ex < 0 ? -1 : 1, nx = ez * flip, nz = -ex * flip;
      for (let i = 0; i < 6; i++) {
        const t = edge + (i + this.random()) / 6 * (length - edge * 2), x = w.ax + ex * t, z = w.az + ez * t;
        const inX = x + nx * 0.42 * k, inZ = z + nz * 0.42 * k, c = floor.cell(inX, inZ); if (c < 0 || floor.steps[c] < 0) continue;
        const far = floor.steps[c] * CELL; if (far < 1) continue;
        if (!floor.clear(x + nx * 0.2 * k, z + nz * 0.2 * k, inX, inZ)) continue;
        const run = floor.clear(inX, inZ, x + nx * 1.1 * k, z + nz * 1.1 * k) ? 0 : -1.5; // not into a nook, if there's a choice
        const apart = Math.min(1.5, ...others.map(u => Math.hypot(u.car.x - x, u.car.z - z)));
        // Backup likes to come from in front of the player.
        const ahead = unit.index ? ((x - car.x) * car.vx + (z - car.z) * car.vz) / (Math.hypot(x - car.x, z - car.z) * Math.max(car.speed, 1)) : 0;
        spots.push({ x, z, nx, nz, value: Math.min(far, 2.6) + this.random() * 0.7 + apart + ahead + run });
      }
    }
    if (spots.length) return spots.sort((a, b) => b.value - a.value)[0];
    // No wall to use: it appears on open floor.
    let best = null, top = 0;
    for (let i = 0; i < 60; i++) {
      const a = this.random() * 6.283, d = 1.2 + this.random() * 1.2, x = car.x + Math.sin(a) * d, z = car.z + Math.cos(a) * d, c = floor.cell(x, z);
      if (c < 0 || floor.steps[c] < 0) continue;
      const value = Math.min(2, floor.steps[c] * CELL) + this.random() * 0.4 + Math.min(1, ...others.map(u => Math.hypot(u.car.x - x, u.car.z - z)));
      if (value > top) { top = value; best = { x, z, nx: -Math.sin(a), nz: -Math.cos(a), open: true }; }
    }
    return best;
  }

  // Where the player will be, moment by moment, if they hold the same curve. Stops at walls.
  // `lead` is how long the curve is read for. After that, it assumes they straighten up. `early` skips ahead.
  #ahead(car, lead, early = 0) {
    const path = [], s = Math.sin(this.bend * MOMENT), c = Math.cos(this.bend * MOMENT), skip = Math.round(early / MOMENT);
    let { x, z } = car, vx = car.vx * car.scale * MOMENT, vz = car.vz * car.scale * MOMENT;
    for (let i = 1; i <= MOMENTS + skip; i++) {
      if (i * MOMENT < lead) [vx, vz] = [vx * c + vz * s, vz * c - vx * s];
      const at = this.floor.cell(x + vx, z + vz); if (at >= 0 && !this.floor.solid[at]) { x += vx; z += vz; }
      if (i > skip) path.push({ x, z });
    }
    return path;
  }

  // with: { walls, sides, level, smoke, shield, ice, away, cones, points, allowed, scale }
  //   level: the drift's links, 0 when not drifting. smoke: 0 to 1. away: the player is inside a portal.
  //   lit: the player is in the helicopter's searchlight, where smoke is no cover.
  //   points: in the drift under way. cones: [{ x, z }] standing on the floor. scale: the size the car is changing to.
  update(dt, car, w) {
    const events = [], { units } = this, scale = w.scale ?? car.scale; this.age += dt; this.under = 0; // under: how many are below a player in the air
    if (this.state === 'quiet') {
      this.wait -= dt;
      if (w.allowed && this.wait <= 0 && this.heat + w.points >= (this.seen ? CHASE.notice : CHASE.first)) {
        Object.assign(this, { state: 'siren', age: 0, time: 0, stars: this.from, pot: 0, escape: 0, caught: 0 }); events.push({ type: 'siren', stars: this.from });
      }
      return events;
    }
    // Keep a map of the floor, centred near the player.
    if (!this.floor || this.floor.walls !== w.walls || this.floor.size !== scale || Math.hypot(car.x - this.floor.x, car.z - this.floor.z) > SPAN / 2 - 1.6) {
      this.floor = new Floor(w.walls, car.x, car.z, 0.07 + 0.06 * scale); this.floor.size = scale; this.think = 0; for (const u of units) { u.steps.fill(-1); u.route = 0; }
    }
    if ((this.think -= dt) <= 0 && !w.away) { this.think = 0.25; this.open = this.floor.flood(car.x, car.z); }
    // How sharply the player is curving.
    const way = car.speed > 0.5 ? Math.atan2(car.vx, car.vz) : null;
    this.bend += ((way !== null && this.way !== null && dt > 0 ? clamp(wrap(way - this.way) / dt, -5, 5) : 0) - this.bend) * Math.min(1, dt * 7); this.way = way;

    if (this.state === 'siren') {
      if (this.age > 12 && units[0].mode === 'off') { const { pot } = this; this.clear(); this.wait = CHASE.rest; events.push({ type: 'off', pot }); return events; } // nowhere to come in
    } else if (this.on) {
      this.time += dt;
      const stars = Math.min(CHASE.most, this.from + Math.floor(this.time / CHASE.star));
      if (stars > this.stars) { this.stars = stars; events.push({ type: 'star', stars }); }
    }
    // Send in the cars this star calls for, as far as there is floor for them.
    const space = this.open * CELL * CELL / (scale * scale), send = this.state === 'siren' ? 1 : this.on ? Math.min(CHASE.cars[this.stars - 1], space < 6 ? 1 : space < 10 ? 2 : 3) : 0;
    if (!w.away && (this.on || this.age >= CHASE.siren - CHASE.door)) for (const u of units) if (u.index < send && u.mode === 'off') {
      const door = this.#entrance(car, w.sides, u); if (!door) break; // nowhere yet: keep looking
      Object.assign(u, { mode: 'door', age: 0, door }); u.car.x = door.x; u.car.z = door.z; events.push({ type: 'door', unit: u, ...door });
      if (u.index) events.push({ type: 'backup', unit: u });
      break;
    }
    for (const u of units) if (u.mode !== 'off') this.#step(u, dt, car, w, events);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) if (units[i].here && units[j].here) bump(units[i].car, units[j].car, between(units[i].car, units[j].car), this.floor);
    if (this.state === 'leave' && !units.some(u => u.mode !== 'off')) { this.state = 'quiet'; return events; }
    if (!this.on || w.away) return events;

    // Someone right on you for too long, and you're caught. Two of them is quicker.
    const near = units.filter(u => u.mode === 'hunt' && u.gap < CHASE.reach * car.scale + 0.02 && u.spin <= 0 && u.blind <= 0).length;
    const pinned = car.speed < 0.4 ? 1.35 : clamp(0.4 + this.time / 10, 0, 1), sliding = w.level > 1 ? 0.6 : 1, tight = 1 + 0.6 * clamp(1 - space / 12, 0, 1);
    this.caught = clamp(this.caught + (near ? dt / (CHASE.hold * tight) * pinned * sliding * (near > 1 ? 1.25 : 1) : -dt / 1.6), 0, 1);
    const before = this.escape;
    if (w.level > 0 && this.gap > CHASE.clear * car.scale) this.escape = Math.min(1, this.escape + dt / CHASE.escape * (1 + (w.level - 1) * 0.3) * (w.lit ? HELI.slows : 1));
    if (before < 1 && this.escape >= 1) events.push({ type: 'ready' });
    if (this.caught >= 1) {
      if (w.shield) { this.caught = 0; for (const u of units) if (u.mode === 'hunt') { u.spin = 2; u.shy = 1; } events.push({ type: 'shielded' }); return events; }
      const lost = this.pot; this.#finish(); this.from = 1; events.push({ type: 'busted', lost });
    }
    return events;
  }

  #step(u, dt, car, w, events) {
    const cop = u.car, { floor } = this; u.age += dt; cop.scale = car.scale;
    if (u.mode === 'door') {
      if (Math.hypot(u.door.x - car.x, u.door.z - car.z) < 0.6 * car.scale && !w.away) { u.clear(); return; } // you're in the way: try another wall
      if (u.age < CHASE.door) return;
      const { x, z, nx, nz, open } = u.door, k = car.scale;
      cop.place(x - (open ? 0 : nx * 0.3 * k), z - (open ? 0 : nz * 0.3 * k), Math.atan2(nx, nz));
      Object.assign(u, { mode: 'enter', age: 0, size: open ? 0 : 1 });
      if (this.state === 'siren') { this.state = 'hunt'; this.age = 0; }
      events.push({ type: 'enter', unit: u, ...u.door }); return;
    }
    if (u.mode === 'enter') {
      const d = u.door, v = d.open ? 0.01 : 1.6; u.size = Math.min(1, u.size + dt * 4);
      cop.vx = d.nx * v; cop.vz = d.nz * v; cop.wheel = cop.forward = cop.speed = v; cop.x += cop.vx * dt * cop.scale; cop.z += cop.vz * dt * cop.scale;
      cop.wheelTurn += v / CAR.wheelRadius * dt; cop.frontTurn = cop.wheelTurn;
      if (d.open ? u.age > 0.4 : (cop.x - d.x) * d.nx + (cop.z - d.z) * d.nz > 0.33 * cop.scale) { u.mode = 'hunt'; u.age = 0; }
      this.#meet(u, car, w, events); return;
    }
    if (u.mode === 'leave') {
      cop.update(dt, { brake: u.age < 0.5 ? 1 : 0 }, w.walls); u.size = clamp((1.7 - u.age) * 3, 0, 1); this.#meet(u, car, w, events, false);
      if (u.age > 1.7) { events.push({ type: 'gone', unit: u, x: cop.x, z: cop.z }); u.clear(); }
      return;
    }
    for (const t of ['blind', 'spin', 'slow', 'shy', 'choke', 'coneRest', 'whip', 'keep', 'free']) u[t] = Math.max(0, u[t] - dt);
    // Shut out, for example by a new wall: come back in through a door.
    const on = floor.free(cop.x, cop.z); u.lost = this.open > 20 && (on < 0 || floor.steps[on] < 0) ? u.lost + dt : 0;
    if (u.lost > 1.5) { events.push({ type: 'gone', unit: u, x: cop.x, z: cop.z }); u.clear(); return; }
    this.#senses(u, dt, car, w, events);
    u.input = this.#drive(u, dt, car);
    if (u.spin > 0) { cop.yawRate = 11 * Math.sign(cop.yawRate || 1) * Math.min(1, u.spin); cop.vx *= 1 - 2.2 * dt; cop.vz *= 1 - 2.2 * dt; }
    cop.update(dt, u.input, w.walls); this.#meet(u, car, w, events);
  }

  // It touching the player, and hitting cones.
  #meet(u, car, w, events, ram = true) {
    const cop = u.car; if (w.away) { u.gap = 9; return; }
    const t = between(car, cop);
    // Flying over it, or parked up on a ramp, they can't touch. It can still catch you up there if you stay put.
    if (car.y > 0.09) { if (car.flight > 0 && t.gap < 0) this.under++; u.gap = car.flight > 0 ? 9 : Math.max(0, t.gap - 0.35); return; }
    u.gap = t.gap; const hit = bump(car, cop, t, this.floor);
    if (hit > 0.45 && ram && u.shy <= 0) { u.shy = this.#rank('shy'); this.escape = this.escape >= 1 ? 1 : Math.max(0, this.escape - 0.08); events.push({ type: 'ram', power: hit, x: (car.x + cop.x) / 2, z: (car.z + cop.z) / 2 }); }
    if (u.coneRest > 0) return;
    const s = Math.sin(cop.yaw), c = Math.cos(cop.yaw);
    for (const o of w.cones) {
      const dx = o.x - cop.x, dz = o.z - cop.z, along = dx * s + dz * c, side = dx * c - dz * s;
      if (Math.abs(along) > 0.245 * cop.scale || Math.abs(side) > 0.125 * cop.scale || cop.speed < 0.25) continue;
      u.coneRest = 0.6; u.slow = 0.9; events.push({ type: 'cone', cone: o, vx: cop.vx * cop.scale, vz: cop.vz * cop.scale }); cop.vx *= 0.4; cop.vz *= 0.4; break;
    }
  }

  // What it can see, and what throws it off.
  #senses(u, dt, car, w, events) {
    const cop = u.car, dx = car.x - cop.x, dz = car.z - cop.z, d = Math.hypot(dx, dz) / cop.scale;
    if (w.away) { u.blind = Math.max(u.blind, 0.9); return; }
    // Following through tyre smoke: it has to be behind a sliding car, and close.
    const behind = car.speed > 0.6 && (dx * car.vx + dz * car.vz) / (d * cop.scale * car.speed || 1) > 0.35;
    u.fog = w.smoke > 0.3 && !w.lit && behind && d > 0.25 && d < 1.5 ? u.fog + dt * w.smoke : Math.max(0, u.fog - dt);
    if (u.fog > 0.45 && u.choke <= 0 && u.blind <= 0) { u.fog = 0; u.blind = this.#rank('blind'); u.choke = 4.5; events.push({ type: 'blind' }); }
    if (w.ice && d < 1.1 && u.spin <= 0 && u.choke <= 0 && cop.speed > 0.4) { u.spin = 1.8; u.choke = 3; events.push({ type: 'spin' }); }
  }

  // Each car has a job, so they don't all queue up behind you: the closest one chases, and the rest head you off.
  #target(u, car) {
    const hunters = this.units.filter(o => o.mode === 'hunt' && o.spin <= 0).sort((a, b) => a.gap - b.gap), place = hunters.indexOf(u), lead = this.#rank('lead'), k = car.scale;
    if (place <= 0) return this.#ahead(car, lead);
    if (car.speed > 0.7 && u.gap > 0.5 * k) return this.#ahead(car, lead + 0.4, 0.5);
    // Close in on the side the first car leaves open.
    const s = (place === 1 ? 1 : -1) * 0.24 * k, sx = Math.cos(car.yaw) * s, sz = -Math.sin(car.yaw) * s;
    return this.#ahead(car, lead).map(p => { const at = this.floor.cell(p.x + sx, p.z + sz); return at >= 0 && !this.floor.solid[at] ? { x: p.x + sx, z: p.z + sz } : p; });
  }

  #drive(u, dt, car) {
    const cop = u.car, { floor } = this, k = cop.scale; if (u.spin > 0) return {};
    u.think -= dt; u.route -= dt;
    if (!u.path || (u.think <= 0 && u.blind <= 0)) { u.path = this.#target(u, car); u.aim = u.path[clamp(Math.round(u.gap / k * 0.45 / MOMENT), 0, MOMENTS - 1)]; }
    if (u.route <= 0) { u.route = 0.16 + this.random() * 0.04; floor.flood(u.aim.x, u.aim.z, u.steps); }
    u.sees = floor.clear(cop.x, cop.z, u.aim.x, u.aim.z);
    const away = Math.hypot(u.aim.x - cop.x, u.aim.z - cop.z) / k, slow = this.#rank('slow');
    let fast = slow + (this.#rank('fast') - slow) * clamp((away - 0.4) / 1.1, 0, 1);
    if (u.gap < 0.6 * k) fast = Math.min(fast, car.speed + 0.8); // match your speed up close, rather than swing past
    if (u.shy > 0) fast = Math.min(fast, 0.8);
    if (u.slow > 0) fast *= 0.5;
    if (u.blind > 0) fast = Math.min(fast, 0.9);
    if (u.think <= 0) { u.think = 0.06; if (u.free <= 0) u.choose(floor, this.units.filter(o => o !== u && o.here), fast); }
    const turn = wrap(Math.atan2(u.aim.x - cop.x, u.aim.z - cop.z) - cop.yaw), f = cop.forward;
    // You're behind it and there's space: whip round on the handbrake.
    if (u.whip > 0) { if (Math.abs(turn) > 0.6) return { steer: Math.sign(turn), handbrake: f > 0.5, throttle: f > 0.5 ? 0 : 0.8 }; u.whip = 0; }
    if (u.blind <= 0 && Math.abs(turn) > 2 && f > 1.3 && u.sees && this.random() < dt * (1 + this.stars * 2)) u.whip = 0.6;
    // Wedged against something: try the other way for a moment.
    u.stuck = cop.speed < 0.14 && u.gap > 0.06 * k ? u.stuck + dt : 0;
    if (u.stuck > 0.35) { u.gear = -u.gear; u.keep = 0.45; u.stuck = 0; }
    u.backed = u.gear < 0 ? u.backed + dt : Math.max(0, u.backed - dt * 2); // tired of reversing
    // Shuffling on the spot in a tight corner: commit to one bold move instead.
    if (!u.mark || u.gap < 0.4 * k || Math.hypot(cop.x - u.mark.x, cop.z - u.mark.z) > 0.45 * k) { u.mark = { x: cop.x, z: cop.z }; u.dawdle = 0; }
    else if ((u.dawdle += dt) > 1.6) { u.dawdle = 0.6; u.free = 0.6; u.gear = u.wild = -u.wild; u.turn = [-1, 0, 1][Math.floor(this.random() * 3)]; u.pace = 1; }
    const wobble = u.blind > 0 ? Math.sin(this.time * 9 + u.index * 2) * 0.6 : 0;
    if (u.gear < 0) return f > 0.15 ? { brake: 1, steer: 0 } : { brake: 0.85, steer: clamp(u.turn + wobble, -1, 1) };
    // A clear run at you: steer straight for it, smoother than the set turns.
    const steer = clamp((u.sees && Math.abs(turn) < 0.6 && Math.abs(u.turn) < 0.5 ? turn * 1.9 - cop.yawRate * 0.1 : u.turn) + wobble, -1, 1), want = fast * u.pace;
    return f > want + 0.35 ? { brake: clamp((f - want) * 0.8, 0.2, 1), steer } : { throttle: clamp((want - f) * 1.6 + want / POLICE.wheelTop, 0, 1), steer };
  }
}
