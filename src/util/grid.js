// grid.js — The beat markers: which clicks are shown as beats, plus the in-between
// markers worked out between them. Hits snap to these markers.
//
//   every     – show every Nth click (4 = clicks #1, #5, #9… for a dense click track)
//   startAt   – which click number to count from (if the beat starts on click #3, say)
//   subdivide – split the gap between two beats into this many equal parts. Handy when
//               a click track only has a few clicks: ×4 adds 3 evenly spaced markers
//               between each pair of beats.
//
// Bars: bar 1 begins on click #startAt, and every `beatsPerBar` clicks starts a new bar
// (see barBeat). Clicks before that belong to bar 0 (a "pickup").
//
// The result is one sorted list of marker times. `level` says what each one is:
// 2 = a beat (a real click), 1 = an in-between marker.

const mod = (n, m) => ((n % m) + m) % m;

// The spacing choices, in beats. "1/4" = every quarter beat (every 1, subdivide 4),
// "2/1" = every 2nd beat only (every 2, subdivide 1). Used by the marker spacing menu
// and the constant-beat tool.
export const SPACINGS = [
  { every: 1, subdivide: 8 },
  { every: 1, subdivide: 6 },
  { every: 1, subdivide: 4 },
  { every: 1, subdivide: 3 },
  { every: 1, subdivide: 2 },
  { every: 1, subdivide: 1 },
  { every: 2, subdivide: 1 },
  { every: 4, subdivide: 1 },
  { every: 8, subdivide: 1 },
];
export const spacingValue = (g) => `${g.every}:${g.subdivide}`;
export const spacingLabel = (g) => (g.every === 1 && g.subdivide === 1 ? '1' : `${g.every}/${g.subdivide}`);

export function buildGrid(clicks, { every = 1, startAt = 1, subdivide = 1 } = {}) {
  every = Math.max(1, Math.floor(every) || 1);
  subdivide = Math.max(1, Math.floor(subdivide) || 1);
  const phase = Math.max(0, Math.floor(startAt) - 1);

  const beats = [];
  for (let i = mod(phase, every); i < clicks.length; i += every) beats.push(i);

  const n = beats.length + Math.max(0, beats.length - 1) * (subdivide - 1);
  const times = new Float64Array(n);
  const level = new Uint8Array(n);
  const clickNumber = new Int32Array(n); // 1-based click number for beats, 0 otherwise

  let k = 0;
  for (let b = 0; b < beats.length; b++) {
    const i = beats[b];
    times[k] = clicks[i];
    level[k] = 2;
    clickNumber[k] = i + 1;
    k++;
    if (b + 1 < beats.length && subdivide > 1) {
      const t0 = clicks[i];
      const step = (clicks[beats[b + 1]] - t0) / subdivide;
      for (let s = 1; s < subdivide; s++) {
        times[k] = t0 + step * s;
        level[k] = 1;
        k++;
      }
    }
  }
  return { times, level, clickNumber, beatCount: beats.length };
}

// Which bar and beat a click is on. index = the click's position in the list (0 = first).
// barBeat(0, { startAt: 1, beatsPerBar: 4 }) → { bar: 1, beat: 1 }
export function barBeat(index, { startAt = 1, beatsPerBar = 4 } = {}) {
  const per = Math.max(1, Math.floor(beatsPerBar) || 4);
  const rel = index - (Math.max(1, Math.floor(startAt)) - 1);
  return { bar: Math.floor(rel / per) + 1, beat: mod(rel, per) + 1 };
}

// Index of the first click at or after `from` that starts a bar.
export function firstDownbeat(from, { startAt = 1, beatsPerBar = 4 } = {}) {
  const per = Math.max(1, Math.floor(beatsPerBar) || 4);
  const phase = Math.max(1, Math.floor(startAt)) - 1;
  return from + mod(phase - from, per);
}

// The grid for a project, rebuilt only when the clicks or grid settings change.
let cache = { clicks: null, key: '', grid: null };
export function gridFor(project) {
  const g = project.settings.grid;
  const key = `${g.every}|${g.startAt}|${g.subdivide}`;
  if (cache.clicks !== project.clicks || cache.key !== key) {
    cache = { clicks: project.clicks, key, grid: buildGrid(project.clicks, g) };
  }
  return cache.grid;
}
