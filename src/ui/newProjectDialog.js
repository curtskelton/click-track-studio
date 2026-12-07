// newProjectDialog.js — The "New project" window: frame rate, resolution and how many
// layers to start with. It appears when the app starts and on File → New Project.
// At start-up it's the start screen: the 3D logo (build/start-logo.png, drawn by
// tools/make-start-logo.js), the app's name and Take the Tour (ui/tour.js) over a dark
// gradient, New Project under them, and your recent projects on the right: the newest
// one is highlighted, so pressing Enter opens it.
//
// It uses the browser's built-in <dialog> element (see index.html): showModal() puts
// it on top and blocks the rest of the window until it's closed.

import { FPS_OPTIONS } from '../util/time.js';
import { basename, dirname } from '../util/path.js';
import { finIcon } from './fin.js';
import { getTour } from './tour.js';

const RESOLUTIONS = [
  ['1920x1080', '1920 × 1080  HD'],
  ['3840x2160', '3840 × 2160  4K UHD'],
  ['2560x1440', '2560 × 1440  QHD'],
  ['1280x720', '1280 × 720'],
  ['1080x1920', '1080 × 1920  Vertical'],
  ['1080x1350', '1080 × 1350  4:5'],
  ['1080x1080', '1080 × 1080  Square'],
  ['custom', 'Custom…'],
];

// The frame rate and resolution you chose last time are remembered in the browser's
// local storage. The number of layers always starts at DEFAULT_LAYERS.
const REMEMBER_KEY = 'cts.newProject';
const DEFAULT_LAYERS = 6;
const $ = (id) => document.getElementById(id);

function remembered() {
  try {
    return { fps: 30, width: 1920, height: 1080, ...JSON.parse(localStorage.getItem(REMEMBER_KEY) || '{}'), layerCount: DEFAULT_LAYERS };
  } catch {
    return { fps: 30, width: 1920, height: 1080, layerCount: DEFAULT_LAYERS };
  }
}

let filled = false;
function fillOptions() {
  if (filled) return;
  filled = true;
  $('np-fps').innerHTML = FPS_OPTIONS.map((f) => `<option value="${f}">${f} fps</option>`).join('');
  $('np-res').innerHTML = RESOLUTIONS.map(([v, label]) => `<option value="${v}">${label}</option>`).join('');
  $('np-res').addEventListener('change', () => {
    $('np-custom').hidden = $('np-res').value !== 'custom';
  });
  $('np-tour').insertAdjacentHTML('afterbegin', finIcon()); // (Fin, small)
}

const clampInt = (v, lo, hi, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

// The version under the name on the start screen: a test version is its tag, then the
// major version and its number ("Beta 2.1" for 2.0.0-beta.1, "Beta 2.2" for beta.2; user,
// 2026-12-06); a release is just the version ("2.0" for 2.0.0). Left out if it can't be read.
export function versionLabel(v) {
  const m = String(v || '').match(/^(\d+)\.(\d+)(?:\.(\d+))?(?:-([a-z]+)\.?(\d+)?)?/i);
  if (!m) return '';
  const base = `${m[1]}.${m[2]}${m[3] && m[3] !== '0' ? `.${m[3]}` : ''}`;
  if (!m[4]) return base;
  const tag = m[4].length <= 2 ? m[4].toUpperCase() : m[4][0].toUpperCase() + m[4].slice(1).toLowerCase(); // (Beta, Alpha; RC)
  const major = m[2] === '0' && (!m[3] || m[3] === '0') ? m[1] : base; // (2.0.0 → "2"; 2.1.0 → "2.1")
  return m[5] ? `${tag} ${major}.${m[5]}` : `${tag} ${base}`;
}

function showVersion() {
  try {
    window.api?.appVersion?.().then((v) => {
      const label = versionLabel(v);
      if (label) $('np-version').textContent = label;
    }).catch(() => { /* not important */ });
  } catch { /* not important */ }
}

// recent: project paths to offer (start-up only), newest first.
// Resolves to { fps, width, height, layerCount }, { action: 'open' | 'recover' },
// { action: 'openPath', path }, or null (cancelled).
export function askNewProject({ startup = false, canRecover = false, recent = [] } = {}) {
  fillOptions();
  const dlg = $('new-project-dialog');
  const last = remembered();
  $('np-fps').value = String(last.fps);
  const resKey = `${last.width}x${last.height}`;
  const known = RESOLUTIONS.some(([v]) => v === resKey);
  $('np-res').value = known ? resKey : 'custom';
  $('np-custom').hidden = known;
  $('np-width').value = last.width;
  $('np-height').value = last.height;
  $('np-layers').value = last.layerCount;
  $('np-cancel').hidden = startup;
  $('np-open').hidden = !startup;
  $('np-recover').hidden = !(startup && canRecover);
  // Start-up: the start screen (the logo, New Project on the left, Recent Projects on the
  // right with Open Project… / Recover Autosave under the list).
  dlg.classList.toggle('start', startup);
  $('np-brand').hidden = !startup;
  $('np-recent').hidden = !startup;
  $('np-recent-none').hidden = recent.length > 0;
  const home = startup ? $('np-recent-actions') : dlg.querySelector('.dialog-actions');
  home.prepend($('np-open'), $('np-recover'));
  if (startup) showVersion();
  const showRecent = startup && recent.length > 0;
  $('np-recent-list').innerHTML = showRecent
    ? recent.map((path, i) => `
        <button type="button" class="recent-item${i === 0 ? ' first' : ''}" data-path="${escapeHtml(path)}" title="${escapeHtml(path)}">
          <span class="recent-name">${escapeHtml(basename(path).replace(/\.(cts|clicktrack)$/i, ''))}</span>
          <span class="recent-dir">${escapeHtml(dirname(path))}</span>
        </button>`).join('')
    : '';

  return new Promise((resolve) => {
    const finish = (result) => {
      dlg.removeEventListener('pointerdown', onPress);
      dlg.removeEventListener('click', onClick);
      dlg.removeEventListener('cancel', onCancel);
      dlg.querySelector('form').removeEventListener('submit', onSubmit);
      dlg.close();
      resolve(result);
    };
    const create = () => {
      let width;
      let height;
      if ($('np-res').value === 'custom') {
        width = clampInt($('np-width').value, 16, 16384, 1920);
        height = clampInt($('np-height').value, 16, 16384, 1080);
      } else {
        [width, height] = $('np-res').value.split('x').map(Number);
      }
      const choice = {
        fps: Number($('np-fps').value),
        width,
        height,
        layerCount: clampInt($('np-layers').value, 0, 36, DEFAULT_LAYERS),
      };
      try { localStorage.setItem(REMEMBER_KEY, JSON.stringify(choice)); } catch { /* not important */ }
      finish(choice);
    };
    const onSubmit = (e) => {
      e.preventDefault();
      create();
    };
    // Outside the box (on the dimmed backdrop): the same as Esc. Only when the press
    // started outside too, so a drag out of a field doesn't count.
    const outside = (e) => {
      if (e.target !== dlg) return false;
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onPress = (e) => { pressedOutside = outside(e); };
    const onClick = (e) => {
      if (outside(e)) {
        if (pressedOutside) onCancel(e);
        return;
      }
      const item = e.target.closest('.recent-item');
      if (item) {
        finish({ action: 'openPath', path: item.dataset.path });
        return;
      }
      const id = e.target.closest('button')?.id;
      if (id === 'np-cancel') finish(null);
      if (id === 'np-open') finish({ action: 'open' });
      if (id === 'np-recover') finish({ action: 'recover' });
      // The tour opens on top; the start screen waits underneath.
      if (id === 'np-tour') getTour().open({ closed: () => $('np-tour').focus() });
    };
    // Esc, or a click outside the box: cancel (or, at start-up, just go with what's
    // selected).
    const onCancel = (e) => {
      e.preventDefault();
      if (startup) create();
      else finish(null);
    };
    dlg.addEventListener('pointerdown', onPress);
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('cancel', onCancel);
    dlg.querySelector('form').addEventListener('submit', onSubmit);
    dlg.showModal();
    // Enter opens the latest project if there is one, otherwise creates a new one.
    (dlg.querySelector('.recent-item.first') || $('np-create')).focus();
  });
}
