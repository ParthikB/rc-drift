import test from 'node:test';
import assert from 'node:assert/strict';
import { DriftCar } from '../app/physics.js';
import { Course, MOST, Ramp, SHAPES } from '../app/ramps.js';
import { AirTime, DriftScore } from '../app/rules.js';
import { Chase } from '../app/police.js';

const DT = 1 / 72;
const rect = (x, z, w, d) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]].map(([ax, az], i, a) => ({ ax, az, bx: a[(i + 1) % 4][0], bz: a[(i + 1) % 4][1] }));
const rng = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647;
function run(car, course, seconds, input, walls = [], each) {
  for (let t = 0; t < seconds; t += DT) { car.update(DT, typeof input === 'function' ? input(t) : input, course.forCar(walls), course); if (each?.(t) === true) break; }
}

test('a kicker throws the car into the air, and it lands level and drives on', () => {
  for (const scale of [1, 0.45]) for (const kind of ['kicker', 'table']) {
    const course = new Course(), ramp = course.add(new Ramp(kind, 0, 0, 0)), car = new DriftCar(); car.scale = scale; car.place(0, -ramp.long - 1.2, 0);
    let best = 0, top = 0; run(car, course, 3, { throttle: 0.9 }, [], () => { best = Math.max(best, car.landing?.time ?? 0); top = Math.max(top, car.y * scale); });
    assert.ok(best > 0.3 && best < 0.9, `${kind} ${scale}: ${best} s`); assert.ok(top > 0.17 && top < 0.4, `${top} m`);
    assert.ok(car.y < 0.01 && Math.abs(car.pitch) < 0.05 && car.z > ramp.long + 0.3 && Math.abs(car.x) < 0.02);
  }
});

test('flat floor drives exactly as it did without ramps', () => {
  const a = new DriftCar(), b = new DriftCar(), course = new Course(); course.add(new Ramp('kicker', 9, 9, 0));
  for (let t = 0; t < 4; t += DT) { const i = { throttle: 0.8, steer: Math.sin(t) }; a.update(DT, i); b.update(DT, i, course.forCar([]), course); }
  assert.deepEqual([a.x, a.z, a.yaw, a.slip], [b.x, b.z, b.yaw, b.slip]);
});

test('its back and sides are solid, but only from the floor', () => {
  const course = new Course(); course.add(new Ramp('kicker', 0, 0, 0));
  const back = new DriftCar(); back.place(0, 1.4, Math.PI); run(back, course, 2, { throttle: 0.6 }); assert.ok(back.z > 0.45 && back.y < 0.02, `${back.z}`);
  const side = new DriftCar(); side.place(1.2, 0.15, -Math.PI / 2); run(side, course, 0.9, { throttle: 0.6 }); assert.ok(side.x > 0.35 && side.y < 0.02, `${side.x}`);
});

test('creeping over the lip drops the car off without getting stuck', () => {
  const course = new Course(); course.add(new Ramp('kicker', 0, 0, 0));
  const car = new DriftCar(); car.place(0, -0.9, 0); run(car, course, 8, () => ({ throttle: car.speed < 0.9 ? 0.5 : 0.1 })); assert.ok(car.z > 0.6 && car.y < 0.01 && Math.abs(car.pitch) < 0.05, `${car.z} ${car.y}`);
});

test('random driving over ramps never breaks, sinks, or leaves the room', () => {
  let longest = 0;
  for (let seed = 1; seed <= 14; seed++) {
    const r = rng(seed * 991), course = new Course(), walls = rect(0, 0, 4, 3.6), scale = [1, 0.7, 0.45][seed % 3];
    for (let i = 0; i < 12; i++) { const ramp = new Ramp(i % 2 ? 'table' : 'kicker', (r() - 0.5) * 3, (r() - 0.5) * 3, r() * 6.28, 0.7); if (!course.blocked(ramp, walls)) course.add(ramp); }
    const car = new DriftCar(); car.scale = scale; let spot; do spot = [(r() - 0.5) * 3, (r() - 0.5) * 3]; while (course.list.some(o => o.has(...spot, 0.3))); car.place(...spot, r() * 6);
    let input = {}, still = 0;
    run(car, course, 60, () => { if (r() < 0.04) input = { throttle: r(), brake: r() < 0.25 ? r() : 0, steer: r() * 2 - 1, handbrake: r() < 0.15, nitro: r() < 0.1 }; return input; }, walls, t => {
      assert.ok(Number.isFinite(car.x + car.z + car.y + car.pitch + car.yaw), 'finite');
      assert.ok(Math.abs(car.x) < 2 && Math.abs(car.z) < 1.8, `seed ${seed} left at ${t}`); assert.ok(car.y > -0.05 && car.y * scale < 0.8, `seed ${seed} height ${car.y}`);
      longest = Math.max(longest, car.landing?.time ?? 0);
      still = input.throttle > 0.5 && !input.brake && !input.handbrake && car.speed < 0.02 ? still + DT : 0; assert.ok(still < 6, `seed ${seed} stuck at ${t}: ${car.x} ${car.z} ${car.y}`);
    });
  }
  assert.ok(longest > 0.35, `longest jump ${longest}`);
});

test('ramps only go where they fit', () => {
  const course = new Course(), walls = rect(0, 0, 4, 4), at = (x, z, yaw = 0) => course.blocked(new Ramp('kicker', x, z, yaw), walls, { x: 1.5, z: 1.5, scale: 1 });
  assert.equal(at(0, 0), null); assert.equal(at(1.95, 0), 'wall'); assert.equal(at(1.4, 1.4), 'car'); course.add(new Ramp('kicker', 0, 0, 0)); assert.equal(at(0.3, 0.2, 1), 'ramp'); assert.equal(at(0, 1), null);
  assert.equal(course.find(0.1, 0.1), course.list[0]); assert.equal(course.find(1, 1), null);
  while (course.list.length < MOST) course.add(new Ramp('table', 9 + course.list.length * 3, 0, 0)); assert.equal(at(-1, -1), 'most');
  const w = course.forCar(walls); assert.equal(course.forCar(walls), w, 'same list until something changes'); course.remove(course.list[0]); assert.notEqual(course.forCar(walls), w); course.clear(); assert.equal(course.forCar(walls), walls);
});

test('the shapes join up, with no sudden steps to trip on', () => {
  for (const { at, length, height } of Object.values(SHAPES)) { let last = 0; assert.equal(at(0)[0], 0); for (let v = 0; v <= length; v += 0.002) { const [h] = at(v); assert.ok(Math.abs(h - last) < 0.0025 && h <= height + 1e-9); last = h; } }
});

test('air time pays, a drift landing pays double, and a crash pays nothing', () => {
  const fly = (after, over = 0) => {
    const air = new AirTime(), car = { flight: 0, landing: null, slip: 0, speed: 2, impact: 0 };
    for (let t = 0; t < 0.5; t += DT) { car.flight = t + DT; assert.equal(air.update(DT, car, over), null); }
    car.flight = 0; car.landing = { time: 0.5 }; Object.assign(car, after);
    for (let t = 0; t < 1; t += DT) { const e = air.update(DT, car); car.landing = null; if (e) return e; }
  };
  assert.equal(fly({}).points, 400); assert.deepEqual([fly({ slip: 0.5 }).points, fly({ slip: 0.5 }).drift], [800, true]); assert.equal(fly({}, 2).points, 1400); assert.equal(fly({ impact: 1 }).type, 'spoiled');
  const small = new AirTime(); assert.equal(small.update(DT, { flight: 0, landing: { time: 0.1 }, slip: 0, speed: 2, impact: 0 }), null); assert.equal(small.jump, null);
  const score = new DriftScore(), car = { slip: 0.6, speed: 2, impact: 0 }; for (let i = 0; i < 72; i++) score.update(DT, car); const kept = score.points; for (let i = 0; i < 144; i++) score.update(DT, { ...car, slip: 0 }, { flying: true }); assert.equal(score.points, kept);
});

test('parking on top of a ramp is no hiding place, and the police never drive through one', () => {
  for (const [size, scale] of [[1, 1], [0.45, 1], [0.7, 0.7]]) for (const kind of ['table', 'kicker']) {
    const course = new Course(), ramp = course.add(new Ramp(kind, 0.2, 0.1, 0.5, scale)), room = rect(0, 0, 4, 3.6), walls = course.asBlocks(room), car = new DriftCar(), chase = new Chase(rng(77)); let busted = false;
    car.scale = size; const [x, z] = ramp.spot(0, kind === 'table' ? 0 : ramp.long * 0.4); car.place(x, z, ramp.yaw); chase.bank(9999);
    for (let t = 0; t < 40 && !busted; t += DT) {
      Object.assign(car, { x, z, vx: 0, vz: 0, speed: 0, y: ramp.height(x, z) / size, flight: 0 });
      busted = chase.update(DT, car, { walls, sides: room, level: 0, smoke: 0, points: 0, cones: [], allowed: true, scale: size }).some(e => e.type === 'busted');
      for (const u of chase.units) if (u.mode === 'hunt') assert.ok(!ramp.has(u.car.x, u.car.z), 'inside the ramp');
    }
    assert.ok(busted, `${kind} ${size} on ${scale}`);
  }
});
