import * as THREE from 'three';
import { LEVELS, TINTS, lightOn } from './light.js';

const HALF = 0.55, NEAR = 0.2, REACH = 5, AWAY = 1.8; // the box of space the shadow map covers, in metres
const SEARCH = 12, SAMPLES = 32;
const spiral = n => Array.from({ length: n }, (_, i) => { const a = i * 2.39996, r = Math.sqrt((i + 0.5) / n); return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r); });

// The car's shadow on the floor. Like a real one, it is sharp where the tyres touch and
// blurs with the height of whatever casts it.
const shadowMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
  uniforms: { map: { value: null }, matrix: { value: null }, dark: { value: 0.5 }, soft: { value: 0.16 }, near: { value: spiral(SEARCH) }, spots: { value: spiral(SAMPLES) } },
  vertexShader: 'uniform mat4 matrix; varying vec3 at; void main() { vec4 w = modelMatrix * vec4(position, 1.); at = (matrix * w).xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `#include <packing>
    uniform sampler2D map; uniform float dark, soft; uniform vec2 near[${SEARCH}], spots[${SAMPLES}]; varying vec3 at;
    float depth(vec2 q) { return unpackRGBAToDepth(texture2D(map, q)); }
    void main() {
      vec2 e = abs(at.xy - .5) * 2.; float fade = smoothstep(1., .82, max(e.x, e.y)); if (fade <= 0.) discard;
      float here = at.z - .0006, sum = 0., n = 0., wide = max(soft * .30, .004) * ${(0.5 / HALF).toFixed(4)};
      for (int i = 0; i < ${SEARCH}; i++) { float d = depth(at.xy + near[i] * wide); if (d < here) { sum += d; n++; } }
      if (n < .5) discard;
      float gap = (at.z - sum / n) * ${(REACH - NEAR).toFixed(3)}, blur = clamp(gap * soft * .5, .0025, .15) * ${(0.5 / HALF).toFixed(4)}, hit = 0.;
      for (int i = 0; i < ${SAMPLES}; i++) hit += step(depth(at.xy + spots[i] * blur), here);
      gl_FragColor = vec4(0., 0., 0., hit / ${SAMPLES}. * dark * fade);
    }`,
});

// What shiny paint reflects: a plain room with one bright lamp in it, straight ahead (+z) at this height.
function reflections(up, tint) {
  const scene = new THREE.Scene(), color = new THREE.Color(tint), pale = color.clone().lerp(new THREE.Color('#fff'), 0.45);
  const panel = (w, h, bright, x, y, z, c = pale) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(bright), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); scene.add(m);
  };
  const face = b => new THREE.MeshBasicMaterial({ color: pale.clone().multiplyScalar(b), side: THREE.BackSide });
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(10, 5, 10), [0.62, 0.62, 1.05, 0.30, 0.80, 0.46].map(face)));
  panel(4.5, 1.2, 1.9, 0, 1.6, -4.6); panel(1.6, 2.2, 1.7, 4.7, 0.6, -1); panel(1.6, 2.2, 1.7, -4.7, 0.6, -1); // softer light from the rest of the room
  const side = Math.sqrt(1 - up * up), d = 2.3;
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 16), new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(26) }));
  lamp.position.set(0, up * d, side * d); scene.add(lamp);
  return scene;
}

export class RoomLight {
  // renderer and scene: for reflections. world: the group that sits on the floor.
  constructor(renderer, scene, world) {
    this.scene = scene; this.world = world; this.pmrem = new THREE.PMREMGenerator(renderer);
    this.lamp = null; this.tint = 1; this.level = 1; this.baked = '';
    const sun = this.sun = new THREE.DirectionalLight('#fff', 1.9);
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0004;
    Object.assign(sun.shadow.camera, { left: -HALF, right: HALF, top: HALF, bottom: -HALF, near: NEAR, far: REACH });
    const shade = this.shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shadowMaterial());
    shade.position.y = 0.0008; shade.material.uniforms.matrix.value = sun.shadow.matrix; shade.visible = false;
    world.add(sun, sun.target, shade);
    // Shows where the light is while it is being chosen.
    this.orb = new THREE.Group(); this.orb.visible = false; scene.add(this.orb);
    for (const [r, o] of [[0.035, 1], [0.06, 0.45], [0.10, 0.2], [0.16, 0.09]])
      this.orb.add(new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), new THREE.MeshBasicMaterial({ transparent: true, opacity: o, depthWrite: false, depthTest: false })));
    this.orb.children.forEach(m => { m.renderOrder = 19; });
  }

  // Redraw the reflections. Takes a few milliseconds, so only when the light has been changed.
  bake(car) {
    const up = Math.round(lightOn(car, this.lamp).y * 40) / 40, key = `${up} ${this.tint}`; if (key === this.baked) return;
    this.baked = key;
    const room = reflections(up, TINTS[this.tint]), old = this.map;
    this.map = this.pmrem.fromScene(room, 0.012); this.scene.environment = this.map.texture; old?.dispose();
    room.traverse(m => { m.geometry?.dispose(); for (const x of [m.material ?? []].flat()) x.dispose(); });
  }

  // Call every frame, once the car has moved. aiming: the lamp is being chosen right now.
  update(car, aiming = false) {
    if (!aiming) this.bake(this.lamp ? (this.at ??= { x: car.x, z: car.z }) : car); else this.at = null;
    const l = lightOn(car, this.lamp), { sun, shade } = this, bright = LEVELS[this.level];
    const up = Math.min(0.3, Math.max(0, car.y ?? 0) * (car.scale ?? 1) / 2); // in the air, keep both the car and its shadow in the box
    sun.target.position.set(car.x, 0.05 + up, car.z); sun.position.set(car.x + l.x * AWAY, 0.05 + up + l.y * AWAY, car.z + l.z * AWAY);
    sun.color.set(TINTS[this.tint]); sun.intensity = 2.3 * l.power * bright;
    this.scene.environmentIntensity = 0.55 * bright; this.scene.environmentRotation.y = Math.atan2(l.x, l.z);
    // The floor under the shadow map's box: longer when the light is low.
    shade.position.x = car.x - l.x / l.y * up; shade.position.z = car.z - l.z / l.y * up; shade.rotation.y = Math.atan2(l.x, l.z); shade.scale.set(HALF * 2, 1, HALF * 2 / l.y);
    const u = shade.material.uniforms; u.dark.value = l.shadow; u.soft.value = l.soft;
    u.map.value = sun.shadow.map?.texture ?? null; shade.visible = !!u.map.value;
    this.orb.visible = aiming && !!this.lamp;
    if (this.orb.visible) { this.orb.position.set(this.lamp.x, this.world.position.y + this.lamp.y, this.lamp.z); for (const m of this.orb.children) m.material.color.set(TINTS[this.tint]); }
  }
}
