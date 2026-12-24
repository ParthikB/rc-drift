import test from 'node:test';
import assert from 'node:assert/strict';
import { DriftCar } from '../app/physics.js';
import { ConeRain, DriftScore, MAX_TOKENS, POWERS, PowerUps, Portals, RAIN, findPortals, findSpot, openReach, touching, safeSpot } from '../app/rules.js';

const DT = 1 / 72, seeded = (seed = 9) => () => (seed = seed * 16807 % 2147483647) / 2147483647;
const loop = p => p.map(([ax, az], i) => ({ ax, az, bx: p[(i + 1) % p.length][0], bz: p[(i + 1) % p.length][1] }));
const box = (x, z, w, d) => [[x, z], [x + w, z], [x + w, z + d], [x, z + d]];
const room = [...loop(box(-1.6, -2, 3.2, 4)), ...loop(box(0.5, -0.5, 0.4, 0.4))];

// Feed the scorer a made-up drift: [seconds, slip in degrees, impact].
function score(steps, effects) {
  const s = new DriftScore(), events = [];
  for (const [seconds, deg, impact = 0] of steps)
    for (let t = 0; t < seconds; t += DT) { const e = s.update(DT, { slip: deg * Math.PI / 180, speed: deg ? 1.5 : 1, impact }, effects); if (e && e.type !== 'drift') events.push(e); }
  return events;
}

test('a drift is banked when it ends, and tiny ones are ignored', () => {
  const [e, ...rest] = score([[1, 40], [1, 0]]);
  assert.equal(e.type, 'bank'); assert.ok(Math.abs(e.points - 240) <= 20); assert.equal(rest.length, 0);
  assert.equal(score([[0.2, 20], [1, 0]]).length, 0);
});

test('swapping direction links drifts; stopping or wobbling does not', () => {
  assert.equal(score([[1, 40], [0.3, 0], [1, -40], [0.3, 0], [1, 40], [1, 0]])[0].links, 3);
  assert.deepEqual(score([[1, 40], [1, 0], [1, -40], [1, 0]]).map(e => e.links), [1, 1]);
  assert.equal(score([[1, 40], [0.1, -40], [1, 40], [1, 0]])[0].links, 1);
  assert.equal(score([...Array(9)].map((_, i) => [0.5, i % 2 ? 40 : -40]).concat([[1, 0]]))[0].links, 5);
});

test('crashing loses the chain, a shield saves it, and double doubles it', () => {
  assert.deepEqual(score([[1, 40], [0.05, 40, 1], [1, 0]]).map(e => e.type), ['crash']);
  assert.deepEqual(score([[1, 40], [0.05, 40, 1], [0.5, 40], [1, 0]], { shield: true }).map(e => e.type), ['saved', 'bank']);
  assert.ok(Math.abs(score([[1, 40], [1, 0]], { double: true })[0].points - 480) <= 30);
});

test('power-ups land on open floor the car can drive to', () => {
  const random = seeded(), table = box(-1.4, -1.8, 0.9, 0.8);
  let found = 0;
  for (let i = 0; i < 300; i++) {
    const car = { x: random() * 2 - 1.2, z: random() * 3 + 0.2 - 1.6, scale: 1, yaw: 0 };
    if (car.x > 0.3 && car.x < 1.1 && car.z > -0.7 && car.z < 0.1) continue;
    const taken = [{ x: 0, z: 1 }], p = findSpot(car, { walls: room, roofs: [table], taken }, random);
    if (!p) continue;
    found++;
    assert.ok(Math.abs(p.x) < 1.37 && Math.abs(p.z) < 1.77, 'in the room');
    assert.ok(!(p.x > 0.4 && p.x < 1 && p.z > -0.6 && p.z < 0), 'not in the box');
    assert.ok(!(p.x > -1.4 && p.x < -0.5 && p.z > -1.8 && p.z < -1), 'not under the table');
    assert.ok(Math.hypot(p.x, p.z - 1) >= 0.6, 'not on another token');
  }
  assert.ok(found > 200, `${found} found`);
  for (let i = 0; i < 50; i++) { const p = findSpot({ x: 0, z: 0, scale: 1 }, { walls: [] }, random); assert.ok(!p || Math.hypot(p.x, p.z) <= 1.6); }
});

test('tokens keep coming, never more than two, and each power runs out on time', () => {
  const powers = new PowerUps(seeded(4)), car = new DriftCar(), got = {}, lasted = [];
  let most = 0, pickups = 0;
  for (let t = 0; t < 90; t += DT) {
    if (t % 6 < DT && powers.tokens[0]) car.place(powers.tokens[0].x, powers.tokens[0].z, 0);
    for (const e of powers.update(DT, car, { walls: room, roofs: [] }))
      if (e.type === 'pickup') { got[e.power] = t; pickups++; } else lasted.push([t - got[e.power], POWERS[e.power].seconds]);
    most = Math.max(most, powers.tokens.length);
  }
  assert.ok(pickups >= 6 && most <= MAX_TOKENS, `${pickups} pickups, ${most} at once`);
  assert.ok(lasted.length > 3 && lasted.every(([took, want]) => Math.abs(took - want) < 0.05), JSON.stringify(lasted));
  powers.active.nitro = 2; assert.equal(powers.fraction('nitro'), 0.5);
  powers.clear(); assert.ok(!powers.has('nitro') && !powers.tokens.length);
});

test('nitro is faster, and still cannot break through walls', () => {
  const dash = nitro => { const c = new DriftCar(); for (let t = 0; t < 1.5; t += DT) c.update(DT, { throttle: 1, nitro }); return c.speed; };
  assert.ok(dash(true) > dash(false) * 1.4 && dash(true) < 6, `${dash(true)} vs ${dash(false)}`);
  const random = seeded(3);
  for (const scale of [1, 0.45]) {
    const c = new DriftCar(); c.scale = scale; c.place(-0.6, 1, 0); let input = {};
    for (let t = 0; t < 60; t += DT) {
      if (random() < 0.05) input = { throttle: random(), steer: random() * 2 - 1, brake: random() < 0.2 ? 1 : 0, nitro: true };
      c.update(DT, input, room);
      assert.ok(Math.abs(c.x) < 1.6 && Math.abs(c.z) < 2 && !(c.x > 0.52 && c.x < 0.88 && c.z > -0.48 && c.z < -0.12), `at ${c.x}, ${c.z}`);
    }
  }
});

test('a shield is not spent on a drift too small to matter', () => {
  assert.deepEqual(score([[0.2, 20], [0.05, 20, 1], [1, 0]], { shield: true }), []);
});

test('every power turns up, and two of the same are never out together', () => {
  const powers = new PowerUps(seeded(11)), car = new DriftCar(), got = new Set();
  for (let t = 0; t < 240; t += DT) {
    if (t % 5 < DT && powers.tokens[0]) car.place(powers.tokens[0].x, powers.tokens[0].z, 0);
    for (const e of powers.update(DT, car, { walls: room, roofs: [] })) if (e.type === 'pickup') { got.add(e.power); assert.ok(powers.has(e.power)); }
    assert.equal(new Set(powers.tokens.map(t => t.power)).size, powers.tokens.length);
  }
  assert.deepEqual([...got].sort(), Object.keys(POWERS).sort());
  powers.active.shield = 5; powers.use('shield'); assert.ok(!powers.has('shield'));
});

test('cones rain on open floor, smash for a rising streak, and clear up after', () => {
  const rain = new ConeRain(seeded(5)), car = new DriftCar(), count = { land: 0, smash: 0, pop: 0 };
  let streak = 0, most = 0;
  const run = (seconds, raining, chase) => {
    for (let t = 0; t < seconds; t += DT) {
      const o = chase && t % 0.5 < DT && rain.cones.find(o => o.landed); if (o) car.place(o.x, o.z, 0);
      for (const e of rain.update(DT, car, raining, { walls: room, roofs: [], ceiling: 2.4 })) { count[e.type]++; if (e.streak) assert.equal(e.streak, ++streak); }
      for (const o of rain.cones) assert.ok(Math.abs(o.x) < 1.5 && Math.abs(o.z) < 1.9 && o.y >= 0 && o.y <= 2.4);
      most = Math.max(most, rain.cones.length);
    }
  };
  run(12, true, true);
  assert.ok(count.smash > 8 && count.land > 12 && most <= RAIN.most, JSON.stringify(count));
  const left = rain.cones.length; run(1.5, false, false);
  assert.equal(rain.cones.length, 0); assert.ok(count.pop <= left);
});

test('ice slides further than dry floor, but the car stays drivable and inside the room', () => {
  const slide = ice => {
    const c = new DriftCar(); let most = 0;
    for (let t = 0; t < 4; t += DT) { c.update(DT, { throttle: 0.7, steer: t > 0.5 ? 0.5 : 0, ice }); most = Math.max(most, Math.abs(c.slip)); }
    return { most, speed: c.speed };
  };
  assert.ok(slide(true).most > slide(false).most * 1.4 && slide(true).speed > 1, JSON.stringify([slide(true), slide(false)]));
  const random = seeded(8), c = new DriftCar(); c.place(-0.6, 1, 0); let input = {};
  for (let t = 0; t < 60; t += DT) {
    if (random() < 0.05) input = { throttle: random(), steer: random() * 2 - 1, ice: true, nitro: random() < 0.5 };
    c.update(DT, input, room); assert.ok(Math.abs(c.x) < 1.6 && Math.abs(c.z) < 2);
  }
});

test('open floor stops at walls and ignores thin legs', () => {
  const square = loop(box(-1, -1, 2, 2)), leg = loop(box(0.5, -0.02, 0.04, 0.04));
  for (const walls of [square, [...square, ...leg]])
    openReach(0, 0, walls, 3).forEach((d, i, all) => {
      const a = i / all.length * Math.PI * 2, wall = 1 / Math.max(Math.abs(Math.sin(a)), Math.abs(Math.cos(a)));
      assert.ok(Math.abs(d - wall) < 0.12, `${d} vs ${wall} at ${i}`);
    });
  assert.ok(openReach(0, 0, [], 2).every(d => d === 2));
});

test('heat rises with each link and goes out when the drift ends', () => {
  const s = new DriftScore(), seen = [];
  for (const [seconds, deg] of [[0.8, 40], [0.8, -40], [0.8, 40], [1, 0]])
    for (let t = 0; t < seconds; t += DT) { s.update(DT, { slip: deg * Math.PI / 180, speed: 1.5, impact: 0 }); if (seen.at(-1) !== s.level) seen.push(s.level); }
  assert.deepEqual(seen, [0, 1, 2, 3, 0]);
});

test('a portal links a drift that is under way, and nothing else', () => {
  const s = new DriftScore(); assert.equal(s.link(), false);
  for (let t = 0; t < 1; t += DT) s.update(DT, { slip: 0.7, speed: 1.5, impact: 0 });
  const before = s.points; assert.equal(s.link(), true); assert.equal(s.level, 2); assert.ok(Math.abs(s.points - before * 2) <= 10);
  for (let i = 0; i < 9; i++) s.link(); assert.equal(s.links, 5);
});

const sides = room.slice(0, 4), inRoom = c => Math.abs(c.x) < 1.6 && Math.abs(c.z) < 2 && !(c.x > 0.52 && c.x < 0.88 && c.z > -0.48 && c.z < -0.12);

test('portals open on real walls, apart, facing in, with clear floor in front', () => {
  const random = seeded(12); let found = 0;
  for (let i = 0; i < 200; i++) {
    const car = { x: random() * 1.6 - 1.3, z: random() * 2.4 - 0.6, scale: i % 2 ? 1 : 0.45, yaw: 0 }; if (!inRoom(car)) continue;
    const pair = findPortals(car, { walls: room, sides }, undefined, false, random); if (!pair) continue;
    found++;
    assert.ok(Math.hypot(pair[0].x - pair[1].x, pair[0].z - pair[1].z) >= 0.9);
    for (const g of pair) {
      assert.ok(Math.abs(Math.max(Math.abs(g.x) - 1.55, Math.abs(g.z) - 1.95)) < 1e-6, 'on a wall');
      assert.ok(inRoom({ x: g.x + g.nx * 0.5, z: g.z + g.nz * 0.5 }), 'open floor in front');
    }
  }
  assert.ok(found > 120, `${found}`);
  const free = findPortals({ x: 0, z: 0, scale: 1, yaw: 0 }, { walls: [] }, { x: 0, z: 2, dx: 0, dz: -1 }, true, random);
  assert.ok(free && free.every(g => (0 - g.x) * g.nx + (2 - g.z) * g.nz > 0), 'free ones face the player');
});

test('what goes in one portal comes out of the other, without a jump and still sliding', () => {
  const random = seeded(21); let warps = 0;
  for (let run = 0; run < 60; run++) {
    const car = new DriftCar(), portals = new Portals(random), scale = [1, 0.7, 0.45][run % 3]; car.scale = scale; car.place(-0.6, 0.8, 0);
    const world = { walls: room, sides };
    for (let i = 0; i < 40 && !portals.gates; i++) portals.update(DT, car, true, world);
    const g = portals.gates?.[run % 2]; if (!g) continue;
    const slant = (random() - 0.5) * 0.9, yaw = Math.atan2(-g.nx, -g.nz) + slant;
    car.place(g.x + g.nx * 0.6, g.z + g.nz * 0.6, yaw); car.vx = -g.nx * 2.4; car.vz = -g.nz * 2.4;
    let before, done = false;
    for (let t = 0; t < 2 && !done; t += DT) {
      car.update(DT, { throttle: 1, nitro: run % 4 === 0 }, portals.transit ? [] : room);
      assert.ok(car.impact < 0.5, 'no crash on the way in');
      before = { x: car.x, z: car.z, slip: Math.atan2(car.vx, car.vz) - car.yaw };
      for (const e of portals.update(DT, car, true, world)) {
        if (e.type === 'in') {
          const ghost = portals.ghost(car), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
          assert.ok(Math.hypot(ghost.x - before.x, ghost.z - before.z) < 1e-9, 'the drawn car does not jump');
          assert.ok(Math.abs(wrap(Math.atan2(car.vx, car.vz) - car.yaw - before.slip)) < 1e-9, 'same slide angle');
          assert.ok((car.x - e.to.x) * e.to.nx + (car.z - e.to.z) * e.to.nz < 0, 'starts behind the exit');
          assert.ok(car.vx * e.to.nx + car.vz * e.to.nz > 1, 'and moves out');
        }
        if (e.type === 'out') { done = true; warps++; assert.ok(inRoom(car), `out at ${car.x}, ${car.z}`); }
      }
    }
    assert.ok(done, `run ${run} came out`);
  }
  assert.ok(warps > 45, `${warps} warps`);
});

test('wild driving with portals always open never leaves the room', () => {
  const random = seeded(33), car = new DriftCar(), portals = new Portals(random); car.place(-0.6, 1, 0);
  let input = {}, warps = 0;
  for (let t = 0; t < 240; t += DT) {
    if (random() < 0.04) input = { throttle: 0.4 + random() * 0.6, steer: random() * 2 - 1, nitro: random() < 0.3, ice: random() < 0.2 };
    if (t % 14 < DT) portals.clear();
    car.update(DT, input, portals.transit ? [] : room);
    for (const e of portals.update(DT, car, true, { walls: room, sides })) if (e.type === 'out') warps++;
    if (!portals.transit) assert.ok(inRoom(car), `at ${car.x}, ${car.z}`);
  }
  console.log(`# ${warps} accidental warps in 240 s`);
});

test('finding a spot stays quick in a detailed room scan', () => {
  const random = seeded(6), scan = [];
  for (const w of room) for (let i = 0; i < 400; i++) {
    const f = t => [w.ax + (w.bx - w.ax) * t, w.az + (w.bz - w.az) * t], [ax, az] = f(i / 400), [bx, bz] = f((i + 1) / 400);
    scan.push({ ax, az, bx, bz });
  }
  const start = performance.now();
  for (let i = 0; i < 100; i++) { findSpot({ x: -0.5, z: 0.5, scale: 1 }, { walls: scan }, random); openReach(-0.5, 0.5, scan, 2.4); findPortals({ x: -0.5, z: 0.5, scale: 1 }, { walls: scan, sides }, undefined, false, random); }
  const each = (performance.now() - start) / 100;
  assert.ok(each < 6, `${each.toFixed(2)} ms`);
  console.log(`# spot + reach: ${each.toFixed(2)} ms for ${scan.length} walls`);
});

test('the whole body picks things up, not just the centre', () => {
  const car = { x: 0, z: 0, yaw: Math.PI / 2, scale: 1 };
  assert.ok(touching(car, 0.28, 0, 0.09)); assert.ok(!touching(car, 0, 0.28, 0.09));
});

test('with boundaries off, the car has somewhere safe to return to', () => {
  const wall = (ax, az, bx, bz) => ({ ax, az, bx, bz });
  const walls = [wall(-2, 1, 0.5, 1), wall(1.5, 1, 2, 1), wall(-1, -1, -0.4, -1), wall(-0.4, -1, -0.4, -0.4), wall(-0.4, -0.4, -1, -0.4), wall(-1, -0.4, -1, -1)]; // a wall with a doorway, and a box
  const at = (x, z, yaw = 0) => ({ x, z, yaw, scale: 1 });
  let safe = null; const drive = (...spots) => { for (const s of spots) safe = safeSpot(safe, at(...s), walls); return [safe.x, safe.z]; };
  assert.deepEqual(drive([0, 0], [0, 0.5]), [0, 0.5]);
  assert.deepEqual(drive([0, 0.95]), [0, 0.5], 'nose through the wall');
  assert.deepEqual(drive([0, 1.4], [0, 2]), [0, 0.5], 'past the wall');
  assert.deepEqual(drive([0, 0.4]), [0, 0.4], 'back inside');
  assert.deepEqual(drive([-0.7, -0.7]), [0, 0.4], 'inside the box');
  assert.deepEqual(drive([1, 0.4], [1, 1.5], [0, 1.5]), [0, 1.5], 'out through the doorway is fine');
});
