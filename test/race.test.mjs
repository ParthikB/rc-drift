import test from 'node:test';
import assert from 'node:assert/strict';
import { ROAD, TRACKS, faults, fit, Ground, patch, tidy, Track } from '../app/track.js';
import { Race, medalFor } from '../app/race.js';
import { Places, pack, unpack } from '../app/places.js';
import { Ramp } from '../app/ramps.js';
import { gap, inside } from '../app/rules.js';

const rect = (x, z, w, d) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]].map(([ax, az], i, a) => ({ ax, az, bx: a[(i + 1) % 4][0], bz: a[(i + 1) % 4][1] }));
const room = [...rect(0, 0, 4, 3.4), ...rect(-0.9, -1.2, 1.7, 0.8)], circle = (r, n = 90, x = 0, z = 0) => Array.from({ length: n }, (_, i) => [x + r * Math.sin(i / n * 6.2832), z + r * Math.cos(i / n * 6.2832)]);
const ring = () => new Track(circle(1.2), 1, { start: false, boosts: [2] });
// A car moved along the track at a steady speed. side: metres off the middle.
function lap(race, { speed = 2, laps = 1, side = () => 0, back = false, dt = 1 / 60 } = {}) {
  const { track } = race, events = []; let s = race.dist;
  for (let i = 0; i < 60 * 60 && events.filter(e => e.type === 'lap').length < laps; i++) {
    s += (back ? -1 : 1) * speed * dt; const p = track.at(s), off = side(s), yaw = p.yaw + (back ? Math.PI : 0);
    events.push(...race.update(dt, { x: p.x + Math.cos(p.yaw) * off, z: p.z - Math.sin(p.yaw) * off, yaw, y: 0, scale: 1, speed, forward: speed, vx: Math.sin(yaw) * speed, vz: Math.cos(yaw) * speed, raised: false }));
    if (back && i > 200) break;
  }
  return events;
}

test('every ready-made track fits a room, clear of the walls and with drivable corners', () => {
  for (const id of Object.keys(TRACKS)) {
    const t = fit(id, room, { x: 0.3, z: 1 }, 0.7); assert.ok(t, id); assert.ok(t.length / t.scale > 6, id); assert.ok(t.scale <= 0.7 && t.scale >= ROAD.least);
    for (const [x, z] of t.points) assert.ok(Math.min(...room.map(w => gap(w, x, z))) > t.half * 0.85, `${id} touches a wall`);
    const ground = new Ground(room, { x: 0.3, z: 1 }).open((ROAD.half + ROAD.spare) * t.scale); assert.ok(!faults(t.points, ground, t.scale).some(Boolean), id); assert.ok(t.clear(room));
  }
});

test('a cupboard-sized room has no space for a track', () => assert.equal(fit('oval', rect(0, 0, 0.9, 0.9), { x: 0, z: 0 }, 0.7), null));

test('a drawn loop is joined and smoothed, and bad parts are marked', () => {
  const good = tidy(circle(1.1).slice(0, 86), [], 0.7); assert.ok(good.track && !good.faults.some(Boolean));
  assert.ok(tidy(circle(1.4, 90, 1), room, 0.7).faults.includes(2), 'through a wall'); assert.ok(tidy([[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1], [0, 0.05]], [], 0.7).short);
  const fixed = patch(circle(1.2), [[0, 1.2], [0.4, 1.5], [0.85, 0.85]]); assert.ok(fixed && fixed.length > 60 && fixed.some(([x, z]) => x === 0.4 && z === 1.5)); assert.equal(patch(circle(1.2), [[0, 0], [0.2, 0]]), null);
});

test('a clean lap sets the ghost, and only a faster one replaces it', () => {
  const race = new Race(ring()), L = race.track.length, first = lap(race).find(e => e.type === 'lap');
  assert.ok(first.clean && first.first && first.best); assert.ok(Math.abs(first.time - L / 2) < 0.03, `${first.time} for ${L / 2}`);
  const slow = lap(race, { speed: 1.5 }).find(e => e.type === 'lap'); assert.ok(slow.clean && !slow.best && slow.place === 1); assert.equal(race.best.time, first.time);
  const fast = lap(race, { speed: 2.5 }).find(e => e.type === 'lap'); assert.ok(fast.best && fast.gain > 0.5); assert.equal(race.laps.length, 3);
  const half = race.best.at(race.best.time / 2), want = race.track.at(L / 2); assert.ok(Math.hypot(half.x - want.x, half.z - want.z) < 0.05); assert.ok(Math.abs(race.best.timeAt(L / 2) - race.best.time / 2) < 0.03);
});

test('the gap says how far ahead or behind you are', () => {
  const race = new Race(ring()); lap(race); const { track } = race; let s = race.dist;
  for (let i = 0; i < 60; i++) { s += 2.4 / 60; const p = track.at(s); race.update(1 / 60, { x: p.x, z: p.z, yaw: p.yaw, y: 0, scale: 1, speed: 2.4, forward: 2.4, vx: Math.sin(p.yaw) * 2.4, vz: Math.cos(p.yaw) * 2.4 }); }
  assert.ok(race.gap < -0.15 && race.gap > -0.25, `${race.gap}`);
});

test('going off the road, cutting across or pausing means the lap does not count, but the next one does', () => {
  const off = new Race(ring()), e = lap(off, { side: s => s > 2 && s < 5 ? 0.42 : 0 }); assert.equal(e.find(x => x.type === 'lap').why, 'off'); assert.equal(off.best, null); assert.ok(lap(off).find(x => x.type === 'lap').clean);
  const brief = new Race(ring()); assert.ok(lap(brief, { side: s => s > 2 && s < 3 ? 0.42 : 0 }).find(x => x.type === 'lap').clean);
  const paused = new Race(ring()); lap(paused); assert.ok(paused.spoil('pause')); assert.equal(lap(paused).find(x => x.type === 'lap').clean, false);
  const cut = new Race(ring()), go = (from, to, n) => { let out = []; for (let i = 0; i <= n; i++) { const x = from[0] + (to[0] - from[0]) * i / n, z = from[1] + (to[1] - from[1]) * i / n; out = out.concat(cut.update(1 / 60, { x, z, yaw: 0, y: 0, scale: 1, speed: 2, forward: 2, vx: 0, vz: 0 })); } return out; };
  const at = s => { const p = cut.track.at(s); return [p.x, p.z]; }; go(at(-0.2), at(0.3), 20); go(at(0.3), at(1), 30); assert.ok(go(at(1), at(5), 120).some(x => x.why === 'cut' || x.why === 'off'));
});

test('driving backwards is noticed and never makes a lap', () => { const race = new Race(ring()), e = lap(race, { back: true }); assert.ok(e.some(x => x.type === 'wrong')); assert.ok(!e.some(x => x.type === 'lap')); });
test('the lights go red three times, then green, and a strip gives one push per pass', () => {
  const race = new Race(ring()), e = lap(race, { laps: 2 }); assert.deepEqual(e.filter(x => x.type === 'red' || x.type === 'green').map(x => x.type), ['red', 'red', 'red', 'green']); assert.equal(e.filter(x => x.type === 'boost').length, 2);
});
test('medals', () => assert.deepEqual([10, 13, 16, 30].map(t => medalFor(t, 10)), [0, 1, 2, 3]));

test('tracks come back in the same real spot, even if the headset starts from somewhere else', () => {
  const race = new Race(ring()); lap(race); const saved = JSON.parse(JSON.stringify(pack(race.track, race.laps, [new Ramp('kicker', 1, 0.5, 0.3, 0.7)], { x: 1, z: -2, yaw: 0.8 })));
  const same = unpack(saved, { x: 1, z: -2, yaw: 0.8 }), a = race.track.points[20], b = same.track.points[20]; assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.002); assert.ok(Math.hypot(same.ramps[0].x - 1, same.ramps[0].z - 0.5) < 0.002); assert.deepEqual(same.track.boosts, [2]);
  const turned = unpack(saved, { x: 0, z: 0, yaw: 0 }), g = turned.laps[0].at(1), want = turned.track.near(g.x, g.z); assert.ok(want.away < 0.03, 'the ghost still follows its road'); assert.ok(Math.abs(Math.sin(g.yaw - turned.track.at(want.s).yaw)) < 0.06);
});

test('only the last three rooms are kept, and unsaved ones are not written', () => {
  const kept = {}, store = { getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } }, p = new Places(store); p.add('preview');
  assert.deepEqual(['a', 'b', 'c', 'd'].flatMap(id => p.add(id)), ['a']); p.add('-now'); const again = new Places(store); assert.deepEqual(again.list.map(x => x.id), ['preview', 'c', 'd']); assert.deepEqual(new Places({ getItem: () => '{bad', setItem() {} }).list, []);
});

test('someone sitting on the bed gets a track on the floor, not on the bed', () => {
  const floor = [[-2.4, -2], [2.4, -2], [2.4, 2], [-2.4, 2]], bed = [[-2.2, -2], [-0.6, -2], [-0.6, 0], [-2.2, 0]], walls = [...rect(0, 0, 4.8, 4), ...rect(-1.4, -1, 1.6, 2)], real = { floors: [floor], blocks: [bed] };
  const t = fit('tour', walls, { x: -1.4, z: -1 }, 0.7, real); assert.ok(t.scale === 0.7 && t.length > 7); assert.ok(t.points.every(([x, z]) => !inside(bed, x, z) && inside(floor, x, z)));
  assert.ok(t.clear(walls, real)); const onBed = new Track(circle(0.5, 60, -1.4, -1), 0.4, { start: false }); assert.ok(onBed.clear(walls) && !onBed.clear(walls, real));
});

test('a gap in the scanned walls does not let the track out of the room', () => {
  const floor = [[-2, -1.8], [2, -1.8], [2, 1.8], [-2, 1.8]], walls = rect(0, 0, 4, 3.6).filter((_, i) => i !== 1);
  for (const id of ['oval', 'hairpins', 'tour']) assert.ok(fit(id, walls, { x: 1, z: 0 }, 0.7, { floors: [floor] }).points.every(([x, z]) => inside(floor, x, z)), id);
});

test('a track is always in the room you are standing in, however poor the scan', () => {
  const box = (x, z, w, d) => rect(x, z, w, d).map(q => [q.ax, q.az]), mine = box(0, 0, 4, 3.6), next = box(5, 0, 5.4, 5), W = rect(0, 0, 4, 3.6), N = rect(5, 0, 5.4, 5), all = box(0, 0, 3.96, 3.56);
  for (const [why, sides, floors, blocks] of [['only next door has a floor', [...W, ...N], [next], []], ['both have floors', [...W, ...N], [next, mine], []], ['a wall is missing', W.slice(1), [], []], ['the room itself came as an object', W, [], [all]], ['and with a floor', W, [mine], [all]]])
    for (const player of [{ x: 0.4, z: 0.3 }, { x: 1.95, z: 1 }]) {
      const t = fit('tour', [...sides, ...blocks.flatMap(b => b.map(([ax, az], i) => ({ ax, az, bx: b[(i + 1) % 4][0], bz: b[(i + 1) % 4][1] })))], player, 0.7, { player, floors, sides, blocks });
      assert.ok(t, why); assert.ok(t.points.every(([x, z]) => inside(mine, x, z)), why); assert.ok(t.within({ player, floors, sides })); assert.ok(!t.within({ player: { x: 5, z: 0 }, floors: [mine, next], sides: [...W, ...N] }), 'not from next door');
    }
});
