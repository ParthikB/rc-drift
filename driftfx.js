import * as THREE from 'three';
import { SkidMarks, Smoke } from './effects.js';
import { GLOW, floorRing } from './particles.js';

const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const LIFE = 3;
export const RAINBOW = Array.from({ length: 12 }, (_, i) => new THREE.Color().setHSL(i / 12, 1, 0.6));
// One colour for each link: the paint's own glow first, then hotter.
export const HEAT = [null, null, '#38e8ff', '#ffd23e', '#ff7a1a', '#ff4fd8'];
const hue = 'clamp(abs(fract(v + vec3(0., .667, .333)) * 6. - 3.) - 1., 0., 1.)';

// Glowing tyre trails. The strength of a mark is the drift level it was made at, out of 5.
const NEON = tint => ({ life: LIFE, fade: LIFE, width: 0.026, ...GLOW, uniforms: { tint, beat: { value: 0 } }, head: 'uniform vec3 tint; uniform float beat;', fragment: `
  float left = a / max(strength, .01), level = strength * 5., d = abs(edge * 2. - 1.);
  if (left < .01) discard;
  float v = (1. - left) * 1.5 - now * .5; vec3 rainbow = ${hue};
  vec3 c = mix(tint, vec3(.10, .80, 1.), smoothstep(1.2, 1.9, level));
  c = mix(c, vec3(1., .74, .08), smoothstep(2.2, 2.9, level)); c = mix(c, vec3(1., .30, .04), smoothstep(3.2, 3.9, level));
  c = mix(c, rainbow, smoothstep(4.2, 4.8, level));
  float core = exp(-d * d * 26.), halo = exp(-d * d * 3.6) * smoothstep(1., .6, d), s = pow(left, .8) * (.80 + .30 * strength);
  s *= 1. + beat * .5 * strength;
  gl_FragColor = vec4((c * (halo * .9 + core * .6) + core * .75) * s, clamp(halo * .45 + core * .5, 0., 1.) * min(s, 1.));` });

const BLAZE = { ...GLOW, uniforms: { now: { value: 0 }, full: { value: 0 } }, head: 'uniform float now, full;', fragment: `
  float r = length(q) * 2., s = a * smoothstep(1., .0, r) * 2.; if (s < .006) discard;
  float v = seed * .16 + now * .25; vec3 rainbow = ${hue};
  vec3 c = mix(mix(vec3(1., .26, .03), vec3(1., .78, .20), smoothstep(.1, .3, a)), rainbow, full) + vec3(.55) * smoothstep(.45, 0., r) * a;
  gl_FragColor = vec4(c * s, s * .45);` };

// What a drift looks like as its links add up.
export class DriftFX {
  constructor(fx, model) {
    this.fx = fx; this.model = model; this.level = 0; this.due = 0; this.now = 0;
    this.tint = { value: new THREE.Color() }; this.neon = NEON(this.tint);
    this.trails = new SkidMarks(900, this.neon); this.trails.mesh.renderOrder = 2;
    this.blaze = new Smoke(150, BLAZE); this.blaze.mesh.renderOrder = 6;
    this.aura = floorRing(1.15, 'k * (.55 * pow(max(0., 1. - r), 1.5) + smoothstep(.09, .0, abs(r - .62 - .10 * sin(turn * 37.7 + now * 5.) * .3)) * .5)');
    this.group = new THREE.Group(); this.group.add(this.trails.mesh, this.blaze.mesh, this.aura);
    this.color = new THREE.Color();
  }

  levelUp(car, level) {
    const x = car.x, z = car.z;
    this.fx.burst(x, z, HEAT[level], 0.55 + level * 0.16, 10 + level * 12);
    if (level < 5) return;
    // Full heat: a rainbow shower.
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * 6.283, s = rand(0.6, 2.4);
      this.fx.sparks.emit(x, 0.1, z, Math.sin(a) * s, rand(1, 3), Math.cos(a) * s, RAINBOW[i % 12], rand(0.6, 1.1));
    }
    this.fx.burst(x, z, '#ffffff', 1.5, 0);
  }

  lift() { this.trails.last = [null, null]; }
  clear() { this.trails.clear(); this.level = 0; }

  // level: 0 to 5. moving: false when there is nothing to leave behind.
  update(dt, now, car, level, moving, beat, warm) {
    this.level += (level - this.level) * (1 - Math.exp(-dt * (level > this.level ? 9 : 4))); if (this.level < 0.02) this.level = 0;
    const heat = this.level, k = car.scale, s = Math.sin(car.yaw), c = Math.cos(car.yaw), full = level === 5, spin = now * 0.45 % 1;
    this.tint.value.set(this.model.glowColor); this.neon.uniforms.beat.value = beat;
    this.trails.material.uniforms.now.value = now;
    this.blaze.mesh.material.uniforms.now.value = now; this.blaze.mesh.material.uniforms.full.value = full ? 1 : 0;
    this.model.setHeat(heat, spin, beat);

    this.color.set(HEAT[Math.max(2, Math.round(heat))] ?? '#fff'); if (full) this.color.setHSL(spin, 1, 0.6);
    this.aura.visible = heat > 2.5 || warm; this.aura.position.set(car.x, 0.0035 + car.y * k, car.z); this.aura.scale.setScalar(k * (0.75 + heat * 0.07 + beat * 0.12));
    const u = this.aura.material.uniforms; u.k.value = Math.max(0, heat - 2.5) * 0.3 * (0.65 + 0.35 * beat); u.now.value = now; u.color.value.copy(this.color);

    const on = moving && level > 0;
    for (const i of [0, 1]) {
      const side = (i ? -0.083 : 0.083) * k, back = -0.125 * k, x = car.x + c * side + s * back, z = car.z - s * side + c * back;
      const across = Math.abs(car.slip) > 0.9 ? [s, c] : [c, -s], w = this.neon.width * k * (0.7 + 0.16 * level);
      this.trails.add(i, x, z, across[0] * w, across[1] * w, on ? level / 5 : 0, now);
      if (on && level > 3 && Math.random() < dt * (level - 3) * 26) this.blaze.emit(x, z, car.vx * k * 0.35, car.vz * k * 0.35, full ? 1.25 : 1, (0.45 + 0.1 * level) * k);
    }
    this.due += on && level > 2 ? dt * (level - 2) * 34 : 0;
    while (this.due >= 1) {
      this.due--; const i = Math.random() < 0.5 ? 1 : -1, side = 0.083 * i * k, back = -0.14 * k, away = rand(0.4, 1.5);
      this.fx.sparks.emit(car.x + c * side + s * back, 0.012, car.z - s * side + c * back, car.vx * k * 0.35 - s * away + rand(-0.5, 0.5), rand(0.4, 1.7), car.vz * k * 0.35 - c * away + rand(-0.5, 0.5),
        full ? RAINBOW[Math.floor(Math.random() * 12)] : this.color.clone(), rand(0.3, 0.75));
    }
    this.blaze.update(dt);
  }
}
