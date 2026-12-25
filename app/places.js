import { Ramp } from './ramps.js';
import { Lap } from './race.js';
import { Track } from './track.js';

// Tracks are kept with the room they were made in, measured from one spot on its floor (a pose: x, z, yaw).
// The headset remembers that spot, so everything comes back where it was. No graphics in here.

const KEY = 'rc-drift-places', MOST = 3; // rooms
const mm = v => Math.round(v * 1000);
export const outOf = ({ x, z, yaw }) => { const s = Math.sin(yaw), c = Math.cos(yaw); return ([a, b]) => [x + a * c + b * s, z - a * s + b * c]; };
export const into = ({ x, z, yaw }) => { const s = Math.sin(yaw), c = Math.cos(yaw); return ([a, b]) => [(a - x) * c - (b - z) * s, (a - x) * s + (b - z) * c]; };

export function pack(track, laps, ramps, pose) {
  const move = into(pose);
  return {
    v: 2, kind: track.id, scale: track.scale, boosts: track.boosts.map(mm), points: track.points.flatMap(p => move(p).map(mm)), laps: laps.map(l => ({ time: l.time, data: l.moved(move, -pose.yaw).data })),
    ramps: ramps.map(r => { const [x, z] = move([r.x, r.z]); return { kind: r.kind, x: mm(x), z: mm(z), yaw: mm(r.yaw - pose.yaw), scale: r.scale }; }),
  };
}
export function unpack(saved, pose) {
  const move = outOf(pose), points = []; for (let i = 0; i < saved.points.length; i += 2) points.push(move([saved.points[i] / 1000, saved.points[i + 1] / 1000]));
  return {
    track: new Track(points, saved.scale, { id: saved.kind, start: false, boosts: saved.boosts.map(b => b / 1000) }), laps: saved.laps.map(l => new Lap(l.time, l.data).moved(move, pose.yaw)),
    ramps: (saved.ramps ?? []).map(r => { const [x, z] = move([r.x / 1000, r.z / 1000]); return new Ramp(r.kind, x, z, r.yaw / 1000 + pose.yaw, r.scale); }),
  };
}

export class Places {
  constructor(store) { this.store = store; try { this.list = JSON.parse(store.getItem(KEY)) ?? []; } catch { this.list = []; } if (!Array.isArray(this.list)) this.list = []; }
  find(id) { return this.list.find(p => p.id === id) ?? null; }
  // Gives the rooms that had to be forgotten to make space.
  add(id) { const gone = []; if (!this.find(id)) this.list.push({ id, tracks: {} }); const rooms = () => this.list.filter(p => p.id !== 'preview'); while (rooms().length > MOST) { const old = rooms()[0]; this.list = this.list.filter(p => p !== old); gone.push(old.id); } this.save(); return gone; }
  rename(from, to) { const p = this.find(from); if (p) { p.id = to; this.save(); } }
  // Rooms only known for this visit have ids starting with a dash, and aren't saved.
  save() { try { this.store.setItem(KEY, JSON.stringify(this.list.filter(p => p.id[0] !== '-'))); return true; } catch { return false; } }
}
