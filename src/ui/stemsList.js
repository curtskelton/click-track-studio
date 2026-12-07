// stemsList.js — The "Stems" rows in the Project panel's Audio section: add stem files,
// and for each one a volume slider, M (mute), S (solo) and ✕ (remove).
// (The same M / S buttons are on each stem's row in the timeline.) See audio/stems.js.

import { store } from '../state/store.js';
import * as actions from '../state/actions.js';
import { AUDIO_FILTERS } from '../audio/audioFiles.js';
import { addStems, removeStem, updateStem, toggleStem } from '../audio/stems.js';
import { escapeHtml } from '../util/escape.js';

const $ = (id) => document.getElementById(id);

export function initStemsList({ engine }) {
  const list = $('stem-list');

  $('btn-add-stems').addEventListener('click', async () => {
    const paths = await window.api.openFiles({ title: 'Add Stems', filters: AUDIO_FILTERS, multi: true });
    if (paths?.length) await addStems(engine, paths);
  });

  function render() {
    const stems = store.project.stems || [];
    $('btn-add-stems').querySelector('.file-name').textContent = 'Add stems…';
    list.innerHTML = stems.map((s) => `
      <div class="stem-row${s.missing ? ' missing' : ''}" data-id="${s.id}">
        <span class="stem-name" title="${escapeHtml(s.path)}${s.missing ? '\n(file not found)' : ''}">${escapeHtml(s.name)}</span>
        <input type="range" min="0" max="1" step="0.01" value="${s.volume}" title="${escapeHtml(s.name)} volume" data-stem="volume">
        <button class="ms-btn${s.muted ? ' on mute' : ''}" data-stem="muted" title="Mute">M</button>
        <button class="ms-btn${s.solo ? ' on solo' : ''}" data-stem="solo" title="Solo: hear just this (Ctrl+click: only this one)">S</button>
        <button class="link-btn remove-btn" data-stem="remove" title="Remove this stem">✕</button>
      </div>`).join('');
  }

  list.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-stem]');
    if (!b) return;
    const id = Number(b.closest('.stem-row').dataset.id);
    const what = b.dataset.stem;
    if (what === 'remove') removeStem(engine, id);
    else toggleStem(engine, id, what, { only: e.ctrlKey || e.metaKey });
  });
  // Volume: heard while dragging, saved when you let go. The whole drag is one undo step,
  // made when the drag starts (before the volume changes).
  let dragging = null; // id of the stem whose volume is being dragged
  list.addEventListener('input', (e) => {
    if (e.target.dataset.stem !== 'volume') return;
    const id = Number(e.target.closest('.stem-row').dataset.id);
    const s = store.project.stems.find((x) => x.id === id);
    if (!s) return;
    if (dragging !== id) { actions.checkpoint('Stem volume'); dragging = id; }
    s.volume = Number(e.target.value);
    engine.setStemMix(store.project.stems);
  });
  list.addEventListener('change', (e) => {
    if (e.target.dataset.stem !== 'volume') return;
    updateStem(engine, Number(e.target.closest('.stem-row').dataset.id), { volume: Number(e.target.value) }, { undo: dragging === null });
    dragging = null;
  });

  store.on((kind) => {
    if (kind === 'media' || kind === 'project') render();
  });
  render();
}
