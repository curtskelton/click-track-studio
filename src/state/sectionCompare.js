// sectionCompare.js — The discrepancy checker: are all your choruses (verses, interludes…)
// the same? Right-click a section → "Compare With Other Choruses".
//
// How it decides: every hit in every chorus is measured from its chorus's start, in
// beats (in seconds without beat markers), on its own layer. Hits at the same place on
// the same layer (within a frame or so) are "the same slot". Then MAJORITY WINS:
//   • a slot most choruses have (or half of them: with two choruses, anything one has
//     and the other doesn't counts) is expected in all of them; a chorus without a hit
//     there gets a MISSING ghost: a dashed orange outline of the hit that should be there
//   • where a chorus has the hit but it looks different (length, fades, fade shapes,
//     disabled, clip effects), it gets a DIFFERENT ghost showing the look most of them have (a tie:
//     the earliest chorus's look wins). Beats rarely land on whole frames, so the same
//     hit can be 15 frames long in one chorus and 16 in the next; that's not counted:
//       – lengths match if they're the same in BEATS (within a frame and a half), or if
//         both end the same number of beats before the next hit on their layer (both
//         run right up to it, like after Remove Gaps; both leave a bar of blank…)
//       – fade outs match within a frame, or if both fade out the whole way (full
//         brightness for at most a frame)
//       – fade ins, fade shapes, disabled and clip effects are compared exactly
//   • a hit only a few of them have is left alone (the others aren't "missing" it)
// A shorter section is only compared over the part it has in common with the others.
//
// Nothing here changes the project: it only works out the ghosts. The timeline draws them
// (and works them out again whenever the hits change, so they go away as you fix things).
//
// This file has no browser-specific code, so it can be tested on its own with Node.

import { sectionKind, sectionSpans } from './sections.js';
import { beatPosOnFrame, timeAtBeat } from '../util/beatPos.js';
import { floorToFrame, snapToFrame, frameAt } from '../util/time.js';
import { hitLength, hitFadeIn, hitFadeOut } from './project.js';
import { effectsKey } from '../util/effects.js';

// The name sections are compared by: "Chorus 2" → "Chorus"; a name of your own loses
// its number too ("Hook 2" → "Hook").
export function compareName(name) {
  return sectionKind(name) || String(name).trim().replace(/\s+\d+$/, '');
}

// "Chorus" → "Choruses", "Verse" → "Verses" (for the menu item).
export function pluralName(kind) {
  return /(s|x|ch|sh)$/i.test(kind) ? `${kind}es` : `${kind}s`;
}

// The sections that share a name with this one (itself included), in time order.
export function sameKindSpans(name, project) {
  const key = compareName(name).toLowerCase();
  return sectionSpans(project).filter((s) => compareName(s.section.name).toLowerCase() === key);
}

const lookOf = (h) => [h.length, h.fadeIn, h.fadeOut, h.fadeInShape || '', h.fadeOutShape || '', h.disabled ? 1 : 0].join('|');

// What's different: { kind, sections: [{ id, name, missing, different }], ghosts: [{
//   layer, time, length, fadeIn, fadeOut, why: 'missing' | 'different', section }] }.
// null if fewer than two sections share the name.
export function compareSections(name, project) {
  const spans = sameKindSpans(name, project);
  if (spans.length < 2) return null;
  const fps = project.settings.fps;
  const clicks = project.clicks || [];
  const useBeats = clicks.length > 1;
  const frame = (t) => frameAt(t, fps);
  // Where a hit sits in its section: beats (or seconds) from the section's start.
  const startPos = (s) => (useBeats ? beatPosOnFrame(clicks, s.start, fps) : s.start);
  const relOf = (s, t) => (useBeats ? beatPosOnFrame(clicks, t, fps) : t) - startPos(s);
  // How close counts as the same place: a frame and a half.
  const beatSec = useBeats ? (clicks[clicks.length - 1] - clicks[0]) / (clicks.length - 1) : 1;
  const tol = (1.5 / fps) / beatSec;
  // A place in a section → the frame a hit there starts on (like copying does).
  const timeIn = (s, rel) => {
    if (!useBeats) return snapToFrame(Math.max(0, s.start + rel), fps);
    const pos = startPos(s) + rel;
    const t = timeAtBeat(clicks, pos);
    return Number.isInteger(pos) ? floorToFrame(Math.max(0, t), fps) : snapToFrame(Math.max(0, t), fps);
  };
  const inside = (s, t) => { const f = Math.round(t * fps); return f >= frame(s.start) && f < frame(s.end); };

  // Every hit's real length (cut short by the next hit on its layer, as it plays) and where
  // that next hit starts, to compare lengths in beats.
  const beatAt = (t) => (useBeats ? beatPosOnFrame(clicks, t, fps) : t);
  const layerOf = new Map(project.layers.map((l) => [l.id, l]));
  const info = new Map();
  const lanes = new Map();
  for (const h of project.hits) {
    if (!lanes.has(h.layer)) lanes.set(h.layer, []);
    lanes.get(h.layer).push(h);
  }
  for (const list of lanes.values()) {
    list.sort((a, b) => a.time - b.time);
    list.forEach((h, k) => {
      const layer = layerOf.get(h.layer);
      const next = list[k + 1];
      const start = Math.round(h.time * fps);
      const own = Math.max(1, Math.round(hitLength(h, layer)));
      const len = next ? Math.max(1, Math.min(own, Math.round(next.time * fps) - start)) : own;
      const end = (start + len) / fps;
      const fi = Math.round(hitFadeIn(h, layer));
      const fo = Math.round(hitFadeOut(h, layer));
      info.set(h.id, {
        lenBeats: beatAt(end) - beatAt(h.time),
        gapBeats: next ? beatAt(next.time) - beatAt(end) : null, // (blank before the next hit)
        fi, fo, hold: len - fi - fo,
        shapes: `${h.fadeInShape || ''}|${h.fadeOutShape || ''}`,
        disabled: Boolean(h.disabled),
        fx: effectsKey(h.effects), // (its clip effects, as they show; '' = none)
      });
    });
  }
  // Do two hits look the same, apart from frame rounding? (See the notes at the top.)
  const sameLook = (a, b) => {
    const x = info.get(a.id);
    const y = info.get(b.id);
    if (x.shapes !== y.shapes || x.disabled !== y.disabled || x.fi !== y.fi || x.fx !== y.fx) return false;
    const sameLength = Math.abs(x.lenBeats - y.lenBeats) <= tol
      || (x.gapBeats != null && y.gapBeats != null && Math.abs(x.gapBeats - y.gapBeats) <= tol);
    const sameFadeOut = Math.abs(x.fo - y.fo) <= 1 || (x.hold <= 1 && y.hold <= 1);
    return sameLength && sameFadeOut;
  };

  // Every hit in every section, per layer.
  const byLayer = new Map();
  spans.forEach((s, si) => {
    for (const h of project.hits) {
      if (!inside(s, h.time)) continue;
      if (!byLayer.has(h.layer)) byLayer.set(h.layer, []);
      byLayer.get(h.layer).push({ si, h, rel: relOf(s, h.time) });
    }
  });

  const ghosts = [];
  const counts = spans.map(() => ({ missing: 0, different: 0 }));
  for (const [layer, entries] of byLayer) {
    entries.sort((a, b) => a.rel - b.rel);
    // Group them into slots: the same place (within the tolerance).
    const slots = [];
    for (const e of entries) {
      const last = slots[slots.length - 1];
      if (last && e.rel - last[0].rel <= tol) last.push(e);
      else slots.push([e]);
    }
    for (const slot of slots) {
      // One hit per section (the first, if a section has two there).
      const bySection = new Map();
      for (const e of slot) if (!bySection.has(e.si)) bySection.set(e.si, e);
      // Majority wins (with half counting, so two choruses flag each other's gaps).
      if (bySection.size * 2 < spans.length) continue;
      // The look most of them have (a tie: the earliest section's).
      const present = [...bySection.values()].sort((a, b) => a.si - b.si);
      let best = null;
      for (const e of present) {
        const n = present.filter((o) => sameLook(o.h, e.h)).length;
        if (!best || n > best.n) best = { n, h: e.h };
      }
      const want = best.h;
      const rel = [...bySection.values()][0].rel;
      spans.forEach((s, si) => {
        const have = bySection.get(si);
        const base = { layer, length: want.length, fadeIn: want.fadeIn, fadeOut: want.fadeOut, section: s.section.id };
        if (have) {
          if (!sameLook(have.h, want)) {
            // (fx: only their clip effects differ → what most of them have: some, or none)
            const fxOnly = info.get(have.h.id).fx !== info.get(want.id).fx ? (info.get(want.id).fx ? 'with' : 'without') : null;
            ghosts.push({ ...base, time: have.h.time, why: 'different', hitId: have.h.id, want: lookOf(want), fx: fxOnly });
            counts[si].different++;
          }
          return;
        }
        const t = timeIn(s, rel);
        if (!inside(s, t)) return; // (a shorter section: past its end)
        ghosts.push({ ...base, time: t, why: 'missing' });
        counts[si].missing++;
      });
    }
  }
  ghosts.sort((a, b) => a.time - b.time);
  return {
    kind: compareName(name),
    sections: spans.map((s, si) => ({ id: s.section.id, name: s.section.name, ...counts[si] })),
    ghosts,
  };
}

// "Chorus 2: 2 missing, 1 different. Chorus 1 and Chorus 3 match." (for the status bar)
export function compareSummary(result) {
  if (!result) return '';
  const off = result.sections.filter((s) => s.missing || s.different);
  if (!off.length) return `All ${pluralName(result.kind).toLowerCase()} match`;
  const say = (s) => `${s.name}: ${[s.missing && `${s.missing} missing`, s.different && `${s.different} different`].filter(Boolean).join(', ')}`;
  const ok = result.sections.filter((s) => !s.missing && !s.different).map((s) => s.name);
  const okText = ok.length ? ` ${ok.length === 1 ? ok[0] : `${ok.slice(0, -1).join(', ')} and ${ok[ok.length - 1]}`} ${ok.length === 1 ? 'matches' : 'match'}.` : '';
  return off.map(say).join(' · ');
}
