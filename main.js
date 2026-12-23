import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { DriftCar } from './physics.js';
import { createCar, createCone } from './car.js';
import { SkidMarks, Smoke, Sound } from './effects.js';
import { Room } from './room.js';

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
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.65;
const camera = new THREE.PerspectiveCamera(50, 1, 0.03, 40);

// Everything on the floor lives in `world`, which sits at the real floor's height.
const world = new THREE.Group(); scene.add(world);
const sun = new THREE.DirectionalLight('#fff6ea', 1.9);
sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 5; sun.shadow.bias = -0.0004;
Object.assign(sun.shadow.camera, { left: -0.55, right: 0.55, top: 0.55, bottom: -0.55, near: 0.2, far: 4 });
world.add(sun, sun.target);
const shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  new THREE.ShadowMaterial({ opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
shade.position.y = 0.0008; shade.receiveShadow = true; world.add(shade);

const car = new DriftCar(), model = createCar();
const skids = new SkidMarks(), smoke = new Smoke(), sound = new Sound(), room = new Room();
world.add(model.root, skids.mesh, smoke.mesh, room.outline);
scene.add(room.occluders);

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
const help = textPanel(1100, 760, 0.85, (g, w, h, title, note) => {
  g.fillStyle = 'rgba(14,16,20,.88)'; g.beginPath(); g.roundRect(0, 0, w, h, 44); g.fill();
  g.fillStyle = '#fff'; g.font = `700 58px ${FONT}`; g.fillText(title, 60, 100);
  g.fillStyle = '#ffcf5c'; g.font = `500 34px ${FONT}`; g.fillText(note, 60, 156);
  const rows = [['Right trigger', 'Throttle'], ['Left trigger', 'Brake, then reverse'], ['Either stick', 'Steer'],
    ['Right grip', 'Handbrake'], ['A', 'Drop a cone where you point'], ['B', 'Move the car'], ['X', 'Change paint'],
    ['Y', 'Change size'], ['Press left stick', 'Show or hide this']];
  rows.forEach(([key, does], i) => {
    const y = 232 + i * 58;
    g.fillStyle = '#35e0ff'; g.font = `700 36px ${FONT}`; g.fillText(key, 60, y);
    g.fillStyle = '#eef1f5'; g.font = `500 36px ${FONT}`; g.fillText(does, 430, y);
  });
});
const scoreTag = textPanel(640, 200, 0.42, (g, w, h, main, sub) => {
  g.textAlign = 'center'; g.lineJoin = 'round';
  g.font = `italic 800 110px ${FONT}`; g.lineWidth = 16; g.strokeStyle = 'rgba(10,12,16,.85)';
  g.strokeText(main, w / 2, 105); g.fillStyle = '#fff'; g.fillText(main, w / 2, 105);
  g.font = `700 46px ${FONT}`; g.lineWidth = 12; g.strokeText(sub, w / 2, 172); g.fillStyle = '#ffcf5c'; g.fillText(sub, w / 2, 172);
});

// ---------- Drift score ----------
const readBest = () => { try { return +localStorage.getItem('rc-drift-best') || 0; } catch { return 0; } };
const score = { run: 0, best: readBest(), idle: 0, hold: 0 };
function updateScore(dt) {
  const angle = Math.abs(car.slip) * 180 / Math.PI;
  if (car.impact > 0.5 && score.run > 0) { endRun('CRASH'); return; }
  if (angle > 14 && car.speed > 0.6) {
    score.idle = 0; score.run += angle * car.speed * dt * 4;
    if (score.run > 60) { scoreTag.show(String(Math.round(score.run / 10) * 10), `${Math.round(angle / 5) * 5}° DRIFT`); score.hold = 1; }
  } else if (score.run > 0 && (score.idle += dt) > 0.8) endRun('NICE');
  score.hold -= dt;
}
function endRun(word) {
  const points = Math.round(score.run / 10) * 10; score.run = score.idle = 0;
  if (points < 100) return;
  const record = word !== 'CRASH' && points > score.best;
  if (record) { score.best = points; try { localStorage.setItem('rc-drift-best', points); } catch { /* private mode */ } }
  scoreTag.show(String(points), record ? 'NEW BEST' : `${word} · BEST ${score.best}`); score.hold = 2;
}

// ---------- Cones ----------
function dropCone(x, z) {
  const mesh = cones.length >= MAX_CONES ? cones.shift().mesh : createCone();
  mesh.rotation.set(0, 0, 0); mesh.scale.setScalar(car.scale); world.add(mesh);
  cones.push({ mesh, x, z, y: 0, vx: 0, vz: 0, vy: 0, tip: 0, axis: new THREE.Vector3(1, 0, 0), spin: 0 });
}
function updateCones(dt) {
  const s = Math.sin(car.yaw), c = Math.cos(car.yaw), k = car.scale;
  for (const o of cones) {
    const dx = o.x - car.x, dz = o.z - car.z, along = dx * s + dz * c, side = dx * c - dz * s, r = 0.03 * o.mesh.scale.x;
    const nearA = clamp(along, -0.215 * k, 0.215 * k), nearS = clamp(side, -0.095 * k, 0.095 * k);
    if (Math.hypot(along - nearA, side - nearS) < r) {
      const vx = car.vx * k + car.yawRate * dz, vz = car.vz * k - car.yawRate * dx, hit = Math.hypot(vx, vz);
      if (hit > 0.15) {
        const d = Math.hypot(dx, dz) || 1;
        o.vx = vx * 1.15 + dx / d * 0.25; o.vz = vz * 1.15 + dz / d * 0.25; o.vy = Math.min(0.9, hit * 0.4);
        o.axis.set(o.vz, 0, -o.vx).normalize(); o.falling = true; o.spin = (Math.random() - 0.5) * 8;
        car.vx *= 0.97; car.vz *= 0.97; sound.thud(0.5);
      }
    }
    if (!o.falling) { o.mesh.position.set(o.x, 0, o.z); continue; }
    o.x += o.vx * dt; o.z += o.vz * dt; o.vy -= 9.81 * dt; o.y += o.vy * dt;
    if (o.y <= 0) { o.y = 0; o.vy = Math.abs(o.vy) > 0.4 ? -o.vy * 0.35 : 0; const f = Math.exp(-3.5 * dt); o.vx *= f; o.vz *= f; o.spin *= f; }
    for (const w of room.walls) {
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
const keys = new Set();
const NONE = { throttle: 0, brake: 0, steer: 0, handbrake: false };
let input = { ...NONE }, keySteer = 0;
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (/^(Arrow|Space$)/.test(e.code)) e.preventDefault();
  if (!e.repeat && !renderer.xr.isPresenting) {
    sound.start();
    if (e.code === 'KeyR') placePreview();
    if (e.code === 'KeyP') model.nextPaint();
    if (e.code === 'KeyC') dropCone(car.x + Math.sin(car.yaw) * 0.8, car.z + Math.cos(car.yaw) * 0.8);
  }
  keys.add(e.code);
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
  for (const s of session.inputSources) if (s.gamepad?.axes.length >= 4 && s.handedness !== 'none') pads[s.handedness] = s;
  const button = (side, i) => pads[side]?.gamepad.buttons[i];
  for (const [name, side, i] of [['trigger', 'right', 0], ['a', 'right', 4], ['b', 'right', 5], ['x', 'left', 4], ['y', 'left', 5], ['stick', 'left', 3]])
    if (button(side, i)?.pressed) { pressed.add(name); if (!held.has(name)) now[name] = true; }
  held = pressed;
  const axis = side => { const v = pads[side]?.gamepad.axes[2] ?? 0, a = Math.max(0, Math.abs(v) - 0.12) / 0.88; return Math.sign(v) * a ** 1.4; };
  const l = axis('left'), r = axis('right');
  return {
    pads, now, found: Object.keys(pads).length > 0,
    drive: {
      throttle: button('right', 0)?.value ?? 0, brake: button('left', 0)?.value ?? 0,
      steer: -(Math.abs(l) > Math.abs(r) ? l : r), handbrake: (button('right', 1)?.value ?? 0) > 0.5,
    },
  };
}
const buzz = (source, power, ms) => source?.gamepad.hapticActuators?.[0]?.pulse(clamp(power, 0, 1), ms);

// ---------- Placing in AR ----------
const ar = { mode: 'placing', aim: null, helpOn: true, seconds: 0, waitRelease: false };
const head = new THREE.Object3D(), hand = new THREE.Object3D();
const setPose = (o, pose) => { o.position.copy(pose.transform.position); o.quaternion.copy(pose.transform.orientation); };

function aimAtFloor(frame, space, source) {
  const pose = source && frame.getPose(source.targetRaySpace, space);
  if (!pose) return null;
  setPose(hand, pose);
  const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(hand.quaternion);
  if (dir.y > -0.05) return null;
  const t = (room.floorY - hand.position.y) / dir.y;
  return t > 0 && t < 8 ? hand.position.clone().addScaledVector(dir, t) : null;
}

function startPlacing() { ar.mode = 'placing'; ar.aim = null; skids.last = [null, null]; score.run = 0; }

function putHelpInFront() {
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(head.quaternion).setY(0).normalize();
  help.mesh.position.copy(head.position).addScaledVector(f, 1.35); help.mesh.position.y -= 0.12;
  help.mesh.lookAt(head.position);
}

function updateAR(frame, dt) {
  const session = renderer.xr.getSession(), space = renderer.xr.getReferenceSpace();
  const view = frame.getViewerPose(space); if (view) setPose(head, view);
  room.scan(frame, space, dt); world.position.y = room.floorY;
  const { pads, now, found, drive } = readPads(session);
  ar.seconds += dt;
  if (view && !ar.helpPlaced) { putHelpInFront(); ar.helpPlaced = true; }

  const aim = aimAtFloor(frame, space, pads.right);
  if (now.x) model.nextPaint();
  if (now.y) car.scale = SIZES[(SIZES.indexOf(car.scale) + 1) % SIZES.length];
  if (now.stick) { ar.helpOn = !ar.helpOn; if (ar.helpOn) putHelpInFront(); }
  if (now.a && aim) { dropCone(aim.x, aim.z); buzz(pads.right, 0.3, 30); }
  if (now.b) startPlacing();

  const placing = ar.mode === 'placing';
  if (placing && aim) {
    ar.aim = aim;
    const yaw = Math.atan2(aim.x - head.position.x, aim.z - head.position.z);
    car.place(aim.x, aim.z, yaw);
    if (now.trigger) { ar.mode = 'driving'; ar.waitRelease = true; ar.helpOn = false; buzz(pads.right, 0.6, 60); }
  }
  // The squeeze that placed the car should not also launch it.
  if (ar.waitRelease && drive.throttle < 0.1) ar.waitRelease = false;
  input = placing || !view ? { ...NONE } : { ...drive, throttle: ar.waitRelease ? 0 : drive.throttle };

  const live = ar.mode === 'driving';
  model.root.visible = live || !!ar.aim;
  ring.visible = !live && !!ar.aim; room.outline.visible = !live;
  ring.position.set(car.x, 0.004, car.z); ring.rotation.y = car.yaw; ring.scale.setScalar(car.scale);
  ray.visible = !live && !!aim;
  if (ray.visible) { ray.position.copy(hand.position); ray.quaternion.copy(hand.quaternion); ray.scale.z = hand.position.distanceTo(aim); }

  help.mesh.visible = ar.helpOn || !found;
  help.show(live ? 'Controls' : 'Point at the floor, pull right trigger',
    !found ? 'Pick up your Touch controllers to drive.'
      : room.found ? 'Room found. The car will hit your walls and furniture.'
      : ar.seconds < 3 ? 'Looking for your room…' : 'No room scan. Run Space setup in Quest settings to get walls.');
  if (car.impact > 0.4) { buzz(pads.left, car.impact * 0.4, 90); buzz(pads.right, car.impact * 0.4, 90); }
  else if (Math.abs(car.slip) > 0.3 && car.speed > 0.6) buzz(pads.right, 0.08, 20);
  return live;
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
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.9 })); m.position.set(x, y, z); preview.add(m);
  };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, D * 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: wood, roughness: 0.7 }));
  preview.add(floor);
  put(W * 2, 2.6, 0.1, '#cfd3d6', 0, 1.3, -D - 0.05); put(0.1, 2.6, D * 2, '#c3c8cc', -W - 0.05, 1.3, 0); put(0.1, 2.6, D * 2, '#c3c8cc', W + 0.05, 1.3, 0);
  put(SOFA.w, 0.40, SOFA.d, '#3f5a63', SOFA.x, 0.20, SOFA.z); put(SOFA.w, 0.42, 0.22, '#385058', SOFA.x, 0.58, SOFA.z - 0.29);
  for (const side of [-1, 1]) put(0.2, 0.58, SOFA.d + 0.02, '#385058', SOFA.x + side * (SOFA.w / 2 - 0.095), 0.29, SOFA.z);
}
const look = new THREE.Vector3(0, 0.05, 0);
function placePreview() { car.scale = 1; car.place(-1.5, 1.2, Math.PI / 2); skids.last = [null, null]; score.run = 0; }
function enterPreview() {
  preview.visible = true; ring.visible = ray.visible = room.outline.visible = help.mesh.visible = false; model.root.visible = true;
  scene.background = new THREE.Color('#dfe3e6'); room.floorY = 0; world.position.y = 0;
  for (const o of cones.splice(0)) world.remove(o.mesh);
  room.occluders.clear(); room.setWalls(previewWalls); skids.clear(); placePreview();
  for (const [x, z] of [[-0.2, 0.5], [1.3, 0.5]]) dropCone(x, z);
}
function updatePreview(dt) {
  input = readKeys(dt);
  look.lerp(new THREE.Vector3(car.x * 0.75, 0.05, car.z * 0.75), 1 - Math.exp(-dt * 3));
  camera.position.set(look.x * 0.45, 1.35, 2.75); camera.lookAt(look);
  head.position.copy(camera.position); head.quaternion.copy(camera.quaternion);
}

// ---------- Main loop ----------
const clock = new THREE.Clock();
function tick(_, frame) {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  let live = true;
  if (renderer.xr.isPresenting) { if (!frame) return; live = updateAR(frame, dt); } else updatePreview(dt);

  if (live) {
    car.update(dt, input, room.walls);
    const s = Math.sin(car.yaw), c = Math.cos(car.yaw), k = car.scale;
    const heat = clamp((car.rearSlip - 0.9) / 2, 0, 1);
    for (const i of [0, 1]) {
      const side = (i ? -0.083 : 0.083) * k, back = -0.125 * k;
      const x = car.x + c * side + s * back, z = car.z - s * side + c * back;
      const across = Math.abs(car.slip) > 0.9 ? [s, c] : [c, -s];
      skids.add(i, x, z, across[0] * 0.012 * k, across[1] * 0.012 * k, heat * 0.55, t);
      if (Math.random() < heat * dt * 55) smoke.emit(x, z, car.vx * k, car.vz * k, heat, k);
    }
    if (car.impact > 0.25) sound.thud(car.impact);
    updateScore(dt);
  }
  updateCones(dt); smoke.update(dt); model.sync(car, input, dt);
  sun.position.set(car.x + 0.5, 1.7, car.z + 0.45); sun.target.position.set(car.x, 0, car.z);
  shade.position.x = car.x - 0.1; shade.position.z = car.z - 0.1;
  sound.update(car, input.throttle, room.floorY, live, head);

  scoreTag.mesh.visible = live && score.hold > 0;
  scoreTag.mesh.position.set(car.x, room.floorY + 0.36 * Math.max(car.scale, 0.6), car.z); scoreTag.mesh.lookAt(head.position);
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
const button = $('enter'), status = $('status');
renderer.xr.addEventListener('sessionstart', () => {
  document.body.classList.add('in-ar'); preview.visible = false; scene.background = null;
  for (const o of cones.splice(0)) world.remove(o.mesh);
  skids.clear(); room.reset(); room.setWalls([]); room.found = false;
  Object.assign(ar, { helpOn: true, helpPlaced: false, seconds: 0 }); startPlacing(); model.root.visible = false;
  // Holding the Meta button moves the origin, so ask for a new spot.
  renderer.xr.getReferenceSpace().addEventListener('reset', () => { room.reset(); skids.clear(); startPlacing(); ar.helpPlaced = false; });
});
renderer.xr.addEventListener('sessionend', () => { document.body.classList.remove('in-ar'); keys.clear(); sound.silence(); enterPreview(); resize(); checkAR(); });

button.addEventListener('click', async () => {
  button.disabled = true; sound.start();
  try {
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['local-floor'], optionalFeatures: ['plane-detection', 'mesh-detection'],
    });
    await renderer.xr.setSession(session);
    if (session.supportedFrameRates?.includes(90)) session.updateTargetFrameRate(90).catch(() => {});
  } catch (e) { status.textContent = `Couldn't start AR: ${e.message}`; }
  button.disabled = false;
});

async function checkAR() {
  const ok = await navigator.xr?.isSessionSupported('immersive-ar').catch(() => false);
  button.hidden = !ok;
  status.textContent = ok ? 'Stand somewhere with clear floor, controllers in hand.'
    : !isSecureContext ? 'AR needs the https:// address. Check the one shown on your Mac.'
    : 'This is the preview. Open this page in your Quest browser to drive on your real floor.';
}
checkAR(); navigator.xr?.addEventListener?.('devicechange', checkAR);

if (new URLSearchParams(location.search).has('debug')) globalThis.rc = { car, room, cones, score, ar, scene, camera, shade, help, renderer, tick };
