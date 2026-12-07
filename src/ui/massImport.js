// massImport.js — Import many light pass pictures / videos at once (Project panel →
// Import, or drop several files on the timeline's layer names). Each file gets its own
// layer, named after the file: EMPTY layers are filled first (no picture or video, no
// hits, not locked: like the blank ones a new project starts with), lowest first; the
// rest become new layers on top of the layers you have.
//
// The files are put in name order, the way people number them ("Pass 2" before
// "Pass 10"): the first file is the lowest of the new layers (so its L number is the
// lowest too). (To change their order afterwards, drag their L numbers up or down.)
//
// Videos: their frame rate is checked first (one red warning for all that differ), their
// proxies start being made, and at the end one question: keep them synced (the usual,
// highlighted) or make them un-synced layers?
// The import is one Ctrl+Z.

import { store } from '../state/store.js';
import * as actions from '../state/actions.js';
import { basename } from '../util/path.js';
import { status } from './status.js';
import { ask } from './askDialog.js';
import { IMAGE_EXTS, LIGHT_PASS_VIDEO_EXTS, isLightPassVideo } from './layerTools.js';
import { cleanVideo, mismatchText } from '../video/videoFrames.js';
import { ensureProxies } from '../video/proxies.js';
import { rateFor } from '../export/xmeml.js';
import { autosaveNow } from '../io/projectFile.js';

const extOf = (path) => (String(path).split('.').pop() || '').toLowerCase();
const isImage = (path) => IMAGE_EXTS.includes(extOf(path));
const nameFromFile = (path) => basename(path).replace(/\.[^.]+$/, '').trim();

// Name order, with numbers counted as numbers: "Pass 2" < "Pass 10" (a plain sort would
// put "Pass 10" first). Ignores upper / lower case.
export function sortByName(paths) {
  return [...paths].sort((a, b) => basename(a).localeCompare(basename(b), undefined, { numeric: true, sensitivity: 'base' }));
}

// The file picker: several at once.
export async function pickFilesToImport() {
  const paths = await window.api.openFiles({
    title: 'Import Layers',
    multi: true,
    filters: [
      { name: 'Images and Videos', extensions: [...IMAGE_EXTS, ...LIGHT_PASS_VIDEO_EXTS] },
      { name: 'Images', extensions: IMAGE_EXTS },
      { name: 'Videos', extensions: LIGHT_PASS_VIDEO_EXTS },
    ],
  });
  if (paths.length) await importFilesAsLayers(paths);
}

// paths: the files, in any order. Returns the new layers (bottom first), or [].
export async function importFilesAsLayers(paths) {
  const usable = sortByName(paths.filter((p) => isImage(p) || isLightPassVideo(p)));
  const skipped = paths.length - usable.length;
  if (!usable.length) {
    status.show('No supported files', 'warn', 3000);
    return [];
  }

  // 1. Videos: read each one (size, exact frame rate, length).
  const items = [];
  const unreadable = [];
  const mismatched = [];
  const hasVideos = usable.some(isLightPassVideo);
  if (hasVideos && !(await window.api.ffmpegPath())) {
    status.show('FFmpeg not found. Videos skipped.', 'warn', 5000);
  }
  const ffmpeg = hasVideos && (await window.api.ffmpegPath());
  const seqFps = rateFor(store.project.settings.fps).exact;
  for (const [k, path] of usable.entries()) {
    if (isImage(path)) {
      items.push({ name: nameFromFile(path), viewerImage: path });
      continue;
    }
    if (!ffmpeg) { unreadable.push(basename(path)); continue; }
    status.show(`Reading ${basename(path)}… (${k + 1} of ${usable.length})`, 'busy');
    const info = await window.api.probeVideo(path);
    if (!info || info.error) { unreadable.push(basename(path)); continue; }
    const video = cleanVideo({ ...info, path, loop: true, start: 0 }); // (Loop on to start: light pass videos are usually loops)
    const warning = mismatchText(video, seqFps);
    if (warning) mismatched.push({ name: basename(path), warning });
    items.push({ name: nameFromFile(path), video, mismatch: Boolean(warning) });
  }

  // 2. Videos at another frame rate: one red warning for all of them.
  if (mismatched.length) {
    const list = mismatched.slice(0, 6).map((m) => `• ${m.name}`).join('\n') + (mismatched.length > 6 ? `\n…and ${mismatched.length - 6} more` : '');
    const choice = await ask({
      message: `${mismatched.length === 1 ? 'A video has' : `${mismatched.length} videos have`} a different frame rate`,
      detail: `${list}\n\n${mismatched[0].warning}`,
      danger: true,
      buttons: ['Import Anyway', mismatched.length === items.length ? 'Cancel' : 'Skip Videos', ...(mismatched.length === items.length ? [] : ['Cancel'])],
    });
    const cancelled = choice === (mismatched.length === items.length ? 1 : 2);
    if (cancelled) { status.show(''); return []; }
    if (choice === 1) for (let i = items.length - 1; i >= 0; i--) if (items[i].mismatch) items.splice(i, 1);
  }
  if (!items.length) { status.show('Nothing to import', 'warn'); return []; }

  // 3. In they go: one Ctrl+Z.
  const { layers, filled } = actions.importLayers(items.map(({ name, viewerImage = null, video = null }) => ({ name, viewerImage, video })));
  for (const it of items) if (it.video) ensureProxies(it.video);
  timelinePick(layers);
  autosaveNow(); // (kept safe right away, not in a few seconds)
  const notes = [
    skipped ? `${skipped} unsupported` : '',
    unreadable.length ? `${unreadable.length} unreadable` : '',
  ].filter(Boolean).join('; ');
  const added = layers.length - filled;
  const where = filled && added ? ` (${filled} into empty layers, ${added} new)` : filled ? ' into empty layers' : '';
  status.show(`Imported ${layers.length} light pass${layers.length === 1 ? '' : 'es'}${notes ? ` (${notes})` : ''}`, notes ? 'warn' : 'ok', 4000);

  // 4. Videos: keep them synced (the usual)? (One question for all of them; Enter or Esc
  //    keeps them synced.)
  const videoLayers = layers.filter((l) => l.video);
  if (videoLayers.length) {
    const one = videoLayers.length === 1;
    const choice = await ask({
      message: one ? `Keep ${videoLayers[0].name} synced to the song?` : `Keep the ${videoLayers.length} video layers synced to the song?`,
      detail: 'Synced: hits show the video in time with the song.\nUn-synced: each hit plays the video from its start.',
      buttons: ['Keep Synced', 'Make Un-synced'],
      cancelId: 0,
    });
    if (choice === 1) actions.setLayersAnimation(videoLayers.map((l) => l.id), true);
  }
  return layers;
}

// (Import → Import Layers… in the menu bar runs pickFilesToImport; dropping several files
// on the timeline's layer names runs importFilesAsLayers.)

// Select the new layers in the layer names (so they're easy to spot, move or group).
function timelinePick(layers) {
  store.layerSelection.clear();
  for (const l of layers) store.layerSelection.add(l.id);
  store.activeLayerId = layers[layers.length - 1]?.id ?? store.activeLayerId;
  store.emit('layerSelection');
}
