// Finds what stands on the floor in the headset's mesh of the whole room.
// Vertices are a flat [x, y, z, ...] array in metres with y up.

// The mesh's own floor height: the level with the most flat area near `guess`.
export function meshFloor(v, index, guess) {
  const RANGE = 0.25, BIN = 0.01, bins = new Float64Array(Math.round(2 * RANGE / BIN) + 1), flats = [];
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
    const y = (v[a + 1] + v[b + 1] + v[c + 1]) / 3 - guess;
    if (Math.abs(y) > RANGE) continue;
    const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2];
    const wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    if (Math.abs(ny) < 0.85 * Math.hypot(nx, ny, nz)) continue;
    bins[Math.round((y + RANGE) / BIN)] += Math.abs(ny);
    flats.push(y, Math.abs(ny));
  }
  let peak = 0;
  for (let i = 1; i < bins.length; i++) if (bins[i] > bins[peak]) peak = i;
  if (!bins[peak]) return guess;
  let sum = 0, area = 0;
  for (let i = 0; i < flats.length; i += 2)
    if (Math.abs(flats[i] - (peak * BIN - RANGE)) < 0.02) { sum += flats[i] * flats[i + 1]; area += flats[i + 1]; }
  return guess + sum / area;
}

// Outlines of everything the level plane y = height cuts through, as wall segments.
export function slice(v, index, height) {
  const walls = [];
  for (let i = 0; i < index.length; i += 3) {
    const t = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3], cut = [];
    for (let e = 0; e < 3; e++) {
      const a = t[e], b = t[(e + 1) % 3], ya = v[a + 1], yb = v[b + 1];
      if ((ya >= height) === (yb >= height)) continue;
      const k = (height - ya) / (yb - ya);
      cut.push(v[a] + (v[b] - v[a]) * k, v[a + 2] + (v[b + 2] - v[a + 2]) * k);
    }
    if (cut.length === 4 && Math.hypot(cut[0] - cut[2], cut[1] - cut[3]) > 0.001)
      walls.push({ ax: cut[0], az: cut[1], bx: cut[2], bz: cut[3] });
  }
  return walls;
}

// Triangles standing clear of the floor, so bumps in the scanned floor don't hide the wheels.
export function above(v, index, height) {
  const out = [];
  for (let i = 0; i < index.length; i += 3)
    if (v[index[i] * 3 + 1] > height && v[index[i + 1] * 3 + 1] > height && v[index[i + 2] * 3 + 1] > height)
      out.push(index[i], index[i + 1], index[i + 2]);
  return out;
}
