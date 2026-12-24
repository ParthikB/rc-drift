import test from 'node:test';
import assert from 'node:assert/strict';
import { MENU_H, MENU_W, cm, itemAt, menuItems } from '../app/menu.js';

const items = menuItems({ paints: [{}, {}, {}, {}, {}], paint: 2, size: 1, height: 0, scanned: true, bounds: true, powersOn: true, policeOn: true, musicOn: false, tint: 0, level: 1 });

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
  assert.deepEqual(items.filter(i => i.on).map(i => i.id), ['paint2', 'size1', 'bounds', 'tint0', 'level1', 'powers', 'police']);
  assert.deepEqual([0, -0.0001, 0.015, -0.02].map(cm), ['0.0 cm', '0.0 cm', '+1.5 cm', '-2.0 cm']);
});
