// constantBeat.js — The maths behind the "constant beat" tool: a steady run of hits on
// one layer, e.g. one every 1/4 beat from frame 300 to frame 900.
//
//   beatFrames()      which frames the new hits start on
//   resolveOverlaps() what happens where they'd run into hits already on the layer:
//                       override on  → those old hits get replaced (shown red first)
//                       override off → the new hits there are simply left out
//   patternLayers()   for a pattern across several layers (chase, ping-pong, random):
//                       which layer each new hit goes on
//
// This file has no browser-specific code, so it can be tested on its own with Node.

import { lowerIndex } from './snap.js';

// The nearest frame to a time (exactly halfway goes to the earlier frame).
// The frame a beat falls in (at or before it, never after: a light a hair early looks
// right, a hair late looks out of sync).
const toFrame = (t, fps) => Math.floor(t * fps + 1e-6);

// beats: the beat marker times (seconds, sorted) — project.clicks
// every / subdivide: the spacing, same as the marker spacing menu
//   (1/4 beat = every 1, subdivide 4;  2/1 = every 2, subdivide 1)
// Returns sorted, distinct frame numbers between startFrame and endFrame (both included).
export function beatFrames(beats, { every = 1, subdivide = 1 }, startFrame, endFrame, fps) {
  const frames = [];
  if (!beats.length || !(endFrame >= startFrame)) return frames;
  const endT = (endFrame + 0.5) / fps;
  const push = (t) => {
    const f = toFrame(t, fps);
    if (f >= startFrame && f <= endFrame && f !== frames[frames.length - 1]) frames.push(f);
  };

  if (every > 1) {
    // Every Nth beat, counting from the first beat at or after the start.
    let k = beats.findIndex((b) => toFrame(b, fps) >= startFrame);
    if (k < 0) return frames;
    for (; k < beats.length && beats[k] <= endT; k += every) push(beats[k]);
    return frames;
  }

  // Every beat, split into `subdivide` equal parts (beats can be unevenly spaced when
  // they come from a real click track, so each gap is split on its own).
  for (let k = Math.max(0, lowerIndex(beats, startFrame / fps + 1e-9)); k < beats.length && beats[k] <= endT; k++) {
    const next = beats[k + 1];
    const gap = next !== undefined ? next - beats[k] : k > 0 ? beats[k] - beats[k - 1] : 0;
    for (let j = 0; j < subdivide; j++) {
      if (j > 0 && !gap) break;
      push(beats[k] + (j * gap) / subdivide);
    }
  }
  return frames;
}

// The patterns a constant beat can make across several layers.
export const PATTERNS = [
  { id: 'single', label: 'This Layer Only' },
  { id: 'up', label: 'Chase Up' },
  { id: 'down', label: 'Chase Down' },
  { id: 'pingpong', label: 'Ping-Pong' },
  { id: 'random', label: 'Random' },
];

// Which layer each of `count` hits goes on, as positions 0…n-1 in a set of n layers
// (0 = the lowest layer). The first hit is on position `from` (the layer you
// right-clicked), then:
//   up       → from, from+1, from+2 … wrapping round to 0 after the top
//   down     → from, from-1, from-2 … wrapping round to the top after 0
//   pingpong → up to the top, back down to the bottom, up again…
//   random   → a random layer each time, never the same one twice in a row. `seed`
//              picks which random order (the same seed always gives the same order,
//              so the preview doesn't jump around while you change other settings).
export function patternLayers(count, n, from, pattern, seed = 1) {
  const out = new Array(count);
  if (n < 2 || pattern === 'single') return out.fill(Math.min(Math.max(0, from), Math.max(0, n - 1)));
  if (pattern === 'up' || pattern === 'down') {
    const step = pattern === 'up' ? 1 : -1;
    for (let k = 0; k < count; k++) out[k] = (((from + step * k) % n) + n) % n;
    return out;
  }
  if (pattern === 'pingpong') {
    const cycle = [];
    for (let i = 0; i < n; i++) cycle.push(i);
    for (let i = n - 2; i >= 1; i--) cycle.push(i);
    const at = cycle.indexOf(from);
    for (let k = 0; k < count; k++) out[k] = cycle[(at + k) % cycle.length];
    return out;
  }
  // random
  const rand = mulberry32(seed);
  let prev = from;
  for (let k = 0; k < count; k++) {
    if (k === 0) { out[k] = from; continue; }
    let next = Math.floor(rand() * (n - 1)); // any of the other n-1 layers
    if (next >= prev) next++;
    out[k] = next;
    prev = next;
  }
  return out;
}

// A small, fast random number maker that always gives the same numbers for the same seed.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// frames: the new hits' start frames (sorted), each `length` frames long — or `length`
// can be a list, one length per frame (when each hit lasts until the next: see
// touchLengths).
// existing: the layer's current hits as { hit, start, length } (start in frames).
// Returns { frames, doomed }: the frames to add, and the existing hits to remove.
//   override off: new hits that would run into an old hit are left out
//   override on:  the new hits go ON TOP, like dragging them on: an old hit on the very
//                 same frame as a new one is replaced (doomed); every other old hit stays,
//                 and is cut short where a new one starts (which then trims it for good:
//                 actions.js, trimCutHits), or cuts the new one short itself
export function resolveOverlaps(frames, length, existing, override) {
  const lenAt = Array.isArray(length) ? (i) => length[i] : () => length;
  const longest = Array.isArray(length) ? Math.max(0, ...length) : length;
  const blocked = new Uint8Array(frames.length);
  const doomed = [];
  const starts = new Set(frames);
  const sameFrame = (f) => starts.has(f);
  for (const e of existing) {
    // New hits that overlap this one start before its end and end after its start.
    let i = lowerIndex(frames, e.start - longest) + 1;
    let hits = false;
    for (; i < frames.length && frames[i] < e.start + e.length; i++) {
      if (frames[i] + lenAt(i) <= e.start) continue; // (ends before it starts)
      hits = true;
      if (!override) blocked[i] = 1;
    }
    if (hits && override && sameFrame(e.start)) doomed.push(e.hit);
  }
  const keep = (_, i) => override || !blocked[i];
  return { frames: frames.filter(keep), doomed, kept: frames.map((_, i) => i).filter((i) => keep(null, i)) };
}

// "Each hit lasts until the next one": every frame's length is the distance to the next
// spot of the spacing (slots: all the spots, sorted, including at least one after the
// last frame). So the hits end exactly where the next begins, even across layers (a
// chase), and a hit before a gap (outside the time selection, or a spot skipped for an
// old hit) lasts one spacing, not across the gap.
export function touchLengths(frames, slots) {
  return frames.map((f) => {
    const k = lowerIndex(slots, f + 0.5) + 1; // the first spot after f
    const next = slots[k];
    const prev = slots[k - 2];
    if (next != null) return Math.max(1, next - f);
    return prev != null ? Math.max(1, f - prev) : 1; // (no spot after it: as long as the one before)
  });
}
