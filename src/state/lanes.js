// lanes.js — Hits grouped by layer and sorted by time ("lanes"), plus "how bright is
// this layer at time t?". The timeline, its light boxes, the Viewer and the export all read
// from here, so they always agree.
//
// Hits on one layer never overlap: WHEN A HIT STARTS IS WHAT COUNTS. If the next hit on
// the layer starts before a hit has finished, the earlier hit is CUT SHORT: it ends on
// the frame just before the next one starts, and its fades are fitted into that shorter
// length (squeezed if they don't fit), so its fade out still finishes exactly as the
// next hit begins. That's also exactly what Premiere gets, since two clips can't overlap
// on one track. (See playedFades.) As soon as an edit is done, a hit it cut short is
// TRIMMED to that length for good, like Premiere's overwrite (actions.js: trimCutHits),
// so moving the other hit away later doesn't bring the old length back.
//
// Grouping thousands of hits takes a moment, so it's done once and reused until the
// hits change (store.hitsVersion goes up whenever they do).

import { store } from './store.js';
import { hitLength, hitFadeIn, hitFadeOut } from './project.js';
import { envelopeAt, hitShapes, fadeFrames } from '../util/envelope.js';
import { lowerIndex } from '../util/snap.js';
import { levelAt } from '../audio/volumeLevels.js';

let cache = { version: -1, fps: 0, lanes: new Map() };

// Map of layerId → {
//   layer, hits (sorted), times (seconds),
//   lens  – how many frames each hit actually plays (shortened if the next hit is close)
//   cut   – true for hits that were shortened
//   maxLen – longest hit, in seconds (for searching)
// }
export function getLanes() {
  const fps = store.project.settings.fps;
  if (cache.version === store.hitsVersion && cache.fps === fps) return cache.lanes;
  const lanes = new Map();
  for (const layer of store.project.layers) lanes.set(layer.id, { layer, hits: [], times: [], lens: [], cut: [], maxLen: 0 });
  for (const h of store.project.hits) lanes.get(h.layer)?.hits.push(h);
  for (const lane of lanes.values()) {
    lane.hits.sort((a, b) => a.time - b.time); // stays correct even mid-drag
    const { hits } = lane;
    for (let k = 0; k < hits.length; k++) {
      const own = Math.max(1, Math.round(hitLength(hits[k], lane.layer)));
      const gap = k + 1 < hits.length ? Math.round(hits[k + 1].time * fps) - Math.round(hits[k].time * fps) : Infinity;
      const len = Math.max(0, Math.min(own, gap));
      lane.times.push(hits[k].time);
      lane.lens.push(len);
      lane.cut.push(len < own);
      lane.maxLen = Math.max(lane.maxLen, own / fps);
    }
  }
  cache = { version: store.hitsVersion, fps, lanes };
  return lanes;
}

// How many frames a hit actually plays, or its own length if it isn't in a lane.
export function playedLength(hit) {
  const lane = getLanes().get(hit.layer);
  const k = lane ? lane.hits.indexOf(hit) : -1;
  return k >= 0 ? lane.lens[k] : Math.round(hitLength(hit, store.layer(hit.layer)));
}

// The fades a hit actually plays [fade in, fade out] (frames), for `len` frames played:
// its own fades, squeezed only if together they're longer than what it plays. A hit cut
// short by the next one (len shorter than its own length) still fades out completely,
// ending just as the next hit starts. (`cut` is no longer needed; kept so callers that
// pass it still work.)
export function playedFades(hit, layer, len, cut) { // eslint-disable-line no-unused-vars
  return fadeFrames(len, hitFadeIn(hit, layer), hitFadeOut(hit, layer));
}

// The hit a lane is playing at song time t (the last one that started), or null. Its
// clip effects are the ones that show then.
export function laneHitAt(lane, t) {
  const k = lowerIndex(lane.times, t);
  return k < 0 ? null : lane.hits[k];
}

// Is one of the lane's (enabled) hits playing at song time t, faded to 0% or not? (Its
// clip in Premiere covers that frame.)
export function laneClipAt(lane, t, fps) {
  const k = lowerIndex(lane.times, t);
  if (k < 0 || lane.hits[k].disabled) return false;
  const x = (t - lane.hits[k].time) * fps;
  return x >= 0 && x < lane.lens[k];
}

// Opacity (0–1) of a lane's layer at song time t. A volume trigger hit (hit.trigger)
// also follows how loud its audio is at t (audio/volumeLevels.js).
// A DISABLED hit (hit.disabled, right-click → Disable) shows nothing, but it still holds
// its spot like a disabled clip in Premiere: the hit before it still ends where it starts.
export function laneOpacityAt(lane, t, fps) {
  const k = lowerIndex(lane.times, t);
  if (k < 0) return 0;
  const hit = lane.hits[k];
  if (hit.disabled) return 0;
  const layer = lane.layer;
  const [fi, fo] = playedFades(hit, layer, lane.lens[k], lane.cut[k]);
  let v = envelopeAt((t - hit.time) * fps, lane.lens[k], fi, fo, hitShapes(hit));
  if (hit.trigger && v > 0) v *= levelAt(hit.trigger, t, fps);
  return v * (layer.opacity ?? 100) / 100;
}
