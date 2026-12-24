import test from 'node:test';
import assert from 'node:assert/strict';
import { DriftCar } from '../app/physics.js';
import { CHASE, Chase, Floor, between, fitScale } from '../app/police.js';

const DT = 1 / 72;
const rect = (x, z, w, d) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]].map(([ax, az], i, a) => ({ ax, az, bx: a[(i + 1) % 4][0], bz: a[(i + 1) % 4][1] }));
const walls = [...rect(0, 0, 4.4, 4), ...rect(0, -0.4, 1.6, 0.8)]; // a room with a sofa in the middle
const rng = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647;
const world = more => ({ walls, sides: walls.slice(0, 4), level: 0, smoke: 0, points: 0, cones: [], allowed: true, ...more });
// Runs until something happens. Gives every event seen.
function run(chase, car, seconds, w = world(), until = () => false) {
  const seen = [];
  for (let t = 0; t < seconds; t += DT) { const e = chase.update(DT, car, typeof w === 'function' ? w(t) : w); seen.push(...e); if (e.some(until)) break; }
  return seen;
}
function hunting(seed = 5, w) {
  const chase = new Chase(rng(seed)), car = new DriftCar(); car.place(0, 1.2, 0); chase.bank(CHASE.first);
  run(chase, car, 6, w ?? world(), e => e.type === 'enter'); while (chase.units[0].mode === 'enter') chase.update(DT, car, w ?? world());
  return { chase, car };
}
const has = (events, type) => events.some(e => e.type === type);

test('the police come after enough drifting, with a warning, through a wall', () => {
  const chase = new Chase(rng(3)), car = new DriftCar(); car.place(0, 1.2, 0);
  assert.equal(chase.bank(CHASE.first - 100), CHASE.first - 100); assert.equal(run(chase, car, 2).length, 0);
  chase.bank(100); assert.ok(has(run(chase, car, DT), 'siren'));
  const events = run(chase, car, 5, world(), e => e.type === 'enter'), door = events.find(e => e.type === 'enter');
  assert.ok(Math.abs(Math.abs(door.x) - 2.2) < 1e-6 || Math.abs(Math.abs(door.z) - 2) < 1e-6, 'on a real wall');
  assert.ok(Math.hypot(door.x - car.x, door.z - car.z) > 0.9); assert.ok(door.nx * -door.x + door.nz * -door.z > 0, 'facing in');
  const off = new Chase(); off.bank(9e4); assert.equal(run(off, car, 1, world({ allowed: false })).length, 0);
});

test('it finds its way round furniture and never leaves the room', () => {
  for (let seed = 1; seed < 9; seed++) {
    const { chase, car } = hunting(seed); car.place(0, -1.4, 0); chase.cop.place(0, 1.3, Math.PI); // the sofa is in between
    let near = 9, t = 0; for (; t < 14 && near > 0.1; t += DT) { chase.update(DT, car, world()); chase.caught = 0; near = Math.min(near, chase.gap); assert.ok(Math.abs(chase.cop.x) < 2.2 && Math.abs(chase.cop.z) < 2); }
    assert.ok(near <= 0.1, `seed ${seed}: got within ${near}`);
  }
});

test('stop, and you are caught and lose the pot; a shield saves you once', () => {
  const { chase, car } = hunting(); chase.pot = 900;
  const events = run(chase, car, 20, world(), e => e.type === 'busted'), e = events.at(-1);
  assert.equal(e.type, 'busted'); assert.equal(e.lost, 900); assert.equal(chase.pot, 0); assert.equal(chase.on, false);
  assert.ok(has(run(chase, car, 3), 'gone')); assert.equal(chase.state, 'quiet');
  chase.bank(1e5); assert.equal(chase.from, 1); assert.equal(run(chase, car, 5).length, 0, 'a rest first'); assert.ok(has(run(chase, car, 10), 'siren'));
  const b = hunting(); const saved = run(b.chase, b.car, 20, world({ shield: true }), e => e.type === 'shielded');
  assert.ok(has(saved, 'shielded')); assert.ok(b.chase.on && b.chase.units[0].spin > 1);
});

test('drifting out of reach fills the escape bar, and the pot is yours only when you leave', () => {
  const { chase, car } = hunting(); assert.equal(chase.bank(1000), 0); const first = chase.pot; assert.ok(first >= 1000);
  assert.equal(chase.getAway(), null);
  let ready = false; for (let t = 0; t < 12 && !ready; t += DT) { chase.cop.place(1.8, -1.6, 0); chase.caught = 0; ready = has(chase.update(DT, car, world({ level: 1 })), 'ready'); }
  assert.ok(ready && chase.ready); chase.stars = 4; chase.bank(1000); assert.equal(chase.pot - first, 4000, 'the pot grows faster later');
  const pot = chase.pot; assert.equal(chase.getAway().pot, pot); assert.equal(chase.state, 'leave'); assert.equal(chase.bank(300), 300);
  const c = hunting(); for (let t = 0; t < 12; t += DT) { c.chase.cop.place(1.8, -1.6, 0); c.chase.update(DT, c.car, world()); } assert.equal(c.chase.escape, 0, 'only drifting counts');
});

test('smoke blinds it, ice spins it, cones slow it, portals lose it', () => {
  const a = hunting(); a.car.place(0, 1.2, Math.PI / 2); a.car.vx = 1.5; a.car.speed = 1.5; a.chase.cop.place(-0.8, 1.2, Math.PI / 2);
  assert.ok(has(run(a.chase, a.car, 1, world({ smoke: 1 }), e => e.type === 'blind'), 'blind'));
  const b = hunting(); b.chase.cop.place(-0.8, 1.2, Math.PI / 2); assert.ok(has(run(b.chase, b.car, 2, world({ ice: true }), e => e.type === 'spin'), 'spin'));
  const c = hunting(); c.chase.cop.place(-1.2, 1.2, Math.PI / 2); assert.ok(has(run(c.chase, c.car, 3, world({ cones: [{ x: -0.6, z: 1.2 }] }), e => e.type === 'cone'), 'cone'));
  const d = hunting(); d.chase.update(DT, d.car, world({ away: true })); assert.ok(d.chase.units[0].blind > 0.5); assert.equal(d.chase.gap, 9);
});

test('cars push apart, and it works with no room scan at all', () => {
  const a = new DriftCar(), b = new DriftCar(); a.place(0, 0, 0); b.place(0, 0.5, 0); assert.ok(Math.abs(between(a, b).gap - 0.07) < 1e-6);
  const open = world({ walls: [], sides: [] }), { chase, car } = hunting(4, open); assert.ok(chase.units[0].door.open);
  assert.ok(has(run(chase, car, 20, open, e => e.type === 'busted'), 'busted'));
});

test('shut out of the room, it comes back in with the pot unharmed', () => {
  const { chase, car } = hunting(); chase.pot = 500; chase.escape = 0.4; chase.cop.place(9, 9, 0);
  const seen = []; for (let t = 0; t < 8 && seen.at(-1) !== 'enter'; t += DT) seen.push(...chase.update(DT, car, world()).map(e => e.type));
  assert.deepEqual(seen, ['gone', 'door', 'enter']); assert.equal(chase.pot, 500); assert.ok(chase.escape >= 0.4);
});

test('stars bring more cars, which spread out, and stay inside', () => {
  const { chase, car } = hunting(7); let most = 0, stars = [];
  for (let t = 0; t < 60; t += DT) {
    car.update(DT, { throttle: 0.7, steer: Math.sin(t * 1.3) }, walls); for (const e of chase.update(DT, car, world({ scale: 0.8 }))) if (e.type === 'star') stars.push(e.stars);
    chase.caught = 0; const out = chase.units.filter(u => u.mode === 'hunt'); most = Math.max(most, out.length);
    for (const u of out) assert.ok(Math.abs(u.car.x) < 2.2 && Math.abs(u.car.z) < 2, `car ${u.index} left the room at ${t}`);
    assert.ok(Math.abs(car.x) < 2.2 && Math.abs(car.z) < 2, 'the player stays inside too');
  }
  assert.deepEqual(stars, [2, 3, 4, 5]); assert.equal(most, 3);
});

test('getting away makes you more wanted, up to a point', () => {
  const chase = new Chase(rng(2)), car = new DriftCar(); car.place(0, 1.2, 0); const starts = [];
  for (let i = 0; i < 4; i++) {
    chase.wait = 0; chase.bank(9999); starts.push(run(chase, car, 1, world(), e => e.type === 'siren').at(-1).stars);
    run(chase, car, 6, world(), e => e.type === 'enter'); chase.escape = 1; assert.ok(chase.getAway()); run(chase, car, 3);
  }
  assert.deepEqual(starts, [1, 2, 3, 3]);
});

test('the car shrinks for a chase only when the room is tight', () => {
  const car = { x: 0, z: 0 }; assert.equal(fitScale(rect(0, 0, 6, 5), car, 1), 1); assert.equal(fitScale([], car, 1), 1);
  const small = fitScale(rect(0, 0, 2.6, 2.4), car, 1); assert.ok(small >= CHASE.least && small < 0.7, `${small}`);
  assert.equal(fitScale(rect(0, 0, 2.6, 2.4), car, 0.45), 0.45); assert.equal(fitScale(rect(0, 0, 1.3, 1.2), car, 1), CHASE.least);
});

test('the map never leaks past a wall you are pressed against', () => {
  for (const x of [2.11, 2.15, 2.19]) { const f = new Floor(walls, 0, 0, 0.13); f.flood(x, 1); const c = f.cell(2.5, 1); assert.equal(f.steps[c], -1); assert.ok(f.steps[f.cell(1, 1)] >= 0); }
});

test('a thousand-wall scan is quick to drive in', () => {
  const many = Array.from({ length: 800 }, () => walls).flat().map(w => ({ ...w })), t0 = performance.now(); new Floor(many, 0, 0).flood(0, 1.2);
  assert.ok(performance.now() - t0 < 250);
});
