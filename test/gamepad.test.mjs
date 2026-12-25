import test from 'node:test';
import assert from 'node:assert/strict';
import { Pad, blend } from '../app/gamepad.js';

const make = (extra = {}) => ({ id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), ...extra });
const press = (p, i, value = 1) => { p.buttons[i] = { pressed: value > 0, value }; };

test('triggers drive, the stick steers the way it points, and A is the handbrake', () => {
  const g = make(), pad = new Pad(() => [null, g]); assert.deepEqual(pad.read().drive, { throttle: 0, brake: 0, steer: -0, handbrake: false });
  press(g, 7, 0.5); press(g, 6, 1); press(g, 0); g.axes[0] = 1;
  const { drive } = pad.read(); assert.ok(drive.throttle > 0.4 && drive.throttle < 0.5); assert.equal(drive.brake, 1); assert.equal(drive.steer, -1); assert.equal(drive.handbrake, true);
  g.axes[0] = 0.08; assert.equal(Math.abs(pad.read().drive.steer), 0, 'a worn stick does not pull'); assert.equal(pad.name, 'Xbox 360 Controller'); assert.equal(pad.odd, false);
});

test('a trigger that is only a button still gives full throttle', () => { const g = make(); g.buttons[7] = { pressed: true, value: 0 }; assert.equal(new Pad(() => [g]).read().drive.throttle, 1); });

test('Y and Start count once for each press', () => {
  const g = make(), pad = new Pad(() => [g]); press(g, 3); press(g, 9); assert.deepEqual(pad.read().now, { escape: true, options: true }); assert.deepEqual(pad.read().now, {});
  press(g, 3, 0); pad.read(); press(g, 3); assert.deepEqual(pad.read().now, { escape: true });
});

test("the headset's own controllers, missing pads and blocked pages are not gamepads", () => {
  for (const list of [() => [], () => [null, null], () => { throw new Error('blocked'); }, () => [make({ id: 'Oculus Touch (Right)' })], () => [make({ mapping: 'xr-standard', id: '' })], () => [make({ connected: false })]]) {
    const pad = new Pad(list); assert.equal(pad.read().drive.throttle, 0); assert.equal(pad.found, false); pad.rumble(1, 100);
  }
});

test('picks the pad being used, lets go when it is unplugged, and rests while the headset menu is open', () => {
  const a = make(), b = make({ index: 1, id: 'Other' }); let all = [a, b]; const pad = new Pad(() => all); pad.read(); assert.equal(pad.using, false);
  press(b, 7); assert.equal(pad.read().drive.throttle, 1); assert.equal(pad.name, 'Other'); assert.equal(pad.using, true);
  press(b, 7, 0); pad.read(); assert.equal(pad.name, 'Other'); press(b, 7); assert.equal(pad.read(false).drive.throttle, 0);
  all = []; assert.equal(pad.read().drive.throttle, 0); assert.equal(pad.found, false);
});

test('rumbles while in use, and a weak one does not cut off a strong one', () => {
  const done = [], g = make({ vibrationActuator: { playEffect: (type, o) => { done.push(o.strongMagnitude); return Promise.reject(new Error('busy')); } } }), pad = new Pad(() => [g]); pad.read(); pad.rumble(1, 100, 0); assert.deepEqual(done, []);
  press(g, 0); pad.read(); pad.rumble(0.8, 100, 0); pad.rumble(0.2, 100, 50); pad.rumble(0.9, 100, 60); pad.rumble(0.2, 100, 500); assert.deepEqual(done, [0.8, 0.9, 0.2]);
});

test('two sets of controls work together', () => {
  assert.deepEqual(blend({ throttle: 0, brake: 0.2, steer: -0.1, handbrake: false }, { throttle: 0.7, brake: 0, steer: 0.5, handbrake: true }), { throttle: 0.7, brake: 0.2, steer: 0.5, handbrake: true });
});

test('a direction steps once, waits, then repeats, from the stick or the D-pad', () => {
  const p = { id: 'Xbox', index: 0, mapping: 'standard', axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }, pad = new Pad(() => [p]), steps = n => Array.from({ length: n }, () => pad.read(true, 0.05).now.way).filter(Boolean);
  p.axes[1] = 0.9; assert.deepEqual(steps(1), ['down']); assert.deepEqual(steps(6), []); assert.ok(steps(10).length >= 3); p.axes[1] = 0; assert.deepEqual(steps(3), []);
  p.buttons[14] = { pressed: true, value: 1 }; assert.deepEqual(steps(3), ['left']);
  p.buttons[0] = { pressed: true, value: 1 }; assert.equal(pad.read(true, 0.05).now.pick, true); assert.equal(pad.read(true, 0.05).now.pick, undefined); assert.ok(pad.down('pick')); p.buttons[1] = { pressed: true, value: 1 }; assert.ok(pad.read().now.back);
});
