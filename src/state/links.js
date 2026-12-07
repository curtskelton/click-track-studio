// links.js — Linked hits: hits on different layers that hand over to each other in a
// CROSSFADE. Select hits across layers → right-click → Link hits (or Ctrl+L).
//
// The rule: put a linked group's hits in time order. Wherever one hit (the "earlier")
// overlaps the next one (the "later"), the overlap IS the crossfade:
//   • the earlier hit fades OUT over exactly the overlap,
//   • the later hit fades IN over exactly the same frames, with the same fade shape,
// so at every frame their opacities add up to 100%. (A fade in shows a shape's
// progress, a fade out shows 1 − progress: the same shape on both sides always adds up
// to 1. See fadeShapes.js.)
// Linked hits that DON'T overlap are free: you set their fades as usual.
//
// Each hit stores just `link`: the id of its link group (hits sharing it are linked).
// Everything else (the crossfade fades) is worked out from where the hits are, by
// syncLinks(), which runs after every change to the hits (see changed() in store.js)
// and while you drag.
//
// New concept — "derived" values: instead of remembering that A's fade out belongs to
// B's fade in and updating both whenever one changes, the app recalculates both from
// the one true thing (where the two hits overlap). They can never drift apart.

import { hitLength } from './project.js';

const frameOf = (t, fps) => Math.round(t * fps);

// Every link group with at least two hits: Map(link id → its hits in time order).
export function linkGroups(project) {
  const groups = new Map();
  for (const h of project.hits) {
    if (h.link == null) continue;
    if (!groups.has(h.link)) groups.set(h.link, []);
    groups.get(h.link).push(h);
  }
  for (const [id, list] of groups) {
    if (list.length < 2) groups.delete(id);
    else list.sort((a, b) => a.time - b.time || a.id - b.id);
  }
  return groups;
}

// The crossfades: every pair of linked hits that overlap, as
// { a: earlier hit, b: later hit, start, end } (start / end in frames: the overlap).
export function crossfades(project) {
  const fps = project.settings.fps;
  const layerOf = new Map(project.layers.map((l) => [l.id, l]));
  const out = [];
  for (const list of linkGroups(project).values()) {
    for (let i = 0; i + 1 < list.length; i++) {
      const a = list[i];
      const b = list[i + 1];
      if (a.layer === b.layer) continue; // (hits on one layer never overlap)
      const aEnd = frameOf(a.time, fps) + hitLength(a, layerOf.get(a.layer));
      const bStart = frameOf(b.time, fps);
      const bEnd = bStart + hitLength(b, layerOf.get(b.layer));
      const end = Math.min(aEnd, bEnd);
      if (end > bStart) out.push({ a, b, start: bStart, end });
    }
  }
  return out;
}

// The crossfade a hit's fade in / fade out belongs to (side 'in' | 'out'), or null.
export function crossfadeOf(project, hit, side) {
  return crossfades(project).find((c) => (side === 'out' ? c.a.id === hit.id : c.b.id === hit.id)) || null;
}

// Make every crossfade's two fades match its overlap (and each other's shape). Also
// forgets links left with a single hit (its partners were deleted or unlinked).
export function syncLinks(project) {
  const counts = new Map();
  for (const h of project.hits) if (h.link != null) counts.set(h.link, (counts.get(h.link) || 0) + 1);
  for (const h of project.hits) {
    if (h.link != null && counts.get(h.link) < 2) delete h.link;
    if (h.fadeInSync) delete h.fadeInSync; // set again below, where it's still needed
  }
  const layerOf = new Map(project.layers.map((l) => [l.id, l]));
  const all = crossfades(project);
  const crossIn = new Set(all.map((c) => c.b.id));  // hits whose fade in is a crossfade
  const crossOut = new Set(all.map((c) => c.a.id)); // hits whose fade out is one
  for (const { a, b, start, end } of all) {
    const x = end - start;
    a.fadeOut = x;
    b.fadeIn = x;
    // The same shape on both sides (the earlier hit's fade out decides; see
    // matchCrossfadeShapes for when you change the later one's).
    if (a.fadeOutShape) b.fadeInShape = a.fadeOutShape;
    else delete b.fadeInShape;
    // Flicker: the later hit blinks with the earlier one's "random" numbers, frame for
    // frame, so where one blinks off the other blinks on (see envelope.js).
    if (a.fadeOutShape === 'flicker') {
      b.fadeInSync = { seed: a.id + 7919, shift: start - frameOf(a.time, project.settings.fps) };
    }
    // The hit's own other fade makes room if it has to (unless that's a crossfade too:
    // then both are squeezed to fit, see fadeFrames).
    const la = hitLength(a, layerOf.get(a.layer));
    const lb = hitLength(b, layerOf.get(b.layer));
    if (a.fadeIn + x > la && !crossIn.has(a.id)) a.fadeIn = Math.max(0, la - x);
    if (b.fadeOut + x > lb && !crossOut.has(b.id)) b.fadeOut = Math.max(0, lb - x);
  }
}

// After you give the selected hits a fade shape: where a changed fade is half of a
// crossfade, its partner gets the same shape. side: 'in' | 'out'.
export function matchCrossfadeShapes(project, ids, side) {
  for (const { a, b } of crossfades(project)) {
    if (side === 'in' && ids.has(b.id)) {
      if (b.fadeInShape) a.fadeOutShape = b.fadeInShape;
      else delete a.fadeOutShape;
    } else if (side === 'out' && ids.has(a.id)) {
      if (a.fadeOutShape) b.fadeInShape = a.fadeOutShape;
      else delete b.fadeInShape;
    }
  }
}

// Copies of linked hits (pasted, duplicated, Alt+dragged) are linked to each other, not
// to the originals: each old link id gets a new one. newId: makes a fresh id.
export function relink(hits, newId) {
  const map = new Map();
  for (const h of hits) {
    if (h.link == null) continue;
    if (!map.has(h.link)) map.set(h.link, newId());
    h.link = map.get(h.link);
  }
}
