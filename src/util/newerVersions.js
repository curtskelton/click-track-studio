// newerVersions.js — Finds newer versions of the layers' light pass files (Project panel →
// Import → Find newer versions…). If a layer uses "Side Wash_v01.png" and the same folder
// now has "Side Wash_v03.png", that's a newer version.
//
// Version numbers are read the same way as Increment and Save does (util/versionName.js):
//   Wash_v01, Wash_V02, Wash v3, Wash-v04, Wash_V05_brighter (a tag after the number)
// all belong to "Wash". The letter case of the name doesn't matter. A file with no number
// ("Wash.png") counts as version 1, so Wash_v02 is newer than it.
//
// The newer file must be the same kind (a picture for a picture, a video for a video),
// but may have another extension (a .png can become a .jpg). If several are newer, the
// HIGHEST number wins (with the same extension as before first, if there's a tie).
//
// This file has no browser-specific code, so it can be tested on its own with Node.

import { parseVersion } from './versionName.js';
import { basename, dirname, joinPath, extname } from './path.js';

export const PICTURE_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'];
export const VIDEO_EXTS = ['mov', 'mp4', 'm4v', 'mxf', 'avi', 'mkv', 'webm', 'mpg', 'mpeg', 'wmv', 'mts', 'm2ts', 'mj2'];

const withoutExt = (name) => name.replace(/\.[^.]+$/, '');
const kindOf = (name) => (PICTURE_EXTS.includes(extname(name)) ? 'picture' : VIDEO_EXTS.includes(extname(name)) ? 'video' : null);

// The newest version of one file among `names` (the file names in its folder), or null.
// Returns { name, number } of the newer file.
export function newestVersionOf(file, names) {
  const own = basename(file);
  const kind = kindOf(own);
  if (!kind) return null;
  const cur = parseVersion(withoutExt(own));
  const stem = cur.stem.trim().toLowerCase();
  let best = null;
  for (const name of names) {
    if (name.toLowerCase() === own.toLowerCase() || kindOf(name) !== kind) continue;
    const v = parseVersion(withoutExt(name));
    if (v.number <= Math.max(cur.number, 1) || v.stem.trim().toLowerCase() !== stem) continue;
    const sameExt = extname(name) === extname(own);
    if (!best || v.number > best.number || (v.number === best.number && sameExt && !best.sameExt)) {
      best = { name, number: v.number, sameExt };
    }
  }
  return best && { name: best.name, number: best.number };
}

// Every layer whose file has a newer version. listDir(folder) → file names (async).
// Returns [{ layerId, kind: 'picture' | 'video', from, to, fromNumber, toNumber }], in the
// order of the layers (bottom first).
export async function findNewerVersions(layers, listDir) {
  const folders = new Map(); // folder → its file names (each folder read once)
  const found = [];
  for (const layer of layers) {
    const from = layer.video?.path || layer.viewerImage;
    if (!from) continue;
    const dir = dirname(from);
    if (!folders.has(dir)) folders.set(dir, await listDir(dir));
    const newer = newestVersionOf(from, folders.get(dir));
    if (!newer) continue;
    found.push({
      layerId: layer.id,
      kind: layer.video ? 'video' : 'picture',
      from,
      to: joinPath(dir, newer.name),
      fromNumber: Math.max(parseVersion(withoutExt(basename(from))).number, 1),
      toNumber: newer.number,
    });
  }
  return found;
}
