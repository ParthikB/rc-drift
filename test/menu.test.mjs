import test from 'node:test';
import assert from 'node:assert/strict';
import { MENU_H, MENU_W, cm, itemAt, menuItems, nextItem } from '../app/menu.js';

const items = menuItems({ paints: [{}, {}, {}, {}, {}], paint: 2, size: 1, height: 0, scanned: true, bounds: true, powersOn: true, policeOn: true, musicOn: false, tint: 0, level: 1 });

const race = { ready: ['oval', 'eight', 'hairpins', 'tour'].map(id => ({ id, name: id, best: 9.1, medal: 1 })), own: [{ id: 'own0', best: 8, medal: 0 }, null, null], ghosts: 1, sure: false };
const racePage = on => menuItems({ page: 'race', race: { ...race, on } });

test('the Race page fits too, while racing and not', () => {
  for (const on of [null, 'oval', 'own0']) { const list = racePage(on); for (const a of list) { assert.ok(a.x >= 0 && a.x + a.w <= MENU_W && a.y + a.h <= MENU_H && a.h > 80, a.id); for (const b of list) if (a !== b) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} over ${b.id}`); } }
  const ids = on => racePage(on).map(i => i.id);
  assert.ok(!ids(null).includes('stop')); assert.ok(ids('oval').includes('refit') && !ids('oval').includes('forget')); assert.ok(ids('own0').includes('forget') && ids('own0').includes('redraw'));
});

test('buttons fit the panel, never overlap, and are big enough to point at', () => {
  for (const a of items) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= MENU_W && a.y + a.h <= MENU_H && a.w > 80 && a.h > 80, a.id);
    for (const b of items) if (a !== b) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} over ${b.id}`);
  }
});

test('pointing finds the right button', () => {
  for (const a of items) assert.equal(itemAt(items, a.x + a.w / 2, a.y + a.h / 2).id, a.id);
  assert.equal(itemAt(items, 5, 5), null);
});

test('shows the current choices and height', () => {
  assert.deepEqual(items.filter(i => i.on).map(i => i.id), ['paint2', 'size1', 'bounds', 'tint0', 'level1', 'powers', 'police', 'race']);
  assert.deepEqual([0, -0.0001, 0.015, -0.02].map(cm), ['0.0 cm', '0.0 cm', '+1.5 cm', '-2.0 cm']);
});

test('a gamepad can reach every button on every page, and never gets stuck', () => {
  for (const list of [items, racePage(null), racePage('oval'), racePage('own0')]) for (const from of list) {
    const seen = new Set([from.id]), queue = [from.id]; while (queue.length) { const id = queue.pop(); for (const way of ['up', 'down', 'left', 'right']) { const to = nextItem(list, id, way); assert.ok(list.some(i => i.id === to)); if (!seen.has(to)) { seen.add(to); queue.push(to); } } }
    assert.equal(seen.size, list.length, `from ${from.id}`);
  }
  assert.equal(nextItem(items, 'size0', 'right'), 'size1'); assert.equal(nextItem(items, 'size0', 'left'), 'size0'); assert.equal(nextItem(items, 'gone', 'down'), items[0].id);
});
