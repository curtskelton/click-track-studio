// continuePatternPanel.js — "Continue pattern": select a few hits (one layer or several),
// right-click one → Continue pattern…, and a small box opens where you clicked. The hits
// repeat on and on, shown as see-through green clips while you choose how far:
//
//   Repeat      how many more times (drag the number left / right, or type it).
//   Direction   Forward: the repeats come after the hits. Backward: before them, as if
//               the pattern had been running already (Forward to start, every time).
//               "Fill to" buttons work it out for you: to the end of the section, the
//               time selection, or the song (going backward: to their START).
//   Every       how far apart the repeats are. It starts with what it detects from the
//               hits you picked (in beats, or in frames without beat markers).
//   Layers      Same layers, or carry on up / down through the layers (a chase on
//               L1 → L2 keeps going L3 → L4 → …, wrapping round at the top / bottom).
//   Only in the time selection   (when there is one) leave out copies outside it
//   Override current hits        (on to start) put the copies on top of hits already in
//                                the way, like dragging them on (one on the very same
//                                frame is replaced, shown red), or skip those copies
//
// Each copy keeps the look (length, fades) of the hit it copies, and its place in the
// beat. The maths is in util/continuePattern.js; Add hits is one undo step.

import { store } from '../state/store.js';
import * as actions from '../state/actions.js';
import { hitLook } from '../state/project.js';
import { patternPeriod, patternCopies, repeatsBefore, repeatsFrom } from '../util/continuePattern.js';
import { resolveOverlaps } from '../util/constantBeat.js';
import { getLanes } from '../state/lanes.js';
import { sectionSpans } from '../state/sections.js';
import { hasRanges, rangeFrames, inRanges } from '../state/timeRanges.js';
import { barBeat } from '../util/grid.js';
import { lowerIndex } from '../util/snap.js';
import { formatTimecode, frameAt } from '../util/time.js';
import { status } from './status.js';
import { makeFloating, placeUnder } from './floatPanel.js';

const $ = (id) => document.getElementById(id);
const REMEMBER_KEY = 'cts.continuePattern';
const MAX_REPEATS = 999;

function loadLast() {
  try { return JSON.parse(localStorage.getItem(REMEMBER_KEY) || 'null') || {}; } catch { return {}; }
}
function saveLast(v) {
  try { localStorage.setItem(REMEMBER_KEY, JSON.stringify(v)); } catch { /* not important */ }
}

export function initContinuePatternPanel({ engine, timeline }) {
  const panel = $('pattern-panel');
  const el = {
    repeats: $('cp-repeats'), every: $('cp-every'), unit: $('cp-unit'), layers: $('cp-layers'), direction: $('cp-direction'),
    ranges: $('cp-ranges'), override: $('cp-override'), apply: $('cp-apply'),
  };

  let state = null;   // the settings while open (null = closed)
  let result = { copies: [], doomed: [] };

  // ---------- The selected hits ("the cell") ----------

  function readCell(ids) {
    const p = store.project;
    const fps = p.settings.fps;
    const indexOf = new Map(p.layers.map((l, i) => [l.id, i]));
    return p.hits
      .filter((h) => ids.has(h.id) && indexOf.has(h.layer))
      .map((h) => ({
        hitId: h.id,
        frame: Math.round(h.time * fps),
        layerIndex: indexOf.get(h.layer),
        look: hitLook(h, store.layer(h.layer)),
        link: h.link ?? null,
      }));
  }

  // The settings patternCopies needs.
  const copyOpts = () => {
    const p = store.project;
    return {
      every: state.every, unit: state.unit, clicks: p.clicks, fps: p.settings.fps,
      layers: state.layers, layerCount: p.layers.length, direction: state.direction,
    };
  };
  const backward = () => state.direction < 0;
  // How many repeats fit up to a frame: forward, before it; backward, from it on.
  const repeatsUpTo = (frame) => (backward()
    ? repeatsFrom(state.cell, frame, copyOpts(), MAX_REPEATS)
    : repeatsBefore(state.cell, frame, copyOpts(), MAX_REPEATS));
  // A time selection: fill to its end (forward) or its start (backward).
  const fillToSelection = () => {
    const r = rangeFrames();
    if (!r.length) return 0;
    return repeatsUpTo(backward() ? r[0].start : r[r.length - 1].end + 1);
  };

  // ---------- Opening and closing ----------

  // Opens for the selected hits, at (clientX, clientY).
  function open({ clientX, clientY }) {
    const ids = new Set(store.selection);
    const cell = readCell(ids);
    if (!cell.length) {
      status.show('No hits selected', 'warn');
      return;
    }
    const p = store.project;
    const lone = cell.length === 1 ? cell[0].look.length : 1;
    const detected = patternPeriod(cell.map((c) => c.frame), p.clicks, p.settings.fps, lone);
    const last = loadLast();
    state = {
      ids,
      cell,
      detected,
      every: detected.every,
      unit: detected.unit,
      repeats: Math.min(MAX_REPEATS, Math.max(1, Math.round(last.repeats || 4))),
      layers: last.layers || 'same',
      inRanges: hasRanges(),
      override: true, // (on to start: the copies go on top of what's there)
      direction: 1,   // (forward to start, every time)
    };
    // A time selection after the hits: fill up to its end.
    if (state.inRanges) {
      const n = fillToSelection();
      if (n > 0) state.repeats = n;
    }
    panel.hidden = false;
    fill();
    update();
    placeUnder(panel, { left: clientX, bottom: clientY });
  }

  function close() {
    state = null;
    panel.hidden = true;
    timeline.ghost = null;
    timeline.requestDraw();
  }

  // ---------- Showing the settings ----------

  function fill() {
    const n = state.cell.length;
    const layersUsed = new Set(state.cell.map((c) => c.layerIndex)).size;
    $('cp-sub').textContent = `${n} hit${n === 1 ? '' : 's'}${layersUsed > 1 ? ` on ${layersUsed} layers` : ''}`;
    el.repeats.value = state.repeats;
    const beats = state.unit === 'beats';
    el.every.step = beats ? '0.25' : '1';
    el.every.min = beats ? '0.25' : '1';
    el.every.value = state.every;
    el.unit.textContent = beats ? (state.every === 1 ? 'beat' : 'beats') : 'frames';
    $('cp-every-reset').hidden = state.every === state.detected.every;
    el.layers.value = state.layers;
    el.direction.value = String(state.direction);
    $('cp-ranges-row').hidden = !hasRanges();
    el.ranges.checked = state.inRanges && hasRanges();
    // Fill to: the end of things going forward, their start going backward.
    const word = backward() ? 'start' : 'end';
    $('cp-fill-section').textContent = `Section ${word}`;
    $('cp-fill-selection').textContent = `Selection ${word}`;
    $('cp-fill-song').textContent = `Song ${word}`;
    $('cp-fill-row').title = 'Repeat until';
    $('cp-fill-section').disabled = !(backward() ? sectionBefore() : sectionAfter());
    $('cp-fill-selection').hidden = !hasRanges();
  }

  // ---------- Working out the copies ----------

  function update() {
    if (!state) return;
    const p = store.project;
    const fps = p.settings.fps;
    const songEnd = Math.round(engine.duration * fps) || Infinity;
    const useRanges = state.inRanges && hasRanges();
    const all = patternCopies(state.cell, { ...copyOpts(), repeats: state.repeats })
      .filter((c) => c.frame >= 0 && c.frame <= songEnd && (!useRanges || inRanges(c.frame, fps)));

    // Per layer: the copies there, and what happens with hits already in the way.
    const lanes = getLanes();
    const perLayer = new Map();
    for (const c of all) {
      const layer = p.layers[c.layerIndex];
      if (!layer || layer.locked) continue;
      if (!perLayer.has(layer.id)) perLayer.set(layer.id, new Map());
      perLayer.get(layer.id).set(c.frame, c); // (two on one frame: the later repeat wins)
    }
    result = { copies: [], doomed: [] };
    let skipped = 0; // copies left out because a hit is already there
    const ghost = [];
    for (const [layerId, byFrame] of perLayer) {
      const frames = [...byFrame.keys()].sort((a, b) => a - b);
      const length = Math.max(...frames.map((f) => byFrame.get(f).item.look.length));
      const lane = lanes.get(layerId);
      const existing = lane ? lane.hits.map((h, k) => ({ hit: h, start: Math.round(h.time * fps), length: lane.lens[k] })) : [];
      const r = resolveOverlaps(frames, length, existing, state.override);
      skipped += frames.length - r.frames.length;
      const kept = r.frames.map((f) => byFrame.get(f));
      result.copies.push(...kept.map((c) => ({ ...c, layerId })));
      result.doomed.push(...r.doomed);
      const looks = kept.map((c) => c.item.look);
      ghost.push({
        layerId,
        frames: r.frames,
        lens: r.frames.map((f, n) => Math.min(looks[n].length, (r.frames[n + 1] ?? Infinity) - f)),
        length,
        fadeIn: looks[0]?.fadeIn ?? 0,
        fadeOut: looks[0]?.fadeOut ?? 0,
        doomedHits: r.doomed,
      });
    }
    timeline.ghost = ghost;
    timeline.requestDraw();

    // Override only makes sense when something is in the way.
    const inWay = state.override ? result.doomed.length : skipped;
    el.override.disabled = !state.override && inWay === 0;
    el.override.checked = state.override;
    $('cp-override-row').classList.toggle('disabled', el.override.disabled);

    // Text.
    const n = result.copies.length;
    $('cp-count').textContent = `${n} new hit${n === 1 ? '' : 's'}`;
    el.apply.disabled = n === 0;
    const lastFrame = Math.max(...result.copies.map((c) => c.frame + c.item.look.length), 0);
    const firstFrame = Math.min(...result.copies.map((c) => c.frame));
    $('cp-ends').textContent = !n ? '' : backward() ? `Starts ${where(firstFrame)}` : `Ends ${where(lastFrame)}`;
    const note = $('cp-note');
    note.classList.remove('warn');
    if (state.override && result.doomed.length) {
      note.textContent = `Replaces ${result.doomed.length} hit${result.doomed.length === 1 ? '' : 's'} (red)`;
      note.classList.add('warn');
    } else if (!state.override && inWay > 0) {
      note.textContent = `${inWay} skipped (existing hits)`;
    } else if (!n) {
      note.textContent = useRanges ? 'Nothing in the time selection' : 'Nothing to add';
    } else {
      note.textContent = '';
    }
  }

  // "at bar 12, beat 3 · 0:00:45:12" (just the timecode without beat markers).
  function where(frame) {
    const p = store.project;
    const fps = p.settings.fps;
    const tc = formatTimecode(frame / fps, fps);
    if (p.clicks.length < 2) return `at ${tc}`;
    const i = Math.max(0, lowerIndex(p.clicks, frame / fps + 1e-6));
    const { bar, beat } = barBeat(i, p.settings.grid);
    return `at bar ${bar}, beat ${beat} · ${tc}`;
  }

  // The section the hits end in (or the next one after them), to fill up to its end.
  function sectionAfter() {
    if (!state) return null;
    const fps = store.project.settings.fps;
    const lastT = Math.max(...state.cell.map((c) => c.frame)) / fps;
    return sectionSpans().find((s) => s.end > lastT + 1e-6) || null;
  }

  // Backward: the section the hits start in (or the last one before them), to fill back
  // to its start.
  function sectionBefore() {
    if (!state) return null;
    const fps = store.project.settings.fps;
    const firstT = Math.min(...state.cell.map((c) => c.frame)) / fps;
    return sectionSpans().filter((s) => s.start < firstT - 1e-6).pop() || null;
  }

  function fillTo(frame) {
    const n = repeatsUpTo(frame);
    if (n < 1) {
      status.show('No room for another repeat', 'warn', 2500);
      return;
    }
    state.repeats = n;
    fill();
    update();
  }

  // ---------- Changing the settings ----------

  const readNum = (input, min, fallback) => {
    const v = Number(input.value);
    return Number.isFinite(v) && input.value.trim() !== '' ? Math.max(min, v) : fallback;
  };
  el.repeats.addEventListener('input', () => {
    state.repeats = Math.min(MAX_REPEATS, Math.round(readNum(el.repeats, 1, state.repeats)));
    update();
  });
  el.every.addEventListener('input', () => {
    const min = state.unit === 'beats' ? 0.25 : 1;
    const v = readNum(el.every, min, state.every);
    state.every = state.unit === 'beats' ? Math.round(v * 4) / 4 : Math.round(v); // (quarter beats)
    el.unit.textContent = state.unit === 'beats' ? (state.every === 1 ? 'beat' : 'beats') : 'frames';
    $('cp-every-reset').hidden = state.every === state.detected.every;
    update();
  });
  for (const input of [el.repeats, el.every]) input.addEventListener('change', () => state && fill()); // tidy the box
  $('cp-every-reset').addEventListener('click', () => { state.every = state.detected.every; fill(); update(); });
  el.layers.addEventListener('change', () => { state.layers = el.layers.value; update(); });
  el.direction.addEventListener('change', () => {
    state.direction = Number(el.direction.value) < 0 ? -1 : 1;
    // With a time selection: fill the other way, up to its start / end.
    if (state.inRanges && hasRanges()) {
      const n = fillToSelection();
      if (n > 0) state.repeats = n;
    }
    fill();
    update();
  });
  el.ranges.addEventListener('change', () => { state.inRanges = el.ranges.checked; update(); });
  el.override.addEventListener('change', () => { state.override = el.override.checked; update(); });
  const fps = () => store.project.settings.fps;
  $('cp-fill-section').addEventListener('click', () => {
    const s = backward() ? sectionBefore() : sectionAfter();
    if (s) fillTo(frameAt(backward() ? s.start : s.end, fps()));
  });
  $('cp-fill-selection').addEventListener('click', () => {
    const r = rangeFrames();
    if (r.length) fillTo(backward() ? r[0].start : r[r.length - 1].end + 1);
  });
  $('cp-fill-song').addEventListener('click', () => fillTo(backward() ? 0 : Math.round(engine.duration * fps()) + 1));

  $('cp-close').addEventListener('click', close);
  $('cp-cancel').addEventListener('click', close);
  el.apply.addEventListener('click', () => {
    if (!state || !result.copies.length) return;
    const copies = result.copies.map((c) => ({ layerId: c.layerId, frame: c.frame, look: c.item.look, link: c.item.link, repeat: c.repeat }));
    const removeIds = state.override ? result.doomed.map((h) => h.id) : [];
    const added = actions.addPatternCopies(copies, { removeIds });
    saveLast({ repeats: state.repeats, layers: state.layers });
    const replaced = removeIds.length;
    status.show(`Added ${added.length} hits`, 'ok', 3000);
    close();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state && !panel.contains(document.activeElement) && !document.querySelector('dialog[open]')) close();
  });
  store.on((kind) => {
    if (!state) return;
    if (kind === 'project') { close(); return; }
    if (kind === 'hits' || kind === 'layers') {
      // The hits it's continuing changed (moved, deleted, undone): read them again.
      state.cell = readCell(state.ids);
      if (!state.cell.length) { close(); return; }
      fill();
      update();
    } else if (['clicks', 'settings', 'timeRanges'].includes(kind)) {
      if (kind === 'timeRanges') state.inRanges = hasRanges();
      fill();
      update();
    }
  });

  // Drag it by its title bar, anywhere in the window (see floatPanel.js).
  makeFloating(panel, $('cp-head'));

  return { open, close, isOpen: () => Boolean(state) };
}
