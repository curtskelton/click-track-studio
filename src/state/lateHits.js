// lateHits.js — Which hits start LATE: after the frame of their nearest beat marker.
// (View → Late Hits shows them on the timeline, in orange.)
//
// When a hit snaps to a beat, it goes on the frame the beat falls in: the light comes on
// at most a hair BEFORE the beat, never after it. That's what feels right (in real life
// you see a drum hit a moment before you hear it). A hit placed or dragged without the
// magnet can end up a frame or two after its beat instead, which feels late. These are
// exactly the hits that A (snap to markers) would pull earlier; early ones are never
// flagged.
//
// This file has no browser-specific code, so it can be tested on its own with Node.

import { gridFor } from '../util/grid.js';
import { nearest } from '../util/snap.js';

// How many frames after its nearest beat marker's frame a hit starts (0: on time or early).
export function framesLate(project, hit, grid = gridFor(project)) {
  if (!grid.times.length) return 0;
  const fps = project.settings.fps;
  const start = Math.round(hit.time * fps);
  const beatFrame = Math.floor(nearest(grid.times, hit.time) * fps + 1e-6); // (the frame it falls in)
  return Math.max(0, start - beatFrame);
}

// Every late hit: [{ hit, frames }].
export function lateHits(project) {
  const grid = gridFor(project);
  if (!grid.times.length) return [];
  return project.hits.map((hit) => ({ hit, frames: framesLate(project, hit, grid) })).filter((x) => x.frames > 0);
}
