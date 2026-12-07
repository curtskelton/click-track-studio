// videoSettings.js — The small "Video Settings" window for layers with a light pass video
// (right-click a layer's picture icon or name → Video Settings…). Just the essentials,
// the things that import into Premiere cleanly:
//   • Loop           when the video ends, it starts again (copies placed back to back).
//                    On to start, for every video you import.
//   • Start at frame the video starts from this frame of itself
// It also shows the video's details, a red note if its frame rate differs from the
// project's (what Premiere will do about it), and its proxies (the preview copies: ready
// / being made / skipped because they'd be over the size limit, which is set in the
// Project panel → Sequence).
//
// SEVERAL LAYERS AT ONCE: select their names (Shift / Ctrl+click), then right-click one
// → Video Settings…. The window then works on all of their videos: Loop and Start at
// frame go to every one (a box that's different between them shows as mixed until you
// set it), and Remake / Delete Proxies do every video. One undo step per change.
//
// It floats (drag it by its title); ✕ or Esc closes it. Changes are undo steps.

import { store } from '../state/store.js';
import * as actions from '../state/actions.js';
import { rateFor } from '../export/xmeml.js';
import { fpsText, videoFps, mismatchText } from '../video/videoFrames.js';
import { proxyInfo, ensureProxies, deleteProxies, TIER_LABELS } from '../video/proxies.js';
import { makeFloating, placeUnder } from './floatPanel.js';
import { basename } from '../util/path.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const mb = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${Math.max(0.1, bytes / 1e6).toFixed(1)} MB`);

export function initVideoSettings() {
  const panel = $('video-panel');
  const body = $('video-body');
  makeFloating(panel, $('video-head'));
  let layerIds = []; // the layers it's working on

  body.innerHTML = `
    <div class="vs-file" id="vs-file"></div>
    <div class="vs-info" id="vs-info"></div>
    <p class="vs-warn" id="vs-warn" hidden></p>
    <p class="vs-note" id="vs-size" hidden></p>
    <label class="vs-row" title="Loop video">
      <span>Loop</span><input type="checkbox" id="vs-loop">
    </label>
    <label class="vs-row" title="In point">
      <span>Start at frame</span>
      <span class="vs-start"><input type="number" id="vs-start" min="0" step="1" value="0"><em id="vs-of"></em></span>
    </label>
    <div class="fx-divider"></div>
    <div class="vs-proxies-head"><span>Proxies</span><em>Preview only. Export uses originals.</em></div>
    <div id="vs-proxies" class="vs-proxies"></div>
    <p class="vs-note" id="vs-alpha" hidden>Transparency not available for preview.</p>
    <p class="vs-note">Max proxy size is set in the Project panel.</p>
    <div class="vs-buttons">
      <button class="btn small" id="vs-remake">Remake Proxies</button>
      <button class="btn small ghost" id="vs-delete">Delete Proxies</button>
    </div>`;

  // The layers (still there, still with a video), and their videos (each file once: two
  // layers can use the same video).
  const layers = () => layerIds.map((id) => store.layer(id)).filter((l) => l?.video);
  const videos = () => {
    const seen = new Map();
    for (const l of layers()) if (!seen.has(l.video.path)) seen.set(l.video.path, l.video);
    return [...seen.values()];
  };
  const ids = () => layers().map((l) => l.id);

  $('vs-loop').addEventListener('change', (e) => actions.updateVideoSettings(ids(), { loop: e.target.checked }));
  const start = $('vs-start');
  const setStart = (live) => () => {
    if (start.value === '') return; // (mixed, nothing typed yet)
    actions.updateVideoSettings(ids(), { start: Math.max(0, Math.round(Number(start.value) || 0)) }, { live });
  };
  start.addEventListener('input', setStart(true));
  start.addEventListener('change', () => { setStart(true)(); actions.endLive(); });
  $('vs-remake').addEventListener('click', () => {
    for (const v of videos()) ensureProxies(v, { remake: true }); // (made one after another)
  });
  $('vs-delete').addEventListener('click', () => {
    for (const v of videos()) deleteProxies(v.path);
  });
  $('video-close').addEventListener('click', close);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden && !document.querySelector('dialog[open]')) close();
  });

  function render() {
    if (panel.hidden) return;
    const list = layers();
    if (!list.length) {
      close();
      return;
    }
    const vids = videos();
    const one = list.length === 1;
    const v = list[0].video;
    const p = store.project;
    const seqFps = rateFor(p.settings.fps).exact;
    $('video-target').textContent = one ? list[0].name : `${list.length} layers`;
    $('video-target').title = one ? '' : list.map((l) => l.name).join(', ');

    // The file(s) and details.
    if (vids.length === 1) {
      $('vs-file').textContent = basename(v.path);
      $('vs-file').title = v.path;
      const secs = v.frames / videoFps(v);
      $('vs-info').textContent = `${v.width}×${v.height} · ${fpsText(videoFps(v))} fps · ${v.frames} frames (${secs.toFixed(2)} s)${v.codec ? ` · ${v.codec}` : ''}${v.alpha ? ' · with transparency' : ''}${one ? '' : ` · used by ${list.length} layers`}`;
    } else {
      $('vs-file').textContent = `${vids.length} videos`;
      $('vs-file').title = vids.map((x) => x.path).join('\n');
      $('vs-info').textContent = vids.map((x) => basename(x.path)).join(' · ');
    }
    // Frame rate notes: each video that differs from the project's.
    const warns = vids.map((x) => [x, mismatchText(x, seqFps)]).filter(([, w]) => w);
    $('vs-warn').hidden = !warns.length;
    $('vs-warn').textContent = vids.length === 1 ? warns[0]?.[1] || '' : warns.map(([x, w]) => `${basename(x.path)}: ${w}`).join('\n');
    const { width: W, height: H } = p.settings;
    const odd = vids.filter((x) => x.width !== W || x.height !== H);
    $('vs-size').hidden = !odd.length;
    $('vs-size').textContent = !odd.length ? ''
      : vids.length === 1 ? `Not sequence size (${W}×${H}). Shown at 100%, centered.`
        : `${odd.length === vids.length ? 'None match' : `${odd.length} don't match`} sequence size (${W}×${H}). Shown at 100%, centered.`;

    // Loop and Start at frame: one value, or mixed.
    const loops = new Set(list.map((l) => l.video.loop));
    const loopBox = $('vs-loop');
    loopBox.indeterminate = loops.size > 1;
    loopBox.checked = loops.size === 1 && loops.has(true);
    loopBox.parentElement.title = loops.size > 1
      ? 'Mixed. Click to set all.'
      : 'Loop video';
    const starts = new Set(list.map((l) => l.video.start));
    const frames = new Set(list.map((l) => l.video.frames));
    const maxStart = Math.min(...list.map((l) => l.video.frames - 1));
    start.max = String(Math.max(...list.map((l) => l.video.frames - 1)));
    start.placeholder = starts.size > 1 ? 'mixed' : '';
    if (document.activeElement !== start) start.value = starts.size === 1 ? String(v.start) : '';
    $('vs-of').textContent = frames.size === 1 ? `of ${v.frames - 1}` : `(up to ${maxStart} in all)`;
    start.parentElement.parentElement.title = list.length > 1
      ? 'In point for all selected videos'
      : 'In point';

    // Proxies: each size's state (for several videos: how many are ready).
    const infos = vids.map((x) => proxyInfo(x.path));
    const making = infos.find((i) => i?.making)?.making || null;
    const rows = ['low', 'medium', 'high'].map((t) => {
      let text;
      if (vids.length === 1) {
        const info = infos[0];
        const ti = info?.manifest?.tiers?.[t];
        if (ti?.file) text = `<span class="ok">ready</span> · ${ti.width}×${ti.height} · ${mb(ti.bytes)}`;
        else if (ti?.skipped) text = `<span class="skip">skipped: ${esc(ti.skipped)}</span>${ti.estimate ? ` (about ${mb(ti.estimate)})` : ''}`;
        else if (making && making.stage.includes(t)) text = `<span class="busy">making… ${making.percent}%</span>`;
        else if (info?.error) text = `<span class="skip">${esc(info.error)}</span>`;
        else text = '<span class="wait">waiting</span>';
      } else {
        const tiers = infos.map((i) => i?.manifest?.tiers?.[t]);
        const ready = tiers.filter((ti) => ti?.file).length;
        const skipped = tiers.filter((ti) => !ti?.file && ti?.skipped).length;
        const busy = infos.some((i) => i?.making?.stage.includes(t));
        const parts = [`<span class="${ready === vids.length ? 'ok' : 'wait'}">${ready} of ${vids.length} ready</span>`];
        if (skipped) parts.push(`<span class="skip">${skipped} skipped</span>`);
        if (busy) parts.push('<span class="busy">making…</span>');
        text = parts.join(' · ');
      }
      return `<div class="vs-proxy"><b>${TIER_LABELS[t]}</b><span>${text}</span></div>`;
    });
    $('vs-proxies').innerHTML = rows.join('');
    $('vs-alpha').hidden = !vids.some((x) => x.alpha);
    const many = vids.length > 1;
    $('vs-remake').disabled = infos.some((i) => i?.making);
    $('vs-remake').title = many
      ? `Remake proxies for ${vids.length} videos`
      : 'Remake proxies';
    $('vs-delete').disabled = infos.some((i) => i?.making) || !infos.some((i) => Object.values(i?.manifest?.tiers || {}).some((ti) => ti?.file));
    $('vs-delete').title = many
      ? `Delete proxies for ${vids.length} videos`
      : 'Delete proxies. Rebuilt when needed.';
  }

  // Open it for one layer or a list of them (only the ones with a video count), near
  // (x, y) on screen.
  function open(idOrIds, x, y) {
    layerIds = Array.isArray(idOrIds) ? idOrIds.slice() : [idOrIds];
    if (!layers().length) return;
    const wasHidden = panel.hidden;
    panel.hidden = false;
    if (wasHidden) placeUnder(panel, { left: x + 12, bottom: y - 40 });
    render();
  }
  function close() {
    panel.hidden = true;
    layerIds = [];
  }

  store.on((kind) => {
    if (['layers', 'project', 'undo', 'proxies', 'settings'].includes(kind)) render();
  });

  return { open, close, targets: () => ids() };
}
