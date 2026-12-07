// app.js — The starting point of the page. Creates each part of the app and wires
// them together: audio engine, the four panels (Project, Viewer, Hits, Timeline), the resizable layout, keyboard, menus and files.
//
// New concept — modules: each file "exports" the things other files may use, and
// "imports" what it needs. That's how the code is split into small, focused files.

import { store } from './state/store.js';
import * as actions from './state/actions.js';
import { lateHits } from './state/lateHits.js';
import { AudioEngine } from './audio/engine.js';
import { Timeline } from './timeline/timeline.js';
import { initLayout } from './ui/layout.js';
import { initProjectPanel } from './ui/projectPanel.js';
import { initViewerPanel } from './ui/viewerPanel.js';
import { initHitsPanel } from './ui/hitsPanel.js';
import { initEffectsPopup } from './ui/effectsPopup.js';
import { initVideoSettings } from './ui/videoSettings.js';
import { initProxies } from './video/proxies.js';
import { initProxyList } from './ui/proxyList.js';
import { initBeatsSection } from './ui/beatsSection.js';
import { initTransportBar, snapSelectedWithMessage, toggleSnap, toggleMetronome, toggleMuteAll } from './ui/transportBar.js';
import { initMetronome } from './audio/metronome.js';
import { initConstantBeatPanel } from './ui/constantBeatPanel.js';
import { showContextMenu } from './ui/contextMenu.js';
import { initTimelineMenus } from './ui/timelineMenus.js';
import { placeUnder } from './ui/floatPanel.js';
import { pickLayerPicture, setLayerPicture } from './ui/layerTools.js';
import { importFilesAsLayers, pickFilesToImport } from './ui/massImport.js';
import { findAndOffer as findNewerVersions } from './ui/newerVersionsDialog.js';
import { ask } from './ui/askDialog.js';
import { installKeyboard } from './input/keyboard.js';
import { installScrubNumbers } from './ui/scrubNumbers.js';
import { snapToFrame, floorToFrame, formatTimecode } from './util/time.js';
import { barBeat } from './util/grid.js';
import { nextPatternStart } from './util/pattern.js';
import * as files from './io/projectFile.js';
import * as audioFiles from './audio/audioFiles.js';
import { exportPremiereXml, initXmlPanel } from './export/exportPremiere.js';
import { mainTrackCount } from './export/xmeml.js';
import { initPreviewExport } from './export/previewExport.js';
import { initShortcutsDialog } from './ui/shortcutsDialog.js';
import { getTour } from './ui/tour.js';
import { versionLabel } from './ui/newProjectDialog.js';
import { setAudioSource } from './audio/volumeLevels.js';
import { initVolumeTriggerPanel } from './ui/volumeTriggerPanel.js';
import { status } from './ui/status.js';
import { copyEffectsKey, pasteEffectsKey } from './ui/effectsClipboard.js';
import { initSectionMenus } from './ui/sectionMenus.js';
import * as sections from './state/sections.js';
import { initStemsList } from './ui/stemsList.js';
import { syncStemsAfterUndo, toggleStem, removeStem, moveStem } from './audio/stems.js';
import { initQuickFillPanel } from './ui/quickFillPanel.js';
import { initContinuePatternPanel } from './ui/continuePatternPanel.js';
import * as timeRanges from './state/timeRanges.js';
import { selectedLayers } from './ui/patternChoices.js';
import { initSlipsPanel } from './ui/slipsPanel.js';
import { initFpsMeter } from './ui/fpsMeter.js';

const engine = new AudioEngine();
const layout = initLayout();

// Volume triggers (audio/volumeLevels.js) listen to the song's music side(s) (what the
// engine plays as the song: never the click) or to a stem.
setAudioSource((source) => {
  const stem = /^stem:(\d+)$/.exec(source);
  const buffer = source === 'song' ? engine.songBuffer : stem ? audioFiles.media.stems.get(Number(stem[1]))?.buffer : null;
  if (!buffer) return null;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  return { channels, rate: buffer.sampleRate, id: buffer };
});
const timeline = new Timeline(document.getElementById('timeline'), {
  engine,
  // Clicking / scrubbing the ruler: the playhead goes to the nearest whole frame.
  onSeek: (t) => seekAndScrub(snapToFrame(t, store.project.settings.fps)),
  onContextMenu: (where) => showLaneMenu(where),
  onNameSection: (where) => sectionMenus.nameSection(where),
  // The picture icon on a layer's name (its light pass), and pictures
  // dropped there.
  onPicture: ({ layer }) => pickLayerPicture(layer.id),
  onDropPicture: ({ layer, path }) => setLayerPicture(layer.id, path),
  onDropFiles: (paths) => importFilesAsLayers(paths), // several files: one new layer each
  // The color bar on the left of a layer's (or group's) name: pick its color.
  onColorBar: ({ ids, clientX, clientY }) => menus.showColorPicker(ids, clientX, clientY),
  // A layer's fx switch: right-click it (or click it when there are no effects yet).
  onEffects: ({ ids, clientX, clientY }) => fxPopup.open(ids, clientX, clientY),
  // The blend mode menu on a layer's name (next to its eye).
  onBlendMenu: ({ ids, groupId, clientX, clientY }) => (groupId != null ? menus.showGroupBlendPicker(groupId, clientX, clientY) : menus.showBlendPicker(ids, clientX, clientY)),
});
// The app's version, bottom left of the status bar: "2.0.0-beta.1" → "CTS Beta 2.1" (the
// same label as the start screen's).
// (Written so it can never get in the way: if it can't be read, nothing is shown.)
try {
  window.api.appVersion?.().then((v) => {
    const label = versionLabel(v);
    const el = document.getElementById('app-version');
    if (label && el) el.textContent = `CTS ${label}`;
  }).catch(() => { /* not important */ });
} catch { /* not important */ }

initProjectPanel({ engine });                                               // panel 1
initBeatsSection({ engine });                                               // panel 1: Beats & mix
const viewer = initViewerPanel({ engine });                                 // panel 2
initHitsPanel();                                                             // panel 3: HITS
const fxPopup = initEffectsPopup();                                         // the Effects window: a layer's, or hits' clip effects (floats)
initProxies();                                                               // light pass videos' preview copies
initProxyList();                                                             // panel 1, Sequence: proxies + their size limit
const videoSettings = initVideoSettings();                                  // the Video Settings window: one or several video layers (floats)
const previewExport = initPreviewExport({ engine });                        // Project → Export → Video
initXmlPanel();
const shortcuts = initShortcutsDialog();                                    // View → Keyboard Shortcuts…                                                             // Project → Export → XML
const transport = initTransportBar({ engine, timeline, onToggleLoop: () => runCommand('toggleLoop') }); // panel 4 (top bar)
const constantBeat = initConstantBeatPanel({ engine, timeline });          // floats over panel 4
const volumeTrigger = initVolumeTriggerPanel({ engine });                  // + Add → Volume trigger: floats too
const quickFill = initQuickFillPanel({ engine, timeline });                // Drum fill / guitar solo: floats too
const continuePattern = initContinuePatternPanel({ engine, timeline });    // right-click hits → Continue pattern…
const fitBeats = initSlipsPanel({ engine, timeline });                     // slips: floats over panel 4 too
const fpsMeter = initFpsMeter({ engine, isStale: () => viewer.stale() }); // in the Viewer's title bar
files.initProjectFiles(engine);
initMetronome(engine);
initStemsList({ engine });

// Sections strip and ruler menus, and the loop (see ui/sectionMenus.js).
const sectionMenus = initSectionMenus({ engine, timeline });

// ---------- Right-click on the timeline's layers (menus in ui/timelineMenus.js) ----------
const menus = initTimelineMenus({ timeline, runCommand: (c) => runCommand(c), pasteAt: (f, i) => pasteAt(f, i), openClipEffects: (ids, x, y) => fxPopup.open(ids, x, y, { clip: true }), openVideoSettings: (ids, x, y) => videoSettings.open(ids, x, y), openContinuePattern: (x, y) => { constantBeat.close(); quickFill.close(); continuePattern.open({ clientX: x, clientY: y }); }, openVolumeTrigger: (ids, x, y) => { constantBeat.close(); quickFill.close(); continuePattern.close(); if (volumeTrigger.open({ mode: 'edit', hitIds: ids })) placeUnder(document.getElementById('trigger-panel'), { left: x, bottom: y }); } });

function showLaneMenu(where) {
  const { layer, clientX, clientY } = where;
  if (where.onPicture && layer) { // a layer's picture icon
    menus.showPictureMenu(layer, clientX, clientY);
    return;
  }
  if (where.groupRow) {
    menus.showGroupMenu(where.groupRow, clientX, clientY);
    return;
  }
  // Inside the time selection, above the layers: its own menu (loop it, select its hits…).
  if (where.area !== 'lanes' && !where.inHeader && sectionMenus.rangeAt(where.time)) {
    sectionMenus.showRangeMenu(where);
    return;
  }
  if (where.area === 'beats') { // the Beats row: fit beats to the song
    constantBeat.close();
    quickFill.close();
    continuePattern.close();
    fitBeats.showBeatsMenu(clientX, clientY);
    return;
  }
  if (where.stem) { // a stem's row (Drums, Bass…)
    showStemMenu(where.stem, clientX, clientY);
    return;
  }
  if (!layer) {
    if (where.area === 'lanes' && where.inHeader) menus.showEmptyNamesMenu(clientX, clientY);
    else sectionMenus.showTopMenu(where);
    return;
  }
  if (where.inHeader) menus.showLayerMenu(layer, clientX, clientY); // a layer's name
  else menus.showHitMenu(where);                                    // a hit, or an empty spot
}

// ---------- "+ Add" (above the timeline): many hits at once ----------
// They go on the layers selected in the layer names (two or more: spread across them),
// or the layer you picked last (or the layer of a selected hit, or the top layer). With
// a time selection (right-drag across the top of the timeline) they only go inside it.
function addTargetLayer() {
  const p = store.project;
  const usable = (l) => l && !l.locked;
  const picked = store.layer(store.activeLayerId);
  if (usable(picked)) return picked;
  const hit = p.hits.find((h) => store.selection.has(h.id));
  if (hit && usable(store.layer(hit.layer))) return store.layer(hit.layer);
  return [...p.layers].reverse().find(usable) || null;
}
document.getElementById('btn-add-menu').addEventListener('click', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  const layer = addTargetLayer();
  const time = engine.position;
  const closeAll = () => { constantBeat.close(); quickFill.close(); continuePattern.close(); fitBeats.close(); volumeTrigger.close(); };
  const quick = (mode) => {
    if (!layer) return need();
    closeAll();
    quickFill.open({ mode, layer, time });
    placeUnder(document.getElementById('quick-fill-panel'), r);
    return true;
  };
  const need = () => {
    status.show(store.project.layers.length ? 'All layers are locked' : 'No layers', 'warn');
    return false;
  };
  showContextMenu(r.left, r.bottom + 4, [
    {
      label: 'Constant Beat',
      title: 'Evenly spaced hits on the beat',
      onClick: () => { if (!layer) return need(); closeAll(); constantBeat.open({ layer, time }); placeUnder(document.getElementById('beat-panel'), r); },
    },
    {
      label: 'Strobe',
      title: 'Fast flashes, every few frames',
      onClick: () => { if (!layer) return need(); closeAll(); constantBeat.open({ layer, time }, { strobe: true }); placeUnder(document.getElementById('beat-panel'), r); },
    },
    'sep',
    {
      label: 'Drum Fill',
      title: 'Short hits on detected drum hits',
      onClick: () => quick('drum'),
    },
    {
      label: 'Guitar Solo',
      title: 'Longer, soft hits on detected notes',
      onClick: () => quick('guitar'),
    },
    'sep',
    {
      label: 'Volume Trigger',
      title: 'Brightness follows the audio level',
      onClick: () => {
        if (!layer) return need();
        closeAll();
        const ids = selectedLayers().length ? selectedLayers().map((l) => l.id) : [layer.id];
        if (volumeTrigger.open({ mode: 'add', layerIds: ids, time })) placeUnder(document.getElementById('trigger-panel'), r);
        return true;
      },
    },
    'sep',
    {
      // (Was in the layer name's right-click menu.) On the selected layer names, or else
      // the layer the other Add items would use.
      label: 'Full Length Hit',
      title: menus.SOLID_TIP,
      onClick: () => {
        if (!layer) return need();
        closeAll();
        const ids = selectedLayers().filter((l) => !l.locked).map((l) => l.id);
        menus.addSolids(ids.length ? ids : [layer.id]);
        return true;
      },
    },
  ]);
});

// Right-click a stem's row on the timeline.
const stems = () => store.project.stems || [];
function showStemMenu(stem, x, y) {
  showContextMenu(x, y, [
    { label: 'Rename', title: 'Rename stem', onClick: () => timeline.startStemRename(stem.id) },
    // Its place among the stems (dragging its name up or down does the same).
    { label: 'Move Up', disabled: stems().indexOf(stem) <= 0, onClick: () => moveStem(stem.id, -1) },
    { label: 'Move Down', disabled: stems().indexOf(stem) >= stems().length - 1, onClick: () => moveStem(stem.id, 1) },
    'sep',
    { label: 'Remove Stem', title: 'Remove from the project. The file is kept.', onClick: () => removeStem(engine, stem.id) },
  ]);
}

// Paste the copied hits: the first one at `frame`, the lowest copied layer on `layerIndex`.
// Then the playhead jumps to where the NEXT copy would start (see util/pattern.js), so
// pressing Ctrl+V again and again lays the pattern down back to back.
function pasteAt(frame, layerIndex) {
  const result = actions.pasteHits(frame, layerIndex);
  if (!result) {
    status.show('Nothing to paste', 'warn');
    return;
  }
  const p = store.project;
  const fps = p.settings.fps;
  const next = nextPatternStart(p.clicks, result.firstFrame / fps, result.lastFrame / fps, store.clipboard.lengthFrames / fps, 1 / fps);
  const nextFrame = Math.round(snapToFrame(next, fps) * fps);
  engine.seek(nextFrame / fps);
  timeline.reveal(nextFrame / fps);
  const where = result.topLayer.id === result.layer.id ? result.layer.name : `${result.layer.name} to ${result.topLayer.name}`;
  status.show(`Pasted ${result.count} hit${result.count === 1 ? '' : 's'}`, 'ok', 2500);
}

// After each timeline redraw (≈60×/sec while playing): update the timecode and the viewer.
timeline.onAfterDraw = () => {
  transport.updateTime();
  viewer.update();
  fpsMeter.update();
};

// After undo / redo, bring the stems' sound in line with the project (see stems.js).
store.on((kind) => {
  if (kind === 'undo') syncStemsAfterUndo(engine);
});

// Keep the speakers in line with the project's volume / mute settings.
store.on((kind) => {
  if (kind === 'settings' || kind === 'project') engine.setMix(store.project.settings);
});

// ---------- Play / pause ----------
engine.on(() => {
  // Stopped: the playhead always rests on a whole frame (the one it was in).
  if (!engine.playing) {
    const onFrame = floorToFrame(engine.position, store.project.settings.fps);
    if (Math.abs(onFrame - engine.position) > 1e-9) engine.position = onFrame;
  }
  transport.updateTransport();
  timeline.requestDraw();
});

// ↑ / ↓: the playhead jumps to the previous / next beat (like Premiere's ↑ / ↓ jump between
// edits). With Shift, to the previous / next bar. Beats sit between frames, so each one is
// compared by the frame it lands on.
function stepBeats(dir, { bars = false } = {}) {
  const p = store.project;
  const fps = p.settings.fps;
  if (!p.clicks.length) {
    status.show('No beat markers', 'warn', 2500);
    return;
  }
  const here = Math.round((engine.playing ? engine.currentTime() : engine.position) * fps);
  const frameOf = (i) => Math.floor(p.clicks[i] * fps + 1e-6); // the frame each beat falls in
  const ok = (i) => !bars || barBeat(i, p.settings.grid).beat === 1;
  let target = -1;
  if (dir > 0) {
    for (let i = 0; i < p.clicks.length; i++) if (ok(i) && frameOf(i) > here) { target = i; break; }
  } else {
    for (let i = p.clicks.length - 1; i >= 0; i--) if (ok(i) && frameOf(i) < here) { target = i; break; }
  }
  if (target < 0) return; // already past the last / before the first
  const t = frameOf(target) / fps;
  if (engine.playing) engine.seek(t);
  else seekAndScrub(t, { oneFrame: true });
  timeline.reveal(t);
}

function stepFrames(n) {
  if (engine.playing) return;
  const fps = store.project.settings.fps;
  const frame = Math.round(engine.position * fps) + n;
  seekAndScrub(Math.max(0, frame / fps), { oneFrame: true });
}

// Move the playhead and, while stopped, play a tiny slice of audio from there (like
// scrubbing in Premiere). Nothing plays if the playhead didn't actually move.
// oneFrame: stepping with the arrow keys plays exactly the audio of the frame the playhead
// lands on (like Premiere), so a drum is heard only when the playhead reaches its frame.
// Dragging along the ruler plays a slightly longer slice, to get a feel for where you are.
function seekAndScrub(t, { oneFrame = false } = {}) {
  const moved = Math.abs(t - engine.position) > 1e-6;
  engine.seek(t);
  if (!moved) return;
  if (oneFrame) engine.scrub(engine.position, 1000 / store.project.settings.fps, { throttle: false });
  else engine.scrub(engine.position);
}

// Playback → Audio While Scrubbing (remembered for next time).
try { engine.scrubAudio = localStorage.getItem('cts.scrubAudio') !== 'off'; } catch { /* default on */ }
function toggleScrubAudio() {
  engine.scrubAudio = !engine.scrubAudio;
  try { localStorage.setItem('cts.scrubAudio', engine.scrubAudio ? 'on' : 'off'); } catch { /* not important */ }
  status.show(engine.scrubAudio ? 'Audio scrubbing enabled' : 'Audio scrubbing disabled', 'info', 2000);
  syncMenuState();
}

// Alt + ← / → : move the selected hits by frames (Shift for 10).
function nudge(frames) {
  if (!store.selection.size) { status.show('No hits selected', 'warn', 2500); return; }
  actions.nudgeSelected(frames);
  const n = Math.abs(frames);
  status.show(`Nudged ${frames < 0 ? 'left' : 'right'} ${n} frame${n === 1 ? '' : 's'}`, 'info', 1500);
}

function runCommand(cmd) {
  switch (cmd) {
    case 'togglePlay':
      if (!engine.hasAudio) status.show('No audio loaded', 'warn');
      else engine.toggle();
      break;
    case 'shuttleForward': // L: play forward; again (already going forward): 2x (the most)
    case 'shuttleBack': { // J: the same backward
      if (!engine.hasAudio) { status.show('No audio loaded', 'warn'); break; }
      const dir = cmd === 'shuttleBack' ? -1 : 1;
      const speed = engine.playing && engine.dir === dir ? 2 : 1;
      engine.shuttle(dir, speed);
      if (speed === 2 || dir < 0) status.show(`${dir < 0 ? 'Reverse' : 'Forward'}${speed === 2 ? ' 2x' : ''}`, 'info', 1500);
      break;
    }
    case 'shuttleStop': engine.pause(); break; // K
    case 'toStart': engine.seek(0); break;
    case 'toEnd': engine.seek(engine.duration); break;
    case 'stepBack': stepFrames(-1); break;
    case 'stepForward': stepFrames(1); break;
    case 'stepBackBig': stepFrames(-5); break;   // Shift+← / →: 5 frames, like Premiere
    case 'stepForwardBig': stepFrames(5); break;
    case 'prevBeat': stepBeats(-1); break;
    case 'nextBeat': stepBeats(1); break;
    case 'prevBar': stepBeats(-1, { bars: true }); break;
    case 'nextBar': stepBeats(1, { bars: true }); break;
    case 'undo': {
      const label = actions.undo();
      status.show(label ? `Undo: ${label}` : 'Nothing to undo', label ? 'info' : 'warn', 2000);
      break;
    }
    case 'redo': {
      const label = actions.redo();
      status.show(label ? `Redo: ${label}` : 'Nothing to redo', label ? 'info' : 'warn', 2000);
      break;
    }
    case 'selectAll': actions.selectAll(); break;
    case 'nudgeLeft': nudge(-1); break;
    case 'nudgeRight': nudge(1); break;
    case 'nudgeLeftBig': nudge(-5); break;       // Shift+Alt+← / →: 5 frames, like Premiere
    case 'nudgeRightBig': nudge(5); break;
    case 'duplicate': {
      const r = actions.duplicateSelected();
      if (!r) status.show('No hits selected', 'warn');
      else {
        timeline.reveal(r.lastFrame / store.project.settings.fps);
        status.show(`Duplicated ${r.count} hit${r.count === 1 ? '' : 's'}`, 'ok', 2500);
      }
      break;
    }
    case 'link': {
      // Ctrl+L: link the selected hits; if they're already linked together, unlink them.
      if (actions.selectionIsOneLink()) {
        const n = actions.unlinkSelected();
        status.show(`Unlinked ${n} hits`, 'ok', 2500);
        break;
      }
      const n = actions.linkSelected();
      status.show(n
        ? `Linked ${n} hits`
        : 'Select hits on two or more layers', n ? 'ok' : 'warn', 2500);
      break;
    }
    case 'unlink': {
      const n = actions.unlinkSelected();
      if (n) status.show(`Unlinked ${n} hit${n === 1 ? '' : 's'}`, 'ok', 2500);
      break;
    }
    case 'unlinkBreak': {
      const n = actions.unlinkSelected({ breakChain: true });
      if (n) status.show(`Unlinked ${n} hit${n === 1 ? '' : 's'} and split the link`, 'ok', 2500);
      break;
    }
    case 'reverseLayers': {
      const n = actions.reverseSelectedLayers();
      status.show(n ? `Reversed ${n} hits` : 'Select hits on two or more layers', n ? 'ok' : 'warn', 2500);
      break;
    }
    case 'copyEffects': copyEffectsKey(); break;   // Ctrl+Alt+C (ui/effectsClipboard.js)
    case 'pasteEffects': pasteEffectsKey(); break; // Ctrl+Alt+V
    case 'copy':
    case 'cut': {
      const n = cmd === 'copy' ? actions.copySelected() : actions.cutSelected();
      status.show(n
        ? `${cmd === 'copy' ? 'Copied' : 'Cut'} ${n} hit${n === 1 ? '' : 's'}`
        : 'No hits selected', n ? 'ok' : 'warn', 2500);
      break;
    }
    case 'paste': {
      // At the playhead. Onto the same layers the hits came from, unless you've clicked a
      // different layer (its name in the timeline) since copying:
      // then the lowest copied layer goes onto that one.
      const p = store.project;
      const clip = store.clipboard;
      const picked = clip && store.activeLayerId && store.activeLayerId !== clip.activeAtCopy
        ? p.layers.findIndex((l) => l.id === store.activeLayerId) : -1;
      pasteAt(Math.round(engine.position * p.settings.fps), picked >= 0 ? picked : null);
      break;
    }
    case 'clearSelection':
      actions.clearSelection();
      sectionMenus.stopComparing(); // (Esc also stops comparing sections)
      // Esc also clears the time selection, unless it's closing a floating box.
      if (!escForAPanel()) timeRanges.clearRanges();
      break;
    case 'deleteSelection': {
      const n = actions.deleteSelected();
      if (n) status.show(`Deleted ${n} hit${n === 1 ? '' : 's'}`, 'info', 2500);
      break;
    }
    case 'snapSelected': snapSelectedWithMessage(); break; // A
    case 'razorPlayhead': { // W: cut the selected hits playing at the playhead (nothing selected: nothing)
      const ids = [...store.selection];
      if (!ids.length) break;
      const frame = Math.floor(engine.position * store.project.settings.fps + 1e-6);
      const n = actions.razorHits(ids, frame);
      status.show(n ? `Split ${n} hit${n === 1 ? '' : 's'}` : 'No selected hits at the playhead', n ? 'ok' : 'info', 2500);
      break;
    }
    case 'toggleDisable': { // D: if any selected hit is on, all off; if they're all off, back on
      const picked = store.project.hits.filter((h) => store.selection.has(h.id));
      if (!picked.length) break;
      const off = picked.some((h) => !h.disabled);
      const n = actions.setHitsDisabled(picked.map((h) => h.id), off);
      if (n) status.show(`${off ? 'Disabled' : 'Enabled'} ${n} hit${n === 1 ? '' : 's'}`, 'ok', 2500);
      break;
    }
    case 'removeGaps': { // F
      const ids = [...store.selection];
      if (ids.length < 2) break;
      const n = actions.removeGaps(ids);
      status.show(n ? `Removed gaps on ${n} hit${n === 1 ? '' : 's'}` : 'No gaps', n ? 'ok' : 'info', 2500);
      break;
    }
    case 'newGroup': { // Ctrl+G: a new group from the selected layers (then type its name)
      const ids = store.project.layers.filter((l) => store.layerSelection.has(l.id)).map((l) => l.id);
      if (!ids.length) break;
      const group = actions.createGroup(ids);
      status.show('Group created', 'ok', 2000);
      requestAnimationFrame(() => timeline.startGroupRename(group.id));
      break;
    }
    case 'zoomFit': timeline.zoomToFit(); break;
    case 'toggleMuteClick': {
      const muted = actions.toggleMute('click');
      status.show(muted ? 'Click track muted' : 'Click track unmuted', 'info', 2000);
      break;
    }
    case 'toggleMuteSong': {
      const muted = actions.toggleMute('song');
      status.show(muted ? 'Song muted' : 'Song unmuted', 'info', 2000);
      break;
    }
    case 'toggleSnap': toggleSnap(); break;
    case 'toggleMetronome': toggleMetronome(); break;
    case 'toggleLoop': sectionMenus.toggleLoop(); break;
    // Premiere-style: I / O mark the loop's in / out at the playhead, Shift+I / O go there.
    case 'loopIn': sectionMenus.setLoopEdge('start', sections.snapEdge(engine.position, { magnet: false })); status.show('Loop in set', 'info', 1500); break;
    case 'loopOut': sectionMenus.setLoopEdge('end', sections.snapEdge(engine.position, { magnet: false })); status.show('Loop out set', 'info', 1500); break;
    case 'toLoopIn':
    case 'toLoopOut': {
      if (!sections.hasLoopRange()) { status.show('No loop set', 'warn', 2500); break; }
      const l = sections.getLoop();
      seekAndScrub(cmd === 'toLoopIn' ? l.start : l.end);
      timeline.reveal(engine.position);
      break;
    }
    // Zoom the timeline in / out around the playhead (no keys: the wheel and the Fit button).
    case 'zoomIn':
    case 'zoomOut': {
      const px = timeline.xAt(engine.currentTime());
      const at = px >= 0 && px <= timeline.w ? px : timeline.w / 2;
      timeline.zoomAt(cmd === 'zoomIn' ? 1.5 : 1 / 1.5, at);
      break;
    }
    case 'toggleMuteAll': toggleMuteAll(engine); break;
    case 'toggleSlips':
      fitBeats.toggleSlips();
      break;
    case 'toggleLateHits': { // View → Late Hits (Show / Hide): see state/lateHits.js
      const show = !store.project.settings.showLateHits;
      actions.updateSettings({ showLateHits: show });
      const n = show ? lateHits(store.project).length : 0;
      status.show(!show ? 'Late hits hidden'
        : n ? `${n} late hit${n === 1 ? '' : 's'}`
          : 'No late hits', n ? 'warn' : 'info', 3000);
      break;
    }
    case 'slipSettings':
      fitBeats.open();
      break;
    case 'toggleBeatLines': {
      const on = timeline.toggleBeatLines();
      syncMenuState();
      status.show(on ? 'Beat lines shown' : 'Beat lines hidden', 'info', 2000);
      break;
    }
    case 'toggleRectified': {
      const on = timeline.toggleRectified();
      syncMenuState();
      status.show(on ? 'Rectified waveforms on' : 'Rectified waveforms off', 'info', 2000);
      break;
    }
    case 'addSection': {
      // View → Add Song Section at Playhead: pick its name from the list.
      const r = timeline.canvas.getBoundingClientRect();
      sectionMenus.nameSection({ time: engine.position, clientX: r.left + timeline.xAt(engine.position), clientY: r.top + 18 });
      break;
    }
    case 'toggleScrubAudio': toggleScrubAudio(); break;
    case 'resetLayout': layout.reset(); break;
    case 'keyboardShortcuts': shortcuts.open(); break;
    case 'tour': getTour().open(); break;
    case 'checkUpdates': checkForUpdates(); break;
    // Project panel → Sequence (Import) and Export, and their keys (Ctrl+I, Ctrl+M, Ctrl+Shift+M).
    case 'importLayers': pickFilesToImport(); break;
    case 'findNewerVersions': findNewerVersions(); break;
    case 'exportXml': exportPremiereXml(engine); break;
    case 'exportPreview': previewExport.open(); break;
    case 'maximizePanel': {
      const panel = layout.toggleMaximize();
      if (panel) status.show('Panel maximized', 'info', 2000);
      else if (panel === undefined) status.show('Point at a panel to maximize it', 'info', 2500);
      break;
    }
    default: break;
  }
}

installKeyboard({ onCommand: runCommand });

// View menu check marks: tell the menu bar what's on, whenever anything may have changed.
let lastMenuState = '';
function syncMenuState() {
  const state = {
    beatLines: Boolean(timeline.beatLines),
    rectified: Boolean(timeline.rectified),
    slips: fitBeats.slipsShown(),
    lateHits: Boolean(store.project.settings.showLateHits),
    scrubAudio: Boolean(engine.scrubAudio),
  };
  const key = JSON.stringify(state);
  if (key === lastMenuState) return;
  lastMenuState = key;
  window.api.setMenuState?.(state);
}
store.on(() => syncMenuState());
syncMenuState();

// Project panel buttons: Sequence → Import, and Export.
for (const [id, cmd] of [['btn-import-layers', 'importLayers'], ['btn-find-newer', 'findNewerVersions'], ['btn-export-xml', 'exportXml'], ['btn-export-video', 'exportPreview']]) {
  document.getElementById(id).addEventListener('click', (e) => { e.currentTarget.blur(); runCommand(cmd); });
}
installScrubNumbers(); // drag number boxes left / right to change them

// ---------- Updates (the installed app only: see updater.js in the app's folder) ----------
// A downloaded update shows "Restart to Update" in the status bar; View → Check for
// Updates… looks now and says what it found.
const updateLabel = (v) => versionLabel(v) || v || 'A new version';
function showUpdate(s) {
  const b = document.getElementById('update-restart');
  if (!b) return;
  b.hidden = s?.state !== 'ready';
  b.title = s?.state === 'ready' ? `${updateLabel(s.version)} is ready` : '';
}
async function restartToUpdate() {
  if (store.dirty) {
    const name = store.projectPath ? store.projectPath.split(/[\\/]/).pop() : 'This project';
    const choice = await ask({ message: 'Save changes before updating?', detail: `${name} has unsaved changes.`, buttons: ['Save', "Don't Save", 'Cancel'] });
    if (choice === 2 || (choice === 0 && !(await files.saveProject()))) return;
  }
  window.api.restartToUpdate();
}
async function checkForUpdates() {
  const s = await window.api.checkForUpdates();
  const now = versionLabel(await window.api.appVersion());
  if (s.state === 'off') await ask({ message: 'Updates are checked in the installed app.', buttons: ['OK'] });
  else if (s.state === 'current') await ask({ message: 'Click Track Studio is up to date.', detail: now, buttons: ['OK'] });
  else if (s.state === 'downloading') await ask({ message: `Downloading ${updateLabel(s.version)}.`, detail: 'Restart to Update appears in the status bar when it’s ready.', buttons: ['OK'] });
  else if (s.state === 'ready') {
    if ((await ask({ message: `${updateLabel(s.version)} is ready.`, buttons: ['Restart to Update', 'Later'] })) === 0) await restartToUpdate();
  } else await ask({ message: 'Couldn’t check for updates.', detail: 'Check the internet connection and try again.', buttons: ['OK'] });
}
document.getElementById('update-restart')?.addEventListener('click', (e) => { e.currentTarget.blur(); restartToUpdate(); });
try {
  window.api.onUpdateStatus?.(showUpdate);
  window.api.updateStatus?.().then(showUpdate).catch(() => {});
} catch { /* not important */ }

// ---------- Closing with unsaved changes ----------
// The window's ✕ (or File → Exit) with unsaved changes: ask in the app's own dialog.
let closeAsked = false;
async function confirmClose() {
  if (closeAsked) return; // already asking (✕ clicked twice)
  // Another box open (a tag box, say)? Cancel it first, so this question isn't hidden.
  const open = document.querySelector('dialog[open]');
  if (open) open.dispatchEvent(new Event('cancel', { cancelable: true }));
  closeAsked = true;
  const name = store.projectPath ? store.projectPath.split(/[\/]/).pop() : 'This project';
  const choice = await ask({
    message: 'Save changes before closing?',
    detail: `${name} has unsaved changes.`,
    buttons: ['Save', "Don't Save", 'Cancel'],
  });
  closeAsked = false;
  if (choice === 0 && (await files.saveProject())) window.api.closeNow();
  else if (choice === 1) window.api.closeNow();
}

// ---------- Menu bar (sent from main.js) ----------
window.api.onMenu(async (cmd, arg) => {
  // If you're typing in a box, Undo/Redo/Select All act on the text, not the project.
  const el = document.activeElement;
  const typing = el && el.tagName === 'INPUT' && (el.type === 'number' || el.type === 'text');
  if (typing && ['undo', 'redo', 'selectAll', 'cut', 'copy', 'paste'].includes(cmd)) {
    document.execCommand(cmd);
    return;
  }
  if (cmd === 'confirmClose') {
    await confirmClose();
    return;
  }
  if (document.querySelector('dialog[open]')) return; // finish the dialog first
  switch (cmd) {
    case 'new': await files.newProject(); break;
    case 'open': await files.openProject(); break;
    case 'openRecent': await files.openRecent(arg); break;
    case 'save': await files.saveProject(); break;
    case 'saveAs': await files.saveProjectAs(); break;
    case 'incrementSave': await files.incrementAndSave(); break;
    case 'incrementSaveTag': await files.incrementAndSave({ withTag: true }); break;
    case 'recover': await files.recoverAutosave(); break;
    case 'importLayers': await pickFilesToImport(); break;       // Import → Import Layers… (ui/massImport.js)
    case 'findNewerVersions': await findNewerVersions(); break; // Import → Find Newer Versions…
    case 'exportXml': await exportPremiereXml(engine); break;
    case 'exportPreview': previewExport.open(); break;
    case 'saveAndClose':
      if (await files.saveProject()) window.api.closeNow();
      break;
    default: runCommand(cmd);
  }
});

// ---------- Small focus fixes so the keyboard always reaches the app ----------
// After clicking a button / slider / checkbox, give focus back to the page, otherwise
// Space would "press" that button again instead of playing.
document.addEventListener('pointerup', (e) => {
  if (e.target.closest('dialog')) return;
  const el = document.activeElement;
  if (el && el.matches('button, input[type=range], input[type=checkbox], summary')) el.blur();
});
// After picking from a dropdown, leave it so hit keys don't change its value.
document.addEventListener('change', (e) => {
  if (e.target.tagName === 'SELECT' && !e.target.closest('dialog')) e.target.blur();
});

// Tidy the status bar counts.
const counts = document.getElementById('status-counts');
counts.title = 'Video tracks on export (a group is one track)';
store.on((kind) => {
  if (!['hits', 'selection', 'layers', 'groups', 'project'].includes(kind)) return;
  const n = store.project.hits.length;
  const s = store.selection.size;
  const t = mainTrackCount(store.project);
  counts.textContent = `${n.toLocaleString()} hit${n === 1 ? '' : 's'}${s ? ` · ${s.toLocaleString()} selected` : ''} · ${t} track${t === 1 ? '' : 's'}`;
});
store.emit('hits');
timeline.requestDraw();

// Is this Esc press for a floating box (Constant beat, Quick fill, Slips…)? The boxes
// close themselves on Esc, and may hear it first, so the key is also noted as early as
// possible (capture: true) while the box is still open.
const anyPanelOpen = () => Boolean(document.querySelector('.float-panel:not([hidden])'));
let escPanelStamp = -1;
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && anyPanelOpen()) escPanelStamp = e.timeStamp;
}, true);
const escForAPanel = () => anyPanelOpen() || (window.event?.timeStamp === escPanelStamp);

// Solids last to the end of the song: whenever the song (or the hits, or the frame rate)
// changes, they're fitted again (see actions.fitSolids).
store.on((kind) => {
  if (!['media', 'hits', 'layers', 'project', 'settings'].includes(kind) || !(engine.duration > 0)) return;
  actions.fitSolids(Math.ceil(engine.duration * store.project.settings.fps));
});

// The test suite reaches the app through window.cts (e.g. `cts.store.project`).
window.cts = { store, engine, timeline, viewer, constantBeat, quickFill, continuePattern, timeRanges, actions, audioFiles, files, exportPremiereXml, videoSettings, layout, findNewerVersions, previewExport, pickFilesToImport, runCommand };

// Ask for the new project's frame rate etc. (or open / recover one).
files.startup();
