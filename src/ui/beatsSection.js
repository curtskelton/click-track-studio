// beatsSection.js — The "Beats & mix" section of the Project panel: where the beat
// markers come from, and the settings around them.
//   Markers   Click track – one marker per detected click
//             Song tempo  – evenly spaced markers from a BPM (found from the song, or
//                           typed in), for songs with no click track
//   Tempo     (song tempo only) the BPM, ½ / 2×, Find from song, Line up with playhead
//   Bars      the time signature (beats per bar: 4 = 4/4)
//   Bar 1     which beat bar 1 starts on (Playhead = the beat nearest the playhead);
//             spacings like 2/1 count from here too
// (Click detection and the volumes in the same section are handled in projectPanel.js.)

import { store } from '../state/store.js';
import * as actions from '../state/actions.js';
import * as audioFiles from '../audio/audioFiles.js';
import { status } from './status.js';

const $ = (id) => document.getElementById(id);
const bpmText = (bpm) => String(Math.round(bpm * 100) / 100);

export function initBeatsSection({ engine }) {
  const srcClicks = $('src-clicks');
  const srcTempo = $('src-tempo');
  const bpmInput = $('tempo-bpm');
  const start = $('grid-start');

  // Where the markers come from.
  // (Each change here is one undo step: actions.checkpoint before changing the beats.)
  srcClicks.addEventListener('click', () => {
    if (store.project.beatSource === 'clicks' || !audioFiles.media.clickBuffer) { audioFiles.useClickBeats(); return; }
    actions.checkpoint('Use the click track');
    audioFiles.useClickBeats();
  });
  srcTempo.addEventListener('click', () => {
    const p = store.project;
    if (p.beatSource === 'tempo') return;
    actions.checkpoint('Use the song tempo');
    if (p.tempo.bpm) audioFiles.setTempo(engine, {});
    else if (!audioFiles.detectSongTempo(engine)) sync(); // nothing to use yet
  });

  // Tempo controls.
  const setBpm = (bpm) => {
    if (!(bpm >= 20 && bpm <= 400)) {
      status.show('Tempo must be 20–400 BPM', 'warn');
      sync();
      return;
    }
    if (Math.round(bpm * 1000) / 1000 === store.project.tempo.bpm) return;
    actions.checkpoint('Change tempo');
    audioFiles.setTempo(engine, { bpm: Math.round(bpm * 1000) / 1000, confidence: null });
  };
  bpmInput.addEventListener('change', () => setBpm(Number(bpmInput.value)));
  $('bpm-half').addEventListener('click', () => store.project.tempo.bpm && setBpm(store.project.tempo.bpm / 2));
  $('bpm-double').addEventListener('click', () => store.project.tempo.bpm && setBpm(store.project.tempo.bpm * 2));
  $('btn-tempo-detect').addEventListener('click', () => {
    actions.checkpoint('Find tempo from song');
    audioFiles.detectSongTempo(engine);
  });
  $('btn-tempo-playhead').addEventListener('click', () => {
    if (!store.project.tempo.bpm) {
      status.show('No tempo set', 'warn');
      return;
    }
    actions.checkpoint('Line up beats with playhead');
    audioFiles.setTempo(engine, { firstBeat: engine.position });
    status.show('Beat markers aligned to playhead', 'ok');
  });

  start.addEventListener('change', () => actions.updateGrid({ startAt: Math.max(1, Math.round(Number(start.value)) || 1) }));
  const perBar = $('beats-per-bar');
  perBar.addEventListener('change', () => actions.updateGrid({ beatsPerBar: Number(perBar.value) || 4 }));
  // Bar 1 on the beat nearest the playhead.
  $('btn-bar-here').addEventListener('click', () => {
    const clicks = store.project.clicks;
    if (!clicks.length) {
      status.show('No beat markers', 'warn');
      return;
    }
    const t = engine.position;
    let best = 0;
    for (let i = 1; i < clicks.length; i++) if (Math.abs(clicks[i] - t) < Math.abs(clicks[best] - t)) best = i;
    actions.updateGrid({ startAt: best + 1 });
    status.show(`Bar 1 set to ${store.project.beatSource === 'tempo' ? 'beat' : 'click'} ${best + 1}`, 'ok');
  });

  function tempoNote(p) {
    if (!p.tempo.bpm) return 'Detect or enter a tempo';
    if (p.tempo.confidence == null) return '';
    return p.tempo.confidence >= 3 ? 'Detected from song' : 'Low confidence. Check the tempo.';
  }

  function sync() {
    const p = store.project;
    const tempoMode = p.beatSource === 'tempo';
    const realClicks = audioFiles.hasClick(p);
    srcClicks.classList.toggle('on', !tempoMode);
    srcTempo.classList.toggle('on', tempoMode);
    srcClicks.disabled = !realClicks && tempoMode;
    srcClicks.title = realClicks
      ? 'One marker per detected click'
      : 'Requires a click track';
    $('tempo-box').hidden = !tempoMode;
    if (document.activeElement !== bpmInput) bpmInput.value = p.tempo.bpm ? bpmText(p.tempo.bpm) : '';
    $('tempo-note').textContent = tempoNote(p);
    $('grid-start-unit').textContent = `${tempoMode ? 'beat' : 'click'} #`;
    start.value = p.settings.grid.startAt;
    perBar.value = String(p.settings.grid.beatsPerBar || 4);
  }

  store.on((kind) => {
    if (['settings', 'project', 'clicks', 'media'].includes(kind)) sync();
  });
  sync();
}
