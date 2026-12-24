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
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class DriftCar {
  constructor() { this.scale = 1; this.place(0, 0, 0); }

  place(x, z, yaw) {
    Object.assign(this, {
      x, z, yaw, vx: 0, vz: 0, yawRate: 0, wheel: 0, steer: 0,
      forward: 0, left: 0, speed: 0, slip: 0, hitX: 0, hitZ: 0, rearSlip: 0, frontSlip: 0,
      accelForward: 0, accelLeft: 0, wheelTurn: 0, frontTurn: 0, impact: 0,
    });
  }

  update(dt, input, walls = []) {
    this.impact = 0;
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
      if (i % 2) this.#collide(walls);
    }
  }

  #tyres(dt, { throttle = 0, brake = 0, steer = 0, handbrake = false, nitro = false, ice = false }) {
    const T = TUNE, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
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
    const loadF = (0.49 - shift) * G, loadR = (0.51 + shift) * G;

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
    fu -= drag * u + T.roll * Math.tanh(u * 8);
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
