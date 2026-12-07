// transportBar.js — The bar along the top of the Timeline panel, left to right:
//   mute everything · go to start · play · timecode (with "bar 12.3 · beat 47/300" under it)
//   loop · metronome
//   Snap (one switch: dragged hits snap to the beat markers, and stick to where other
//   hits start)
//   marker spacing (1/4, 1/2, 1, 2/1…) · playback speed · Fit
// (Where the markers come from, the tempo etc. are in the Project panel's "Beats & mix"
// section: see beatsSection.js. "Snap selected hits to markers" is in the timeline's
// right-click menu.)

import { store } from '../state/store.js';
import * as actions from '../state/actions.js';
import { SPEEDS } from '../audio/engine.js';
import { formatTimecode } from '../util/time.js';
import { lowerIndex } from '../util/snap.js';
import { SPACINGS, spacingValue, spacingLabel, barBeat } from '../util/grid.js';
import { status } from './status.js';

const $ = (id) => document.getElementById(id);

// "click" or "beat", depending on where the markers come from.
const unitWord = (project) => (project.beatSource === 'tempo' ? 'beat' : 'click');

export function initTransportBar({ engine, timeline, onToggleLoop }) {
  const playBtn = $('btn-play');
  const muteAll = $('btn-mute-all');
  muteAll.addEventListener('click', () => toggleMuteAll(engine));
  // The master volume, right next to it (dragging it while muted turns the sound back on;
  // double-click: back to 100%).
  const masterVol = $('master-vol');
  masterVol.value = String(engine.masterVolume);
  masterVol.addEventListener('input', () => engine.setMasterVolume(Number(masterVol.value)));
  masterVol.addEventListener('dblclick', () => engine.setMasterVolume(1));
  const timecode = $('timecode');
  const clickPos = $('click-pos');

  playBtn.addEventListener('click', () => {
    if (!engine.hasAudio) status.show('No audio loaded', 'warn');
    else engine.toggle();
  });
  $('btn-start').addEventListener('click', () => engine.seek(0));
  $('btn-zoom-fit').addEventListener('click', () => timeline.zoomToFit());

  // ---------- Snap ----------
  const magnet = $('btn-magnet');
  magnet.addEventListener('click', () => toggleSnap());
  const metro = $('btn-metronome');
  metro.addEventListener('click', () => toggleMetronome());
  const loopBtn = $('btn-loop');
  loopBtn.addEventListener('click', () => onToggleLoop?.());

  // ---------- Marker spacing ----------
  const spacing = $('grid-density');
  spacing.addEventListener('change', () => {
    const [every, subdivide] = spacing.value.split(':').map(Number);
    actions.updateGrid({ every, subdivide });
  });

  // ---------- Speed ----------
  const speed = $('speed');
  speed.innerHTML = SPEEDS.map((s) => `<option value="${s}">${Math.round(s * 100)}%</option>`).join('');
  speed.addEventListener('change', () => engine.setRate(Number(speed.value)));

  function syncControls() {
    const p = store.project;
    const s = p.settings;

    // Spacing: the standard choices, plus the project's own if it's something else.
    const current = { every: s.grid.every, subdivide: s.grid.subdivide };
    const options = SPACINGS.some((g) => spacingValue(g) === spacingValue(current)) ? SPACINGS : [...SPACINGS, current];
    spacing.innerHTML = options.map((g) => `<option value="${spacingValue(g)}">${spacingLabel(g)}</option>`).join('');
    spacing.value = spacingValue(current);

    magnet.classList.toggle('on', s.magnet);
    magnet.title = 'Snap. Hold Shift while dragging to place freely.';
    const loop = s.loop || {};
    loopBtn.classList.toggle('on', Boolean(loop.on));
    loopBtn.title = 'Loop. Shift+drag in the ruler to set the range.';
    metro.classList.toggle('on', Boolean(s.metronome));
    metro.title = 'Metronome';
  }

  // ---------- Displays ----------
  function updateTransport() {
    playBtn.classList.toggle('playing', engine.playing);
    muteAll.classList.toggle('on', engine.masterMuted);
    muteAll.title = engine.masterMuted ? 'Unmute all' : 'Mute all';
    masterVol.parentElement.classList.toggle('muted', engine.masterMuted);
    if (document.activeElement !== masterVol) masterVol.value = String(engine.masterVolume);
    masterVol.title = `Volume ${Math.round(engine.masterVolume * 100)}%${engine.masterMuted ? ' (muted)' : ''}. Double-click to reset.`;
    speed.value = String(engine.rate);
    speed.parentElement.classList.toggle('slow', engine.rate !== 1);
  }

  let lastTc = '';
  let lastClick = '';
  // Called after every timeline redraw (≈60×/sec while playing), so keep it cheap.
  function updateTime() {
    const t = engine.currentTime();
    const tc = formatTimecode(t, store.project.settings.fps);
    if (tc !== lastTc) {
      timecode.textContent = tc;
      lastTc = tc;
    }
    const clicks = store.project.clicks;
    const unit = unitWord(store.project);
    // "bar 12.3" = bar 12, beat 3 (the last beat at or before the playhead).
    // A beat counts from the frame it falls in (beats usually fall between frames, and
    // hits go on the frame at or before the beat, so that frame already counts).
    const i = clicks.length ? lowerIndex(clicks, t + 1 / store.project.settings.fps - 1e-6) : -1;
    let c = `bar — · ${unit} —`;
    if (clicks.length) {
      const where = i < 0 ? '—' : (({ bar, beat }) => `${bar}.${beat}`)(barBeat(i, store.project.settings.grid));
      c = `bar ${where} · ${unit} ${i + 1}/${clicks.length}`;
    }
    if (c !== lastClick) {
      clickPos.textContent = c;
      lastClick = c;
    }
  }

  store.on((kind) => {
    if (['settings', 'project', 'clicks', 'media'].includes(kind)) syncControls();
  });

  syncControls();
  updateTransport();
  return { updateTime, updateTransport };
}

// The speaker button left of Play: silence everything at once.
export function toggleMuteAll(engine) {
  engine.setMasterMute(!engine.masterMuted);
  status.show(engine.masterMuted ? 'All audio muted' : 'All audio unmuted', 'info', 1500);
}

export function toggleMetronome() {
  const on = !store.project.settings.metronome;
  actions.updateSettings({ metronome: on });
  if (on && !store.project.clicks.length) status.show('No beat markers. Load a click track or song first.', 'warn');
  else status.show(on ? 'Metronome enabled' : 'Metronome disabled', 'info', 1500);
}

// Snap on / off: the beat markers and other hits' starts together (one setting, still
// called "magnet" in the project file).
export function toggleSnap() {
  const on = !store.project.settings.magnet;
  actions.updateSettings({ magnet: on });
  status.show(on ? 'Snapping enabled' : 'Snapping disabled', 'info', 1500);
}

export function snapSelectedWithMessage() {
  if (!actions.hasGrid()) {
    status.show('No beat markers. Load a click track or song first.', 'warn');
    return;
  }
  if (!store.selection.size) {
    status.show('No hits selected', 'warn');
    return;
  }
  const n = actions.snapSelected();
  status.show(`Snapped ${n} hit${n === 1 ? '' : 's'}`, 'ok');
}
