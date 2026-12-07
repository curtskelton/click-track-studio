// actions.js — Every edit to the project goes through a function in here.
//
// Keeping all edits in one place means each one remembers to (1) save an undo
// checkpoint first, and (2) announce the change so the screen updates and the
// project is marked unsaved.

import { store, changed } from './store.js';
import { matchCrossfadeShapes, relink, linkGroups } from './links.js';
import { defaultEffects, cleanEffects, effectDef, hasChangedEffects } from '../util/effects.js';
import { isBlendMode, DEFAULT_BLEND } from '../util/blendModes.js';
import { newId, createLayer, isHexColor, fadeOutForLength, gatherGroups, keepNewestPerFrame, hitLook, carryLook, hitFadeIn, hitFadeOut, hitLength, lookFromDesign, cleanDesign, syncedBypass } from './project.js';
import { lowerIndex, nearest } from '../util/snap.js';
import { gridFor } from '../util/grid.js';
import { snapToFrame, floorToFrame } from '../util/time.js';
import { patternLengthFrames, nextPatternStart } from '../util/pattern.js';
import { isUndoableSetting } from './history.js';
import { getLanes, playedFades } from './lanes.js';
import { reorderLayers } from './layerOrder.js';

const byTime = (a, b) => a.time - b.time || a.id - b.id;

export function checkpoint(label) {
  store.history.checkpoint(store.project, label);
}

// Live edits: while you drag a number box (or type in it), every new value is shown at
// once, but the whole drag is ONE undo step. The first live change saves a checkpoint;
// endLive() (when you let go / press Enter) closes it.
let live = null; // which box is being edited live, or null
export function liveCheckpoint(key, label) {
  if (live === key) return;
  checkpoint(label);
  live = key;
}
export function endLive() {
  live = null;
}

// ---------- Cut short = trimmed (like Premiere's overwrite) ----------
// After every finished edit (store.changed runs this), any hit that now plays SHORTER
// than it did before the edit, because a new or moved hit starts inside it, is trimmed to
// what it plays: its length, and the fades it plays (fitted the same way, so it looks
// exactly the same). It's part of the same undo step. A whole song-long solid that gets
// cut is a normal hit after that. Hits cut short before (in older projects) are left as
// they are until something cuts them again. noteOnly: just note how long every hit plays
// (a new project, Undo / Redo).
// Only hits that were already there and stayed put are trimmed: a NEW hit (a solid you
// just added, say) or a hit you just moved keeps its own length.
let playedBefore = new Map(); // hit id → { len: frames it played, start: its start frame } after the last finished edit
function trimCutHits({ noteOnly = false } = {}) {
  const lanes = getLanes();
  const fps = store.project.settings.fps;
  const now = new Map();
  let trimmed = 0;
  for (const lane of lanes.values()) {
    lane.hits.forEach((h, k) => {
      const len = lane.lens[k];
      const start = Math.round(h.time * fps);
      const own = Math.max(1, Math.round(hitLength(h, lane.layer)));
      const before = playedBefore.get(h.id);
      if (!noteOnly && before && before.start === start && len >= 1 && len < own && len < before.len) {
        const [fi, fo] = playedFades(h, lane.layer, len);
        h.length = len;
        h.fadeIn = Math.round(fi);
        h.fadeOut = Math.round(fo);
        delete h.solid;
        trimmed++;
      }
      now.set(h.id, { len, start });
    });
  }
  playedBefore = now;
  if (trimmed) store.hitsVersion++;
  return trimmed;
}
store.trimCutHits = trimCutHits;

// ---------- Undo / redo ----------

export function undo() {
  const label = store.history.undo(store.project);
  if (label) afterHistoryJump();
  return label;
}

export function redo() {
  const label = store.history.redo(store.project);
  if (label) afterHistoryJump();
  return label;
}

function afterHistoryJump() {
  pruneSelection();
  if (store.activeLayerId && !store.project.layers.some((l) => l.id === store.activeLayerId)) store.activeLayerId = null;
  store.historyJump = true; // (no trimming: put back exactly what was there)
  changed('layers');
  store.historyJump = false;
  changed('sections');
  changed('clicks');
  changed('settings');
  store.emit('undo'); // app.js: bring the stems' sound in line (see stems.js)
  store.emit('selection');
}

// ---------- Snapping ----------

// Are there any markers to snap to?
export function hasGrid() {
  return gridFor(store.project).times.length > 0;
}

// Move a time to the nearest beat / in-between marker (unchanged if there are none).
// The result is the frame that marker falls in (at or before it, never after: a light a
// hair early looks right, a hair late looks out of sync).
export function gridSnap(t) {
  const times = gridFor(store.project).times;
  if (!times.length) return t;
  return floorToFrame(nearest(times, t), store.project.settings.fps);
}

// ---------- Hits ----------

// Add one hit and return it. If that frame of the layer already has a hit, the new one
// replaces it (one hit per frame per layer; the newer one wins).
// Hits always start exactly on a frame:
//   snap  – go to the nearest beat marker, then the nearest frame to it
//   floor – a live tap: the frame it falls in (a frame early rather than a frame late)
//   neither – the nearest frame
export function addHit(layerId, time, { snap = false, floor = false, checkpointLabel = 'Add hit' } = {}) {
  const p = store.project;
  if (store.layer(layerId)?.locked) return null; // locked layers can't be changed
  const fps = p.settings.fps;
  const t = snap ? snapToFrame(gridSnap(time), fps) : floor ? floorToFrame(time, fps) : snapToFrame(time, fps);

  // One hit per frame per layer: a new hit on a frame that already has one replaces it.
  const old = p.hits.find((h) => h.layer === layerId && Math.abs(h.time - t) < 0.5 / fps);

  if (checkpointLabel) checkpoint(checkpointLabel);
  if (old) {
    p.hits = p.hits.filter((h) => h !== old);
    store.selection.delete(old.id);
  }
  // It looks like the hit design in the HITS panel (length, fades, fade shapes).
  const hit = { id: newId(p), layer: layerId, time: t, ...lookFromDesign(p.hitDesign) };
  // Insert in time order (hits are always kept sorted).
  const times = p.hits.map((h) => h.time);
  p.hits.splice(lowerIndex(times, t) + 1, 0, hit);
  changed('hits');
  return hit;
}

export function deleteSelected(label = 'Delete hits') {
  const sel = store.selection;
  if (!sel.size) return 0;
  checkpoint(label);
  const before = store.project.hits.length;
  store.project.hits = store.project.hits.filter((h) => !sel.has(h.id));
  sel.clear();
  changed('hits');
  store.emit('selection');
  return before - store.project.hits.length;
}

export function snapSelected() {
  const sel = store.selection;
  if (!sel.size || !hasGrid()) return 0;
  checkpoint('Snap hits');
  let n = 0;
  for (const h of store.project.hits) {
    if (!sel.has(h.id)) continue;
    h.time = snapToFrame(gridSnap(h.time), store.project.settings.fps);
    n++;
  }
  // Snapped onto a frame that already had a hit? The snapped one wins (and if two
  // snapped hits land together, one is kept).
  removeStackedHits(new Set(sel));
  store.project.hits.sort(byTime);
  changed('hits');
  store.emit('selection');
  return n;
}

// Change the selected hits' look. Each key in `patch` is 'length', 'fadeIn', 'fadeOut',
// 'fadeInShape' or 'fadeOutShape' (a shape of null = a plain Cross Dissolve fade).
export function updateSelectedHits(patch, label = 'Edit hits', { live: isLive = false } = {}) {
  const sel = store.selection;
  if (!sel.size) return 0;
  if (isLive) liveCheckpoint(`hits:${label}`, label);
  else checkpoint(label);
  let n = 0;
  for (const h of store.project.hits) {
    if (!sel.has(h.id) || isLocked(h.layer)) continue;
    // A new length (and no new fade out): a hit at full brightness for at most a frame
    // keeps fading out the whole way (fadeOutForLength).
    if (patch.length != null && patch.fadeOut == null && h.link == null) {
      const layer = store.layer(h.layer);
      const fo = fadeOutForLength(hitLength(h, layer), hitFadeIn(h, layer), hitFadeOut(h, layer), patch.length);
      if (fo !== hitFadeOut(h, layer)) h.fadeOut = fo;
    }
    for (const [k, v] of Object.entries(patch)) {
      if ((k === 'fadeInShape' || k === 'fadeOutShape') && (v == null || v === 'dissolve')) delete h[k];
      else h[k] = v;
    }
    n++;
  }
  changed('hits');
  return n;
}

// Add a run of hits on one layer (the "constant beat" tool). `frames` are frame
// numbers. `removeIds` are existing hits to delete first (when overriding). Every new hit
// looks like `look` (a hit design or preset). Returns the new hits.
export function addConstantBeat(layerId, frames, opts, removeIds = []) {
  return addConstantBeats([{ layerId, frames, removeIds }], opts);
}

// Several layers at once (a pattern across layers), as ONE undo step.
// parts: [{ layerId, frames, removeIds }]
export function addConstantBeats(parts, { look, label = null }) {
  const p = store.project;
  const usable = parts.filter((part) => {
    const layer = store.layer(part.layerId);
    return layer && !layer.locked && part.frames.length;
  });
  if (!usable.length) return [];
  checkpoint(label || (usable.length > 1 ? 'Add pattern' : 'Add constant beat'));
  const doomed = new Set(usable.flatMap((part) => part.removeIds || []));
  if (doomed.size) p.hits = p.hits.filter((h) => !doomed.has(h.id));
  const fps = p.settings.fps;
  const added = [];
  for (const { layerId, frames, lens } of usable) {
    for (const [k, f] of frames.entries()) {
      const hit = { id: newId(p), layer: layerId, time: f / fps, ...lookFromDesign(look || p.hitDesign) };
      if (lens?.[k]) hit.length = lens[k]; // "each hit lasts until the next one": its own length
      p.hits.push(hit);
      added.push(hit);
    }
  }
  p.hits.sort(byTime);
  store.selection.clear();
  for (const h of added) store.selection.add(h.id);
  pruneSelection();
  changed('hits');
  store.emit('selection');
  return added;
}

// Volume trigger (+ Add → Volume Trigger, see audio/volumeLevels.js): ONE hit on each of
// these layers from startFrame to endFrame (both included), whose brightness follows the
// audio. look: { fadeIn, fadeOut } (frames). replace: first remove the hits already in
// that stretch on those layers (else they cut the trigger short, like any next hit).
// One undo step. Returns the new hits.
export function addTriggerHits(layerIds, startFrame, endFrame, { fadeIn = 0, fadeOut = 0 } = {}, trigger, { replace = false } = {}) {
  const p = store.project;
  const fps = p.settings.fps;
  const layers = layerIds.map((id) => store.layer(id)).filter((l) => l && !l.locked);
  if (!layers.length || endFrame < startFrame) return [];
  checkpoint(layers.length > 1 ? 'Add volume triggers' : 'Add volume trigger');
  const ids = new Set(layers.map((l) => l.id));
  if (replace) {
    p.hits = p.hits.filter((h) => {
      const f = Math.round(h.time * fps);
      return !(ids.has(h.layer) && f >= startFrame && f <= endFrame);
    });
  }
  const added = layers.map((l) => ({
    id: newId(p),
    layer: l.id,
    time: startFrame / fps,
    length: endFrame - startFrame + 1,
    fadeIn,
    fadeOut,
    trigger: { ...trigger },
  }));
  p.hits.push(...added);
  removeStackedHits(new Set(added.map((h) => h.id))); // (one already on that frame: the trigger wins)
  p.hits.sort(byTime);
  store.selection.clear();
  for (const h of added) store.selection.add(h.id);
  pruneSelection();
  changed('hits');
  store.emit('selection');
  return added;
}

// Give these hits a volume trigger (or change theirs), or take it away (trigger = null).
// One undo step. Returns how many changed.
export function setHitsTrigger(ids, trigger) {
  const want = new Set(ids);
  const hits = store.project.hits.filter((h) => want.has(h.id) && !isLocked(h.layer));
  if (!hits.length) return 0;
  checkpoint(trigger ? (hits.length > 1 ? 'Volume triggers' : 'Volume trigger') : 'Remove volume trigger');
  for (const h of hits) {
    if (trigger) h.trigger = { ...trigger };
    else delete h.trigger;
  }
  changed('hits');
  return hits.length;
}

// Disable these hits (off = true) or enable them again (off = false). A disabled hit
// stays on the timeline (drawn dark) but shows nothing in the Viewer or the H.264
// preview, and is a disabled clip in the Premiere XML (see lanes.js). One undo step.
// Returns how many changed.
export function setHitsDisabled(ids, off) {
  const want = new Set(ids);
  const hits = store.project.hits.filter((h) => want.has(h.id) && !isLocked(h.layer) && Boolean(h.disabled) !== off);
  if (!hits.length) return 0;
  checkpoint(`${off ? 'Disable' : 'Enable'} ${hits.length === 1 ? 'hit' : 'hits'}`);
  for (const h of hits) {
    if (off) h.disabled = true;
    else delete h.disabled;
  }
  changed('hits');
  return hits.length;
}

// Continue pattern: add copies of the selected hits (see util/continuePattern.js and
// ui/continuePatternPanel.js). copies: [{ layerId, frame, look, link, repeat }] — each
// keeps the look (length, fades) of the hit it copies. removeIds: hits to replace.
// Linked hits stay linked within each repeat, not to the originals. One undo step.
export function addPatternCopies(copies, { removeIds = [], label = 'Continue pattern' } = {}) {
  const p = store.project;
  const usable = copies.filter((c) => {
    const layer = store.layer(c.layerId);
    return layer && !layer.locked;
  });
  if (!usable.length) return [];
  checkpoint(label);
  const doomed = new Set(removeIds);
  if (doomed.size) p.hits = p.hits.filter((h) => !doomed.has(h.id));
  const fps = p.settings.fps;
  const added = [];
  const byRepeat = new Map();
  for (const c of usable) {
    const hit = { id: newId(p), layer: c.layerId, time: Math.max(0, c.frame) / fps };
    carryLook(hit, c.look, store.layer(c.layerId));
    if (c.link != null) hit.link = c.link;
    p.hits.push(hit);
    added.push(hit);
    if (!byRepeat.has(c.repeat)) byRepeat.set(c.repeat, []);
    byRepeat.get(c.repeat).push(hit);
  }
  for (const group of byRepeat.values()) relink(group, () => newId(p));
  removeStackedHits(new Set(added.map((h) => h.id)));
  p.hits.sort(byTime);
  store.selection.clear();
  for (const h of added) store.selection.add(h.id);
  pruneSelection();
  changed('hits');
  store.emit('selection');
  return p.hits.filter((h) => store.selection.has(h.id));
}

// A new frame rate: every hit moves to the nearest frame at the new rate (lengths and
// fades are already in frames). Two hits that land on the same frame: the newer is kept.
export function changeFps(fps) {
  const p = store.project;
  if (fps === p.settings.fps) return;
  checkpoint('Change frame rate');
  p.settings.fps = fps;
  for (const h of p.hits) h.time = snapToFrame(h.time, fps);
  p.hits = keepNewestPerFrame(p.hits, fps); // two hits on one frame: keep the newer
  p.hits.sort(byTime);
  pruneSelection();
  changed('settings');
  changed('hits');
}

// After a drag: if two hits on one layer ended up on the same frame, keep the one that
// was dragged there (`winners`) and remove the other, like an overwrite in Premiere.
export function removeStackedHits(winners) {
  const fps = store.project.settings.fps;
  const taken = new Map(); // "layer:frame" -> id of the dragged hit there
  for (const h of store.project.hits) {
    if (winners.has(h.id)) taken.set(`${h.layer}:${Math.round(h.time * fps)}`, h.id);
  }
  const before = store.project.hits.length;
  store.project.hits = store.project.hits.filter((h) => {
    const owner = taken.get(`${h.layer}:${Math.round(h.time * fps)}`);
    return owner === undefined || owner === h.id;
  });
  if (store.project.hits.length !== before) pruneSelection();
  return before - store.project.hits.length;
}

export function sortHits() {
  store.project.hits.sort(byTime);
}

// ---------- Copy / cut / paste ----------
// The clipboard keeps the RHYTHM of the copied hits, not their place: for each hit, how
// many frames after the first copied hit it is, which layer it's on counted from the
// lowest copied layer, and any length / fades of its own. So the same pattern can be
// pasted anywhere, onto any layer.

export function copySelected() {
  const picked = store.project.hits.filter((h) => store.selection.has(h.id));
  if (!picked.length) return 0;
  store.clipboard = buildClip(picked);
  return picked.length;
}

// The rhythm of some hits, ready to paste (see copySelected).
function buildClip(picked) {
  const p = store.project;
  const fps = p.settings.fps;
  const indexOf = new Map(p.layers.map((l, i) => [l.id, i]));
  const firstFrame = Math.min(...picked.map((h) => Math.round(h.time * fps)));
  const layers = picked.map((h) => indexOf.get(h.layer));
  const low = Math.min(...layers);
  const startFrames = picked.map((h) => Math.round(h.time * fps) - firstFrame).sort((a, b) => a - b);
  const lone = picked.length === 1 ? Math.round(picked[0].length ?? store.layer(picked[0].layer)?.length ?? 1) : 1;
  return {
    lowLayer: low,                            // where the lowest copied layer was
    span: Math.max(...layers) - low + 1,      // how many layers the pattern covers
    activeAtCopy: store.activeLayerId,        // see "paste" in app.js
    lengthFrames: patternLengthFrames(startFrames, lone), // used when there are no beats
    items: picked.map((h) => ({
      frame: Math.round(h.time * fps) - firstFrame,
      layerOffset: indexOf.get(h.layer) - low,
      look: hitLook(h, store.layer(h.layer)), // its length and fades, kept wherever it's pasted
      link: h.link ?? null, // linked copies are linked to each other (not to these)
    })),
  };
}

export function cutSelected() {
  const n = copySelected();
  if (n) deleteSelected('Cut hits');
  return n;
}

// Paste the copied pattern. `frame`: where the first copied hit lands. `layerIndex`:
// which layer the LOWEST copied layer lands on (null = the layers they came from). If
// the pattern would stick out above the top layer, it's moved down to fit.
// A pasted hit on the same frame as an existing one on that layer replaces it.
// Returns { count, layer, topLayer, firstFrame, lastFrame } (layer / topLayer = the
// lowest / highest layer used; first / last = where the first / last hit landed), or null.
export function pasteHits(frame, layerIndex = null, clip = store.clipboard, label = 'Paste hits') {
  const p = store.project;
  if (!clip || !clip.items.length || !p.layers.length) return null;
  const base = Math.max(0, Math.min(layerIndex ?? clip.lowLayer, p.layers.length - clip.span));
  checkpoint(label);
  const fps = p.settings.fps;
  const added = new Set();
  const pasted = [];
  store.selection.clear();
  for (const item of clip.items) {
    const layer = p.layers[Math.min(p.layers.length - 1, base + item.layerOffset)];
    if (layer.locked) continue; // locked layers are left alone
    const hit = { id: newId(p), layer: layer.id, time: Math.max(0, frame + item.frame) / fps };
    carryLook(hit, item.look, layer); // same length and fades as the copied hit
    if (item.link != null) hit.link = item.link;
    p.hits.push(hit);
    pasted.push(hit);
    added.add(hit.id);
    store.selection.add(hit.id);
  }
  relink(pasted, () => newId(p)); // pasted linked hits: linked to each other
  removeStackedHits(added);
  p.hits.sort(byTime);
  pruneSelection();
  changed('hits');
  store.emit('selection');
  const lastOffset = Math.max(...clip.items.map((it) => it.frame));
  return {
    count: added.size,
    layer: p.layers[base],
    topLayer: p.layers[Math.min(p.layers.length - 1, base + clip.span - 1)],
    firstFrame: Math.max(0, frame),
    lastFrame: Math.max(0, frame + lastOffset),
  };
}

// Duplicate (Ctrl+D): put a copy of the selected hits right after them, on the same
// layers (the next copy starts on the next whole beat, like repeated pasting). The copy
// is selected, so pressing Ctrl+D again keeps going. Doesn't touch the clipboard.
export function duplicateSelected() {
  const p = store.project;
  const picked = p.hits.filter((h) => store.selection.has(h.id));
  if (!picked.length) return null;
  const fps = p.settings.fps;
  const clip = buildClip(picked);
  const frames = picked.map((h) => Math.round(h.time * fps));
  const first = Math.min(...frames);
  const last = Math.max(...frames);
  const next = nextPatternStart(p.clicks, first / fps, last / fps, clip.lengthFrames / fps, 1 / fps);
  return pasteHits(Math.round(snapToFrame(next, fps) * fps), clip.lowLayer, clip, 'Duplicate hits');
}

// Nudge (Alt + ← / →): move the selected hits by some frames. Quick repeated nudges
// count as one undo step.
let lastNudge = 0;
export function nudgeSelected(frames) {
  const p = store.project;
  const sel = store.selection;
  if (!sel.size) return 0;
  const fps = p.settings.fps;
  const picked = p.hits.filter((h) => sel.has(h.id));
  // Don't push anything before 0:00.
  const earliest = Math.min(...picked.map((h) => Math.round(h.time * fps)));
  const by = Math.max(frames, -earliest);
  if (!by) return 0;
  if (performance.now() - lastNudge > 1500) checkpoint('Nudge hits');
  lastNudge = performance.now();
  for (const h of picked) h.time = (Math.round(h.time * fps) + by) / fps;
  removeStackedHits(new Set(sel));
  p.hits.sort(byTime);
  pruneSelection();
  changed('hits');
  return picked.length;
}

// Reverse across layers: flip the selected hits upside down across the layers they
// cover, so a roll going up (L1 → L4) goes down (L4 → L1). Their times don't change.
export function reverseSelectedLayers() {
  const p = store.project;
  const picked = p.hits.filter((h) => store.selection.has(h.id));
  const indexOf = new Map(p.layers.map((l, i) => [l.id, i]));
  const idx = picked.map((h) => indexOf.get(h.layer));
  const low = Math.min(...idx);
  const high = Math.max(...idx);
  if (!picked.length || low === high) return 0;
  checkpoint('Reverse across layers');
  picked.forEach((h, k) => {
    const look = hitLook(h, store.layer(h.layer));
    const to = p.layers[low + high - idx[k]];
    h.layer = to.id;
    carryLook(h, look, to); // keeps its length and fades on its new layer
  });
  removeStackedHits(new Set(store.selection));
  p.hits.sort(byTime);
  changed('hits');
  return picked.length;
}

// Shuffle: move each selected hit to a random OTHER layer among `layerIds` (the selected
// layer names). Every hit keeps its frame, length and fades; only its layer changes.
// It never lands on a layer that already has a hit on that frame, and the next hit
// avoids the layer the one before it just got (so a shuffled fill doesn't stutter on
// one layer). A hit with nowhere to go stays put. Locked layers are left out.
// random: () => 0…1 (tests pass their own). Returns how many hits moved.
export function shuffleSelectedHits(layerIds, random = Math.random) {
  const p = store.project;
  const fps = p.settings.fps;
  const targets = layerIds.map((id) => store.layer(id)).filter((l) => l && !l.locked);
  const picked = p.hits.filter((h) => store.selection.has(h.id)).sort(byTime);
  if (!picked.length || targets.length < 2) return 0;
  const frameOf = (h) => Math.round(h.time * fps);
  // Which layers already have a hit on each frame (the hits that stay put, and then each
  // shuffled hit once it's placed).
  const taken = new Map(); // frame → Set of layer ids
  const take = (f, id) => { if (!taken.has(f)) taken.set(f, new Set()); taken.get(f).add(id); };
  const moving = new Set(picked.map((h) => h.id));
  for (const h of p.hits) if (!moving.has(h.id)) take(frameOf(h), h.layer);
  let moved = 0;
  let previous = null;
  for (const h of picked) {
    const f = frameOf(h);
    const free = targets.filter((l) => l.id !== h.layer && !taken.get(f)?.has(l.id));
    const fresh = free.filter((l) => l.id !== previous);
    const choices = fresh.length ? fresh : free;
    if (!choices.length) { take(f, h.layer); previous = h.layer; continue; }
    const to = choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))];
    if (!moved) checkpoint(picked.length === 1 ? 'Shuffle hit' : 'Shuffle hits'); // (only once something moves)
    const look = hitLook(h, store.layer(h.layer));
    h.layer = to.id;
    carryLook(h, look, to); // keeps its length and fades on its new layer
    take(f, to.id);
    previous = to.id;
    moved++;
  }
  if (!moved) return 0;
  p.hits.sort(byTime);
  changed('hits');
  return moved;
}

// Remove gaps (right-click selected hits → Remove gaps): on each layer, each of these
// hits ends exactly where the NEXT selected hit on the SAME layer begins, so every layer
// runs end to start with no gaps (and no overlaps). Layers are handled on their own.
// Where each hit STARTS never changes. Hits starting on the same frame all reach the next
// later start; a layer's last one keeps its length. Fades stay as they are (fitted into
// the new length if needed). One undo step. Returns how many hits changed length.
export function removeGaps(ids) {
  const p = store.project;
  const fps = p.settings.fps;
  const want = new Set(ids);
  const picked = p.hits.filter((h) => want.has(h.id) && !isLocked(h.layer));
  if (picked.length < 2) return 0;
  const startsOf = new Map(); // layer id → its selected hits' start frames, in order
  for (const h of picked) {
    if (!startsOf.has(h.layer)) startsOf.set(h.layer, new Set());
    startsOf.get(h.layer).add(Math.round(h.time * fps));
  }
  for (const [id, set] of startsOf) startsOf.set(id, [...set].sort((x, y) => x - y));
  const changes = [];
  for (const h of picked) {
    const f = Math.round(h.time * fps);
    const starts = startsOf.get(h.layer);
    const next = starts.find((s) => s > f);
    if (next == null) continue; // (the last: keeps its length)
    const len = next - f;
    if (len !== Math.round(hitLength(h, store.layer(h.layer)))) changes.push([h, len]);
  }
  if (!changes.length) return 0;
  checkpoint('Remove gaps');
  for (const [h, len] of changes) {
    const layer = store.layer(h.layer);
    const was = Math.round(hitLength(h, layer));
    if (h.link == null) h.fadeOut = fadeOutForLength(was, hitFadeIn(h, layer), hitFadeOut(h, layer), len); // (a decaying hit keeps decaying the whole way)
    h.length = len;
    delete h.solid; // (its length is set by hand now)
  }
  changed('hits');
  return changes.length;
}

// Razor (right-click a hit → Razor here): cut these hits in two at `frame` (sequence
// frame), like Premiere's razor. Only hits that are playing at that frame are cut (it's
// past their first frame and before their end). The first part keeps the fade in, the
// second the fade out, and the cut itself has no fade, so the picture is exactly the same
// as before; you just get two clips to move, trim or delete on their own. Each part keeps
// the rest of the look (a volume trigger too). The new second parts come out selected,
// together with the first parts. One undo step. Returns how many hits were cut.
export function razorHits(ids, frame) {
  const p = store.project;
  const fps = p.settings.fps;
  const want = new Set(ids);
  const lanes = getLanes();
  const cuts = [];
  for (const h of p.hits) {
    if (!want.has(h.id) || isLocked(h.layer)) continue;
    const start = Math.round(h.time * fps);
    const lane = lanes.get(h.layer);
    const k = lane ? lane.hits.indexOf(h) : -1;
    const plays = k >= 0 ? lane.lens[k] : Math.round(hitLength(h, store.layer(h.layer)));
    if (frame > start && frame < start + plays) cuts.push({ h, start, plays });
  }
  if (!cuts.length) return 0;
  checkpoint(cuts.length > 1 ? 'Razor hits' : 'Razor hit');
  const added = [];
  for (const { h, start, plays } of cuts) {
    const layer = store.layer(h.layer);
    const before = frame - start;
    const after = plays - before;
    const fadeIn = hitFadeIn(h, layer);
    const fadeOut = hitFadeOut(h, layer);
    const second = { ...h, id: newId(p), time: frame / fps, length: after, fadeIn: 0, fadeOut: Math.min(fadeOut, after) };
    delete second.fadeInShape;
    delete second.link; // (the new part starts unlinked)
    if (h.trigger) second.trigger = { ...h.trigger };
    if (h.solid) { delete h.solid; delete second.solid; } // (two pieces: no longer one song-long solid)
    h.length = before;
    h.fadeIn = Math.min(fadeIn, before);
    h.fadeOut = 0;
    delete h.fadeOutShape;
    p.hits.push(second);
    added.push(second);
  }
  p.hits.sort(byTime);
  for (const s of added) store.selection.add(s.id);
  pruneSelection();
  changed('hits');
  store.emit('selection');
  return cuts.length;
}

// Alt+drag (timeline.js): copies of these hits, left exactly where they are, while the
// originals get dragged away. (The caller has already made the undo checkpoint.)
export function copyHitsInPlace(ids) {
  const p = store.project;
  const want = new Set(ids);
  const copies = p.hits.filter((h) => want.has(h.id)).map((h) => ({ ...h, id: newId(p) }));
  // The hits left where they were keep the links; the ones you drag away (the new copy)
  // come out unlinked.
  for (const h of p.hits) if (want.has(h.id)) delete h.link;
  p.hits.push(...copies);
  p.hits.sort(byTime);
  return copies.length;
}

// ---------- Linking hits (crossfades, see links.js) ----------

// Link the selected hits (with everything they were already linked to). Returns how
// many hits the link has now.
export function linkSelected() {
  const p = store.project;
  const picked = p.hits.filter((h) => store.selection.has(h.id));
  if (picked.length < 2) return 0;
  checkpoint('Link hits');
  const joined = new Set(picked.map((h) => h.link).filter((v) => v != null));
  const id = newId(p);
  let n = 0;
  for (const h of p.hits) {
    if (store.selection.has(h.id) || (h.link != null && joined.has(h.link))) {
      h.link = id;
      n++;
    }
  }
  changed('hits');
  return n;
}

// Unlink the selected hits (their fades stay as they are, free to change again).
//  - Plain: the hits on either side of an unlinked one stay linked to each other (the
//    chain closes up: they now hand over straight across the gap).
//  - { breakChain: true }: the link is split there. The hits before it and the hits
//    after it become two separate links (with several unlinked, one link per piece).
export function unlinkSelected({ breakChain = false } = {}) {
  const p = store.project;
  const sel = store.selection;
  const picked = p.hits.filter((h) => sel.has(h.id) && h.link != null);
  if (!picked.length) return 0;
  checkpoint(breakChain ? 'Unlink and break the chain' : 'Unlink hits');
  if (breakChain) {
    for (const list of linkGroups(p).values()) { // (each link's hits in time order)
      if (!list.some((h) => sel.has(h.id))) continue;
      let id = null; // the link of the piece we're in (a new one after every break)
      for (const h of list) {
        if (sel.has(h.id)) {
          id = null;
          continue;
        }
        if (id === null) id = newId(p);
        h.link = id;
      }
    }
  }
  for (const h of picked) delete h.link;
  changed('hits'); // (a piece with one hit left isn't a link any more: see syncLinks)
  return picked.length;
}

// Is a selected hit in the MIDDLE of a link (linked hits before and after it)? Then
// unlinking it can either close the chain up or break it in two.
export function unlinkCanBreak() {
  const sel = store.selection;
  for (const list of linkGroups(store.project).values()) {
    const first = list.findIndex((h) => !sel.has(h.id));
    const last = list.length - 1 - [...list].reverse().findIndex((h) => !sel.has(h.id));
    if (first < 0) continue;
    if (list.some((h, i) => sel.has(h.id) && i > first && i < last)) return true;
  }
  return false;
}

// Are all the selected hits already linked together (one link)?
export function selectionIsOneLink() {
  const picked = store.project.hits.filter((h) => store.selection.has(h.id));
  return picked.length > 1 && picked[0].link != null && picked.every((h) => h.link === picked[0].link);
}

// The hits linked to this one (not counting itself).
export function linkedTo(hit) {
  if (hit?.link == null) return [];
  return (linkGroups(store.project).get(hit.link) || []).filter((h) => h.id !== hit.id);
}

// ---------- Selection ----------

export function selectAll() {
  store.selection.clear();
  for (const h of store.project.hits) if (!isLocked(h.layer)) store.selection.add(h.id);
  store.emit('selection');
}

// Is this layer locked? (Its hits can't be selected or changed.)
export function isLocked(layerId) {
  return Boolean(store.layer(layerId)?.locked);
}

// Esc: unselect the hits (and the layers picked in the timeline's layer names).
export function clearSelection() {
  if (store.layerSelection.size) {
    store.layerSelection.clear();
    store.emit('layerSelection');
  }
  if (!store.selection.size) return;
  store.selection.clear();
  store.emit('selection');
}

export function pruneSelection() {
  const ids = new Set(store.project.hits.map((h) => h.id));
  for (const id of [...store.selection]) if (!ids.has(id)) store.selection.delete(id);
}

export function selectLayerHits(layerId, { add = false } = {}) {
  if (!add) store.selection.clear();
  if (isLocked(layerId)) { store.emit('selection'); return; }
  for (const h of store.project.hits) if (h.layer === layerId) store.selection.add(h.id);
  store.emit('selection');
}

// ---------- Layers ----------

// A new layer: on top, or just above the layer `aboveId` (in the same group).
// { animation: true } makes an un-synced layer (see project.js).
export function addLayer({ aboveId = null, animation = false } = {}) {
  const p = store.project;
  checkpoint(animation ? 'Add un-synced layer' : 'Add layer');
  const layer = createLayer(p, { animation });
  const i = aboveId == null ? -1 : p.layers.findIndex((l) => l.id === aboveId);
  if (i < 0) p.layers.push(layer);
  else {
    layer.group = p.layers[i].group ?? null;
    p.layers.splice(i + 1, 0, layer);
  }
  store._layerMap = null;
  changed('layers');
  return layer;
}

// Add n layers at once (one undo step), just above aboveId (or on top). Returns them.
export function addLayers(n, { aboveId = null, animation = false } = {}) {
  const p = store.project;
  checkpoint(`Add ${n} ${animation ? 'un-synced ' : ''}layers`);
  const added = [];
  let i = aboveId == null ? -1 : p.layers.findIndex((l) => l.id === aboveId);
  for (let k = 0; k < n; k++) {
    const layer = createLayer(p, { animation });
    if (i < 0) p.layers.push(layer);
    else {
      layer.group = p.layers[i].group ?? null;
      p.layers.splice(i + 1, 0, layer);
      i++;
    }
    added.push(layer);
  }
  store._layerMap = null;
  changed('layers');
  return added;
}

// Mass import (Project panel → Import): one new layer per file, on top of the others,
// items[0] the lowest. items: [{ name, viewerImage, video }]. One undo step. Returns the
// new layers (bottom first).
// The EMPTY layers come first: a layer with no picture or video, no hits, and not locked
// (like the blank ones a new project starts with) gets the next file, lowest layer first,
// and takes its name. Only the files left over become new layers, on top.
// Returns every layer that got a file, bottom first (the first file is the lowest), and
// how many of them were filled rather than added: { layers, filled }.
export function importLayers(items) {
  const p = store.project;
  if (!items.length) return { layers: [], filled: 0 };
  checkpoint(`Import ${items.length} layer${items.length === 1 ? '' : 's'}`);
  const withHits = new Set(p.hits.map((h) => h.layer));
  const empty = p.layers.filter((l) => !l.viewerImage && !l.video && !l.solidColor && !l.locked && !withHits.has(l.id));
  const used = [];
  let filled = 0;
  for (const it of items) {
    let layer = empty.shift();
    if (layer) {
      layer.name = it.name;
      filled++;
    } else {
      layer = createLayer(p, { name: it.name });
      p.layers.push(layer);
    }
    layer.viewerImage = it.video ? null : it.viewerImage || null;
    layer.video = it.video || null;
    layer.placeholder = false;
    layer.solidColor = null;
    used.push(layer);
  }
  store._layerMap = null;
  changed('layers');
  const order = new Map(p.layers.map((l, i) => [l.id, i]));
  return { layers: used.sort((a, b) => order.get(a.id) - order.get(b.id)), filled };
}

// Turn these layers upside down among themselves (the top one goes to the bottom of
// their places…). The other layers stay where they are. One undo step.
export function reverseLayerOrder(ids) {
  const p = store.project;
  const want = new Set(ids);
  const slots = p.layers.map((l, i) => (want.has(l.id) ? i : -1)).filter((i) => i >= 0);
  if (slots.length < 2) return;
  checkpoint('Reverse layer order');
  const picked = slots.map((i) => p.layers[i]).reverse();
  slots.forEach((i, k) => { p.layers[i] = picked[k]; });
  p.layers = gatherGroups(p.layers); // (a group's layers always stay together)
  store._layerMap = null;
  changed('layers');
}

export function removeLayer(id) {
  removeLayers([id]);
}

// Remove several layers (and their hits) as one undo step.
export function removeLayers(ids) {
  const gone = new Set(ids);
  const p = store.project;
  if (!p.layers.some((l) => gone.has(l.id))) return;
  checkpoint(gone.size === 1 ? 'Remove layer' : `Remove ${gone.size} layers`);
  p.layers = p.layers.filter((l) => !gone.has(l.id));
  p.hits = p.hits.filter((h) => !gone.has(h.layer));
  if (gone.has(store.activeLayerId)) store.activeLayerId = null;
  for (const id of gone) store.layerSelection.delete(id);
  pruneSelection();
  changed('layers');
  store.emit('selection');
}

// { live: true } (while dragging a number box): show it at once without rebuilding the
// panels (which would interrupt the drag); the final change rebuilds them.
export function updateLayer(id, patch, label = 'Edit layer', { live: isLive = false } = {}) {
  const layer = store.layer(id);
  if (!layer) return;
  if (isLive) liveCheckpoint(`layer:${id}:${Object.keys(patch).join()}`, label);
  else checkpoint(label);
  Object.assign(layer, patch);
  changed(isLive ? 'hits' : 'layers');
}

// Set how bright some layers get at most (opacity, 0–100 %), as one undo step.
export function setLayersOpacity(ids, value) {
  const layers = ids.map((id) => store.layer(id)).filter(Boolean);
  if (!layers.length || layers.every((l) => (l.opacity ?? 100) === value)) return;
  checkpoint(layers.length === 1 ? 'Layer opacity' : 'Layers opacity');
  for (const l of layers) l.opacity = value;
  changed('layers');
}

// Give some layers a color (one of util/colors.js; null = the default white), as one
// undo step.
export function setLayersColor(ids, color) {
  const layers = ids.map((id) => store.layer(id)).filter(Boolean);
  if (!layers.length || layers.every((l) => (l.color ?? null) === color)) return;
  checkpoint(layers.length === 1 ? 'Layer color' : 'Layers color');
  for (const l of layers) l.color = color;
  changed('layers');
}

// Show the placeholder in the Viewer for some layers (on), or no picture at all (off).
// Turning it on clears any light pass picture they had, as one undo step.
export function setLayersPlaceholder(ids, on) {
  const layers = ids.map((id) => store.layer(id)).filter(Boolean);
  if (!layers.length) return;
  checkpoint(on ? 'Use placeholder' : 'Remove light pass picture');
  for (const l of layers) {
    l.placeholder = Boolean(on);
    l.solidColor = null; // (on or off: no longer a Solid Color)
    if (on) {
      l.viewerImage = null;
      l.video = null;
    }
  }
  changed('layers');
}

// Make some layers Solid Color layers (a flat color instead of a picture: like Premiere's
// Color Matte), as one undo step. It replaces any picture, video or placeholder.
export function setLayersSolidColor(ids, color) {
  const layers = ids.map((id) => store.layer(id)).filter((l) => l && l.solidColor !== color);
  if (!layers.length || !isHexColor(color)) return;
  checkpoint('Solid color');
  for (const l of layers) {
    l.solidColor = color.toLowerCase();
    l.viewerImage = null;
    l.video = null;
    l.placeholder = false;
  }
  changed('layers');
}

// ---------- Light pass videos (see video/videoFrames.js) ----------

// Give a layer a video as its light pass (instead of a picture). name: the layer's new
// name (the video file's), if given.
export function setLayerVideo(layerId, video, name = null) {
  const layer = store.layer(layerId);
  if (!layer) return;
  checkpoint('Set light pass video');
  layer.video = video;
  if (name) layer.name = name;
  layer.viewerImage = null;
  layer.placeholder = false;
  layer.solidColor = null;
  changed('layers');
}

// Newer versions of some layers' files (Import → Find newer versions…), as one undo step.
// changes: [{ layerId, viewerImage } or { layerId, video }, and optionally name]. Only the
// file (and maybe the name) changes: hits, look, effects, settings all stay.
export function replaceLayerFiles(changes) {
  const list = changes.filter((c) => store.layer(c.layerId));
  if (!list.length) return 0;
  checkpoint(list.length === 1 ? 'Use newer version' : 'Use newer versions');
  for (const c of list) {
    const layer = store.layer(c.layerId);
    if (c.video) layer.video = c.video;
    else if (c.viewerImage) layer.viewerImage = c.viewerImage;
    if (c.name) layer.name = c.name;
  }
  changed('layers');
  return list.length;
}

// Change a layer's Video settings: patch { loop } or { start }. { live: true } while
// dragging the number (one undo step).
// layerId: one layer, or a list (Video Settings for several layers at once: one undo
// step). A Start at frame past a video's end is kept to its last frame.
export function updateVideoSettings(layerId, patch, { live: isLive = false } = {}) {
  const ids = Array.isArray(layerId) ? layerId : [layerId];
  const layers = ids.map((id) => store.layer(id)).filter((l) => l?.video);
  if (!layers.length) return;
  if (isLive) liveCheckpoint(`video:${ids.join()}:${Object.keys(patch).join()}`, 'Video settings');
  else checkpoint('Video settings');
  for (const layer of layers) {
    const own = { ...patch };
    if ('start' in own) own.start = Math.min(layer.video.frames - 1, Math.max(0, Math.round(Number(own.start) || 0)));
    layer.video = { ...layer.video, ...own };
  }
  changed('layers');
}

// Turn layers into un-synced layers (on) or back into synced layers (off), as one undo
// step. Their hits stay as they are; only how they play in Premiere changes.
export function setLayersAnimation(ids, on) {
  const layers = ids.map((id) => store.layer(id)).filter((l) => l && Boolean(l.animation) !== Boolean(on));
  if (!layers.length) return 0;
  checkpoint(on ? 'Convert to un-synced layer' : 'Convert to synced layer');
  for (const l of layers) l.animation = Boolean(on);
  changed('layers');
  return layers.length;
}

// ---------- Blend mode (util/blendModes.js) ----------

// Give some layers a blend mode ('lighten', 'screen', 'add', 'normal').
export function setLayersBlend(ids, mode) {
  const layers = ids.map((id) => store.layer(id)).filter((l) => l && l.blend !== mode);
  if (!layers.length || !isBlendMode(mode)) return 0;
  checkpoint('Blend mode');
  for (const l of layers) l.blend = mode;
  changed('layers');
  return layers.length;
}

// ---------- Effects (a layer's Effects window; preview only, see util/effects.js) ----------

// Change one effect's settings on some layers: effect 'lumetri' | 'tint', patch e.g.
// { temperature: 20 } or { on: false }. { live: true } while dragging a
// slider (the whole drag is one undo step).
export function setLayersEffect(ids, effect, patch, { live: isLive = false } = {}) {
  const layers = ids.map((id) => store.layer(id)).filter(Boolean);
  if (!layers.length) return;
  const label = 'Change effect';
  if (isLive) liveCheckpoint(`fx:${ids.join()}:${effect}:${Object.keys(patch).join()}`, label);
  else checkpoint(label);
  for (const l of layers) {
    const fx = l.effects ? structuredClone(l.effects) : defaultEffects();
    Object.assign(fx[effect], patch);
    l.effects = syncedBypass(cleanEffects(fx), l.fxOff); // (null again if everything's back at its default)
  }
  changed('effects');
}

// Put an effect (or, with effect = null, all of them) back to its defaults.
export function resetLayersEffects(ids, effect = null) {
  const layers = ids.map((id) => store.layer(id)).filter((l) => l?.effects);
  if (!layers.length) return 0;
  checkpoint(effect ? `Reset ${effectDef(effect).label}` : 'Reset effects');
  const d = defaultEffects();
  for (const l of layers) {
    if (!effect) {
      l.effects = null;
      continue;
    }
    const fx = structuredClone(l.effects);
    fx[effect] = d[effect];
    l.effects = syncedBypass(cleanEffects(fx), l.fxOff);
  }
  changed('effects');
  return layers.length;
}

// Does a layer have any effects, its own or on any of its hits (clip effects)? (Its fx
// switch then has something to switch.)
export function layerHasAnyEffects(layer) {
  if (!layer) return false;
  return hasChangedEffects(layer.effects) || store.project.hits.some((h) => h.layer === layer.id && hasChangedEffects(h.effects));
}

// Turn all of some layers' effects off / on at once, to compare (like Premiere's fx
// switch): the layer's own AND its hits' clip effects. on = true (off) / false, or
// leave it out to flip.
export function setEffectsBypass(ids, on) {
  const layers = ids.map((id) => store.layer(id)).filter((l) => layerHasAnyEffects(l));
  if (!layers.length) return null;
  const value = on ?? !layers.every((l) => l.fxOff);
  checkpoint(value ? 'Turn effects off' : 'Turn effects on');
  for (const l of layers) {
    l.fxOff = value;
    syncedBypass(l.effects, value);
  }
  changed('effects');
  return value;
}

// ---------- Clip effects (a hit's own effects: right-click it → Clip Effects…) ----------
// The same settings as a layer's, applied on top of the layer's (util/effects.js:
// effectSets). Not on locked layers, and not on a Solid Color layer (a flat color).

// The hits (by id) that can have clip effects.
export function clipFxHits(ids) {
  const want = new Set(ids);
  return store.project.hits.filter((h) => {
    if (!want.has(h.id)) return false;
    const l = store.layer(h.layer);
    return l && !l.locked && !l.solidColor;
  });
}

// Change one effect's settings on some hits (like setLayersEffect). { live: true } while
// dragging a slider (the whole drag is one undo step).
export function setHitsEffect(ids, effect, patch, { live: isLive = false } = {}) {
  const hits = clipFxHits(ids);
  if (!hits.length) return;
  const label = 'Change clip effect';
  if (isLive) liveCheckpoint(`clipfx:${ids.join()}:${effect}:${Object.keys(patch).join()}`, label);
  else checkpoint(label);
  for (const h of hits) {
    const fx = h.effects ? structuredClone(h.effects) : defaultEffects();
    Object.assign(fx[effect], patch);
    setClipFx(h, cleanEffects(fx));
  }
  changed('effects');
}

// Put one clip effect (or, with effect = null, all of them) back to its defaults: all of
// them = Remove Clip Effects.
export function resetHitsEffects(ids, effect = null) {
  const hits = clipFxHits(ids).filter((h) => h.effects);
  if (!hits.length) return 0;
  checkpoint(effect ? `Reset clip ${effectDef(effect).label}` : 'Remove clip effects');
  const d = defaultEffects();
  for (const h of hits) {
    if (!effect) {
      delete h.effects;
      continue;
    }
    const fx = structuredClone(h.effects);
    fx[effect] = d[effect];
    setClipFx(h, cleanEffects(fx));
  }
  changed('effects');
  return hits.length;
}

// A clip's own fx button: turn some hits' clip effects off / on, to compare. on = true
// (off) / false, or leave it out to flip.
export function setHitsEffectsBypass(ids, on) {
  const hits = clipFxHits(ids).filter((h) => h.effects);
  if (!hits.length) return null;
  const value = on ?? !hits.every((h) => h.effects.bypass);
  checkpoint(value ? 'Turn clip effects off' : 'Turn clip effects on');
  // (A fresh copy each: a copied hit may share its effects with the original.)
  for (const h of hits) h.effects = { ...structuredClone(h.effects), bypass: value };
  changed('effects');
  return value;
}

// Paste Clip Effects: give some hits a copy of these clip effects (from Copy Clip
// Effects), replacing their own, like Premiere's Paste Attributes. Returns how many.
export function pasteHitsEffects(ids, fx) {
  const hits = clipFxHits(ids);
  const clean = cleanEffects(fx);
  if (!hits.length || !clean) return 0;
  checkpoint('Paste clip effects');
  for (const h of hits) h.effects = structuredClone(clean);
  changed('effects');
  return hits.length;
}

// Paste Effects onto layers: give them a copy of these effects (replacing their own). Their
// fx switches stay as they are. Returns how many.
export function pasteLayersEffects(ids, fx) {
  const layers = ids.map((id) => store.layer(id)).filter(Boolean);
  const clean = cleanEffects(fx);
  if (!layers.length || !clean) return 0;
  checkpoint('Paste effects');
  for (const l of layers) l.effects = syncedBypass(structuredClone(clean), l.fxOff);
  changed('effects');
  return layers.length;
}

function setClipFx(hit, fx) {
  if (fx) hit.effects = fx;
  else delete hit.effects; // (back at the defaults: nothing kept)
}

// Hide / solo / lock some layers (on = true / false; leave it out to flip). These are
// view switches, so they aren't undo steps. Locking a layer unselects its hits.
// live: a key such as 'switchPaint' while you drag across several eyes / S / locks; the
// whole drag is then one undo step (call endLive() when you let go).
export function setLayerFlag(ids, flag, on, { live: liveKey = null } = {}) {
  const layers = ids.map((id) => store.layer(id)).filter(Boolean);
  if (!layers.length) return;
  const value = on ?? !layers.every((l) => l[flag]);
  if (layers.every((l) => Boolean(l[flag]) === value)) return value; // nothing changes
  const words = { hidden: ['Hide', 'Show'], solo: ['Solo', 'Unsolo'], locked: ['Lock', 'Unlock'] }[flag];
  const label = `${words[value ? 0 : 1]} ${liveKey || layers.length > 1 ? 'layers' : 'layer'}`;
  if (liveKey) liveCheckpoint(liveKey, label);
  else checkpoint(label);
  for (const l of layers) l[flag] = value;
  if (flag === 'locked' && value) {
    const locked = new Set(layers.map((l) => l.id));
    for (const h of store.project.hits) if (locked.has(h.layer)) store.selection.delete(h.id);
    store.emit('selection');
  }
  changed('layers');
  return value;
}

// ---------- Dragging layers / groups to a new place (timeline grips) ----------
// rows / gap: what's on screen and where you let go (see layerOrder.js).

export function moveLayersTo(ids, rows, gap) {
  const p = store.project;
  const before = p.layers.map((l) => `${l.id}:${l.group}`).join();
  const snapshot = p.layers.map((l) => ({ l, group: l.group }));
  checkpoint(ids.length === 1 ? 'Move layer' : 'Move layers');
  p.layers = reorderLayers(p.layers, rows, ids, gap);
  dropEmptyGroups();
  if (p.layers.map((l) => `${l.id}:${l.group}`).join() === before) {
    // Nothing changed after all: don't leave an empty undo step.
    for (const { l, group } of snapshot) l.group = group;
    store.history.undoStack.pop();
    return false;
  }
  store._layerMap = null;
  changed('layers');
  return true;
}

export function moveGroupTo(groupId, rows, gap) {
  const p = store.project;
  const ids = p.layers.filter((l) => l.group === groupId).map((l) => l.id);
  if (!ids.length) return false;
  const before = p.layers.map((l) => l.id).join();
  checkpoint('Move group');
  p.layers = reorderLayers(p.layers, rows, ids, gap, { asGroup: groupId });
  if (p.layers.map((l) => l.id).join() === before) {
    store.history.undoStack.pop();
    return false;
  }
  store._layerMap = null;
  changed('layers');
  return true;
}

// Groups with no layers left disappear.
function dropEmptyGroups() {
  const p = store.project;
  const used = new Set(p.layers.map((l) => l.group).filter((g) => g != null));
  p.groups = p.groups.filter((g) => used.has(g.id));
}

// ---------- Moving layers and groups up / down ----------
// layers[0] is the bottom layer, so "up" (+1) means a bigger index. The list is made
// of "blocks": a group (all its layers, which always sit together) or a single
// ungrouped layer. A layer in a group moves within its group; an ungrouped layer or a
// whole group hops over the next block.

// The index range [from, to] of the block that layer `i` belongs to.
function blockAt(layers, i) {
  const g = layers[i].group;
  if (g == null) return [i, i];
  let from = i;
  let to = i;
  while (from > 0 && layers[from - 1].group === g) from--;
  while (to < layers.length - 1 && layers[to + 1].group === g) to++;
  return [from, to];
}

// Swap two neighbouring ranges of the list: [a, b] and [b + 1, c].
function swapRanges(layers, a, b, c) {
  const lower = layers.slice(a, b + 1);
  const upper = layers.slice(b + 1, c + 1);
  layers.splice(a, c - a + 1, ...upper, ...lower);
}

// Can this layer move up (+1) / down (-1)?
export function canMoveLayer(id, direction) {
  const layers = store.project.layers;
  const i = layers.findIndex((l) => l.id === id);
  if (i < 0) return false;
  const j = i + direction;
  if (j < 0 || j >= layers.length) return false;
  const g = layers[i].group;
  return g == null || layers[j].group === g; // inside a group: only within it
}

export function moveLayer(id, direction) {
  if (!canMoveLayer(id, direction)) return;
  const layers = store.project.layers;
  const i = layers.findIndex((l) => l.id === id);
  checkpoint('Reorder layers');
  if (layers[i].group != null) {
    const j = i + direction;
    [layers[i], layers[j]] = [layers[j], layers[i]];
  } else if (direction > 0) {
    const [, to] = blockAt(layers, i + 1);
    swapRanges(layers, i, i, to);
  } else {
    const [from] = blockAt(layers, i - 1);
    swapRanges(layers, from, i - 1, i);
  }
  changed('layers');
}

// The index range of a group's layers, or null if it has none.
function groupRange(layers, groupId) {
  const i = layers.findIndex((l) => l.group === groupId);
  return i < 0 ? null : blockAt(layers, i);
}

export function canMoveGroup(groupId, direction) {
  const layers = store.project.layers;
  const r = groupRange(layers, groupId);
  if (!r) return false;
  return direction > 0 ? r[1] < layers.length - 1 : r[0] > 0;
}

// Move a whole group up (+1) or down (-1), past the next block.
export function moveGroup(groupId, direction) {
  if (!canMoveGroup(groupId, direction)) return;
  const layers = store.project.layers;
  const [from, to] = groupRange(layers, groupId);
  checkpoint('Move group');
  if (direction > 0) {
    const [, end] = blockAt(layers, to + 1);
    swapRanges(layers, from, to, end);
  } else {
    const [start] = blockAt(layers, from - 1);
    swapRanges(layers, start, from - 1, to);
  }
  changed('layers');
}

// ---------- Groups (folders for layers) ----------
// Every layer still has its own track: a group just keeps its layers together in the
// list, and can be folded away on the timeline (one compact lane for all its layers).

// Make a new group. The layers in `layerIds` (one id, or a list) go in it.
// Returns the group.
export function createGroup(layerIds = []) {
  const p = store.project;
  const ids = Array.isArray(layerIds) ? layerIds : layerIds == null ? [] : [layerIds];
  checkpoint('New group');
  const names = new Set(p.groups.map((g) => g.name));
  let n = p.groups.length + 1;
  while (names.has(`Group ${n}`)) n++;
  const group = { id: newId(p), name: `Group ${n}`, collapsed: false, blend: DEFAULT_BLEND }; // (Lighten, like a nest set to Lighten in Premiere)
  p.groups.push(group);
  assignGroup(ids, group.id);
  changed('layers');
  return group;
}

// Put a layer in a group (or take it out: groupId = null). It moves next to the
// group's other layers.
export function setLayerGroup(layerId, groupId) {
  setLayersGroup([layerId], groupId);
}

// The same for several layers at once (one undo step).
export function setLayersGroup(layerIds, groupId) {
  const target = groupId ?? null;
  const layers = layerIds.map((id) => store.layer(id)).filter((l) => l && (l.group ?? null) !== target);
  if (!layers.length) return;
  checkpoint(target == null ? 'Remove from group' : 'Move to group');
  assignGroup(layers.map((l) => l.id), target);
  changed('layers');
}

// (No undo step of its own.) Layers leaving a group from the middle first move to just
// above their group, so the group isn't split in two. Then every group's layers are
// gathered back together.
function assignGroup(layerIds, groupId) {
  const p = store.project;
  for (const id of layerIds) {
    const layer = store.layer(id);
    if (!layer) continue;
    if (groupId == null && layer.group != null) {
      const r = groupRange(p.layers, layer.group);
      const i = p.layers.indexOf(layer);
      p.layers.splice(i, 1);
      p.layers.splice(r[1], 0, layer); // r[1] is now the index just above the group
    }
    layer.group = groupId;
  }
  p.layers = gatherGroups(p.layers);
  store._layerMap = null;
}

export function renameGroup(groupId, name) {
  const group = store.project.groups.find((g) => g.id === groupId);
  if (!group || !name || group.name === name) return;
  checkpoint('Rename group');
  group.name = name;
  changed('layers');
}

// Fold a group away on the timeline (or open it again).
export function toggleGroup(groupId) {
  const group = store.project.groups.find((g) => g.id === groupId);
  if (!group) return;
  group.collapsed = !group.collapsed;
  changed('layers');
}

// How a group blends into everything under it (like its nest's mode in Premiere).
export function setGroupBlend(groupId, mode) {
  const group = store.project.groups.find((g) => g.id === groupId);
  if (!group || group.blend === mode || !isBlendMode(mode)) return;
  checkpoint('Group blend mode');
  group.blend = mode;
  changed('layers');
}

// Remove the group itself; its layers stay, just ungrouped.
export function ungroup(groupId) {
  const p = store.project;
  if (!p.groups.some((g) => g.id === groupId)) return;
  checkpoint('Ungroup');
  p.groups = p.groups.filter((g) => g.id !== groupId);
  for (const l of p.layers) if (l.group === groupId) l.group = null;
  changed('layers');
}

// The layer last clicked in the timeline's layer names (+ Add uses it).
export function setActiveLayer(id, { toggle = false } = {}) {
  store.activeLayerId = toggle && store.activeLayerId === id ? null : id;
  store.emit('active');
}

// ---------- Settings (not part of undo) ----------

// Changing a setting that undo covers (frame size, bottom layer, export options… see
// history.js) is an undo step; volumes, the magnet, the metronome… are not.
const SETTING_LABELS = {
  width: 'Change sequence size', height: 'Change sequence size', firstTrack: 'Change bottom layer',
};
export function updateSettings(patch, label = null) {
  const s = store.project.settings;
  const keys = Object.keys(patch).filter((k) => isUndoableSetting(k) && JSON.stringify(s[k]) !== JSON.stringify(patch[k]));
  if (keys.length) checkpoint(label || SETTING_LABELS[keys[0]] || 'Change settings');
  Object.assign(s, patch);
  changed('settings');
}

// Marker spacing, bars, bar 1 (an undo step).
export function updateGrid(patch, label = 'Change beat markers') {
  const g = store.project.settings.grid;
  if (Object.keys(patch).every((k) => g[k] === patch[k])) return;
  checkpoint(label);
  Object.assign(g, patch);
  changed('settings');
}

export function toggleMute(which) {
  const key = which === 'song' ? 'songMuted' : 'clickMuted';
  updateSettings({ [key]: !store.project.settings[key] });
  return store.project.settings[key];
}

// The song's S: hear the song without the stems. only (Ctrl+click): solo just the song
// (unsolo every stem).
export function toggleSongSolo({ only = false } = {}) {
  if (only) {
    for (const s of store.project.stems || []) s.solo = false;
    updateSettings({ songSolo: true });
    changed('media');
  } else {
    updateSettings({ songSolo: !store.project.settings.songSolo });
  }
  return store.project.settings.songSolo;
}

// ---------- Full length hits (called "solids" in the code) ----------

// A solid (a FULL LENGTH HIT, as the app calls it): one hit that fills the song on this layer, from the start to the end, with no
// fades. It's how a layer stays on all the time (a base look, a background…). It keeps
// filling the song: if the song is longer or shorter, so is it (fitSolids).
// layerIds: one layer id or several. songFrames: how long the song is, in frames.
// Returns the new hits (selected). One undo step.
export function addSolid(layerIds, songFrames) {
  const p = store.project;
  const ids = (Array.isArray(layerIds) ? layerIds : [layerIds]).filter((id) => {
    const layer = store.layer(id);
    return layer && !layer.locked;
  });
  if (!ids.length) return [];
  checkpoint(ids.length > 1 ? 'Add full length hits' : 'Add full length hit');
  const fps = p.settings.fps;
  const want = new Set(ids);
  // (One hit per frame on a layer: one already at the very start makes way.)
  p.hits = p.hits.filter((h) => !(want.has(h.layer) && Math.round(h.time * fps) === 0));
  const added = ids.map((layer) => ({ id: newId(p), layer, time: 0, length: Math.max(1, Math.round(songFrames)), fadeIn: 0, fadeOut: 0, solid: true }));
  p.hits.push(...added);
  p.hits.sort(byTime);
  store.selection.clear();
  for (const h of added) store.selection.add(h.id);
  pruneSelection();
  changed('hits');
  store.emit('selection');
  return added;
}

// Make every solid end exactly at the end of the song (songFrames long, counting from its
// own start). Not an undo step: it just follows the song. Returns how many changed.
export function fitSolids(songFrames) {
  const p = store.project;
  const fps = p.settings.fps;
  let n = 0;
  for (const h of p.hits) {
    if (!h.solid) continue;
    const want = Math.max(1, Math.round(songFrames) - Math.round(h.time * fps));
    if (h.length !== want) {
      h.length = want;
      n++;
    }
  }
  if (n) changed('hits', { dirty: false });
  return n;
}

// Click detection settings (the clicks are detected again right after: one undo step).
export function updateClickDetect(patch) {
  checkpoint('Change click detection');
  Object.assign(store.project.clickDetect, patch);
  changed('settings');
}

// Give the selected hits a fade shape at their start ('in') or end ('out'):
//   'none'      no fade at all on that side (the fade is removed)
//   'dissolve'  a plain straight fade (Premiere's Cross Dissolve)
//   'slowStart', 'flicker'…  a special shape (see util/fadeShapes.js)
// A hit with no fade on that side gets one first (as long as the hit design's, or 4
// frames), so the shape shows straight away. Hits on locked layers are left alone.
// Returns { count, added } — how many changed, and how many got a new fade.
export function setFadeShape(side, shape, label) {
  const p = store.project;
  const key = side === 'in' ? 'fadeInShape' : 'fadeOutShape';
  const lenKey = side === 'in' ? 'fadeIn' : 'fadeOut';
  const picked = p.hits.filter((h) => store.selection.has(h.id) && !isLocked(h.layer));
  if (!picked.length) return { count: 0, added: 0 };
  checkpoint(label || 'Change fade shape');
  let added = 0;
  const designFade = p.hitDesign?.[lenKey] > 0 ? p.hitDesign[lenKey] : 4;
  for (const h of picked) {
    const layer = store.layer(h.layer);
    if (shape === 'none') {
      h[lenKey] = 0;
      delete h[key];
      continue;
    }
    if (shape === 'dissolve') delete h[key];
    else h[key] = shape;
    const frames = side === 'in' ? hitFadeIn(h, layer) : hitFadeOut(h, layer);
    if (!(frames > 0)) {
      h[lenKey] = Math.max(1, Math.min(designFade, Math.round(hitLength(h, layer))));
      added++;
    }
  }
  // Half of a linked crossfade? Its partner gets the same shape (so they still add up).
  matchCrossfadeShapes(p, new Set(picked.map((h) => h.id)), side);
  changed('hits');
  return { count: picked.length, added };
}

// ---------- The hit design and saved presets (HITS panel) ----------

// Change how the next hits look. { live: true } while dragging a number (one undo step).
export function setHitDesign(patch, { live: isLive = false } = {}) {
  const p = store.project;
  if (isLive) liveCheckpoint('hitDesign', 'Change hit design');
  else checkpoint('Change hit design');
  const d = p.hitDesign;
  // (The same for the next hit: a new length, a decaying hit keeps decaying the whole way.)
  const follow = patch.length != null && patch.fadeOut == null ? { fadeOut: fadeOutForLength(d.length, d.fadeIn, d.fadeOut, patch.length) } : {};
  p.hitDesign = cleanDesign({ ...d, ...follow, ...patch });
  changed('design');
}

// Save a design as a named preset. Returns the preset.
export function saveHitPreset(name, design = store.project.hitDesign) {
  const p = store.project;
  checkpoint('Save hit preset');
  const preset = { id: newId(p), name: String(name || 'Hit').trim() || 'Hit', ...cleanDesign(design) };
  p.hitPresets.push(preset);
  changed('design');
  return preset;
}

export function renameHitPreset(id, name) {
  const preset = store.project.hitPresets.find((x) => x.id === id);
  const clean = String(name || '').trim();
  if (!preset || !clean || clean === preset.name) return;
  checkpoint('Rename hit preset');
  preset.name = clean;
  changed('design');
}

// Save the current design over an existing preset.
export function updateHitPreset(id, design = store.project.hitDesign) {
  const preset = store.project.hitPresets.find((x) => x.id === id);
  if (!preset) return;
  checkpoint('Update hit preset');
  Object.assign(preset, cleanDesign(design));
  changed('design');
}

export function deleteHitPreset(id) {
  const p = store.project;
  if (!p.hitPresets.some((x) => x.id === id)) return;
  checkpoint('Delete hit preset');
  p.hitPresets = p.hitPresets.filter((x) => x.id !== id);
  changed('design');
}

// The design part of a preset (or of anything with length / fades / shapes).
export const designOf = (x) => cleanDesign(x);

// Does this design look exactly like that one?
export function sameDesign(a, b) {
  const x = cleanDesign(a);
  const y = cleanDesign(b);
  return Object.keys(x).every((k) => x[k] === y[k]);
}

// Give the selected hits a design's look (length, fades, fade shapes).
export function applyDesignToSelected(design, label = 'Apply hit look') {
  const d = cleanDesign(design);
  return updateSelectedHits({ ...d }, label);
}
