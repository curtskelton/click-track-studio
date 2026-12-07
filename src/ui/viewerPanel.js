// viewerPanel.js — Panel 2, the Viewer: a little Premiere-style program monitor.
//   • Hold Ctrl and point at a layer's (or group's) name on the timeline: the Viewer shows
//     just that light pass, at full brightness, with its name in the corner (peek).
//   • Each layer's "viewer image" is drawn at that layer's opacity at the playhead,
//     bottom layer first, with that layer's blend mode (Lighten unless you change it:
//     its Lighten ▾ badge by its name). A layer with no picture yet that's
//     set to "Use placeholder" shows its placeholder (in its color) instead: the same
//     picture its Premiere nest gets (util/placeholder.js).
//
// The viewer is for previewing ONLY. Viewer images are never written
// into the Premiere export. Pictures are simply stretched to fill the frame.
//
// A layer's effects (its Effects window: right-click its fx switch) are applied to its
// picture here, on the graphics card (util/effectsRenderer.js), and then the lit hit's
// own clip effects (right-click a hit → Clip Effects…). The result is kept until the
// picture, its size or the effects change, so playing costs nothing extra.
//
// Light pass VIDEOS are drawn from their proxies (small preview copies, see
// video/proxies.js), frame by frame: on each frame the Viewer shows exactly the video
// frame Premiere will (video/videoFrames.js), even when the video's frame rate differs
// from the project's. A video shows at its own size (100%), centered, like in Premiere.
//
// The bar under the picture (display only, like After Effects):
//   Preview Resolution – 100% draws at the sequence's real size; 50% / 25% / 10% draw
//                fewer pixels, which is lighter on the computer when many big layers light up.
//   Video Proxy Resolution – which proxy the videos play from: High (50% of the
//                original), Medium (25%) or Low (10%). Many videos at once? Pick a lower
//                one. (If a size wasn't made, the next smaller one is used.)
//   Exposure – brighten the preview to see dark light passes. The reset button (or
//                double-clicking the slider) puts it back to 0.
//
// New concept — blend modes: normally a picture on top hides what's under it. With
// "lighten", each pixel keeps whichever is brighter, the top or the bottom one, so
// light shapes add up instead of covering each other.
//
// Staying fast AND light: a light pass can be 8400 pixels wide (60 MB once decoded), but
// the Viewer panel shows it maybe 1500 pixels wide. So:
//   • the canvas is only as big as it's shown on screen (never bigger than the sequence;
//     100% = as sharp as your screen can show it, 50% = half that…)
//   • each picture is shrunk ONCE to exactly the canvas size (a "bitmap"), and only that
//     small copy is kept and drawn; the full-size original is let go right after
//   • pictures are read and shrunk ONE AT A TIME (a queue), so importing 20 layers never
//     holds 20 huge originals at once (that ran out of memory)
//   • pictures no layer uses any more are let go
// The copies are made as soon as a project opens or the size changes, not when a layer
// first lights up, so playback never stops to handle a huge original.

import { store } from '../state/store.js';
import { getLanes } from '../state/lanes.js';
import { mediaUrl } from '../util/path.js';
import { drawPlaceholder } from '../util/placeholder.js';
import { layerColor } from '../util/colors.js';
import { EffectsRenderer } from '../util/effectsRenderer.js';
import { videoFrameAt } from '../video/videoFrames.js';
import { bestTier, proxyInfo, frameBitmap, prefetch, pinFrames, setOnFrameReady, ensureAllProxies, stillFor } from '../video/proxies.js';
import { frameRecipe } from '../video/frameRecipe.js';
import { compositeFrame } from '../video/composite.js';
const nestScratch = {}; // (the spare canvases groups are mixed on: video/composite.js)

// Placeholders are drawn at most this wide (then stretched), so a huge sequence size
// doesn't need a huge picture for each one.
const PLACEHOLDER_MAX_W = 1280;
const placeholders = new Map(); // layer id → { key, canvas }

// A layer's placeholder picture (made once, again only when its look changes). Also used
// by the H.264 preview export.
export function placeholderFor(p, layer) {
  const { width, height } = p.settings;
  const scale = Math.min(1, PLACEHOLDER_MAX_W / width);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const opts = { width: w, height: h, color: layerColor(layer), name: layer.name, scale: w / width, animation: Boolean(layer.animation) };
  const key = JSON.stringify(opts);
  let entry = placeholders.get(layer.id);
  if (!entry || entry.key !== key) {
    const canvas = new OffscreenCanvas(w, h);
    drawPlaceholder(canvas.getContext('2d'), opts);
    entry = { key, canvas };
    placeholders.set(layer.id, entry);
  }
  return entry;
}

const PADDING = 12;
const STORAGE_KEY = 'cts.viewer';
const RES_NAMES = { 1: '100%', 2: '50%', 4: '25%', 10: '10%' };

// path → { path, ready, failed, bitmap, bitmapSize }: ready once its canvas-size copy (the
// bitmap) is made. Shared, so the timeline's picture icons can show "missing".
const images = new Map();

export function viewerImageState(path) {
  const entry = path && images.get(path);
  if (!entry) return 'none';
  return entry.failed ? 'missing' : entry.ready ? 'ready' : 'loading';
}

// Load a picture just to find its size: resolves to { width, height } or null.
export function imageSize(path) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = mediaUrl(path);
  });
}

export function initViewerPanel({ engine }) {
  const $ = (id) => document.getElementById(id);
  const body = $('viewer-body');
  const canvas = $('viewer-canvas');
  const empty = $('viewer-empty');
  const format = $('viewer-format');
  const resSelect = $('viewer-res');
  const exposure = $('viewer-exposure');
  const peekTag = $('viewer-peek');
  const g = canvas.getContext('2d');
  let lastKey = '';

  // ---------- Display settings (remembered for next time) ----------
  let view = { res: 1, exposure: 0, proxy: 'high' };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const res = Number(saved.res) === 8 ? 10 : Number(saved.res); // "Eighth" became 10%
    view = { res: RES_NAMES[res] ? res : 1, exposure: Number(saved.exposure) || 0, proxy: ['high', 'medium', 'low', 'still'].includes(saved.proxy) ? saved.proxy : 'high' };
  } catch { /* use defaults */ }
  const remember = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(view)); } catch { /* not important */ }
  };

  // Exposure (in stops: +1 = twice as bright) is applied by an SVG filter on the canvas.
  // That costs nothing extra while drawing and never touches the export.
  function applyLook() {
    exposure.value = view.exposure;
    $('viewer-exposure-val').textContent = `${view.exposure > 0 ? '+' : ''}${view.exposure.toFixed(1)}`;
    const neutral = view.exposure === 0;
    for (const fn of document.querySelectorAll('#viewer-filter feComponentTransfer > *')) {
      fn.setAttribute('slope', String(2 ** view.exposure));
    }
    canvas.style.filter = neutral ? 'none' : 'url(#viewer-filter)';
    exposure.closest('.viewer-adjust').classList.toggle('changed', !neutral);
    // Changed: the ☀ becomes a reset arrow (click it to go back to 0).
    $('viewer-reset').title = neutral ? 'Exposure' : 'Reset exposure';
    $('viewer-reset').setAttribute('aria-label', $('viewer-reset').title);
  }
  exposure.addEventListener('input', () => { view.exposure = Math.round(Number(exposure.value) * 10) / 10; applyLook(); });
  exposure.addEventListener('change', remember);
  const reset = () => {
    view.exposure = 0;
    applyLook();
    remember();
  };
  exposure.addEventListener('dblclick', reset);
  $('viewer-reset').addEventListener('click', () => { if (view.exposure !== 0) reset(); }); // the ☀ / reset arrow left of the slider

  resSelect.value = String(view.res);
  resSelect.addEventListener('change', () => {
    view.res = Number(resSelect.value) || 1;
    remember();
    fit();
  });

  const proxySelect = $('viewer-proxy-res');
  proxySelect.value = view.proxy;
  proxySelect.addEventListener('change', () => {
    view.proxy = proxySelect.value;
    remember();
    redraw();
  });

  const redraw = () => {
    lastKey = '';
    update();
  };
  // A video frame finished loading: draw again (at most once per screen refresh).
  let frameRaf = 0;
  setOnFrameReady(() => {
    if (frameRaf) return;
    frameRaf = requestAnimationFrame(() => {
      frameRaf = 0;
      redraw();
    });
  });
  const lastVideo = new Map(); // layer id → { path, bmp, id }: its last frame on screen

  // ---------- Effects (made on the graphics card, kept until something changes) ----------
  let renderer = null; // made the first time a layer has effects
  const withFx = new Map(); // layer id → { key, bitmap }
  // (w × h: the size to make it; the canvas size unless given, a video frame's own size.)
  // fx: { id (the layer's), sets (its effects, then the lit hit's clip effects) }.
  function effected(fx, pic, srcKey, w = canvas.width, h = canvas.height) {
    if (!renderer) {
      try { renderer = new EffectsRenderer(); } catch (err) { console.warn('Effects preview unavailable:', err); renderer = { ok: false }; }
    }
    if (!renderer.ok) return pic; // (no graphics card support: the plain picture)
    const key = `${srcKey}|${w}x${h}|${JSON.stringify(fx.sets)}`;
    const have = withFx.get(fx.id);
    if (have?.key === key) return have.bitmap;
    const bitmap = renderer.render(pic, w, h, fx.sets);
    if (!bitmap) return pic;
    have?.bitmap.close();
    withFx.set(fx.id, { key, bitmap });
    return bitmap;
  }

  // ---------- Pictures ----------

  // A picture: its canvas-size copy is made (in the queue) the first time it's needed.
  function imageFor(path) {
    if (!path) return null;
    let entry = images.get(path);
    if (!entry) {
      entry = { path, ready: false, failed: false, bitmap: null, bitmapSize: '' };
      images.set(path, entry);
      enqueue(entry);
    }
    return entry;
  }

  // The queue: one picture at a time is read at full size, shrunk to the canvas size, and
  // the full-size original let go, before the next one starts.
  const queue = [];
  let working = false;
  const canvasSize = () => `${canvas.width}x${canvas.height}`;
  // The size the copies are made at. It follows the canvas only once a resize has settled
  // (dragging a splitter doesn't remake every copy at each step on the way), and each
  // picture keeps its copy at the size before too (entry.spare), so going to full screen
  // and back (or maximizing a panel) swaps straight back to it instead of reading the
  // picture again.
  let copySize = '';
  function enqueue(entry) {
    if (!queue.includes(entry)) queue.push(entry);
    if (!working) nextInQueue();
  }
  async function nextInQueue() {
    working = true;
    while (queue.length) {
      const entry = queue.shift();
      const size = copySize;
      if (images.get(entry.path) !== entry || entry.failed || entry.bitmapSize === size) continue; // (gone, broken or done)
      if (entry.spare?.size === size) { // (made before at this size: swap back to it)
        const was = { bitmap: entry.bitmap, size: entry.bitmapSize };
        entry.bitmap = entry.spare.bitmap;
        entry.bitmapSize = size;
        entry.spare = was.bitmap ? was : null;
        redraw();
        continue;
      }
      const img = new Image();
      img.crossOrigin = 'anonymous'; // media:// allows it (see main.js), keeps the canvas readable
      img.src = mediaUrl(entry.path);
      try {
        await img.decode();
        const [w, h] = size.split('x').map(Number);
        const bitmap = await createImageBitmap(img, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' });
        if (images.get(entry.path) !== entry) { bitmap.close(); continue; } // (no longer used)
        entry.spare?.bitmap.close(); // (keep one older size: the one it had until now)
        entry.spare = entry.bitmap ? { bitmap: entry.bitmap, size: entry.bitmapSize } : null;
        entry.bitmap = bitmap;
        entry.bitmapSize = size;
        g.drawImage(bitmap, 0, 0, 1, 1); // hands it to the graphics card now, not mid-playback
        const first = !entry.ready;
        entry.ready = true;
        redraw();
        if (first) store.emit('viewer');
      } catch {
        if (!entry.ready) {
          entry.failed = true;
          store.emit('viewer');
        }
      } finally {
        img.src = ''; // let go of the full-size original
      }
    }
    working = false;
  }

  // What to draw for a picture: its copy. At another size (the panel was resized), the
  // old copy, stretched, while a new one is made. Nothing yet: null (drawn once ready).
  function drawable(entry) {
    if (entry.bitmapSize !== copySize && !entry.failed) enqueue(entry);
    return entry.bitmap;
  }

  // Make the copies of every picture in the project ahead of time, and let go of the ones
  // no layer uses any more (a layer deleted, its picture changed, an import undone…).
  function prepareAll() {
    const p = store.project;
    const used = new Set(p.layers.map((l) => l.viewerImage).filter(Boolean));
    // (Videos' stills, while the Viewer shows them.)
    if (view.proxy === 'still') for (const l of p.layers) if (l.video && stillFor(l.video)) used.add(stillFor(l.video));
    for (const [path, entry] of images) {
      if (used.has(path)) continue;
      entry.bitmap?.close();
      entry.spare?.bitmap.close();
      images.delete(path);
    }
    for (const id of [...withFx.keys()]) {
      if (store.layer(id)) continue;
      withFx.get(id).bitmap?.close();
      withFx.delete(id);
    }
    for (const path of used) drawable(imageFor(path));
  }

  // ---------- Size ----------

  // The canvas is as big as it's shown on screen (in real screen pixels), never bigger
  // than the sequence, ÷ 2, 4 or 10 at lower resolutions; shown fitted to the panel,
  // keeping its shape. (Its width goes up in steps of 128 pixels, so small changes to
  // the panel's size don't make every picture's copy again.)
  function fit() {
    const { width, height } = store.project.settings;
    const availW = body.clientWidth - PADDING * 2;
    const availH = body.clientHeight - PADDING * 2;
    let full = width; // the sharpest worth drawing: what the screen shows
    if (availW > 0 && availH > 0) {
      const shown = Math.min(availW / width, availH / height);
      canvas.style.width = `${Math.max(1, Math.floor(width * shown))}px`;
      canvas.style.height = `${Math.max(1, Math.floor(height * shown))}px`;
      const onScreen = Math.ceil((width * shown * (window.devicePixelRatio || 1)) / 128) * 128;
      full = Math.min(width, onScreen);
    }
    const w = Math.max(1, Math.round(full / view.res));
    const h = Math.max(1, Math.round((full * height) / width / view.res));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    format.textContent = `${width}×${height}${view.res > 1 ? ` · ${RES_NAMES[view.res]}` : ''}`;
    clearTimeout(settle);
    if (!copySize || [...images.values()].every((e) => !e.ready)) copySize = canvasSize(); // (nothing made yet: no need to wait)
    else if (copySize !== canvasSize()) {
      settle = setTimeout(() => { // (meanwhile the copies made before are drawn stretched)
        copySize = canvasSize();
        prepareAll();
        redraw();
      }, 300);
    }
    prepareAll();
    redraw();
  }
  let settle = 0;
  let lastStale = false;
  new ResizeObserver(fit).observe(body);

  // ---------- "Loading previews…" ----------
  // While some layers' light passes aren't ready to draw yet (pictures still being read,
  // or videos still waiting for their proxy), a small note over the Viewer says so, so a
  // half-drawn picture doesn't look broken. Files that can't be found don't count (their
  // icon on the timeline turns red instead).
  const loading = $('viewer-loading');
  const loadingText = $('viewer-loading-text');
  let loadingShown = '';
  function showLoading(p) {
    let total = 0;
    let ready = 0;
    let making = false; // a video's proxy is being made (that can take a while)
    const seen = new Set();
    for (const layer of p.layers) {
      const path = layer.video?.path || layer.viewerImage;
      if (!path || seen.has(path)) continue;
      seen.add(path);
      if (layer.video) {
        const stillReady = view.proxy === 'still' && stillFor(layer.video) && imageFor(stillFor(layer.video))?.ready;
        if (stillReady || bestTier(path, view.proxy === 'still' ? 'low' : view.proxy)) { total++; ready++; continue; }
        const info = proxyInfo(path);
        if (info?.error) continue; // (it can't be previewed: the message said why)
        total++;
        if (info?.making) making = true;
        continue;
      }
      const state = viewerImageState(path);
      if (state === 'missing') continue;
      total++;
      if (state === 'ready') ready++;
    }
    const text = ready < total ? `Loading previews… ${ready}/${total}${making ? ' (building proxies)' : ''}` : '';
    if (text === loadingShown) return;
    loadingShown = text;
    loading.hidden = !text;
    loadingText.textContent = text;
  }

  // ---------- Drawing (after every timeline redraw; skipped if nothing changed) ----------

  function update() {
    const p = store.project;
    const t = engine.currentTime();
    const lanes = getLanes();

    const draws = [];
    const onScreen = [];
    let stale = false; // a video shows an older frame than it should (still loading)
    // What shows right now (the same list the H.264 preview export uses: frameRecipe.js).
    const peek = store.viewerPeek;
    const recipe = frameRecipe(p, t, lanes, { peek: peek?.ids });
    peekTag.hidden = !peek;
    if (peek) peekTag.textContent = recipe.anyImage ? peek.name : `${peek.name}: no media`;
    const { anyImage, seqFps } = recipe;
    for (const d of recipe.draws) { // bottom layer first
      const { layer } = d;
      const fx = d.fx ? { id: layer.id, sets: d.fx } : null; // (its effects, then the lit hit's clip effects)
      const a = d.alpha;
      if (d.kind === 'solid') {
        draws.push([{ solid: d.color, id: `solid:${d.color}` }, a, null, d.mode, d.group, d]);
        continue;
      }
      if (d.kind === 'video') {
        const v = layer.video;
        // "Still" proxy: the video's first frame (full size, made like a picture's copy),
        // all the time. (Until it's made: the Low proxy.)
        if (view.proxy === 'still') {
          const sp = stillFor(v);
          const entry = sp ? imageFor(sp) : null;
          const bmp = entry?.ready ? drawable(entry) || entry.bitmap : null;
          if (bmp) {
            draws.push([{ video: v, bmp, id: `still:${sp}:${entry.bitmapSize}` }, a, fx, d.mode, d.group, d]);
            continue;
          }
        }
        const f = d.videoFrame;
        const nestFrame = d.nestFrame;
        const tier = bestTier(v.path, view.proxy === 'still' ? 'low' : view.proxy);
        if (!tier) { stale = true; continue; } // (its proxy isn't ready yet)
        let bmp = frameBitmap(tier, f);
        let id = `video:${tier.file}:${f}`;
        if (engine.playing) {
          // Load the next few frames ahead, so playing never waits.
          const ahead = [];
          for (let k = 1; k <= 6; k++) {
            const nf = videoFrameAt(v, nestFrame + k, seqFps);
            if (nf != null) ahead.push(nf);
          }
          prefetch(tier, ahead);
        }
        const last = lastVideo.get(layer.id);
        if (bmp) lastVideo.set(layer.id, { path: v.path, bmp, id });
        else if (last?.path === v.path) ({ bmp, id } = last); // (its last frame until this one's loaded)
        if (!frameBitmap(tier, f)) stale = true; // (not this frame's picture: the fps meter counts it as skipped)
        if (!bmp) continue;
        onScreen.push(bmp);
        draws.push([{ video: v, bmp, id }, a, fx, d.mode, d.group, d]);
        continue;
      }
      if (d.kind === 'placeholder') {
        const ph = placeholderFor(p, layer);
        draws.push([{ placeholder: ph.canvas, id: `placeholder:${layer.id}:${ph.key}` }, a, fx, d.mode, d.group, d]);
        continue;
      }
      const entry = imageFor(d.path);
      if (entry.ready) draws.push([entry, a, fx, d.mode, d.group, d]);
    }
    empty.hidden = anyImage || Boolean(peek);
    showLoading(p);

    pinFrames(onScreen); // (frames on screen are never thrown out of memory)
    const groupsKey = [...recipe.groupModes].map(([id, m]) => `${id}${m}`).join(',');
    const key = `${peek ? `peek:${peek.ids.join(',')}|` : ''}${draws.map(([e, a, fx, mode, gid, d]) => `${e.placeholder || e.video || e.solid ? e.id : `${e.path}:${e.bitmapSize}`}@${a}/${d?.inner ?? 1}${d?.flat ? 'f' : ''}${mode}${gid ?? ''}${fx ? JSON.stringify(fx.sets) : ''}`).join('|')}#${canvas.width}x${canvas.height}#${groupsKey}`;
    lastStale = stale;
    if (key === lastKey) return;
    lastKey = key;

    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.fillStyle = '#000';
    g.fillRect(0, 0, canvas.width, canvas.height);
    let waiting = false; // a shrunk copy isn't ready yet: draw again once it is
    // What to draw, then mixed like Premiere (groups as nests: video/composite.js).
    const items = [];
    const W = canvas.width;
    const H = canvas.height;
    for (const [entry, a, fx, mode, group, d] of draws) {
      const inner = d?.inner ?? 1; // (the layer's opacity inside its nest)
      const flat = Boolean(d?.flat); // (over black inside its nest)
      if (entry.solid) {
        items.push({ solid: entry.solid, x: 0, y: 0, w: W, h: H, alpha: a, inner, mode, group });
        continue;
      }
      if (entry.video) {
        // A video frame: at the video's own size (100%), centered, like in Premiere.
        const v = entry.video;
        const dw = (v.width / p.settings.width) * W;
        const dh = (v.height / p.settings.height) * H;
        const pic = fx ? effected(fx, entry.bmp, entry.id, entry.bmp.width, entry.bmp.height) : entry.bmp;
        items.push({ pic, x: (W - dw) / 2, y: (H - dh) / 2, w: dw, h: dh, alpha: a, inner, flat, mode, group });
        continue;
      }
      let pic = entry.placeholder || drawable(entry);
      if (!pic) { waiting = true; continue; }
      if (fx) {
        // With its effects.
        const srcKey = entry.placeholder ? entry.id : `${entry.path}|${entry.bitmapSize}`;
        pic = effected(fx, pic, srcKey);
      }
      items.push({ pic, x: 0, y: 0, w: W, h: H, alpha: a, inner, flat, mode, group }); // (with the layer's blend mode)
    }
    compositeFrame(g, items, { width: W, height: H, groupModes: recipe.groupModes, groupSolids: recipe.groupSolids, scratch: nestScratch });
    if (waiting) lastKey = '';
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  }

  store.on((kind) => {
    if (kind === 'settings' || kind === 'project') fit();
    else if (kind === 'layers' || kind === 'viewer') { prepareAll(); redraw(); }
    if (kind === 'project' || kind === 'layers') ensureAllProxies(); // (videos: find / make their proxies)
    if (kind === 'proxies') showLoading(store.project); // (a proxy started, finished or failed)
    else if (kind === 'effects' || kind === 'peek') redraw();
  });
  applyLook();
  fit();

  // (For checks: what was drawn last, as a short description.)
  // stale(): the last update drew a video's older frame (its frame wasn't loaded in time).
  return { update, drawnKey: () => lastKey, stale: () => lastStale };
}
