import test from 'node:test';
import assert from 'node:assert/strict';
import { STEP, STEPS, makeVoices, notesAt } from '../app/music.js';

const RATE = 48000, start = performance.now(), voices = makeVoices(RATE), took = performance.now() - start;

test('every instrument is a clean sound that starts and ends without a click', () => {
  for (const [name, d] of Object.entries(voices)) {
    const top = d.reduce((m, v) => Math.max(m, Math.abs(v)), 0), average = d.reduce((a, v) => a + v, 0) / d.length;
    assert.ok(d.every(Number.isFinite) && Math.abs(top - 1) < 1e-3, `${name} peaks at ${top}`);
    assert.ok(Math.abs(d.at(-1)) < 1e-3 && Math.abs(average) < 0.06, `${name} ends at ${d.at(-1)}, offset ${average}`);
  }
  assert.ok(took < 400, `${took} ms to make`);
});

test('each link adds to the music, and nothing is taken away', () => {
  const count = level => { let n = 0; for (let s = 0; s < STEPS; s++) n += notesAt(s, level).length; return n; };
  assert.equal(count(0), 0);
  for (let l = 1; l <= 5; l++) assert.ok(count(l) > count(l - 1) * 1.15, `level ${l}: ${count(l)} after ${count(l - 1)}`);
  for (let l = 2; l <= 5; l++) for (let s = 0; s < STEPS; s++) {
    const now = notesAt(s, l).map(n => n.voice + n.rate);
    for (const n of notesAt(s, l - 1)) assert.ok(now.includes(n.voice + n.rate), `step ${s} keeps ${n.voice}`);
  }
});

test('every note is a known instrument in the same key', () => {
  for (let s = 0; s < STEPS; s++) for (const n of notesAt(s, 5)) {
    assert.ok(voices[n.voice] && n.gain > 0 && n.gain <= 1 && Math.abs(n.pan) <= 1);
    const half = Math.round(12 * Math.log2(n.rate)); assert.ok([0, 2, 3, 5, 7, 8, 10].includes(((half % 12) + 12) % 12), `${n.voice} plays ${half}`);
  }
  assert.ok(Math.abs(STEP * 16 - 1.739) < 0.001);
});
