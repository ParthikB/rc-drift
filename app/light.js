// Where the room's real light is, and what that means for the car. Heights are above the floor.

export const TINTS = ['#ffc890', '#fff6ea', '#cfe0ff'], TINT_NAMES = ['warm', 'neutral', 'cool'];
export const LEVELS = [0.45, 1, 1.55];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const LOWEST = Math.sin(16 * Math.PI / 180); // a lower light would throw the shadow across the whole room
const FAR = 5;                               // how far away a light is when nothing was hit

// The lamp the player points at: where the pointer meets the ceiling or a wall.
// from: { x, y, z }, dir: a unit vector.
export function findLamp(from, dir, { sides = [], ceiling = 2.4 }) {
  let t = FAR;
  if (dir.y > 0.01) t = Math.min(t, Math.max(0, (ceiling - 0.05 - from.y) / dir.y));
  for (const w of sides) {
    const ex = w.bx - w.ax, ez = w.bz - w.az, cross = dir.x * ez - dir.z * ex; if (Math.abs(cross) < 1e-6) continue;
    const away = ((w.ax - from.x) * ez - (w.az - from.z) * ex) / cross, along = ((w.ax - from.x) * dir.z - (w.az - from.z) * dir.x) / cross;
    if (away > 0.2 && along >= 0 && along <= 1) t = Math.min(t, away);
  }
  return { x: from.x + dir.x * t, y: Math.max(0.4, from.y + dir.y * t), z: from.z + dir.z * t };
}

// The light as the car sees it. x, y, z: unit vector towards the lamp. power: how brightly it lights
// the car. shadow: how dark the shadow is. soft: how quickly the shadow blurs away from the car.
export function lightOn(car, lamp) {
  if (!lamp) return { x: 0.274, y: 0.930, z: 0.246, power: 1, shadow: 0.5, soft: 0.16 };
  const dx = lamp.x - car.x, dz = lamp.z - car.z, up = lamp.y - 0.06, d = Math.max(0.5, Math.hypot(dx, up, dz));
  const y = clamp(up / d, LOWEST, 1), flat = Math.hypot(dx, dz), side = Math.sqrt(1 - y * y), k = flat > 1e-6 ? side / flat : 0;
  const near = (2 / d) ** 2 * y; // light reaching the floor, against the glow from the rest of the room
  return { x: dx * k, y: flat > 1e-6 ? y : 1, z: dz * k, power: clamp(2.2 / d, 0.65, 1.6), shadow: clamp(0.8 * near / (near + 0.5), 0.22, 0.72), soft: clamp(0.32 / d, 0.06, 0.4) };
}
