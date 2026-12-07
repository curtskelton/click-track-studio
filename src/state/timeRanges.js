// timeRanges.js — The time selection: stretches of the song you pick by RIGHT-dragging
// across the top of the timeline (anywhere above the layers: the sections strip, Beats
// row, song, stems or ruler). Hold Ctrl to add another stretch, so there can be several.
// Right-drag a stretch's start or end to move it. Esc clears them.
//
// While there is a time selection, the "+ Add" tools (Constant beat, Drum fill,
// Guitar solo) only put hits inside it.
//
// Like the hit selection, it isn't saved with the project and isn't part of undo.
// Each range is { start, end } in seconds, always on whole frames; the list is kept
// sorted, and ranges that overlap or touch are merged into one.

import { store } from './store.js';

const fps = () => store.project.settings.fps;
// (A range edge exactly on a beat goes to the frame that beat falls in, like a hit on it.)
const onFrame = (t) => Math.floor(Math.max(0, t) * fps() + 1e-6) / fps();

// The ranges, sorted: [{ start, end }] (seconds).
export function getRanges() {
  return store.timeRanges;
}

export function hasRanges() {
  return store.timeRanges.length > 0;
}

// Sort, snap to frames, drop empty ones, merge overlapping / touching ones.
export function tidyRanges(list) {
  const out = [];
  const sorted = list
    .map((r) => ({ start: onFrame(Math.min(r.start, r.end)), end: onFrame(Math.max(r.start, r.end)) }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start);
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + 1e-9) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
}

// Replace the time selection (or with add: true, add one more range to it).
export function setRange(range, { add = false } = {}) {
  store.timeRanges = tidyRanges(add ? [...store.timeRanges, range] : [range]);
  store.emit('timeRanges');
}

export function setRanges(list) {
  store.timeRanges = tidyRanges(list);
  store.emit('timeRanges');
}

export function clearRanges() {
  if (!store.timeRanges.length) return;
  store.timeRanges = [];
  store.emit('timeRanges');
}

// The ranges as frames: [{ start, end }] where both are frames INSIDE the range (a range
// from 0:00 to frame 10 covers frames 0…9).
export function rangeFrames(rate = fps()) {
  return store.timeRanges.map((r) => ({ start: Math.round(r.start * rate), end: Math.round(r.end * rate) - 1 }));
}

// Is this frame inside the time selection?
export function inRanges(frame, rate = fps()) {
  return rangeFrames(rate).some((r) => frame >= r.start && frame <= r.end);
}

// "2 ranges, 14.5 s" — for the panels.
export function rangesLabel() {
  const n = store.timeRanges.length;
  const secs = store.timeRanges.reduce((s, r) => s + r.end - r.start, 0);
  return `${n === 1 ? 'The time selection' : `The time selection (${n} ranges)`} · ${secs.toFixed(1)} s`;
}

// A whole different project: no time selection.
store.on((kind) => {
  if (kind === 'project' && store.timeRanges.length) store.timeRanges = [];
});
