// tempo.js — Works out a song's tempo (BPM) and where its beats fall, for files that
// have no click track. Then the beat markers can come from the tempo instead of clicks.
//
// How it works, in plain English:
//   1. "Onset strength": for every millisecond, how suddenly the sound got louder
//      (drum hits, plucks and chords starting all make sudden jumps).
//   2. Try lots of tempos (55–200 BPM) and, for each, every possible starting point.
//      Lay a ruler of evenly spaced beats over the song and add up the onset strength
//      under its ticks. The ruler that lands on the most jumps wins.
//   3. Fine-tune the winner in tiny steps so the markers don't drift by the end.
//
// It works best on music recorded to a fixed tempo (most pop / produced tracks). Music
// that speeds up and slows down won't line up all the way through; set the BPM and
// first beat by hand in Beats & mix (Project panel) then.
//
// This file has no browser-specific code, so it can be tested on its own with Node.

// samples: Float32Array (one channel), sampleRate: e.g. 48000
// Returns { bpm, firstBeat, confidence } or null if the audio is (nearly) silent.
//   firstBeat  – seconds; the first beat at or after the start of the file
//   confidence – how much stronger the beats are than average (above ~3 is solid)
export function estimateTempo(samples, sampleRate, { minBpm = 55, maxBpm = 200 } = {}) {
  const hop = Math.max(1, Math.round(sampleRate / 1000)); // 1 ms
  const n = Math.floor(samples.length / hop);
  if (n < 5000) return null;

  // 1. Onset strength at 1 ms. The difference between neighbouring samples ("x[i] − x[i−1]")
  //    favours sharp, bright sounds, which mark the beat better than low rumble.
  const energy = new Float64Array(n);
  let prev = 0;
  for (let h = 0; h < n; h++) {
    let sum = 0;
    for (let i = h * hop, end = i + hop; i < end; i++) {
      const d = samples[i] - prev;
      prev = samples[i];
      sum += d * d;
    }
    energy[h] = sum;
  }
  const WIN = 10; // ms
  const onset = new Float32Array(n);
  const level = new Float64Array(n);
  let run = 0;
  for (let h = 0; h < n; h++) {
    run += energy[h];
    if (h >= WIN) run -= energy[h - WIN];
    level[h] = Math.log(1e-12 + Math.max(0, run));
    if (h >= WIN) onset[h] = Math.max(0, level[h] - level[h - WIN]);
  }
  let mean = 0;
  for (let h = 0; h < n; h++) mean += onset[h];
  mean /= n;
  if (mean < 1e-6) return null;

  // A coarse 10 ms copy (the loudest jump in each 10 ms) for the quick first search.
  const m = Math.floor(n / 10);
  const coarse = new Float32Array(m);
  for (let k = 0; k < m; k++) {
    let v = 0;
    for (let j = k * 10; j < k * 10 + 10; j++) if (onset[j] > v) v = onset[j];
    coarse[k] = v;
  }
  let coarseMean = 0;
  for (let k = 0; k < m; k++) coarseMean += coarse[k];
  coarseMean /= m;

  // Score a ruler: average strength under its ticks ÷ overall average.
  const score = (env, envMean, period, phase, reach) => {
    let sum = 0;
    let count = 0;
    for (let t = phase; t < env.length - reach; t += period) {
      const c = Math.round(t);
      let best = 0;
      for (let d = -reach; d <= reach; d++) if (env[c + d] > best) best = env[c + d];
      sum += best;
      count++;
    }
    return count ? sum / count / envMean : 0;
  };

  // 2. Coarse search (units: 10 ms).
  const coarseBest = (bpm) => {
    const period = 6000 / bpm;
    let best = { score: 0, phase: 0 };
    for (let phase = 1; phase < period + 1; phase++) {
      const s = score(coarse, coarseMean, period, phase, 1);
      if (s > best.score) best = { score: s, phase };
    }
    return { bpm, ...best };
  };
  let winner = { score: 0 };
  for (let bpm = minBpm; bpm <= maxBpm; bpm += 0.25) {
    const r = coarseBest(bpm);
    if (r.score > winner.score) winner = r;
  }

  // Half or double? Songs often score well at both. Prefer the one between 80 and 160
  // BPM if it's nearly as strong (the marker spacing can thin or split beats later).
  for (let guard = 0; guard < 3; guard++) {
    const target = winner.bpm < 80 ? winner.bpm * 2 : winner.bpm > 160 ? winner.bpm / 2 : null;
    if (!target) break;
    const alt = coarseBest(target);
    if (alt.score < winner.score * 0.5) break;
    winner = alt;
  }

  // 3. Fine-tune at 1 ms, in steps of 0.005 BPM and 1 ms.
  let fine = { score: 0, bpm: winner.bpm, phase: winner.phase * 10 };
  for (let bpm = winner.bpm - 0.3; bpm <= winner.bpm + 0.3; bpm += 0.005) {
    const period = 60000 / bpm;
    for (let phase = winner.phase * 10 - 20; phase <= winner.phase * 10 + 20; phase++) {
      if (phase < 2) continue;
      const s = score(onset, mean, period, phase, 2);
      if (s > fine.score) fine = { score: s, bpm, phase };
    }
  }

  // Produced music is almost always at a whole (or half) BPM. If one is very close and
  // fits nearly as well, use it: a tiny error adds up to visible drift by the song's end.
  for (const round of [Math.round(fine.bpm), Math.round(fine.bpm * 2) / 2]) {
    if (Math.abs(round - fine.bpm) > 0.05) continue;
    const period = 60000 / round;
    let best = { score: 0, phase: fine.phase };
    for (let phase = fine.phase - 20; phase <= fine.phase + 20; phase++) {
      if (phase < 2) continue;
      const s = score(onset, mean, period, phase, 2);
      if (s > best.score) best = { score: s, phase };
    }
    if (best.score >= fine.score * 0.97) {
      fine = { score: best.score, bpm: round, phase: best.phase };
      break;
    }
  }

  // The jump we measure peaks a few ms after the sound actually starts, so nudge it back.
  const LAG_MS = 6;
  const period = 60 / fine.bpm;
  let firstBeat = ((fine.phase - LAG_MS) * hop) / sampleRate;
  firstBeat = ((firstBeat % period) + period) % period;
  return {
    bpm: Math.round(fine.bpm * 1000) / 1000,
    firstBeat: Math.round(firstBeat * 10000) / 10000,
    confidence: Math.round(winner.score * 10) / 10,
  };
}

// Evenly spaced beat times from a tempo, covering 0…duration seconds.
export function beatTimes(bpm, firstBeat, duration) {
  if (!(bpm > 0) || !(duration > 0)) return [];
  const period = 60 / bpm;
  const start = ((firstBeat % period) + period) % period;
  const out = [];
  for (let k = 0; ; k++) {
    const t = start + k * period;
    if (t > duration) break;
    out.push(Math.round(t * 1e6) / 1e6);
  }
  return out;
}
