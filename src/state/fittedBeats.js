// fittedBeats.js — Keeps the beats moved by "Fit beats to the song" (util/beatFit.js).
//
// The beat markers are rebuilt from scratch now and then: from the tempo every time a
// project opens, from the click track when clicks are detected again. So the fit is kept
// separately, as a list of moves (beat #12: from 5.234 s to 5.209 s), in project.beatFit,
// and put back on top every time the markers are rebuilt (withFit).
//
// If the markers underneath change (another tempo, a different click track), the old
// moves no longer fit them, so they're dropped (and the app says so).
//
// project.beatFit = { basis: "354|0.5000|168.5000", moves: { 11: { from, to }, … } } or null

import { store, changed } from './store.js';

// A short fingerprint of the un-fitted markers: how many, the first and the last.
const basisOf = (clicks) => (clicks.length ? `${clicks.length}|${clicks[0].toFixed(4)}|${clicks[clicks.length - 1].toFixed(4)}` : '');

let droppedNote = false; // set when a fit had to be dropped (read by takeDroppedNote)

// The markers with the fit put back on (called whenever the markers are rebuilt).
export function withFit(base) {
  const fit = store.project.beatFit;
  if (!fit) return base;
  if (fit.basis !== basisOf(base)) {
    store.project.beatFit = null; // the beats changed underneath: these moves don't apply
    droppedNote = true;
    return base;
  }
  const out = base.slice();
  for (const [i, m] of Object.entries(fit.moves)) if (out[i] !== undefined) out[i] = m.to;
  return out;
}

// Was a fit just dropped? (Asked once, so the message shows once.)
export function takeDroppedNote() {
  const was = droppedNote;
  droppedNote = false;
  return was;
}

// The markers as they'd be without any fit.
export function baseClicks() {
  const p = store.project;
  const out = p.clicks.slice();
  for (const [i, m] of Object.entries(p.beatFit?.moves || {})) if (out[i] !== undefined) out[i] = m.from;
  return out;
}

// How many beats are fitted, and is beat i one of them?
export const fittedCount = () => Object.keys(store.project.beatFit?.moves || {}).length;
export const isFitted = (i) => Boolean(store.project.beatFit?.moves?.[i]);
export const fittedFrom = (i) => store.project.beatFit?.moves?.[i]?.from;

// Use a new fit: moves = { [index]: newTime } (from fitBeats), on top of the un-fitted markers.
// A fresh fit replaces an earlier one.
export function setFit(moves) {
  const p = store.project;
  const base = baseClicks();
  const list = {};
  for (const [i, to] of Object.entries(moves)) list[i] = { from: base[i], to };
  p.beatFit = Object.keys(list).length ? { basis: basisOf(base), moves: list } : null;
  p.clicks = withFit(base);
  changed('clicks');
}

// Put every fitted beat back where the beat pattern had it.
export function resetFit() {
  const p = store.project;
  if (!p.beatFit) return 0;
  const n = fittedCount();
  p.clicks = baseClicks();
  p.beatFit = null;
  changed('clicks');
  return n;
}
