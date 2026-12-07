// projectPanel.js — Panel 1, Project:
//   Audio     "Load song…" to start. Then:
//               Song  – the song file (✕ removes it)
//               Sides – for a stereo song file: what each side (ear) is, Music / Click /
//                       Off. E.g. music on the left and a click on the right, or music in
//                       one ear only (it then plays in both ears). ⇄ swaps them.
//               Click – add a separate click track file (optional; ✕ removes the click)
//   Beats & mix  where the beat markers come from and the tempo (see beatsSection.js),
//             click detection, and song / click volume
//   Sequence  frame rate, size, and the light pass video proxies (see proxyList.js)
// (Exporting to Premiere is in the Export menu at the top.)
// Each section folds away when you click its title (remembered for next time).
// The panel's header shows the project's name (with • when there are unsaved changes).

import { store } from '../state/store.js';
import { FIRST_TRACK_MIN } from '../state/project.js';
import * as actions from '../state/actions.js';
import * as audioFiles from '../audio/audioFiles.js';
import { estimateBpm } from '../audio/clickDetect.js';
import { FPS_OPTIONS } from '../util/time.js';
import { basename } from '../util/path.js';
import { versionLabel } from './newProjectDialog.js';

const $ = (id) => document.getElementById(id);

const ROLE_OPTIONS = audioFiles.SIDE_ROLES.map(([v, label]) => `<option value="${v}">${label}</option>`).join('');

// A new project starts tidy: every section folded except Sequence (the first thing to
// set up), Proxies included. Opening a project keeps the sections as you left them.
export function foldSectionsForNewProject() {
  for (const section of document.querySelectorAll('#panel-project details.section, #panel-project details.subsection')) {
    section.open = section.dataset.section === 'sequence'; // (the toggle event remembers it)
  }
}

export function initProjectPanel({ engine }) {
  // ---------- Sections: remember which ones are folded away ----------
  const SECTIONS_KEY = 'cts.sections';
  let folded = {};
  try { folded = JSON.parse(localStorage.getItem(SECTIONS_KEY) || '{}') || {}; } catch { /* use defaults */ }
  for (const section of document.querySelectorAll('#panel-project details.section, #panel-project details.subsection')) {
    const name = section.dataset.section;
    if (name in folded) section.open = !folded[name];
    section.addEventListener('toggle', () => {
      folded[name] = !section.open;
      try { localStorage.setItem(SECTIONS_KEY, JSON.stringify(folded)); } catch { /* not important */ }
    });
  }

  // ---------- Audio ----------

  async function pick(which) {
    const title = which === 'song' ? 'Load Song' : 'Add Click Track';
    const [path] = await window.api.openFiles({ title, filters: audioFiles.AUDIO_FILTERS });
    if (path) await load(which, path);
  }
  function load(which, path) {
    return which === 'song' ? audioFiles.loadSong(engine, path) : audioFiles.loadClickTrack(engine, path);
  }

  $('btn-load-song').addEventListener('click', () => pick('song'));
  $('btn-song').addEventListener('click', () => pick('song'));
  $('btn-click').addEventListener('click', () => pick('click'));
  $('btn-remove-song').addEventListener('click', () => audioFiles.removeSong(engine));
  $('btn-remove-click').addEventListener('click', () => audioFiles.removeClick(engine));
  $('btn-swap-sides').addEventListener('click', () => audioFiles.swapSides(engine));

  const sideLeft = $('side-left');
  const sideRight = $('side-right');
  sideLeft.innerHTML = ROLE_OPTIONS;
  sideRight.innerHTML = ROLE_OPTIONS;
  sideLeft.addEventListener('change', () => audioFiles.setSide(engine, 'left', sideLeft.value));
  sideRight.addEventListener('change', () => audioFiles.setSide(engine, 'right', sideRight.value));

  // Drag a file from Explorer / Finder onto the song or click box.
  for (const [id, which] of [['btn-load-song', 'song'], ['btn-song', 'song'], ['btn-click', 'click']]) {
    const el = $(id);
    el.addEventListener('dragover', (e) => {
      e.preventDefault();
      el.classList.add('drop');
    });
    el.addEventListener('dragleave', () => el.classList.remove('drop'));
    el.addEventListener('drop', async (e) => {
      e.preventDefault();
      el.classList.remove('drop');
      const file = e.dataTransfer.files[0];
      const path = file && window.api.pathForFile(file);
      if (path) await load(which, path);
    });
  }
  // Dropping a file anywhere else shouldn't make the window navigate to it.
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  $('btn-detect').addEventListener('click', () => {
    if (audioFiles.media.clickBuffer) actions.checkpoint('Detect clicks again');
    audioFiles.runClickDetection();
  });

  const threshold = $('detect-threshold');
  threshold.addEventListener('input', () => {
    $('detect-threshold-val').textContent = `${Math.round(threshold.value * 100)}%`;
  });
  threshold.addEventListener('change', () => {
    actions.updateClickDetect({ threshold: Number(threshold.value) });
    if (audioFiles.media.clickBuffer) audioFiles.runClickDetection();
  });
  $('detect-gap').addEventListener('change', (e) => {
    actions.updateClickDetect({ minGapMs: clampNumber(e.target.value, 10, 2000, 80) });
    if (audioFiles.media.clickBuffer) audioFiles.runClickDetection();
  });

  const volSong = $('vol-song');
  const volClick = $('vol-click');
  const volMetro = $('vol-metro');
  const volumes = () => ({ songVolume: Number(volSong.value), clickVolume: Number(volClick.value), metronomeVolume: Number(volMetro.value) });
  const liveVolumes = () => engine.setMix({ ...store.project.settings, ...volumes() });
  const saveVolumes = () => actions.updateSettings(volumes());
  for (const el of [volSong, volClick, volMetro]) {
    el.addEventListener('input', liveVolumes);
    el.addEventListener('change', saveVolumes);
  }

  function renderAudio() {
    const p = store.project;
    const loaded = Boolean(p.song || p.clickTrack);
    $('btn-load-song').hidden = loaded;
    $('audio-tracks').hidden = !loaded;

    // Song
    const songBtn = $('btn-song');
    $('song-name').textContent = p.song ? p.song.name : 'Load song…';
    songBtn.title = p.song ? p.song.path : 'Load song';
    songBtn.classList.toggle('empty', !p.song);
    songBtn.classList.toggle('missing', Boolean(p.song?.missing));
    $('btn-remove-song').hidden = !p.song;

    // Sides (stereo song files only)
    $('sides-row').hidden = !p.song?.sides;
    if (p.song?.sides) {
      sideLeft.value = p.song.sides.left;
      sideRight.value = p.song.sides.right;
    }

    // Click: a separate file, a side of the song, or nothing yet
    const clickBtn = $('btn-click');
    const fromSide = !p.clickTrack && audioFiles.hasClick(p);
    $('click-name').textContent = p.clickTrack
      ? p.clickTrack.name
      : fromSide ? `From ${audioFiles.clickSourceText(p)}` : 'Add click track…';
    clickBtn.title = p.clickTrack
      ? p.clickTrack.path
      : fromSide ? 'Click channel of the song' : 'Add click track';
    clickBtn.classList.toggle('empty', !audioFiles.hasClick(p));
    clickBtn.classList.toggle('missing', Boolean(p.clickTrack?.missing));
    $('btn-remove-click').hidden = !audioFiles.hasClick(p);

    $('click-info').textContent = beatsInfo(p);
    $('btn-detect').disabled = !audioFiles.hasClick(p);

    threshold.value = p.clickDetect.threshold;
    $('detect-threshold-val').textContent = `${Math.round(p.clickDetect.threshold * 100)}%`;
    $('detect-gap').value = p.clickDetect.minGapMs;
    volSong.value = p.settings.songVolume;
    volClick.value = p.settings.clickVolume;
    volMetro.value = p.settings.metronomeVolume ?? 0.6;
  }

  // The line under the tracks: what the beat markers are made of.
  function beatsInfo(p) {
    if (p.beatSource === 'tempo') {
      if (!p.song) return '';
      return p.tempo.bpm ? `Beat markers: ${audioFiles.tempoText(p.tempo)} (from song)` : 'Beat markers: no tempo';
    }
    const bpm = estimateBpm(p.clicks);
    if (p.clicks.length) return `Beat markers: ${p.clicks.length.toLocaleString()} clicks${bpm ? ` · ≈${bpm} BPM` : ''}`;
    return audioFiles.hasClick(p) ? 'No clicks detected. Lower the threshold.' : '';
  }

  // ---------- Sequence settings ----------

  const fpsSelect = $('seq-fps');
  fpsSelect.innerHTML = FPS_OPTIONS.map((f) => `<option value="${f}">${f} fps</option>`).join('');
  fpsSelect.addEventListener('change', () => actions.changeFps(Number(fpsSelect.value))); // moves hits onto the new frames
  $('seq-width').addEventListener('change', (e) => actions.updateSettings({ width: clampNumber(e.target.value, 16, 16384, 1920) }));
  $('seq-height').addEventListener('change', (e) => actions.updateSettings({ height: clampNumber(e.target.value, 16, 16384, 1080) }));
  // The bottom layer's track (every layer's L number = its Premiere video track).
  $('seq-first-track').addEventListener('change', (e) => actions.updateSettings({ firstTrack: clampNumber(e.target.value, FIRST_TRACK_MIN, 99, FIRST_TRACK_MIN) }));

  function renderSettings() {
    const s = store.project.settings;
    fpsSelect.value = String(s.fps);
    $('seq-width').value = s.width;
    $('seq-height').value = s.height;
    $('seq-first-track').value = s.firstTrack || FIRST_TRACK_MIN;
  }

  // ---------- Project name (panel header + window title) ----------

  // The window title ends with the version ("Beta 2.2"), read from package.json.
  let appLabel = '';
  window.api?.appVersion?.().then((v) => { appLabel = versionLabel(v); renderName(); }).catch(() => { /* not important */ });

  function renderName() {
    const name = store.projectPath ? basename(store.projectPath) : 'Untitled';
    $('project-name').textContent = `${name}${store.dirty ? ' •' : ''}`;
    $('project-name').title = store.projectPath || 'Unsaved';
    document.title = `${store.dirty ? '• ' : ''}${name} · Click Track Studio${appLabel ? ` ${appLabel}` : ''}`;
  }

  // ---------- Keep in sync with the project ----------

  store.on((kind) => {
    if (kind === 'project') {
      renderAudio();
      renderSettings();
      renderName();
    } else if (kind === 'media' || kind === 'clicks') {
      renderAudio();
    } else if (kind === 'settings') {
      renderAudio();
      renderSettings();
    } else if (kind === 'meta') {
      renderName();
    }
  });

  renderAudio();
  renderSettings();
  renderName();
}

function clampNumber(value, min, max, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
