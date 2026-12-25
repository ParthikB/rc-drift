import { gap, inside, lineGap, openReach } from './rules.js';

// Race tracks: their shapes, and bending them to fit the room that was scanned. No graphics in here.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const TAU = Math.PI * 2;

export const ROAD = {
  half: 0.29, spare: 0.03,        // half the road's width, and the least gap to a wall or another piece of road
  tight: 0.44,                    // the tightest corner, measured at the middle of the road
  step: 0.06,                     // how far apart the points along it are. All of these are for the full-size car
  reach: 2.9,                     // with no scanned floor, tracks stay within this many metres of where the car was
  far: 4.5,                       // and with one, this far from the middle of it
  least: 0.4,                     // the smallest car a track will use
  room: 1.35,                     // with no room scan, assume this much clear floor each way
};
// The ready-made ones. long: how many metres, for a full-size car, make a lap worth driving.
export const TRACKS = {
  oval: { name: 'Oval', long: 9, at: t => { const c = Math.cos(t), s = Math.sin(t); return [Math.sign(c) * Math.abs(c) ** 0.8, Math.sign(s) * Math.abs(s) ** 0.8]; } },
  eight: { name: 'Figure 8', long: 11, at: t => [Math.sin(t), Math.sin(2 * t) * 0.95] },
  hairpins: { name: 'Hairpins', long: 13, at: along([[-1, -0.75], [-1, 0], [-1, 0.7], [-0.66, 1], [-0.33, 0.7], [-0.33, 0.25], [0, -0.1], [0.33, 0.25], [0.33, 0.7], [0.66, 1], [1, 0.7], [1, 0], [1, -0.75], [0.7, -1], [0, -1], [-0.7, -1]]) },
  tour: { name: 'Room Tour', long: 10 },
};
function along(points) { // a smooth closed curve through these
  const n = points.length;
  return t => {
    const f = ((t / TAU) % 1 + 1) % 1 * n, i = Math.floor(f), u = f - i, p = k => points[(i + k + n) % n];
    return [0, 1].map(a => { const p0 = p(-1)[a], p1 = p(0)[a], p2 = p(1)[a], p3 = p(2)[a]; return 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u * u * u); });
  };
}

// ---------- Closed loops of points ----------
export function resample(points, count, closed = true) {
  const n = points.length, last = closed ? n : n - 1, far = [0];
  for (let i = 0; i < last; i++) { const a = points[i], b = points[(i + 1) % n]; far.push(far[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const total = far[last], out = []; let k = 0;
  for (let i = 0; i < count; i++) {
    const s = total * i / (closed ? count : count - 1); while (k < last - 1 && far[k + 1] < s) k++;
    const a = points[k], b = points[(k + 1) % n], u = clamp((s - far[k]) / (far[k + 1] - far[k] || 1), 0, 1); out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
  }
  return out;
}
export const lengthOf = (p, closed = true) => p.reduce((sum, a, i) => { const b = p[(i + 1) % p.length]; return !closed && i === p.length - 1 ? sum : sum + Math.hypot(b[0] - a[0], b[1] - a[1]); }, 0);
// 1 / radius at a point, from its neighbours `k` away. Positive bends towards +x when heading +z.
function bend(p, i, k) {
  const n = p.length, a = p[(i - k + n) % n], b = p[i], c = p[(i + k) % n], ux = b[0] - a[0], uz = b[1] - a[1], vx = c[0] - b[0], vz = c[1] - b[1], wx = c[0] - a[0], wz = c[1] - a[1];
  return 2 * (uz * vx - ux * vz) / (Math.hypot(ux, uz) * Math.hypot(vx, vz) * Math.hypot(wx, wz) || 1e9);
}

// ---------- The floor ----------
// Straight-line distance to the nearest marked square, in squares.
function distances(marked, side) {
  const d = new Float64Array(side * side), f = new Float64Array(side), v = new Int32Array(side), z = new Float64Array(side + 1);
  for (let i = 0; i < d.length; i++) d[i] = marked[i] ? 0 : 1e9;
  const pass = (start, step) => {
    for (let i = 0; i < side; i++) f[i] = d[start + i * step];
    let k = 0; v[0] = 0; z[0] = -1e18; z[1] = 1e18;
    for (let q = 1; q < side; q++) {
      let s; do { const p = v[k]; s = (f[q] + q * q - f[p] - p * p) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0);
      k++; v[k] = q; z[k] = s; z[k + 1] = 1e18;
    }
    k = 0; for (let q = 0; q < side; q++) { while (z[k + 1] < q) k++; d[start + q * step] = (q - v[k]) ** 2 + f[v[k]]; }
  };
  for (let i = 0; i < side; i++) pass(i, side); for (let j = 0; j < side; j++) pass(j * side, 1);
  for (let i = 0; i < d.length; i++) d[i] = Math.sqrt(d[i]);
  return d;
}

// Everywhere the middle of a road could go. need: metres the middle must keep from walls.
const CELL = 0.05;
const areaOf = p => Math.abs(p.reduce((sum, [ax, az], i) => { const [bx, bz] = p[(i + 1) % p.length]; return sum + ax * bz - bx * az; }, 0)) / 2;
const outlineOf = p => p.map(([ax, az], i) => { const [bx, bz] = p[(i + 1) % p.length]; return { ax, az, bx, bz }; });

// The room someone is standing in: { has(x, z), floor }. Scans can hold several rooms, or miss a floor or a wall, and a
// track must never end up next door. sides: the real walls. Gives null when the scan says nothing about it.
export function roomAround(player, { floors = [], sides = [] } = {}) {
  const { x, z } = player, big = floors.filter(f => f.length > 2 && areaOf(f) > 1);
  let floor = big.find(f => inside(f, x, z));
  if (!floor) { // just past the edge of one still counts, unless there's a wall in between
    let least = 0.35;
    for (const f of big) for (const w of outlineOf(f)) {
      const d = gap(w, x, z), ex = w.bx - w.ax, ez = w.bz - w.az, t = clamp(((x - w.ax) * ex + (z - w.az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
      if (d < least && (d < 0.15 || !sides.some(v => lineGap(v, x, z, w.ax + ex * t, w.az + ez * t) === 0))) { least = d; floor = f; }
    }
  }
  if (floor) return { floor, has: (a, b) => inside(floor, a, b) };
  if (!sides.length) return null;
  // No floor here: whatever can be seen from where you stand without a wall in between, and no further out than the walls go.
  const rays = 128, reach = openReach(x, z, sides, ROAD.far, rays), around = convex(sides.flatMap(w => [[w.ax, w.az], [w.bx, w.bz]])), closed = inside(around, x, z);
  return { floor: null, has: (a, b) => { const k = Math.round(Math.atan2(a - x, b - z) / TAU * rays); return Math.hypot(a - x, b - z) < reach[(k % rays + rays) % rays] && (!closed || inside(around, a, b)); } };
}
function convex(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = list => { const h = []; for (const q of list) { while (h.length > 1 && (h.at(-1)[0] - h.at(-2)[0]) * (q[1] - h.at(-2)[1]) - (h.at(-1)[1] - h.at(-2)[1]) * (q[0] - h.at(-2)[0]) <= 1e-9) h.pop(); h.push(q); } h.pop(); return h; };
  return [...half(p), ...half(p.reverse())];
}
export class Ground {
  // player: where you're standing. floors, sides and blocks: the scanned floors, the real walls and solid furniture.
  constructor(walls, at, { floors, sides, blocks = [], player = at, reach = ROAD.reach } = {}) {
    const room = this.room = roomAround(player, { floors, sides }), floor = room?.floor; let middle = at;
    if (floor) {
      const x0 = Math.min(...floor.map(p => p[0])), x1 = Math.max(...floor.map(p => p[0])), z0 = Math.min(...floor.map(p => p[1])), z1 = Math.max(...floor.map(p => p[1]));
      reach = Math.min(ROAD.far, Math.max(x1 - x0, z1 - z0) / 2 + 0.05); middle = reach < ROAD.far ? { x: (x0 + x1) / 2, z: (z0 + z1) / 2 } : at;
    }
    this.side = Math.ceil(reach * 2 / CELL) + 3; this.left = middle.x - this.side * CELL / 2; this.back = middle.z - this.side * CELL / 2; this.at = at;
    const { side } = this, solid = new Uint8Array(side * side);
    for (let i = 0; i < side; i++) solid[i] = solid[i * side] = solid[(side - 1) * side + i] = solid[i * side + side - 1] = 1;
    for (const w of walls) {
      const n = Math.ceil(Math.hypot(w.bx - w.ax, w.bz - w.az) / (CELL * 0.5)) + 1;
      for (let i = 0; i <= n; i++) { const c = this.cell(w.ax + (w.bx - w.ax) * i / n, w.az + (w.bz - w.az) * i / n); if (c >= 0) solid[c] = 1; }
    }
    // Past the edge of the floor, and the inside of a bed or sofa, are no place for a road.
    const mine = []; for (let c = 0; c < solid.length; c++) { const [x, z] = this.spot(c); if (room && !room.has(x, z)) solid[c] = 1; else mine.push([c, x, z]); }
    for (const b of blocks) {
      const under = mine.filter(([, x, z]) => inside(b, x, z)); // something that fills most of the room is the room itself
      if (under.length < mine.length * 0.45 || (!room && areaOf(b) < 6)) for (const [c] of under) solid[c] = 1;
    }
    this.wall = distances(solid, side);
  }
  cell(x, z) { const i = Math.floor((x - this.left) / CELL), j = Math.floor((z - this.back) / CELL); return i < 0 || j < 0 || i >= this.side || j >= this.side ? -1 : j * this.side + i; }
  spot(c) { return [this.left + (c % this.side + 0.5) * CELL, this.back + (Math.floor(c / this.side) + 0.5) * CELL]; }

  // The biggest open part, or with `here`, the part you're in. Afterwards spare() is how much room is left over there, or below 0 how far off it is.
  open(need, here = !this.room) { // without knowing the room, the biggest part could be outside it
    const { side, wall } = this, done = new Uint8Array(side * side), ok = new Uint8Array(side * side); let queue = [], best = 0;
    for (let c = 0; c < wall.length; c++) {
      if (done[c] || wall[c] * CELL < need) continue;
      const part = [c]; let near = 1e9; done[c] = 1;
      for (let q = 0; q < part.length; q++) {
        const [x, z] = this.spot(part[q]); near = Math.min(near, Math.hypot(x - this.at.x, z - this.at.z));
        for (const n of [part[q] - 1, part[q] + 1, part[q] - side, part[q] + side]) if (!done[n] && wall[n] * CELL >= need) { done[n] = 1; part.push(n); }
      }
      // The one you're in counts for more, but not if it's a corner you happen to be standing in.
      const value = here ? 1 / (0.01 + near) : part.length * (near < 0.5 ? 1.6 : 1); if (value > best) { best = value; queue = part; }
    }
    this.cells = queue; if (!queue.length) return this; for (const c of queue) ok[c] = 1;
    const off = distances(ok, side); this.field = new Float32Array(side * side); this.ok = ok;
    for (let c = 0; c < ok.length; c++) this.field[c] = ok[c] ? wall[c] * CELL - need : -off[c] * CELL;
    return this;
  }
  spare(x, z) {
    const { side, field } = this, fx = clamp((x - this.left) / CELL - 0.5, 0, side - 1.001), fz = clamp((z - this.back) / CELL - 0.5, 0, side - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, c = j * side + i;
    return (field[c] * (1 - u) + field[c + 1] * u) * (1 - v) + (field[c + side] * (1 - u) + field[c + side + 1] * u) * v;
  }
  uphill(x, z) { const e = CELL, gx = this.spare(x + e, z) - this.spare(x - e, z), gz = this.spare(x, z + e) - this.spare(x, z - e), d = Math.hypot(gx, gz) || 1; return [gx / d, gz / d]; }
}

// What is wrong at each point: 0 nothing, 1 too tight, 2 in the way of something, 3 on top of another piece of road.
export function faults(p, ground, scale) {
  const n = p.length, step = lengthOf(p) / n, k = Math.min(n >> 2, Math.max(1, Math.round(0.15 * scale / step))), out = new Uint8Array(n), lane = (ROAD.half * 2 + ROAD.spare) * scale, apart = Math.ceil(lane * 1.7 / step);
  const way = p.map((a, i) => { const b = p[(i + 1) % n], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; });
  for (let i = 0; i < n; i++) {
    if (Math.abs(bend(p, i, k)) > 1 / (ROAD.tight * scale)) out[i] = 1;
    // Crossing over is fine. Running alongside is not.
    for (let j = i + apart; j < n && j - i <= n - apart; j++) if (Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]) < lane * 0.97 && Math.abs(way[i][0] * way[j][0] + way[i][1] * way[j][1]) > 0.75) out[i] = out[j] = 3;
  }
  if (ground) for (let i = 0; i < n; i++) if (ground.spare(p[i][0], p[i][1]) < -0.012) out[i] = 2;
  return out;
}

// Ease a loop into shape: off the walls, away from itself, and round enough to drive. hold: how far points may move, if limited.
// Where it bends tightly round something, it swings wider: `swing` is the extra gap each point keeps, and is handed on.
function relax(p, ground, scale, rounds, hold = Infinity, swing = null) {
  const n = p.length, widest = (ROAD.tight * 1.2 - ROAD.half - ROAD.spare) * scale; let extra = new Float32Array(n);
  if (swing) extra = extra.map((_, i) => swing[Math.floor(i * swing.length / n)]);
  const home = p.map(a => [...a]), lane = (ROAD.half * 2 + ROAD.spare) * scale * 1.04;
  for (let round = 0; round < rounds; round++) {
    const step = lengthOf(p) / n, k = Math.max(1, Math.round(0.17 * scale / step)); if (k > n / 6) break; // squeezed to nothing
    const limit = 1 / (ROAD.tight * scale * 1.12), apart = Math.ceil(lane * 1.7 / step), sharp = p.map((_, i) => clamp((Math.abs(bend(p, i, k)) / limit - 0.9) * 2, 0, 1));
    const next = p.map((a, i) => {
      let most = 0; for (let j = -k; j <= k; j++) most = Math.max(most, sharp[(i + j + n) % n]);
      const b = p[(i - k + n) % n], c = p[(i + k) % n], w = 0.06 + 0.5 * most; return [a[0] + ((b[0] + c[0]) / 2 - a[0]) * w, a[1] + ((b[1] + c[1]) / 2 - a[1]) * w];
    });
    if (round % 2 === 0) for (let i = 0; i < n; i++) for (let j = i + apart; j < n && j - i <= n - apart; j++) {
      const dx = next[i][0] - next[j][0], dz = next[i][1] - next[j][1], d = Math.hypot(dx, dz); if (d >= lane || d < 1e-6) continue;
      const a = p[(i + 1) % n], b = p[(j + 1) % n], ax = a[0] - p[i][0], az = a[1] - p[i][1], bx = b[0] - p[j][0], bz = b[1] - p[j][1]; if (Math.abs(ax * bx + az * bz) < 0.75 * Math.hypot(ax, az) * Math.hypot(bx, bz)) continue;
      const push = (lane - d) * 0.25 / d; next[i][0] += dx * push; next[i][1] += dz * push; next[j][0] -= dx * push; next[j][1] -= dz * push;
    }
    if (ground) {
      const wide = Math.max(1, Math.round(0.45 * scale / step)), grow = new Float32Array(n);
      for (let i = 0; i < n; i++) if (sharp[i] > 0.1 && extra[i] < widest && ground.spare(p[i][0], p[i][1]) < extra[i] + 0.05) for (let j = -wide; j <= wide; j++) grow[(i + j + n) % n] = 0.012 * scale;
      for (let i = 0; i < n; i++) extra[i] = Math.min(widest, extra[i] + grow[i]);
      // The gap tapers off along the road. A sudden change would put a step in it.
      for (let i = 0; i < n * 2; i++) { const j = i % n, b = (j + 1) % n; extra[b] = Math.max(extra[b], extra[j] - step * 0.18); }
      for (let i = n * 2; i-- > 0;) { const j = i % n, b = (j - 1 + n) % n; extra[b] = Math.max(extra[b], extra[j] - step * 0.18); }
      next.forEach((a, i) => {
        const h = ground.spare(a[0], a[1]) - 0.015 - extra[i]; if (h < 0) { const [gx, gz] = ground.uphill(a[0], a[1]), by = Math.min(0.06, -h * 0.8); a[0] += gx * by; a[1] += gz * by; }
      });
    }
    if (hold < 1e9) next.forEach((a, i) => { const dx = a[0] - home[i][0], dz = a[1] - home[i][1], d = Math.hypot(dx, dz); if (d > hold) { a[0] = home[i][0] + dx / d * hold; a[1] = home[i][1] + dz / d * hold; } });
    p = hold < 1e9 ? next : resample(next, n);
  }
  p.swing = extra; return p;
}

// ---------- Fitting ----------
// Follows the edge of the open floor, round whatever furniture is there, with corners no tighter than a car can take.
function edge(ground, scale, round) {
  const { side, field, ok } = ground, r = ROAD.tight * scale * round, core = new Uint8Array(side * side); let best = [];
  for (const c of ground.cells) if (field[c] >= r && !core[c]) { // the biggest open part
    const list = [c]; core[c] = 1; for (let q = 0; q < list.length; q++) for (const n of [list[q] - 1, list[q] + 1, list[q] - side, list[q] + side]) if (ok[n] && field[n] >= r && !core[n]) { core[n] = 1; list.push(n); }
    if (list.length > best.length) best = list;
  }
  if (best.length < 4) return null;
  core.fill(0); for (const c of best) core[c] = 1;
  const off = distances(core, side), on = c => c >= 0 && c < off.length && off[c] * CELL <= r, around = [1, 1 + side, side, side - 1, -1, -1 - side, -side, 1 - side];
  let start = 0; while (!on(start)) start++;
  const list = [start]; let at = start, dir = 6;
  for (let guard = 0; guard < 4000; guard++) {
    let k = 0; for (; k < 8; k++) { const d = (dir + 6 + k) % 8; if (on(at + around[d])) { at += around[d]; dir = d; break; } }
    if (k === 8 || (at === start && list.length > 2)) break; list.push(at);
  }
  return list.length > 12 ? list.map(c => ground.spot(c)) : null;
}

// Tries one size of car.
function fitOne(id, ground, scale) {
  ground.open((ROAD.half + ROAD.spare) * scale); if (ground.cells.length < 40) return null;
  let best = null;
  const tryOut = p => {
    p = relax(p, ground, scale, 60); const { swing } = p, length = lengthOf(p); if (length / scale < TRACKS[id].long * 0.4) return false;
    const fine = resample(p, Math.max(40, Math.round(length / (ROAD.step * scale)))), smooth = relax(fine, ground, scale, 8, Infinity, swing), units = lengthOf(smooth) / scale;
    if (units < TRACKS[id].long * 0.6 || faults(smooth, ground, scale).some(Boolean)) return false;
    const value = Math.min(units, 24); if (!best || value > best.value) best = { points: smooth, value, units }; return true;
  };
  if (id === 'tour') { for (const round of [1.15, 1.5, 1.9]) { const p = edge(ground, scale, round); if (p && tryOut(resample(p, 110))) break; } return best; }
  const end = Date.now() + 900, middle = ground.cells.reduce((a, c) => ground.field[c] > ground.field[a] ? c : a, ground.cells[0]), { at } = TRACKS[id];
  for (let turn = 0; turn < 12; turn++) {
    if (best && Date.now() > end) break; // good enough: a headset shouldn't keep you waiting
    const a = turn * Math.PI / 12 * (id === 'hairpins' ? 2 : 1), sin = Math.sin(a), cos = Math.cos(a); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const c of ground.cells) { const [x, z] = ground.spot(c), u = x * cos + z * sin, v = z * cos - x * sin; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const [mx, mz] = ground.spot(middle), centres = [[(u0 + u1) / 2, (v0 + v1) / 2], [mx * cos + mz * sin, mz * cos - mx * sin]];
    for (const size of [1, 0.85, 0.7, 0.55, 0.42]) {
      let found = false;
      for (const [cu, cv] of centres) {
        const points = Array.from({ length: 84 }, (_, i) => { const [p, q] = at(i / 84 * TAU), u = cu + p * (u1 - u0) / 2 * size, v = cv + q * (v1 - v0) / 2 * size; return [u * cos - v * sin, u * sin + v * cos]; });
        found = tryOut(resample(points, 84)) || found;
      }
      if (found) break;
    }
  }
  return best;
}

// Fits a ready-made track to the room. Gives a Track, or null if there's no room for it. It takes a while, so the game runs it in a worker.
// room: { player, floors, sides, blocks }, as the Ground takes them.
export function fit(id, walls, car, chosen, room = {}) {
  const boxed = walls.length ? walls : [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]].map(([ax, az, bx, bz]) => ({ ax: car.x + ax * ROAD.room, az: car.z + az * ROAD.room, bx: car.x + bx * ROAD.room, bz: car.z + bz * ROAD.room }));
  const ground = new Ground(boxed, car, walls.length ? room : {}), late = Date.now() + 4000; let best = null;
  for (let scale = chosen; ; scale = Math.max(ROAD.least, scale * 0.86)) {
    const f = fitOne(id, ground, scale);
    if (f && (!best || f.units > best.units * 1.15)) best = { ...f, scale };
    if ((best && best.units >= TRACKS[id].long) || scale <= ROAD.least || (best && Date.now() > late)) break;
  }
  return best && new Track(best.points, best.scale, { id, from: car });
}

// ---------- Your own ----------
// Turns a line drawn by hand into a loop. Gives { track, faults, short }.
export function tidy(raw, walls, chosen, room = {}) {
  let p = raw.filter((a, i) => !i || Math.hypot(a[0] - raw[i - 1][0], a[1] - raw[i - 1][1]) > 1e-4); if (p.length < 4) return { short: true };
  p = resample(p, Math.max(24, Math.round(lengthOf(p, false) / 0.03)), false);
  // Drawn past the start: cut the overlap where the two ends come closest.
  const third = Math.floor(p.length * 0.3); let near = 1e9, from = 0, to = p.length - 1;
  for (let i = 0; i < third; i++) for (let j = p.length - third; j < p.length; j++) { const d = Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]) + (i + p.length - 1 - j) * 0.004; if (d < near) { near = d; from = i; to = j; } }
  p = p.slice(from, to + 1); const length = lengthOf(p), middle = p.reduce((a, b) => [a[0] + b[0] / p.length, a[1] + b[1] / p.length], [0, 0]);
  let best = null;
  for (let scale = chosen; !(best?.count === 0); scale = Math.max(ROAD.least, scale * 0.86)) {
    if (length / scale >= 5) for (const hold of [0.14, 0.3]) { // stay close to what was drawn, if that works
      const ground = walls.length ? new Ground(walls, { x: middle[0], z: middle[1] }, { ...room, reach: ROAD.far }) : null; if (ground) { ground.at = { x: p[0][0], z: p[0][1] }; ground.open((ROAD.half + ROAD.spare) * scale, true); }
      const has = ground?.cells.length ? ground : null, q = relax(resample(p, Math.round(length / (ROAD.step * scale))), has, scale, 40, hold), even = resample(q, Math.round(lengthOf(q) / (ROAD.step * scale))), bad = faults(even, has, scale), count = bad.reduce((n, b) => n + (b > 0), 0) / bad.length;
      if (!best || !count || count < best.count - 0.08) best = { // shrink the car only if that really helps
        points: even, scale, faults: bad, count }; if (!count) break;
    }
    if (scale <= ROAD.least) break;
  }
  return best ? { track: new Track(best.points, best.scale, { id: 'own' }), faults: best.faults } : { short: true };
}

// Swap a piece of a loop for a newly drawn one that starts and ends on it. Gives the new line, or null if it doesn't join up.
export function patch(points, stroke, near = 0.3) {
  const find = ([x, z]) => points.reduce((b, a, i) => { const d = Math.hypot(a[0] - x, a[1] - z); return d < b.d ? { d, i } : b; }, { d: 1e9, i: 0 }), a = find(stroke[0]), b = find(stroke.at(-1)), n = points.length;
  if (a.d > near || b.d > near || a.i === b.i) return null;
  const walk = (i, j) => { const list = []; for (let k = i; k !== j; k = (k + 1) % n) list.push(points[k]); return list; };
  const one = walk(a.i, b.i), two = walk(b.i, a.i), away = list => list.reduce((s, q) => s + Math.min(...stroke.map(r => Math.hypot(q[0] - r[0], q[1] - r[1]))), 0) / (list.length || 1);
  if (stroke.length > 8 && Math.min(one.length, two.length) < 3) return null;
  return away(one) < away(two) ? [...stroke, ...two] : [...one, ...[...stroke].reverse()];
}

// ---------- A finished track ----------
export class Track {
  // points: an even closed loop. from: start near here, if there's a choice.
  constructor(points, scale, { id = 'own', from = null, start = true, boosts = null } = {}) {
    Object.assign(this, { id, scale, half: ROAD.half * scale, count: points.length, length: lengthOf(points) }); this.step = this.length / this.count;
    let p = points.map(a => [...a]); if (start) p = this.#begin(p, from);
    this.points = p; const n = p.length, k = Math.max(1, Math.round(0.12 * scale / this.step));
    this.way = p.map((_, i) => { const a = p[(i - 1 + n) % n], b = p[(i + 1) % n], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; });
    this.bends = p.map((_, i) => bend(p, i, k)); this.boosts = boosts ?? this.#strips();
  }

  // Start on the longest straight, but not where the road crosses itself.
  #begin(p, from) {
    const n = p.length, k = Math.max(1, Math.round(0.12 * this.scale / this.step)), curve = p.map((_, i) => Math.abs(bend(p, i, k))), look = Math.round(0.9 * this.scale / this.step); let best = 0, least = 1e9;
    const wide = this.half * 2.6, apart = Math.ceil(wide * 1.7 / this.step), crossing = i => p.some((b, j) => { const d = Math.abs(i - j); return Math.min(d, n - d) > apart && Math.hypot(p[i][0] - b[0], p[i][1] - b[1]) < wide; });
    for (let i = 0; i < n; i++) { let sum = crossing(i) ? 1e3 : 0; for (let j = -look; j <= look; j++) sum += curve[(i + j + n) % n] * (j < 0 ? 1.3 : 1); const value = sum / look * this.scale + (from ? Math.hypot(p[i][0] - from.x, p[i][1] - from.z) * 0.12 : 0); if (value < least) { least = value; best = i; } }
    return [...p.slice(best), ...p.slice(0, best)];
  }

  // Boost strips: on the way into the straightest parts, but not on the start line.
  #strips() {
    const n = this.count, reach = Math.round(1.05 * this.scale / this.step), free = Math.round(1.1 * this.scale / this.step), list = [], calm = i => { let most = 0; for (let j = 0; j <= reach; j++) most = Math.max(most, Math.abs(this.bends[(i + j) % n])); return most * this.scale; };
    const spots = Array.from({ length: n }, (_, i) => ({ i, bend: calm(i) })).filter(s => s.i > free && s.i < n - free && s.bend < 0.75).sort((a, b) => a.bend - b.bend);
    for (const s of spots) if (list.length < 3 && list.length < this.length / this.scale / 5 && list.every(o => Math.min(Math.abs(o - s.i), n - Math.abs(o - s.i)) > free * 2.2)) list.push(s.i);
    return list.map(i => i * this.step).sort((a, b) => a - b);
  }

  // The place `s` metres round the lap.
  at(s) {
    const n = this.count, f = ((s / this.step) % n + n) % n, i = Math.floor(f) % n, u = f - Math.floor(f), a = this.points[i], b = this.points[(i + 1) % n], w = this.way[i], v = this.way[(i + 1) % n];
    return { x: a[0] + (b[0] - a[0]) * u, z: a[1] + (b[1] - a[1]) * u, yaw: Math.atan2(w[0] + (v[0] - w[0]) * u, w[1] + (v[1] - w[1]) * u) };
  }

  // The nearest place on the road: s along it, and how far to the side. hint: only look around there.
  near(x, z, hint = null, window = 0.7) {
    const n = this.count, w = hint === null ? n / 2 : Math.ceil(window * Math.max(this.scale, 0.6) / this.step), mid = hint === null ? 0 : Math.round(hint / this.step); let best = 0, least = 1e9;
    for (let j = -Math.min(w, Math.floor(n / 2)); j <= w && j < n / 2; j++) { const i = ((mid + j) % n + n) % n, d = (this.points[i][0] - x) ** 2 + (this.points[i][1] - z) ** 2; if (d < least) { least = d; best = i; } }
    const [px, pz] = this.points[best], [tx, tz] = this.way[best], ahead = (x - px) * tx + (z - pz) * tz;
    return { s: ((best * this.step + clamp(ahead, -this.step, this.step)) % this.length + this.length) % this.length, side: (x - px) * tz - (z - pz) * tx, away: Math.sqrt(least), way: this.way[best] };
  }

  // Seconds a very good driver needs. Worked out from how fast each corner can be taken.
  get par() {
    const n = this.count, step = this.step / this.scale, v = this.bends.map(b => Math.min(PAR.fast, Math.sqrt(PAR.grip / Math.max(Math.abs(b) * this.scale, 1e-3))));
    for (let i = n * 2; i-- > 0;) v[i % n] = Math.min(v[i % n], Math.sqrt(v[(i + 1) % n] ** 2 + 2 * PAR.brake * step));
    for (let i = 0; i < n * 2; i++) v[(i + 1) % n] = Math.min(v[(i + 1) % n], Math.sqrt(v[i % n] ** 2 + 2 * PAR.pull * step));
    return v.reduce((t, s) => t + step / s, 0);
  }

  // Whether all of it is in the room you're standing in.
  within(room) { const here = roomAround(room.player, room); return !here || this.points.every(([x, z]) => here.has(x, z)); }

  // Whether something has been put in its way since.
  clear(walls, room = null) {
    if (room?.player && !this.within(room)) return false;
    if (walls.length && room) { const ground = new Ground(walls, room.player ?? { x: this.points[0][0], z: this.points[0][1] }, { ...room, reach: ROAD.far }); if (this.points.some(([x, z]) => { const c = ground.cell(x, z); return c < 0 || ground.wall[c] * CELL < this.half * 0.5; })) return false; }
    return !walls.length || this.points.every(([x, z], i) => i % 2 || walls.every(w => { const ex = w.bx - w.ax, ez = w.bz - w.az, t = clamp(((x - w.ax) * ex + (z - w.az) * ez) / (ex * ex + ez * ez || 1), 0, 1); return Math.hypot(x - w.ax - ex * t, z - w.az - ez * t) > this.half * 0.8; }));
  }
}
export const PAR = { fast: 3.1, grip: 5.5, brake: 5, pull: 2.6 };
