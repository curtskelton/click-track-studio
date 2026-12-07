// beatFit.js — "Fit beats to the song": nudges beat markers onto the drum hits they're
// supposed to line up with.
//
// Beats made from a tempo are perfectly even, but real songs aren't always: a drummer
// pushes a little, a section drifts. For each beat marker this looks for a clear drum
// hit close by (the kick, in the low sounds, or the snare, in the middle ones). If there
// is one, the marker moves to where that hit STARTS: its very first moment, not its
// loudest point, so a light hit placed on it lands on time or a hair early, never late.
//
// It follows drift: if the beats before were a bit late, it looks for the next one a bit
// late too, so a slowly wandering song is followed all the way through.
//
// Only beats that really stand out are moved: finding where a sound starts is never
// perfectly exact, so the typical distance between the markers and their drum hits over
// the whole song counts as "lined up", and a marker moves only if its own drum hit is at
// least `minMove` away from that. And it only follows a sound that is the strongest one
// around that beat (so in a full song it follows the drums, not a bass note nearby).
//
// This file has no browser-specific code, so it can be tested on its own with Node.

import { RISE_HOPS } from './onsets.js';

// beats: the beat marker times (seconds, sorted)
// strengths: the loudness rises of the bands to listen to, from onsetStrength() —
//            e.g. [low, mid] for kick and snare
// sensitivity: 0 (only very clear hits) … 1 (anything that looks like a hit)
// maxShift: how far (seconds) a marker may move from where the beat pattern expects it
// minMove: how much a beat must differ from the typical (seconds) to be moved
// Returns { moves: { [index]: newTime }, checked } — the beats to move and where to.
export function fitBeats(beats, strengths, { sensitivity = 0.5, maxShift = 0.06, minMove = 0.012 } = {}) {
  if (beats.length < 2 || !strengths.length) return { moves: {}, checked: 0 };
  const hop = strengths[0].hop;
  const n = Math.min(...strengths.map((s) => s.rise.length));

  // How much each moment's rise stands out in its band (0 = typical, 3 = very clear),
  // and which band it stood out most in (0 = low: kick, 1 = mid: snare).
  const z = new Float32Array(n);
  const bandOf = new Uint8Array(n);
  strengths.forEach((s, band) => {
    let sum = 0;
    let sum2 = 0;
    for (let k = 0; k < n; k++) { sum += s.rise[k]; sum2 += s.rise[k] * s.rise[k]; }
    const mean = sum / n;
    const sd = Math.sqrt(Math.max(1e-9, sum2 / n - mean * mean));
    for (let k = 0; k < n; k++) {
      const v = (s.rise[k] - mean) / sd;
      if (v > z[k]) { z[k] = v; bandOf[k] = band; }
    }
  });
  const needed = 3.2 - 2.4 * sensitivity; // how clear a hit must be

  const found = {}; // beat index → where its drum hit starts
  let drift = 0; // how late (+) or early (−) the last beats were
  let checked = 0;
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    const gap = Math.min(i > 0 ? b - beats[i - 1] : Infinity, i + 1 < beats.length ? beats[i + 1] - b : Infinity);
    const reach = Math.min(maxShift, gap * 0.3);
    const center = b + Math.max(-maxShift, Math.min(maxShift, drift));
    // The attack of the sound at hop k starts RISE_HOPS-1 hops before k (see onsets.js),
    // so search the hops whose attack falls in the window.
    const k0 = Math.max(RISE_HOPS, Math.floor((center - reach) / hop) + RISE_HOPS - 1);
    const k1 = Math.min(n - 1, Math.ceil((center + reach) / hop) + RISE_HOPS - 1);
    if (k1 <= k0) continue;
    checked++;
    let best = -1;
    for (let k = k0; k <= k1; k++) if (best < 0 || z[k] > z[best]) best = k;
    if (best < 0 || z[best] < needed) {
      drift *= 0.8; // nothing clear here: drift back towards the pattern
      continue;
    }
    // It must also be (about) the strongest sound within half a beat either way. In a
    // busy song, bass notes, synths and voices start near the beats too: a marker only
    // follows the sound that clearly IS the beat (the kick or snare), never a side one.
    const half = Math.max(1, Math.round((gap * 0.5) / hop));
    let around = 0;
    for (let k = Math.max(RISE_HOPS, best - half); k <= Math.min(n - 1, best + half); k++) around = Math.max(around, z[k]);
    if (z[best] < around * 0.85) {
      drift *= 0.8;
      continue;
    }
    const attack = Math.max(0, (best - RISE_HOPS + 1) * hop);
    if (Math.abs(attack - b) > maxShift + 1e-9) { drift *= 0.8; continue; }
    drift = attack - b;
    found[i] = { t: attack, band: bandOf[best] };
  }

  // The typical distance between markers and their hits (the middle value) counts as
  // lined up. It's worked out separately for kicks and snares: a deep kick's start is
  // timed a little later than a sharp snare's, which would otherwise look like beats
  // jumping back and forth. A beat moves only if it's clearly off from its own kind's
  // typical, and it moves by just that much, so the drums' own timing is followed exactly.
  const median = (list) => { const s2 = list.slice().sort((a, b) => a - b); return s2.length ? s2[Math.floor(s2.length / 2)] : 0; };
  const all = Object.entries(found).map(([i, f]) => f.t - beats[i]);
  const typical = strengths.map((_, band) => {
    const mine = Object.entries(found).filter(([, f]) => f.band === band).map(([i, f]) => f.t - beats[i]);
    return mine.length >= 8 ? median(mine) : median(all);
  });
  const moves = {};
  for (const [i, f] of Object.entries(found)) {
    const off = f.t - beats[i] - typical[f.band];
    if (Math.abs(off) >= minMove) moves[i] = Math.max(0, beats[i] + off);
  }

  // Never let a moved beat pass (or crowd) its neighbours.
  const at = (i) => moves[i] ?? beats[i];
  for (const key of Object.keys(moves)) {
    const i = Number(key);
    const lo = i > 0 ? at(i - 1) : -Infinity;
    const hi = i + 1 < beats.length ? at(i + 1) : Infinity;
    const gapBefore = i > 0 ? beats[i] - beats[i - 1] : Infinity;
    const gapAfter = i + 1 < beats.length ? beats[i + 1] - beats[i] : Infinity;
    if (moves[i] - lo < gapBefore * 0.5 || hi - moves[i] < gapAfter * 0.5) delete moves[i];
  }
  return { moves, checked };
}
