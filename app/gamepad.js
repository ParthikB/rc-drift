// An ordinary gamepad, plugged into the headset or the computer. Touch controllers don't come through here.

// Button numbers in the browser's standard layout, which is an Xbox pad's.
const BUTTON = { handbrake: 0, pick: 0, back: 1, escape: 3, brake: 6, throttle: 7, options: 9, up: 12, down: 13, left: 14, right: 15 };
const WAYS = ['up', 'down', 'left', 'right'], REPEAT = { first: 0.38, then: 0.13 }; // a held direction keeps stepping, in seconds
const NOT_A_PAD = /oculus|quest|openxr|touch (plus|pro|controller)|\bhand\b/i; // the headset's own controllers, in case they show up here too
const STILL = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const past = (v, dead) => Math.max(0, Math.abs(v) - dead) / (1 - dead);

export class Pad {
  // list: where the browser keeps its gamepads.
  constructor(list = () => globalThis.navigator?.getGamepads?.() ?? []) { Object.assign(this, { list, pad: null, held: new Set(), using: false, busy: 0, power: 0, way: null, next: 0 }); }

  get found() { return !!this.pad; }
  get name() { return (this.pad?.id ?? '').replace(/\(.*$/, '').trim() || 'Gamepad'; }
  // The buttons may be in the wrong places: the pad isn't in its Xbox mode.
  get odd() { return !!this.pad && this.pad.mapping !== 'standard'; }

  // Is a button being held down?
  down(name) { return this.held.has(name); }

  // Call every frame. Gives the driving, and which buttons went down since the last call. now.way: a step through the menu.
  // using: true from when the pad is touched until something else is (set it to false then).
  read(awake = true, dt = 0) {
    let pads = []; try { pads = [...this.list()].filter(p => p && p.connected !== false && p.mapping !== 'xr-standard' && !NOT_A_PAD.test(p.id)); } catch { /* not allowed here */ }
    // With more than one, the last one touched.
    const touched = p => p.buttons.some(b => b.pressed || b.value > 0.3) || p.axes.slice(0, 2).some(a => Math.abs(a) > 0.35);
    const now = {}, active = pads.find(touched);
    this.pad = active ?? pads.find(p => p.index === this.pad?.index) ?? pads[0] ?? null;
    if (!this.pad || !awake) { this.held.clear(); this.way = null; return { now, drive: { ...STILL } }; }
    if (active) this.using = true;
    const { buttons, axes } = this.pad, value = name => { const b = buttons[BUTTON[name]]; return b ? clamp(Math.max(b.value ?? 0, b.pressed && !b.value ? 1 : 0), 0, 1) : 0; };
    for (const name of ['escape', 'options', 'pick', 'back']) if (value(name) > 0.5) { if (!this.held.has(name)) now[name] = true; this.held.add(name); } else this.held.delete(name);
    const x = axes[0] ?? 0, y = axes[1] ?? 0, pushed = Math.max(Math.abs(x), Math.abs(y)) > (this.way ? 0.4 : 0.6);
    const way = WAYS.find(name => value(name) > 0.5) ?? (!pushed ? null : Math.abs(x) > Math.abs(y) ? x > 0 ? 'right' : 'left' : y > 0 ? 'down' : 'up');
    if (way !== this.way) { this.way = way; this.next = REPEAT.first; if (way) now.way = way; }
    else if (way && (this.next -= dt) <= 0) { this.next += REPEAT.then; now.way = way; }
    return { now, drive: { throttle: past(value('throttle'), 0.04), brake: past(value('brake'), 0.04), steer: -Math.sign(x) * Math.min(1, past(x, 0.12)) ** 1.4, handbrake: value('handbrake') > 0.5 } };
  }

  // power: 0 to 1. A weak rumble never cuts off a stronger one.
  rumble(power, ms, time = performance.now()) {
    if (!this.pad || !this.using || (time < this.busy && power <= this.power)) return;
    const k = clamp(power, 0, 1); this.busy = time + ms; this.power = power;
    try {
      const { vibrationActuator: v, hapticActuators: h } = this.pad;
      if (v?.playEffect) v.playEffect('dual-rumble', { duration: ms, strongMagnitude: k, weakMagnitude: k * 0.7 })?.catch?.(() => {}); else h?.[0]?.pulse?.(k, ms)?.catch?.(() => {});
    } catch { /* this pad can't */ }
  }
}

// Two sets of controls at once: whichever is pushed further wins.
export const blend = (a, b) => ({
  ...a, throttle: Math.max(a.throttle, b.throttle), brake: Math.max(a.brake, b.brake), steer: Math.abs(b.steer) > Math.abs(a.steer) ? b.steer : a.steer, handbrake: a.handbrake || b.handbrake,
});
