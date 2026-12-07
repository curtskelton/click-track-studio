// onsets.js — Finds the moments a sound starts ("onsets"): every kick, snare hit, hi-hat,
// pluck… in an audio file. Used by "Add hits from audio…" to lay hits down on the beats
// of a drum stem, say.
//
// How it works, step by step:
//   1. Filter: keep only the part of the sound you're after. "Low" keeps the deep sounds
//      (kick drum, bass), "Mid" the middle (snare, voices), "High" the bright ones
//      (hi-hats, cymbals). New concept — a "biquad" filter: a tiny formula applied to
//      every sample that lets some pitches through and quietens the rest.
//   2. Loudness: measure how loud it is every 5 ms (in decibels).
//   3. Rises: a sound starting = a sudden jump in loudness. We measure how much louder
//      each moment is than 15 ms before it.
//   4. Pick: the biggest jumps, standing out from the rest by an amount set by the
//      sensitivity, and at least `minGap` apart. A sound must also be nearly as loud as
//      the loudest sound around it (within a second): that keeps the quiet hi-hat that
//      leaks into "Low" out, while a quiet intro still counts (it's compared with itself).
//
// This file has no browser-specific code, so it can be tested on its own with Node.

export const BANDS = [
  { id: 'all', label: 'Everything' },
  { id: 'low', label: 'Low (kick, bass)' },
  { id: 'mid', label: 'Mid (snare, voice)' },
  { id: 'high', label: 'High (hats, cymbals)' },
];

const HOP_SEC = 0.005; // one loudness reading every 5 ms
export const RISE_HOPS = 3; // compare with 15 ms earlier

// A biquad filter (from the well-known "Audio EQ Cookbook"). type: lowpass / highpass /
// bandpass; f = the cut-off (or centre) pitch in Hz.
function biquad(samples, sampleRate, type, f, q = 0.707) {
  const w = (2 * Math.PI * f) / sampleRate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === 'lowpass') { b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2; }
  else if (type === 'highpass') { b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2; }
  else { b0 = alpha; b1 = 0; b2 = -alpha; } // bandpass
  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  const out = new Float32Array(samples.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    out[i] = y;
    x2 = x1; x1 = x;
    y2 = y1; y1 = y;
  }
  return out;
}

function filterBand(samples, sampleRate, band) {
  if (band === 'low') return biquad(biquad(samples, sampleRate, 'lowpass', 160), sampleRate, 'lowpass', 160);
  if (band === 'mid') return biquad(samples, sampleRate, 'bandpass', 1800, 0.6);
  if (band === 'high') return biquad(biquad(samples, sampleRate, 'highpass', 7000), sampleRate, 'highpass', 7000);
  return biquad(samples, sampleRate, 'highpass', 30); // everything (minus rumble)
}

// Steps 1–3. samples: mono audio; returns { rise, level, hop } where rise[n] and
// level[n] describe the moment n × hop seconds in.
export function onsetStrength(samples, sampleRate, band = 'all') {
  const x = filterBand(samples, sampleRate, band);
  const hopLen = Math.max(1, Math.round(sampleRate * HOP_SEC));
  const n = Math.floor(x.length / hopLen);
  const level = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    let sum = 0;
    for (let i = k * hopLen, end = i + hopLen; i < end; i++) sum += x[i] * x[i];
    level[k] = 10 * Math.log10(sum / hopLen + 1e-12);
  }
  const rise = new Float32Array(n);
  for (let k = RISE_HOPS; k < n; k++) rise[k] = Math.max(0, level[k] - level[k - RISE_HOPS]);
  return { rise, level, hop: hopLen / sampleRate };
}

// Step 4. sensitivity: 0 (only the strongest hits) … 1 (every little sound).
// minGap: seconds. from / to: only look between these times. Returns onset times (s).
export function pickOnsets({ rise, level, hop }, { sensitivity = 0.5, minGap = 0.1, from = 0, to = Infinity } = {}) {
  const n = rise.length;
  const k0 = Math.max(RISE_HOPS, Math.floor(from / hop));
  const k1 = Math.min(n - 1, Math.ceil(to / hop));
  if (k1 <= k0) return [];
  // How much a jump must stand out: the typical jump plus some spread, less as the
  // sensitivity goes up.
  let sum = 0, sum2 = 0;
  for (let k = k0; k <= k1; k++) {
    sum += rise[k];
    sum2 += rise[k] * rise[k];
  }
  const count = k1 - k0 + 1;
  const mean = sum / count;
  const sd = Math.sqrt(Math.max(0, sum2 / count - mean * mean));
  const threshold = mean + (3.2 - 2.8 * sensitivity) * sd;
  const below = 12 + 24 * sensitivity; // how much quieter than the loudest nearby sound is still OK
  const around = Math.round(1 / hop);  // "nearby" = within a second
  const after = Math.round(0.03 / hop); // a sound's loudness = its peak in the 30 ms after it starts
  const gap = Math.max(1, Math.round(minGap / hop));
  const near = Math.max(1, Math.round(0.03 / hop)); // a jump must be the biggest within 30 ms

  const picks = [];
  for (let k = k0; k <= k1; k++) {
    const r = rise[k];
    if (r < threshold || r < 3) continue;
    let peak = -Infinity;
    for (let j = k; j <= Math.min(n - 1, k + after); j++) if (level[j] > peak) peak = level[j];
    let loudest = -Infinity;
    for (let j = Math.max(0, k - around); j <= Math.min(n - 1, k + around); j++) if (level[j] > loudest) loudest = level[j];
    if (peak < loudest - below) continue;
    let biggest = true;
    for (let j = Math.max(k0, k - near); j <= Math.min(k1, k + near); j++) {
      if (rise[j] > r || (rise[j] === r && j < k)) { biggest = false; break; }
    }
    if (!biggest) continue;
    const prev = picks[picks.length - 1];
    if (prev && k - prev.k < gap) {
      if (r > prev.r) picks[picks.length - 1] = { k, r }; // keep the stronger of two close ones
      continue;
    }
    picks.push({ k, r });
  }
  // The sound starts a little before its loudness has finished jumping.
  return picks.map((p) => Math.max(0, (p.k - RISE_HOPS + 1) * hop));
}

// A mono copy of an AudioBuffer-like object { numberOfChannels, getChannelData }.
export function monoOf(buffer) {
  const ch = buffer.numberOfChannels;
  if (ch === 1) return buffer.getChannelData(0);
  const out = new Float32Array(buffer.length);
  for (let c = 0; c < ch; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += d[i] / ch;
  }
  return out;
}
