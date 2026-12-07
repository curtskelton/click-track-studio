// beatPos.js — Measuring time in beats instead of seconds, using the beat markers.
// Beat position 12.5 = halfway between beat marker 12 and beat marker 13 (0 = the first
// marker). Because the markers can be unevenly spaced (a real click track, a drummer),
// "half a beat" is worked out inside each beat on its own.
//
// Used when hits are copied somewhere else and should keep their place in the music
// (copying hits between sections, Continue pattern), not just their distance in frames.
//
// This file has no browser-specific code, so it can be tested on its own with Node.

import { lowerIndex } from './snap.js';
import { snapToFrame, floorToFrame } from './time.js';

// Time t (seconds) → beat position. Before the first marker / after the last one it
// carries on at the first / last beat's speed.
export function beatPos(clicks, t) {
  const n = clicks.length;
  const i = Math.max(0, Math.min(n - 2, lowerIndex(clicks, t)));
  return i + (t - clicks[i]) / (clicks[i + 1] - clicks[i]);
}

// Like beatPos, but anything within a frame of a beat counts as exactly on it (hits and
// section starts sit on whole frames, beats usually don't), so copies stay on the beat.
export function beatPosOnFrame(clicks, t, fps) {
  const b = beatPos(clicks, t);
  const r = Math.round(b);
  const d = t - timeAtBeat(clicks, r); // hits sit up to a frame BEFORE their beat
  return d > -1.01 / fps && d < 0.6 / fps ? r : b;
}

// Beat position → time (seconds).
export function timeAtBeat(clicks, b) {
  const n = clicks.length;
  const i = Math.max(0, Math.min(n - 2, Math.floor(b)));
  return clicks[i] + (b - i) * (clicks[i + 1] - clicks[i]);
}

// Beat position → the frame a hit there starts on: exactly on a beat, that beat's frame
// (at or before it, like everywhere else: a light a hair early looks right, a hair late
// looks out of sync); between beats, the nearest frame.
export function frameAtBeatPos(clicks, b, fps) {
  const t = Math.max(0, timeAtBeat(clicks, b));
  const onBeat = Math.abs(b - Math.round(b)) < 1e-9;
  return Math.round((onBeat ? floorToFrame(t, fps) : snapToFrame(t, fps)) * fps);
}

// Which beat marker does a hit on `frame` belong to? (times: the markers, in seconds.)
// Returns the marker's index, or -1 if there are none. Used to light up that marker while
// you drag a hit (timeline.js), so you can see which beat it's playing.
//   • on a marker's frame (the frame the beat falls in): that marker
//   • between two markers: the nearer one, counted in frames
//   • exactly halfway: the LATER one. A hit a frame early reads as "on the beat"; a frame
//     late reads as dragging, so when in doubt it belongs to the beat it's ahead of.
export function markerForFrame(times, frame, fps) {
  const n = times.length;
  if (!n) return -1;
  const fr = (i) => Math.max(0, Math.floor(times[i] * fps + 1e-6)); // (frameAt, in time.js)
  // The first marker whose frame is at or after the hit's frame.
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (fr(mid) < frame) lo = mid + 1;
    else hi = mid;
  }
  const next = lo;
  const prev = lo - 1;
  if (next < n && fr(next) === frame) return next;
  if (prev < 0) return next;
  if (next >= n) return prev;
  const early = fr(next) - frame; // frames before the next marker
  const late = frame - fr(prev);  // frames after the previous one
  return early <= late ? next : prev;
}

// The beat marker whose OWN frame this is (the frame the beat falls in: at or just before
// it), or -1 if no marker falls in this frame. That's the one best frame for a hit on
// that beat; the timeline lights the marker up only there, so you can find it exactly.
export function markerOnFrame(times, frame, fps) {
  const k = markerForFrame(times, frame, fps);
  return k >= 0 && Math.max(0, Math.floor(times[k] * fps + 1e-6)) === frame ? k : -1;
}
