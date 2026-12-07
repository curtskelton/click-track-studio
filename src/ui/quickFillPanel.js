// quickFillPanel.js — "Drum fill" and "Guitar solo" (+ Add above the
// timeline). The app listens to a stem (or the song) and puts a hit wherever a sound
// starts, jumping between layers at random (never the same layer twice in a row):
//   Drum fill    short, sharp hits: a burst of flashes for a drum fill
//   Guitar solo  longer hits with soft fades, so each one is still glowing when
//                      the next starts on another layer (they overlap)
//
// Which layers: the layers you selected in the layer names (click, Shift/Ctrl+click),
// or else the clicked layer's group or all layers. Where: the time selection (right-drag
// across the top of the timeline) if there is one, else the section at the playhead, the
// loop, the whole song or Custom (your own From / To frames).
//
// Like Constant beat, it floats over the timeline and shows the hits it would add as
// see-through green clips, updating as you change the settings:
//   Listen to    a stem, the song or the click track
//   Sensitivity  how quiet a sound may be and still count
//   Where        see above (From [frame] to [frame] shows only for Custom)
//   Pattern      random (the default), chase up / down, ping-pong, or one layer only
//   Across       which layers (see above)
//   Hit          Length · In · Out (frames), on one row
// and under "More" (folded away to start; it stays the way you leave it, and while
// folded the ones changed from this kind's start show beside it):
//   Sounds       everything, or just the low / mid / high sounds (kick / snare / hats)
//   Min gap      hits are never closer together than this
//   Snap to beat markers, Replace existing hits
// The footer says how many hits, and where (timecodes or "Time selection").
// The finding itself is in util/onsets.js. Each of the two remembers its own settings.

import { store } from '../state/store.js';
import * as actions from '../state/actions.js';
import { listenSources } from '../audio/stems.js';
import { onsetStrength, pickOnsets, monoOf, BANDS } from '../util/onsets.js';
import { resolveOverlaps, patternLayers, PATTERNS } from '../util/constantBeat.js';
import { sectionSpans, sectionAt, getLoop, hasLoopRange } from '../state/sections.js';
import { hasRanges, rangeFrames } from '../state/timeRanges.js';
import { getLanes } from '../state/lanes.js';
import { snapToFrame, formatTimecode, frameAt } from '../util/time.js';
import { acrossChoices, patternSet, startingAcross, showAcross, layersNote } from './patternChoices.js';
import { status } from './status.js';
import { lookForChoice } from './hitChoice.js';
import { makeFloating, rememberFold } from './floatPanel.js';

const $ = (id) => document.getElementById(id);

// The two kinds, and what each starts with.
const MODES = {
  drum: {
    title: 'Drum Fill',
    label: 'drum fill',
    defaults: { band: 'all', sensitivity: 60, gapMs: 70, length: 3, fadeIn: 0, fadeOut: 2 },
  },
  guitar: {
    title: 'Guitar Solo',
    label: 'guitar solo',
    defaults: { band: 'all', sensitivity: 50, gapMs: 110, length: 14, fadeIn: 2, fadeOut: 9 },
  },
};
const rememberKey = (mode) => `cts.quickFill.${mode}`;

function loadLast(mode) {
  try { return JSON.parse(localStorage.getItem(rememberKey(mode)) || 'null'); } catch { return null; }
}
function saveLast(mode, v) {
  try { localStorage.setItem(rememberKey(mode), JSON.stringify(v)); } catch { /* not important */ }
}

export function initQuickFillPanel({ engine, timeline }) {
  const panel = $('quick-fill-panel');
  const el = {
    source: $('qf-source'), band: $('qf-band'), sens: $('qf-sens'), gap: $('qf-gap'), range: $('qf-range'),
    start: $('qf-start'), end: $('qf-end'), pattern: $('qf-pattern'), across: $('qf-across'),
    length: $('qf-length'), fadeIn: $('qf-fadein'), fadeOut: $('qf-fadeout'),
    snap: $('qf-snap'), override: $('qf-override'), apply: $('qf-apply'),
  };
  el.band.innerHTML = BANDS.map((b) => `<option value="${b.id}">${b.label}</option>`).join('');
  el.pattern.innerHTML = PATTERNS.map((p) => `<option value="${p.id}">${p.id === 'single' ? 'Single layer' : p.label}</option>`).join('');

  let state = null;   // the settings while open (null = closed)
  let result = { frames: [], doomed: [], parts: [] };
  const strengthCache = new Map(); // "source|band" → the loudness rises (slow to work out, so kept)

  // ---------- What can be listened to ----------

  // [{ id, label, buffer }]: the stems first (most useful), then the song and click.
  const sources = () => listenSources(engine);

  function strengthFor(sourceId, band) {
    const key = `${sourceId}|${band}`;
    if (!strengthCache.has(key)) {
      const src = sources().find((s) => s.id === sourceId);
      if (!src) return null;
      strengthCache.set(key, onsetStrength(monoOf(src.buffer), src.buffer.sampleRate, band));
    }
    return strengthCache.get(key);
  }
  // New audio (a stem added / removed, another song): forget what was worked out.
  store.on((kind) => {
    if (kind === 'media' || kind === 'project') strengthCache.clear();
  });

  // ---------- Opening and closing ----------

  // mode: 'drum' | 'guitar'. layer: the layer it's for (when no layers are selected).
  function open({ mode = 'drum', layer, time }) {
    const list = sources();
    if (!list.length) {
      status.show('No audio loaded', 'warn');
      return;
    }
    const p = store.project;
    const fps = p.settings.fps;
    const m = MODES[mode] || MODES.drum;
    const last = { ...m.defaults, ...(loadLast(mode) || {}) };
    // Listen to the same stem as last time (by name), else the first stem, else the song.
    const source = list.find((s) => s.name === last.sourceName)?.id || list[0].id;
    // Where: the time selection, else the section at the playhead, else the loop if
    // it's on, else the whole song.
    const sec = sectionAt(time);
    const range = hasRanges() ? 'ranges'
      : sec ? `section:${sec.section.id}`
      : getLoop().on && hasLoopRange() ? 'loop' : 'song';
    const choices = acrossChoices(layer);
    state = {
      mode,
      layerId: layer.id,
      source,
      band: last.band,
      sensitivity: last.sensitivity,
      gapMs: last.gapMs,
      range,
      start: 0,
      end: Math.round(engine.duration * fps),
      // Random across layers, unless there's only one layer to use.
      pattern: choices.length ? (last.pattern && last.pattern !== 'single' ? last.pattern : 'random') : 'single',
      across: startingAcross(layer, last.across),
      seed: 1 + Math.floor(Math.random() * 1e9),
      length: last.length,
      fadeIn: last.fadeIn,
      fadeOut: last.fadeOut,
      snap: last.snap ?? false,
      override: false,
    };
    applyRange();
    $('qf-title').textContent = m.title;
    panel.hidden = false;
    fill();
    update({ heavy: true });
  }

  function close() {
    state = null;
    panel.hidden = true;
    timeline.ghost = null;
    timeline.requestDraw();
  }

  // The "Where" choice sets From / To.
  function applyRange() {
    const fps = store.project.settings.fps;
    const f = (t) => Math.round(t * fps);
    if (state.range === 'song') { state.start = 0; state.end = f(engine.duration); }
    else if (state.range === 'loop') { const l = getLoop(); state.start = frameAt(l.start, fps); state.end = frameAt(l.end, fps) - 1; }
    else if (state.range === 'ranges') {
      const r = rangeFrames(fps);
      if (r.length) { state.start = r[0].start; state.end = r[r.length - 1].end; }
    } else if (state.range.startsWith('section:')) {
      const span = sectionSpans().find((s) => `section:${s.section.id}` === state.range);
      if (span) { state.start = frameAt(span.start, fps); state.end = frameAt(span.end, fps) - 1; } // (up to the next section's first frame)
    }
  }

  // The stretches (in frames, both ends inside) to look in.
  function spans() {
    if (state.range === 'ranges') return rangeFrames(store.project.settings.fps).filter((r) => r.end >= r.start);
    return [{ start: state.start, end: state.end }];
  }

  function fill() {
    const layer = store.layer(state.layerId);
    el.source.innerHTML = sources().map((s) => `<option value="${s.id}">${s.label.replace(/</g, '&lt;')}</option>`).join('');
    el.source.value = state.source;
    el.band.value = state.band;
    el.sens.value = state.sensitivity;
    $('qf-sens-val').textContent = `${state.sensitivity}%`;
    el.gap.value = state.gapMs;
    if (state.range === 'ranges' && !hasRanges()) { state.range = 'song'; applyRange(); }
    const ranges = [
      ...(hasRanges() ? [['ranges', 'Time Selection']] : []),
      ['song', 'Whole Song'], ...(hasLoopRange() ? [['loop', 'Loop']] : []),
      ...sectionSpans().map((s) => [`section:${s.section.id}`, s.section.name]), ['custom', 'Custom'],
    ];
    el.range.innerHTML = ranges.map(([v, label]) => `<option value="${v}">${label.replace(/</g, '&lt;')}</option>`).join('');
    el.range.value = state.range;
    $('qf-from-row').hidden = state.range !== 'custom'; // (the others set From / To themselves)
    el.start.value = state.start;
    el.end.value = state.end;
    const choices = layer ? acrossChoices(layer) : [];
    if (!choices.length) state.pattern = 'single';
    // Only one layer it could go on: no Pattern question at all.
    el.pattern.closest('.cb-row').hidden = !choices.length;
    el.pattern.value = state.pattern;
    el.across.innerHTML = choices.map((c) => `<option value="${c.id}">${c.label}</option>`).join('');
    if (!choices.some((c) => c.id === state.across) && choices.length) state.across = choices[0].id;
    el.across.value = state.across;
    showAcross($('qf-across-row'), el.across, choices, state.pattern);
    $('qf-shuffle').hidden = state.pattern !== 'random';
    el.length.value = state.length;
    el.fadeIn.value = state.fadeIn;
    el.fadeOut.value = state.fadeOut;
    el.snap.checked = state.snap;
    el.snap.disabled = !store.project.clicks.length;
  }

  // ---------- Working out the hits ----------

  // heavy: the audio or band changed, so the loudness has to be worked out again (it
  // takes a moment for a whole song, so the panel says so first).
  function update({ heavy = false } = {}) {
    if (!state) return;
    // Reset shows once something differs from this tool's starting settings.
    $('qf-reset').hidden = state.snap === false && Object.entries(MODES[state.mode].defaults).every(([k, v]) => state[k] === v);
    if (heavy && !strengthCache.has(`${state.source}|${state.band}`)) {
      $('qf-count').textContent = 'Analyzing…';
      setTimeout(() => update(), 20);
      return;
    }
    const p = store.project;
    const layer = store.layer(state.layerId);
    if (!layer) { close(); return; }
    const fps = p.settings.fps;
    const strength = strengthFor(state.source, state.band);
    if (!strength) { close(); return; }

    // 1. Where sounds start, inside the stretches to look in.
    const frameSet = new Set();
    for (const span of spans()) {
      const times = pickOnsets(strength, {
        sensitivity: state.sensitivity / 100,
        minGap: state.gapMs / 1000,
        from: span.start / fps,
        to: (span.end + 1) / fps,
      });
      // 2. On whole frames (or on the nearest beat marker), one hit per frame.
      for (const t of times) {
        const at = state.snap && actions.hasGrid() ? actions.gridSnap(t) : t;
        const f = Math.round(snapToFrame(at, fps) * fps);
        if (f >= span.start && f <= span.end) frameSet.add(f);
      }
    }
    const frames = [...frameSet].sort((a, b) => a - b);

    // 3. Which layer each goes on, and what happens with hits already there.
    const set = patternSet(layer, state.pattern, state.across);
    const where = patternLayers(frames.length, set.length, Math.max(0, set.indexOf(layer)), state.pattern, state.seed);
    const lanes = getLanes();
    const existingOn = (l) => {
      const lane = lanes.get(l.id);
      return lane ? lane.hits.map((h, k) => ({ hit: h, start: Math.round(h.time * fps), length: lane.lens[k] })) : [];
    };
    const hasHits = set.some((l) => existingOn(l).length > 0);
    if (!hasHits) state.override = false;
    el.override.disabled = !hasHits;
    el.override.checked = state.override;
    $('qf-override-row').classList.toggle('disabled', !hasHits);

    result = { frames: [], doomed: [], parts: [] };
    set.forEach((l, pos) => {
      const mine = frames.filter((_, k) => where[k] === pos);
      if (!mine.length) return;
      const r = resolveOverlaps(mine, state.length, existingOn(l), state.override);
      result.parts.push({ layerId: l.id, frames: r.frames, removeIds: state.override ? r.doomed.map((h) => h.id) : [], doomed: r.doomed });
      result.frames.push(...r.frames);
      result.doomed.push(...r.doomed);
    });

    // 4. Show it on the timeline.
    timeline.ghost = result.parts.map((part) => ({
      layerId: part.layerId,
      frames: part.frames,
      lens: part.frames.map((f, n) => Math.min(state.length, (part.frames[n + 1] ?? Infinity) - f)),
      length: state.length,
      fadeIn: state.fadeIn,
      fadeOut: state.fadeOut,
      doomedHits: part.doomed,
    }));
    timeline.requestDraw();

    $('qf-layer').textContent = layersNote(set);
    const n = result.frames.length;
    $('qf-count').textContent = `${n} new hit${n === 1 ? '' : 's'}${result.parts.length > 1 ? ` on ${result.parts.length} layers` : ''}`;
    // Under the count: where (the time selection, or the first and last frame's timecodes).
    $('qf-span').textContent = state.range === 'ranges' ? 'Time selection'
      : `${formatTimecode(state.start / fps, fps)} – ${formatTimecode(state.end / fps, fps)}`;
    // Folded "More": which of its settings differ from this kind's start.
    const d = MODES[state.mode].defaults;
    $('qf-more-sum').textContent = [
      state.band !== d.band ? BANDS.find((b) => b.id === state.band)?.label : '',
      state.gapMs !== d.gapMs ? `${state.gapMs} ms` : '',
      state.snap ? 'Snap' : '',
      state.override ? 'Replace' : '',
    ].filter(Boolean).join(' · ');
    el.apply.disabled = n === 0;
    const note = $('qf-note');
    note.classList.remove('warn');
    const skipped = frames.length - n;
    if (state.range !== 'ranges' && state.end < state.start) {
      note.textContent = 'End is before start';
      note.classList.add('warn');
    } else if (state.override && result.doomed.length) {
      note.textContent = `Replaces ${result.doomed.length} hit${result.doomed.length === 1 ? '' : 's'} (red)`;
      note.classList.add('warn');
    } else if (!state.override && skipped > 0) {
      note.textContent = `${skipped} skipped (existing hits)`;
    } else {
      note.textContent = n ? '' : 'Nothing detected';
    }
  }

  // ---------- Changing the settings ----------

  const readInt = (input, min, fallback) => {
    const v = Math.round(Number(input.value));
    return Number.isFinite(v) && input.value.trim() !== '' ? Math.max(min, v) : fallback;
  };
  el.source.addEventListener('change', () => { state.source = el.source.value; update({ heavy: true }); });
  el.band.addEventListener('change', () => { state.band = el.band.value; update({ heavy: true }); });
  el.sens.addEventListener('input', () => {
    state.sensitivity = Number(el.sens.value);
    $('qf-sens-val').textContent = `${state.sensitivity}%`;
    update();
  });
  el.gap.addEventListener('input', () => { state.gapMs = readInt(el.gap, 20, state.gapMs); update(); });
  el.range.addEventListener('change', () => { state.range = el.range.value; applyRange(); fill(); update(); });
  const custom = () => { state.range = 'custom'; el.range.value = 'custom'; };
  el.start.addEventListener('input', () => { state.start = readInt(el.start, 0, state.start); custom(); update(); });
  el.end.addEventListener('input', () => { state.end = readInt(el.end, 0, state.end); custom(); update(); });
  const playheadFrame = () => Math.round(engine.position * store.project.settings.fps);
  $('qf-start-here').addEventListener('click', () => { state.start = playheadFrame(); custom(); fill(); update(); });
  $('qf-end-here').addEventListener('click', () => { state.end = playheadFrame(); custom(); fill(); update(); });
  el.pattern.addEventListener('change', () => { state.pattern = el.pattern.value; fill(); update(); });
  el.across.addEventListener('change', () => { state.across = el.across.value; update(); });
  $('qf-shuffle').addEventListener('click', () => { state.seed = 1 + Math.floor(Math.random() * 1e9); update(); });
  el.length.addEventListener('input', () => { state.length = readInt(el.length, 1, state.length); update(); });
  el.fadeIn.addEventListener('input', () => { state.fadeIn = readInt(el.fadeIn, 0, state.fadeIn); update(); });
  el.fadeOut.addEventListener('input', () => { state.fadeOut = readInt(el.fadeOut, 0, state.fadeOut); update(); });
  el.snap.addEventListener('change', () => { state.snap = el.snap.checked; update(); });
  el.override.addEventListener('change', () => { state.override = el.override.checked; update(); });

  $('qf-close').addEventListener('click', close);
  $('qf-cancel').addEventListener('click', close);
  // Back to this kind's own starting settings (forgets the remembered ones).
  $('qf-reset').addEventListener('click', () => {
    if (!state) return;
    Object.assign(state, MODES[state.mode].defaults, { snap: false });
    fill();
    update({ heavy: true });
  });
  el.apply.addEventListener('click', () => {
    if (!state || !result.frames.length) return;
    const m = MODES[state.mode];
    // The look: the next hit's (HITS panel) curve shapes, with this length and fades.
    const look = { ...lookForChoice('design'), length: state.length, fadeIn: state.fadeIn, fadeOut: state.fadeOut };
    const added = actions.addConstantBeats(result.parts, { look, label: `Add ${m.label}` });
    const src = sources().find((s) => s.id === state.source);
    saveLast(state.mode, {
      sourceName: src?.name, band: state.band, sensitivity: state.sensitivity, gapMs: state.gapMs,
      pattern: state.pattern, across: state.across, snap: state.snap,
      length: state.length, fadeIn: state.fadeIn, fadeOut: state.fadeOut,
    });
    const replaced = state.override ? result.doomed.length : 0;
    const layersUsed = result.parts.length;
    status.show(`Added ${added.length} hits${layersUsed > 1 ? ` on ${layersUsed} layers` : ''}`, 'ok', 3000);
    close();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state && !panel.contains(document.activeElement) && !document.querySelector('dialog[open]')) close();
  });
  store.on((kind) => {
    if (!state) return;
    if (kind === 'project') close();
    else if (kind === 'timeRanges') {
      // A new time selection while it's open: use it (or, if it was cleared, the whole song).
      if (hasRanges()) state.range = 'ranges';
      applyRange();
      fill();
      update();
    } else if (['hits', 'clicks', 'layers', 'settings', 'media', 'layerSelection'].includes(kind)) {
      if (kind === 'layerSelection') fill();
      update({ heavy: kind === 'media' });
    }
  });

  // Drag it by its title bar, anywhere in the window (see floatPanel.js).
  makeFloating(panel, $('qf-head'));
  rememberFold($('qf-more'), 'cts.fillBox.more');

  return { open, close, isOpen: () => Boolean(state) };
}
