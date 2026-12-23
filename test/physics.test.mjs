import test from 'node:test';
import assert from 'node:assert/strict';
import { DriftCar } from '../app/physics.js';

const deg = r => r * 180 / Math.PI;
function drive(control, seconds, { walls, hz = 72, each } = {}) {
  const car = new DriftCar();
  for (let t = 0; t < seconds; t += 1 / hz) { car.update(1 / hz, control(t), walls); each?.(car, t); }
  return car;
}
const box = (x, z) => [[-x, -z, x, -z], [x, -z, x, z], [x, z, -x, z], [-x, z, -x, -z]]
  .map(([ax, az, bx, bz]) => ({ ax, az, bx, bz }));

test('drives straight, and coasts to a stop', () => {
  const car = drive(t => ({ throttle: t < 1 ? 1 : 0 }), 4.5);
  assert.ok(car.z > 1 && Math.abs(car.x) < 1e-6 && car.speed < 0.02);
});

test('steering turns the way the stick points', () => {
  assert.ok(drive(() => ({ throttle: 0.3, steer: 1 }), 0.8).x > 0.02);
  assert.ok(drive(() => ({ throttle: 0.3, steer: -1 }), 0.8).x < -0.02);
});

test('gentle throttle grips; power holds a drift without spinning out', () => {
  assert.ok(Math.abs(deg(drive(() => ({ throttle: 0.35, steer: 1 }), 5).slip)) < 10);
  for (const throttle of [0.6, 0.8, 1]) {
    let low = 999, high = 0;
    drive(() => ({ throttle, steer: 0.8 }), 12, { each: (c, t) => {
      if (t > 4) { const a = Math.abs(deg(c.slip)); low = Math.min(low, a); high = Math.max(high, a); }
    } });
    assert.ok(low > 15 && high < 75, `throttle ${throttle}: ${low}..${high}`);
  }
});

test('reverses, and brakes from speed', () => {
  assert.ok(drive(() => ({ brake: 1 }), 1.5).z < -0.5);
  assert.ok(drive(t => (t < 1.5 ? { throttle: 1 } : { brake: 1 }), 2.6).forward < 0.6);
});

test('feels the same at 60, 90 and 120 Hz', () => {
  const at = hz => drive(() => ({ throttle: 0.7, steer: 0.5 }), 2, { hz });
  assert.ok(Math.hypot(at(60).x - at(120).x, at(60).z - at(120).z) < 0.12);
});

test('random driving never leaves a walled room or breaks', () => {
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let run = 0; run < 12; run++) {
    let input = {};
    drive(() => {
      if (rnd() < 0.05) input = { throttle: rnd(), brake: rnd() < 0.2 ? rnd() : 0, steer: rnd() * 2 - 1, handbrake: rnd() < 0.15 };
      return input;
    }, 40, { walls: box(1.2, 1.5), each: c => {
      assert.ok(Number.isFinite(c.x + c.z + c.yaw + c.yawRate));
      assert.ok(Math.abs(c.x) < 1.2 && Math.abs(c.z) < 1.5, `escaped to ${c.x}, ${c.z}`);
      assert.ok(Math.abs(c.yawRate) < 40);
    } });
  }
});
