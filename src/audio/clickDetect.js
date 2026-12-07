// clickDetect.js — Finds every click in a click-track recording ("onset detection").
//
// How it works, in plain English:
//   1. Chop the audio into tiny 2 ms slices and note the loudest sample in each
//      (the "envelope").
//   2. A click is a sudden jump in loudness, so for each slice measure how much
//      louder it is than the few slices just before it (the "rise").
//   3. Wherever the rise is big enough (threshold, relative to the biggest rise
//      in the file), we've found a click. Then we zoom in to the exact sample
//      where it starts, and skip ahead by "min gap" so one click isn't counted twice.
//
// This file has no browser-specific code, so it can be tested on its own with Node.

// Average all channels of an AudioBuffer into one list of samples.
export function mixToMono(buffer) {
  if (buffer.numberOfChannels === 1) return buffer.getChannelData(0);
  const out = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += data[i];
  }
  const scale = 1 / buffer.numberOfChannels;
  for (let i = 0; i < out.length; i++) out[i] *= scale;
  return out;
}

// samples: Float32Array, sampleRate: e.g. 48000
// threshold: 0..1, fraction of the strongest click's rise (lower = finds quieter clicks)
// minGapMs: ignore anything closer than this to the previous click
// Returns click times in seconds, sorted.
export function detectClicks(samples, sampleRate, { threshold = 0.2, minGapMs = 80 } = {}) {
  const hop = Math.max(8, Math.round(sampleRate * 0.002));
  const n = Math.floor(samples.length / hop);
  if (n < 3) return [];

  // 1. Envelope: loudest sample per slice.
  const env = new Float32Array(n);
  for (let h = 0; h < n; h++) {
    let m = 0;
    const end = (h + 1) * hop;
    for (let j = h * hop; j < end; j++) {
      const v = samples[j];
      const a = v < 0 ? -v : v;
      if (a > m) m = a;
    }
    env[h] = m;
  }

  // 2. Rise above the background (= average of the previous few slices).
  const BACK = 5;
  const rise = new Float32Array(n);
  const background = new Float32Array(n);
  let runningSum = 0;
  let maxRise = 0;
  for (let h = 0; h < n; h++) {
    const count = Math.min(h, BACK);
    const bg = count ? runningSum / count : 0;
    background[h] = bg;
    const r = env[h] - bg;
    rise[h] = r > 0 ? r : 0;
    if (rise[h] > maxRise) maxRise = rise[h];
    runningSum += env[h];
    if (h >= BACK) runningSum -= env[h - BACK];
  }
  if (maxRise < 1e-4) return []; // silence

  // 3. Pick the clicks.
  const limit = threshold * maxRise;
  const gapSlices = Math.max(1, Math.round(((minGapMs / 1000) * sampleRate) / hop));
  const clicks = [];
  let h = 0;
  while (h < n) {
    if (rise[h] < limit) {
      h++;
      continue;
    }
    // The attack can spread over a couple of slices; find its strongest one.
    let peak = h;
    for (let k = h + 1; k < Math.min(n, h + 4); k++) if (rise[k] > rise[peak]) peak = k;

    // Exact start: the first sample that clearly rises above the background.
    const level = background[h] + 0.25 * (env[peak] - background[h]);
    const s0 = Math.max(0, (h - 1) * hop);
    const s1 = Math.min(samples.length, (peak + 1) * hop);
    let s = s0;
    for (; s < s1; s++) {
      const v = samples[s];
      if ((v < 0 ? -v : v) >= level) break;
    }
    clicks.push(s / sampleRate);
    h = Math.max(h + 1, Math.floor(s / hop) + gapSlices);
  }
  return clicks;
}

// Rough tempo from the typical gap between clicks (the median ignores odd gaps).
export function estimateBpm(clicks) {
  if (clicks.length < 2) return null;
  const gaps = [];
  for (let i = 1; i < clicks.length; i++) gaps.push(clicks[i] - clicks[i - 1]);
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  return median > 0 ? Math.round((60 / median) * 10) / 10 : null;
}

// How much a channel "looks like a click track", from 0 to 1. A click track is
// mostly silence with short spikes, so we count how many 10 ms slices are nearly
// silent (under 5% of the loudest slice). Music is almost never that quiet for long.
// A completely silent channel scores 0. Used to tell which side of a stereo file is
// the click when the click and song share one file.
export function clickiness(samples, sampleRate) {
  const block = Math.max(16, Math.round(sampleRate * 0.01));
  const n = Math.floor(samples.length / block);
  if (n < 10) return 0;
  const rms = new Float32Array(n);
  let max = 0;
  for (let b = 0; b < n; b++) {
    let sum = 0;
    const end = (b + 1) * block;
    for (let i = b * block; i < end; i++) sum += samples[i] * samples[i];
    rms[b] = Math.sqrt(sum / block);
    if (rms[b] > max) max = rms[b];
  }
  if (max < 1e-4) return 0;
  const quiet = 0.05 * max;
  let count = 0;
  for (let b = 0; b < n; b++) if (rms[b] < quiet) count++;
  return count / n;
}
