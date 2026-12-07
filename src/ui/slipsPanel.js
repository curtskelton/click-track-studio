// slipsPanel.js — Slips: beats where the music's drum hit lands in a different frame than
// the beat marker says. Finding them moves those markers onto the drum hits (to where each
// hit starts), so hits placed on beats start on the right frame. On the timeline a slipped
// beat is a green line, its old place a faint orange one, with a green ghost trail between.
//
//   Right-click the Beats row (or the View menu):
//     Find slips   → finds slips with your last settings (when none are found yet)
//     Show / Hide slips → shows / hides the green marking. The beats stay fitted either
//                         way, so hits keep snapping to the corrected beats.
//     Slip settings… (this panel), Reset slips.
//
// The panel: what to listen to (a drum stem is best), sensitivity, how far a beat may move,
// the smallest slip worth marking (in frames: a drum that's early but still inside the
// same frame changes nothing for your hits, so it isn't a slip), and whether hits on a
// moved beat go with it. While it's open, bright green lines preview the slips.
// The maths is in util/beatFit.js; the fitted beats are kept by state/fittedBeats.js.

import { store, changed } from '../state/store.js';
import * as actions from '../state/actions.js';
import { listenSources } from '../audio/stems.js';
import { onsetStrength, monoOf } from '../util/onsets.js';
import { fitBeats } from '../util/beatFit.js';
import { baseClicks, setFit, resetFit, fittedCount } from '../state/fittedBeats.js';
import { floorToFrame } from '../util/time.js';
import { showContextMenu } from './contextMenu.js';
import { status } from './status.js';
import { makeFloating } from './floatPanel.js';

const $ = (id) => document.getElementById(id);
const REMEMBER_KEY = 'cts.fitBeats';
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function initSlipsPanel({ engine, timeline }) {
  const panel = $('fit-panel');
  const el = { source: $('fit-source'), sens: $('fit-sens'), max: $('fit-max'), minFrames: $('fit-minframes'), hits: $('fit-hits') };
  let state = null; // the panel's settings while it's open
  let result = { moves: {} };
  const strengthCache = new Map(); // source id → [low, mid] loudness rises (slow to work out)
  store.on((kind) => { if (kind === 'media' || kind === 'project') strengthCache.clear(); });

  const remembered = () => { try { return JSON.parse(localStorage.getItem(REMEMBER_KEY) || '{}') || {}; } catch { return {}; } };

  // The settings to use: your last ones, listening to a drum stem if there is one.
  function startingSettings() {
    const list = listenSources(engine);
    if (!list.length) return null;
    const last = remembered();
    const drums = list.find((s) => /drum|kick|perc|beat/i.test(s.name));
    const source = (drums || list.find((s) => s.name === last.sourceName) || list.find((s) => s.id === 'song') || list[0]).id;
    return { source, sensitivity: last.sensitivity ?? 50, maxMs: last.maxMs ?? 60, minFrames: last.minFrames ?? 1, moveHits: last.moveHits ?? true };
  }
  function remember(s) {
    const sourceName = listenSources(engine).find((x) => x.id === s.source)?.name;
    try { localStorage.setItem(REMEMBER_KEY, JSON.stringify({ sourceName, sensitivity: s.sensitivity, maxMs: s.maxMs, minFrames: s.minFrames, moveHits: s.moveHits })); } catch { /* not important */ }
  }

  function strengthsFor(sourceId) {
    if (!strengthCache.has(sourceId)) {
      const src = listenSources(engine).find((s) => s.id === sourceId);
      if (!src) return null;
      const mono = monoOf(src.buffer);
      // Kick drums are in the low sounds, snares in the middle ones.
      strengthCache.set(sourceId, ['low', 'mid'].map((band) => onsetStrength(mono, src.buffer.sampleRate, band)));
    }
    return strengthCache.get(sourceId);
  }

  // The slips for some settings: { [beat index]: new time }. Only beats whose frame
  // changes by at least minFrames count (a drum early but in the same frame isn't a slip).
  function findSlips(s) {
    const strengths = strengthsFor(s.source);
    if (!strengths) return null;
    const fps = store.project.settings.fps;
    const base = baseClicks(); // the beat pattern itself (finding again replaces the old slips)
    const { moves } = fitBeats(base, strengths, { sensitivity: s.sensitivity / 100, maxShift: s.maxMs / 1000, minMove: 0.008 });
    const frame = (t) => Math.floor(t * fps + 1e-6);
    const slips = {};
    for (const [i, to] of Object.entries(moves)) {
      if (Math.abs(frame(to) - frame(base[i])) >= s.minFrames) slips[i] = to;
    }
    return slips;
  }

  // Use these slips: the beats move (and the hits on them, if wanted), as one undo step.
  function applySlips(slips, moveHits) {
    const p = store.project;
    const fps = p.settings.fps;
    const now = p.clicks.slice(); // where the markers are now (hits sit on these)
    let movedHits = 0;
    actions.checkpoint('Find slips');
    if (moveHits) {
      // Hits on a beat that moves (on its frame) go with it, to the new beat's frame.
      const base = baseClicks();
      const target = (i) => slips[i] ?? base[i];
      const shifts = new Map(); // frame a hit is on → frame it goes to
      now.forEach((t, i) => {
        const to = Math.round(floorToFrame(target(i), fps) * fps);
        for (const f of new Set([Math.floor(t * fps + 1e-6), Math.round(t * fps)])) if (f !== to) shifts.set(f, to);
      });
      const locked = new Set(p.layers.filter((l) => l.locked).map((l) => l.id));
      const going = p.hits.filter((h) => !locked.has(h.layer) && shifts.has(Math.round(h.time * fps)));
      if (going.length) {
        for (const h of going) h.time = shifts.get(Math.round(h.time * fps)) / fps;
        actions.removeStackedHits(new Set(going.map((h) => h.id)));
        actions.sortHits();
        changed('hits');
        movedHits = going.length;
      }
    }
    setFit(slips);
    if (p.settings.showSlips === false) actions.updateSettings({ showSlips: true });
    const n = fittedCount();
    status.show(n
      ? `Found ${plural(n, 'slip')}${movedHits ? ` · moved ${plural(movedHits, 'hit')}` : ''}`
      : 'No slips found', n ? 'ok' : 'info', 3000);
  }

  // ---------- Find / show / hide slips (Beats row menu, View menu) ----------

  function toggleSlips() {
    const p = store.project;
    if (fittedCount()) {
      const show = p.settings.showSlips === false;
      actions.updateSettings({ showSlips: show });
      status.show(show ? 'Slips shown' : 'Slips hidden', 'info', 1800);
      return;
    }
    // Nothing found yet: find them now, with your last settings.
    const s = startingSettings();
    if (!s) { status.show('No song loaded', 'warn'); return; }
    if (!p.clicks.length) { status.show('No beat markers', 'warn'); return; }
    status.show('Analyzing…', 'busy');
    setTimeout(() => {
      const slips = findSlips(s);
      if (!slips) return;
      if (!Object.keys(slips).length) {
        status.show('No slips found', 'info', 3000);
        return;
      }
      applySlips(slips, s.moveHits);
    }, 20);
  }

  // ---------- The panel ----------

  function open() {
    const s = startingSettings();
    if (!s) { status.show('No song loaded', 'warn'); return; }
    if (!store.project.clicks.length) { status.show('No beat markers', 'warn'); return; }
    state = s;
    el.source.innerHTML = listenSources(engine).map((x) => `<option value="${x.id}">${x.label.replace(/</g, '&lt;')}</option>`).join('');
    el.source.value = state.source;
    el.sens.value = state.sensitivity;
    $('fit-sens-val').textContent = `${state.sensitivity}%`;
    el.max.value = state.maxMs;
    el.minFrames.value = state.minFrames;
    el.hits.checked = state.moveHits;
    panel.hidden = false;
    update({ heavy: true });
  }

  function close() {
    state = null;
    panel.hidden = true;
    timeline.fitPreview = null;
    timeline.requestDraw();
  }

  // heavy: the audio has to be listened to first (takes a moment), so say so.
  function update({ heavy = false } = {}) {
    if (!state) return;
    if (heavy && !strengthCache.has(state.source)) {
      $('fit-count').textContent = 'Analyzing…';
      setTimeout(() => update(), 20);
      return;
    }
    const slips = findSlips(state);
    if (!slips) { close(); return; }
    result = { moves: slips };
    timeline.fitPreview = { moves: slips };
    timeline.requestDraw();

    const fps = store.project.settings.fps;
    const base = baseClicks();
    const frames = Object.entries(slips).map(([i, to]) => Math.floor(to * fps + 1e-6) - Math.floor(base[i] * fps + 1e-6));
    const n = frames.length;
    $('fit-count').textContent = `${plural(n, 'slip')}`;
    $('fit-apply').disabled = n === 0 && !fittedCount();
    const earlier = frames.filter((f) => f < 0).length;
    const before = fittedCount();
    let note = n
      ? `${earlier} early · ${n - earlier} late · max ${Math.max(...frames.map(Math.abs))} fr`
      : 'No slips found';
    if (before) note += ` · replaces ${plural(before, 'slip')}`;
    // The whole song has bass, synths and voices starting near the beats too.
    if (!state.source.startsWith('stem:')) note += ' Listening to the whole song: other instruments can fool it, so check the green lines (zoom in) before applying. A drum stem is far more exact.';
    $('fit-note').textContent = note;
  }

  el.source.addEventListener('change', () => { state.source = el.source.value; update({ heavy: true }); });
  el.sens.addEventListener('input', () => { state.sensitivity = Number(el.sens.value); $('fit-sens-val').textContent = `${state.sensitivity}%`; update(); });
  el.max.addEventListener('input', () => { const v = Number(el.max.value); if (v >= 10) { state.maxMs = Math.min(200, v); update(); } });
  el.minFrames.addEventListener('input', () => { const v = Math.round(Number(el.minFrames.value)); if (v >= 1) { state.minFrames = Math.min(5, v); update(); } });
  el.hits.addEventListener('change', () => { state.moveHits = el.hits.checked; });

  $('fit-close').addEventListener('click', close);
  $('fit-cancel').addEventListener('click', close);
  $('fit-apply').addEventListener('click', () => {
    if (!state) return;
    remember(state);
    applySlips(result.moves, state.moveHits);
    close();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state && !panel.contains(document.activeElement) && !document.querySelector('dialog[open]')) close();
  });
  store.on((kind) => {
    if (!state) return;
    if (kind === 'project') close();
    else if (kind === 'clicks' || kind === 'media') update({ heavy: kind === 'media' });
  });

  // Drag it by its title bar, anywhere in the window (see floatPanel.js).
  makeFloating(panel, $('fit-head'));

  // ---------- Right-click the Beats row ----------
  function showBeatsMenu(x, y) {
    const n = fittedCount();
    const shown = store.project.settings.showSlips !== false;
    showContextMenu(x, y, [
      n
        ? { label: shown ? 'Hide Slips' : 'Show Slips', onClick: toggleSlips }
        : { label: 'Find Slips', title: 'Find beats offset from the drum hits', onClick: toggleSlips },
      { label: 'Slip Settings…', onClick: open },
      {
        label: 'Reset Slips',
        disabled: !n,
        title: 'Restore the original beat positions',
        onClick: () => {
          actions.checkpoint('Reset slips');
          const k = resetFit();
          status.show(`Reset ${plural(k, 'beat')}`, 'info', 2500);
        },
      },
    ]);
  }

  return { open, close, toggleSlips, showBeatsMenu, isOpen: () => Boolean(state), slipsShown: () => fittedCount() > 0 && store.project.settings.showSlips !== false };
}
