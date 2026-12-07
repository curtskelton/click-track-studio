// metronome.js — The metronome: a short "tick" on every beat marker while playing,
// with a higher, louder "tock" on the first beat of each bar.
//
// How it works: instead of timing each tick live, we "print" all the ticks into one
// long, silent audio buffer, exactly at the beat times, and the engine plays that
// buffer alongside the song. Because all three (song, click track, metronome) start on
// the same sample, the ticks can never drift, at any playback speed or while looping.
// The buffer is rebuilt whenever the beats or the time signature change.

import { store } from '../state/store.js';
import { barBeat } from '../util/grid.js';

const RATE = 22050; // samples per second: plenty for a tick, and half the memory

// Turn the metronome on / off is just a setting (settings.metronome); this module keeps
// the engine's metronome buffer up to date while it's on.
export function initMetronome(engine) {
  let builtKey = '';
  let timer = 0;

  function rebuild() {
    const p = store.project;
    if (!p.settings.metronome) return; // built when first switched on
    const g = p.settings.grid;
    const length = Math.max(engine.duration, p.clicks.length ? p.clicks[p.clicks.length - 1] + 0.2 : 0);
    const key = `${p.clicks.length}|${p.clicks[0]}|${p.clicks[p.clicks.length - 1]}|${g.startAt}|${g.beatsPerBar}|${length.toFixed(3)}`;
    if (key === builtKey && engine.metroBuffer) return;
    builtKey = key;
    engine.setMetronome(p.clicks.length && length > 0 ? buildMetronome(engine, p.clicks, g, length) : null);
  }

  // Wait a moment after a change, so dragging a setting doesn't rebuild 50 times.
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(rebuild, 120);
  };
  store.on((kind) => {
    if (['clicks', 'settings', 'project', 'media'].includes(kind)) soon();
  });
  engine.on(() => {
    if (!engine.playing) return;
    // The song may have finished loading after the beats did: make sure the buffer is long enough.
    if (engine.metroBuffer && engine.metroBuffer.duration + 0.25 < engine.duration) soon();
  });
  soon();
}

// One mono buffer with a tick at every click time.
export function buildMetronome(engine, clicks, gridSettings, seconds) {
  engine.ensureContext();
  const buffer = engine.ctx.createBuffer(1, Math.ceil(seconds * RATE) + RATE, RATE);
  const data = buffer.getChannelData(0);
  const tick = makeTick(1320, 0.55);
  const tock = makeTick(1760, 0.9);
  clicks.forEach((t, i) => {
    const sound = barBeat(i, gridSettings).beat === 1 ? tock : tick;
    const start = Math.round(t * RATE);
    for (let k = 0; k < sound.length && start + k < data.length; k++) {
      if (start + k >= 0) data[start + k] += sound[k];
    }
  });
  return buffer;
}

// A short pitched blip that dies away fast (about 40 ms).
function makeTick(freq, level) {
  const n = Math.round(0.04 * RATE);
  const out = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const t = k / RATE;
    const attack = Math.min(1, t / 0.001); // 1 ms fade-in, so it doesn't pop
    out[k] = level * attack * Math.exp(-t / 0.011) * Math.sin(2 * Math.PI * freq * t);
  }
  return out;
}
