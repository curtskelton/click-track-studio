// newerVersionsDialog.js — Import → Find Newer Versions… (the menu bar): looks for
// newer versions of every layer's light pass file (see util/newerVersions.js) and lists
// them, each with a tick box, so you can swap in all of them or just some. Swapping keeps
// each layer's hits, look, effects and settings; only its file changes. A layer named
// after its old file takes the new file's name. One Ctrl+Z undoes the lot.
//
// Videos are read again (size, frame rate, length) and keep their Loop / Start settings;
// their proxies (preview copies) start being made.

import { store } from '../state/store.js';
import * as actions from '../state/actions.js';
import { basename } from '../util/path.js';
import { findNewerVersions } from '../util/newerVersions.js';
import { status } from './status.js';
import { cleanVideo, mismatchText } from '../video/videoFrames.js';
import { ensureProxies } from '../video/proxies.js';
import { rateFor, nestName } from '../export/xmeml.js';

const $ = (id) => document.getElementById(id);
const nameFromFile = (path) => basename(path).replace(/\.[^.]+$/, '').trim();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;


// Look, then show what was found (or say there's nothing newer).
export async function findAndOffer() {
  const p = store.project;
  const withFiles = p.layers.filter((l) => l.video?.path || l.viewerImage);
  if (!withFiles.length) {
    status.show('No media to check', 'info', 3000);
    return [];
  }
  status.show('Checking for newer versions…', 'busy');
  const found = await findNewerVersions(withFiles, (dir) => window.api.listDir(dir));
  if (!found.length) {
    status.show('All media is up to date', 'ok', 3000);
    return [];
  }
  status.show('');
  const picked = await pick(found);
  if (picked.length) await useVersions(picked);
  return picked;
}

// The list, with tick boxes. Resolves with the ticked ones ([] if cancelled).
function pick(found) {
  const dlg = $('versions-dialog');
  const p = store.project;
  const list = $('versions-list');
  list.innerHTML = '';
  // Top to bottom, like the timeline.
  for (const f of [...found].reverse()) {
    const layer = store.layer(f.layerId);
    const row = document.createElement('label');
    row.className = 'ver-row';
    row.innerHTML = '<input type="checkbox" checked><span class="ver-layer"></span><span class="ver-files"><span class="ver-from"></span> → <strong class="ver-to"></strong></span>';
    row.querySelector('.ver-layer').textContent = nestName(p, p.layers.indexOf(layer));
    row.querySelector('.ver-from').textContent = basename(f.from);
    row.querySelector('.ver-to').textContent = basename(f.to);
    row.title = `${f.from}\n→ ${f.to}`;
    row.dataset.layerId = f.layerId;
    list.appendChild(row);
  }
  const boxes = () => [...list.querySelectorAll('input[type="checkbox"]')];
  const ok = $('versions-use');
  const update = () => {
    const n = boxes().filter((b) => b.checked).length;
    ok.textContent = n ? `Use ${plural(n, 'Newer Version')}` : 'Use Newer Versions';
    ok.disabled = n === 0;
  };
  $('versions-sub').textContent = `${found.length === 1 ? '1 layer has' : `${found.length} layers have`} a newer file`;
  update();
  dlg.showModal();

  return new Promise((resolve) => {
    const finish = (result) => {
      list.removeEventListener('change', update);
      $('versions-all').onclick = $('versions-none').onclick = ok.onclick = $('versions-cancel').onclick = null;
      dlg.removeEventListener('cancel', onCancel);
      dlg.close();
      resolve(result);
    };
    const onCancel = (e) => { e.preventDefault(); finish([]); };
    list.addEventListener('change', update);
    $('versions-all').onclick = () => { boxes().forEach((b) => { b.checked = true; }); update(); };
    $('versions-none').onclick = () => { boxes().forEach((b) => { b.checked = false; }); update(); };
    $('versions-cancel').onclick = () => finish([]);
    ok.onclick = () => {
      const ticked = new Set([...list.querySelectorAll('.ver-row')].filter((r) => r.querySelector('input').checked).map((r) => Number(r.dataset.layerId)));
      finish(found.filter((f) => ticked.has(f.layerId)));
    };
    dlg.addEventListener('cancel', onCancel);
  });
}

// Swap the files in (one undo step).
async function useVersions(picked) {
  const seqFps = rateFor(store.project.settings.fps).exact;
  const changes = [];
  const unreadable = [];
  const otherRate = [];
  const ffmpeg = picked.some((f) => f.kind === 'video') && (await window.api.ffmpegPath());
  for (const [k, f] of picked.entries()) {
    const layer = store.layer(f.layerId);
    if (!layer) continue;
    // A layer named after its file takes the new file's name.
    const name = layer.name === nameFromFile(f.from) ? nameFromFile(f.to) : null;
    if (f.kind === 'picture') {
      changes.push({ layerId: f.layerId, viewerImage: f.to, name });
      continue;
    }
    if (!ffmpeg) { unreadable.push(basename(f.to)); continue; }
    status.show(`Reading ${basename(f.to)}… (${k + 1} of ${picked.length})`, 'busy');
    const info = await window.api.probeVideo(f.to);
    if (!info || info.error) { unreadable.push(basename(f.to)); continue; }
    // Its own size, frame rate and length; the layer's Loop / Start settings carry on.
    const video = cleanVideo({ ...info, path: f.to, loop: layer.video?.loop, start: layer.video?.start });
    if (mismatchText(video, seqFps)) otherRate.push(basename(f.to));
    changes.push({ layerId: f.layerId, video, name });
  }
  const n = actions.replaceLayerFiles(changes);
  for (const c of changes) if (c.video) ensureProxies(c.video);
  const notes = [
    unreadable.length ? `couldn't read ${unreadable.join(', ')}` : '',
    otherRate.length ? `${otherRate.join(', ')} ${otherRate.length === 1 ? 'has' : 'have'} a different frame rate than the sequence` : '',
  ].filter(Boolean).join('; ');
  status.show(`Updated ${plural(n, 'layer')}${notes ? ` (${notes})` : ''}`, notes ? 'warn' : 'ok', 4000);
}
