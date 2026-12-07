// envelope.js — The opacity "shape" of one hit over time: rise over the fade-in, stay at
// full, fall over the fade-out. Used by the timeline drawing, the Viewer and the Premiere
// export, so all three always agree.
//
// Everything here is in frames. A hit `len` frames long is visible from frame 0 up to
// (not including) frame `len`.
//
// A fade is straight unless the hit has a special shape for it (Slow start, Flicker…,
// see fadeShapes.js). `shapes` = { in, out, seed, inSync } — the fade-in shape, the
// fade-out shape, and the hit's id (Flicker uses it so each hit blinks a little
// differently). inSync: for the later hit of a linked crossfade, the earlier hit's
// Flicker numbers ({ seed, shift }), so the two blink exactly opposite (see links.js).

import { shapeProgress, isSteppedShape } from './fadeShapes.js';

// If the fades add up to more than the hit's length, shrink both to fit.
export function fadeFrames(len, fadeIn, fadeOut) {
  if (fadeIn + fadeOut > len && fadeIn + fadeOut > 0) {
    const s = len / (fadeIn + fadeOut);
    return [fadeIn * s, fadeOut * s];
  }
  return [fadeIn, fadeOut];
}

// Opacity (0–1) at x frames after the hit starts.
export function envelopeAt(x, len, fadeIn, fadeOut, shapes = null) {
  if (x < 0 || x >= len) return 0;
  const [fi, fo] = fadeFrames(len, fadeIn, fadeOut);
  const seed = shapes?.seed ?? 0;
  let v = 1;
  if (fi > 0) {
    // Stepped shapes (Flicker, Steps) hold each frame's value for the whole frame, like
    // Premiere shows them.
    const xi = isSteppedShape(shapes?.in) ? Math.floor(x) : x;
    const sync = shapes?.inSync;
    if (xi < fi) v = shapeProgress(shapes?.in, xi / fi, sync ? sync.seed : seed, Math.floor(x) + (sync ? sync.shift : 0));
  }
  if (fo > 0) {
    // (Stepped shapes: from the fade's very first frame, so a fade out is the exact mirror
    // of a fade in, frame for frame: that's what makes a linked crossfade add up.)
    const stepped = isSteppedShape(shapes?.out);
    const xo = stepped ? Math.floor(x) : x;
    if (stepped ? xo >= len - fo : xo > len - fo) v =Math.min(v, 1 - shapeProgress(shapes?.out, (xo - (len - fo)) / fo, seed + 7919, Math.floor(x)));
  }
  return v;
}

// The shapes of a hit's two fades, for envelopeAt.
export const hitShapes = (hit) => (hit.fadeInShape || hit.fadeOutShape
  ? { in: hit.fadeInShape, out: hit.fadeOutShape, seed: hit.id, inSync: hit.fadeInSync || null }
  : null);

// ---------- Keyframes for Premiere ----------
//
// Premiere draws STRAIGHT lines between opacity keyframes (it can't import curves). A
// fade is written as the fewest keyframes whose straight lines give every frame
// (nearly) the same opacity as the real shape — not one keyframe per frame. A straight
// fade needs just its corners; a Slow start about 4–6; Flicker one per blink.
//
// New concept — simplifying a line (the "Ramer–Douglas–Peucker" method): draw a straight
// line from the first point to the last. Find the point furthest from it. If it's close
// enough, the line will do. If not, keep that point and repeat on each half.

const TOLERANCE = 4; // opacity % a frame may be off by (too little to see)

// values: opacity (%) at each frame. Returns the frame numbers to keep.
export function fewestKeyframes(values, tolerance = TOLERANCE) {
  const n = values.length;
  if (n <= 2) return [...Array(n).keys()];
  const keep = new Set([0, n - 1]);
  const split = (a, b) => {
    let worst = -1;
    let off = tolerance;
    for (let i = a + 1; i < b; i++) {
      const onLine = values[a] + ((values[b] - values[a]) * (i - a)) / (b - a);
      const d = Math.abs(values[i] - onLine);
      if (d > off) { off = d; worst = i; }
    }
    if (worst < 0) return;
    keep.add(worst);
    split(a, worst);
    split(worst, b);
  };
  split(0, n - 1);
  return [...keep].sort((a, b) => a - b);
}

// The opacity keyframes of a clip `dur` frames long whose hit is `len` frames long with
// these fades (frames; 0 = that side has no keyframed fade) and shapes, at `peak` %.
// Returns { keyframes: [[frame, opacity%], …], opacity } — or keyframes: null if the
// opacity never changes (then none are needed).
// The same for a volume trigger hit: each frame's opacity is also multiplied by
// level(f) (0–1: how loud its audio is at that frame of the clip, see
// audio/volumeLevels.js). Returns { keyframes, opacity } like opacityKeyframes.
export function triggerKeyframes(len, fadeIn, fadeOut, dur, peak, shapes, level) {
  const values = [];
  for (let f = 0; f < dur; f++) values.push(Math.round(envelopeAt(f, len, fadeIn, fadeOut, shapes) * level(f) * peak * 100) / 100);
  if (!values.length) return { keyframes: null, opacity: peak };
  if (values.every((v) => v === values[0])) return { keyframes: null, opacity: values[0] };
  return { keyframes: fewestKeyframes(values).map((f) => [f, values[f]]), opacity: peak };
}

export function opacityKeyframes(len, fadeIn, fadeOut, dur, peak = 100, shapes = null) {
  const values = [];
  for (let f = 0; f < dur; f++) values.push(Math.round(envelopeAt(f, len, fadeIn, fadeOut, shapes) * peak * 100) / 100);
  if (!values.length) return { keyframes: null, opacity: peak };
  if (values.every((v) => v === values[0])) return { keyframes: null, opacity: values[0] };
  return { keyframes: fewestKeyframes(values).map((f) => [f, values[f]]), opacity: peak };
}
