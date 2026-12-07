// continuePattern.js — The maths behind "Continue pattern": select a few hits (on one
// layer or several), right-click → Continue pattern…, and they repeat on and on.
//
//   patternPeriod()   how long the selected bit is before it repeats. Measured in whole
//                     beats, like pasting (see pattern.js): from the beat at its first
//                     hit to the first beat after its last hit. So a hit on beat 1 and
//                     one on the "and" of beat 1 repeat every beat; hits on beats 1, 2
//                     and 3 repeat every 3 beats. Without beat markers: in frames.
//   patternCopies()   where every copy of every hit lands: each copy keeps its place in
//                     the beat (half a beat stays half a beat, even with an uneven click
//                     track), and can stay on its layers or carry on up / down through
//                     the layers (a chase L1 → L2 carries on L3 → L4 → …).
//                     FORWARD (direction 1) the copies come after the hits; BACKWARD
//                     (direction -1) before them, as if the pattern had been running
//                     already (a chase L1 → L2 going up is led in by L5 → L6, L3 → L4…).
//                     Copies that would land before the song's start are left out.
//
// This file has no browser-specific code, so it can be tested on its own with Node.

import { beatPosOnFrame, frameAtBeatPos, timeAtBeat } from './beatPos.js';
import { patternLengthFrames } from './pattern.js';

// frames: the selected hits' start frames. clicks: the beat markers (seconds).
// lone: the length (frames) of a single selected hit (used without beats).
// Returns { every, unit: 'beats' | 'frames' }.
export function patternPeriod(frames, clicks, fps, lone = 1) {
  const sorted = [...frames].sort((a, b) => a - b);
  if (clicks.length < 2) return { every: patternLengthFrames(sorted, lone), unit: 'frames' };
  const first = beatPosOnFrame(clicks, sorted[0] / fps, fps);
  const last = beatPosOnFrame(clicks, sorted[sorted.length - 1] / fps, fps);
  const from = Math.floor(first + 1e-9);
  const to = Math.floor(last + 1e-9) + 1; // the first whole beat after the last hit
  return { every: Math.max(1, to - from), unit: 'beats' };
}

// cell: the selected hits as [{ frame, layerIndex, ... }] (layerIndex: 0 = bottom layer).
// repeats: how many copies of the whole cell.
// every / unit: the spacing (from patternPeriod, or changed by hand).
// layers: 'same' (each copy on the same layers), 'up' or 'down' (each copy moves up / down
//   by as many layers as the cell covers, wrapping round at the top / bottom).
// layerCount: how many layers there are.
// direction: 1 = forward (later), -1 = backward (earlier).
// Returns [{ item (the cell entry), repeat (1…repeats), frame, layerIndex }].
export function patternCopies(cell, { repeats, every, unit, clicks, fps, layers = 'same', layerCount, direction = 1 }) {
  if (!cell.length || !(repeats > 0) || !(every > 0)) return [];
  const low = Math.min(...cell.map((c) => c.layerIndex));
  const span = Math.max(...cell.map((c) => c.layerIndex)) - low + 1;
  const step = layers === 'up' ? span : layers === 'down' ? -span : 0;
  const n = Math.max(1, layerCount);
  const useBeats = unit === 'beats' && clicks.length > 1;
  const pos = useBeats ? cell.map((c) => beatPosOnFrame(clicks, c.frame / fps, fps)) : null;
  const out = [];
  const dir = direction < 0 ? -1 : 1;
  for (let k = 1; k <= repeats; k++) {
    const shift = dir * k; // (repeats before the hits count backwards: -1, -2…)
    cell.forEach((item, i) => {
      if (useBeats && timeAtBeat(clicks, pos[i] + shift * every) < -1e-9) return; // (before the song starts)
      const frame = useBeats ? frameAtBeatPos(clicks, pos[i] + shift * every, fps) : item.frame + Math.round(shift * every);
      if (frame < 0) return;
      const layerIndex = (((item.layerIndex + shift * step) % n) + n) % n;
      out.push({ item, repeat: k, frame, layerIndex });
    });
  }
  return out;
}

// The most repeats whose copies all start before endFrame (at most `max`).
export function repeatsBefore(cell, endFrame, opts, max = 999) {
  let lo = 0;
  let hi = max;
  // (Copies only move later as the repeat number goes up, so a binary search works.)
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const last = patternCopies(cell, { ...opts, repeats: mid }).filter((c) => c.repeat === mid);
    if (last.length && last.every((c) => c.frame < endFrame)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// Backward: the most repeats whose copies all start at or after startFrame (and after the
// song's start), at most `max`.
export function repeatsFrom(cell, startFrame, opts, max = 999) {
  let lo = 0;
  let hi = max;
  // (Backward, copies only move earlier as the repeat number goes up.)
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const last = patternCopies(cell, { ...opts, direction: -1, repeats: mid }).filter((c) => c.repeat === mid);
    if (last.length === cell.length && last.every((c) => c.frame >= startFrame)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
