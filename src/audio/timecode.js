// timecode.js — Recognizes SMPTE timecode audio ("LTC").
//
// Some show / playback files carry timecode on one side of the song file. It sounds
// like a harsh, steady buzz. It isn't music and it isn't a click: it's a stream of 1s
// and 0s that spells out the time (hours:minutes:seconds:frames) once per video frame,
// so lighting, video and playback machines can all stay in sync. It has no beats in it.
// The app only uses this to recognize such a side and switch it Off when a song loads
// (see guessSides in audioFiles.js).
//
// How we read it, in plain English:
//   1. Timecode is a square-ish wave. We note every moment it flips between + and −.
//   2. A long gap between flips is a 0. Two short gaps in a row are a 1
//      (this coding is called "biphase mark").
//   3. Every frame is 80 bits and ends with a fixed pattern (the "sync word"), so we look
//      for that pattern, then read the hours / minutes / seconds / frames bits before it.
//
// This file has no browser-specific code, so it can be tested on its own with Node.

const SYNC = [0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1];
const KNOWN_RATES = [23.976, 24, 25, 29.97, 30];

// samples: Float32Array (one channel), sampleRate: e.g. 48000
// Returns null if this isn't timecode, otherwise:
//   { fps, dropFrame, start: 'HH:MM:SS:FF', at }  (`at` = seconds into the file where
//   that first frame begins)
export function detectTimecode(samples, sampleRate, { seconds = 20 } = {}) {
  // Look at the first `seconds` after the audio starts (enough to be sure, and quick).
  let peak = 0;
  const scanEnd = Math.min(samples.length, sampleRate * 120);
  for (let i = 0; i < scanEnd; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  if (peak < 0.01) return null;
  let begin = 0;
  while (begin < scanEnd && Math.abs(samples[begin]) < peak * 0.2) begin++;
  const end = Math.min(samples.length, begin + Math.round(sampleRate * seconds));

  // 1. The moments the wave flips sign. "Hysteresis" (it must pass ±20% of the peak)
  //    stops small wobbles from counting as flips.
  const hyst = peak * 0.2;
  const flips = [];
  let positive = samples[begin] > 0;
  for (let i = begin + 1; i < end; i++) {
    const v = samples[i];
    if (positive ? v < -hyst : v > hyst) {
      positive = !positive;
      // Back up to where it actually crossed zero, for sub-sample accuracy.
      let j = i;
      while (j > begin && (samples[j - 1] > 0) !== positive) j--;
      const a = samples[j - 1];
      const b = samples[j];
      flips.push(j - 1 + (a === b ? 0 : a / (a - b)));
    }
  }
  if (flips.length < 2000) return null;

  const gaps = new Float64Array(flips.length - 1);
  for (let i = 1; i < flips.length; i++) gaps[i - 1] = flips[i] - flips[i - 1];

  // Timecode has exactly two gap lengths, one twice the other.
  const sorted = Float64Array.from(gaps).sort();
  const short = sorted[Math.floor(sorted.length * 0.1)];
  const long = sorted[Math.floor(sorted.length * 0.9)];
  const ratio = long / short;
  if (ratio < 1.7 || ratio > 2.3) return null;
  let fits = 0;
  for (const g of gaps) if (Math.abs(g - short) < short * 0.3 || Math.abs(g - long) < long * 0.2) fits++;
  if (fits < gaps.length * 0.95) return null;

  // 2. Gaps → bits.
  const split = (short + long) / 2;
  const bits = [];
  const bitAt = []; // sample position where each bit starts
  for (let i = 0; i < gaps.length; i++) {
    bitAt.push(flips[i]);
    if (gaps[i] >= split) bits.push(0);
    else {
      bits.push(1);
      i++; // a 1 uses two short gaps
    }
  }

  // 3. Find sync words and read the frame before each one.
  const frames = [];
  for (let i = 64; i + SYNC.length <= bits.length; i++) {
    let match = true;
    for (let k = 0; k < SYNC.length; k++) if (bits[i + k] !== SYNC[k]) { match = false; break; }
    if (!match) continue;
    const f = bits.slice(i - 64, i);
    const num = (from, count) => {
      let v = 0;
      for (let k = 0; k < count; k++) v |= f[from + k] << k;
      return v;
    };
    frames.push({
      bit: i - 64,
      h: num(56, 2) * 10 + num(48, 4),
      m: num(40, 3) * 10 + num(32, 4),
      s: num(24, 3) * 10 + num(16, 4),
      f: num(8, 2) * 10 + num(0, 4),
      dropFrame: f[10] === 1,
    });
  }
  if (frames.length < 10) return null;

  // Frame rate: bits per second ÷ 80, measured over the whole stretch we read.
  const first = frames[0];
  const last = frames[frames.length - 1];
  const bitsPerSample = (last.bit - first.bit) / (bitAt[last.bit] - bitAt[first.bit]);
  const measured = (bitsPerSample * sampleRate) / 80;
  const fps = KNOWN_RATES.reduce((best, r) => (Math.abs(r - measured) < Math.abs(best - measured) ? r : best));
  if (Math.abs(fps - measured) / fps > 0.01) return null;

  // The very first frame is often cut short (we can't read it), so count back from the
  // first frame we did read to where the timecode sound begins.
  const samplesPerFrame = (80 / bitsPerSample);
  let back = Math.round((bitAt[first.bit] - begin) / samplesPerFrame);
  const base = Math.round(fps);
  let total = ((first.h * 60 + first.m) * 60 + first.s) * base + first.f;
  if (first.dropFrame) back = 0; // drop-frame counting skips numbers; keep it simple
  total = Math.max(0, total - back);
  const f = total % base;
  const s = Math.floor(total / base) % 60;
  const m = Math.floor(total / base / 60) % 60;
  const h = Math.floor(total / base / 3600);

  const pad = (v) => String(v).padStart(2, '0');
  return {
    fps,
    dropFrame: first.dropFrame,
    start: `${pad(h)}:${pad(m)}:${pad(s)}${first.dropFrame ? ';' : ':'}${pad(f)}`,
    at: (bitAt[first.bit] - back * samplesPerFrame) / sampleRate,
  };
}
