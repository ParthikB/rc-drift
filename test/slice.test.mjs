import test from 'node:test';
import assert from 'node:assert/strict';
import { DriftCar } from '../app/physics.js';
import { above, meshFloor, slice, withoutSpecks } from '../app/slice.js';

let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;

// A lumpy scan: 5 cm grid patches with up to `noise` metres of error, like a real headset mesh.
function scan(noise, floor = 0) {
  const v = [], index = [];
  const patch = (o, u, w, nu, nw) => {
    const base = v.length / 3;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nw; j++)
      for (let k = 0; k < 3; k++) v.push(o[k] + u[k] * i / nu + w[k] * j / nw + (rnd() - 0.5) * 2 * noise);
    for (let i = 0; i < nu; i++) for (let j = 0; j < nw; j++) {
      const a = base + i * (nw + 1) + j; index.push(a, a + 1, a + nw + 1, a + 1, a + nw + 2, a + nw + 1);
    }
  };
  const block = (x, z, w, d, y0, y1) => {
    const n = m => Math.max(1, Math.round(m / 0.05)), h = y1 - y0;
    for (const [o, u] of [[[x, y0, z], [w, 0, 0]], [[x, y0, z + d], [w, 0, 0]], [[x, y0, z], [0, 0, d]], [[x + w, y0, z], [0, 0, d]]])
      patch(o, u, [0, h, 0], n(Math.hypot(...u)), n(h));
    patch([x, y1, z], [w, 0, 0], [0, 0, d], n(w), n(d));
  };
  patch([-1.5, floor, -1.5], [3, 0, 0], [0, 0, 3], 60, 60);
  block(-1.5, -1.5, 3, 3, floor, floor + 1);                        // walls
  block(0.5, 0.5, 0.3, 0.3, floor, floor + 0.25);                   // box
  for (const [x, z] of [[-1.1, -1.1], [-0.3, -1.1], [-1.1, -0.4], [-0.3, -0.4]]) block(x, z, 0.06, 0.06, floor, floor + 0.7);
  block(-1.15, -1.15, 0.95, 0.85, floor + 0.7, floor + 0.74);       // table top
  return { v: Float32Array.from(v), index };
}
const obstacles = (m, guess = 0) => { const f = meshFloor(m.v, m.index, guess); return [0.06, 0.11].flatMap(h => slice(m.v, m.index, f + h)); };

test('finds the scanned floor even when the headset floor is off', () => {
  for (const off of [-0.06, 0, 0.05]) { const m = scan(0.012, off); assert.ok(Math.abs(meshFloor(m.v, m.index, 0) - off) < 0.01); }
});

test('sees the box and table legs, but not floor bumps or the table top', () => {
  const walls = obstacles(scan(0.015));
  const near = (x, z, r) => walls.some(w => Math.hypot((w.ax + w.bx) / 2 - x, (w.az + w.bz) / 2 - z) < r);
  assert.ok(near(0.5, 0.65, 0.06) && near(0.65, 0.8, 0.06), 'box');
  assert.ok(near(-1.07, -1.07, 0.08) && near(-0.27, -0.37, 0.08), 'legs');
  assert.ok(!near(0, 0, 0.35), 'open floor'); assert.ok(!near(-0.67, -0.72, 0.22), 'under the table');
});

test('hides only what stands clear of the floor', () => {
  const m = scan(0.015), kept = above(m.v, m.index, 0.04);
  assert.ok(kept.length > 0 && kept.length < m.index.length && kept.every(i => m.v[i * 3 + 1] > 0.04));
});

test('car drives into a noisy scan without getting through', () => {
  const walls = obstacles(scan(0.012));
  for (const scale of [1, 0.45]) for (let run = 0; run < 4; run++) {
    const car = new DriftCar(); car.scale = scale; car.place(0.1, 0, rnd() * 6.28);
    let input = {}, hits = 0;
    for (let t = 0; t < 25; t += 1 / 72) {
      if (rnd() < 0.05) input = { throttle: rnd(), brake: rnd() < 0.3 ? rnd() : 0, steer: rnd() * 2 - 1 };
      car.update(1 / 72, input, walls); if (car.impact > 0) hits++;
      assert.ok(Math.abs(car.x) < 1.5 && Math.abs(car.z) < 1.5, `left the room at ${car.x}, ${car.z}`);
      assert.ok(!(car.x > 0.52 && car.x < 0.78 && car.z > 0.52 && car.z < 0.78), 'inside the box');
    }
    assert.ok(hits > 0);
  }
});

test('drives under the table between the legs', () => {
  const walls = obstacles(scan(0.012)), car = new DriftCar();
  car.scale = 0.7; car.place(-0.67, 0.4, Math.PI);
  for (let t = 0; t < 1.4; t += 1 / 72) car.update(1 / 72, { throttle: 0.5 }, walls);
  assert.ok(car.z < -0.6, `stopped at ${car.z}`);
});

test('specks of scan noise are dropped, but a table leg stays', () => {
  const ring = (x, size) => [[0, 0], [size, 0], [size, size], [0, size]].map(([a, b], i, p) => ({ ax: x + a, az: b, bx: x + p[(i + 1) % 4][0], bz: p[(i + 1) % 4][1] }));
  const left = withoutSpecks([...ring(0, 0.02), ...ring(1, 0.05)]); assert.equal(left.length, 4); assert.ok(left.every(w => w.ax >= 1));
});
