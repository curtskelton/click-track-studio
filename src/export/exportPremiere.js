// exportPremiere.js — Project → Export → Export XML (Ctrl+M). Writes:
//
//   My Edit.xml                 the sequence (built by xmeml.js). Every layer is a nested
//                               sequence ("L02 Lightpass 1"), and every hit is a copy of it.
//                               In Premiere it's all sorted into bins: 01 Layer Nests,
//                               02 Audio, 03 Temp Art (04 Solids, 00 Group Nests).
//   What goes inside each layer's nest:
//     – its light pass VIDEO, if it has one: the original file (never the proxy), with its
//       Start at frame and Loop (copies back to back), exactly as the Viewer plays it
//     – its Viewer image, if it has one (the same picture you see here). Used as it is
//       when it's the sequence's size; otherwise a copy stretched to the sequence size
//       (like the Viewer shows it) goes in the media folder.
//     – a Solid Color layer: a Premiere Color Matte in its color ("SOLID L01 Black
//       Solid", in the 04 Solids bin): nothing to write to the media folder
//     – otherwise a placeholder image: flat, in the layer's color, with its name
//       (util/placeholder.js, the same one the Viewer shows with "Use placeholder"):
//       "TEMP L02 Lightpass 1.png" in the media folder (TEMP = still to be replaced).
//   My Edit media/Song (R).wav  only when the song is one side of a stereo file (or a
//                               video): just that audio, so Premiere plays the right thing
//
// In Premiere: File → Import → pick the .xml. Every hit already shows its layer's
// picture. To use something else (your own nest, a video…), double-click the layer's
// nest in the Project panel and drop it in over the picture: every hit on that track
// updates at once, and nothing moves.

import { store, setDirty } from '../state/store.js';
import { XML_EXPORT_DEFAULTS, anySolo } from '../state/project.js';
import { VIDEO_EXTS, media } from '../audio/audioFiles.js';
import { buildXmeml, nestName } from './xmeml.js';
import { encodeWav } from './wav.js';
import { layerColor } from '../util/colors.js';
import { placeholderPng } from '../util/placeholder.js';
import { basename, dirname, extname, joinPath, mediaUrl } from '../util/path.js';
import { status } from '../ui/status.js';
import { ask } from '../ui/askDialog.js';
import { openProgress } from '../ui/progressDialog.js';
import { fpsText } from '../video/videoFrames.js';

// Characters Windows doesn't allow in file names.
const safeName = (s) => String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').trim() || 'Layer';
const withoutExt = (name) => name.replace(/\.[^.]+$/, '');

// A short pause so the Exporting window can redraw between steps. (Not setTimeout: when the
// app is minimized, the browser slows timers down to one a second, and the export with
// them. A message to ourselves is never slowed down.)
const breather = () => new Promise((resolve) => {
  const ch = new MessageChannel();
  ch.port1.onmessage = () => resolve();
  ch.port2.postMessage(0);
});

// ---------- The options (Duplicate Media, Nest Each Layer, Include Stems, Export To) ----------
// The three checkboxes (Duplicate Media, Nest Each Layer, Include Stems) are saved IN THE
// PROJECT (settings.xmlExport), so each project keeps its own. A new project starts with
// the defaults (XML_EXPORT_DEFAULTS in state/project.js): Nest Each Layer on, Duplicate
// Media and Include Stems off. Changing one and exporting counts as a change to the project
// (save it to keep it). Where it was exported is remembered for the rest of the session
// (per project), so exporting again goes to the same place (after asking before
// replacing it).
const lastExport = new Map(); // project file ('' = not saved yet) → the .xml chosen last
function loadOptions() {
  return { ...XML_EXPORT_DEFAULTS, ...(store.project.settings.xmlExport || {}) };
}
function saveOptions(o) {
  const before = loadOptions();
  const next = { linkMedia: o.linkMedia, layerNests: o.layerNests, includeStems: o.includeStems };
  store.project.settings.xmlExport = next;
  if (Object.keys(next).some((k) => next[k] !== before[k])) setDirty(true); // (something to save)
}

// Where an export actually goes: everything in ONE folder named like the file ("My
// Edit\My Edit.xml" and "My Edit\My Edit media"), so it stays together. (Already saving
// inside a folder with that name? Then right there, not a second one inside it.)
function exportPlace(chosen) {
  const name = withoutExt(basename(chosen));
  const outDir = basename(dirname(chosen)) === name ? dirname(chosen) : joinPath(dirname(chosen), name);
  return { name, outDir, xmlPath: joinPath(outDir, `${name}.xml`) };
}

// ---------- The XML part of Project → Export ----------
// The options sit in the panel (no window): the checkboxes save straight into the project,
// Export To shows where it goes (Browse… changes it), and Export XML just exports.
const $ = (id) => document.getElementById(id);
const exportKey = () => store.projectPath || '';
const projectName = () => (store.projectPath ? withoutExt(basename(store.projectPath)) : 'Click Track Edit');
// Export To: last time's place for this project, else next to the project file.
function chosenPlace() {
  return lastExport.get(exportKey()) || (store.projectPath ? joinPath(dirname(store.projectPath), `${projectName()}.xml`) : null);
}

export function refreshXmlPanel() {
  const o = loadOptions();
  const fps = fpsText(store.project.settings.fps);
  $('xml-media-dup').checked = !o.linkMedia; // (Duplicate Media to Export Folder; off = link to the originals)
  $('xml-nests').checked = o.layerNests;
  $('xml-stems').checked = o.includeStems;
  $('xml-stems').disabled = !store.project.stems.length; // (no stems: greyed out)
  const chosen = chosenPlace();
  const el = $('xml-path');
  el.classList.toggle('none', !chosen);
  el.textContent = chosen ? exportPlace(chosen).xmlPath : 'Not set';
  el.title = chosen ? exportPlace(chosen).xmlPath : '';
  $('btn-export-xml').textContent = chosen ? 'Export XML' : 'Export XML…';
  $('btn-export-xml').title = `Export XML (Ctrl+M). Use a ${fps} fps sequence. Mixed frame rates drift.`;
  // Soloed layers: only their tracks arrive switched on, so say so.
  const soloed = store.project.layers.some((l) => l.solo);
  $('xml-solo-note').hidden = !soloed;
  $('xml-solo-note').textContent = 'Solo is on: only soloed tracks will be enabled';
}

// Browse…: pick the file. Cancelling it changes nothing. True when one was picked.
async function browseXml() {
  const picked = await window.api.saveFileDialog({
    title: 'Export XML',
    defaultPath: chosenPlace() || `${projectName()}.xml`,
    filters: [{ name: 'XML (FCP 7)', extensions: ['xml'] }],
  });
  if (picked) {
    lastExport.set(exportKey(), picked);
    refreshXmlPanel();
  }
  return Boolean(picked);
}

export function initXmlPanel() {
  const fromBoxes = () => saveOptions({ linkMedia: !$('xml-media-dup').checked, layerNests: $('xml-nests').checked, includeStems: $('xml-stems').checked });
  for (const id of ['xml-media-dup', 'xml-nests', 'xml-stems']) $(id).addEventListener('change', fromBoxes);
  $('xml-browse').addEventListener('click', () => browseXml());
  let queued = false;
  store.on(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; refreshXmlPanel(); });
  });
  refreshXmlPanel();
}

// Where this export goes, and its options: { linkMedia, layerNests, includeStems, name,
// outDir, xmlPath }, or null (no place picked, or Replace declined).
async function exportTarget() {
  if (!chosenPlace() && !(await browseXml())) return null; // (no place yet: Browse first)
  const place = exportPlace(chosenPlace());
  // Exporting over an earlier export: ask first (it may be open in the editor).
  if (await window.api.exists(place.xmlPath)) {
    const choice = await ask({
      message: `"${basename(place.xmlPath)}" already exists. Replace it?`,
      buttons: ['Replace', 'Cancel'],
    });
    if (choice !== 0) return null;
  }
  lastExport.set(exportKey(), chosenPlace());
  return { ...loadOptions(), ...place };
}

export async function exportPremiereXml(engine) {
  const p = store.project;
  if (!p.hits.length) {
    status.show('No hits to export', 'warn');
    return false;
  }
  if (!p.hits.some((h) => !h.disabled)) {
    status.show('All hits are disabled', 'warn');
    return false;
  }

  // Where to (Export To) and the options, from the panel.
  const options = await exportTarget();
  if (!options) return false;
  const { name, outDir, xmlPath } = options;
  await window.api.makeDir(outDir);

  status.show('Exporting…', 'busy');
  const prog = openProgress({ title: 'Exporting XML', file: basename(xmlPath) });
  const stop = () => {
    prog.close();
    status.show('Export canceled', 'info', 3000);
    return false;
  };
  try {
    const base = withoutExt(basename(xmlPath));
    const mediaDir = joinPath(dirname(xmlPath), `${base} media`);
    // (Made only when something is written into it: with linked media, maybe nothing.)
    let madeMediaDir = false;
    const toMedia = async (name) => {
      if (!madeMediaDir) { await window.api.makeDir(mediaDir); madeMediaDir = true; }
      return joinPath(mediaDir, name);
    };
    let linkedOther = 0; // linked originals that aren't the sequence's size (scaled in Premiere)

    // 1. The picture inside each layer's nest (only for layers that have hits): its
    //    Viewer image if it has one, else a placeholder.
    const { width: W, height: H } = p.settings;
    const used = new Set(p.hits.map((h) => h.layer));
    const placeholders = new Map();
    const takenNames = new Set();
    const uniqueName = (stem) => {
      let name = `${safeName(stem)}.png`;
      for (let n = 2; takenNames.has(name.toLowerCase()); n++) name = `${safeName(stem)} ${n}.png`;
      takenNames.add(name.toLowerCase());
      return name;
    };
    let viewerImages = 0;
    let videos = 0;
    let solids = 0; // Solid Color layers (Color Mattes)
    const missingImages = [];
    // Progress: one step per layer with hits, then the song, then the XML.
    const steps = used.size + 2;
    let step = 0;
    const tick = async (text) => {
      prog.update(text, step / steps);
      step++;
      await breather(); // (let the window redraw)
    };
    for (const [index, layer] of p.layers.entries()) {
      if (!used.has(layer.id)) continue;
      if (prog.cancelled) return stop();
      await tick(`Preparing media… (${step + 1} of ${used.size})`);
      if (layer.video) {
        // Its video, as it is (Premiere reads its transparency from the file itself).
        if (await window.api.exists(layer.video.path)) {
          placeholders.set(layer.id, { video: layer.video, name: basename(layer.video.path), path: layer.video.path, width: layer.video.width, height: layer.video.height });
          videos++;
          continue;
        }
        missingImages.push(layer.name); // (the file is gone: a placeholder instead)
      }
      if (layer.solidColor && !layer.video) {
        // A Solid Color layer: a Premiere Color Matte in its color (xmeml.js).
        placeholders.set(layer.id, { solid: layer.solidColor, name: `SOLID ${nestName(p, index)}`, width: W, height: H });
        solids++;
        continue;
      }
      const picture = layer.viewerImage && !layer.video ? await loadPicture(layer.viewerImage) : null;
      if (layer.viewerImage && !layer.video && !picture) missingImages.push(layer.name);
      if (picture && picture.width === W && picture.height === H) {
        // Already the sequence's size: use the file itself.
        placeholders.set(layer.id, { name: basename(layer.viewerImage), path: layer.viewerImage, width: W, height: H });
        viewerImages++;
      } else if (picture && options.linkMedia) {
        // Another size, linked: the original itself (scaled to fill the frame in its nest).
        placeholders.set(layer.id, { name: basename(layer.viewerImage), path: layer.viewerImage, width: picture.width, height: picture.height });
        viewerImages++;
        linkedOther++;
      } else if (picture) {
        // Another size: a copy stretched to fill the frame, just like the Viewer shows it.
        const name = uniqueName(withoutExt(basename(layer.viewerImage)));
        const path = await toMedia(name);
        await window.api.writeBinary(path, await stretchTo(picture, W, H));
        placeholders.set(layer.id, { name, path, width: W, height: H });
        viewerImages++;
      } else {
        const name = uniqueName(`TEMP ${nestName(p, index)}`);
        const path = await toMedia(name);
        await window.api.writeBinary(path, await placeholderPng({ width: W, height: H, color: layerColor(layer), name: layer.name, animation: Boolean(layer.animation) }));
        placeholders.set(layer.id, { name, path, width: W, height: H });
      }
      picture?.close();
    }

    // 2. The song.
    if (prog.cancelled) return stop();
    await tick('Preparing audio…');
    let song = null;
    if (p.song && engine.songBuffer && !p.song.missing) {
      const buf = engine.songBuffer; // just the music side(s) of the file
      // Only one side is music (the other is a click, or off)? Then write just that side,
      // so Premiere plays exactly what you hear here. Same for the sound of a video file.
      const sides = p.song.sides;
      const oneSide = sides && !(sides.left === 'music' && sides.right === 'music');
      const needsWav = oneSide || VIDEO_EXTS.includes(extname(p.song.path));
      if (needsWav) {
        const side = oneSide ? (sides.left === 'music' ? ' (L)' : sides.right === 'music' ? ' (R)' : '') : '';
        const name = `${safeName(withoutExt(p.song.name))}${side}.wav`;
        const path = await toMedia(name);
        const channels = [];
        for (let c = 0; c < buf.numberOfChannels; c++) channels.push(buf.getChannelData(c));
        await window.api.writeBinary(path, encodeWav(channels, buf.sampleRate));
        song = { name, path, seconds: buf.duration, sampleRate: buf.sampleRate, channels: buf.numberOfChannels };
      } else {
        song = { name: p.song.name, path: p.song.path, seconds: buf.duration, sampleRate: buf.sampleRate, channels: buf.numberOfChannels };
      }
    }

    // The stems (Include Stems): the original files, linked, each on a muted track. (A
    // stem that's really a video: its sound is written as a WAV, like the song's.)
    const stems = [];
    const missingStems = [];
    for (const st of options.includeStems ? p.stems : []) {
      const buf = media.stems.get(st.id)?.buffer;
      if (!buf || st.missing || !(await window.api.exists(st.path))) { missingStems.push(st.name); continue; }
      let path = st.path;
      if (VIDEO_EXTS.includes(extname(st.path))) {
        path = await toMedia(`STEM ${safeName(st.name)} ${st.id}.wav`);
        const channels = [];
        for (let c = 0; c < buf.numberOfChannels; c++) channels.push(buf.getChannelData(c));
        await window.api.writeBinary(path, encodeWav(channels, buf.sampleRate));
      }
      stems.push({ id: st.id, name: st.name, path, seconds: buf.duration, sampleRate: buf.sampleRate, channels: buf.numberOfChannels });
    }

    // 3. The XML itself.
    if (prog.cancelled) return stop();
    await tick('Writing the XML…');
    // Every fade as opacity keyframes, never Cross Dissolves: Premiere reshaped imported
    // dissolves in ways that glitched (2026-11-23), and keyframes are CTS's exact fade.
    const { xml, clipCount, trackCount, groupNests, disabledCount, hiddenTracks, lookMarkers, lookNests, triggered } = buildXmeml({ project: p, placeholders, song, stems, sequenceName: base, groupNests: true, layerNests: options.layerNests, bakeFades: true });
    await window.api.writeText(xmlPath, xml);
    // The details (Show Details), one fact per line. The status bar gets one short line.
    const n = (k, word) => `${k.toLocaleString()} ${word}${k === 1 ? '' : 's'}`;
    const lines = [
      `${n(clipCount, 'clip')} · ${n(trackCount, 'video track')}${groupNests ? ` (${n(groupNests, 'group nest')})` : ''}`,
      triggered ? n(triggered, 'volume trigger') : '',
      solids ? n(solids, 'solid color') : '',
      hiddenTracks ? `${n(hiddenTracks, 'track')} off${anySolo(p) ? ' (solo)' : ''}` : '',
      disabledCount ? n(disabledCount, 'disabled clip') : '',
      stems.length ? `${n(stems.length, 'stem')} (muted)` : '',
      options.linkMedia ? 'Media linked to original files' : '',
      lookMarkers || lookNests ? `Effects to add: see "CTS look" markers (${[lookMarkers ? n(lookMarkers, 'layer') : '', lookNests ? n(lookNests, 'clip look') : ''].filter(Boolean).join(', ')})` : '',
      missingImages.length ? `Missing media (placeholder used): ${missingImages.join(', ')}` : '',
      missingStems.length ? `Missing stems (skipped): ${missingStems.join(', ')}` : '',
    ].filter(Boolean);
    const missing = missingImages.length || missingStems.length;
    const summary = lines.join('\n');
    status.show(missing ? `Exported ${basename(xmlPath)} with missing media` : `Exported ${basename(xmlPath)}`, missing ? 'warn' : 'ok', 5000);
    prog.done({
      message: missing ? 'Export complete with missing media' : 'Export complete',
      details: summary,
      path: xmlPath,
      warn: Boolean(missing),
    });
    return true;
  } catch (err) {
    prog.done({ title: 'Export Failed', message: 'Export failed', details: String(err.message || err), warn: true });
    status.show(`Export failed: ${err.message}`, 'error');
    return false;
  }
}

// A picture file, decoded (or null if it can't be read).
async function loadPicture(path) {
  try {
    const res = await fetch(mediaUrl(path));
    if (!res.ok) return null;
    return await createImageBitmap(await res.blob());
  } catch {
    return null;
  }
}

// A PNG of a picture stretched to width × height (what the Viewer shows).
async function stretchTo(picture, width, height) {
  const canvas = new OffscreenCanvas(width, height);
  const g = canvas.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(picture, 0, 0, width, height);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
}
