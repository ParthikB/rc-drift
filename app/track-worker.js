import { fit, tidy } from './track.js';

// Fitting a track takes a second or two, so it happens here, away from the headset's picture.
onmessage = ({ data: { job, id, walls, car, chosen, raw, room } }) => {
  try {
    const found = job === 'fit' ? { track: fit(id, walls, car, chosen, room) } : tidy(raw, walls, chosen, room), { track } = found;
    postMessage({ job, points: track?.points, scale: track?.scale, faults: found.faults });
  } catch (e) { postMessage({ job, error: String(e?.message ?? e) }); }
};
