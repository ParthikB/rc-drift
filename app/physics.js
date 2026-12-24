// Drift car physics. Metres, seconds, radians. Forward is +Z at yaw 0, left is +X.
// Speeds and forces are those of a 1:10 car; `scale` shrinks how far it travels.

export const CAR = {
  length: 0.43, width: 0.19, wheelRadius: 0.032,
  front: 0.132, rear: 0.125,       // axle distances from the centre of mass
};

const G = 9.81;
const STEP = 1 / 480;

export const TUNE = {
  gripFront: 0.62, gripRear: 0.46, gripHandbrake: 0.34,
  slipFront: 0.28, slipRear: 0.42,  // slip speed (m/s) at which a tyre saturates
  wheelTop: 5.2,                    // rear wheel surface speed at full throttle
  reverseTop: 1.5,
  motor: 9, brake: 5.5,             // m/s² at the tyre
  wheelMass: 0.16,                  // rear wheel inertia relative to the car
  inertia: 0.0175,                  // yaw inertia / mass
  drag: 0.32, roll: 0.25,
  nitro: 3.2, nitroTop: 5,          // extra push (m/s²), up to this speed
  iceFront: 0.7, iceSide: 0.45, iceDrag: 0.3, // on ice: grip and drag left. Drive is kept, so the car glides,
  iceSpin: 2.6,                      // and spinning is damped harder, so it stays catchable
  steer: 0.56, steerLimit: 1.0, steerRate: 11,
  gyro: 0.92, yawDamp: 0.055,       // the drift gyro real RC drift cars carry
  gravity: 4.5,                     // m/s² in the air: less than half the real thing, so jumps have time to be fun
  spring: 1750, damper: 29,         // each wheel's suspension, per unit of mass
  tilt: 0.0175, lean: 0.006,        // how hard it is to pitch and roll, per unit of mass
};

// Where the car can touch the ground: four wheels, then its belly, nose and tail. Side, along, and clearance.
const TOUCH = [[0.083, CAR.front, 0], [-0.083, CAR.front, 0], [0.083, -CAR.rear, 0], [-0.083, -CAR.rear, 0], [0, 0, 0.014], [0, 0.2, 0.022], [0, -0.2, 0.022]];
const under = { h: 0, gx: 0, gz: 0 };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class DriftCar {
  // tune: anything in TUNE that this car does differently.
  constructor(tune) { this.scale = 1; this.tune = tune ? { ...TUNE, ...tune } : TUNE; this.place(0, 0, 0); }

  place(x, z, yaw) {
    Object.assign(this, {
      x, z, yaw, vx: 0, vz: 0, yawRate: 0, wheel: 0, steer: 0,
      forward: 0, left: 0, speed: 0, slip: 0, hitX: 0, hitZ: 0, rearSlip: 0, frontSlip: 0,
      accelForward: 0, accelLeft: 0, wheelTurn: 0, frontTurn: 0, impact: 0,
      // Off the floor: height, slope nose to tail and side to side, and seconds since anything touched the ground.
      y: 0, vy: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, flight: 0, landing: null, gripF: 1, gripR: 1, riding: false,
    });
  }

  get raised() { return this.y > 0.012; }

  // course: the ramps, if there are any.
  update(dt, input, walls = [], course = null) {
    this.impact = 0; this.landing = null;
    // Flat floor needs none of the up-and-down work.
    const riding = !!course && (this.y > 1e-3 || this.flight > 0 || course.near(this.x, this.z, 0.5 * this.scale + this.speed * dt));
    if (!riding && this.riding) Object.assign(this, { y: 0, vy: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, flight: 0, gripF: 1, gripR: 1 });
    this.riding = riding;
    const n = Math.max(1, Math.round(clamp(dt, 0, 0.1) / STEP));
    // A scanned room has thousands of segments, so only test the ones within reach this frame.
    const reach = (CAR.length + this.speed * dt) * this.scale + 0.2;
    walls = walls.filter(w => {
      const ex = w.bx - w.ax, ez = w.bz - w.az, px = this.x - w.ax, pz = this.z - w.az;
      const t = clamp((px * ex + pz * ez) / (ex * ex + ez * ez || 1), 0, 1);
      return Math.hypot(px - ex * t, pz - ez * t) < reach;
    });
    for (let i = 0; i < n; i++) {
      this.#tyres(STEP, input);
      if (riding) this.#ride(STEP, input, course);
      if (i % 2) this.#collide(walls);
    }
  }

  #tyres(dt, { throttle = 0, brake = 0, steer = 0, handbrake = false, nitro = false, ice = false }) {
    const T = this.tune, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const u = this.vx * s + this.vz * c;         // forward speed
    const v = this.vx * c - this.vz * s;         // leftward speed
    const r = this.yawRate, speed = Math.hypot(u, v);

    // The driver's steering plus the gyro, which points the wheels where the car is going.
    const travel = speed > 0.25 && u > -0.1 ? Math.atan2(v, Math.max(u, 0.05)) : 0;
    const assist = T.gyro * travel * clamp((speed - 0.25) / 0.6, 0, 1);
    const want = clamp(steer * T.steer + assist - T.yawDamp * r, -T.steerLimit, T.steerLimit);
    this.steer += clamp(want - this.steer, -T.steerRate * dt, T.steerRate * dt);

    // Weight moves to the rear under power and to the front under braking.
    const shift = clamp(this.accelForward * 0.018, -0.1, 0.1);
    const loadF = (0.49 - shift) * G * this.gripF, loadR = (0.51 + shift) * G * this.gripR;

    // Front tyres roll freely, so they only push sideways.
    const cd = Math.cos(this.steer), sd = Math.sin(this.steer);
    const vf = v + CAR.front * r;
    const sideF = vf * cd - u * sd;
    const push = -T.gripFront * (ice ? T.iceFront : 1) * loadF * Math.tanh(sideF / T.slipFront);
    let fu = -push * sd, fv = push * cd;
    let torque = CAR.front * push * cd;

    // Rear tyres share one grip budget between driving and holding the car sideways.
    const reversing = brake > 0.05 && u < 0.15 && throttle < 0.05;
    let drive;
    if (handbrake) drive = -clamp(this.wheel * 60, -14, 14);
    else if (reversing) drive = clamp((-brake * T.reverseTop - this.wheel) * 6, -T.motor * 0.5, T.motor * 0.5);
    else if (brake > 0.05) drive = -clamp(this.wheel * 30, -1, 1) * T.brake * brake;
    else if (throttle > 0.02) drive = clamp((throttle * T.wheelTop - this.wheel) * 7, -1.5, T.motor * throttle);
    else drive = -clamp(this.wheel * 4, -0.7, 0.7);

    const vr = v - CAR.rear * r;
    const slipU = this.wheel - u, slipV = -vr, slip = Math.hypot(slipU, slipV);
    const grip = (handbrake ? T.gripHandbrake : T.gripRear) * loadR;
    const k = slip > 1e-6 ? grip * Math.tanh(slip / T.slipRear) / slip : 0;
    const ru = k * slipU, rv = k * slipV * (ice ? T.iceSide : 1);
    this.wheel += (drive - ru) / T.wheelMass * dt;
    fu += ru; fv += rv;
    torque -= CAR.rear * rv;

    if (nitro && u < T.nitroTop) fu += T.nitro * throttle;
    const drag = T.drag * (ice ? T.iceDrag : 1);
    fu -= drag * u + T.roll * Math.tanh(u * 8) * this.gripR;
    fv -= drag * v;

    this.vx += (fu * s + fv * c) * dt;
    this.vz += (fu * c - fv * s) * dt;
    this.yawRate += torque / T.inertia * dt;
    this.yawRate *= 1 - (ice ? T.iceSpin : 0.9) * dt;
    this.yaw += this.yawRate * dt;
    this.x += this.vx * this.scale * dt;
    this.z += this.vz * this.scale * dt;

    const ease = 1 - Math.exp(-dt * 14);
    this.accelForward += (fu - this.accelForward) * ease;
    this.accelLeft += (fv - this.accelLeft) * ease;
    this.forward = u; this.left = v; this.speed = speed;
    this.slip = speed > 0.3 && u > 0 ? Math.atan2(v, u) : 0;
    this.rearSlip = slip;
    this.frontSlip = Math.abs(sideF);
    this.wheelTurn += this.wheel / CAR.wheelRadius * dt;
    this.frontTurn += u / CAR.wheelRadius * dt;
  }

  // Springs at each wheel follow the ground, and let go when it drops away. That is all a jump is.
  #ride(dt, { throttle = 0, brake = 0 }, course) {
    const T = this.tune, k = this.scale, s = Math.sin(this.yaw), c = Math.cos(this.yaw), sag = T.gravity / (4 * T.spring);
    let lift = 0, tip = 0, lean = 0, ax = 0, az = 0, front = 0, rear = 0;
    for (let i = 0; i < TOUCH.length; i++) {
      const [side, along, clear] = TOUCH[i], high = this.y + this.pitch * along + this.roll * side + clear;
      course.surface(this.x + (c * side + s * along) * k, this.z + (c * along - s * side) * k, (high + 0.05) * k, under);
      const deep = under.h / k - high + (i < 4 ? sag : 0); if (deep <= 0) continue;
      const rise = under.gx * this.vx + under.gz * this.vz, push = Math.max(0, T.spring * deep - T.damper * (this.vy + this.pitchRate * along + this.rollRate * side - rise));
      lift += push; tip += push * along; lean += push * side; ax -= push * under.gx; az -= push * under.gz;
      if (i < 2) front = 1; else if (i < 4) rear = 1;
    }
    this.gripF = front; this.gripR = rear;
    if (lift > 0) { if (this.flight > 0.05) this.landing = { time: this.flight, drop: -this.vy, tilt: Math.abs(tip) / lift }; this.flight = 0; }
    else {
      this.flight += dt;
      // In the air it levels itself along its path. Like a real RC car, throttle lifts the nose and brakes drop it.
      const want = clamp(this.vy / Math.max(this.speed, 1), -0.5, 0.5) * 0.6 + throttle * 0.06 - brake * 0.22;
      tip += ((want - this.pitch) * 30 - this.pitchRate * 7) * T.tilt; lean -= (this.roll * 40 + this.rollRate * 9) * T.lean;
    }
    this.vx += ax * dt; this.vz += az * dt; this.vy += (lift - T.gravity) * dt; this.y += this.vy * dt;
    this.pitchRate += tip / T.tilt * dt; this.pitch = clamp(this.pitch + this.pitchRate * dt, -1, 1);
    this.rollRate += lean / T.lean * dt; this.roll = clamp(this.roll + this.rollRate * dt, -0.8, 0.8);
  }

  // The body is three circles along its length; walls are floor-level line segments.
  #collide(walls) {
    const rad = CAR.width / 2 * this.scale;
    const reach = CAR.length / 2 * this.scale - rad;
    for (const w of walls) {
      const ex = w.bx - w.ax, ez = w.bz - w.az, len2 = ex * ex + ez * ez;
      if (len2 < 1e-8) continue;
      for (const off of [reach, 0, -reach]) {
        const ox = Math.sin(this.yaw) * off, oz = Math.cos(this.yaw) * off;
        const px = this.x + ox, pz = this.z + oz;
        const t = clamp(((px - w.ax) * ex + (pz - w.az) * ez) / len2, 0, 1);
        let nx = px - (w.ax + ex * t), nz = pz - (w.az + ez * t);
        const d = Math.hypot(nx, nz);
        if (d >= rad || d < 1e-9) continue;
        // A ramp's side is only as high as the ramp: no wall to a car that is up on it, or above it.
        if (w.ramp && ((this.y + this.pitch * off + 0.04) * this.scale > w.ha + (w.hb - w.ha) * t || w.ramp.has(this.x, this.z))) continue;
        nx /= d; nz /= d;
        this.x += nx * (rad - d); this.z += nz * (rad - d);

        // Impulse at the contact point, so a glancing hit also turns the car.
        const ax = (ox - nx * rad) / this.scale, az = (oz - nz * rad) / this.scale;
        const hit = (this.vx + this.yawRate * az) * nx + (this.vz - this.yawRate * ax) * nz;
        if (hit >= 0) continue;
        const arm = az * nx - ax * nz;
        const j = -(1 + 0.25) * hit / (1 + arm * arm / TUNE.inertia);
        this.vx += j * nx; this.vz += j * nz;
        this.yawRate += j * arm / TUNE.inertia * 0.6;
        if (-hit > this.impact) { this.impact = -hit; this.hitX = -nx; this.hitZ = -nz; }
      }
    }
  }
}
