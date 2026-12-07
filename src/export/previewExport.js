// previewExport.js — Project → Export → Export Video… (Ctrl+Shift+M): an H.264 (.mp4) video of the
// Viewer, frame by frame, with the song's sound: a preview to play anywhere, send round,
// or check on a phone. What you see playing is what you get: hidden layers stay out, a
// soloed layer or group is all there is (the same list of what shows as the Viewer:
// frameRecipe.js). On black. (For editing, use Export XML.)
//
// You pick:
//   • Size – how wide the video is (1280, 1920 or 3840 pixels, never wider than the
//     sequence); its height keeps the sequence's shape
//   • Part – the whole song, the time selection, the loop or one song section
//   • Include audio – the song's music side(s) only (never the click)
//
// Every frame is drawn exactly like the Viewer draws it (the same list of what shows:
// video/frameRecipe.js): pictures (shrunk once to the video's size), placeholders,
// light pass videos (their exact frames, from the High proxy, not the original),
// blend modes, opacity, fades and effects (a layer's, then each hit's clip effects). The
// Viewer's Exposure slider and Preview Resolution don't apply (they're only for looking).
// Each frame goes to FFmpeg (previewEncoder.js), which makes the H.264 video; the song is
// laid under it.
// A frame where nothing changed is simply repeated (no drawing), and the next frame is
// drawn while FFmpeg compresses the last: both make it quicker.
//
// A light pass video whose proxy isn't ready yet is missing from the preview (it warns
// first). Cancel stops it and throws the half-made file away.

import { openProgress } from '../ui/progressDialog.js';
import { store } from '../state/store.js';
import { getLanes } from '../state/lanes.js';
import { frameRecipe } from '../video/frameRecipe.js';
import { bestTier, proxyInfo, readFrameBitmap } from '../video/proxies.js';
import { EffectsRenderer } from '../util/effectsRenderer.js';
import { placeholderFor } from '../ui/viewerPanel.js';
import { rateFor } from './xmeml.js';
import { getRanges, hasRanges } from '../state/timeRanges.js';
import { getLoop, hasLoopRange } from '../state/sections.js';
import { basename, dirname, joinPath, mediaUrl } from '../util/path.js';
import { formatTimecode } from '../util/time.js';
import { status } from '../ui/status.js';
import { sectionSpans } from '../state/sections.js';
import { compositeFrame } from '../video/composite.js';

const $ = (id) => document.getElementById(id);
const WIDTHS = [1280, 1920, 3840];
const MEMORY_FOR_PICTURES = 700e6; // bytes the shrunk pictures may take while a preview is made
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

// The song's sound, music side(s) only: an FFmpeg audio filter (or null = as it is), or
// false when no side is music (then there's no sound).
export function musicFilter(sides) {
  if (!sides) return null; // mono, or one file of music
  const l = sides.left === 'music';
  const r = sides.right === 'music';
  if (l && r) return null;
  if (l) return 'pan=stereo|c0=c0|c1=c0';
  if (r) return 'pan=stereo|c0=c1|c1=c1';
  return false;
}

// The video's sizes on offer for a sequence (width × height, even numbers), widest last.
export function sizeChoices(seqW, seqH) {
  const ws = [...new Set([...WIDTHS.filter((w) => w < seqW), seqW].map(even))].sort((a, b) => a - b);
  return ws.map((w) => ({ w, h: even((w * seqH) / seqW) }));
}

export function initPreviewExport({ engine }) {
  let running = null; // { cancelled } while exporting

  // ---------- The Video part of Project → Export ----------
  // Size, Part and Include audio sit in the panel and follow the project (sections, the
  // time selection, the loop); Export Video… asks where to save, then exports.
  let parts = [];
  let audioWanted = true; // (the checkbox, when there is sound to include)
  let partPicked = false; // (until you pick a Part yourself, it follows the time selection)
  const songSeconds = () => {
    const p = store.project;
    const songSecs = engine.duration || 0;
    const lastHit = p.hits.reduce((m, h) => Math.max(m, h.time + (h.length || 0) / p.settings.fps), 0);
    return Math.max(songSecs, songSecs ? 0 : lastHit + 1);
  };
  // Fill a dropdown, keeping what was picked if it's still there (follow: always the
  // fallback instead).
  const fill = (sel, options, fallback, follow = false) => {
    const html = options.join('');
    const keep = follow ? fallback : sel.value;
    if (sel._html !== html) { sel._html = html; sel.innerHTML = html; } // (unchanged: left alone, so an open list stays open)
    if ([...sel.options].some((o) => o.value === keep && !o.disabled)) sel.value = keep;
    else sel.value = fallback;
  };

  function refresh() {
    const p = store.project;
    const total = songSeconds();
    // Size. (Each picture is kept at the video's size while it's made: a size that would
    // need more memory than the page has for your pictures is greyed out: see
    // viewer-memory notes in viewerPanel.js.)
    const nPics = new Set(p.layers.filter((l) => l.viewerImage && !l.video).map((l) => l.viewerImage)).size;
    const tooBig = (s) => s.w * s.h * 4 * nPics > MEMORY_FOR_PICTURES;
    const sizes = sizeChoices(p.settings.width, p.settings.height);
    // (Full size unless the pictures wouldn't fit in memory at that size.)
    const def = [...sizes].reverse().find((s) => !tooBig(s)) || sizes[0];
    fill($('pv-size'), sizes.map((s) => `<option value="${s.w}x${s.h}"${tooBig(s) && s !== sizes[0] ? ' disabled' : ''}>${s.w} × ${s.h}${s.w === even(p.settings.width) ? ' (full size)' : ''}${tooBig(s) && s !== sizes[0] ? ' (too large)' : ''}</option>`), `${def.w}x${def.h}`);
    // Part.
    const tc = (secs) => formatTimecode(secs, p.settings.fps);
    parts = [['all', `Whole song (${tc(total)})`, 0, total]];
    if (hasRanges()) {
      const r = getRanges();
      parts.push(['selection', `Time selection (${tc(r[r.length - 1].end - r[0].start)})`, r[0].start, r[r.length - 1].end]);
    }
    if (hasLoopRange()) {
      const l = getLoop();
      parts.push(['loop', `Loop (${tc(l.end - l.start)})`, l.start, l.end]);
    }
    // Each song section on its own: Chorus 1, Verse 2…
    for (const s of sectionSpans()) {
      parts.push([`section:${s.section.id}`, `${s.section.name} (${tc(s.end - s.start)})`, s.start, s.end]);
    }
    fill($('pv-range'), parts.map(([id, label]) => `<option value="${id}">${label}</option>`), hasRanges() ? 'selection' : 'all', !partPicked);
    // Sound.
    const filter = p.song ? musicFilter(p.song.sides) : false;
    $('pv-audio').checked = filter !== false && audioWanted;
    $('pv-audio').disabled = filter === false;
    $('pv-audio-row').title = filter === false ? 'No audio' : '';
    // Videos without a proxy yet would be missing.
    const waiting = p.layers.filter((l) => l.video && !bestTier(l.video.path, 'high') && !proxyInfo(l.video.path)?.error).map((l) => l.name);
    $('pv-note').hidden = !waiting.length;
    $('pv-note').textContent = waiting.length ? `Proxies still in progress: ${waiting.join(', ')}` : '';
    $('pv-note').classList.toggle('warn', waiting.length > 0);
    $('btn-export-video').disabled = Boolean(running);
  }

  $('pv-audio').addEventListener('change', () => { audioWanted = $('pv-audio').checked; });
  $('pv-range').addEventListener('change', () => { partPicked = true; });
  // Up to date whenever the project changes (once per batch of changes), and just
  // before you pick from a dropdown (the song's length or a proxy may have changed since).
  let queued = false;
  store.on(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; refresh(); });
  });
  for (const id of ['pv-size', 'pv-range']) $(id).addEventListener('pointerdown', refresh);
  $('pv-note').closest('details').addEventListener('pointerenter', refresh);

  // Export Video… (and Ctrl+Shift+M): where to save it, then the video.
  async function open() {
    if (running) return;
    refresh();
    const p = store.project;
    if (songSeconds() <= 0) {
      status.show('Nothing to export', 'warn');
      return;
    }
    const fps = rateFor(p.settings.fps).exact;
    const [w, h] = $('pv-size').value.split('x').map(Number);
    const part = parts.find(([id]) => id === $('pv-range').value) || parts[0];
    const startFrame = Math.max(0, Math.round(part[2] * fps));
    const endFrame = Math.max(startFrame, Math.ceil(part[3] * fps) - 1);
    const name = store.projectPath ? basename(store.projectPath).replace(/\.[^.]+$/, '') : 'Untitled';
    // Named after the project (and the part, when it's one section: "Show Chorus 1").
    const partName = part[0].startsWith('section:') ? ` ${part[1].replace(/ \([^)]*\)$/, '')}` : '';
    const file = `${name}${partName}.mp4`;
    const path = await window.api.saveFileDialog({
      title: 'Export Video',
      defaultPath: store.projectPath ? joinPath(dirname(store.projectPath), file) : file,
      filters: [{ name: 'MP4 (H.264)', extensions: ['mp4'] }],
    });
    if (!path) return;
    const filter = p.song ? musicFilter(p.song.sides) : false;
    const audio = $('pv-audio').checked && p.song && filter !== false
      ? { path: p.song.path, start: startFrame / fps, duration: (endFrame - startFrame + 1) / fps, filter }
      : null;
    await exportVideo({ path, w, h, startFrame, endFrame, audio });
  }

  // ---------- Making the video ----------

  async function exportVideo({ path, w, h, startFrame, endFrame, audio }) {
    const p = store.project;
    const rate = rateFor(p.settings.fps);
    const fps = rate.exact;
    // The "Exporting…" window shows the progress (and Cancel).
    const prog = openProgress({ title: 'Exporting Video', file: basename(path) });
    running = { get cancelled() { return prog.cancelled; } };
    $('btn-export-video').disabled = true;
    const say = (t, frac) => prog.update(t, frac);
    const pictures = new Map(); // path → ImageBitmap at w × h
    const fxCache = new Map(); // layer id → { key, bitmap }
    const lastVideo = new Map(); // layer id → { f, bmp }
    let renderer = null;
    let pending = null; // the frame FFmpeg is still taking (see send below)
    const closeAll = () => {
      for (const b of pictures.values()) b.close?.();
      for (const v of fxCache.values()) v.bitmap?.close?.();
      for (const v of lastVideo.values()) v.bmp?.close?.();
    };
    try {
      // 1. Every picture, shrunk to the video's size (one at a time, like the Viewer).
      const paths = [...new Set(p.layers.filter((l) => l.viewerImage && !l.video).map((l) => l.viewerImage))];
      for (const [k, pic] of paths.entries()) {
        if (running.cancelled) throw new Error('cancelled');
        say(`Getting the pictures ready… ${k + 1} of ${paths.length}`, 0);
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = mediaUrl(pic);
        try {
          await img.decode();
          pictures.set(pic, await createImageBitmap(img, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }));
        } catch { /* (a missing picture is simply not drawn, like in the Viewer) */ }
        img.src = '';
      }
      // 2. FFmpeg.
      const started = await window.api.previewStart({
        out: path, width: w, height: h,
        fpsNum: rate.ntsc ? rate.timebase * 1000 : rate.timebase, fpsDen: rate.ntsc ? 1001 : 1,
        audio,
      });
      if (!started.ok) throw new Error(started.error);
      // 3. Every frame.
      const canvas = new OffscreenCanvas(w, h);
      const g = canvas.getContext('2d', { willReadFrequently: true });
      const lanes = getLanes();
      const total = endFrame - startFrame + 1;
      const t0 = performance.now();
      let lastKey = null; // what the last frame showed (to repeat it when nothing changed)
      const nestScratch = {}; // (the spare canvases groups are mixed on)
      // Handing frames over without waiting for FFmpeg to take each one before drawing the
      // next: the next frame is drawn while FFmpeg compresses the last (one in flight).
      const send = async (go) => {
        if (pending) await pending;
        pending = go();
      };
      const progress = (f) => {
        const done = f - startFrame + 1;
        if (done % 6 === 0 || done === total) {
          const secs = (performance.now() - t0) / 1000;
          const left = (secs / done) * (total - done);
          say(`Frame ${done.toLocaleString()} of ${total.toLocaleString()} · about ${left < 60 ? `${Math.ceil(left)} s` : `${Math.ceil(left / 60)} min`} left`, done / total);
        }
      };
      for (let f = startFrame; f <= endFrame; f++) {
        if (running.cancelled) throw new Error('cancelled');
        // Frame f at its very start, on the project's own frame times (hits sit exactly on
        // f / 29.97, say). The exact NTSC rate (29.97003…) would land a hair before a hit's
        // first frame, so that frame came out dark: every hit a frame late.
        const recipe = frameRecipe(p, (f + 1e-6) / p.settings.fps, lanes);
        // Exactly the same as the last frame (nothing lit, or every light held steady)?
        // Then FFmpeg just gets that frame again: no drawing, no reading the pixels back,
        // no copying them over. (With a few layers, most frames are like that.)
        const frameKey = recipe.draws.map((d) => `${d.layer.id}:${d.kind}:${d.path || d.color || ''}:${d.videoFrame ?? ''}:${d.alpha}/${d.inner}${d.flat ? 'f' : ''}:${d.mode}:${d.group ?? ''}:${d.fx ? JSON.stringify(d.fx) : 0}`).join('|'); // (fx: two hits with different clip effects aren't the same frame)
        if (frameKey === lastKey) {
          await send(() => window.api.previewRepeat());
          progress(f);
          continue;
        }
        lastKey = frameKey;
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = 1;
        g.fillStyle = '#000';
        g.fillRect(0, 0, w, h);
        const items = []; // (mixed like Premiere at the end: groups as nests, video/composite.js)
        for (const d of recipe.draws) {
          if (d.kind === 'solid') {
            items.push({ solid: d.color, x: 0, y: 0, w, h, alpha: d.alpha, inner: d.inner, mode: d.mode, group: d.group });
            continue;
          }
          let pic = null;
          let dw = w;
          let dh = h;
          let key = '';
          if (d.kind === 'video') {
            const tier = bestTier(d.path, 'high');
            if (!tier) continue;
            const last = lastVideo.get(d.layer.id);
            if (last && last.f === d.videoFrame && last.path === d.path) pic = last.bmp;
            else {
              pic = await readFrameBitmap(tier, d.videoFrame);
              if (!pic) continue;
              last?.bmp?.close?.();
              lastVideo.set(d.layer.id, { f: d.videoFrame, path: d.path, bmp: pic });
            }
            // A video shows at its own size (100%), centered, like in Premiere.
            dw = (d.layer.video.width / p.settings.width) * w;
            dh = (d.layer.video.height / p.settings.height) * h;
            key = `video:${d.path}:${d.videoFrame}`;
          } else if (d.kind === 'placeholder') {
            const ph = placeholderFor(p, d.layer);
            pic = ph.canvas;
            key = `ph:${ph.key}`;
          } else {
            pic = pictures.get(d.path);
            if (!pic) continue;
            key = `pic:${d.path}`;
          }
          if (d.fx) {
            // With its effects (made on the graphics card, kept until it changes).
            if (!renderer) {
              try { renderer = new EffectsRenderer(); } catch { renderer = { ok: false }; }
            }
            if (renderer.ok) {
              const sw = d.kind === 'video' ? pic.width : w;
              const sh = d.kind === 'video' ? pic.height : h;
              const fk = `${key}|${sw}x${sh}|${JSON.stringify(d.fx)}`; // (its effects, then the hit's clip effects)
              const have = fxCache.get(d.layer.id);
              if (have?.key === fk) pic = have.bitmap;
              else {
                const out = renderer.render(pic, sw, sh, d.fx);
                if (out) {
                  have?.bitmap?.close?.();
                  fxCache.set(d.layer.id, { key: fk, bitmap: out });
                  pic = out;
                }
              }
            }
          }
          items.push({ pic, x: (w - dw) / 2, y: (h - dh) / 2, w: dw, h: dh, alpha: d.alpha, inner: d.inner, flat: d.flat, mode: d.mode, group: d.group }); // (with the layer's blend mode)
        }
        compositeFrame(g, items, { width: w, height: h, groupModes: recipe.groupModes, groupSolids: recipe.groupSolids, scratch: nestScratch });
        const data = g.getImageData(0, 0, w, h).data;
        await send(() => window.api.previewFrame(new Uint8Array(data.buffer)));
        progress(f);
      }
      if (pending) await pending; // (the last frame)
      // 4. Done: FFmpeg finishes the file.
      say('Finishing…', 1);
      const r = await window.api.previewFinish();
      if (!r.ok) throw new Error(r.error);
      const summary = `${w}×${h} · ${formatTimecode(total / fps, p.settings.fps)}${audio ? ' · with audio' : ''}`;
      status.show(`Exported ${basename(path)}`, 'ok', 5000);
      prog.done({ message: 'Export complete', details: summary, path });
    } catch (err) {
      await pending?.catch?.(() => {}); // (let a frame on its way land before stopping)
      await window.api.previewCancel();
      if (err.message === 'cancelled') {
        prog.close();
        status.show('Export canceled', 'info', 3000);
      } else {
        status.show('Export failed', 'error', 5000);
        prog.done({ title: 'Export Failed', message: 'Export failed', details: String(err.message || err).slice(0, 600), warn: true });
      }
    } finally {
      closeAll();
      running = null;
      refresh();
    }
  }

  refresh();
  return { open, refresh, isRunning: () => Boolean(running) };
}
