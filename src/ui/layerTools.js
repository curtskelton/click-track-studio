// layerTools.js — Things you do to a layer from the timeline's layer names: pick or
// remove its light pass picture or video, delete layers. The timeline's
// right-click menus and its picture icons use these.

import { store } from '../state/store.js';
import * as actions from '../state/actions.js';
import { basename } from '../util/path.js';
import { status } from './status.js';
import { ask } from './askDialog.js';
import { cleanVideo, mismatchText, fpsText, videoFps } from '../video/videoFrames.js';
import { ensureProxies } from '../video/proxies.js';
import { rateFor } from '../export/xmeml.js';
import { PICTURE_EXTS, VIDEO_EXTS } from '../util/newerVersions.js';

// Light pass pictures, and videos (anything FFmpeg can read: ProRes .mov, H.264 / HEVC
// .mp4…). The lists live in util/newerVersions.js, which needs them too.
export const IMAGE_EXTS = PICTURE_EXTS;
export const LIGHT_PASS_VIDEO_EXTS = VIDEO_EXTS;
const IMAGE_FILTERS = [{ name: 'Images', extensions: IMAGE_EXTS }];
const LIGHT_PASS_FILTERS = [
  { name: 'Images and Videos', extensions: [...IMAGE_EXTS, ...LIGHT_PASS_VIDEO_EXTS] },
  { name: 'Images', extensions: IMAGE_EXTS },
  { name: 'Videos', extensions: LIGHT_PASS_VIDEO_EXTS },
];
const extOf = (path) => (String(path).split('.').pop() || '').toLowerCase();
const isImage = (path) => IMAGE_EXTS.includes(extOf(path));
export const isLightPassVideo = (path) => LIGHT_PASS_VIDEO_EXTS.includes(extOf(path));
const NOT_IMAGE = "That isn't an image. Use a PNG, JPG, WebP, GIF or BMP.";
// A layer that gets a picture or video takes the file's name: "Side Wash Blue.png" →
// "Side Wash Blue". (Ctrl+Z undoes both together.)
const nameFromFile = (path) => basename(path).replace(/\.[^.]+$/, '').trim();
const NOT_LIGHT_PASS = 'Unsupported file type';

// ---------- A layer's light pass picture ----------

export async function pickLayerPicture(layerId) {
  const layer = store.layer(layerId);
  if (!layer) return;
  const [path] = await window.api.openFiles({ title: `Choose Media for ${layer.name}`, filters: LIGHT_PASS_FILTERS });
  if (path) setLayerPicture(layerId, path);
}

export function setLayerPicture(layerId, path) {
  if (isLightPassVideo(path)) {
    setLayerVideoFile(layerId, path);
    return;
  }
  if (!isImage(path)) {
    status.show(NOT_LIGHT_PASS, 'warn');
    return;
  }
  const name = nameFromFile(path) || store.layer(layerId)?.name;
  actions.updateLayer(layerId, { viewerImage: path, video: null, placeholder: false, solidColor: null, name }, 'Set light pass picture');
  status.show(`Added ${basename(path)}`, 'ok', 3000);
}

export function removeLayerPicture(layerId) {
  actions.updateLayer(layerId, { viewerImage: null, video: null, placeholder: false, solidColor: null }, 'Remove light pass');
}

// ---------- A layer's light pass video ----------
// FFmpeg reads the video's size, exact frame rate and length. If its frame rate differs
// from the project's, a red warning says so (and what Premiere will do); you can still
// use it. Then its proxies (the small preview copies) start being made.
export async function setLayerVideoFile(layerId, path) {
  const layer = store.layer(layerId);
  if (!layer) return;
  if (!(await window.api.ffmpegPath())) {
    status.show('FFmpeg not found. Videos are not supported.', 'error', 6000);
    return;
  }
  status.show(`Reading ${basename(path)}…`, 'busy');
  const info = await window.api.probeVideo(path);
  if (!info || info.error) {
    status.show(`Couldn't read ${basename(path)}`, 'error', 5000);
    return;
  }
  const video = cleanVideo({ ...info, path, loop: true, start: 0 }); // (Loop on to start: light pass videos are usually loops)
  const seqFps = rateFor(store.project.settings.fps).exact;
  const warning = mismatchText(video, seqFps);
  if (warning) {
    const choice = await ask({
      message: `${basename(path)} has a different frame rate`,
      detail: warning,
      danger: true,
      buttons: ['Use Anyway', 'Cancel'],
    });
    if (choice !== 0) {
      status.show('');
      return;
    }
  }
  actions.setLayerVideo(layerId, video, nameFromFile(path)); // (the layer takes the file's name)
  ensureProxies(video);
  status.show(`Added ${basename(path)} · creating proxy…`, 'ok', 4000);
  // A video on a synced layer: keep it synced (the usual, highlighted; Enter or Esc), or
  // make it un-synced (each hit plays it from the start)?
  if (!store.layer(layerId)?.animation) {
    const choice = await ask({
      message: `Keep ${layer.name} synced to the song?`,
      detail: 'Synced: hits show the video in time with the song.\nUn-synced: each hit plays the video from its start.',
      buttons: ['Keep Synced', 'Make Un-synced'],
      cancelId: 0,
    });
    if (choice === 1) {
      actions.setLayersAnimation([layerId], true);
      status.show(`${layer.name} set to un-synced · creating proxy…`, 'ok', 4000);
    }
  }
}

// ---------- Deleting layers ----------

export async function confirmDeleteLayers(ids) {
  const layers = ids.map((id) => store.layer(id)).filter(Boolean);
  if (!layers.length) return;
  const gone = new Set(layers.map((l) => l.id));
  const hits = store.project.hits.filter((h) => gone.has(h.layer)).length;
  const one = layers.length === 1 ? layers[0].name : null;
  if (hits) {
    const choice = await ask({
      message: one ? `Delete "${one}"?` : `Delete ${layers.length} layers?`,
      detail: `${hits} hit${hits === 1 ? '' : 's'} will also be deleted.`,
      buttons: ['Delete', 'Cancel'],
    });
    if (choice !== 0) return;
  }
  actions.removeLayers([...gone]);
  status.show(`Deleted ${one ? `"${one}"` : `${layers.length} layers`}`, 'info');
}
