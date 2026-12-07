// sections.js — Song sections (Intro, Verse 1, Chorus 1…) and the playback loop.
//
// Sections: colored bands along the top of the timeline. Each one has a name, a color, a
// start and an end (seconds). They never overlap, but there can be gaps between them.
// Both ends can always be dragged. They're exported to Premiere as sequence markers.
//
// Names: pick one from the list (Intro, Verse, Chorus…) or type your own. Sections with
// a list name are numbered automatically in time order: one chorus is just "Chorus";
// add another and they become "Chorus 1" and "Chorus 2". Each list name has its own
// color, so every chorus looks alike.
//
// Copy hits to other sections: the hits inside one section (on every unlocked layer) can
// be copied into others, e.g. from Chorus 1 into every other chorus. They're placed by
// beat, not by seconds, so they land right even if the click track drifts a little.
// Or just the SELECTED hits (right-click a hit → Copy to section): the same, but only
// those, measured from the section most of them are in.
//
// The loop: a stretch of the song that plays over and over while the Loop button is
// on. It's kept in settings.loop = { on, start, end } (seconds).

import { store, changed } from './store.js';
import { newId } from './project.js';
import { checkpoint, removeStackedHits, pruneSelection } from './actions.js';
import { nearest, lowerIndex } from '../util/snap.js';
import { snapToFrame, floorToFrame, frameAt } from '../util/time.js';
import { barBeat } from '../util/grid.js';
import { relink } from './links.js';
import { beatPosOnFrame, timeAtBeat } from '../util/beatPos.js';
import { PALETTE } from '../util/colors.js';

// The same soft palette as the layers (util/colors.js), so a Chorus can be the same red
// as the layers you use in it.
export const SECTION_COLORS = PALETTE;
const color = (name) => SECTION_COLORS.find((c) => c.name === name).value;

// The names offered when you name a section, each with its own color. (The calm parts,
// Intro / Breakdown / Outro, share Slate.)
export const SECTION_PRESETS = [
  { name: 'Intro', color: color('Slate') },
  { name: 'Verse', color: color('Blue') },
  { name: 'Pre-Chorus', color: color('Azure') },
  { name: 'Chorus', color: color('Red') },
  { name: 'Post-Chorus', color: color('Magenta') },
  { name: 'Bridge', color: color('Gold') },
  { name: 'Interlude', color: color('Green') },
  { name: 'Solo', color: color('Teal') },
  { name: 'Build', color: color('Indigo') },
  { name: 'Drop', color: color('Purple') },
  { name: 'Breakdown', color: color('Slate') },
  { name: 'Outro', color: color('Slate') },
];

const byStart = (a, b) => a.start - b.start;
// The frame a section edge belongs to (see frameAt in util/time.js).
const frameOf = (t) => frameAt(t, store.project.settings.fps);
// Does a hit start inside this stretch? (By frames: a hit on a section's first beat sits
// on that beat's frame, a hair before the label's exact beat, and still counts.)
const hitInside = (h, start, end) => {
  const f = Math.round(h.time * store.project.settings.fps);
  return f >= frameOf(start) && f < frameOf(end);
};

// "Chorus 2" → "Chorus" (the list name it comes from), or null for a name of your own.
export function sectionKind(name) {
  const m = /^(.*?)(?:\s+\d+)?$/.exec(String(name).trim());
  const base = m ? m[1].toLowerCase() : '';
  return SECTION_PRESETS.find((p) => p.name.toLowerCase() === base)?.name || null;
}

// The sections in time order as { section, start, end } (older code calls them spans).
export function sectionSpans(project = store.project) {
  return (project.sections || []).slice().sort(byStart).map((s) => ({ section: s, start: s.start, end: s.end }));
}

// The section playing at time t (or null).
export function sectionAt(t) {
  const f = frameOf(t);
  return sectionSpans().find((s) => f >= frameOf(s.start) && f < frameOf(s.end)) || null;
}

// Where a section edge / loop edge lands: EXACTLY on the nearest beat with the magnet on
// (and beats to snap to), so the labels line up with the music, not the frames. Otherwise
// on the nearest frame. (Which frame a label on a beat belongs to: see frameOf.)
export function snapEdge(t, { magnet = store.project.settings.magnet } = {}) {
  const p = store.project;
  if (magnet && p.clicks.length) return Math.max(0, nearest(p.clicks, t));
  return Math.max(0, snapToFrame(t, p.settings.fps));
}

// A section moved (or copied) to `start` keeps its length in BEATS when it sits on beats,
// so it still ends on a beat where the tempo is different. Otherwise in seconds.
function endAfterMove(origStart, origEnd, start) {
  const p = store.project;
  const c = p.clicks;
  const fps = p.settings.fps;
  if (c.length > 1) {
    const a = beatPosOnFrame(c, origStart, fps);
    const b = beatPosOnFrame(c, origEnd, fps);
    const s = beatPosOnFrame(c, start, fps);
    if (Number.isInteger(a) && Number.isInteger(b) && Number.isInteger(s)) return timeAtBeat(c, s + b - a);
  }
  return start + (origEnd - origStart);
}

// Older sections (and ones made before the beats moved a little) sit on the FRAME of a
// beat, a hair before it: move those onto the beat itself. Only edges whose frame stays
// the same are moved, so nothing changes for the hits or in Premiere.
export function alignSectionsToBeats(project = store.project) {
  const c = project.clicks;
  const fps = project.settings.fps;
  if (!c.length || !project.sections?.length) return 0;
  let moved = 0;
  const onBeat = (t) => {
    const b = nearest(c, t);
    if (b !== t && Math.abs(b - t) < 1 / fps && frameAt(b, fps) === frameAt(t, fps)) { moved++; return b; }
    return t;
  };
  for (const s of project.sections) {
    s.start = onBeat(s.start);
    s.end = onBeat(s.end);
  }
  return moved;
}
// When a project opens and when the beats change.
store.on((kind) => {
  if ((kind === 'project' || kind === 'clicks') && alignSectionsToBeats()) store.emit('sections');
});

// About 8 bars from time t (on the beats), or 16 seconds without beats.
function eightBarsFrom(t) {
  const p = store.project;
  const c = p.clicks;
  if (c.length > 1) {
    const i = Math.max(0, lowerIndex(c, t + 1e-6));
    const j = i + 8 * Math.max(1, p.settings.grid.beatsPerBar || 4);
    if (j < c.length) return c[j];
    return c[c.length - 1] + (c[c.length - 1] - c[c.length - 2]);
  }
  return t + 16;
}

// Number the list-named sections in time order: one → "Chorus", two → "Chorus 1", "Chorus 2".
function renumber() {
  const list = store.project.sections.slice().sort(byStart);
  for (const preset of SECTION_PRESETS) {
    const same = list.filter((s) => sectionKind(s.name) === preset.name);
    same.forEach((s, i) => { s.name = same.length === 1 ? preset.name : `${preset.name} ${i + 1}`; });
  }
}

// A color for a section with your own name: one that differs from its neighbours.
function pickColor(start) {
  const list = store.project.sections.slice().sort(byStart);
  const before = list.filter((s) => s.start < start).pop();
  const after = list.find((s) => s.start > start);
  const avoid = new Set([before?.color, after?.color]);
  const k0 = list.length % SECTION_COLORS.length;
  for (let k = 0; k < SECTION_COLORS.length; k++) {
    const c = SECTION_COLORS[(k0 + k) % SECTION_COLORS.length].value;
    if (!avoid.has(c)) return c;
  }
  return SECTION_COLORS[0].value;
}

// ---------- Section edits (each one can be undone) ----------

// Add a section starting at `time`, named `name` (a list name or your own).
//  - Inside another section: that one is split in two there.
//  - In a gap: it lasts about 8 bars, or up to the next section, whichever is sooner.
// Returns the new section, or null if one already starts there.
export function addSection(time, name = 'Section', { songEnd = Infinity } = {}) {
  const p = store.project;
  const start = snapEdge(time);
  if (p.sections.some((s) => frameOf(s.start) === frameOf(start))) return null;
  checkpoint('Add section');
  const inside = p.sections.find((s) => start > s.start && start < s.end);
  let end;
  if (inside) {
    end = inside.end;
    inside.end = start; // split it
  } else {
    const next = p.sections.filter((s) => s.start > start).sort(byStart)[0];
    end = Math.min(next ? next.start : Infinity, snapEdge(eightBarsFrom(start)), Math.max(songEnd, start + 1));
    if (end - start < 1 / p.settings.fps) end = start + 1;
  }
  const kind = sectionKind(name);
  const section = { id: newId(p), name: kind || name, start, end, color: kind ? SECTION_PRESETS.find((x) => x.name === kind).color : pickColor(start) };
  p.sections.push(section);
  p.sections.sort(byStart);
  renumber();
  changed('sections');
  return section;
}

// Rename: a list name also takes that name's color, and numbering is redone.
export function renameSection(id, name) {
  const s = store.project.sections.find((x) => x.id === id);
  if (!s || !name.trim()) return;
  checkpoint('Rename section');
  const kind = sectionKind(name);
  s.name = kind && /^\D*$/.test(name.trim()) ? kind : name.trim();
  if (kind) s.color = SECTION_PRESETS.find((x) => x.name === kind).color;
  renumber();
  changed('sections');
}

export function updateSection(id, patch, label = 'Change section') {
  const s = store.project.sections.find((x) => x.id === id);
  if (!s) return;
  checkpoint(label);
  Object.assign(s, patch);
  store.project.sections.sort(byStart);
  changed('sections');
}

// Remove the label only. The hits under it stay.
export function deleteSection(id) {
  const p = store.project;
  if (!p.sections.some((s) => s.id === id)) return;
  checkpoint('Remove section label');
  p.sections = p.sections.filter((s) => s.id !== id);
  renumber();
  changed('sections');
}

// While dragging (the caller makes one checkpoint first). `edge`:
//   'start' / 'end' – move that end (it can't cross its neighbour or its other end)
//   'both'          – a boundary where two sections touch: moves both together
//   'move'          – the whole section, keeping its length (by `delta` seconds from `orig`)
export function dragSection(id, edge, time, { magnet, orig, partnerId } = {}) {
  const p = store.project;
  const list = p.sections.slice().sort(byStart);
  const i = list.findIndex((s) => s.id === id);
  if (i < 0) return;
  const s = list[i];
  const minLen = Math.max(2 / p.settings.fps, 0.25); // never so short it can't be grabbed
  const prevEnd = i > 0 ? list[i - 1].end : 0;
  const nextStart = i + 1 < list.length ? list[i + 1].start : Infinity;
  const t = snapEdge(time, { magnet });
  if (edge === 'start') s.start = Math.min(Math.max(t, prevEnd), s.end - minLen);
  else if (edge === 'end') s.end = Math.max(Math.min(t, nextStart), s.start + minLen);
  else if (edge === 'both') {
    const partner = p.sections.find((x) => x.id === partnerId); // the section after this one
    if (!partner) return;
    const v = Math.min(Math.max(t, s.start + minLen), partner.end - minLen);
    s.end = v;
    partner.start = v;
  } else if (edge === 'move') {
    const len = orig.end - orig.start;
    let start = snapEdge(orig.start + time, { magnet });
    start = Math.min(Math.max(start, prevEnd), nextStart - len);
    if (start < prevEnd) return; // no room
    s.start = start;
    s.end = Math.min(endAfterMove(orig.start, orig.end, start), nextStart); // (same number of beats)
  }
  changed('sections');
}

// Alt+drag a section (like Premiere): drop a copy of it at `start`, same length and name.
// Like Premiere's overwrite, the copy takes the space it lands on: a section it covers
// completely is removed, one it overlaps is trimmed, and one it lands in the middle of
// is split around it. (The caller has already made the undo checkpoint.)
export function placeSectionCopy(sourceId, start) {
  const p = store.project;
  const src = p.sections.find((s) => s.id === sourceId);
  if (!src) return null;
  const fps = p.settings.fps;
  const minLen = Math.max(2 / fps, 0.25);
  const end = endAfterMove(src.start, src.end, start); // (same number of beats)
  const kept = [];
  for (const s of p.sections) {
    if (s.end <= start + 1e-6 || s.start >= end - 1e-6) { kept.push(s); continue; } // no overlap
    if (s.start < start && s.end > end) { // the copy lands inside it: split it in two
      kept.push({ ...s, end: start }, { ...s, id: newId(p), start: end });
      continue;
    }
    if (s.start < start) kept.push({ ...s, end: start });      // overlaps its end: trim
    else if (s.end > end) kept.push({ ...s, start: end });     // overlaps its start: trim
    // (covered completely: dropped)
  }
  const copy = { ...src, id: newId(p), start, end };
  p.sections = kept.filter((s) => s.end - s.start >= minLen - 1e-6).concat(copy).sort(byStart);
  // A list name ("Chorus 2") is renumbered with the others; your own name is kept as is.
  const kind = sectionKind(copy.name);
  if (kind) copy.name = kind;
  renumber();
  changed('sections');
  return copy;
}

// ---------- The hits inside sections ----------

const unlockedLayerIds = () => new Set(store.project.layers.filter((l) => !l.locked).map((l) => l.id));
const hitsIn = (start, end) => {
  const ok = unlockedLayerIds();
  return store.project.hits.filter((h) => ok.has(h.layer) && hitInside(h, start, end));
};

// How many hits (on unlocked layers) start inside a section.
export function countHitsIn(start, end) {
  return hitsIn(start, end).length;
}

// Select every hit that starts inside a section. Returns how many.
export function selectHitsIn(start, end) {
  return selectHitsInRanges([{ start, end }]);
}

// The same for several stretches at once (the time selection).
export function selectHitsInRanges(ranges) {
  const sel = store.selection;
  sel.clear();
  for (const r of ranges) for (const h of hitsIn(r.start, r.end)) sel.add(h.id);
  store.emit('selection');
  return sel.size;
}

export function countHitsInRanges(ranges) {
  return ranges.reduce((n, r) => n + hitsIn(r.start, r.end).length, 0);
}

// Delete every hit (on unlocked layers) inside a section. The section stays.
export function deleteHitsIn(start, end) {
  return deleteHitsInRanges([{ start, end }], 'Delete hits in section');
}

export function deleteHitsInRanges(ranges, undoLabel = 'Delete hits in time selection') {
  const doomed = new Set(ranges.flatMap((r) => hitsIn(r.start, r.end)).map((h) => h.id));
  if (!doomed.size) return 0;
  checkpoint(undoLabel);
  store.project.hits = store.project.hits.filter((h) => !doomed.has(h.id));
  pruneSelection();
  changed('hits');
  store.emit('selection');
  return doomed.size;
}

// The section the selected hits belong to (for "Copy to section"): the one most of them
// start in (so a pickup just before a chorus still counts as that chorus). null if none
// of them is in a section.
export function sectionOfHits(hitIds) {
  const want = new Set(hitIds);
  const count = new Map();
  for (const h of store.project.hits) {
    if (!want.has(h.id)) continue;
    const span = sectionAt(h.time + 1e-6);
    if (span) count.set(span.section.id, (count.get(span.section.id) || 0) + 1);
  }
  let best = null;
  for (const [id, n] of count) if (!best || n > best.n) best = { id, n };
  return best ? store.project.sections.find((s) => s.id === best.id) : null;
}

// Copy the hits inside section `fromId` into each section in `toIds`, on the same layers.
// Each hit keeps its distance from the section's start, in beats (or seconds without
// beats). Hits that would land past the end of a shorter section are left out.
// replace = true clears the target sections' hits first (unlocked layers only).
// hitIds: copy just these hits (the selected ones) instead of all the section's. They
// keep their distance from `fromId`'s start too, and one just outside it (a pickup before
// the downbeat) comes along at the same distance.
// Returns { added, skipped } or null if there was nothing to copy.
export function copyHitsToSections(fromId, toIds, { replace = false, hitIds = null } = {}) {
  const p = store.project;
  const from = p.sections.find((s) => s.id === fromId);
  const targets = toIds.map((id) => p.sections.find((s) => s.id === id)).filter((s) => s && s.id !== fromId);
  let source = from ? hitsIn(from.start, from.end) : [];
  if (from && hitIds) {
    const want = new Set(hitIds);
    const ok = unlockedLayerIds();
    source = p.hits.filter((h) => want.has(h.id) && ok.has(h.layer));
  }
  if (!source.length || !targets.length) return null;
  checkpoint(targets.length > 1 ? 'Copy hits to sections' : `Copy hits to ${targets[0].name}`);
  const fps = p.settings.fps;
  const useBeats = p.clicks.length > 1;
  const ok = unlockedLayerIds();
  if (replace) {
    p.hits = p.hits.filter((h) => !(ok.has(h.layer) && targets.some((s) => hitInside(h, s.start, s.end))));
  }
  const added = new Set();
  const copies = [];
  let skipped = 0;
  for (const target of targets) {
    for (const h of source) {
      const t = useBeats
        ? timeAtBeat(p.clicks, beatPosOnFrame(p.clicks, target.start, fps) + beatPosOnFrame(p.clicks, h.time, fps) - beatPosOnFrame(p.clicks, from.start, fps))
        : target.start + (h.time - from.start);
      // On a beat: that beat's frame (at or before it); otherwise the nearest frame.
      const pos = useBeats ? beatPosOnFrame(p.clicks, target.start, fps) + beatPosOnFrame(p.clicks, h.time, fps) - beatPosOnFrame(p.clicks, from.start, fps) : NaN;
      const time = Number.isInteger(pos) ? floorToFrame(Math.max(0, t), fps) : snapToFrame(Math.max(0, t), fps);
      // It must land inside the target section, like it sat inside its own. (A picked hit
      // from just outside its section lands just outside the target the same way.)
      const wasInside = hitInside(h, from.start, from.end);
      const fits = wasInside ? hitInside({ time }, target.start, target.end) : t >= 0;
      if (!fits) {
        skipped++;
        continue;
      }
      const copy = { ...h, id: newId(p), time };
      p.hits.push(copy);
      added.add(copy.id);
      copies.push(copy);
    }
    relink(copies.splice(0), () => newId(p)); // (linked copies: linked to each other, not the originals)
  }
  removeStackedHits(added); // a copied hit on the same frame as an old one replaces it
  p.hits.sort((a, b) => a.time - b.time || a.id - b.id);
  store.selection.clear();
  for (const id of added) store.selection.add(id);
  pruneSelection();
  changed('hits');
  store.emit('selection');
  return { added: added.size, skipped };
}

// ---------- The loop ----------

export function getLoop() {
  return store.project.settings.loop || { on: false, start: 0, end: 0 };
}

export function hasLoopRange() {
  const l = getLoop();
  return l.end - l.start > 0.05;
}

// Change the loop: any of on / start / end. Setting its in / out is an undo step (like
// Premiere's in / out marks); just turning it on or off isn't. Pass { undo: null } while
// dragging (the drag makes one undo step itself).
export function setLoop(patch, { undo = 'Set loop' } = {}) {
  const cur = getLoop();
  const moves = ('start' in patch && patch.start !== cur.start) || ('end' in patch && patch.end !== cur.end);
  if (moves && undo) checkpoint(patch.start === 0 && patch.end === 0 ? 'Clear loop' : undo);
  const l = { ...getLoop(), ...patch };
  if (l.end < l.start) [l.start, l.end] = [l.end, l.start];
  store.project.settings.loop = l;
  changed('settings');
}

// A sensible loop when there isn't one yet: the section under the playhead, else the
// 4 bars starting at the playhead's bar, else 8 seconds.
export function defaultLoopAt(t) {
  const sec = sectionAt(t);
  if (sec) return { start: sec.start, end: sec.end };
  const p = store.project;
  const clicks = p.clicks;
  if (clicks.length > 1) {
    const g = p.settings.grid;
    let i = Math.max(0, lowerIndex(clicks, t + 1e-6));
    while (i > 0 && barBeat(i, g).beat !== 1) i--;
    const per = Math.max(1, g.beatsPerBar || 4);
    const j = Math.min(clicks.length - 1, i + per * 4);
    if (j > i) return { start: clicks[i], end: clicks[j] };
  }
  const start = snapToFrame(t, p.settings.fps);
  return { start, end: start + 8 };
}
