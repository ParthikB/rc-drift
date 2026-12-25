import * as THREE from 'three';
import { DriftCar } from './physics.js';
import { PAINTS, createCar, createCone } from './car.js';
import { SkidMarks, Smoke, Sound } from './effects.js';
import { Room } from './room.js';
import { Pad, blend } from './gamepad.js';
import { HELI, Helicopter } from './helicopter.js';
import { HelicopterFX } from './helifx.js';
import { Course, MOST, Ramp } from './ramps.js';
import { RampFX } from './rampfx.js';
import { MEDALS, Race, clockText } from './race.js';
import { Places, outOf, pack, unpack } from './places.js';
import { TRACKS, Track, fit, patch, roomAround, tidy } from './track.js';
import { TrackFX } from './trackfx.js';
import { AirTime, ConeRain, DriftScore, Portals, PowerUps, POWERS, RAIN, safeSpot } from './rules.js';
import { PowerFX } from './powerfx.js';
import { DriftFX, HEAT } from './driftfx.js';
import { PortalFX } from './portalfx.js';
import { CHASE, Chase, fitScale } from './police.js';
import { PoliceFX } from './policefx.js';
import { KeepAlive } from './keepalive.js';
import { findLamp } from './light.js';
import { RoomLight } from './roomlight.js';
import { MENU_H, MENU_W, drawMenu, itemAt, menuItems, nextItem } from './menu.js';

const $ = id => document.getElementById(id);
const clamp = THREE.MathUtils.clamp;
const SIZES = [1, 0.7, 0.45];
const MAX_CONES = 12;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFramebufferScaleFactor(1.2);
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.03, 40);

// Everything on the floor lives in `world`, which sits at the real floor's height.
const world = new THREE.Group(); scene.add(world);
const light = new RoomLight(renderer, scene, world);

const car = new DriftCar(), model = createCar();
const skids = new SkidMarks(), smoke = new Smoke(), sound = new Sound(), room = new Room();
world.add(model.root, skids.mesh, smoke.mesh, room.outline);
scene.add(room.occluders);
const drift = new DriftScore(), powers = new PowerUps(), rain = new ConeRain(), portals = new Portals(), fx = new PowerFX(sound, model);
model.tilt.add(fx.flames);
const heatFX = new DriftFX(fx, model), portalFX = new PortalFX(fx, model);
world.add(fx.group, heatFX.group, portalFX.group);
const chase = new Chase(), policeFX = new PoliceFX(sound); world.add(policeFX.group);
const heli = new Helicopter(), heliFX = new HelicopterFX(sound); world.add(heliFX.group);

const course = new Course(), NO_RAMPS = new Course(), rampFX = new RampFX(), air = new AirTime(), below = { h: 0, gx: 0, gz: 0 }; world.add(rampFX.group);
const trackFX = new TrackFX(); world.add(trackFX.group);
const cones = [];
const ring = new THREE.Group(); world.add(ring);
{
  const m = new THREE.MeshBasicMaterial({ color: '#35e0ff', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  ring.add(new THREE.Mesh(new THREE.RingGeometry(0.27, 0.285, 48).rotateX(-Math.PI / 2), m));
  const arrow = new THREE.Mesh(new THREE.CircleGeometry(0.04, 3).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2), m);
  arrow.position.z = 0.34; ring.add(arrow); ring.position.y = 0.004;
}
const ray = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
  new THREE.LineBasicMaterial({ color: '#35e0ff', transparent: true, opacity: 0.6 }));
ray.frustumCulled = false; scene.add(ray);

// ---------- Height ----------
// The headset's floor can sit a little above or below the real one, so the player can correct it.
const MAX_LIFT = 0.5, LIFT_STEP = 0.005, LIFT_SPEED = 0.04;
const lift = { y: 0 };
try { lift.y = clamp(+localStorage.getItem('rc-drift-height') || 0, -MAX_LIFT, MAX_LIFT); } catch { /* private mode */ }
const groundY = () => room.floorY + (renderer.xr.isPresenting ? lift.y : 0);
const grid = new THREE.GridHelper(1.2, 12, '#35e0ff', '#35e0ff');
grid.material.transparent = true; grid.material.opacity = 0.55; grid.material.depthWrite = false;
grid.visible = false; world.add(grid);

const changeLift = by => { lift.y = clamp(lift.y + by, -MAX_LIFT, MAX_LIFT); };
const saveLift = () => { try { localStorage.setItem('rc-drift-height', lift.y.toFixed(4)); } catch { /* private mode */ } };

// ---------- Text in the room ----------
function textPanel(w, h, metres, draw) {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(metres, metres * h / w),
    new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false, depthTest: false }));
  mesh.renderOrder = 20; mesh.visible = false; scene.add(mesh);
  let last;
  return { mesh, show(...args) {
    const key = JSON.stringify(args); if (key === last) return; last = key;
    const g = canvas.getContext('2d'); g.clearRect(0, 0, w, h); draw(g, w, h, ...args); map.needsUpdate = true;
  } };
}
const FONT = '"Avenir Next", Roboto, "Helvetica Neue", Arial, sans-serif';
const help = textPanel(1100, 520, 0.85, (g, w, h, title, note, padded = false) => {
  g.fillStyle = 'rgba(14,16,20,.88)'; g.beginPath(); g.roundRect(0, 0, w, h, 44); g.fill();
  g.fillStyle = '#fff'; g.font = `700 58px ${FONT}`; g.fillText(title, 60, 100);
  g.fillStyle = '#ffcf5c'; g.font = `500 34px ${FONT}`; g.fillText(note, 60, 156);
  const rows = padded ? [['Right trigger', 'Throttle'], ['Left trigger', 'Brake, then reverse'], ['Left stick', 'Steer'], ['A', 'Handbrake, or choose'], ['Y', 'Escape police, or restart your lap'], ['Start', 'Options']] : [['Right trigger', 'Throttle'], ['Left trigger', 'Brake, then reverse'], ['Either stick', 'Steer'],
    ['Right grip', 'Handbrake'], ['Left grip', 'Escape police, or restart your lap'], ['A, B, X or Y', 'Options']];
  rows.forEach(([key, does], i) => {
    const y = 222 + i * 51;
    g.fillStyle = '#35e0ff'; g.font = `700 36px ${FONT}`; g.fillText(key, 60, y);
    g.fillStyle = '#eef1f5'; g.font = `500 36px ${FONT}`; g.fillText(does, 430, y);
  });
});
const menu = textPanel(MENU_W, MENU_H, 0.8, (g, w, h, state, hover, note) => drawMenu(g, w, h, FONT, state, hover, note));
const cursor = new THREE.Mesh(new THREE.SphereGeometry(0.006, 16, 12), new THREE.MeshBasicMaterial({ color: '#fff', depthTest: false, transparent: true }));
cursor.renderOrder = 21; cursor.visible = false; scene.add(cursor);
const scoreTag = textPanel(640, 200, 0.42, (g, w, h, main, sub, color = '#ffcf5c', fill = '#fff') => {
  g.textAlign = 'center'; g.lineJoin = 'round';
  g.font = `italic 800 110px ${FONT}`; g.lineWidth = 16; g.strokeStyle = 'rgba(10,12,16,.85)';
  g.fillStyle = fill;
  const fit = Math.min(1, (w - 20) / g.measureText(main).width); // long names shrink to fit
  g.save(); g.translate(w / 2, 105); g.scale(fit, fit); g.strokeText(main, 0, 0); g.fillText(main, 0, 0); g.restore();
  g.font = `700 46px ${FONT}`; g.lineWidth = 12; g.fillStyle = color; const small = Math.min(1, (w - 16) / g.measureText(sub).width);
  g.save(); g.translate(w / 2, 172); g.scale(small, small); g.strokeText(sub, 0, 0); g.fillText(sub, 0, 0); g.restore();
});
const totalTag = textPanel(520, 110, 0.27, (g, w, h, text) => {
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `800 62px ${FONT}`;
  const wide = Math.min(w, g.measureText(text).width + 64);
  g.fillStyle = 'rgba(14,16,20,.78)'; g.beginPath(); g.roundRect((w - wide) / 2, 10, wide, h - 20, 45); g.fill();
  g.fillStyle = '#fff'; g.fillText(text, w / 2, h / 2 + 3);
});

// During a chase: the pot, and how close you are to getting away or getting caught.
const chaseTag = textPanel(640, 220, 0.36, (g, w, h, pot, stars, escape, caught, ready, lit) => {
  g.fillStyle = 'rgba(14,16,20,.84)'; g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 34); g.fill();
  if (caught > 0) { g.lineWidth = 8; g.strokeStyle = `rgba(255,59,48,${0.35 + caught * 0.65})`; g.stroke(); }
  g.textBaseline = 'middle'; g.fillStyle = '#ffcf5c'; g.font = `700 36px ${FONT}`; g.fillText('POT', 36, 54);
  g.fillStyle = '#fff'; g.font = `800 60px ${FONT}`; g.fillText(pot, 122, 54);
  const after = 122 + g.measureText(pot).width + 14; g.fillStyle = '#ffcf5c'; g.font = `800 38px ${FONT}`; if (stars > 1) g.fillText(`×${stars}`, after, 56);
  for (let i = 0; i < CHASE.most; i++) {
    g.beginPath(); for (let p = 0; p < 10; p++) { const a = p * Math.PI / 5, r = p % 2 ? 7.5 : 17; g.lineTo(w - 192 + i * 38 + Math.sin(a) * r, 54 - Math.cos(a) * r); }
    g.closePath(); g.fillStyle = i < stars ? '#ffd23e' : 'rgba(255,255,255,.2)'; g.fill();
  }
  const bar = (y, label, k, color) => {
    g.fillStyle = '#eef1f5'; g.font = `700 30px ${FONT}`; g.fillText(label, 36, y);
    g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.roundRect(182, y - 13, w - 218, 26, 13); g.fill();
    if (k > 0) { g.fillStyle = color; g.beginPath(); g.roundRect(182, y - 13, Math.max(26, (w - 218) * k), 26, 13); g.fill(); }
  };
  bar(120, lit && !ready ? 'SLOWED' : 'ESCAPE', escape, ready ? '#7dff9a' : lit ? '#ffb03e' : '#35d06a'); bar(174, 'CAUGHT', caught, '#ff3b30');
});

// While racing: the lap you're on, and how far you are from your ghost.
const raceTag = textPanel(640, 210, 0.36, (g, w, h, time, gap, best, medal, note) => {
  g.fillStyle = 'rgba(14,16,20,.84)'; g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 34); g.fill(); g.textBaseline = 'middle';
  g.fillStyle = '#fff'; g.font = `800 92px ${FONT}`; g.fillText(time, 36, 78);
  g.textAlign = 'right'; if (gap) { g.fillStyle = gap[0] === '+' ? '#ff8a7d' : '#7dff9a'; g.font = `800 72px ${FONT}`; g.fillText(gap, w - 36, 78); }
  g.textAlign = 'left'; g.font = `700 36px ${FONT}`; g.fillStyle = note ? '#ffb03e' : '#c4cbd6'; g.fillText(note || (best ? `BEST ${best}` : 'FIRST LAP SETS YOUR GHOST'), 36, 164);
  if (best && MEDALS[medal]) { g.beginPath(); g.arc(w - 58, 162, 22, 0, 7); g.fillStyle = MEDALS[medal].color; g.fill(); }
});

// ---------- Score ----------
const load = (key, other) => { try { return localStorage.getItem(key) ?? other; } catch { return other; } };
const save = (key, value) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };
const score = { total: +load('rc-drift-total', 0) || 0, best: +load('rc-drift-best', 0) || 0, shown: 0, hold: 0, lock: 0, redraw: 0, level: 0 };
score.shown = score.total;
let powersOn = load('rc-drift-powerups', '1') === '1';
let policeOn = load('rc-drift-police', '1') === '1';
sound.music.on = load('rc-drift-music', '1') === '1';

// Boundaries: whether walls and furniture stop the car. The computer preview always has them.
let bounds = load('rc-drift-boundaries', '1') === '1', safe = null;
const solid = () => bounds || !renderer.xr.isPresenting;
function setBounds(on) {
  bounds = on; save('rc-drift-boundaries', on ? 1 : 0); ar.tipLeft = 0;
  // Don't trap a car that is inside the sofa or past a wall.
  if (on && safe && ar.placed && !portals.transit && safeSpot(safe, car, room.walls) === safe) {
    stand(safe.x, safe.z, safe.yaw); liftTrails(); tell("The car was past a boundary, so it's back inside.");
  }
  safe = null;
}

// ---------- Room light ----------
const choice = (key, other) => { const v = +load(key, other); return v === 0 || v === 1 || v === 2 ? v : other; };
light.tint = choice('rc-drift-tint', 1); light.level = choice('rc-drift-brightness', 1);
const pin = { anchor: null, turn: 0 }; // an anchor holds the lamp to its real spot, even between visits
function chooseLight() { Object.assign(ar, { mode: 'light', helpPlaced: false, before: light.lamp }); }
function leaveLight(keep) {
  if (!keep) light.lamp = ar.before;
  ar.mode = ar.placed ? 'driving' : 'placing'; ar.waitRelease = true; ar.helpPlaced = false;
}
function pinLamp(session, frame, space) {
  const turn = ++pin.turn, { x, y, z } = light.lamp; pin.anchor = null;
  if (!frame.createAnchor) return;
  (async () => {
    const anchor = await frame.createAnchor(new XRRigidTransform({ x, y: y + world.position.y, z }), space);
    if (turn !== pin.turn) return anchor.delete();
    pin.anchor = anchor;
    const id = await anchor.requestPersistentHandle?.(); if (!id || turn !== pin.turn) return;
    const old = load('rc-drift-lamp', ''); save('rc-drift-lamp', id);
    if (old && old !== id) await session.deletePersistentAnchor?.(old);
  })().catch(() => { /* it still works until the headset moves its starting point */ });
}
function recallLamp(session) {
  const turn = ++pin.turn, id = load('rc-drift-lamp', ''); pin.anchor = null; light.lamp = light.at = null;
  if (id) session.restorePersistentAnchor?.(id).then(a => { if (turn === pin.turn) pin.anchor = a; }, () => { /* another room */ });
}
function followLamp(frame, space) {
  let p = null;
  try { p = pin.anchor && frame.getPose(pin.anchor.anchorSpace, space)?.transform.position; }
  catch { pin.anchor = null; } // a new room scan can delete it. The light stays where it was.
  if (p && Math.hypot(p.x - head.position.x, p.z - head.position.z) < 12) light.lamp = { x: p.x, y: Math.max(0.4, p.y - world.position.y), z: p.z };
}

// Big text over the car. A locked message isn't replaced by the running drift points.
function announce(main, sub, { color, fill, hold = 1.6, lock = 0 } = {}) { scoreTag.show(main, sub, color, fill); score.hold = hold; score.lock = lock; }

const addPoints = n => { score.total += n; save('rc-drift-total', score.total); };
const earn = n => { const kept = chase.bank(n); if (kept) addPoints(kept); }; // during a chase it goes in the pot instead
// In whatever you're holding: a pad in use, or both Touch controllers.
const buzzBoth = (power, ms) => { if (pad.using && pad.found) pad.rumble(power, ms); else if (ar.pads) for (const p of Object.values(ar.pads)) buzz(p, power, ms); };

// Put the car somewhere: on top, if there's a ramp there.
function stand(x, z, yaw) {
  car.place(x, z, yaw); const g = course.surface(x, z, Infinity, below); if (!g.h) return;
  car.pitch = g.gx * Math.sin(yaw) + g.gz * Math.cos(yaw); car.roll = g.gx * Math.cos(yaw) - g.gz * Math.sin(yaw); car.y = g.h / car.scale;
}
// The room as everything on the floor sees it: ramps are solid blocks.
const field = () => ({ walls: course.asBlocks(room.walls), sides: room.sides, roofs: course.roofs(room.roofs), ceiling: room.ceiling });
function updateAir(dt, over) {
  if (car.landing?.time > 0.15) {
    const hard = clamp(car.landing.drop / 1.8, 0.2, 1); sound.land(hard); buzzBoth(0.3 + hard * 0.6, 90); jumping = false;
    if (!car.raised) for (let i = 0; i < 8; i++) { const a = Math.random() * 6.283; smoke.emit(car.x, car.z, Math.sin(a) * 4 * hard, Math.cos(a) * 4 * hard, 0.7 * hard, car.scale); }
  } else if (car.flight > 0.12 && !jumping) { jumping = true; sound.jump(clamp(car.speed / 2.5, 0.4, 1)); } else if (!car.flight) jumping = false;
  const e = air.update(dt, car, over); if (e?.type !== 'air') return;
  if (e.drift) drift.link();
  const points = e.points * (powers.has('double') ? 2 : 1); earn(points); fx.burst(car.x, car.z, e.drift ? '#7dff9a' : '#35e0ff', 0.5 * car.scale + 0.3, e.drift ? 34 : 16);
  if (e.over) sound.chime([784, 1047, 1319, 1568]);
  announce(`AIR ${e.time.toFixed(1)} s`, `+${points.toLocaleString('en-US')}${e.over ? '  JUMPED THE POLICE' : e.drift ? '  DRIFT LANDING' : ''}`, { color: e.drift || e.over ? '#7dff9a' : '#8fe6ff', hold: 1.6, lock: 0.9 });
}
let jumping = false;

function updateScore(dt) {
  score.hold -= dt; score.lock -= dt; score.redraw -= dt;
  const double = powers.has('double'), color = HEAT[drift.links] ?? undefined, fill = double ? '#ffd23e' : '#fff';
  const e = drift.update(dt, car, { double, shield: powers.has('shield'), flying: car.flight > 0.08 }), n = e?.points?.toLocaleString('en-US');
  if (e?.type === 'drift' && score.lock <= 0 && score.redraw <= 0) {
    announce(n, `${e.angle}°${e.links > 1 ? `  LINKED ×${e.links}` : '  DRIFT'}${double ? '  PAYS ×2' : ''}`, { color, fill, hold: 1 }); score.redraw = 0.07;
  } else if (e?.type === 'bank') {
    earn(e.points); if (double) fx.payout(car, e.points);
    sound.music.bank(e.links); if (e.links > 1) fx.burst(car.x, car.z, HEAT[e.links], 0.5 + e.links * 0.2, e.links * 9);
    const record = e.points > score.best;
    if (record) { score.best = e.points; save('rc-drift-best', score.best); if (e.points >= 500) sound.chime([1047, 1319, 1568, 2093]); }
    announce(`+${n}`, chase.taking ? `IN THE POT${chase.pays > 1 ? `  ×${chase.pays}` : ''}` : record ? 'BEST DRIFT YET' : e.links > 1 ? `LINKED ×${e.links}` : 'BANKED', { color, fill, hold: 1.8 });
  } else if (e?.type === 'crash') {
    announce('CRASH', `LOST ${n}`, { color: '#ff7a6b', hold: 1.8, lock: 0.8 }); sound.music.crash();
    for (let i = 0; i < 14; i++) smoke.emit(car.x, car.z, Math.random() * 6 - 3, Math.random() * 6 - 3, 1, 1.2 * car.scale); // the fire goes out
  }
  else if (e?.type === 'saved') { powers.use('shield'); fx.saved(car); announce('SAVED!', `SHIELD KEPT YOUR ${n}`, { color: '#d3b0ff', hold: 1.8, lock: 1 }); buzzBoth(1, 220); }
  if (drift.level > score.level && drift.level > 1) { heatFX.levelUp(car, drift.level); sound.levelUp(drift.level); buzzBoth(0.3 + drift.level * 0.13, 70); }
  score.level = drift.level;
  // The total rolls up to its new value.
  if (score.shown !== score.total) {
    const step = Math.max(10, Math.ceil(Math.abs(score.total - score.shown) * dt * 5 / 10) * 10);
    score.shown = score.shown < score.total ? Math.min(score.total, score.shown + step) : score.total;
  }
  totalTag.show(score.shown.toLocaleString('en-US'));
}
function resetScore() { score.total = score.shown = 0; save('rc-drift-total', 0); drift.reset(); score.hold = 0; }

function updatePowers(dt) {
  if (!powersOn || run) return; // a race is won by driving
  for (const e of powers.update(dt, car, field())) {
    if (e.type === 'end') { fx.end(e.power, car); continue; }
    const { name, does, color } = POWERS[e.power];
    fx.pickup(e, room.walls); announce(name, does, { color, hold: 1.4, lock: 1.1 }); buzzBoth(0.8, 160);
  }
  for (const e of rain.update(dt, car, powers.has('rain'), field(), powers.home ?? undefined)) {
    fx.cone(e, car, powers.has('double'));
    if (e.type === 'smash') { earn(RAIN.points * (powers.has('double') ? 2 : 1)); buzzBoth(0.5, 50); }
  }
}
function updatePortals(dt, playing) {
  // A car that is halfway through always finishes, even if the menu opens.
  if (!playing && !portals.transit) return;
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(head.quaternion);
  for (const e of portals.update(dt, car, powersOn && powers.has('portals'), field(), { x: head.position.x, z: head.position.z, dx: f.x, dz: f.z })) {
    if (e.type === 'open') { portalFX.opened(portals.gates); sound.portalOpen(); }
    if (e.type === 'close') sound.powerDown();
    if (e.type === 'out') { portalFX.out(e); buzzBoth(0.7, 90); }
    if (e.type !== 'in') continue;
    portalFX.through(e); sound.warp(); buzzBoth(1, 130); liftTrails();
    const linked = drift.link();
    announce('WARP!', linked ? `LINKED ×${drift.links}` : 'DRIFT IN TO LINK IT', { color: linked ? HEAT[drift.links] : '#ff9be4', hold: 1.4, lock: 0.7 });
  }
}

// ---------- Police ----------
const NO_WALLS = [];
// The size you picked, and the size that gives this chase enough room. The car changes smoothly between them.
let chosen = 1, chaseSize = 1;
const sizeNow = () => run ? run.track.scale : chase.state === 'quiet' ? chosen : chaseSize;
function updateSize(dt) { const by = sizeNow() - car.scale; if (by && !portals.transit) car.scale = Math.abs(by) < 0.01 ? sizeNow() : car.scale + clamp(by, -dt * 0.6, dt * 0.6); }
const standing = () => [...cones.filter(o => !o.falling), ...rain.cones.filter(o => o.landed && o.y === 0)];
function getAway() {
  const e = chase.getAway(); if (!e) return;
  addPoints(e.pot); policeFX.vanish(car, smoke); sound.warp(); buzzBoth(1, 200);
  if (e.pot) fx.payout(car, e.pot);
  announce('ESCAPED!', e.pot ? `+${e.pot.toLocaleString('en-US')} IS YOURS` : 'CLEAN GETAWAY', { color: '#7dff9a', hold: 2.6, lock: 2 });
}
// The helicopter comes at four stars, and leaves when the chase does.
function updateHeli(dt) {
  for (const e of heli.update(dt, car, { wanted: policeOn && chase.on && chase.stars >= HELI.star, sides: room.sides, roofs: room.roofs, ceiling: room.ceiling, head: head.position, away: !!portals.transit })) {
    if (e.type === 'arrive') { hinted = false; buzzBoth(0.5, 300); }
    if (e.type === 'spotted') {
      sound.zap(); buzzBoth(0.6, 90);
      if (!hinted) announce("YOU'RE IN THE LIGHT", room.roofs.length ? 'SWERVE HARD, OR HIDE UNDER A TABLE' : 'SWERVE HARD TO LOSE IT', { color: '#ffe9a8', hold: 2.6, lock: 1.8 });
      hinted = true;
    }
    if (e.type === 'slipped' && (e.how === 'table' || e.after > 0.8)) announce(e.how === 'table' ? 'HIDDEN' : 'OUT OF THE LIGHT', "IT CAN'T SEE YOU", { color: '#9fe8ff', hold: 1.3, lock: 0.7 });
  }
}
let hinted = false;

function updatePolice(dt, smoky) {
  for (const e of chase.update(dt, car, {
    walls: course.asBlocks(solid() ? room.walls : NO_WALLS), sides: room.sides, level: drift.level, smoke: smoky, points: drift.points, allowed: policeOn && !run,
    shield: powers.has('shield'), ice: powers.has('ice'), away: !!portals.transit, lit: heli.lit, cones: chase.on ? standing() : NO_WALLS, scale: sizeNow(),
  })) {
    if (e.type === 'siren') {
      chaseSize = fitScale(solid() ? room.walls : NO_WALLS, car, chosen); const smaller = chaseSize < chosen; if (smaller) sound.powerDown();
      announce('POLICE!', smaller ? 'SHRINKING TO FIT YOUR ROOM' : e.stars > 1 ? `STARTING AT ${e.stars} STARS` : 'DRIFT TO LOSE THEM', { color: '#ff6a60', hold: 2.2, lock: 1.8 }); buzzBoth(0.7, 250);
    }
    if (e.type === 'star') {
      const more = CHASE.cars[e.stars - 1] > CHASE.cars[e.stars - 2]; sound.levelUp(e.stars); buzzBoth(0.7, 180);
      announce(`${e.stars} STARS`, `${e.stars === HELI.star ? 'HELICOPTER, ' : more ? 'BACKUP IS COMING, ' : ''}POT PAYS ×${e.stars}`, { color: '#ffd23e', hold: 1.9, lock: 1.3 });
    }
    if (e.type === 'enter') { policeFX.arrive(e, e.unit.index, car, smoke); sound.thud(1); buzzBoth(0.8, 120); }
    if (e.type === 'ram') { sound.thud(Math.min(1.6, e.power)); fx.sparks.emit(e.x, 0.06, e.z, 0, 1, 0, fx.white, 0.4); policeFX.clash(e, fx.sparks); buzzBoth(0.9, 110); }
    if (e.type === 'blind') announce('SMOKED THEM', 'THEY CAN\'T SEE YOU', { color: '#cfd6de', hold: 1.3, lock: 0.7 });
    if (e.type === 'spin') announce('THEY SPUN OUT', 'GO, GO, GO', { color: '#9fe8ff', hold: 1.3, lock: 0.7 });
    if (e.type === 'cone') {
      if (cones.includes(e.cone)) knock(e.cone, e.vx, e.vz);
      else { rain.cones = rain.cones.filter(o => o !== e.cone); fx.cone({ type: 'pop', x: e.cone.x, y: 0, z: e.cone.z }, car, false); }
      sound.thud(0.7);
    }
    if (e.type === 'ready') { sound.chime([784, 1175, 1568]); announce('ESCAPE READY', pad.using ? 'PRESS Y, OR STAY FOR MORE' : renderer.xr.isPresenting ? 'SQUEEZE LEFT GRIP, OR STAY FOR MORE' : 'PRESS E, OR STAY FOR MORE', { color: '#7dff9a', hold: 2.4, lock: 1.4 }); buzzBoth(0.6, 160); }
    if (e.type === 'shielded') { powers.use('shield'); fx.saved(car); announce('SAVED!', 'THE SHIELD THREW THEM OFF', { color: '#d3b0ff', hold: 1.8, lock: 1 }); buzzBoth(1, 220); }
    if (e.type === 'busted') {
      const lost = e.lost + drift.points; drift.reset(); sound.music.crash(); sound.powerDown(); buzzBoth(1, 400);
      announce('BUSTED', lost ? `LOST ${lost.toLocaleString('en-US')}` : 'YOUR SCORE IS SAFE', { color: '#ff7a6b', hold: 2.6, lock: 2 });
    }
    if (e.type === 'off' && e.pot) addPoints(e.pot);
    if (e.type === 'gone') policeFX.puff(e, car.scale, smoke);
  }
}
function liftTrails() { skids.last = [null, null]; fx.lift(); heatFX.lift(); }
// After the car is lifted or moved: nothing carries over except the banked total.
function freshStart() { liftTrails(); drift.reset(); air.clear(); powers.clear(); rain.clear(); portals.clear(); chase.clear(); policeFX.clear(); heli.clear(); heliFX.clear(); score.hold = 0; car.scale = run ? run.track.scale : chosen; }

// ---------- Cones ----------
function dropCone(x, z) {
  const mesh = cones.length >= MAX_CONES ? cones.shift().mesh : createCone();
  mesh.rotation.set(0, 0, 0); mesh.scale.setScalar(car.scale); world.add(mesh);
  cones.push({ mesh, x, z, y: 0, vx: 0, vz: 0, vy: 0, tip: 0, axis: new THREE.Vector3(1, 0, 0), spin: 0 });
}
function knock(o, vx, vz, dx = 0, dz = 0) {
  o.vx = vx * 1.15 + dx * 0.25; o.vz = vz * 1.15 + dz * 0.25; o.vy = Math.min(0.9, Math.hypot(vx, vz) * 0.4);
  o.axis.set(o.vz, 0, -o.vx).normalize(); o.falling = true; o.spin = (Math.random() - 0.5) * 8;
}
function updateCones(dt) {
  const s = Math.sin(car.yaw), c = Math.cos(car.yaw), k = car.scale, high = car.y > 0.1; // up here, it flies over them
  for (const o of cones) {
    const dx = o.x - car.x, dz = o.z - car.z, along = dx * s + dz * c, side = dx * c - dz * s, r = 0.03 * o.mesh.scale.x;
    const nearA = clamp(along, -0.215 * k, 0.215 * k), nearS = clamp(side, -0.095 * k, 0.095 * k);
    if (!high && Math.hypot(along - nearA, side - nearS) < r) {
      const vx = car.vx * k + car.yawRate * dz, vz = car.vz * k - car.yawRate * dx, hit = Math.hypot(vx, vz);
      if (hit > 0.15) {
        const d = Math.hypot(dx, dz) || 1;
        knock(o, vx, vz, dx / d, dz / d);
        car.vx *= 0.97; car.vz *= 0.97; sound.thud(0.5);
      }
    }
    if (!o.falling) { o.mesh.position.set(o.x, 0, o.z); continue; }
    o.x += o.vx * dt; o.z += o.vz * dt; o.vy -= 9.81 * dt; o.y += o.vy * dt;
    if (o.y <= 0) { o.y = 0; o.vy = Math.abs(o.vy) > 0.4 ? -o.vy * 0.35 : 0; const f = Math.exp(-3.5 * dt); o.vx *= f; o.vz *= f; o.spin *= f; }
    if (solid()) for (const w of room.walls) {
      const ex = w.bx - w.ax, ez = w.bz - w.az, t = clamp(((o.x - w.ax) * ex + (o.z - w.az) * ez) / (ex * ex + ez * ez), 0, 1);
      const nx = o.x - w.ax - ex * t, nz = o.z - w.az - ez * t, d = Math.hypot(nx, nz);
      if (d < 0.05 && d > 1e-6) {
        o.x += nx / d * (0.05 - d); o.z += nz / d * (0.05 - d);
        const v = (o.vx * nx + o.vz * nz) / d; if (v < 0) { o.vx -= 1.4 * v * nx / d; o.vz -= 1.4 * v * nz / d; }
      }
    }
    o.tip = Math.min(1.82, o.tip + dt * 9);
    o.axis.applyAxisAngle(THREE.Object3D.DEFAULT_UP, o.spin * dt);
    o.mesh.quaternion.setFromAxisAngle(o.axis, o.tip);
    o.mesh.position.set(o.x, o.y + 0.036 * o.mesh.scale.x * Math.sin(Math.min(o.tip, Math.PI / 2)), o.z);
  }
}

// ---------- Input ----------
const keys = new Set(), pad = new Pad();
const NONE = { throttle: 0, brake: 0, steer: 0, handbrake: false };
let input = { ...NONE }, keySteer = 0;
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (/^(Arrow|Space$)/.test(e.code)) e.preventDefault();
  if (!e.repeat && !renderer.xr.isPresenting) {
    sound.start();
    if (e.code === 'KeyR') { if (run) toLine(); else placePreview(); }
    if (e.code === 'KeyE') getAway();
    const n = '12345'.indexOf(e.key); if (n >= 0 && !ar.drawing) { if (n < 4) pickTrack(Object.keys(TRACKS)[n]); else startDrawing('own0'); }
    if (e.key === '0') { if (ar.drawing) startPlacing(); else stopRace(); }
    if (e.key === 'Enter' && ar.drawing && !work) endDrawing();
    if (e.code === 'KeyJ' || e.code === 'KeyT') rampAhead(e.code === 'KeyJ' ? 'kicker' : 'table');
    if (e.code === 'KeyP') model.nextPaint();
    if (e.code === 'KeyC') dropCone(car.x + Math.sin(car.yaw) * 0.8, car.z + Math.cos(car.yaw) * 0.8);
  }
  keys.add(e.code); pad.using = false;
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

function readKeys(dt) {
  const on = (...k) => k.some(x => keys.has(x));
  const want = (on('KeyA', 'ArrowLeft') ? 1 : 0) - (on('KeyD', 'ArrowRight') ? 1 : 0);
  keySteer += clamp(want - keySteer, -dt * 6, dt * 6);
  return { throttle: on('KeyW', 'ArrowUp') ? 0.85 : 0, brake: on('KeyS', 'ArrowDown') ? 1 : 0, steer: keySteer, handbrake: on('Space') };
}

let held = new Set();
function readPads(session) {
  const pads = {}, pressed = new Set(), now = {};
  // Bare hands can point and pinch in the menu, but holding a gamepad must not look like a pinch on the throttle.
  const bare = s => !!s && (!!s.hand || s.profiles?.some(p => p.includes('hand')));
  for (const s of session.inputSources) if (s.gamepad?.axes.length >= 4 && s.handedness !== 'none') pads[s.handedness] = s;
  const button = (side, i) => pads[side]?.gamepad.buttons[i];
  for (const [name, side, i] of [['trigger', 'right', 0], ['a', 'right', 4], ['b', 'right', 5], ['x', 'left', 4], ['y', 'left', 5], ['grip', 'left', 1]])
    if (button(side, i)?.pressed) { pressed.add(name); if (!held.has(name)) now[name] = true; }
  held = pressed;
  now.options = now.a || now.b || now.x || now.y;
  const axis = side => { const v = bare(pads[side]) ? 0 : pads[side]?.gamepad.axes[2] ?? 0, a = Math.max(0, Math.abs(v) - 0.12) / 0.88; return Math.sign(v) * a ** 1.4; };
  const l = axis('left'), r = axis('right');
  const pull = (side, i) => bare(pads[side]) ? 0 : button(side, i)?.value ?? 0;
  return {
    pads, now, found: Object.keys(pads).length > 0,
    drive: {
      throttle: pull('right', 0), brake: pull('left', 0),
      steer: -(Math.abs(l) > Math.abs(r) ? l : r), handbrake: pull('right', 1) > 0.5,
    },
  };
}
const buzz = (source, power, ms) => source?.gamepad.hapticActuators?.[0]?.pulse(clamp(power, 0, 1), ms);

// ---------- Ramps ----------
function addRamp(ramp) { course.add(ramp); rampFX.sync(course.list); }
function removeRamp(ramp) { course.remove(ramp); rampFX.sync(course.list); }
function clearRamps() { course.clear(); rampFX.sync(course.list); }
const whyNot = ramp => course.blocked(ramp, solid() ? room.walls : NO_WALLS, ar.placed || !renderer.xr.isPresenting ? car : null);
// On a keyboard: straight ahead, if it fits.
function rampAhead(kind) {
  const far = kind === 'table' ? 1.5 : 1.15, ramp = new Ramp(kind, car.x + Math.sin(car.yaw) * far, car.z + Math.cos(car.yaw) * far, car.yaw);
  if (!whyNot(ramp)) addRamp(ramp);
}
// In the headset: point to place, stick to turn, and pull on one that is already there to pick it up.
function placeRamp(aim, turn, pull, pads, dt) {
  const plan = ar.plan; plan.turn += turn * dt * 2.4; ar.ghost = null; if (!aim) return;
  const there = course.find(aim.x, aim.z);
  plan.over = there;
  if (there) { if (pull) { removeRamp(there); Object.assign(plan, { kind: there.kind, scale: there.scale, turn: there.yaw - Math.atan2(aim.x - head.position.x, aim.z - head.position.z) }); buzz(pads.right, 0.5, 60); } return; }
  ar.ghost = new Ramp(plan.kind, aim.x, aim.z, Math.atan2(aim.x - head.position.x, aim.z - head.position.z) + plan.turn, plan.scale); ar.ghost.why = whyNot(ar.ghost);
  if (!pull) return;
  if (ar.ghost.why) return buzz(pads.right, 0.15, 160);
  addRamp(ar.ghost); ar.ghost = null; buzz(pads.right, 0.7, 60); sound.thud(0.6);
}
const rampNote = () => ar.plan.over ? 'Pull the trigger to pick this one up.'
  : { most: `${MOST} ramps is the most. Pull on one to move it.`, wall: "It doesn't fit there. Move it off the wall.", ramp: 'Too close to another ramp.', car: 'Your car is in the way.' }[ar.ghost?.why]
  ?? "Stick turns it. Pull on a ramp to move it. A when done.";

// ---------- Racing ----------
let run = null, stash = null;     // the race, and the ramps that were out before it
let ghosts = load('rc-drift-ghosts', '1'); ghosts = '012'.includes(ghosts) ? +ghosts : 1; // 0 none, 1 the best lap, 2 the best three
let work = null, worker = null;   // a track being fitted
// The spot on the floor that this room's tracks are measured from. The headset holds it in place with an anchor.
const places = new Places({ getItem: key => load(key, null), setItem: (key, value) => localStorage.setItem(key, value) });
let place = null, seeking = null;
const recordKey = id => id.startsWith('own') ? id : `${id}@${chosen}`; // a smaller car gets a longer track, so it has its own
const records = () => places.find(place?.id)?.tracks ?? {};
const trackName = id => TRACKS[id]?.name ?? `Mine ${+id.slice(3) + 1}`;

// Fitting runs beside the game. If the browser won't allow that, it runs here instead.
function askWorker(job, done) {
  worker?.terminate(); worker = null; const mine = work = { job };
  const finish = answer => { if (work !== mine) return; work = null; worker?.terminate(); worker = null; done(answer); };
  const here = () => { const { track, faults } = job.job === 'fit' ? { track: fit(job.id, job.walls, job.car, job.chosen, job.room) } : tidy(job.raw, job.walls, job.chosen, job.room); finish({ points: track?.points, scale: track?.scale, faults }); };
  try { worker = new Worker(new URL('./track-worker.js', import.meta.url), { type: 'module' }); } catch { return here(); }
  worker.onmessage = e => { if (e.data.error) report(new Error(e.data.error)); finish(e.data); };
  worker.onerror = e => { e.preventDefault?.(); worker?.terminate(); worker = null; if (work === mine) here(); };
  worker.postMessage(job);
}
// Where you're standing decides which room a track goes in. Scans can hold several.
const player = () => { const { x, z } = renderer.xr.isPresenting ? head.position : car; return { x, z }; };
const plainRoom = () => solid() ? { player: player(), floors: room.floors, blocks: room.blocks, sides: room.sides.map(({ ax, az, bx, bz }) => ({ ax, az, bx, bz })) } : {};
const plainWalls = () => solid() ? room.walls.map(({ ax, az, bx, bz }) => ({ ax, az, bx, bz })) : [];

function pickTrack(id) {
  if (seeking) { work = { waiting: id }; return; } // your saved ones may still turn up
  const saved = records()[recordKey(id)], own = id.startsWith('own');
  if (!saved || (!own && saved.v !== 2)) return own ? startDrawing(id) : fitTrack(id); // ones from before it knew furniture from floor are fitted again
  const got = unpack(saved, place.pose), free = got.track.clear(solid() ? room.walls : NO_WALLS, plainRoom());
  if (!free && !own) return fitTrack(id);
  if (!free && !got.track.within({ ...plainRoom(), player: player() })) { startDrawing(id); announce('NOT IN THIS ROOM', 'DRAW THIS ONE AGAIN', { color: '#ffb03e', hold: 3, lock: 2 }); return; }
  begin(id, got); if (!free) announce('WATCH OUT', "SOMETHING IS ON THIS TRACK NOW", { color: '#ffb03e', hold: 3, lock: 2 });
}
function fitTrack(id) {
  const at = player(), from = ar.placed && (roomAround(at, plainRoom())?.has(car.x, car.z) ?? true) ? car : at; ar.tipLeft = 0; // the car may have been left next door
  askWorker({ job: 'fit', id, walls: plainWalls(), room: plainRoom(), car: { x: from.x, z: from.z }, chosen }, ({ points, scale }) => {
    if (points) return begin(id, { track: new Track(points, scale, { id, start: false }), laps: [], ramps: [] }, true);
    tell(`Not enough clear floor in this room for ${trackName(id)}.`); if (!renderer.xr.isPresenting) announce('NO ROOM', `FOR ${trackName(id).toUpperCase()}`, { color: '#ff7a6b', hold: 2.4 });
  });
}
function begin(id, { track, laps, ramps }, fresh = false) {
  stopRace(false); stash = [...course.list]; clearRamps(); for (const r of ramps) addRamp(r);
  run = new Race(track, laps); run.id = id; run.key = recordKey(id); trackFX.set(track);
  for (const o of cones.filter(o => track.near(o.x, o.z).away < track.half + 0.03)) { world.remove(o.mesh); cones.splice(cones.indexOf(o), 1); }
  if (ar.menu) closeMenu(); Object.assign(ar, { mode: 'driving', placed: true, waitRelease: true, helpPlaced: true, drawing: null }); safe = null; toLine();
  if (fresh) saveTrack();
  announce(trackName(id).toUpperCase(), track.scale < chosen - 0.01 ? 'CAR SHRUNK TO FIT YOUR ROOM' : laps.length ? 'RACE YOUR GHOST' : 'YOUR FIRST LAP SETS THE GHOST', { color: '#8fe6ff', hold: 2.4 });
}
function toLine() { run.restart(); freshStart(); const { x, z, yaw } = run.grid; stand(x, z, yaw); }
function stopRace(bring = true) {
  if (run) { saveTrack(); run = null; trackFX.set(null); clearRamps(); }
  if (bring && stash) for (const r of stash) if (!r.has(car.x, car.z, 0.25 * car.scale)) addRamp(r);
  if (bring) stash = null;
}
function saveTrack() {
  if (!run || !place) return; const at = places.find(place.id) ?? (places.add(place.id), places.find(place.id));
  at.tracks[run.key] = { ...pack(run.track, run.laps, course.list, place.pose), medal: run.medal }; places.save();
}
const lapNotes = { off: "OFF THE ROAD, THIS LAP DOESN'T COUNT", cut: "SHORT CUT, THIS LAP DOESN'T COUNT", pause: "PAUSED, THIS LAP DOESN'T COUNT", slow: "TOO SLOW TO COUNT" };
function updateRace(dt) {
  for (const e of run.update(dt, car)) {
    if (e.type === 'red' || e.type === 'green') sound.light(e.type === 'green');
    if (e.type === 'boost') { sound.strip(); fx.burst(car.x, car.z, '#ffb52e', 0.4 * car.scale + 0.2, 16); buzzBoth(0.6, 90); }
    if (e.type === 'wrong') { announce('WRONG WAY', 'FOLLOW THE ARROWS', { color: '#ff7a6b', hold: 1.8, lock: 1 }); buzzBoth(0.6, 200); }
    if (e.type === 'spoiled') { sound.powerDown(); buzzBoth(0.4, 120); }
    if (e.type !== 'lap') continue;
    const time = clockText(e.time), medal = MEDALS[e.medal]; if (!e.clean) { announce(time, "THAT LAP DIDN'T COUNT", { color: '#ffb03e', hold: 1.8, lock: 1 }); continue; }
    if (e.best) {
      trackFX.celebrate(e.medal); if (e.first) sound.chime([784, 1047, 1319, 1568]); else sound.cheer(); if (medal) sound.levelUp(5 - e.medal);
      for (const color of ['#ffd23e', '#35e0ff', '#ff5fa8']) fx.burst(car.x, car.z, color, 0.5 * car.scale + 0.4, 22); buzzBoth(1, 260);
      announce(time, medal ? `${medal.name} MEDAL${e.first ? '' : `  ${e.gain.toFixed(2)} FASTER`}` : e.first ? 'GHOST SET. NOW BEAT IT' : `GHOST BEATEN BY ${e.gain.toFixed(2)}`, { color: medal?.color ?? '#7dff9a', hold: 3, lock: 2.4 });
    } else { sound.chime([784, 1047]); announce(time, `${(e.time - run.best.time).toFixed(2)} BEHIND YOUR BEST`, { color: '#c4cbd6', hold: 2, lock: 1.4 }); }
    if (e.place < 3) saveTrack();
  }
}
function showRace() {
  const gap = run.gap, void_ = run.running && run.why;
  raceTag.show(run.running ? run.time >= 60 ? clockText(run.time).slice(0, -1) : run.time.toFixed(1) : 'READY', gap === null ? '' : `${gap >= 0.05 ? '+' : gap <= -0.05 ? '−' : ''}${Math.abs(gap).toFixed(1)}`, run.best ? clockText(run.best.time) : '', run.medal, void_ ? lapNotes[run.why] : '');
}

// Where this room's tracks are measured from: find it again, or choose it.
const isShort = id => id[0] === '-' || id === 'preview';
let known = [], sorted = 0; // the spots found so far, one for each room raced in
function seekPlace(session) {
  place = null; known = []; const mine = seeking = { left: 0, until: 5 };
  for (const { id } of places.list) if (!isShort(id) && session.restorePersistentAnchor) { mine.left++; session.restorePersistentAnchor(id).then(anchor => { if (mine === seeking || !seeking) known.push({ id, anchor, pose: null }); }, () => { /* not this home */ }).finally(() => { mine.left--; }); }
}
const facing = new THREE.Vector3();
function anchorPose(anchor, frame, space) {
  let t = null; try { t = frame.getPose(anchor.anchorSpace, space)?.transform; } catch { return null; }
  if (!t) return null;
  facing.set(0, 0, 1).applyQuaternion(t.orientation); return { x: t.position.x, z: t.position.z, yaw: Math.atan2(facing.x, facing.z) };
}
// The spot that belongs to the room you're in: it is there itself, or a track kept with it is.
function placeHere() {
  const at = player(), here = roomAround(at, { floors: room.floors, sides: room.sides }), far = p => Math.hypot(p.pose.x - at.x, p.pose.z - at.z);
  const has = p => {
    if (!here) return far(p) < 4; if (here.has(p.pose.x, p.pose.z)) return true;
    const move = outOf(p.pose); return Object.values(places.find(p.id)?.tracks ?? {}).some(({ points: q }) => { for (const i of [0, Math.floor(q.length / 6) * 2, Math.floor(q.length / 3) * 2]) if (!here.has(...move([q[i] / 1000, q[i + 1] / 1000]))) return false; return true; });
  };
  return known.filter(p => p.pose && has(p)).sort((a, b) => far(a) - far(b))[0] ?? null;
}
function followPlace(session, frame, space, dt) {
  if (!run) { // it stays put during a race
    for (const p of known) if (p.anchor) p.pose = anchorPose(p.anchor, frame, space) ?? p.pose;
    if ((sorted -= dt) <= 0 || (seeking && known.length)) { sorted = 0.5; place = placeHere(); }
  }
  // Give the headset a moment to find the saved ones, and the room itself.
  if (seeking && ((seeking.until -= dt) <= 0 || (!seeking.left && (known.every(p => p.pose) && (room.found || !known.length))))) { seeking = null; place = placeHere(); if (work?.waiting) { const id = work.waiting; work = null; pickTrack(id); } }
  if (!run || place || seeking) return;
  const { x, z } = player(), mine = place = { id: `-${Date.now()}`, anchor: null, pose: { x, z, yaw: 0 } }; known.push(mine); forget(session, places.add(mine.id)); saveTrack();
  if (!frame.createAnchor) return;
  (async () => {
    const anchor = await frame.createAnchor(new XRRigidTransform({ x: mine.pose.x, y: world.position.y, z: mine.pose.z }), space);
    if (!known.includes(mine)) return anchor.delete(); mine.anchor = anchor;
    const id = await anchor.requestPersistentHandle?.(); if (!id) return; places.rename(mine.id, id); mine.id = id;
  })().catch(() => { /* its tracks last until you leave */ });
}
function forget(session, ids) { for (const id of ids) if (!isShort(id)) session.deletePersistentAnchor?.(id).catch(() => {}); }

// Drawing your own: hold the trigger and trace it on the floor. A new line from road to road changes just that part.
function startDrawing(id, from = null, ramps = [], laps = []) {
  stopRace(); if (ar.menu) closeMenu(); Object.assign(ar, { mode: 'draw', helpPlaced: false, drawing: { id, ramps, laps, raw: [], down: false, track: from, faults: null, short: false } });
  trackFX.set(from, from && new Uint8Array(from.count)); trackFX.line([]);
}
function drawTrack(aim, down) {
  const d = ar.drawing; if (work) return;
  if (down) {
    if (!d.down) { d.down = true; d.raw = []; } if (!aim) return; const last = d.raw.at(-1);
    if (!last || Math.hypot(aim.x - last[0], aim.z - last[1]) > 0.015) { d.raw.push([aim.x, aim.z]); trackFX.line(d.raw); } return;
  }
  if (!d.down) return; d.down = false; const stroke = d.raw; if (stroke.length < 8) { trackFX.line([]); return; }
  const raw = (d.track && patch(d.track.points, stroke)) || stroke;
  askWorker({ job: 'tidy', raw, walls: plainWalls(), room: plainRoom(), chosen }, ({ points, scale, faults }) => {
    if (ar.drawing !== d) return; trackFX.line([]); d.short = !points; if (!points) return;
    d.laps = []; d.track = new Track(points, scale, { id: d.id, start: false }); // a new shape needs new ghosts
    d.faults = faults; d.bad = faults.some(Boolean); trackFX.set(d.track, faults); sound.chime(d.bad ? [440, 330] : [784, 1047]);
  });
}
function endDrawing() {
  const d = ar.drawing; ar.drawing = null; trackFX.line([]); trackFX.set(null); if (work?.job?.job === 'tidy') work = null;
  if (d.track && !d.bad) return begin(d.id, { track: d.track, laps: d.laps, ramps: d.ramps }, true);
  ar.mode = ar.placed ? 'driving' : 'placing'; ar.waitRelease = true; ar.helpPlaced = false; if (d.track) announce('NOT SAVED', 'THE TRACK STILL HAD RED PARTS', { color: '#ffb03e', hold: 2.6 });
}
function drawNote() {
  const d = ar.drawing; if (work) return 'Smoothing it out…'; if (d.down) return 'Go all the way round, then let go.';
  if (d.short) return 'Too short. Draw a bigger loop.'; if (!d.track) return 'Trace a whole loop on the floor. Press A to cancel.';
  return d.bad ? 'Red is too tight, or in the way. Draw over it to fix it.' : 'Press A to race it. Draw from road to road to change a part.';
}

// Keeps what the headset sees of the room on your own computer, to find out why a track doesn't fit. Only offered when the game is served from there.
const atHome = /^(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);
async function saveScan() {
  const { floors, blocks, roofs, sides, walls, floorY, seen } = room;
  const body = JSON.stringify({ player: player(), car: { x: car.x, z: car.z }, chosen, bounds, floorY, labels: seen.map(s => s.label), floors, blocks, roofs, sides, walls, place: place?.pose ?? null, places: known.map(p => p.pose), track: run ? { id: run.id, scale: run.track.scale, points: run.track.points } : null }, (_, v) => typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
  try { const { ok } = await fetch('/scan', { method: 'POST', body }); tell(ok ? 'Saved on your computer. Tell Claude to look at it.' : "Couldn't save it. Restart start.py and try again."); } catch { tell("Couldn't reach your computer."); }
}

const raceState = () => {
  const all = records(), info = (id, name) => { const r = all[recordKey(id)]; return { id, name, best: r?.laps[0]?.time, medal: r?.medal ?? 3 }; };
  return { ready: Object.entries(TRACKS).map(([id, t]) => info(id, t.name)), own: [0, 1, 2].map(i => all[`own${i}`] ? info(`own${i}`) : null), on: run?.id ?? null, ghosts, home: atHome, sure: !!ar.sure };
};
const raceNote = () => work ? work.waiting ? 'Looking for your saved tracks…' : 'Fitting the track to your room…' : ar.tipLeft > 0 ? ar.tip
  : !solid() ? 'Boundaries are off, so tracks ignore your furniture.' : room.found || !renderer.xr.isPresenting ? 'Pick a track. It bends to fit your room.' : 'No room scan, so tracks stay close to the car.';
function chooseRace(id, sure) {
  if (id.startsWith('go-')) pickTrack(id.slice(3));
  else if (id.startsWith('ghosts')) { ghosts = +id.slice(6); save('rc-drift-ghosts', ghosts); }
  else if (id === 'savescan') saveScan();
  else if (id === 'back') ar.page = 'main';
  else if (id === 'again') { closeMenu(); toLine(); }
  else if (id === 'stop') { stopRace(); closeMenu(); }
  else if (id === 'redraw') { const { track, laps, id: own } = run, ramps = [...course.list]; startDrawing(own, track, ramps, laps); }
  else if (!sure) ar.sure = true; // these two lose your ghosts, so ask once more
  else if (id === 'refit') { const again = run.id; stopRace(); delete records()[recordKey(again)]; fitTrack(again); }
  else if (id === 'forget') { const { key } = run; stopRace(); delete records()[key]; places.save(); }
}

// ---------- Playing in AR ----------
// mode: placing (the car follows your pointer), driving, or cones (each trigger pull drops one).
const ar = { mode: 'placing', placed: false, aim: null, menu: false, seconds: 0, waitRelease: false, scanAsked: false, tip: '', tipLeft: 0 };
const head = new THREE.Object3D(), hand = new THREE.Object3D(), forward = new THREE.Vector3();
const setPose = (o, pose) => { o.position.copy(pose.transform.position); o.quaternion.copy(pose.transform.orientation); };

function putInFront(mesh, distance) {
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(head.quaternion).setY(0).normalize();
  mesh.position.copy(head.position).addScaledVector(f, distance); mesh.position.y -= 0.12;
  mesh.lookAt(head.position); mesh.updateMatrixWorld();
}

function aimAtFloor() {
  if (forward.y > -0.05) return null;
  const t = (groundY() - hand.position.y) / forward.y;
  return t > 0 && t < 8 ? hand.position.clone().addScaledVector(forward, t) : null;
}

function startPlacing() {
  if (ar.drawing) { ar.drawing = null; trackFX.line([]); trackFX.set(null); } stopRace();
  Object.assign(ar, { mode: 'placing', placed: false, aim: null, menu: false, helpPlaced: false });
  freshStart();
}

// The headset can start its own room setup from here, but only once per session.
function scanRoom(session) {
  if (typeof session.initiateRoomCapture !== 'function') return tell('Scan from the Quest settings: Space Setup.');
  if (ar.scanAsked) return tell('One scan per visit. Leave AR and start again to rescan.');
  ar.scanAsked = ar.scanning = true; ar.scanOpen = false; alive?.expectTrouble();
  const done = () => {
    if (!ar.scanning) return;
    afterScan(); setTimeout(() => { if (session.visibilityState === 'visible') ar.scanning = false; }, 3000);
  };
  const failed = () => { ar.scanning = false; tell("The scan didn't start. Try Space Setup in Quest settings."); };
  try { Promise.resolve(session.initiateRoomCapture()).then(done, failed); } catch { failed(); }
}
// Back to placing, so the new outlines show and the car isn't left inside something.
function afterScan() { ar.seconds = 0; room.reset(); startPlacing(); }
function tell(text) { ar.tip = text; ar.tipLeft = 8; }
function roomNote(session) {
  if (ar.tipLeft > 0) return ar.tip;
  if (!bounds) return 'Boundaries are off. The car can go anywhere.';
  if (room.found) return 'Room found. Blue lines show what the car will hit.';
  if (ar.seconds < 3) return 'Looking for your room…';
  if (session.enabledFeatures && !session.enabledFeatures.includes('plane-detection')) return "Room access is off. Allow it in this page's permissions.";
  if (!ar.scanAsked && typeof session.initiateRoomCapture === 'function') return ar.menu ? 'No room scan yet. Choose Scan room.' : 'No room scan yet. Press A, then choose Scan room.';
  return 'No walls found. Run Space Setup, then reload this page.';
}

// ---------- Options menu ----------
const menuState = () => ({ page: ar.page, race: ar.page === 'race' ? raceState() : null, paints: PAINTS, paint: model.paint, size: SIZES.indexOf(chosen), height: lift.y, scanned: room.found, bounds, powersOn, policeOn, musicOn: sound.music.on, tint: light.tint, level: light.level, sure: ar.sure, total: score.total, best: score.best });
function openMenu() { run?.spoil('pause'); Object.assign(ar, { focus: null,  menu: true, page: run ? 'race' : 'main', sure: false, hover: null, pressing: null, showGrid: false }); putInFront(menu.mesh, 1.05); }
function closeMenu() { ar.menu = false; ar.waitRelease = true; saveLift(); }

function choose(id, session) {
  const sure = ar.sure; ar.sure = false;
  if (id === 'race') { ar.page = 'race'; return; }
  if (ar.page === 'race' && id !== 'close') return chooseRace(id, sure);
  if (id.startsWith('paint')) model.setPaint(+id.slice(5));
  else if (id.startsWith('size')) car.scale = chosen = chaseSize = SIZES[+id.slice(4)];
  else if (id.startsWith('tint')) { light.tint = +id.slice(4); save('rc-drift-tint', light.tint); }
  else if (id.startsWith('level')) { light.level = +id.slice(5); save('rc-drift-brightness', light.level); }
  else if (id === 'raise') changeLift(LIFT_STEP);
  else if (id === 'lower') changeLift(-LIFT_STEP);
  else if (id === 'flat') clearRamps();
  else if (id === 'clear') { for (const o of cones.splice(0)) world.remove(o.mesh); }
  else if (id === 'scan') scanRoom(session);
  else if (id === 'powers') { powersOn = !powersOn; save('rc-drift-powerups', powersOn ? 1 : 0); powers.clear(); rain.clear(); }
  else if (id === 'police') { policeOn = !policeOn; save('rc-drift-police', policeOn ? 1 : 0); if (!policeOn) { chase.clear(); policeFX.clear(); heli.clear(); heliFX.clear(); } }
  else if (id === 'bounds') setBounds(!bounds);
  else if (id === 'music') { sound.music.on = !sound.music.on; save('rc-drift-music', sound.music.on ? 1 : 0); }
  else if (id === 'reset') { if (sure) resetScore(); else ar.sure = true; } // ask once more: it can't be undone
  else {
    closeMenu();
    if (id === 'move') startPlacing();
    if (id === 'light') chooseLight();
    if (id === 'cones') { ar.mode = 'cones'; ar.helpPlaced = false; }
    if (id === 'kicker' || id === 'table') Object.assign(ar, { mode: 'ramps', helpPlaced: false, ghost: null, plan: { kind: id, turn: 0, scale: chosen, over: null } });
  }
}

// With a gamepad: the stick or D-pad moves from button to button, A picks, B goes back.
function usePadMenu(session, keys, dt) {
  const items = menuItems(menuState()), start = run ? `go-${run.id}` : ar.page === 'race' ? 'go-oval' : 'race';
  if (!items.some(i => i.id === ar.focus)) ar.focus = items.some(i => i.id === start) ? start : items[0].id;
  if (keys.way) { const to = nextItem(items, ar.focus, keys.way); if (to !== ar.focus) { ar.focus = to; pad.rumble(0.12, 25); } }
  ar.hover = ar.focus; ar.pointAt = 0; ar.showGrid = ar.focus === 'raise' || ar.focus === 'lower';
  if (keys.back) { if (ar.page === 'race') { ar.page = 'main'; ar.focus = 'race'; ar.sure = false; } else closeMenu(); return; }
  if (keys.pick) { ar.pressing = ar.focus; ar.pressed = 0; pad.rumble(0.35, 40); choose(ar.focus, session); }
  else if (ar.pressing && (!pad.down('pick') || ar.focus !== ar.pressing)) { ar.pressing = null; saveLift(); }
  else if (ar.pressing && (ar.pressed += dt) > 0.4 && ar.showGrid) changeLift((ar.focus === 'raise' ? 1 : -1) * LIFT_SPEED * dt);
}

function useMenu(session, pointing, pads, now, dt) {
  // Where the pointer meets the panel, in the panel's own pixels.
  const inverse = menu.mesh.matrixWorld.clone().invert(), { width, height } = menu.mesh.geometry.parameters;
  const o = hand.position.clone().applyMatrix4(inverse), d = forward.clone().transformDirection(inverse);
  const t = pointing && d.z < 0 && o.z > 0 ? -o.z / d.z : 0;
  const x = ((o.x + d.x * t) / width + 0.5) * MENU_W, y = (0.5 - (o.y + d.y * t) / height) * MENU_H;
  const inside = t > 0 && x >= 0 && x <= MENU_W && y >= 0 && y <= MENU_H;
  const hover = inside ? itemAt(menuItems(menuState()), x, y)?.id ?? null : null;
  if (hover && hover !== ar.hover) { buzz(pads.right, 0.12, 12); ar.showGrid = hover === 'raise' || hover === 'lower'; }
  ar.hover = hover;
  ar.pointAt = inside ? t : 0;

  if (now.trigger && hover) { ar.pressing = hover; ar.pressed = 0; buzz(pads.right, 0.4, 30); choose(hover, session); }
  // Keep holding Raise or Lower to keep moving.
  else if (ar.pressing && (!held.has('trigger') || hover !== ar.pressing)) { ar.pressing = null; saveLift(); }
  else if (ar.pressing && (ar.pressed += dt) > 0.4 && ar.showGrid) changeLift((hover === 'raise' ? 1 : -1) * LIFT_SPEED * dt);
}

function updateAR(frame, dt) {
  const session = renderer.xr.getSession(), space = renderer.xr.getReferenceSpace();
  const view = frame.getViewerPose(space); if (view) setPose(head, view);
  if (view) alive?.ok();
  try { room.scan(frame, space, dt); } catch (e) { report(e); }
  if (view) followPlace(session, frame, space, dt);
  const { pads, now, found, drive: touch } = readPads(session), other = pad.read(session.visibilityState === 'visible', dt), drive = blend(touch, other.drive);
  if (touch.throttle > 0.1 || touch.brake > 0.1 || touch.handbrake || Math.abs(touch.steer) > 0.2 || now.trigger || now.options) pad.using = false;
  now.options ||= other.now.options;
  if (pad.using && ar.placed && !ar.padSeen) { ar.padSeen = true; announce('GAMEPAD READY', 'START OPENS OPTIONS', { color: '#8fe6ff', hold: 2 }); }
  ar.seconds += dt; ar.tipLeft -= dt; ar.pads = pads;
  if (view && !ar.helpPlaced) { putInFront(help.mesh, 1.35); ar.helpPlaced = true; }
  let pose = pads.right && frame.getPose(pads.right.targetRaySpace, space);
  if (pose) {
    setPose(hand, pose); forward.set(0, 0, -1).applyQuaternion(hand.quaternion);
    // Lift the Touch controller and point somewhere else, and it takes over from the gamepad.
    if (!pad.using || !ar.pointed) (ar.pointed ??= new THREE.Vector3()).copy(forward); else if (ar.pointed.angleTo(forward) > 0.2) { pad.using = false; ar.pointed.copy(forward); }
  } else ar.pointed = null;
  // With a gamepad, you point by looking, and A does what the trigger does.
  const gaze = pad.found && !!view && (pad.using || !pose);
  if (gaze) {
    pose = view; setPose(hand, view); forward.set(0, 0, -1).applyQuaternion(hand.quaternion);
    if (other.now.pick && !ar.menu && ar.mode !== 'driving') now.trigger = true;
    if (other.now.back && !ar.menu && ar.mode !== 'driving' && ar.mode !== 'placing') now.options = true;
  }

  if (now.options) {
    if (ar.menu) closeMenu();
    else if (ar.mode === 'draw') endDrawing();
    else if (ar.mode === 'cones' || ar.mode === 'ramps') { if (run && ar.mode === 'ramps') saveTrack(); ar.mode = ar.placed ? 'driving' : 'placing'; ar.waitRelease = true; }
    else if (ar.mode === 'light') leaveLight(false);
    else openMenu();
  }
  const inMenu = ar.menu;
  if (inMenu) { if (gaze) usePadMenu(session, other.now, dt); else useMenu(session, !!pose, pads, now, dt); }
  world.position.y = groundY();

  // A trigger pull that worked the menu must not also place the car or drop a cone.
  const lighting = ar.mode === 'light' && !inMenu;
  if (!lighting) followLamp(frame, space);
  else if (pose) {
    const { x, y, z } = hand.position; light.lamp = findLamp({ x, y: y - world.position.y, z }, forward, room);
    if (now.trigger) { pinLamp(session, frame, space); leaveLight(true); buzz(pads.right, 0.6, 60); }
  }
  const aim = pose && !inMenu && !lighting && ar.mode !== 'driving' ? aimAtFloor() : null;
  if (aim && ar.mode === 'placing') {
    ar.aim = aim;
    stand(aim.x, aim.z, Math.atan2(aim.x - head.position.x, aim.z - head.position.z));
    if (now.trigger) { Object.assign(ar, { mode: 'driving', placed: true, waitRelease: true }); safe = null; buzz(pads.right, 0.6, 60); }
  } else if (aim && ar.mode === 'cones' && now.trigger) { dropCone(aim.x, aim.z); buzz(pads.right, 0.3, 30); }
  if (ar.mode === 'ramps' && !inMenu) placeRamp(aim, drive.steer, now.trigger, pads, dt); else ar.ghost = null;
  if (ar.mode === 'draw' && !inMenu) drawTrack(aim, gaze ? pad.down('pick') : held.has('trigger'));
  rampFX.preview(ar.ghost, ar.mode === 'ramps' && !inMenu ? ar.plan.over : null);

  // The pull that placed the car or closed the menu should not also launch it.
  if (ar.waitRelease && drive.throttle < 0.1) ar.waitRelease = false;
  const driving = ar.mode === 'driving' && !ar.menu;
  input = driving && view ? { ...drive, throttle: ar.waitRelease ? 0 : drive.throttle } : { ...NONE };

  if (driving && (now.grip || other.now.escape)) { if (run) toLine(); else getAway(); }
  model.root.visible = ar.placed || !!ar.aim;
  ring.visible = !ar.placed && !!ar.aim; room.outline.visible = !driving && bounds;
  room.occluders.visible = bounds; // with boundaries off, nothing hides the car either
  grid.visible = ar.menu && ar.showGrid && model.root.visible; grid.position.set(car.x, 0.002, car.z);
  ring.position.set(car.x, 0.004, car.z); ring.rotation.y = car.yaw; ring.scale.setScalar(car.scale);

  const reach = !pose ? 0 : ar.menu ? ar.pointAt || 1 : aim ? hand.position.distanceTo(aim)
    : ar.mode === 'light' && light.lamp ? Math.hypot(light.lamp.x - hand.position.x, light.lamp.y + world.position.y - hand.position.y, light.lamp.z - hand.position.z) : 0;
  ray.visible = reach > 0 && !gaze;
  if (ray.visible) { ray.position.copy(hand.position); ray.quaternion.copy(hand.quaternion); ray.scale.z = reach; }
  const spot = gaze && !ar.menu && (aim || (ar.mode === 'light' && light.lamp)); // where you're looking
  cursor.visible = spot ? true : ar.menu && !!pose && ar.pointAt > 0; cursor.scale.setScalar(spot ? 2.2 : 1);
  if (spot) cursor.position.copy(hand.position).addScaledVector(forward, reach);
  else if (cursor.visible) cursor.position.copy(hand.position).addScaledVector(forward, ar.pointAt);

  menu.mesh.visible = ar.menu && (found || pad.found);
  if (menu.mesh.visible) menu.show(menuState(), ar.hover, gaze && ar.tipLeft <= 0 && !work && (ar.page === 'race' || room.found) ? 'Stick or D-pad moves, A picks, B goes back.' : ar.page === 'race' ? raceNote() : roomNote(session));
  const lost = !found && !pad.found;
  // The same words for either kind of controller.
  const show = (title, note) => gaze ? help.show(title.replace('Point at', 'Look at').replace(', pull right trigger', ' and press A').replace('Hold right trigger and draw', 'Hold A and draw by looking'), note.replace(/\bPress A\b/g, 'Press B').replace('A when done', 'B when done').replace('Each pull', 'Each press').replace('Pull the trigger', 'Press A').replace('Pull on', 'Press A on').replace('No room scan yet. Press B, then', 'No room scan yet. Press Start, then'), true) : help.show(title, note);
  help.mesh.visible = lost || (!ar.menu && ar.mode !== 'driving');
  if (lost) help.show('Controllers needed', 'Pick up your Touch controllers, or connect a gamepad.');
  else if (ar.mode === 'draw') show('Hold right trigger and draw', drawNote());
  else if (ar.mode === 'cones') show('Point at the floor, pull right trigger', "Each pull drops a cone. Press A when you're done.");
  else if (ar.mode === 'ramps') show('Point at the floor, pull right trigger', rampNote());
  else if (ar.mode === 'light') show('Point at your lamp, pull right trigger', 'A window works too. Press A to cancel.');
  else show('Point at the floor, pull right trigger', roomNote(session));

  if (pad.using && pad.found) { if (car.impact > 0.4) pad.rumble(car.impact * 0.6, 110); }
  else if (car.impact > 0.4) { buzz(pads.left, car.impact * 0.4, 90); buzz(pads.right, car.impact * 0.4, 90); }
  else if (driving && powers.has('nitro') && input.throttle > 0.1) { buzz(pads.left, 0.25, 20); buzz(pads.right, 0.45, 20); }
  else if (driving && Math.abs(car.slip) > 0.3 && car.speed > 0.6) buzz(pads.right, 0.08, 20);
  return ar.placed;
}

// ---------- Preview on a computer ----------
const preview = new THREE.Group(); scene.add(preview);
const W = 2.6, D = 2.2, SOFA = { x: 0, z: -1.78, w: 1.9, d: 0.8 };
const rect = (x, z, w, d) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]]
  .map(([ax, az], i, a) => ({ ax, az, bx: a[(i + 1) % 4][0], bz: a[(i + 1) % 4][1] }));
const previewWalls = [...rect(0, 0, W * 2, D * 2), ...rect(SOFA.x, SOFA.z, SOFA.w, SOFA.d)];
{
  const c = document.createElement('canvas'); c.width = c.height = 1024;
  const g = c.getContext('2d'), row = 1024 / 12;
  for (let y = 0; y < 12; y++) for (let x = -1; x < 2; x++) {
    const v = ((x + 2) % 2 * 7 + y * 13) % 5;
    g.fillStyle = `hsl(28 ${28 + v}% ${47 + v * 2}%)`; g.fillRect(x * 512 + (y * 157) % 512, y * row, 509, row - 2.5);
  }
  const wood = new THREE.CanvasTexture(c); wood.colorSpace = THREE.SRGBColorSpace; wood.wrapS = wood.wrapT = THREE.RepeatWrapping; wood.repeat.set(3, 3); wood.anisotropy = 8;
  const put = (w, h, d, color, x, y, z) => {
    // Painted light: the real one follows the car, and would make the room flicker.
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [0.98, 0.80, 1.12, 0.5, 0.90, 0.8].map(k => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) }))); m.position.set(x, y, z); preview.add(m);
  };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, D * 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: wood, color: new THREE.Color().setScalar(1.35) }));
  preview.add(floor);
  put(W * 2, 2.6, 0.1, '#cfd3d6', 0, 1.3, -D - 0.05); put(0.1, 2.6, D * 2, '#c3c8cc', -W - 0.05, 1.3, 0); put(0.1, 2.6, D * 2, '#c3c8cc', W + 0.05, 1.3, 0);
  put(SOFA.w, 0.40, SOFA.d, '#55767f', SOFA.x, 0.20, SOFA.z); put(SOFA.w, 0.42, 0.22, '#4c6a73', SOFA.x, 0.58, SOFA.z - 0.29);
  for (const side of [-1, 1]) put(0.2, 0.58, SOFA.d + 0.02, '#4c6a73', SOFA.x + side * (SOFA.w / 2 - 0.095), 0.29, SOFA.z);
}
const look = new THREE.Vector3(0, 0.05, 0), PREVIEW_LAMP = { x: 1.2, y: 2.0, z: -1.4 };
function placePreview() { chosen = 1; car.place(-1.5, 1.2, Math.PI / 2); freshStart(); }
function enterPreview() {
  if (ar.drawing) { ar.drawing = null; trackFX.line([]); trackFX.set(null); } stopRace(false); stash = null; seeking = work = null; places.add('preview'); place = { id: 'preview', anchor: null, pose: { x: 0, z: 0, yaw: 0 } };
  preview.visible = true; ar.menu = false; light.lamp = { ...PREVIEW_LAMP }; light.at = null; pin.anchor = null; pin.turn++; totalTag.mesh.visible = menu.mesh.visible = cursor.visible = grid.visible = ring.visible = ray.visible = room.outline.visible = help.mesh.visible = false; model.root.visible = true;
  scene.background = new THREE.Color('#dfe3e6'); room.floorY = 0; world.position.y = 0;
  for (const o of cones.splice(0)) world.remove(o.mesh);
  clearRamps(); room.occluders.clear(); room.setWalls(previewWalls); room.sides = [0, 1, 3].map(i => previewWalls[i]); room.roofs = room.floors = room.blocks = []; // no portal on the side you look in from
  skids.clear(); fx.clear(); heatFX.clear(); portalFX.clear(); placePreview();
  for (const [x, z] of [[-0.2, 0.5], [1.3, 0.5]]) dropCone(x, z);
}
const padLine = document.getElementById('gamepad');
// Drawing a track with the mouse.
const mouse = { down: false, aim: null, ray: new THREE.Raycaster(), flat: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0) };
for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) renderer.domElement.addEventListener(type, e => {
  if (renderer.xr.isPresenting) return; if (type === 'pointerdown') mouse.down = true; else if (type !== 'pointermove') mouse.down = false;
  mouse.ray.setFromCamera(new THREE.Vector2(e.offsetX / renderer.domElement.clientWidth * 2 - 1, 1 - e.offsetY / renderer.domElement.clientHeight * 2), camera); mouse.aim = mouse.ray.ray.intersectPlane(mouse.flat, new THREE.Vector3());
});
function updatePreview(dt) {
  const other = pad.read(document.visibilityState === 'visible'); input = blend(readKeys(dt), other.drive);
  if (pad.using && !sound.ctx && navigator.userActivation?.hasBeenActive) sound.start();
  if (other.now.escape) { if (run) toLine(); else getAway(); }
  if (ar.drawing) { drawTrack(mouse.aim, mouse.down); input = { ...NONE }; if (work) announce('SMOOTHING…', ' ', { hold: 0.3 }); else if (ar.drawing.track) announce(ar.drawing.bad ? 'RED PARTS' : 'READY', ar.drawing.bad ? 'DRAW OVER THEM TO FIX THEM' : 'PRESS ENTER TO RACE IT', { hold: 0.3 }); else announce('DRAW A LOOP', 'DRAG ON THE FLOOR', { hold: 0.3 }); }
  if (car.impact > 0.4) pad.rumble(car.impact * 0.6, 110);
  const line = !pad.found ? '' : pad.odd ? `${pad.name} found, but its buttons may be mixed up. Switch it to X-Input mode.` : `${pad.name} connected. Right trigger drives, left stick steers.`;
  if (line !== padLine.textContent) { padLine.textContent = line; padLine.hidden = !line; }
  const them = chase.here ? chase.cop : chase.units[0].door ?? car, pull = them === car ? 0 : 0.35; // keep the police in view
  rampFX.preview(null, null);
  look.lerp(new THREE.Vector3((car.x + (them.x - car.x) * pull) * 0.75, heli.here ? 0.42 : 0.05, (car.z + (them.z - car.z) * pull) * 0.75), 1 - Math.exp(-dt * 3));
  if (ar.drawing) { look.set(0, 0, 0.15); camera.position.set(0, 4.6, 2.4); } else if (run) { look.y = 0; camera.position.set(look.x * 0.45, 2.3, 3.1); } else camera.position.set(look.x * 0.45, 1.35, 2.75);
  camera.lookAt(look);
  head.position.copy(camera.position); head.quaternion.copy(camera.quaternion);
}

// ---------- Main loop ----------
const clock = new THREE.Clock();
function tick(_, frame) {
  if (renderer.xr.isPresenting && !frame) return; // a leftover page frame, which must not use up the time
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  let live = true;
  if (renderer.xr.isPresenting) live = updateAR(frame, dt); else updatePreview(dt);

  const playing = live && !(renderer.xr.isPresenting && (ar.menu || ar.mode !== 'driving'));
  input.nitro = playing && (powers.has('nitro') || run?.boost > 0); input.ice = car.onIce = playing && powers.has('ice');
  let heat = 0;
  if (live) {
    const walls = portals.transit || !solid() ? NO_WALLS : room.walls; car.update(dt, input, portals.transit ? NO_WALLS : course.forCar(walls), portals.transit ? NO_RAMPS : course);
    updatePortals(dt, playing);
    if (!solid() && ar.placed && !portals.transit) safe = safeSpot(safe, car, room.walls);
    const s = Math.sin(car.yaw), c = Math.cos(car.yaw), k = car.scale;
    heat = portals.transit ? 0 : clamp((car.rearSlip - 0.9) / 2, 0, 1); // nothing is left behind inside a wall
    if (car.raised) heat = 0; // nothing to mark or smoke up here
    const rubber = car.onIce ? 0 : heat; // no smoke or black marks on ice
    for (const i of [0, 1]) {
      const side = (i ? -0.083 : 0.083) * k, back = -0.125 * k;
      const x = car.x + c * side + s * back, z = car.z - s * side + c * back;
      const across = Math.abs(car.slip) > 0.9 ? [s, c] : [c, -s];
      skids.add(i, x, z, across[0] * 0.012 * k, across[1] * 0.012 * k, rubber * (drift.level ? 0.12 : 0.55), t); // the neon trail takes over during a drift
      if (Math.random() < rubber * dt * 55) smoke.emit(x, z, car.vx * k, car.vz * k, heat, k);
    }
    if (car.impact > 0.25) { sound.thud(car.impact); if (powers.has('shield')) fx.hit(car); }
    if (run && playing && !ar.drawing) updateRace(dt);
    updateScore(dt);
    if (playing) { updateAir(dt, chase.under); updateSize(dt); updatePowers(dt); updateHeli(dt); updatePolice(dt, rubber); }
  }
  const warm = fx.warm > 0, level = playing ? drift.level : 0, music = sound.music;
  music.update(dt, level);
  fx.update(dt, t, car, powers, { throttle: input.throttle, playing: playing && !portals.transit, heat, head, rain });
  heatFX.update(dt, t, car, level, !portals.transit && !car.raised && car.speed > 0.35, music.pulse, warm);
  updateCones(dt); smoke.update(dt); model.sync(car, input, dt, car.riding || car.y > 0 ? course.surface(car.x, car.z, (car.y + 0.05) * car.scale, below) : null);
  portalFX.update(dt, t, portals, car, renderer.xr.isPresenting, warm);
  policeFX.update(dt, t, chase, { car, head, smoke, playing, y: groundY(), warm });
  heliFX.update(dt, t, heli, { car, playing, y: groundY(), warm });
  trackFX.update(dt, { race: run, car, show: ghosts, warm });
  light.update(car, renderer.xr.isPresenting && ar.mode === 'light' && !ar.menu);
  sound.update(car, input.throttle, groundY(), live, head);

  const above = groundY() + 0.31 * Math.max(car.scale, 0.6) + car.y * car.scale;
  const hunted = live && chase.taking, racing = live && !!run; if (racing) showRace();
  if (hunted) {
    const step = k => Math.round(k * 40) / 40;
    chaseTag.show(chase.pot.toLocaleString('en-US'), chase.stars, step(chase.escape), step(chase.caught), chase.ready && t % 0.4 < 0.2, heli.lit);
  }
  for (const [tag, on, y] of [[totalTag, live && !hunted && !racing && !ar.drawing, above], [chaseTag, hunted, above + 0.03], [raceTag, racing, above + 0.03], [scoreTag, live && score.hold > 0, above + (racing ? 0.2 : hunted ? 0.17 : 0.115)]]) {
    tag.mesh.visible = on; tag.mesh.position.set(car.x, y, car.z); tag.mesh.lookAt(head.position);
  }
  renderer.render(scene, camera);
}

function resize() {
  if (renderer.xr.isPresenting) return;
  renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1 ? 70 : 50; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize(); enterPreview();
renderer.setAnimationLoop(tick);

// ---------- Entering AR ----------
let alive = null, watch = 0, news = '';
// Kept for the start screen, since nobody can read a console inside a headset.
function report(error) {
  const text = `${error?.name ?? 'Error'}: ${error?.message ?? error}`.slice(0, 160);
  if (text !== report.last) { report.last = text; console.error(error); save('rc-drift-problem', text); }
}
function followOrigin(space) {
  // Holding the Meta button moves the origin, so ask for a new spot.
  space.addEventListener('reset', () => { if (!pin.anchor) light.lamp = null; room.reset(); skids.clear(); fx.clear(); heatFX.clear(); portalFX.clear(); startPlacing(); known = known.filter(p => p.anchor); for (const p of known) p.pose = null; place = null; });
}
function keepAlive(session) {
  alive = new KeepAlive(session, {
    onError: report,
    // A new room scan can leave the old floor position dead, so ask the headset for a fresh one.
    onLost: () => session.requestReferenceSpace('local-floor').then(space => {
      if (renderer.xr.getSession() !== session) return;
      renderer.xr.setReferenceSpace(space); followOrigin(space); recallLamp(session); afterScan();
    }).catch(report),
    onGiveUp: () => { news = "The headset didn't hand the game back after the scan. Your new scan is saved, so just start again."; session.end().catch(report); },
  });
  session.addEventListener('visibilitychange', () => {
    if (session.visibilityState === 'hidden') ar.scanOpen = true;
    if (session.visibilityState !== 'visible' || !ar.scanning || !ar.scanOpen) return;
    ar.scanning = false; afterScan(); // back from the scan, whatever the headset said about it
  });
  clearInterval(watch); watch = setInterval(() => alive?.check(), 500);
}
renderer.domElement.addEventListener('webglcontextlost', () => {
  if (!renderer.xr.isPresenting) return;
  news = 'The headset ran out of graphics memory. Start again to carry on.'; renderer.xr.getSession().end().catch(report);
});
renderer.domElement.addEventListener('webglcontextrestored', () => { light.baked = ''; });

const button = $('enter'), status = $('status');
renderer.xr.addEventListener('sessionstart', () => {
  document.body.classList.add('in-ar'); preview.visible = false; scene.background = null;
  for (const o of cones.splice(0)) world.remove(o.mesh);
  clearRamps(); skids.clear(); fx.clear(); heatFX.clear(); portalFX.clear(); fx.warmUp(); recallLamp(renderer.xr.getSession()); room.reset(); room.setWalls([]); room.sides = []; room.roofs = room.floors = room.blocks = []; room.found = false;
  Object.assign(ar, { padSeen: false, seconds: 0, scanAsked: false, scanning: false, tipLeft: 0 }); startPlacing(); work = null; model.root.visible = false;
  seekPlace(renderer.xr.getSession()); followOrigin(renderer.xr.getReferenceSpace());
});
renderer.xr.addEventListener('sessionend', () => { alive?.stop(); alive = null; clearInterval(watch); document.body.classList.remove('in-ar'); keys.clear(); sound.silence(); enterPreview(); resize(); checkAR(); });

button.addEventListener('click', async () => {
  button.disabled = true; news = ''; sound.start();
  try {
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['local-floor'], optionalFeatures: ['plane-detection', 'mesh-detection', 'anchors'],
    });
    keepAlive(session);
    await renderer.xr.setSession(session);
    if (session.supportedFrameRates?.includes(90)) session.updateTargetFrameRate(90).catch(() => {});
  } catch (e) { status.textContent = `Couldn't start AR: ${e.message}`; }
  button.disabled = false;
});

async function checkAR() {
  const ok = await navigator.xr?.isSessionSupported('immersive-ar').catch(() => false);
  button.hidden = !ok;
  status.textContent = news || (ok ? 'Stand somewhere with clear floor, controllers in hand.'
    : !isSecureContext ? 'AR needs the https:// address. Check the one shown on your Mac.'
    : 'This is the preview. Open this page in your Quest browser to drive on your real floor.');
  const problem = load('rc-drift-problem', ''); $('problem').hidden = !problem; $('problem').textContent = `Last problem: ${problem}`;
}
checkAR(); navigator.xr?.addEventListener?.('devicechange', checkAR);

if (new URLSearchParams(location.search).has('debug')) globalThis.rc = { get run() { return run; }, get place() { return place; }, get work() { return work; }, places, trackFX, raceTag, pickTrack, stopRace, toLine, startDrawing, drawTrack, endDrawing, menuItems, pad, heli, heliFX, course, rampFX, air, addRamp, Ramp, chase, policeFX, chaseTag, getAway, help,  portals, heatFX, portalFX, sound, rain, addPoints, drift, powers, fx, totalTag, scoreTag, choose, car, room, cones, score, ar, lift, grid, menu, menuState, model, world, scene, camera, light, pin, renderer, tick };
