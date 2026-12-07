// proxies.js — The page's side of light pass video proxies (the small preview copies;
// the main process makes them with FFmpeg: see videoProxies.js next to main.js).
//
//   • ensureProxies(video)   find the copies already made, or start making the missing
//                            ones (Low first, then Medium + High)
//   • proxyInfo(path)        what's there / being made / skipped, for the UI
//   • bestTier(path, want)   the copy to show: the one you picked in the Viewer (High /
//                            Medium / Low), or the next smaller one that exists
//   • stillFor(video)        its STILL: the first frame as CTS plays it, full size (PNG),
//                            for the Viewer's "Still" setting (made before Low)
//   • frameBitmap(…)         one frame of a copy, ready to draw (or null while it loads)
//
// Frames are read from disk one at a time and turned into pictures ("decoded") in the
// background. The most recent ones are kept in memory (up to a limit) so playing,
// looping and scrubbing don't have to read them again.

import { store, changed } from '../state/store.js';
import { status } from '../ui/status.js';
import { dirname } from '../util/path.js';

export const TIERS = ['high', 'medium', 'low'];
export const TIER_LABELS = { high: 'High', medium: 'Medium', low: 'Low' };

// The frame a video's still shows: its first frame as CTS plays it (its Start at frame).
const stillStart = (video) => Math.max(0, Math.min(Math.round(video.start || 0), (video.frames || 1) - 1));
// A video's still (a PNG path), or null until it's made.
export function stillFor(video) {
  if (!video?.path) return null;
  return state.get(video.path)?.manifest?.stills?.[stillStart(video)] || null;
}

// ---------- The size limit (Video settings: for all videos, remembered) ----------
const MAX_KEY = 'cts.maxProxyBytes';
export const DEFAULT_MAX_BYTES = 1e9; // 1 GB
export function maxProxyBytes() {
  try { return Number(localStorage.getItem(MAX_KEY)) || DEFAULT_MAX_BYTES; } catch { return DEFAULT_MAX_BYTES; }
}
export function setMaxProxyBytes(bytes) {
  const before = maxProxyBytes();
  try { localStorage.setItem(MAX_KEY, String(Math.max(1e7, Math.round(bytes)))); } catch { /* not important */ }
  // Raised: try the proxies that were skipped for being too big.
  if (maxProxyBytes() > before) {
    for (const l of store.project.layers) {
      const tiers = l.video && state.get(l.video.path)?.manifest?.tiers;
      if (tiers && Object.values(tiers).some((t) => t?.skipped)) ensureProxies(l.video, { retry: true });
    }
  }
  store.emit('proxies');
}

// ---------- What we know about each video's copies ----------
// video path → { manifest: { frames, alpha, tiers: { low|medium|high: info | { skipped } } } | null,
//                making: { stage, percent } | null, error: text | null, announced }
const state = new Map();
export const proxyInfo = (path) => state.get(path) || null;

const projectDir = () => (store.projectPath ? dirname(store.projectPath) : null);
let ffmpeg; // its path (or null), asked once
async function haveFfmpeg() {
  if (ffmpeg === undefined) ffmpeg = await window.api.ffmpegPath();
  return Boolean(ffmpeg);
}

// The layers that use a video (for messages like "Lightpass 3's proxy ready").
const layersWith = (path) => store.project.layers.filter((l) => l.video?.path === path);

// Find the video's copies, or start making whatever's missing.
export async function ensureProxies(video, { remake = false, retry = false } = {}) {
  if (!video?.path) return;
  let s = state.get(video.path);
  if (!s) state.set(video.path, (s = { manifest: null, making: null, error: null, announced: false }));
  if (s.busy || s.making) {
    // Already working on it: try the skipped ones again once it's done. (Remake asked
    // for meanwhile: remake it then, so the click isn't lost.)
    if (retry) s.retryAfter = true;
    if (remake) s.remakeAfter = true;
    return;
  }
  s.busy = true;
  try {
    if (remake) {
      await window.api.clearProxies(video.path, projectDir());
      s.manifest = null;
      s.announced = false;
      forgetFrames(video.path);
    } else if (!s.manifest) {
      const found = await window.api.findProxies(video.path, projectDir());
      if (found) s.manifest = found.manifest;
    }
    const tiers = s.manifest?.tiers || {};
    // (Skipped ones count as done, unless retrying them with a bigger size limit.)
    const complete = tiers.low?.file && ['medium', 'high'].every((t) => tiers[t]?.file || (!retry && tiers[t]?.skipped))
      && s.manifest?.stills?.[stillStart(video)]; // (and its still)
    if (!complete) {
      if (!(await haveFfmpeg())) {
        s.error = 'FFmpeg (the video tool CTS uses) wasn\'t found, so this video can\'t be previewed.';
      } else {
        s.error = null;
        s.making = { stage: 'low', percent: 0 };
        await window.api.makeProxies({
          file: video.path,
          projectDir: projectDir(),
          maxBytes: maxProxyBytes(),
          start: stillStart(video),
          info: { width: video.width, height: video.height, fpsNum: video.fpsNum, fpsDen: video.fpsDen, frames: video.frames, alpha: video.alpha },
        });
      }
    } else {
      s.announced = true; // (already made earlier: no "ready" message)
    }
  } finally {
    s.busy = false;
    store.emit('proxies');
    if (!s.making) afterWork(video.path, s); // (nothing being made: a waiting remake can start now)
  }
}

// Once a video's proxies are done: a Remake asked for while they were busy, or trying
// the skipped ones again (the size limit was raised meanwhile).
function afterWork(path, s) {
  const v = layersWith(path)[0]?.video;
  if (s.remakeAfter) {
    s.remakeAfter = false;
    s.retryAfter = false;
    if (v) ensureProxies(v, { remake: true });
  } else if (s.retryAfter) {
    s.retryAfter = false;
    if (v) ensureProxies(v, { retry: true });
  }
}

// Make sure every video in the project has (or is getting) its copies.
export function ensureAllProxies() {
  for (const l of store.project.layers) if (l.video && (!state.get(l.video.path)?.manifest || !stillFor(l.video))) ensureProxies(l.video);
}

// Delete a video's copies (Video settings → Delete proxies). They're made again when needed.
export async function deleteProxies(path) {
  await window.api.clearProxies(path, projectDir());
  forgetFrames(path);
  state.delete(path);
  store.emit('proxies');
  store.emit('viewer');
}

// ---------- News from the main process ----------
let lastProgressEmit = 0;
export function initProxies() {
  window.api.onProxyEvent((e) => {
    let s = state.get(e.file);
    if (!s) state.set(e.file, (s = { manifest: null, making: null, error: null, announced: false }));
    if (e.type === 'still') {
      s.manifest = s.manifest || { tiers: {} };
      s.manifest.stills = { ...(s.manifest.stills || {}), [e.start]: e.still };
      store.emit('proxies');
      store.emit('viewer');
      return;
    }
    if (e.type === 'progress') {
      s.making = { stage: e.stage, percent: e.percent };
      if (performance.now() - lastProgressEmit > 250) { // (not more than 4 times a second)
        lastProgressEmit = performance.now();
        store.emit('proxies');
      }
      return;
    }
    if (e.type === 'tier') {
      s.manifest = s.manifest || { tiers: {} };
      s.manifest.tiers[e.tier] = e.info;
      if (e.frames) {
        s.manifest.frames = e.frames;
        // The exact number of frames is known now (it was estimated from the length).
        let fixed = false;
        for (const l of layersWith(e.file)) {
          if (l.video.frames !== e.frames) {
            l.video = { ...l.video, frames: e.frames, start: Math.min(l.video.start, e.frames - 1) };
            fixed = true;
          }
        }
        if (fixed) changed('layers');
      }
      if (e.tier === 'low' && !s.announced) {
        s.announced = true;
        const names = layersWith(e.file).map((l) => l.name);
        const alpha = layersWith(e.file).some((l) => l.video.alpha);
        status.show(`Proxy ready${names.length ? `: ${names.join(', ')}` : ''}${alpha ? '. Transparency not available for preview.' : ''}`, 'ok', 4000);
      }
      store.emit('proxies');
      store.emit('viewer');
      return;
    }
    if (e.type === 'skipped') {
      s.manifest = s.manifest || { tiers: {} };
      s.manifest.tiers[e.tier] = { skipped: e.reason };
      store.emit('proxies');
      return;
    }
    if (e.type === 'error') {
      s.making = null;
      s.error = e.message;
      status.show(`Couldn't create proxy for ${e.file.split(/[\\/]/).pop()}. ${e.message}`, 'error', 8000);
      store.emit('proxies');
      return;
    }
    if (e.type === 'finished') {
      s.making = null;
      s.manifest = e.manifest;
      store.emit('proxies');
      store.emit('viewer');
      afterWork(e.file, s);
    }
  });
}

// ---------- Which copy to show ----------
// The one picked (High / Medium / Low), else the next smaller one that exists. Returns
// { tier, file, index, width, height, frames } or null (none ready yet).
export function bestTier(path, want = 'high') {
  const tiers = state.get(path)?.manifest?.tiers;
  if (!tiers) return null;
  for (let i = Math.max(0, TIERS.indexOf(want)); i < TIERS.length; i++) {
    const t = tiers[TIERS[i]];
    if (t?.file) return { tier: TIERS[i], ...t };
  }
  return null;
}

// ---------- Frames ----------
const indexes = new Map(); // index file → frame offsets (or a promise of them)
const frames = new Map(); // `${file}#${frame}` → { bmp, bytes } (oldest first)
const loading = new Map(); // same key → promise
const pinned = new Set(); // bitmaps still on screen: never thrown away
let cacheBytes = 0;
const BUDGET = 450e6; // ~450 MB of decoded frames (the page has a memory limit of its own)
const MAX_LOADING = 24;
export let onFrameReady = null; // the Viewer sets this: draw again when a frame arrives
export const setOnFrameReady = (fn) => { onFrameReady = fn; };

async function offsetsFor(tier) {
  let o = indexes.get(tier.index);
  if (!o) {
    o = window.api.readText(tier.index).then((text) => JSON.parse(text));
    indexes.set(tier.index, o);
    o.then((v) => indexes.set(tier.index, v)).catch(() => indexes.delete(tier.index));
  }
  return o;
}

// The frame as a picture ready to draw, or null if it isn't loaded yet (then it starts
// loading, and onFrameReady is called when it's there).
export function frameBitmap(tier, f) {
  const key = `${tier.file}#${f}`;
  const hit = frames.get(key);
  if (hit) {
    frames.delete(key); // (most recently used: to the end of the line)
    frames.set(key, hit);
    return hit.bmp;
  }
  load(tier, f);
  return null;
}

// One frame, read and decoded now, and waited for (the H.264 preview export draws every
// frame, so it can't skip one that isn't loaded yet). Not kept in the cache: the caller
// closes it. Resolves to an ImageBitmap, or null if it can't be read.
export async function readFrameBitmap(tier, f) {
  try {
    const offsets = await offsetsFor(tier);
    const i = Math.min(Math.max(0, f), offsets.length - 2);
    const bytes = await window.api.readFrame(tier.file, offsets[i], offsets[i + 1] - offsets[i]);
    return await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  } catch {
    return null;
  }
}

// Load some frames ahead (while playing).
export function prefetch(tier, list) {
  for (const f of list) if (!frames.has(`${tier.file}#${f}`)) load(tier, f);
}

function load(tier, f) {
  const key = `${tier.file}#${f}`;
  if (loading.has(key) || loading.size >= MAX_LOADING) return;
  const job = (async () => {
    const offsets = await offsetsFor(tier);
    const i = Math.min(Math.max(0, f), offsets.length - 2);
    const bytes = await window.api.readFrame(tier.file, offsets[i], offsets[i + 1] - offsets[i]);
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
    const size = bmp.width * bmp.height * 4;
    frames.set(key, { bmp, bytes: size });
    cacheBytes += size;
    trim();
    onFrameReady?.();
  })().catch(() => { /* (a frame that can't be read is simply not shown) */ })
    .finally(() => loading.delete(key));
  loading.set(key, job);
}

// Keep the memory used by decoded frames under the budget (oldest go first).
function trim() {
  for (const [key, v] of frames) {
    if (cacheBytes <= BUDGET) break;
    if (pinned.has(v.bmp)) continue;
    frames.delete(key);
    cacheBytes -= v.bytes;
    v.bmp.close();
  }
}

// The Viewer tells us which frames are on screen right now (they mustn't be thrown away).
export function pinFrames(list) {
  pinned.clear();
  for (const b of list) pinned.add(b);
}

function forgetFrames(path) {
  for (const [key, v] of frames) {
    if (!key.includes(path.split(/[\\/]/).pop().replace(/\.[^.]+$/, ''))) continue;
    if (pinned.has(v.bmp)) continue;
    frames.delete(key);
    cacheBytes -= v.bytes;
    v.bmp.close();
  }
  for (const k of indexes.keys()) if (k.includes(path.split(/[\\/]/).pop().replace(/\.[^.]+$/, ''))) indexes.delete(k);
}
