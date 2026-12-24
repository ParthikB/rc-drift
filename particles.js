import * as THREE from 'three';

// Light-like materials: the shader outputs colour already multiplied by alpha, and a lower
// alpha lets more of the real floor through, so effects glow on top of the camera view.
export const GLOW = { transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true };

// Fast streaks that fall, bounce on the floor and burn out.
export class Sparks {
  constructor(count = 320) {
    this.count = count; this.next = 0;
    this.p = Array.from({ length: count }, () => ({ age: 1, life: 1 }));
    const quad = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
    g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv);
    for (const name of ['center', 'velocity', 'tint'])
      g.setAttribute(name, this[name] = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = count;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...GLOW,
      vertexShader: `attribute vec3 center, velocity, tint; varying vec2 q; varying vec3 c;
        void main() { q = uv - .5; c = tint;
        vec4 at = modelViewMatrix * vec4(center, 1.); vec3 v = (modelViewMatrix * vec4(velocity, 0.)).xyz;
        float l = length(v.xy); vec2 along = l > .001 ? v.xy / l : vec2(1., 0.);
        float on = step(.004, max(c.r, max(c.g, c.b)));
        at.xyz += v * .028 * position.x * on;
        at.xy += (along * position.x + vec2(-along.y, along.x) * position.y) * .007 * on;
        gl_Position = projectionMatrix * at; }`,
      fragmentShader: `varying vec2 q; varying vec3 c;
        void main() { float a = smoothstep(.5, .0, abs(q.y)) * smoothstep(.5, .25, abs(q.x));
        gl_FragColor = vec4(c * a * 1.4, a * .5 * max(c.r, max(c.g, c.b))); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 7;
  }

  emit(x, y, z, vx, vy, vz, color, life) {
    Object.assign(this.p[this.next], { age: 0, life, x, y, z, vx, vy, vz, color });
    this.next = (this.next + 1) % this.count;
  }

  update(dt) {
    this.p.forEach((p, i) => {
      if (p.age >= p.life) { this.tint.setXYZ(i, 0, 0, 0); return; }
      p.age += dt; p.vy -= 4.5 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.004) { p.y = 0.004; p.vy *= -0.45; p.vx *= 0.7; p.vz *= 0.7; }
      const f = Math.max(0, 1 - p.age / p.life);
      this.center.setXYZ(i, p.x, p.y, p.z); this.velocity.setXYZ(i, p.vx, p.vy, p.vz);
      this.tint.setXYZ(i, p.color.r * f, p.color.g * f, p.color.b * f);
    });
    this.center.needsUpdate = this.velocity.needsUpdate = this.tint.needsUpdate = true;
  }
}

// Small solid things that tumble, bounce and settle flat: coins and confetti.
// All of one kind are drawn in one go, and cost nothing when there are none.
const UP = new THREE.Vector3(0, 1, 0), FLAT = new THREE.Quaternion(), WHITE = new THREE.Color('#fff');
export class Debris {
  constructor(geometry, material, most, { gravity = 6, drag = 0.2, bounce = 0.4, rest = 0.002 } = {}) {
    Object.assign(this, { most, gravity, drag, bounce, rest, list: [] });
    this.mesh = new THREE.InstancedMesh(geometry, material, most);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < most; i++) this.mesh.setColorAt(i, WHITE);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false;
    this.m = new THREE.Matrix4(); this.at = new THREE.Vector3(); this.size = new THREE.Vector3();
  }

  emit(x, y, z, vx, vy, vz, { life = 1.2, size = 1, color = WHITE } = {}) {
    if (this.list.length >= this.most) this.list.shift();
    const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.4, Math.random() - 0.5).normalize();
    this.list.push({ x, y, z, vx, vy, vz, life, size, color, age: 0, axis, spin: 9 + Math.random() * 14,
      turn: new THREE.Quaternion().setFromAxisAngle(UP, Math.random() * 6.28) });
  }

  update(dt) {
    const roll = new THREE.Quaternion();
    this.list = this.list.filter(p => (p.age += dt) < p.life);
    this.list.forEach((p, i) => {
      const k = Math.exp(-this.drag * dt);
      p.vy = (p.vy - this.gravity * dt) * k; p.vx *= k; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < this.rest) {
        p.y = this.rest; p.vx *= 0.6; p.vz *= 0.6; p.spin *= 0.6;
        p.vy = p.vy < -0.5 ? -p.vy * this.bounce : 0;
        if (!p.vy) p.turn.slerp(FLAT, 1 - Math.exp(-dt * 25));
      } else p.turn.premultiply(roll.setFromAxisAngle(p.axis, p.spin * dt));
      const size = p.size * Math.min(1, p.age * 14, (p.life - p.age) * 5);
      this.mesh.setMatrixAt(i, this.m.compose(this.at.set(p.x, p.y, p.z), p.turn, this.size.setScalar(Math.max(size, 1e-4))));
      this.mesh.setColorAt(i, p.color);
    });
    this.mesh.count = this.list.length;
    if (this.list.length) this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor.needsUpdate = true;
  }

  clear() { this.list = []; this.mesh.count = 0; }
}

// A flat ring on the floor. `draw` is a GLSL expression giving brightness from r (0..1) and turn (0..1).
export function floorRing(size, draw) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ ...GLOW,
    uniforms: { k: { value: 0 }, now: { value: 0 }, color: { value: new THREE.Color() } },
    vertexShader: 'varying vec2 q; void main() { q = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 q; uniform float k, now; uniform vec3 color;
      void main() { float r = length(q), turn = atan(q.x, q.y) / 6.28318 + .5, a = ${draw};
      if (a < .004) discard; gl_FragColor = vec4(mix(color, vec3(1.), .35 * a) * a, a * .7); }`,
  }));
  m.renderOrder = 3; return m;
}
