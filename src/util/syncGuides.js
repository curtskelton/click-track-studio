// syncGuides.js — Sync guides: while you drag a hit (or its start or end), it sticks to
// where OTHER hits start, so hits on different layers stay exactly in sync even when
// they aren't on a beat marker (taps recorded live, a fill nudged by hand…). The end of a
// hit also sticks to where other hits start or end.
//
// It only pulls when you're already close: within a few pixels on screen. A white
// guide line shows the moment it's stuck. It's part of Snap (the magnet button above the
// timeline, one switch with snapping to the beat markers); hold Shift while dragging to
// place freely.
//
// This file has no browser-specific code, so it can be tested on its own with Node.

import { lowerIndex } from './snap.js';

// The frames other hits start on (and, with ends: true, also where they end), sorted, with
// no repeats. lanes: Map(layerId → { hits, lens }) (see state/lanes.js; lens = the frames
// each hit actually plays). exclude: ids of the hits being dragged. fps: frame rate.
export function edgeFrames(lanes, exclude, fps, { ends = false } = {}) {
  const set = new Set();
  for (const lane of lanes.values()) {
    lane.hits.forEach((h, k) => {
      if (exclude.has(h.id)) return;
      const start = Math.round(h.time * fps);
      set.add(start);
      if (ends) set.add(start + lane.lens[k]);
    });
  }
  return [...set].sort((a, b) => a - b);
}

// The edge nearest to frame f (it may be a fraction: where the mouse is), if it's within
// maxDist frames. Returns that frame, or null.
export function nearestEdge(sorted, f, maxDist) {
  if (!sorted.length) return null;
  const i = lowerIndex(sorted, f);
  let best = null;
  for (const j of [i, i + 1]) {
    if (j < 0 || j >= sorted.length) continue;
    const d = Math.abs(sorted[j] - f);
    if (d <= maxDist && (best === null || d < Math.abs(best - f))) best = sorted[j];
  }
  return best;
}

// Several dragged edges at once (moving a selection): the shift (in frames, may be a
// fraction) that puts the closest one exactly on another hit's edge, and where. Returns
// { shift, at } or null. frames: where the dragged edges are now (before snapping).
export function bestSync(sorted, frames, maxDist) {
  let best = null;
  for (const f of frames) {
    const at = nearestEdge(sorted, f, maxDist);
    if (at === null) continue;
    const d = Math.abs(at - f);
    if (!best || d < best.d) best = { shift: at - f, at, d };
  }
  return best && { shift: best.shift, at: best.at };
}
