import test from 'node:test';
import assert from 'node:assert/strict';
import { findLamp, lightOn } from '../app/light.js';

const wall = (ax, az, bx, bz) => ({ ax, az, bx, bz });
const room = { sides: [wall(-2, -2, 2, -2), wall(2, -2, 2, 2), wall(2, 2, -2, 2), wall(-2, 2, -2, -2)], ceiling: 2.5 };
const unit = (x, y, z) => { const d = Math.hypot(x, y, z); return { x: x / d, y: y / d, z: z / d }; };
const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const car = (x, z) => ({ x, z });

test('pointing finds the lamp on the ceiling or the wall', () => {
  const up = findLamp({ x: 0, y: 1.2, z: 0 }, unit(0.5, 1, 0), room); near(up.y, 2.45); near(up.x, 0.625); near(up.z, 0);
  const side = findLamp({ x: 0, y: 1.2, z: 0 }, unit(1, 0.2, 0.3), room); near(side.x, 2); near(side.y, 1.6); near(side.z, 0.6);
  const low = findLamp({ x: 0, y: 1.2, z: 0 }, unit(0, -1, 1), room); near(low.y, 0.4); // never on the floor
  const none = findLamp({ x: 0, y: 1.2, z: 0 }, unit(0, 0, 1), {}); near(none.z, 5); // no scan: just that way
});

test('the light swings as the car drives past the lamp', () => {
  const lamp = { x: 0, y: 2, z: 0 };
  assert.ok(lightOn(car(-1, 0), lamp).x > 0.3); assert.ok(lightOn(car(1, 0), lamp).x < -0.3); assert.ok(lightOn(car(0, 1), lamp).z < -0.3);
  const over = lightOn(car(0, 0), lamp); near(over.y, 1); near(over.x, 0);
  for (const l of [lamp, null, { x: 9, y: 0.4, z: 3 }, { x: 0.01, y: 0.1, z: 0 }]) for (let x = -3; x <= 3; x += 0.25) {
    const s = lightOn(car(x, 0.1), l); near(Math.hypot(s.x, s.y, s.z), 1, 2e-3);
    assert.ok(s.y > 0.27 && s.shadow >= 0.2 && s.shadow <= 0.72 && s.power > 0.5 && s.power < 1.7 && s.soft > 0);
  }
});

test('shadows are darker and longer in the right places', () => {
  const lamp = { x: 0, y: 1.5, z: 0 }, close = lightOn(car(0.3, 0), lamp), far = lightOn(car(3, 0), lamp);
  assert.ok(close.shadow > far.shadow + 0.15); assert.ok(close.power > far.power); assert.ok(close.y > far.y, 'lower light, longer shadow');
});
