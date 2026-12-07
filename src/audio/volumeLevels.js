// volumeLevels.js — Volume triggers: a hit whose brightness follows how LOUD an audio file
// is (the song, or one of its stems) at that moment of the song. (+ Add → Volume Trigger,
// or right-click hits → Volume trigger…; the window is ui/volumeTriggerPanel.js.)
//
// A trigger is stored on its hit: hit.trigger = { source, sensitivity, smoothing, contrast }
//   source      – 'song' (its music side(s) only, never the click) or 'stem:<id>'
//   sensitivity – 'low' | 'medium' | 'high': how quiet a sound still shows
//   smoothing   – 'off' | 'light' | 'medium' | 'heavy': how slowly it dims after a loud
//                 moment (it brightens at once). Heavy also evens out the quick ups and
//                 downs, so it glows instead of flickering
//   contrast    – 'low' | 'medium' | 'high' | 'extra': how far apart the brightest and
//                 darkest moments are. Low: the dips only go down to 60% (it never gets
//                 dark), Medium: to 30%, High: right down to dark (the default, and how
//                 every trigger looked before 1.5), Extra: like High, with the in-between
//                 parts darker too (the level squared), so only the peaks shine
//
// The hit's opacity at song time t = its fades (as usual) × its layer's opacity × the
// level at t. The level is read at the SONG time, not from the hit's start, so you can
// slide the hit anywhere and it stays in sync with the music.
//
// How the level is worked out, once per audio file and setting (then reused):
//   1. how loud each frame of the song is (its RMS: the average strength of the sound)
//   2. in decibels, compared to the loud part of the file (the 99th percentile, so one
//      odd spike doesn't make everything else dim)
//   3. mapped to 0–1 over a range: Low sensitivity shows only the loudest 18 dB, Medium
//      30 dB, High 42 dB (quieter than that = dark)
//   4. smoothed: it rises at once and falls back over the smoothing time (Heavy: then
//      evened out over 0.4 s, looking both ways)
//   5. its contrast: lifted so the dips stay brighter (Low, Medium), or curved (Extra)
//
// New concept — decibels (dB): how our ears hear loudness. Every 6 dB quieter is half
// the strength; a sound 30 dB below the loudest part already sounds quiet.
//
// This file has no browser-specific code, so it can be tested on its own with Node.

export const SENSITIVITY = { low: 18, medium: 30, high: 42 }; // dB of range that shows
export const SMOOTHING = { off: 0, light: 80, medium: 200, heavy: 1000 }; // ms to fall back
// Seconds to even out over (Heavy only): see computeLevels. (Heavy was a 450 ms fall
// before 2026-11-22, which still flickered; measured on real stems this is about 5×
// calmer.)
export const EVEN_OUT = { off: 0, light: 0, medium: 0, heavy: 0.4 };
// floor: the darkest it gets (0–1); power: the curve (2 = in-between parts darker).
export const CONTRAST = { low: { floor: 0.6, power: 1 }, medium: { floor: 0.3, power: 1 }, high: { floor: 0, power: 1 }, extra: { floor: 0, power: 2 } };
export const DEFAULT_TRIGGER = { source: 'song', sensitivity: 'medium', smoothing: 'light', contrast: 'high' };

// A trigger as stored (unknown values put back to the defaults), or null.
export function cleanTrigger(t) {
  if (!t || typeof t !== 'object') return null;
  const source = typeof t.source === 'string' && (t.source === 'song' || /^stem:\d+$/.test(t.source)) ? t.source : 'song';
  return {
    source,
    sensitivity: SENSITIVITY[t.sensitivity] != null ? t.sensitivity : DEFAULT_TRIGGER.sensitivity,
    smoothing: SMOOTHING[t.smoothing] != null ? t.smoothing : DEFAULT_TRIGGER.smoothing,
    contrast: CONTRAST[t.contrast] != null ? t.contrast : DEFAULT_TRIGGER.contrast, // (older files: High, as before)
  };
}

// The level (0–1) of every frame. channels: the audio (Float32Array per channel to mix),
// rate: its sample rate, fps: frames per second (exact, 29.97…).
export function computeLevels(channels, rate, fps, { sensitivity = 'medium', smoothing = 'light', contrast = 'high' } = {}) {
  const len = channels.length ? channels[0].length : 0;
  const n = Math.max(0, Math.ceil((len / rate) * fps));
  const rms = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i / fps) * rate);
    const b = Math.min(len, Math.floor(((i + 1) / fps) * rate));
    let sum = 0;
    let count = 0;
    for (const ch of channels) {
      for (let s = a; s < b; s++) sum += ch[s] * ch[s];
      count += Math.max(0, b - a);
    }
    rms[i] = count ? Math.sqrt(sum / count) : 0;
  }
  // The loud part: the 99th percentile of the frames that make any sound.
  const sounding = Array.from(rms).filter((v) => v > 1e-6).sort((x, y) => x - y);
  const ref = sounding.length ? sounding[Math.min(sounding.length - 1, Math.floor(sounding.length * 0.99))] : 1;
  const range = SENSITIVITY[sensitivity] ?? SENSITIVITY.medium;
  const out = new Float32Array(n);
  const releaseFrames = ((SMOOTHING[smoothing] ?? 0) / 1000) * fps;
  const keep = releaseFrames > 0 ? Math.exp(-1 / releaseFrames) : 0; // how much is left after a frame
  const { floor, power } = CONTRAST[contrast] ?? CONTRAST.high;
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const db = 20 * Math.log10(Math.max(rms[i], 1e-9) / ref);
    const v = Math.min(1, Math.max(0, (db + range) / range));
    prev = Math.max(v, prev * keep); // up at once, down slowly
    out[i] = prev;
  }
  // Heavy also evens it out: each frame becomes the average of the frames around it
  // (half before, half after), so the quick ups and downs melt into a glow. It can look
  // ahead because the whole song is known, so the glow doesn't lag behind the music.
  const even = evenOut(out, Math.round((EVEN_OUT[smoothing] ?? 0) * fps));
  for (let i = 0; i < n; i++) even[i] = floor + (1 - floor) * (power === 1 ? even[i] : even[i] ** power); // (its contrast)
  return even;
}

// The average of the `w` frames around each frame (or the levels as they are if w < 2).
function evenOut(levels, w) {
  if (w < 2) return levels;
  const half = Math.floor(w / 2);
  const sums = new Float64Array(levels.length + 1); // running totals, for quick averages
  for (let i = 0; i < levels.length; i++) sums[i + 1] = sums[i] + levels[i];
  const out = new Float32Array(levels.length);
  for (let i = 0; i < levels.length; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(levels.length, i + half + 1);
    out[i] = (sums[b] - sums[a]) / (b - a);
  }
  return out;
}

// ---------- The levels the app uses (cached) ----------

// The app tells us where the audio is: (source) → { channels, rate, id } or null. (Set in
// app.js: the song's music side(s) from the engine, a stem from its loaded file.)
let audioFor = () => null;
export const setAudioSource = (fn) => { audioFor = fn; };

const cache = new Map(); // `${source}|${sensitivity}|${smoothing}|${contrast}|${fps}` → { id, levels }

// The level curve for a trigger, or null when its audio isn't loaded (then the hit
// shows at full, like a normal hit).
export function levelsFor(trigger, fps) {
  const t = cleanTrigger(trigger);
  if (!t) return null;
  const audio = audioFor(t.source);
  if (!audio) return null;
  const key = `${t.source}|${t.sensitivity}|${t.smoothing}|${t.contrast}|${fps}`;
  const have = cache.get(key);
  if (have && have.id === audio.id) return have.levels;
  const levels = computeLevels(audio.channels, audio.rate, fps, t);
  cache.set(key, { id: audio.id, levels });
  return levels;
}

// The level (0–1) at song time t (seconds) for a hit with this trigger. 1 if unknown.
export function levelAt(trigger, t, fps) {
  const levels = levelsFor(trigger, fps);
  if (!levels) return 1;
  const i = Math.floor(t * fps + 1e-6);
  return i >= 0 && i < levels.length ? levels[i] : 0;
}

// Forget everything (a song or stem was loaded, removed or changed).
export function forgetLevels() {
  cache.clear();
}
