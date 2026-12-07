// stems.js — Stems: extra audio files of single parts of the song (drums, bass, vocals…)
// that play along with it, in sync. You don't make stems here; you add ones you already
// have (exported from the song's project, or split with another tool).
//
// Their order can be changed: drag a stem's name on the timeline up or down (like a
// layer), or right-click it → Move up / Move down (see moveStemTo).
//
// Each stem has its own volume, M (mute) and S (solo) — in the Project panel's Audio
// section and on its row in the timeline. Soloing a stem silences the song and every
// other stem, so you can hear just the bass, say (the click and metronome keep going).
//
// Stems are also something to find hits in: right-click a layer → "Add hits from audio…"
// can listen to the drum stem and put a hit on every kick (see quickFillPanel.js: Drum fill).
//
// In the project: stems = [{ id, name, path, volume, muted, solo }]. The decoded audio
// and waveform live in media.stems (rebuilt from the files when a project opens).

import { store, changed } from '../state/store.js';
import { newId } from '../state/project.js';
import { media } from './audioFiles.js';
import { computePeaks } from './waveform.js';
import { basename } from '../util/path.js';
import { status } from '../ui/status.js';
import { checkpoint, liveCheckpoint } from '../state/actions.js';

// "Drums.wav" → "Drums"
const stemName = (path) => basename(path).replace(/\.[^.]+$/, '');

// Tell the engine which stems to play and how loud.
export function syncEngineStems(engine) {
  const list = (store.project.stems || []).map((s) => ({ ...s, buffer: media.stems.get(s.id)?.buffer || null }));
  engine.setStems(list);
}

async function decodeStem(engine, stem) {
  try {
    const buffer = await engine.decodeFile(stem.path);
    media.stems.set(stem.id, { buffer, peaks: computePeaks(buffer) });
    stem.missing = false;
    return true;
  } catch (err) {
    stem.missing = true;
    status.show(`Couldn't load ${basename(stem.path)}`, 'error');
    return false;
  }
}

// Add stem files (several at once is fine). Returns how many were added.
export async function addStems(engine, paths) {
  const p = store.project;
  let n = 0;
  let checkpointed = false;
  for (const path of paths) {
    if (p.stems.some((s) => s.path.toLowerCase() === path.toLowerCase())) continue; // already in
    status.show(`Loading ${basename(path)}…`, 'busy');
    const stem = { id: newId(p), name: stemName(path), path, volume: 1, muted: false, solo: false };
    if (!(await decodeStem(engine, stem))) continue;
    if (!checkpointed) { checkpoint(paths.length > 1 ? 'Add stems' : 'Add stem'); checkpointed = true; }
    p.stems.push(stem);
    n++;
  }
  syncEngineStems(engine);
  changed('media');
  if (n) status.show(`Added ${n} stem${n === 1 ? '' : 's'}`, 'ok');
  return n;
}

export function removeStem(engine, id) {
  const p = store.project;
  checkpoint('Remove stem');
  p.stems = p.stems.filter((s) => s.id !== id);
  // (Its sound is kept in memory, so Ctrl+Z can bring it straight back.)
  syncEngineStems(engine);
  changed('media');
}

// Change one stem's volume / muted / solo. Ctrl+click S: solo just this one.
// undo: false when the undo step was already made (at the start of a volume drag).
export function updateStem(engine, id, patch, { undo = true } = {}) {
  const s = store.project.stems.find((x) => x.id === id);
  if (!s) return;
  if (undo) checkpoint('Stem volume');
  Object.assign(s, patch);
  engine.setStemMix(store.project.stems);
  changed('media');
}

// Rename a stem (e.g. "Drums", "Bass"): only its label in the app; the file stays as it is.
export function renameStem(id, name) {
  const s = store.project.stems.find((x) => x.id === id);
  const clean = String(name || '').trim();
  if (!s || !clean || clean === s.name) return;
  checkpoint('Rename stem');
  s.name = clean;
  changed('media');
}

// Move a stem to a new place in the list (its row on the timeline, its line in the Audio
// section). gap: the gap it goes into, 0 = above the first stem … n = below the last.
// Only the order changes (it doesn't change the sound). One undo step.
export function moveStemTo(id, gap) {
  const stems = store.project.stems || [];
  const from = stems.findIndex((s) => s.id === id);
  if (from < 0) return false;
  const to = Math.max(0, Math.min(stems.length, gap));
  if (to === from || to === from + 1) return false; // (dropped where it already is)
  checkpoint('Move stem');
  const [s] = stems.splice(from, 1);
  stems.splice(to > from ? to - 1 : to, 0, s);
  changed('media');
  return true;
}

// Move a stem one row up (-1) or down (+1).
export function moveStem(id, direction) {
  const i = (store.project.stems || []).findIndex((s) => s.id === id);
  return i >= 0 && moveStemTo(id, direction < 0 ? i - 1 : i + 2);
}

export function toggleStem(engine, id, flag, { only = false } = {}) {
  const stems = store.project.stems;
  const s = stems.find((x) => x.id === id);
  if (!s) return;
  checkpoint(flag === 'solo' ? 'Solo stem' : 'Mute stem');
  if (only && flag === 'solo') {
    for (const x of stems) x.solo = x.id === id;
    if (store.project.settings.songSolo) { // (solo just this stem: the song's S goes off too)
      store.project.settings.songSolo = false;
      engine.setMix(store.project.settings);
      changed('settings');
    }
  } else {
    s[flag] = !s[flag];
  }
  engine.setStemMix(stems);
  changed('media');
}

// Set a stem's M or S to on / off (on omitted: flip it), as one step of a drag across
// several stems' buttons (live = the drag's undo key; see setLayerFlag in actions.js).
// Returns the value it now has.
export function setStemFlag(engine, id, flag, on, { live = 'switchPaint' } = {}) {
  const s = (store.project.stems || []).find((x) => x.id === id);
  if (!s) return undefined;
  const value = on ?? !s[flag];
  if (Boolean(s[flag]) === value) return value; // nothing changes
  liveCheckpoint(live, flag === 'solo' ? 'Solo stems' : 'Mute stems');
  s[flag] = value;
  engine.setStemMix(store.project.stems);
  changed('media');
  return value;
}

// What the app can listen to when finding hits or fitting beats: the stems first (a drum
// stem is best), then the song (its music side) and the click track.
// Returns [{ id: 'stem:7' | 'song' | 'click', label, name, buffer }].
export function listenSources(engine) {
  const list = [];
  for (const s of store.project.stems || []) {
    const buffer = media.stems.get(s.id)?.buffer;
    if (buffer) list.push({ id: `stem:${s.id}`, label: `${s.name} (stem)`, name: s.name, buffer });
  }
  if (engine.songBuffer) list.push({ id: 'song', label: 'Song', name: 'song', buffer: engine.songBuffer });
  if (engine.clickBuffer) list.push({ id: 'click', label: 'Click Track', name: 'click', buffer: engine.clickBuffer });
  return list;
}

// After undo / redo: the stems in the project may have changed (one added back, one taken
// away, M / S / volume). Load any whose sound isn't in memory, then match the speakers.
export async function syncStemsAfterUndo(engine) {
  const stems = store.project.stems || [];
  const same = stems.length === engine.stems.length && stems.every((s) => engine.stems.some((t) => t.id === s.id));
  if (same) {
    engine.setStemMix(stems); // only M / S / volume changed
    changed('media', { dirty: false });
    return;
  }
  for (const stem of stems) if (!media.stems.has(stem.id)) await decodeStem(engine, stem);
  syncEngineStems(engine);
  changed('media', { dirty: false });
}

// When a project opens: load its stems (looking next to the project if they moved).
export async function reloadStems(engine, resolvePath, projectDir) {
  media.stems.clear();
  const missing = [];
  for (const stem of store.project.stems || []) {
    const found = await resolvePath(stem.path, projectDir);
    if (!found) {
      stem.missing = true;
      missing.push(stem.name);
      continue;
    }
    stem.path = found;
    await decodeStem(engine, stem);
  }
  syncEngineStems(engine);
  return missing;
}
