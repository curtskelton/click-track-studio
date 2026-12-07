// effectsPopup.js — The small Effects window, for a LAYER (right-click its fx switch next
// to the eye / S / lock, or click it when it has no effects yet) or for some HITS,
// their own CLIP EFFECTS (right-click a hit → Clip Effects…). It floats over the app
// (drag it by its title) and stays open while you work; ✕ or Esc closes it.
//
// All the settings in one plain list:
//   Temperature · Tint · Exposure · Contrast · Saturation · Hue · Recolor (+ its two colors)
// The Viewer changes as you drag. Double-click a slider to reset just that one. The fx
// button at the top turns them all off and on, to compare; ↺ resets them all.
//   • For a layer, the fx button is the same as the fx switch on the layer: it turns off
//     the layer's effects AND its hits' clip effects (one click to see the original).
//   • For hits, it turns off just their clip effects. Clip effects go ON TOP of the
//     layer's (like an effect on a clip in Premiere). While the window shows clip
//     effects, clicking another hit switches it to that hit, like Premiere's Effect
//     Controls.
//
// It's a PREVIEW: nothing is baked into your pictures. What to add after export, in order,
// with the numbers to type in, is written into each nest's "CTS look" marker by the export.
// (Underneath, the settings belong to Premiere effects: see util/effects.js.)

import { store } from '../state/store.js';
import * as actions from '../state/actions.js';
import { EFFECTS, defaultEffects, hasActiveEffects, hasChangedEffects, kelvinFromTemp, tempFromKelvin, KELVIN_RANGE } from '../util/effects.js';
import { nestName } from '../export/xmeml.js';
import { makeFloating, placeUnder } from './floatPanel.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// What each setting does (shown when you point at it).
const TIPS = {
  'lumetri.temperature': 'Color temperature in Kelvin (6500 K = daylight)',
  'lumetri.tint': 'Magenta (+) / green (−)',
  'lumetri.exposure': 'Exposure in stops',
  'lumetri.contrast': 'Contrast around middle grey',
  'lumetri.saturation': '100 = unchanged, 0 = black and white',
  'lumetri.hue': 'Rotates all hues',
  'tint.amount': 'Recolor amount',
  'tint.black': 'Color for darks',
  'tint.white': 'Color for lights',
};

export function initEffectsPopup() {
  const panel = $('fx-panel');
  const body = $('fx-body');
  const title = $('fx-title');
  const target = $('fx-target');
  const bypass = $('fx-bypass');
  const resetAll = $('fx-reset-all');
  makeFloating(panel, $('fx-head'));

  let kind = 'layer'; // 'layer': a layer's effects · 'clip': some hits' clip effects
  let ids = [];       // the layers (or hits) it's working on

  // ---------- The rows (built once): every setting, in one list ----------
  const rows = []; // { effect, p, row, range, number, color }
  let html = '';
  for (const e of EFFECTS) {
    if (e.id === 'tint') html += '<div class="fx-divider"></div>';
    // (Recolor's amount first, then its two colors.)
    const params = e.id === 'tint' ? [...e.params.filter((p) => !p.color), ...e.params.filter((p) => p.color)] : e.params;
    for (const p of params) {
      const key = `${e.id}.${p.id}`;
      const label = p.ui || p.label;
      if (p.color) {
        html += `<div class="fx-row" data-key="${key}" title="${esc(TIPS[key] || label)} (double-click the name to reset)">
          <span>${esc(label)}</span><input type="color" value="${p.def}"><span></span></div>`;
      } else if (p.kelvin) {
        // Temperature: the slider is Lumetri's −100…100 (right = warmer), the box the
        // light's color in Kelvin (util/effects.js: kelvinFromTemp).
        html += `<div class="fx-row kelvin" data-key="${key}" title="${esc(TIPS[key] || label)}. Double-click the slider to reset it to 6500 K">
          <span>${esc(label)}</span>
          <input type="range" min="${p.min}" max="${p.max}" step="${p.step}" value="${p.def}">
          <span class="with-k"><input type="number" min="${KELVIN_RANGE[0]}" max="${KELVIN_RANGE[1]}" step="50" value="6500"><em>K</em></span>
        </div>`;
      } else {
        html += `<div class="fx-row" data-key="${key}" title="${esc(TIPS[key] || label)}. Double-click the slider to reset it to ${p.def}">
          <span>${esc(label)}</span>
          <input type="range" min="${p.min}" max="${p.max}" step="${p.step}" value="${p.def}">
          <input type="number" min="${p.min}" max="${p.max}" step="${p.step}" value="${p.def}">
        </div>`;
      }
    }
  }
  body.innerHTML = html;
  for (const e of EFFECTS) {
    for (const p of e.params) {
      const row = body.querySelector(`.fx-row[data-key="${e.id}.${p.id}"]`);
      rows.push({ effect: e.id, p, row, range: row.querySelector('input[type="range"]'), number: row.querySelector('input[type="number"]'), color: row.querySelector('input[type="color"]') });
    }
  }

  // ---------- What it's working on: layers, or hits ----------
  // The layers / hits that still exist (and, for hits, can have clip effects).
  const live = () => (kind === 'clip'
    ? actions.clipFxHits(ids).map((h) => h.id)
    : ids.filter((id) => store.layer(id)));
  const objects = () => {
    const list = live();
    if (kind === 'layer') return list.map((id) => store.layer(id));
    const want = new Set(list);
    return store.project.hits.filter((h) => want.has(h.id));
  };
  const first = () => objects()[0] || null;

  // ---------- Changing things (any change also switches that part on) ----------
  const set = (effect, patch, isLive) => {
    const list = live();
    if (!list.length) return;
    if (kind === 'clip') actions.setHitsEffect(list, effect, { ...patch, on: true }, { live: isLive });
    else actions.setLayersEffect(list, effect, { ...patch, on: true }, { live: isLive });
  };
  const endLive = () => actions.endLive();
  for (const r of rows) {
    const { effect, p } = r;
    if (p.color) {
      r.color.addEventListener('input', () => {
        // Picking a recolor color while Recolor is at 0% would show nothing: go to 100%.
        const amount = first()?.effects?.tint?.amount || 0;
        set(effect, { [p.id]: r.color.value, ...(amount === 0 ? { amount: 100 } : {}) }, true);
      });
      r.color.addEventListener('change', endLive);
      r.row.querySelector('span').addEventListener('dblclick', () => set(effect, { [p.id]: p.def }, false));
      continue;
    }
    const onInput = (input) => () => {
      const v = Number(input.value);
      if (Number.isFinite(v)) set(effect, { [p.id]: v }, true);
    };
    r.range.addEventListener('input', onInput(r.range));
    if (p.kelvin) {
      // The Kelvin box: used once you press Enter or leave it (while typing "4400", the
      // "4" on its way there would mean the warmest setting).
      r.number.addEventListener('change', () => {
        const k = Number(r.number.value);
        if (Number.isFinite(k) && r.number.value !== '') set(effect, { [p.id]: tempFromKelvin(k) }, true);
        r.number.value = kelvinFromTemp(first()?.effects?.[effect]?.[p.id] ?? p.def);
      });
    } else r.number.addEventListener('input', onInput(r.number));
    r.range.addEventListener('change', endLive);
    r.number.addEventListener('change', endLive);
    r.range.addEventListener('dblclick', () => set(effect, { [p.id]: p.def }, false));
  }
  bypass.addEventListener('click', () => {
    if (kind === 'clip') actions.setHitsEffectsBypass(live());
    else actions.setEffectsBypass(live());
  });
  resetAll.addEventListener('click', () => {
    if (kind === 'clip') actions.resetHitsEffects(live());
    else actions.resetLayersEffects(live());
  });
  $('fx-close').addEventListener('click', close);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden && !document.querySelector('dialog[open]')) close();
  });

  // ---------- Showing the current values ----------
  function render() {
    if (panel.hidden) return;
    const list = objects();
    const item = list[0];
    if (!item) {
      close();
      return;
    }
    const fx = item.effects || defaultEffects();
    const clip = kind === 'clip';
    const layer = clip ? store.layer(item.layer) : item;
    title.textContent = clip ? 'Clip Effects' : 'Effects';
    if (clip) {
      const layers = new Set(list.map((h) => h.layer));
      const where = layers.size === 1 ? ` on ${nestName(store.project, store.project.layers.indexOf(layer))}` : '';
      target.textContent = list.length === 1 ? layerLabel(layer) : `${list.length} hits${where}`;
    } else {
      target.textContent = list.length === 1 ? layer.name : `${list.length} layers`;
    }
    target.title = list.length > 1 ? `Editing ${list.length} ${clip ? 'hits' : 'layers'}. Values shown from the first.` : '';
    // The fx button: for a layer, its fx switch (its effects and its clips'); for hits,
    // just their clip effects.
    const any = clip ? list.some((h) => hasChangedEffects(h.effects)) : list.some((l) => actions.layerHasAnyEffects(l));
    const off = clip ? any && !list.some((h) => hasActiveEffects(h.effects)) : any && list.every((l) => l.fxOff);
    bypass.disabled = !any;
    bypass.classList.toggle('off', off);
    bypass.title = clip
      ? (off ? 'Clip effects off' : 'Bypass clip effects')
      : (off ? 'Effects off' : 'Bypass effects');
    resetAll.disabled = clip ? !list.some((h) => h.effects) : !list.some((l) => hasChangedEffects(l.effects));
    resetAll.title = clip ? 'Remove clip effects' : 'Reset all effects';
    for (const r of rows) {
      const v = fx[r.effect][r.p.id];
      r.row.classList.toggle('changed', v !== r.p.def);
      if (r.p.color) {
        if (document.activeElement !== r.color) r.color.value = v;
        continue;
      }
      r.range.value = v;
      if (document.activeElement !== r.number) r.number.value = r.p.kelvin ? kelvinFromTemp(v) : v;
    }
  }
  const layerLabel = (layer) => nestName(store.project, store.project.layers.indexOf(layer));

  // ---------- Opening and closing ----------

  // Open it for some layers (or, with { clip: true }, some hits' clip effects), near
  // (x, y) on screen (where you clicked).
  function open(targetIds, x, y, { clip = false } = {}) {
    kind = clip ? 'clip' : 'layer';
    ids = targetIds.slice();
    if (!live().length) return;
    const wasHidden = panel.hidden;
    panel.hidden = false;
    render();
    if (wasHidden && clip) {
      // For hits: above the hit you clicked (or below, if there's no room), so the lane
      // stays free and you can click other hits while it's open.
      const h = panel.getBoundingClientRect().height;
      const above = y - h - 100;
      placeUnder(panel, { left: x + 12, bottom: (above >= 8 ? above : y + 30) - 6 });
    } else if (wasHidden) placeUnder(panel, { left: x + 12, bottom: y - 40 });
  }
  function close() {
    panel.hidden = true;
    ids = [];
  }

  store.on((what) => {
    // Showing clip effects: clicking other hits switches it to them (like Premiere's
    // Effect Controls). Nothing selected: it stays on the last ones.
    if (what === 'selection' && kind === 'clip' && !panel.hidden) {
      const picked = actions.clipFxHits([...store.selection]).map((h) => h.id);
      if (picked.length) ids = picked;
      render();
      return;
    }
    if (['effects', 'layers', 'project', 'undo', 'hits'].includes(what)) render();
  });

  return { open, close, isOpen: () => !panel.hidden, targets: () => live(), kind: () => kind };
}
