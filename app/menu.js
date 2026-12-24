import { TINTS, TINT_NAMES } from './light.js';

// Layout and drawing of the Options panel, in canvas pixels.

export const MENU_W = 1100, MENU_H = 1232;
const LEFT = 60, CONTROLS = 330, RIGHT = 1040, TOP = 190, PITCH = 92, TALL = 82, GAP = 16;

// state: { paints, paint, size, height, scanned, bounds, powersOn, policeOn, musicOn, tint, level, sure, total, best }
export function menuItems({ paints, paint, size, scanned, bounds, powersOn, policeOn, musicOn, tint, level, sure }) {
  const row = (line, cells) => {
    const w = (RIGHT - CONTROLS - GAP * (cells.length - 1)) / cells.length;
    return cells.map((c, i) => ({ ...c, x: CONTROLS + i * (w + GAP), y: TOP + line * PITCH, w, h: TALL }));
  };
  return [
    ...row(0, [{ id: 'move', label: 'Move it' }]),
    ...row(1, paints.map((p, i) => ({ id: `paint${i}`, swatch: p, on: i === paint }))),
    ...row(2, ['Large', 'Medium', 'Small'].map((label, i) => ({ id: `size${i}`, label, on: i === size }))),
    ...row(3, [{ id: 'lower', label: 'Lower' }, { id: null }, { id: 'raise', label: 'Raise' }]).filter(c => c.id),
    ...row(4, [{ id: 'cones', label: 'Add' }, { id: 'clear', label: 'Clear' }]),
    ...row(5, [{ id: 'kicker', label: 'Kicker' }, { id: 'table', label: 'Tabletop' }, { id: 'flat', label: 'Clear' }]),
    ...row(6, [{ id: 'scan', label: scanned ? 'Rescan' : 'Scan room' }, { id: 'bounds', label: `Boundaries ${bounds ? 'on' : 'off'}`, on: bounds }]),
    { id: 'light', label: 'Set light', x: CONTROLS, y: TOP + 7 * PITCH, w: 326, h: TALL },
    ...TINTS.map((c, i) => ({ id: `tint${i}`, name: TINT_NAMES[i], swatch: { base: c, stripe: c }, on: i === tint, x: CONTROLS + 342 + i * 128, y: TOP + 7 * PITCH, w: 112, h: TALL })),
    ...row(8, ['Dim', 'Normal', 'Bright'].map((label, i) => ({ id: `level${i}`, label, on: i === level }))),
    ...row(9, [{ id: 'powers', label: `Powers ${powersOn ? 'on' : 'off'}`, on: powersOn }, { id: 'police', label: `Police ${policeOn ? 'on' : 'off'}`, on: policeOn }, { id: 'music', label: `Music ${musicOn ? 'on' : 'off'}`, on: musicOn }]),
    { id: 'reset', label: sure ? 'Really reset?' : 'Reset score', warn: sure, x: LEFT, y: TOP + 10 * PITCH, w: 310, h: TALL },
    { id: 'close', label: 'Close', x: LEFT + 310 + GAP, y: TOP + 10 * PITCH, w: RIGHT - LEFT - 310 - GAP, h: TALL },
  ];
}

export const itemAt = (items, x, y) => items.find(i => x >= i.x && x <= i.x + i.w && y >= i.y && y <= i.y + i.h) ?? null;

export function cm(metres) {
  const text = (metres * 100).toFixed(1).replace(/^-0\.0$/, '0.0');
  return `${text > 0 ? '+' : ''}${text} cm`;
}

export function drawMenu(g, w, h, font, state, hover, note) {
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.fillStyle = 'rgba(14,16,20,.92)'; g.beginPath(); g.roundRect(0, 0, w, h, 44); g.fill();
  g.fillStyle = '#fff'; g.font = `700 58px ${font}`; g.fillText('Options', LEFT, 96);
  g.fillStyle = '#ffcf5c'; g.font = `500 32px ${font}`; g.fillText(note, LEFT, 148);
  g.textAlign = 'right'; g.fillStyle = '#eef1f5'; g.font = `600 34px ${font}`;
  g.fillText(`Score ${state.total.toLocaleString('en-US')}   Best drift ${state.best.toLocaleString('en-US')}`, RIGHT, 92); g.textAlign = 'left';
  const middle = line => TOP + line * PITCH + TALL / 2;
  g.textBaseline = 'middle';
  ['Car', 'Paint', 'Size', 'Height', 'Cones', 'Ramps', 'Room', 'Light', 'Brightness', 'Game'].forEach((label, i) => {
    g.fillStyle = '#eef1f5'; g.font = `600 38px ${font}`; g.fillText(label, LEFT, middle(i));
  });
  g.textAlign = 'center'; g.font = `700 40px ${font}`; g.fillText(cm(state.height), (CONTROLS + RIGHT) / 2, middle(3));
  for (const b of menuItems(state)) {
    const over = b.id === hover;
    g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 16);
    if (b.swatch) {
      g.fillStyle = b.swatch.base; g.fill();
      g.save(); g.clip(); g.fillStyle = b.swatch.stripe; g.beginPath();
      g.moveTo(b.x + b.w * 0.55, b.y); g.lineTo(b.x + b.w * 0.8, b.y); g.lineTo(b.x + b.w * 0.45, b.y + b.h); g.lineTo(b.x + b.w * 0.2, b.y + b.h); g.fill();
      g.restore(); g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 16);
    } else { g.fillStyle = b.warn ? '#d8322b' : b.on ? '#35e0ff' : over ? '#46505f' : '#2b313b'; g.fill(); }
    if (b.swatch) { g.lineWidth = 3; g.strokeStyle = '#6b7583'; g.stroke(); }
    if (over || (b.on && b.swatch)) { g.lineWidth = 7; g.strokeStyle = over ? '#fff' : '#35e0ff'; g.stroke(); }
    if (b.label) { g.fillStyle = b.on ? '#0d1014' : '#fff'; g.font = `600 38px ${font}`; g.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 2); }
  }
}
