// pattern.js — After pasting a copied rhythm, where should the NEXT copy start? The
// playhead jumps there, so pressing Ctrl+V again and again lays the pattern down back to
// back, like a loop.
//
// The pattern is measured in whole beats: from the beat at (or just before) its first
// hit, up to the first beat after its last hit. So a 4-hit roll on beats 1, 2, 3, 4 is
// 4 beats long, and the next copy starts on beat 5. A roll on the four quarters of one
// beat is 1 beat long. Taps that landed a frame early or late still measure right,
// because the first and last hit are measured the same way. The next copy keeps the
// same distance from its beat as the first one had, so it stays locked to the beat
// all the way through, even with an uneven click track.
//
// This file has no browser-specific code, so it can be tested on its own with Node.

import { lowerIndex } from './snap.js';

// beats: the beat times (seconds, sorted) — project.clicks
// first / last: when the pasted pattern's first and last hits start (seconds)
// fallback: the pattern's length in seconds, used when there are no beats to measure by
// tolerance: a hit this close BEFORE a beat (seconds; about one frame) still counts as
//            on that beat, since hits sit on whole frames and beats usually don't
// Returns the time (seconds) where the next copy should start.
export function nextPatternStart(beats, first, last, fallback, tolerance = 1 / 30) {
  if (beats.length < 2) return first + fallback;
  // Beat number i (before the first beat, count back using the first gap).
  const beatAt = (i) => (i >= 0 ? beats[i] : beats[0] + i * (beats[1] - beats[0]));
  const eps = Math.max(1e-6, tolerance);
  let i0 = lowerIndex(beats, first + eps);        // the beat at or before the first hit
  if (i0 < 0) i0 = -Math.ceil((beats[0] - first - eps) / (beats[1] - beats[0]));
  const i1 = lowerIndex(beats, last + eps) + 1;   // the first beat after the last hit
  const target = i1 > i0 ? i1 : i0 + 1;
  if (target >= beats.length) return first + fallback; // past the last beat
  return beatAt(target) + (first - beatAt(i0));
}

// A pattern's length without beats, in frames: from its first to its last hit, plus the
// usual gap between its hits (or, for a single hit, its length).
// frames: the hits' start frames (sorted); singleLength: the length of a lone hit.
export function patternLengthFrames(frames, singleLength) {
  if (frames.length < 2) return Math.max(1, singleLength);
  const gaps = [];
  for (let i = 1; i < frames.length; i++) if (frames[i] > frames[i - 1]) gaps.push(frames[i] - frames[i - 1]);
  gaps.sort((a, b) => a - b);
  const usual = gaps.length ? gaps[Math.floor(gaps.length / 2)] : singleLength;
  return frames[frames.length - 1] - frames[0] + Math.max(1, usual);
}
