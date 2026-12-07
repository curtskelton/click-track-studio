// constantBeatPanel.js — The "Constant beat" tool: right-click a layer on the timeline →
// Add constant beat… A small box floats over the app (drag it anywhere), and while it's open the
// timeline shows the hits it WOULD add as ghostly green clips, updating as you change
// the settings. You can keep scrolling and zooming the timeline meanwhile.
//
// Settings: how often (every 1/4 beat, 1 beat, 2 beats…), the first and last frame
// ("From … to …", each with a small button that takes the playhead's frame; the timecodes
// are in the footer under the count), how the hits look (the HITS panel's next hit, or a
// saved preset) and the Pattern. "Time selection only" and "Replace existing hits" are
// under "More", folded away to start (it stays the way you leave it; while folded, the
// ones that are on show beside it). (To make them run
// end to start, select them and press F: Remove Gaps.) If the new hits would run into
// hits already on that layer:
//   Override on  → the new hits go on top, like dragging them on: an old hit on the very
//                  same frame is replaced (shown red), the others are cut where a new one starts
//   Override off → the new hits are left out wherever they'd run into an old one
// (Override is greyed out when the layer has no hits yet.)
//
// Pattern: instead of one layer, the hits can be spread across several layers (the
// layers you selected in the layer names, the layer's group, or all layers): chase up /
// down, ping-pong, or random. With two or more layers selected it starts on Chase up
// across them. The first hit lands on the layer you picked (if it's one of them).
//
// Time selection (right-drag across the top of the timeline): when there is one, the run
// starts and ends with it, and "Only in the time selection" leaves out the gaps. Each layer's overlaps are worked out on
// their own, and the whole pattern is one undo step.
//
// It remembers the settings of the last constant beat you added (spacing, how long the
// run is, which hit look, override), so the next one starts the same. "Reset" goes back
// to the next hit (HITS panel) and a 16-beat run. (Remembered in the app's local
// storage, so it lasts between sessions.)
//
// STROBE (+ Add → Strobe) is this same box, spaced in frames instead of beats: a flash
// every N frames (2 = on, off, on, off…), each lasting "Flash" frames with no fades.
// Starts on the nearest beat, 4 beats long (or the time selection). Pattern and Replace
// work the same. Its settings are remembered apart from Constant Beat's.

import { store } from '../state/store.js';
import * as actions from '../state/actions.js';
import { beatFrames, resolveOverlaps, patternLayers, PATTERNS } from '../util/constantBeat.js';
import { SPACINGS, spacingValue, spacingLabel } from '../util/grid.js';
import { getLanes } from '../state/lanes.js';
import { acrossChoices, patternSet as layersForPattern, startingAcross, showAcross, layersNote } from './patternChoices.js';
import { hasRanges, rangeFrames, inRanges } from '../state/timeRanges.js';
import { nearest, lowerIndex } from '../util/snap.js';
import { formatTimecode } from '../util/time.js';
import { status } from './status.js';
import { fillHitSelect, lookForChoice, validChoice } from './hitChoice.js';
import { makeFloating, rememberFold } from './floatPanel.js';

const $ = (id) => document.getElementById(id);
const DEFAULT_BEATS = 16; // a new run covers 16 beats (4 bars) to start with
const STROBE_BEATS = 4; // a new strobe: 4 beats
const REMEMBER_KEY = 'cts.constantBeat';
const STROBE_KEY = 'cts.strobe';

// The settings of the last constant beat (or strobe) that was added, or null.
function loadLast(strobe) {
  try {
    const v = JSON.parse(localStorage.getItem(strobe ? STROBE_KEY : REMEMBER_KEY) || 'null');
    return v && Number.isFinite(v.span) ? v : null;
  } catch {
    return null;
  }
}
function saveLast(v, strobe) {
  try { localStorage.setItem(strobe ? STROBE_KEY : REMEMBER_KEY, JSON.stringify(v)); } catch { /* not important */ }
}

// A strobe's flashes: every `rate` frames from start to end (both included).
function strobeFrames(rate, startFrame, endFrame) {
  const frames = [];
  for (let f = startFrame; f <= endFrame; f += Math.max(2, rate)) frames.push(f);
  return frames;
}

export function initConstantBeatPanel({ engine, timeline }) {
  const panel = $('beat-panel');
  const every = $('cb-every');
  const start = $('cb-start');
  const end = $('cb-end');
  const hitSel = $('cb-hit');
  const override = $('cb-override');
  const pattern = $('cb-pattern');
  const across = $('cb-across');
  const rate = $('cb-rate');
  const flash = $('cb-flash');
  pattern.innerHTML = PATTERNS.map((pt) => `<option value="${pt.id}">${pt.label}</option>`).join('');

  // What the panel is currently set to (null = closed).
  let state = null;
  let result = { frames: [], doomed: [] };

  every.innerHTML = SPACINGS.map((g) => `<option value="${spacingValue(g)}">${spacingLabel(g)}</option>`).join('');

  // ---------- Opening and closing ----------

  let opened = null; // { layer, time, strobe } it was opened for (for Reset)

  function open({ layer, time }, { fresh = false, strobe = false } = {}) {
    const p = store.project;
    const beats = p.clicks;
    if (!beats.length) {
      status.show('No beat markers. Load a click track or song first.', 'warn');
      return;
    }
    opened = { layer, time, strobe };
    const fps = p.settings.fps;
    const toFrame = (t) => Math.floor(t * fps + 1e-6); // the frame a beat falls in
    // Start on the beat nearest to where you right-clicked.
    const first = nearest(beats, time);
    const start = toFrame(first);
    const last = fresh ? null : loadLast(strobe);
    if (strobe) {
      // A strobe: a flash every 2 frames, 1 frame each, for 4 beats (or as last time).
      const k = Math.max(0, lowerIndex(beats, first + 1e-9));
      const end = beats[Math.min(beats.length - 1, k + STROBE_BEATS)];
      state = {
        strobe: true,
        layerId: layer.id,
        every: 1,
        subdivide: 1,
        rate: last ? Math.max(2, Math.round(last.rate) || 2) : 2,
        flash: last ? Math.max(1, Math.round(last.flash) || 1) : 1,
        start,
        end: last ? start + last.span : Math.max(start, toFrame(end) - 1),
        hit: 'design',
        override: Boolean(last?.override),
        pattern: last?.pattern || 'single',
        across: last?.across || 'group',
        seed: 1 + Math.floor(Math.random() * 1e9),
      };
    } else if (last) {
      // Same as the last one you added, just starting here.
      state = {
        layerId: layer.id,
        every: last.every,
        subdivide: last.subdivide,
        start,
        end: start + last.span,
        hit: validChoice(last.hit),
        override: Boolean(last.override),
        pattern: last.pattern || 'single',
        across: last.across || 'group',
        seed: 1 + Math.floor(Math.random() * 1e9),
      };
    } else {
      // The next hit (HITS panel), for 16 beats.
      const k = Math.max(0, lowerIndex(beats, first + 1e-9));
      const end = beats[Math.min(beats.length - 1, k + DEFAULT_BEATS)];
      state = {
        layerId: layer.id,
        every: 1,
        subdivide: 1,
        start,
        end: Math.max(start, toFrame(end) - 1),
        hit: 'design',
        override: false,
        pattern: 'single',
        across: 'group',
        seed: 1 + Math.floor(Math.random() * 1e9),
      };
    }
    // Two or more layers selected: across them (a chase, unless a pattern was chosen last time).
    state.across = startingAcross(layer, state.across);
    if (state.across === 'selected' && state.pattern === 'single') state.pattern = 'up';
    // A time selection: the run covers it, and skips its gaps.
    useRanges();
    $('cb-reset').hidden = !last;
    panel.hidden = false;
    fill();
    update();
  }

  // When there's a time selection: start / end with it, and only put hits inside it.
  function useRanges() {
    const r = rangeFrames();
    state.inRanges = r.length > 0;
    if (r.length) {
      state.start = r[0].start;
      state.end = r[r.length - 1].end;
    }
  }

  function close() {
    state = null;
    panel.hidden = true;
    timeline.ghost = null;
    timeline.requestDraw();
  }

  // The layers this pattern uses (just the clicked one for "This layer only").
  const patternSet = (layer) => layersForPattern(layer, state.pattern, state.across);

  // A strobe's flash can't be as long as its spacing (it would never go off).
  const flashFor = () => Math.max(1, Math.min(state.flash, state.rate - 1));

  // Put the state into the boxes.
  function fill() {
    const layer = store.layer(state.layerId);
    const strobe = Boolean(state.strobe);
    $('cb-title').textContent = strobe ? 'Strobe' : 'Constant Beat';
    $('cb-every-row').hidden = strobe;
    $('cb-hit-row').hidden = strobe;
    $('cb-rate-row').hidden = !strobe;
    $('cb-flash-row').hidden = !strobe;
    const choices = layer ? acrossChoices(layer) : [];
    if (!choices.length) state.pattern = 'single';
    // Only one layer it could go on: no Pattern question at all.
    pattern.closest('.cb-row').hidden = !choices.length;
    pattern.value = state.pattern;
    across.innerHTML = choices.map((c) => `<option value="${c.id}">${c.label}</option>`).join('');
    if (!choices.some((c) => c.id === state.across) && choices.length) state.across = choices[0].id;
    across.value = state.across;
    showAcross($('cb-across-row'), across, choices, state.pattern);
    $('cb-shuffle').hidden = state.pattern !== 'random';
    every.value = spacingValue(state);
    $('cb-ranges-row').hidden = !hasRanges();
    $('cb-ranges').checked = state.inRanges && hasRanges();
    start.value = state.start;
    end.value = state.end;
    if (strobe) {
      rate.value = state.rate;
      flash.value = flashFor();
      Object.assign(state, strobeLook());
      return;
    }
    fillHitSelect(hitSel, state.hit);
    state.hit = hitSel.value;
    Object.assign(state, lookForChoice(state.hit)); // its length / fades, for the preview
  }
  // A strobe's hits: the flash length, no fades.
  const strobeLook = () => ({ length: flashFor(), fadeIn: 0, fadeOut: 0 });

  // ---------- Working out the hits (on every change) ----------

  function update() {
    if (!state) return;
    const p = store.project;
    const layer = store.layer(state.layerId);
    if (!layer) {
      close(); // the layer was removed
      return;
    }
    const fps = p.settings.fps;

    // Which layer each new hit goes on (all on this one, or spread by the pattern).
    const set = patternSet(layer);
    $('cb-layer').textContent = layersNote(set); // (its name, or "3 layers")
    const lanes = getLanes();
    const existingOn = (l) => {
      const lane = lanes.get(l.id);
      return lane ? lane.hits.map((h, k) => ({ hit: h, start: Math.round(h.time * fps), length: lane.lens[k] })) : [];
    };
    const hasHits = set.some((l) => existingOn(l).length > 0);
    if (!hasHits) state.override = false;
    override.disabled = !hasHits;
    override.checked = state.override;
    $('cb-override-row').classList.toggle('disabled', !hasHits);
    $('cb-override-row').title = hasHits
      ? 'Off: skips spots with existing hits'
      : 'No existing hits';

    let frames = state.strobe
      ? strobeFrames(state.rate, state.start, state.end)
      : beatFrames(p.clicks, state, state.start, state.end, fps);
    if (state.strobe) {
      Object.assign(state, strobeLook());
      $('cb-rate-info').textContent = `${Math.round((fps / state.rate) * 10) / 10} a second`;
    }
    if (state.inRanges && hasRanges()) frames = frames.filter((f) => inRanges(f, fps));
    const from = Math.max(0, set.indexOf(layer));
    const where = patternLayers(frames.length, set.length, from, state.pattern, state.seed);
    // Each layer's share of the frames, with its own overlaps worked out.
    result = { frames: [], doomed: [], parts: [] };
    set.forEach((l, pos) => {
      const idx = frames.map((_, k) => k).filter((k) => where[k] === pos);
      const mine = idx.map((k) => frames[k]);
      if (!mine.length) return;
      const r = resolveOverlaps(mine, state.length, existingOn(l), state.override);
      result.parts.push({
        layerId: l.id,
        frames: r.frames,
        removeIds: state.override ? r.doomed.map((h) => h.id) : [],
        doomed: r.doomed,
      });
      result.frames.push(...r.frames);
      result.doomed.push(...r.doomed);
    });

    // Show it on the timeline (one ghost lane per layer used).
    timeline.ghost = result.parts.map((part) => ({
      layerId: part.layerId,
      frames: part.frames,
      // Hits never overlap: each new hit ends early if the next one starts sooner.
      lens: part.lens || part.frames.map((f, n) => Math.min(state.length, (part.frames[n + 1] ?? Infinity) - f)),
      length: state.length,
      fadeIn: state.fadeIn,
      fadeOut: state.fadeOut,
      doomedHits: part.doomed,
    }));
    timeline.requestDraw();

    // Text: the footer says what Add will do, and where.
    const n = result.frames.length;
    const layersUsed = result.parts.length;
    const what = state.strobe ? `${n} flash${n === 1 ? '' : 'es'}` : `${n} new hit${n === 1 ? '' : 's'}`;
    $('cb-count').textContent = `${what}${layersUsed > 1 ? ` on ${layersUsed} layers` : ''}`;
    $('cb-span').textContent = `${formatTimecode(state.start / fps, fps)} – ${formatTimecode(state.end / fps, fps)}`;
    // Folded "More": which of its settings are on.
    $('cb-more-sum').textContent = [
      state.inRanges && hasRanges() ? 'Selection only' : '',
      state.override ? 'Replace' : '',
    ].filter(Boolean).join(' · ');
    $('cb-apply').disabled = n === 0;
    const note = $('cb-note');
    note.classList.remove('warn');
    if (state.end < state.start) {
      note.textContent = 'End is before start';
      note.classList.add('warn');
    } else if (state.override && result.doomed.length) {
      note.textContent = `Replaces ${result.doomed.length} hit${result.doomed.length === 1 ? '' : 's'} (red)`;
      note.classList.add('warn');
    } else if (!state.override && frames.length > n) {
      const skipped = frames.length - n;
      note.textContent = `${skipped} skipped (existing hits)`;
    } else {
      note.textContent = n ? '' : state.strobe ? 'Nothing in range' : 'No beats in range';
    }
  }

  // ---------- Changing the settings ----------

  const readInt = (input, min, fallback) => {
    const v = Math.round(Number(input.value));
    return Number.isFinite(v) && input.value.trim() !== '' ? Math.max(min, v) : fallback;
  };
  every.addEventListener('change', () => {
    const [e, s] = every.value.split(':').map(Number);
    state.every = e;
    state.subdivide = s;
    update();
  });
  // 'input' fires on every keystroke, so the timeline updates while you type.
  start.addEventListener('input', () => { state.start = readInt(start, 0, state.start); update(); });
  end.addEventListener('input', () => { state.end = readInt(end, 0, state.end); update(); });
  hitSel.addEventListener('change', () => { state.hit = hitSel.value; Object.assign(state, lookForChoice(state.hit)); update(); });
  rate.addEventListener('input', () => { state.rate = Math.min(60, readInt(rate, 2, state.rate)); update(); });
  flash.addEventListener('input', () => { state.flash = readInt(flash, 1, state.flash); update(); });
  for (const input of [rate, flash]) input.addEventListener('change', fill); // tidy the box
  for (const input of [start, end]) input.addEventListener('change', fill); // tidy the box
  override.addEventListener('change', () => { state.override = override.checked; update(); });
  $('cb-ranges').addEventListener('change', (e) => {
    if (e.target.checked) useRanges();
    else state.inRanges = false;
    fill();
    update();
  });
  pattern.addEventListener('change', () => { state.pattern = pattern.value; fill(); update(); });
  across.addEventListener('change', () => { state.across = across.value; update(); });
  $('cb-shuffle').addEventListener('click', () => { state.seed = 1 + Math.floor(Math.random() * 1e9); update(); });

  const playheadFrame = () => Math.round(engine.position * store.project.settings.fps);
  $('cb-start-here').addEventListener('click', () => { state.start = playheadFrame(); fill(); update(); });
  $('cb-end-here').addEventListener('click', () => { state.end = playheadFrame(); fill(); update(); });

  $('cb-close').addEventListener('click', close);
  // Reset: the layer's own length and fades and a 16-beat run, instead of the last ones.
  $('cb-reset').addEventListener('click', () => {
    if (opened) open(opened, { fresh: true, strobe: opened.strobe });
  });
  $('cb-cancel').addEventListener('click', close);
  $('cb-apply').addEventListener('click', () => {
    if (!state || !result.frames.length) return;
    const layer = store.layer(state.layerId);
    const replaced = state.override ? result.doomed.map((h) => h.id) : [];
    const strobe = Boolean(state.strobe);
    const added = actions.addConstantBeats(result.parts, strobe
      ? { look: strobeLook(), label: 'Add strobe' }
      : { look: lookForChoice(state.hit) });
    // Remember these settings for the next constant beat (or strobe).
    saveLast(strobe ? {
      rate: state.rate,
      flash: flashFor(),
      span: Math.max(0, state.end - state.start),
      override: state.override,
      pattern: state.pattern,
      across: state.across,
    } : {
      every: state.every,
      subdivide: state.subdivide,
      span: Math.max(0, state.end - state.start),
      hit: state.hit,
      override: state.override,
      pattern: state.pattern,
      across: state.across,
    }, strobe);
    status.show(`Added ${added.length} hits${replaced.length ? ` (${replaced.length} replaced)` : ''}`, 'ok', 3000);
    close();
  });

  // Esc closes it (unless you're typing in one of its boxes: then Esc just leaves the box).
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state && !panel.contains(document.activeElement) && !document.querySelector('dialog[open]')) close();
  });

  // Keep the preview right if the hits, beats or layer change while it's open.
  store.on((kind) => {
    if (state && (kind === 'timeRanges' || kind === 'layerSelection')) {
      if (kind === 'timeRanges') useRanges(); // a new time selection while it's open: use it
      fill();
      update();
      return;
    }
    if (state && ['hits', 'clicks', 'layers', 'project', 'settings', 'design'].includes(kind)) {
      if (kind === 'project') close();
      else if (kind === 'design') { fill(); update(); } // presets / the next hit changed
      else update();
    }
  });

  // Drag it by its title bar, anywhere in the window (see floatPanel.js).
  makeFloating(panel, $('cb-head'));
  rememberFold($('cb-more'), 'cts.beatBox.more');

  return { open, close, isOpen: () => Boolean(state) };
}
