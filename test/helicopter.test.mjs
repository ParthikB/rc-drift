import test from 'node:test';
import assert from 'node:assert/strict';
import { DriftCar } from '../app/physics.js';
import { Chase } from '../app/police.js';
import { HELI, Helicopter } from '../app/helicopter.js';

const DT = 1 / 72, rng = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647;
const box = (x, z) => [[-x, -z, x, -z], [x, -z, x, z], [x, z, -x, z], [-x, z, -x, -z]].map(([ax, az, bx, bz]) => ({ ax, az, bx, bz }));
const around = { wanted: true, sides: box(2, 1.8), roofs: [], ceiling: 2.4, head: { x: 0, z: 1.5 }, away: false };
function fly(heli, car, seconds, w = {}, input = {}, each) {
  const all = [];
  for (let t = 0; t < seconds; t += DT) { car.update(DT, typeof input === 'function' ? input(t) : input, around.sides); all.push(...heli.update(DT, car, { ...around, ...w })); each?.(t); }
  return all;
}

test('it stays away until it is called, then flies in and finds the car', () => {
  const heli = new Helicopter(rng(5)), car = new DriftCar();
  assert.deepEqual(fly(heli, car, 2, { wanted: false }), []); assert.equal(heli.here, false);
  assert.deepEqual(fly(heli, car, 6).map(e => e.type), ['arrive', 'spotted']); assert.ok(heli.lit && Math.abs(heli.y - HELI.high) < 0.1);
});

test('it goes home when the chase is over, with walls or without', () => {
  for (const sides of [around.sides, []]) {
    const heli = new Helicopter(rng(9)), car = new DriftCar(); fly(heli, car, 6, { sides });
    const left = fly(heli, car, 7, { sides, wanted: false }); assert.deepEqual(left.map(e => e.type), ['gone']); assert.equal(heli.here, false);
  }
});

test('a table hides the car, and it is found again after coming out', () => {
  const heli = new Helicopter(rng(3)), car = new DriftCar(), roofs = [[[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]]; fly(heli, car, 6); assert.ok(heli.lit);
  const e = fly(heli, car, 8, { roofs }); assert.deepEqual(e.map(x => [x.type, x.how]), [['slipped', 'table']]); assert.equal(heli.lit, false);
  assert.deepEqual(fly(heli, car, 6).map(x => x.type), ['spotted']);
});

test('a portal throws it off for a while', () => {
  const heli = new Helicopter(rng(3)), car = new DriftCar(); fly(heli, car, 6);
  assert.equal(fly(heli, car, 0.3, { away: true })[0].how, 'portal'); car.place(1.2, -1, 0);
  let back = null; fly(heli, car, 8, {}, {}, t => { if (heli.lit) back ??= t; }); assert.ok(back > 1.5 && back < 6, `${back}`);
});

test('hard swerves slip the light far more than steady driving', () => {
  const dark = drive => { let n = 0, out = 0; for (let s = 1; s < 7; s++) { const heli = new Helicopter(rng(s * 77)), car = new DriftCar(); car.scale = 0.7; car.place(0, 0, s * 1.3); fly(heli, car, 30, {}, drive, () => { if (heli.mode === 'hover') { n++; out += !heli.lit; } }); } return out / n; };
  const steady = dark(t => ({ throttle: 0.35, steer: Math.sin(t * 0.8) * 0.6 })), hard = dark(t => ({ throttle: 0.9, steer: Math.floor(t / 1.1) % 2 ? 1 : -1 }));
  assert.ok(steady < 0.15 && hard > 0.25 && hard > steady * 2, `steady ${steady} hard ${hard}`);
});

test('it never flies into you or through a wall, and never breaks', () => {
  for (let s = 1; s <= 12; s++) {
    const r = rng(s * 313), heli = new Helicopter(r), car = new DriftCar(), head = { x: 0, z: 0 }; let input = {};
    fly(heli, car, 40, { head }, () => { if (r() < 0.04) input = { throttle: r(), brake: r() < 0.2 ? r() : 0, steer: r() * 2 - 1 }; return input; }, t => {
      head.x = Math.sin(t * 0.3 + s) * 1.1; head.z = Math.cos(t * 0.23) * 0.9;
      assert.ok(Number.isFinite(heli.x + heli.y + heli.z + heli.spot.x + heli.spot.z)); if (heli.mode !== 'hover') return;
      assert.ok(Math.abs(heli.x) < 2 && Math.abs(heli.z) < 1.8, `wall ${heli.x} ${heli.z}`); assert.ok(Math.hypot(heli.x - head.x, heli.z - head.z) > 0.45, 'head');
    });
  }
});

test('in the light the escape bar fills at half speed, and smoke is no cover', () => {
  const chase = lit => {
    const c = new Chase(rng(8)), car = new DriftCar(), sides = box(2.5, 2.5); car.place(0, 0, 0); c.bank(9999); let blind = 0;
    const w = { walls: sides, sides, level: 0, smoke: 1, points: 0, cones: [], allowed: true, lit, scale: 1 };
    for (let t = 0; t < 14 && !c.units[0].here; t += DT) c.update(DT, car, w);
    Object.assign(c, { escape: 0 }); for (let i = 0; i < 72; i++) { c.units[0].car.place(2, 2, 0); c.caught = 0; for (const e of c.update(DT, car, { ...w, level: 1 })) blind += e.type === 'blind'; }
    const gained = c.escape;
    for (let i = 0; i < 200; i++) { Object.assign(car, { vz: 2, speed: 2 }); c.units[0].car.place(0, -0.8, 0); c.caught = 0; for (const e of c.update(DT, car, w)) blind += e.type === 'blind'; }
    return { gained, blind };
  };
  const dark = chase(false), light = chase(true); assert.ok(Math.abs(light.gained / dark.gained - HELI.slows) < 0.05, `${light.gained} ${dark.gained}`); assert.ok(dark.blind > 0); assert.equal(light.blind, 0);
});
