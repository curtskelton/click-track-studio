// hitsPanel.js — Panel 3, HITS: design the hits you place, and save the ones you like.
//
// It works like Premiere's Effect Controls:
//   • Nothing selected on the timeline: it shows the NEXT HIT, the look every new hit
//     gets (a double-click, a constant beat…): its length, fade in and fade out
//     (in frames) and the shape of each fade. The preview at the top draws it.
//   • Hits selected: it shows THOSE hits, and changing a number changes all of them.
//     ("mixed" means they differ; type a number to give them all the same.)
//
// Presets: hit looks you saved and named ("Basic", "Long fade out"…), kept with this
// project. Click one to use it for the next hits (or, with hits selected, to give them
// that look). Double-click a name to rename it; right-click for more. The Constant beat
// tool can use them too.

import { store } from '../state/store.js';
import * as actions from '../state/actions.js';
import { hitLength, hitFadeIn, hitFadeOut, cleanDesign } from '../state/project.js';
import { envelopeAt } from '../util/envelope.js';
import { shapesFor, shapeLabel } from '../util/fadeShapes.js';
import { status } from './status.js';
import { showContextMenu } from './contextMenu.js';

const $ = (id) => document.getElementById(id);
const FIELDS = ['length', 'fadeIn', 'fadeOut'];
const SHAPES = ['fadeInShape', 'fadeOutShape'];

export function initHitsPanel() {
  const canvas = $('hit-preview');
  const g = canvas.getContext('2d');
  const inputs = { length: $('hd-length'), fadeIn: $('hd-fadeIn'), fadeOut: $('hd-fadeOut') };
  const shapeSelects = { fadeInShape: $('hd-fadeInShape'), fadeOutShape: $('hd-fadeOutShape') };
  const presetList = $('hit-presets');
  let renaming = null; // preset id whose name is being typed

  // The fade shape menus: Cross Dissolve, Bright Curve… (named for their side: see fadeShapes.js)
  for (const [key, sel] of Object.entries(shapeSelects)) {
    sel.innerHTML = shapesFor(key === 'fadeOutShape' ? 'out' : 'in').map((s) => `<option value="${s.id}" title="${escapeHtml(s.title)}">${escapeHtml(s.label)}</option>`).join('');
  }

  // ---------- What it's showing: the next hit, or the selected hits ----------

  const selectedHits = () => store.project.hits.filter((h) => store.selection.has(h.id));

  // The values to show: { length, fadeIn, fadeOut, fadeInShape, fadeOutShape }, with
  // null where selected hits differ ("mixed").
  function shownValues() {
    const picked = selectedHits();
    if (!picked.length) return cleanDesign(store.project.hitDesign);
    const looks = picked.map((h) => {
      const l = store.layer(h.layer);
      return { length: Math.round(hitLength(h, l)), fadeIn: Math.round(hitFadeIn(h, l)), fadeOut: Math.round(hitFadeOut(h, l)), fadeInShape: h.fadeInShape || null, fadeOutShape: h.fadeOutShape || null };
    });
    const out = {};
    for (const k of [...FIELDS, ...SHAPES]) out[k] = looks.every((x) => x[k] === looks[0][k]) ? looks[0][k] : undefined;
    out.first = looks[0];
    return out;
  }

  function render() {
    const picked = selectedHits();
    const v = shownValues();
    const editingHits = picked.length > 0;
    $('hits-mode').textContent = editingHits ? `${picked.length} selected` : '';
    $('section-hit').classList.toggle('editing-hits', editingHits);
    for (const k of FIELDS) {
      const input = inputs[k];
      if (document.activeElement === input) continue; // don't fight your typing
      input.value = v[k] === undefined ? '' : v[k];
      input.placeholder = v[k] === undefined ? 'mixed' : '';
    }
    for (const k of SHAPES) {
      const sel = shapeSelects[k];
      let mixed = sel.querySelector('option[value="mixed"]');
      if (v[k] === undefined) {
        if (!mixed) sel.insertAdjacentHTML('afterbegin', '<option value="mixed" disabled>mixed</option>');
        sel.value = 'mixed';
      } else {
        mixed?.remove();
        sel.value = v[k] || 'dissolve';
      }
    }
    $('hd-use-for-new').hidden = !editingHits;
    $('hd-save-preset').textContent = '+ Save Preset';
    $('hits-hint').textContent = editingHits ? 'Editing selected hits' : 'Settings for new hits';
    renderPresets(v.first || v);
    drawPreview(v.first || v); // with hits selected: the first one
  }

  // ---------- Editing ----------

  const clampInt = (value, min) => {
    const n = Math.round(Number(value));
    return Number.isFinite(n) ? Math.min(9999, Math.max(min, n)) : null;
  };

  function apply(patch, { live = false } = {}) {
    if (selectedHits().length) {
      actions.updateSelectedHits(patch, 'Edit hits', { live });
    } else {
      actions.setHitDesign(patch, { live });
    }
  }

  for (const k of FIELDS) {
    const input = inputs[k];
    // While dragging / typing: show it at once. On change: one undo step.
    input.addEventListener('input', () => {
      if (input.value.trim() === '') return;
      const n = clampInt(input.value, k === 'length' ? 1 : 0);
      if (n != null) apply({ [k]: n }, { live: true });
    });
    input.addEventListener('change', () => {
      const n = clampInt(input.value, k === 'length' ? 1 : 0);
      if (n != null) {
        apply({ [k]: n }, { live: true });
        actions.endLive();
      }
      render();
    });
  }
  for (const k of SHAPES) {
    shapeSelects[k].addEventListener('change', (e) => {
      const shape = e.target.value === 'dissolve' ? null : e.target.value;
      const fadeKey = k === 'fadeInShape' ? 'fadeIn' : 'fadeOut';
      const patch = { [k]: shape };
      // A special shape on a fade of 0 frames wouldn't show: give it a few frames.
      const v = shownValues();
      if (shape && !(v[fadeKey] > 0)) patch[fadeKey] = 4;
      apply(patch);
      render();
    });
  }

  $('hd-use-for-new').addEventListener('click', () => {
    const v = shownValues();
    actions.setHitDesign(v.first);
    status.show('Settings applied to new hits', 'ok', 2000);
  });

  // ---------- Presets ----------

  function renderPresets(current) {
    const presets = store.project.hitPresets;
    const editingHits = selectedHits().length > 0;
    if (!presets.length) {
      presetList.innerHTML = '<p class="hint">No presets</p>';
      return;
    }
    presetList.innerHTML = presets.map((pr) => {
      const on = !editingHits && actions.sameDesign(pr, current);
      const name = renaming === pr.id
        ? `<input class="preset-rename" data-id="${pr.id}" value="${escapeHtml(pr.name)}" spellcheck="false">`
        : `<span class="preset-name">${escapeHtml(pr.name)}</span>`;
      return `<button class="preset${on ? ' on' : ''}" data-id="${pr.id}" title="${escapeHtml(describe(pr))}${editingHits ? '\nClick: give the selected hits this look' : '\nClick: use it for the next hits'}\nDouble-click: rename · Right-click: more">
        ${name}<span class="preset-desc">${escapeHtml(shortDescribe(pr))}</span></button>`;
    }).join('');
    const box = presetList.querySelector('.preset-rename');
    if (box) {
      box.focus();
      box.select();
    }
  }

  presetList.addEventListener('click', (e) => {
    const btn = e.target.closest('.preset');
    if (!btn || e.target.closest('.preset-rename') || e.detail > 1) return;
    const preset = store.project.hitPresets.find((x) => x.id === Number(btn.dataset.id));
    if (!preset) return;
    if (selectedHits().length) {
      const n = actions.applyDesignToSelected(preset, `Apply "${preset.name}"`);
      status.show(`Applied "${preset.name}" to ${n} hit${n === 1 ? '' : 's'}`, 'ok', 2500);
    } else {
      actions.setHitDesign(preset);
      status.show(`New hits: "${preset.name}"`, 'ok', 2000);
    }
  });
  presetList.addEventListener('dblclick', (e) => {
    const btn = e.target.closest('.preset');
    if (btn) startRename(Number(btn.dataset.id));
  });
  presetList.addEventListener('contextmenu', (e) => {
    const btn = e.target.closest('.preset');
    if (!btn) return;
    e.preventDefault();
    const id = Number(btn.dataset.id);
    const preset = store.project.hitPresets.find((x) => x.id === id);
    const editingHits = selectedHits().length > 0;
    showContextMenu(e.clientX, e.clientY, [
      { label: editingHits ? 'Apply to Selected Hits' : 'Use for Next Hits', onClick: () => btn.click() },
      { label: 'Rename', onClick: () => startRename(id) },
      {
        label: editingHits ? 'Update From Selected Hit' : 'Update From Current Settings',
        onClick: () => { actions.updateHitPreset(id, shownValues().first || shownValues()); status.show(`Updated "${preset.name}"`, 'ok', 2000); },
      },
      'sep',
      { label: 'Delete Preset', onClick: () => actions.deleteHitPreset(id) },
    ]);
  });

  function startRename(id) {
    renaming = id;
    render();
  }
  presetList.addEventListener('keydown', (e) => {
    if (!e.target.classList.contains('preset-rename')) return;
    if (e.key === 'Enter') e.target.blur();
    if (e.key === 'Escape') { renaming = null; render(); }
    e.stopPropagation(); // typing a name mustn't play layers
  });
  presetList.addEventListener('focusout', (e) => {
    if (!e.target.classList.contains('preset-rename')) return;
    const id = Number(e.target.dataset.id);
    const name = e.target.value;
    renaming = null;
    actions.renameHitPreset(id, name);
    render();
  });

  $('hd-save-preset').addEventListener('click', () => {
    const v = shownValues();
    const look = v.first || v;
    const preset = actions.saveHitPreset(suggestName(look), look);
    status.show('Preset saved', 'ok', 2000);
    startRename(preset.id);
  });

  // A first guess at a name, from the look: "10f · fade out 4".
  function suggestName(look) {
    const base = shortDescribe(look);
    const names = new Set(store.project.hitPresets.map((x) => x.name));
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base} (${n})`;
    return name;
  }

  // ---------- The preview ----------

  function drawPreview(look) {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(120, canvas.clientWidth);
    const h = 74;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const d = cleanDesign(look);
    const len = d.length;
    const fps = store.project.settings.fps;
    // Frames fill the width (at most 22 px each), centered.
    const ppf = Math.min(22, (w - 24) / len);
    const x0 = (w - ppf * len) / 2;
    const top = 10;
    const bot = h - 20;
    const shapes = { in: d.fadeInShape, out: d.fadeOutShape, seed: 7 };
    // Frame ticks.
    g.fillStyle = '#2a2a2a';
    for (let f = 0; f <= len; f++) if (ppf >= 4 || f % 5 === 0) g.fillRect(Math.round(x0 + f * ppf), bot + 2, 1, 4);
    // The clip box and its opacity shape.
    g.fillStyle = 'rgba(255,255,255,0.07)';
    g.fillRect(x0, top, ppf * len, bot - top);
    const yOf = (v) => bot - (bot - top) * v;
    const pts = [];
    const sub = Math.max(1, Math.min(8, Math.floor(ppf / 2)));
    for (let f = 0; f <= len; f++) {
      if (f > 0) pts.push([f - 1e-6, envelopeAt(f - 1e-6, len, d.fadeIn, d.fadeOut, shapes)]);
      if (f < len) for (let j = 0; j < sub; j++) pts.push([f + j / sub, envelopeAt(f + j / sub, len, d.fadeIn, d.fadeOut, shapes)]);
    }
    pts.push([len, 0]);
    g.beginPath();
    g.moveTo(x0, bot);
    for (const [f, v] of pts) g.lineTo(x0 + f * ppf, yOf(v));
    g.closePath();
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.fill();
    // The line on top: white, special fade shapes included.
    g.lineWidth = 1.5;
    for (let i = 0; i < pts.length - 1; i++) {
      const [fa, va] = pts[i];
      const [fb, vb] = pts[i + 1];
      g.strokeStyle = 'rgba(255,255,255,0.9)';
      g.beginPath();
      g.moveTo(x0 + fa * ppf, yOf(va));
      g.lineTo(x0 + fb * ppf, yOf(vb));
      g.stroke();
    }
    g.lineWidth = 1;
    // The words underneath.
    g.fillStyle = '#8f8f8f';
    g.font = '10.5px "Segoe UI", system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(`${len} frame${len === 1 ? '' : 's'} · ${(len / fps).toFixed(2)} s`, w / 2, h - 4);
    g.textAlign = 'left';
  }
  new ResizeObserver(() => render()).observe(canvas);

  store.on((kind) => {
    if (['selection', 'hits', 'design', 'project', 'layers', 'undo', 'settings'].includes(kind)) render();
  });
  render();
  return { render };
}

// "10 frames, fade in 0, fade out 4 (Dark Curve)"
function describe(d) {
  const x = cleanDesign(d);
  const side = (n, shape, which) => `${n}${n && shape ? ` (${shapeLabel(shape, which)})` : ''}`;
  return `${x.length} frames, fade in ${side(x.fadeIn, x.fadeInShape, 'in')}, fade out ${side(x.fadeOut, x.fadeOutShape, 'out')}`;
}

// "10f · in 2 · out 4~" (~ = a special shape)
function shortDescribe(d) {
  const x = cleanDesign(d);
  const parts = [`${x.length}f`];
  if (x.fadeIn) parts.push(`in ${x.fadeIn}${x.fadeInShape ? '~' : ''}`);
  if (x.fadeOut) parts.push(`out ${x.fadeOut}${x.fadeOutShape ? '~' : ''}`);
  return parts.join(' · ');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
