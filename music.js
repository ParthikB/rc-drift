// The drift soundtrack. Every sound is worked out from scratch here, and each link in a
// drift adds a layer: drums and bass, then hats and claps, cowbells, chords, and a lead.

export const BPM = 138, STEPS = 64, STEP = 60 / BPM / 4; // four bars of sixteenth notes
const VOLUME = 0.42, LINGER = 3.2;                       // seconds the beat carries on between drifts
const TONE = [420, 2600, 6000, 15000, 18000, 20000];     // muffled between drifts, opening up with each link

// ---------- Instruments, as plain lists of samples ----------
export function makeVoices(rate) {
  let seed = 7;
  const noise = () => (seed = seed * 16807 % 2147483647) / 1073741823.5 - 1;
  const make = (seconds, f) => {
    const n = Math.round(seconds * rate), d = new Float32Array(n);
    for (let i = 0; i < n; i++) d[i] = f(i / rate, i);
    return d;
  };
  // cutoff in Hz, or a function of time.
  const filter = (d, kind, cutoff, q) => {
    let low = 0, band = 0;
    for (let i = 0; i < d.length; i++) {
      const f = 2 * Math.sin(Math.PI * Math.min(1 / 6, (cutoff.call ? cutoff(i / rate) : cutoff) / rate));
      low += f * band; const high = d[i] - low - band / q; band += f * high;
      d[i] = kind === 'low' ? low : kind === 'band' ? band : high;
    }
    return d;
  };
  // A saw wave with its corners rounded, so high notes don't ring falsely.
  const saw = hz => {
    let p = 0; const step = hz / rate;
    const round = t => t < step ? 2 * t / step - (t / step) ** 2 - 1 : t > 1 - step ? ((t - 1) / step) ** 2 + 2 * (t - 1) / step + 1 : 0;
    return () => { p = (p + step) % 1; return 2 * p - 1 - round(p); };
  };
  const square = hz => { const a = saw(hz), b = saw(hz); let i = 0; const lag = Math.round(rate / hz / 2), past = new Float32Array(lag); return () => { const v = b(), old = past[i % lag]; past[i++ % lag] = v; return (a() - old) / 2; }; };
  // Drive thickens the thinner sounds. Then even out the peaks and fade the very end, so nothing clicks.
  const peak = d => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const DRIVE = { clap: 4, bell: 5, stab: 4, open: 2, hat: 2 };
  const finish = (d, drive) => {
    if (drive) { const p = peak(d); d = d.map(v => Math.tanh(v / p * drive)); }
    const top = peak(d), tail = Math.round(rate * 0.02);
    return d.map((v, i) => v / top * Math.min(1, (d.length - 1 - i) / tail));
  };

  let turn = 0;
  const kick = make(0.34, t => { turn += (46 + 190 * Math.exp(-t * 36)) / rate; return Math.tanh(2.6 * Math.sin(turn * 6.28318) * Math.exp(-t * 8)) + noise() * 0.3 * Math.exp(-t * 400); });
  const bass = make(0.95, t => Math.tanh(3.2 * Math.sin(t * 49 * 6.28318) + 0.7 * Math.sin(t * 98 * 6.28318)) * Math.exp(-t * 2.4) * Math.min(1, t * 300));
  const clap = filter(make(0.24, t => noise() * (Math.exp(-t * 26) * 0.8 + [0, 0.011, 0.023].reduce((a, s) => a + (t >= s ? Math.exp(-(t - s) * 260) : 0), 0))), 'band', 1500, 1.1);
  const hat = filter(make(0.06, t => noise() * Math.exp(-t * 75)), 'high', 7000, 0.8);
  const open = filter(make(0.3, t => noise() * Math.exp(-t * 11)), 'high', 6500, 0.8);
  const [b1, b2] = [square(392), square(392 * 1.504)];
  const bell = filter(make(0.55, t => (b1() + b2() * 0.8) * (0.6 * Math.exp(-t * 32) + 0.4 * Math.exp(-t * 6.5))), 'band', 980, 1.5);
  const saws = [392, 394.4, 389.8, 196].map(saw);
  const stab = filter(make(0.5, t => saws.reduce((a, s) => a + s(), 0) * Math.exp(-t * 7) * Math.min(1, t * 400)), 'low', t => 500 + 4200 * Math.exp(-t * 11), 1.6);
  const crash = filter(make(1.7, t => noise() * Math.exp(-t * 2.6)), 'high', 5000, 0.7);
  return Object.fromEntries(Object.entries({ kick, bass, clap, hat, open, bell, stab, crash }).map(([name, d]) => [name, finish(d, DRIVE[name])]));
}

// ---------- The tune, in half-steps from G ----------
const ROOTS = [0, 0, -4, -2], CHORDS = [[0, 3, 7], [0, 3, 7], [-4, 0, 3], [-2, 2, 5]];
const BELLS = [
  { 0: 7, 3: 7, 6: 8, 10: 7, 12: 3, 14: 2 }, { 0: 0, 3: 0, 6: 3, 10: 2, 12: 0, 14: -2 },
  { 0: 7, 3: 7, 6: 8, 10: 7, 12: 3, 14: 0 }, { 0: 5, 3: 5, 6: 7, 10: 5, 12: 2, 14: 3 },
];
const RUNS = [[0, 3, 7, 12], [12, 7, 3, 7], [3, 8, 12, 15], [5, 10, 14, 17]];

// What plays on one step at a drift level of 1 to 5.
export function notesAt(step, level) {
  const bar = Math.floor(step / 16) % 4, s = step % 16, root = ROOTS[bar], out = [];
  const play = (voice, gain, half = 0, pan = 0) => out.push({ voice, gain, rate: 2 ** (half / 12), pan });
  if (level < 1) return out;
  if ([0, 3, 8, 11].includes(s) || (level > 3 && s === 6) || (level > 4 && s === 14)) play('kick', 0.72);
  if ([0, 3, 8, 11].includes(s)) play('bass', 0.36, root);
  if (level > 2 && (s === 6 || s === 14)) play('bass', 0.32, root + 12);
  if (level > 1) {
    if (s === 4 || s === 12) play('clap', 0.7);
    if (s % 2 === 0 || level > 4 || (bar === 3 && s > 11)) play('hat', s % 4 === 2 ? 0.34 : 0.22, 0, s % 4 ? 0.25 : -0.25);
  }
  if (level > 2 && s in BELLS[bar]) play('bell', 0.55, BELLS[bar][s], -0.12);
  if (level > 3) {
    if (s === 0 || s === 6 || s === 12) CHORDS[bar].forEach((n, i) => play('stab', 0.24, n, (i - 1) * 0.5));
    if (s === 2 || s === 10) play('open', 0.3, 0, 0.3);
  }
  if (level > 4 && s % 2 === 1) play('bell', 0.24, RUNS[bar][(s >> 1) % 4] + 12, s % 4 === 1 ? 0.55 : -0.55);
  return out;
}

// ---------- Playing it ----------
export class Music {
  constructor() { this.on = true; this.playing = false; this.level = 0; this.idle = 0; this.step = 0; this.next = 0; this.live = new Set(); this.kicks = []; this.tuned = -1; }

  start(ctx, out) {
    if (this.ctx) return;
    this.ctx = ctx;
    this.buffers = Object.fromEntries(Object.entries(makeVoices(ctx.sampleRate)).map(([name, d]) => {
      const b = new AudioBuffer({ length: d.length, sampleRate: ctx.sampleRate }); b.copyToChannel(d, 0); return [name, b];
    }));
    this.duck = new GainNode(ctx); this.tone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: TONE[0], Q: 0.9 }); this.gain = new GainNode(ctx, { gain: 0 });
    this.duck.connect(this.tone); this.tone.connect(this.gain).connect(out);
  }

  #play({ voice, gain, rate, pan }, t) {
    const c = this.ctx, src = new AudioBufferSourceNode(c, { buffer: this.buffers[voice], playbackRate: rate }), g = new GainNode(c, { gain });
    const drums = voice === 'kick' || voice === 'clap' || voice === 'hat';
    src.connect(g).connect(new StereoPannerNode(c, { pan })).connect(drums ? this.tone : this.duck); src.start(t);
    this.live.add(src); src.onended = () => this.live.delete(src);
    if (voice === 'bass') { this.bass?.gain.setTargetAtTime(0, t, 0.01); this.bass = g; } // one bass note at a time
    if (voice === 'kick') { // everything else dips to make room
      this.kicks.push(t); this.duck.gain.setValueAtTime(0.45, t); this.duck.gain.linearRampToValueAtTime(1, t + 0.18);
    }
  }

  // Call every frame. level: 0 when not drifting, then 1 to 5.
  update(dt, level) {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const now = c.currentTime;
    if (!this.on) { if (this.playing) this.stop(); return; }
    if (level > 0) {
      if (!this.playing) {
        this.playing = true; this.level = 0; this.step = Math.ceil(this.step / 16) * 16 % STEPS; this.next = now + 0.03; this.faded = true;
      }
      if (this.faded) { this.faded = false; this.gain.gain.cancelScheduledValues(now); this.gain.gain.setTargetAtTime(VOLUME, now, 0.03); }
      if (level > this.level && level >= 4) this.#play({ voice: 'crash', gain: 0.3, rate: 1, pan: 0 }, Math.max(now, this.next));
      this.level = level; this.idle = 0;
    } else if (this.playing && (this.idle += dt) > LINGER) {
      if (!this.faded) { this.faded = true; this.gain.gain.setTargetAtTime(0, now, 0.25); }
      if (this.idle > LINGER + 1.2) { this.playing = false; this.level = 0; }
    }
    if (this.tuned !== level) { this.tuned = level; this.tone.frequency.setTargetAtTime(TONE[level], now, level ? 0.05 : 0.15); }
    if (!this.playing) return;
    if (this.next < now) this.next = now + 0.02; // a frame came late
    for (; this.next < now + 0.12; this.next += STEP) {
      for (const n of notesAt(this.step, level || Math.min(this.level, 2))) this.#play(n, this.next);
      this.step = (this.step + 1) % STEPS;
    }
  }

  // A linked drift was banked: a cymbal and a chord on the next beat.
  bank(links) {
    if (!this.playing || links < 2) return;
    this.#play({ voice: 'crash', gain: 0.34, rate: 0.9, pan: 0 }, this.next);
    for (const [i, n] of [0, 7, 12, 15].entries()) this.#play({ voice: 'stab', gain: 0.22, rate: 2 ** (n / 12), pan: (i - 1.5) * 0.4 }, this.next);
  }

  // The record grinds to a halt.
  crash() {
    if (!this.playing) return;
    const now = this.ctx.currentTime;
    for (const src of this.live) { const p = src.playbackRate; p.setValueAtTime(p.value, now); p.exponentialRampToValueAtTime(p.value * 0.2, now + 0.4); }
    this.gain.gain.cancelScheduledValues(now); this.gain.gain.setValueAtTime(this.gain.gain.value, now); this.gain.gain.linearRampToValueAtTime(0, now + 0.42);
    this.playing = false; this.faded = true; this.level = 0; this.kicks = [];
  }

  stop() {
    if (!this.ctx) return;
    this.gain.gain.cancelScheduledValues(0); this.gain.gain.value = 0;
    for (const src of this.live) src.stop();
    this.live.clear(); this.playing = false; this.faded = true; this.level = 0; this.kicks = []; this.idle = 0;
  }

  // 1 on each kick drum, falling away until the next, so the lights can move with it.
  get pulse() {
    const now = this.ctx?.currentTime ?? 0, k = this.kicks;
    while (k.length > 1 && k[1] <= now) k.shift();
    return this.playing && k[0] <= now ? Math.exp(-(now - k[0]) * 6) : 0;
  }
}
