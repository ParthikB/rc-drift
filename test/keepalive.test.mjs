import test from 'node:test';
import assert from 'node:assert/strict';
import { KeepAlive } from '../app/keepalive.js';

// A stand-in for the headset's session. tick() plays one frame.
function headset() {
  let id = 0; const waiting = new Map();
  return { visibilityState: 'visible', waiting, requestAnimationFrame(f) { waiting.set(++id, f); return id; }, cancelAnimationFrame(i) { waiting.delete(i); },
    tick() { const now = [...waiting.values()]; waiting.clear(); now.forEach(f => f(0, {})); } };
}
// How three.js runs its loop.
const loop = (session, draw) => { const f = () => { draw(); session.requestAnimationFrame(f); }; session.requestAnimationFrame(f); };

test('an error in one frame does not stop the game', () => {
  const s = headset(), seen = []; let n = 0;
  new KeepAlive(s, { onError: e => seen.push(e.message) }); loop(s, () => { if (++n === 3) throw new Error('scan'); });
  for (let i = 0; i < 10; i++) s.tick();
  assert.equal(n, 10); assert.deepEqual(seen, ['scan']);
});

test('a frame dropped during a scan is asked for again, and the game never runs double', () => {
  const s = headset(); let n = 0; const k = new KeepAlive(s); loop(s, () => n++);
  s.tick(); s.waiting.clear(); s.tick(); assert.equal(n, 1); // frozen
  k.check(); k.check(); k.check(); s.tick(); assert.equal(n, 2);
  k.request(); k.request(); for (let i = 0; i < 5; i++) s.tick(); assert.equal(n, 7);
});

test('it gives up only after a scan, and never while the scan is still open', () => {
  const s = headset(); let lost = 0, gaveUp = 0; const k = new KeepAlive(s, { onLost: () => lost++, onGiveUp: () => gaveUp++ }); loop(s, () => {});
  for (let i = 0; i < 40; i++) { s.tick(); k.check(); } assert.deepEqual([lost, gaveUp], [0, 0], 'no scan: just keep trying');
  k.expectTrouble(); s.visibilityState = 'hidden'; for (let i = 0; i < 400; i++) k.check(); assert.equal(gaveUp, 0);
  s.visibilityState = 'visible'; for (let i = 0; i < 40; i++) { s.tick(); k.check(); } assert.equal(gaveUp, 1); assert.ok(lost >= 2);
});

test('once the game is back after a scan, the watch is off', () => {
  const s = headset(); let gaveUp = 0; const k = new KeepAlive(s, { onGiveUp: () => gaveUp++ }); loop(s, () => k.ok());
  k.expectTrouble(); for (let i = 0; i < 3; i++) { s.tick(); k.check(); } assert.equal(k.trouble, true, 'the scan can take a moment to open');
  s.visibilityState = 'hidden'; k.check(); s.visibilityState = 'visible';
  for (let i = 0; i < 20; i++) { s.tick(); k.check(); } assert.equal(k.trouble, false);
  s.waiting.clear(); k.next = null; for (let i = 0; i < 40; i++) k.check(); assert.equal(gaveUp, 0);
});

test('stopping the loop really stops it', () => {
  const s = headset(); let n = 0; new KeepAlive(s); loop(s, () => n++); s.tick(); s.cancelAnimationFrame(1); s.tick(); s.tick(); assert.equal(n, 1);
});
