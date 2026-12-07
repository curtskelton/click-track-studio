// volumeTriggerPanel.js — The "Volume trigger" box (it floats; drag it by its title):
//   • + Add → Volume Trigger: puts ONE long hit on each selected layer (the time
//     selection, a song section, or the whole song) whose brightness follows how loud an
//     audio file is: the song (its music side, never the click) or a stem.
//   • right-click hits → Volume trigger…: gives the selected hits a trigger, changes it,
//     or takes it away ("Remove trigger").
//
// Settings (see audio/volumeLevels.js for what they do):
//   Listen to   – the song or a stem
//   Sensitivity – Low: only the loud parts light up · High: quieter sounds show too
//   Smoothing   – how slowly it dims after a loud moment (it always brightens at once)
//   Contrast    – how far apart the brightest and darkest moments are (Low: it never gets
//                 dark; High: down to dark; Extra: only the peaks shine)
// and when adding: Where, and fades in / out (frames) on top of the volume.
//
// The hit stays a normal hit in every other way: drag it, trim it, change its fades,
// copy it. Slide it anywhere: it follows the song at its new place. The last settings
// are remembered for next time.

import { store } from '../state/store.js';
import * as actions from '../state/actions.js';
import { listenSources } from '../audio/stems.js';
import { DEFAULT_TRIGGER, cleanTrigger } from '../audio/volumeLevels.js';
import { sectionSpans, sectionAt, getLoop, hasLoopRange } from '../state/sections.js';
import { getRanges, hasRanges } from '../state/timeRanges.js';
import { makeFloating } from './floatPanel.js';
import { status } from './status.js';

const $ = (id) => document.getElementById(id);
const REMEMBER_KEY = 'cts.volumeTrigger';
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function loadLast() {
  try { return JSON.parse(localStorage.getItem(REMEMBER_KEY) || 'null') || {}; } catch { return {}; }
}
function saveLast(v) {
  try { localStorage.setItem(REMEMBER_KEY, JSON.stringify(v)); } catch { /* not important */ }
}

export function initVolumeTriggerPanel({ engine }) {
  const panel = $('trigger-panel');
  makeFloating(panel, $('vt-head'));
  let state = null; // { mode: 'add' | 'edit', layerIds, hitIds }

  // The audio it can follow (the song and the stems; not the click track).
  const sources = () => listenSources(engine).filter((s) => s.id === 'song' || s.id.startsWith('stem:'));

  // Where (when adding), in the same order as Drum Fill's: the time selection, the whole
  // song, the loop, each section → { start, end } frames.
  function ranges() {
    const fps = store.project.settings.fps;
    const toF = (t) => Math.max(0, Math.round(t * fps));
    const list = [];
    if (hasRanges()) {
      const r = getRanges();
      list.push({ id: 'selection', label: 'Time Selection', start: toF(r[0].start), end: toF(r[r.length - 1].end) - 1 });
    }
    const songEnd = engine.duration || 0;
    if (songEnd > 0) list.push({ id: 'song', label: 'Whole Song', start: 0, end: toF(songEnd) - 1 });
    if (hasLoopRange()) {
      const l = getLoop();
      list.push({ id: 'loop', label: 'Loop', start: toF(l.start), end: toF(l.end) - 1 });
    }
    for (const s of sectionSpans()) list.push({ id: `section:${s.section.id}`, label: s.section.name, start: toF(s.start), end: toF(s.end) - 1 });
    return list;
  }

  // ---------- Opening ----------

  // Add: layerIds (the selected layers), time (the playhead: picks its section).
  // Edit: hitIds (the selected hits).
  function open({ mode = 'add', layerIds = [], hitIds = [], time = 0 } = {}) {
    const srcs = sources();
    if (!srcs.length) {
      status.show('No audio loaded', 'warn', 3000);
      return false;
    }
    const last = loadLast();
    const hits = store.project.hits.filter((h) => hitIds.includes(h.id));
    const fromHit = mode === 'edit' ? hits.find((h) => h.trigger)?.trigger : null;
    const t = cleanTrigger(fromHit || last.trigger || DEFAULT_TRIGGER);
    state = { mode, layerIds, hitIds };
    $('vt-source').innerHTML = srcs.map((s) => `<option value="${s.id}">${s.label}</option>`).join('');
    $('vt-source').value = srcs.some((s) => s.id === t.source) ? t.source : srcs[0].id;
    $('vt-sens').value = t.sensitivity;
    $('vt-smooth').value = t.smoothing;
    $('vt-contrast').value = t.contrast;
    $('vt-add-rows').hidden = mode !== 'add';
    $('vt-remove').hidden = !(mode === 'edit' && hits.some((h) => h.trigger));
    $('vt-apply').textContent = mode === 'add' ? 'Add' : 'Apply';
    if (mode === 'add') {
      const list = ranges();
      $('vt-range').innerHTML = list.map((r) => `<option value="${r.id}">${r.label}</option>`).join('');
      const here = sectionAt(time);
      $('vt-range').value = hasRanges() ? 'selection' : here ? `section:${here.section.id}` : 'song';
      $('vt-fadein').value = last.fadeIn ?? 0;
      $('vt-fadeout').value = last.fadeOut ?? 6;
      $('vt-replace').checked = false;
      $('vt-sub').textContent = layerIds.length > 1 ? `${layerIds.length} layers` : store.layer(layerIds[0])?.name || '';
    } else {
      $('vt-sub').textContent = hits.length === 1 ? 'Selected hit' : 'Selected hits';
    }
    panel.hidden = false;
    update();
    return true;
  }

  function close() {
    state = null;
    panel.hidden = true;
  }

  const trigger = () => cleanTrigger({ source: $('vt-source').value, sensitivity: $('vt-sens').value, smoothing: $('vt-smooth').value, contrast: $('vt-contrast').value });
  const pickedRange = () => ranges().find((r) => r.id === $('vt-range').value) || null;

  // The note at the bottom.
  // The starting settings (what Reset goes back to).
  const START = { ...DEFAULT_TRIGGER, fadeIn: 0, fadeOut: 6 };
  const current = () => ({ source: $('vt-source').value, sensitivity: $('vt-sens').value, smoothing: $('vt-smooth').value, contrast: $('vt-contrast').value, fadeIn: Number($('vt-fadein').value), fadeOut: Number($('vt-fadeout').value) });
  $('vt-reset').addEventListener('click', () => {
    if ([...$('vt-source').options].some((o) => o.value === START.source)) $('vt-source').value = START.source;
    $('vt-sens').value = START.sensitivity;
    $('vt-smooth').value = START.smoothing;
    $('vt-contrast').value = START.contrast;
    $('vt-fadein').value = START.fadeIn;
    $('vt-fadeout').value = START.fadeOut;
    update();
  });

  function update() {
    if (!state) return;
    // Reset shows once something differs from the starting settings.
    const now = current();
    $('vt-reset').hidden = Object.keys(START).every((k) => (state.mode === 'edit' && (k === 'fadeIn' || k === 'fadeOut')) || String(now[k]) === String(START[k]));
    const note = $('vt-note');
    note.classList.remove('warn');
    if (state.mode === 'edit') {
      note.textContent = '';
      return;
    }
    const r = pickedRange();
    const fps = store.project.settings.fps;
    if (!r) {
      note.textContent = 'No range available';
      $('vt-apply').disabled = true;
      return;
    }
    $('vt-apply').disabled = false;
    const ids = new Set(state.layerIds);
    const inside = store.project.hits.filter((h) => ids.has(h.layer) && Math.round(h.time * fps) > r.start && Math.round(h.time * fps) <= r.end).length;
    if (inside && !$('vt-replace').checked) {
      note.textContent = `${plural(inside, 'existing hit')} in range`;
      note.classList.add('warn');
    } else {
      note.textContent = `${((r.end - r.start + 1) / fps).toFixed(1)} s`;
    }
  }
  for (const id of ['vt-source', 'vt-sens', 'vt-smooth', 'vt-contrast', 'vt-range', 'vt-replace']) $(id).addEventListener('change', update);
  for (const id of ['vt-fadein', 'vt-fadeout']) $(id).addEventListener('input', update); // (Reset shows / hides)

  // ---------- Applying ----------

  $('vt-apply').addEventListener('click', () => {
    if (!state) return;
    const t = trigger();
    const label = sources().find((s) => s.id === t.source)?.name || 'the song';
    if (state.mode === 'add') {
      const r = pickedRange();
      if (!r) return;
      const fadeIn = Math.max(0, Math.round(Number($('vt-fadein').value) || 0));
      const fadeOut = Math.max(0, Math.round(Number($('vt-fadeout').value) || 0));
      const added = actions.addTriggerHits(state.layerIds, r.start, r.end, { fadeIn, fadeOut }, t, { replace: $('vt-replace').checked });
      if (!added.length) {
        status.show('Layers are locked', 'warn');
        return;
      }
      saveLast({ trigger: t, fadeIn, fadeOut });
      status.show(`Added ${plural(added.length, 'volume trigger')}`, 'ok', 3000);
    } else {
      const n = actions.setHitsTrigger(state.hitIds, t);
      saveLast({ ...loadLast(), trigger: t });
      status.show(`Volume trigger applied to ${plural(n, 'hit')}`, 'ok', 3000);
    }
    close();
  });
  $('vt-remove').addEventListener('click', () => {
    if (!state) return;
    const n = actions.setHitsTrigger(state.hitIds, null);
    status.show(`Removed volume trigger from ${plural(n, 'hit')}`, 'ok', 3000);
    close();
  });
  $('vt-cancel').addEventListener('click', close);
  $('vt-close').addEventListener('click', close);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state && !panel.contains(document.activeElement) && !document.querySelector('dialog[open]')) close();
  });

  return { open, close, isOpen: () => Boolean(state) };
}
