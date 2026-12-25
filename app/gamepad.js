// An ordinary gamepad, plugged into the headset or the computer. Touch controllers don't come through here.

// Button numbers in the browser's standard layout, which is an Xbox pad's.
const BUTTON = { handbrake: 0, escape: 3, brake: 6, throttle: 7, options: 9 };
const NOT_A_PAD = /oculus|quest|openxr|touch (plus|pro|controller)|\bhand\b/i; // the headset's own controllers, in case they show up here too
const STILL = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const past = (v, dead) => Math.max(0, Math.abs(v) - dead) / (1 - dead);

export class Pad {
  // list: where the browser keeps its gamepads.
  constructor(list = () => globalThis.navigator?.getGamepads?.() ?? []) { Object.assign(this, { list, pad: null, held: new Set(), using: false, busy: 0, power: 0 }); }

  get found() { return !!this.pad; }
  get name() { return (this.pad?.id ?? '').replace(/\(.*$/, '').trim() || 'Gamepad'; }
  // The buttons may be in the wrong places: the pad isn't in its Xbox mode.
  get odd() { return !!this.pad && this.pad.mapping !== 'standard'; }

  // Call every frame. Gives the driving, and which buttons went down since the last call.
  // using: true from when the pad is touched until something else is (set it to false then).
  read(awake = true) {
    let pads = []; try { pads = [...this.list()].filter(p => p && p.connected !== false && p.mapping !== 'xr-standard' && !NOT_A_PAD.test(p.id)); } catch { /* not allowed here */ }
    // With more than one, the last one touched.
    const touched = p => p.buttons.some(b => b.pressed || b.value > 0.3) || p.axes.slice(0, 2).some(a => Math.abs(a) > 0.35);
    const now = {}, active = pads.find(touched);
    this.pad = active ?? pads.find(p => p.index === this.pad?.index) ?? pads[0] ?? null;
    if (!this.pad || !awake) { this.held.clear(); return { now, drive: { ...STILL } }; }
    if (active) this.using = true;
    const { buttons, axes } = this.pad, value = name => { const b = buttons[BUTTON[name]]; return b ? clamp(Math.max(b.value ?? 0, b.pressed && !b.value ? 1 : 0), 0, 1) : 0; };
    for (const name of ['escape', 'options']) if (value(name) > 0.5) { if (!this.held.has(name)) now[name] = true; this.held.add(name); } else this.held.delete(name);
    const x = axes[0] ?? 0;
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
