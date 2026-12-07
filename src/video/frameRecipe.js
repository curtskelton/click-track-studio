// frameRecipe.js — What the picture looks like at one moment of the song: which layers
// show, how bright, with which blend mode and effects, and (for a light pass video) which
// of its frames. The Viewer draws this live while you play; the H.264 preview export
// (export/previewExport.js) draws the same thing for every frame, so the two always match.
//
// It doesn't draw anything itself (each one has its own pictures at its own size); it
// only works out the list, bottom layer first:
//   { layer, alpha (0–1: the lit hit's fade, the clip's opacity in Premiere), inner
//     (0–1: the layer's own opacity, which Premiere has INSIDE the layer's nest), flat
//     (true: the layer's nest has a black solid under its picture, see solidUnder),
//     mode (canvas blend), fx (the effect sets that show: the
//     layer's, then the lit hit's clip effects; null when none, see effectSets),
//     kind: 'picture' | 'placeholder' | 'video' | 'solid', path (picture / video file),
//     videoFrame (which frame of the video, for 'video'), color (for 'solid'),
//     group (its group's id, or null) }
// and groupModes: group id → the group's canvas blend, groupSolids: group id → the color
// of the solid at the bottom of its nest in Premiere (or null; see solidUnder). Both then
// hand it to video/composite.js, which mixes each group like a Premiere nest.
// (Peeking draws without groups, so the layer you point at always shows on its own.)
//
// peek: a list of layer ids (Ctrl + pointing at a layer's name in the timeline): then
// ONLY those layers show, at full brightness, hidden or not, hits or not, so you can
// see which light pass is which.
//
// This file has no browser-specific code, so it can be tested on its own with Node.

import { isLayerShown } from '../state/project.js';
import { laneOpacityAt, laneHitAt, laneClipAt } from '../state/lanes.js';
import { effectSets, hasActiveEffects } from '../util/effects.js';
import { blendOf, solidUnder } from '../util/blendModes.js';
import { rateFor } from '../export/xmeml.js';
import { videoFrameAt } from './videoFrames.js';
import { lowerIndex } from '../util/snap.js';

// p: the project, t: seconds, lanes: getLanes() (state/lanes.js).
// Also says whether any layer has something to show at all (anyImage), lit or not.
export function frameRecipe(p, t, lanes, { peek = null } = {}) {
  const seqFps = rateFor(p.settings.fps).exact;
  const seqFrame = Math.floor(t * seqFps + 1e-6); // the sequence frame at t
  const draws = [];
  let anyImage = false;
  const peeking = peek ? new Set(peek) : null;
  const groupModes = new Map(p.groups.map((g) => [g.id, blendOf(g).canvas]));
  const groupSolids = new Map(p.groups.map((g) => [g.id, solidUnder(blendOf(g), 'group')]));
  const layerNests = p.settings.xmlExport?.layerNests !== false; // (Export window → Nest Each Layer)
  p.layers.forEach((layer) => { // layers[0] is the bottom layer, so it's first
    const usePlaceholder = !layer.viewerImage && !layer.video && !layer.solidColor && layer.placeholder;
    if (peeking && !peeking.has(layer.id)) return; // (peeking: only those layers)
    if (!layer.viewerImage && !layer.video && !layer.solidColor && !usePlaceholder) return;
    if (!peeking && !isLayerShown(p, layer)) return; // hidden / not soloed
    anyImage = true;
    const lane = lanes.get(layer.id);
    const a = peeking ? 1 : lane ? laneOpacityAt(lane, t, p.settings.fps) : 0;
    if (a <= 0.002) {
      // Faded out to nothing. But a blended layer in a group with no black solid (a Normal
      // group) may pop in Premiere: with nothing under it, its opacity is ignored on EVERY
      // frame of its clip, even its first, at 0%. So it's drawn (at 0%), and composite.js
      // shows it at full strength if nothing is under it.
      const pops = !peeking && layer.group != null && !groupSolids.get(layer.group)
        && blendOf(layer).id !== 'normal' && lane && laneClipAt(lane, t, p.settings.fps);
      if (!pops) return;
    }
    // Like the XML: does this layer get its own nest in Premiere (always for a video, a
    // Solid Color or clip effects; otherwise when Nest Each Layer is on)? Then its own
    // opacity is inside the nest (inner), and the hit's fade is on the clip (alpha); and a
    // blended one has the nest's black solid under its picture (flat). Without a nest,
    // the clip carries both (Premiere multiplies them) and there's no solid.
    const nested = !peeking && (layerNests || Boolean(layer.video) || Boolean(layer.solidColor)
      || Boolean(lane?.hits.some((h) => h.effects && hasActiveEffects(h.effects))));
    const inner = nested ? (layer.opacity ?? 100) / 100 : 1;
    const flat = nested && !layer.solidColor && Boolean(solidUnder(blendOf(layer), 'layer'));
    const base = {
      layer,
      alpha: Math.round((inner > 0 ? a / inner : 0) * 1000) / 1000,
      inner,
      flat,
      fx: effectSets(layer, lane ? laneHitAt(lane, t) : null), // (its effects, then the lit hit's clip effects)
      mode: blendOf(layer).canvas,
      group: peeking ? null : layer.group ?? null,
    };
    if (layer.video) {
      // Which of its frames: its nest runs with the song (an un-synced layer's starts
      // again at each hit), and the frame rule is Premiere's (videoFrames.js).
      let nestFrame = seqFrame;
      if (layer.animation && lane) {
        const k = lowerIndex(lane.times, t + 1e-6);
        if (k < 0 && !peeking) return;
        nestFrame = k < 0 ? 0 : seqFrame - Math.round(lane.times[k] * seqFps); // (peeking before its first hit: its first frame)
      } else if (layer.animation && peeking) nestFrame = 0;
      const f = videoFrameAt(layer.video, nestFrame, seqFps);
      if (f == null) return; // (the video has ended there)
      draws.push({ ...base, kind: 'video', path: layer.video.path, videoFrame: f, nestFrame });
      return;
    }
    if (layer.solidColor) {
      draws.push({ ...base, kind: 'solid', color: layer.solidColor, fx: null }); // (a flat color: no effects)
      return;
    }
    if (usePlaceholder) {
      draws.push({ ...base, kind: 'placeholder' });
      return;
    }
    draws.push({ ...base, kind: 'picture', path: layer.viewerImage });
  });
  return { draws, anyImage, seqFrame, seqFps, groupModes, groupSolids };
}
