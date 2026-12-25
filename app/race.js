// Racing: laps, the ghosts of your best ones, medals and boost strips. No graphics in here.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const near = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

export const RACE = {
  off: 1.15,             // this many half-widths from the middle of the road counts as off it
  grace: 0.9,            // seconds you may be off before the lap no longer counts
  keep: 3,               // how many of your best laps are kept as ghosts
  every: 0.05,           // seconds between the points of a recorded lap
  boost: 0.24,           // seconds of push from a strip
  behind: 0.32,          // how far behind the line you start
  lights: [0.5, 1, 1.5, 2.2], // three reds, then green
};
// Times a good driver's estimate is multiplied by. Better than this earns the medal.
export const MEDALS = [{ name: 'GOLD', under: 1.22, color: '#ffd23e' }, { name: 'SILVER', under: 1.4, color: '#dfe6ee' }, { name: 'BRONZE', under: 1.75, color: '#e59a5c' }];
export const medalFor = (time, par) => { const i = MEDALS.findIndex(m => time <= par * m.under); return i < 0 ? 3 : i; }; // 0 is gold, 3 is none
export const clockText = t => t >= 60 ? `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}` : t.toFixed(2);

// ---------- One recorded lap ----------
const WIDE = 5; // x, z, yaw, height, metres round the lap: all in thousandths
export class Lap {
  constructor(time, data) { this.time = time; this.data = data; this.count = data.length / WIDE; }
  #when(i) { return Math.min(i * RACE.every, this.time); }
  #mix(i, u, k) { const a = this.data[i * WIDE + k], b = this.data[Math.min(i + 1, this.count - 1) * WIDE + k]; return (a + (b - a) * u) / 1000; }
  // Where it was after t seconds.
  at(t, out = {}) {
    const i = clamp(Math.floor(t / RACE.every), 0, this.count - 2), from = this.#when(i), u = clamp((t - from) / (this.#when(i + 1) - from || 1), 0, 1);
    out.x = this.#mix(i, u, 0); out.z = this.#mix(i, u, 1); out.yaw = this.#mix(i, u, 2); out.y = this.#mix(i, u, 3); return out;
  }
  // How long it took to get this far round.
  timeAt(s) {
    let lo = 0, hi = this.count - 1; const v = s * 1000, get = i => this.data[i * WIDE + 4]; if (v <= get(0)) return 0; if (v >= get(hi)) return this.time;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (get(mid) <= v) lo = mid; else hi = mid; }
    return this.#when(lo) + (this.#when(hi) - this.#when(lo)) * clamp((v - get(lo)) / (get(hi) - get(lo) || 1), 0, 1);
  }
  // The same lap seen from somewhere else. move: a function from [x, z] to [x, z]. turn: added to the heading.
  moved(move, turn) {
    const data = this.data.slice();
    for (let i = 0; i < data.length; i += WIDE) { const [x, z] = move([data[i] / 1000, data[i + 1] / 1000]); data[i] = Math.round(x * 1000); data[i + 1] = Math.round(z * 1000); data[i + 2] = Math.round(data[i + 2] + turn * 1000); }
    return new Lap(this.time, data);
  }
}

// ---------- A race ----------
export class Race {
  constructor(track, laps = []) { this.track = track; this.laps = [...laps].sort((a, b) => a.time - b.time).slice(0, RACE.keep); this.par = track.par; this.restart(); }

  get best() { return this.laps[0] ?? null; }
  get medal() { return this.best ? medalFor(this.best.time, this.par) : 3; }
  get grid() { return this.track.at(-RACE.behind * this.track.scale); }
  // Back to the line, with the lights on.
  restart() {
    Object.assign(this, { age: 0, lit: 0, running: false, time: 0, dist: -RACE.behind * this.track.scale, s: null, count: 0, off: 0, lost: 0, back: 0, wrong: false, why: null, boost: 0, data: [], turn: 0, last: null, wait: 0 });
  }
  // The lap you're on won't count.
  spoil(why) { if (!this.running || this.why) return false; this.why = why; return true; }
  get clean() { return this.running && !this.why; }
  // Seconds behind your best lap at this point. Below 0 is ahead.
  get gap() { return this.clean && this.best && this.dist > 0 ? this.time - this.best.timeAt(this.dist) : null; }

  #record(car) {
    this.turn = this.last === null ? near(car.yaw) : this.turn + near(car.yaw - this.last); this.last = car.yaw;
    const far = Math.max(this.dist, (this.data.at(-1) ?? 0) / 1000);
    this.data.push(Math.round(car.x * 1000), Math.round(car.z * 1000), Math.round(this.turn * 1000), Math.round(car.y * car.scale * 1000), Math.round(far * 1000));
  }
  #begin(over) { Object.assign(this, { running: true, time: over, data: [], last: null, wait: 0, off: 0, why: null }); }

  update(dt, car) {
    const events = [], { track } = this, { length, half, scale } = track; this.age += dt; this.boost = Math.max(0, this.boost - dt);
    while (this.lit < RACE.lights.length && this.age >= RACE.lights[this.lit]) events.push({ type: ++this.lit === RACE.lights.length ? 'green' : 'red', lit: this.lit });

    let at = track.near(car.x, car.z, this.s ?? track.length + this.dist);
    // A long way from the road here, but on it somewhere else: that was a short cut.
    this.lost = at.away > half * 1.6 ? this.lost + dt : 0;
    if (this.lost > 0.25) { const else_ = track.near(car.x, car.z); if (else_.away < half) { at = else_; this.lost = 0; if (this.spoil('cut')) events.push({ type: 'spoiled', why: 'cut' }); } }
    if (this.s === null) { this.s = at.s; this.dist = at.s > length / 2 ? at.s - length : at.s; }
    let by = at.s - this.s; by -= length * Math.round(by / length); const before = this.s; this.s = at.s;
    const crossed = by > 0 && before + by >= length;
    this.dist += by; if (this.running) this.time += dt;

    // Off the road, or the wrong way round.
    if (at.away > half * RACE.off && !(car.y > 0.05)) { this.off += dt; if (this.off > RACE.grace && this.spoil('off')) events.push({ type: 'spoiled', why: 'off' }); } else this.off = Math.max(0, this.off - dt * 0.5);
    const heading = (car.vx * at.way[0] + car.vz * at.way[1]); this.back = heading < -0.35 && car.forward > 0.2 ? this.back + dt : 0;
    if (this.back > 0.7 && !this.wrong) { this.wrong = true; events.push({ type: 'wrong' }); } else if (heading > 0.2) this.wrong = false;

    if (by > 0 && this.boost <= 0 && Math.abs(at.side) < half * 0.62 && at.away < half && !car.raised)
      for (const spot of track.boosts) { const d = ((spot - before) % length + length) % length; if (d < by) { this.boost = RACE.boost; events.push({ type: 'boost', s: spot }); } }

    // The line.
    if (crossed && (!this.running || this.why || this.dist >= length * 0.95)) {
      const speed = Math.max(0.05, car.speed * scale), over = Math.min(dt, at.s / speed);
      if (this.running) events.push(this.#finish(this.time - over, car)); else events.push({ type: 'go' });
      this.dist = at.s; this.#begin(over); this.#record(car); this.wait = RACE.every - over; return events;
    }
    if (this.running && !this.why && (this.wait -= dt) <= 0) { this.#record(car); this.wait += RACE.every; if (this.data.length > 5 * 2400) this.spoil('slow'); }
    return events;
  }

  #finish(time, car) {
    this.count++; const e = { type: 'lap', time, clean: !this.why, why: this.why, first: !this.best, best: false, gain: 0, medal: 3 }; if (this.why) return e;
    this.dist = this.track.length; if (this.data.length < 25) return { ...e, clean: false };
    // The points are evenly spaced in time, except the last, which is the line itself.
    const keep = Math.floor((time - 1e-6) / RACE.every) + 1; this.data.length = Math.min(this.data.length, keep * 5); this.#record(car);
    const had = this.medal, old = this.best, lap = new Lap(time, this.data); e.place = this.laps.filter(l => l.time <= time).length;
    this.laps = [...this.laps, lap].sort((a, b) => a.time - b.time).slice(0, RACE.keep);
    e.best = this.best === lap; e.gain = old ? old.time - time : 0; if (this.medal < had) e.medal = this.medal; return e;
  }
}
