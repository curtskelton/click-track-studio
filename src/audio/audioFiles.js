// audioFiles.js — Loading the song and the (optional) click track: decoding them,
// choosing what each side of a stereo song file is, finding the beats, and finding
// moved files.
//
// The song file: if it's stereo, each side (left / right) is one of
//   Music – part of the song you hear
//   Click – a click track (a metronome tick on every beat); the beat markers come from it
//   Off   – not used (e.g. an empty side, or a side with something else on it)
// So "music on the left, click on the right" is Left = Music, Right = Click, and "music
// in one ear only" is Left = Music, Right = Off (it then plays in both ears).
// When a song is loaded, the app guesses the sides; you can change them in the Audio
// panel.
//
// A separate click track file can be added instead. Where the beat markers come from:
//   a click (from a click file, or a side set to Click) → one marker per detected click
//   no click → the song's tempo (see tempo.js)

import { withFit, takeDroppedNote } from '../state/fittedBeats.js';
import { store, changed } from '../state/store.js';
import { detectClicks, estimateBpm, mixToMono, clickiness } from './clickDetect.js';
import { detectTimecode } from './timecode.js';
import { estimateTempo, beatTimes } from './tempo.js';
import { computePeaks } from './waveform.js';
import { basename, joinPath } from '../util/path.js';
import { formatClock } from '../util/time.js';
import { status } from '../ui/status.js';

export const AUDIO_EXTS = ['wav', 'mp3', 'aif', 'aiff', 'flac', 'm4a', 'aac', 'ogg', 'opus'];
export const VIDEO_EXTS = ['mp4', 'mov', 'm4v', 'webm', 'mkv'];

export const AUDIO_FILTERS = [
  { name: 'Audio', extensions: [...AUDIO_EXTS, ...VIDEO_EXTS] },
  { name: 'All files', extensions: ['*'] },
];

export const SIDE_ROLES = [['music', 'Music'], ['click', 'Click'], ['off', 'Off']];
const SIDES = ['left', 'right'];
const sideName = (side) => (side === 'left' ? 'Left' : 'Right');

// Things we computed from the audio. Kept here, not in the project, because they're
// rebuilt from the files every time (no need to save them).
export const media = {
  songPeaks: null,     // for drawing the song waveform
  clickPeaks: null,    // for drawing the click waveform
  clickBuffer: null,   // the click audio that detection runs on (from a file or a side)
  decoded: new Map(),  // path → decoded file (all channels), so changing sides is instant
  stems: new Map(),    // stem id → { buffer, peaks } (see stems.js)
};

export function resetMedia() {
  media.songPeaks = null;
  media.clickPeaks = null;
  media.clickBuffer = null;
  media.decoded.clear();
  media.stems.clear();
}

// Which sides of the song have this role, e.g. ['right'].
const sidesWith = (sides, role) => SIDES.filter((s) => sides?.[s] === role);

// Is there a click to take beats from (a click file, or a side set to Click)?
export function hasClick(project = store.project) {
  return Boolean(project.clickTrack) || sidesWith(project.song?.sides, 'click').length > 0;
}

// Where the click comes from, in words: "click.wav", "the song's right side", or "".
export function clickSourceText(project = store.project) {
  if (project.clickTrack) return project.clickTrack.name;
  const sides = sidesWith(project.song?.sides, 'click');
  if (sides.length === 2) return 'both sides of the song';
  return sides.length ? `the song's ${sides[0]} side` : '';
}

// ---------- Decoding ----------

async function decodeCached(engine, path) {
  let buffer = media.decoded.get(path);
  if (!buffer) {
    buffer = await engine.decodeFile(path);
    media.decoded.set(path, buffer);
  }
  return buffer;
}

// Forget decoded files that neither the song nor the click uses any more.
function pruneDecoded() {
  const keep = new Set([store.project.song?.path, store.project.clickTrack?.path]);
  for (const path of [...media.decoded.keys()]) if (!keep.has(path)) media.decoded.delete(path);
}

async function decodeOrReport(engine, path) {
  status.show(`Loading ${basename(path)}…`, 'busy');
  try {
    return await decodeCached(engine, path);
  } catch (err) {
    status.show(`Couldn't read ${basename(path)}. Try WAV or MP3.`, 'error');
    return null;
  }
}

// ---------- The sides of a stereo song file ----------

// A first guess at what each side is. Returns { sides, note } (note explains the guess).
export function guessSides(buffer) {
  if (buffer.numberOfChannels < 2) return { sides: null, note: '' };
  const L = buffer.getChannelData(0);
  const R = buffer.getChannelData(1);
  const loudest = (data) => {
    let m = 0;
    for (let i = 0; i < data.length; i += 4) m = Math.max(m, Math.abs(data[i]));
    return m;
  };
  const silentL = loudest(L) < 0.002;
  const silentR = loudest(R) < 0.002;
  const music = { left: 'music', right: 'music' };
  if (silentL && silentR) return { sides: music, note: '' };
  // Music in one ear only: play that side (in both ears).
  if (silentL || silentR) {
    const side = silentL ? 'right' : 'left';
    return { sides: { left: silentL ? 'off' : 'music', right: silentR ? 'off' : 'music' }, note: `${silentL ? 'Left' : 'Right'} channel empty (off)` };
  }
  // Timecode (a harsh, buzzy sync signal for show playback) is not music or a click.
  const tcL = Boolean(detectTimecode(L, buffer.sampleRate));
  const tcR = Boolean(detectTimecode(R, buffer.sampleRate));
  if (tcL !== tcR) {
    const side = tcL ? 'left' : 'right';
    return { sides: { left: tcL ? 'off' : 'music', right: tcR ? 'off' : 'music' }, note: `${side === 'left' ? 'Left' : 'Right'} channel is timecode (off)` };
  }
  // A click on one side and music on the other?
  const cl = clickiness(L, buffer.sampleRate);
  const cr = clickiness(R, buffer.sampleRate);
  const hi = Math.max(cl, cr);
  if (hi >= 0.5 && hi - Math.min(cl, cr) >= 0.3) {
    const side = cl >= cr ? 'left' : 'right';
    return { sides: { left: side === 'left' ? 'click' : 'music', right: side === 'right' ? 'click' : 'music' }, note: `${side === 'left' ? 'Left' : 'Right'} channel set to Click` };
  }
  return { sides: music, note: '' };
}

// Turn the song file into what's played: the music (stereo if both sides are music,
// otherwise the one side, which then plays in both ears) and the click side (if any).
function songParts(engine, buffer, sides) {
  if (!sides || buffer.numberOfChannels < 2) return { music: buffer, click: null };
  const part = (role) => {
    const s = sidesWith(sides, role);
    if (s.length === 2) return buffer;
    return s.length ? engine.extractChannel(buffer, s[0] === 'left' ? 0 : 1) : null;
  };
  return { music: part('music'), click: part('click') };
}

// Put the song (and a click side, if there's no separate click file) into the player.
function applySong(engine, buffer) {
  const p = store.project;
  const { music, click } = songParts(engine, buffer, p.song.sides);
  engine.setSong(music);
  media.songPeaks = music ? computePeaks(music) : null;
  if (!p.clickTrack) setClickAudio(engine, click);
}

function setClickAudio(engine, buffer) {
  engine.setClick(buffer);
  media.clickBuffer = buffer;
  media.clickPeaks = buffer ? computePeaks(buffer) : null;
}

// ---------- Loading and removing ----------

export async function loadSong(engine, path, { markDirty = true } = {}) {
  const buffer = await decodeOrReport(engine, path);
  if (!buffer) return false;
  const p = store.project;
  const guess = guessSides(buffer);
  // Already using a separate click file? Then a click side isn't needed.
  if (p.clickTrack && guess.sides) for (const s of sidesWith(guess.sides, 'click')) guess.sides[s] = 'off';
  p.song = { path, name: basename(path), sides: guess.sides };
  applySong(engine, buffer);
  pruneDecoded();
  changed('media', { dirty: markDirty });
  refreshBeats(engine);
  const beats = beatsText();
  status.show(`Song loaded · ${formatClock(buffer.duration)}${beats ? ` · ${beats}` : ''}${guess.note ? ` · ${guess.note}` : ''}`, 'ok', 5000);
  return true;
}

// A separate, isolated click track file.
export async function loadClickTrack(engine, path, { markDirty = true } = {}) {
  const buffer = await decodeOrReport(engine, path);
  if (!buffer) return false;
  const p = store.project;
  p.clickTrack = { path, name: basename(path) };
  // The song file's click side (if any) isn't needed now.
  if (p.song?.sides) for (const s of sidesWith(p.song.sides, 'click')) p.song.sides[s] = 'off';
  setClickAudio(engine, buffer);
  if (p.song && media.decoded.has(p.song.path)) applySong(engine, media.decoded.get(p.song.path));
  pruneDecoded();
  changed('media', { dirty: markDirty });
  runClickDetection();
  return true;
}

// Change what one side of the song file is ('music', 'click' or 'off').
export async function setSide(engine, side, role) {
  const p = store.project;
  if (!p.song?.sides || p.song.sides[side] === role) return;
  const buffer = await decodeOrReport(engine, p.song.path);
  if (!buffer) return;
  p.song.sides[side] = role;
  let note = '';
  if (role === 'click' && p.clickTrack) {
    note = ` (instead of ${p.clickTrack.name})`;
    p.clickTrack = null;
  }
  applySong(engine, buffer);
  pruneDecoded();
  changed('media');
  refreshBeats(engine);
  status.show(`${sideName(side)} side: ${role}${note}${beatsText() ? ` · ${beatsText()}` : ''}`, 'ok');
}

// Swap what the left and right sides are.
export async function swapSides(engine) {
  const p = store.project;
  if (!p.song?.sides) return;
  const buffer = await decodeOrReport(engine, p.song.path);
  if (!buffer) return;
  p.song.sides = { left: p.song.sides.right, right: p.song.sides.left };
  applySong(engine, buffer);
  changed('media');
  refreshBeats(engine);
  status.show('Channels swapped', 'ok', 2000);
}

// Take the song out of the project (a separate click file, if any, stays).
export function removeSong(engine) {
  const p = store.project;
  if (!p.song) return;
  const name = p.song.name;
  p.song = null;
  engine.setSong(null);
  media.songPeaks = null;
  if (!p.clickTrack) setClickAudio(engine, null); // the click was a side of the song
  pruneDecoded();
  changed('media');
  refreshBeats(engine);
  status.show(`Removed ${name}`, 'info');
}

// Take the click out: remove the click file, or set the song's click side to Off.
// The beat markers then come from the song's tempo.
export function removeClick(engine) {
  const p = store.project;
  if (p.clickTrack) {
    const name = p.clickTrack.name;
    p.clickTrack = null;
    setClickAudio(engine, null);
    status.show(`Removed ${name}`, 'info');
  } else if (p.song?.sides && sidesWith(p.song.sides, 'click').length) {
    for (const s of sidesWith(p.song.sides, 'click')) p.song.sides[s] = 'off';
    if (media.decoded.has(p.song.path)) applySong(engine, media.decoded.get(p.song.path));
    status.show('Click channel off', 'info');
  } else {
    return;
  }
  if (p.settings.clickMuted) p.settings.clickMuted = false;
  pruneDecoded();
  changed('settings');
  changed('media');
  refreshBeats(engine);
}

// ---------- Beats ----------

// Fill in the beat markers from whatever we have: the clicks if there's a click, or
// else the song's tempo.
function refreshBeats(engine) {
  const p = store.project;
  if (media.clickBuffer) {
    runClickDetection({ quiet: true });
  } else if (engine.songBuffer) {
    if (p.beatSource === 'tempo' && p.tempo.bpm) rebuildTempoBeats(engine);
    else detectSongTempo(engine, { quiet: true });
  } else {
    p.clicks = [];
    changed('clicks');
  }
}

// "412 clicks · ≈126 BPM" or "126 BPM from the song's tempo" (for status messages).
function beatsText() {
  const p = store.project;
  if (p.beatSource === 'tempo') return p.tempo.bpm ? `beat markers from its tempo: ${tempoText(p.tempo)}` : '';
  const bpm = estimateBpm(p.clicks);
  return p.clicks.length ? `${p.clicks.length} clicks${bpm ? ` (≈${bpm} BPM)` : ''}` : '';
}

export function runClickDetection({ quiet = false } = {}) {
  const buffer = media.clickBuffer;
  if (!buffer) {
    status.show('No click track', 'warn');
    return;
  }
  const t0 = performance.now();
  const clicks = detectClicks(mixToMono(buffer), buffer.sampleRate, store.project.clickDetect);
  const ms = Math.round(performance.now() - t0);
  store.project.beatSource = 'clicks';
  store.project.clicks = withFit(clicks); // beats moved onto their slips stay moved
  changed('clicks');
  if (takeDroppedNote()) status.show('Slips reset', 'warn', 3000);
  if (quiet) return;
  const bpm = estimateBpm(clicks);
  status.show(`Detected ${clicks.length} clicks${bpm ? ` · ≈${bpm} BPM` : ''}`, clicks.length ? 'ok' : 'warn');
}

// "126 BPM" (+ a warning if the guess is shaky).
export function tempoText(tempo) {
  const bpm = Math.round(tempo.bpm * 100) / 100;
  const shaky = tempo.confidence != null && tempo.confidence < 3;
  return `${bpm} BPM${shaky ? ' (rough guess, check it in Beats & mix)' : ''}`;
}

// Work out the song's tempo and use it for the beat markers. Returns the tempo or null.
export function detectSongTempo(engine, { quiet = false } = {}) {
  const buffer = engine.songBuffer;
  if (!buffer) {
    if (!quiet) status.show('No song loaded', 'warn');
    return null;
  }
  const t0 = performance.now();
  const tempo = estimateTempo(mixToMono(buffer), buffer.sampleRate);
  if (!tempo) {
    if (!quiet) status.show('No beat detected', 'warn');
    return null;
  }
  setTempo(engine, tempo);
  if (!quiet) status.show(`Tempo: ${tempoText(tempo)}`, 'ok', 4000);
  return tempo;
}

// Use evenly spaced beats from a tempo for the markers. `patch` can change any of
// bpm / firstBeat / confidence.
export function setTempo(engine, patch) {
  const p = store.project;
  p.tempo = { ...p.tempo, ...patch };
  p.beatSource = 'tempo';
  rebuildTempoBeats(engine);
}

// Beats from the tempo, covering everything that's loaded. (Just re-making the same
// beats for a longer or shorter song isn't an edit, so it doesn't need saving.)
function rebuildTempoBeats(engine, { dirty = true } = {}) {
  const p = store.project;
  p.clicks = withFit(p.tempo.bpm ? beatTimes(p.tempo.bpm, p.tempo.firstBeat, engine.duration) : []);
  changed('clicks', { dirty });
  if (takeDroppedNote()) status.show('Slips reset', 'warn', 3000);
}

// Go back to markers from the click (if there is one).
export function useClickBeats() {
  if (!media.clickBuffer) {
    status.show('No click track', 'warn');
    return false;
  }
  runClickDetection();
  return true;
}

// ---------- Opening projects ----------

// Find a file: at its saved path, or (if the project folder moved) next to the project file.
export async function resolveMediaPath(path, projectDir) {
  if (!path) return null;
  if (await window.api.exists(path)) return path;
  if (projectDir) {
    const nearby = joinPath(projectDir, basename(path));
    if (await window.api.exists(nearby)) return nearby;
  }
  return null;
}

// After opening a project: decode its audio (with the saved sides).
export async function reloadProjectMedia(engine, projectDir) {
  const p = store.project;
  const missing = [];
  let relinked = false;

  // The click file first, so the song knows whether its click side is needed.
  for (const key of ['clickTrack', 'song']) {
    const ref = p[key];
    if (!ref) continue;
    const found = await resolveMediaPath(ref.path, projectDir);
    if (!found) {
      missing.push(ref.name);
      ref.missing = true;
      continue;
    }
    if (found !== ref.path) {
      relinked = true;
      ref.path = found;
    }
    const buffer = await decodeOrReport(engine, found);
    if (!buffer) continue;
    if (key === 'song') applySong(engine, buffer);
    else setClickAudio(engine, buffer);
  }
  pruneDecoded();
  // Stems (they're found next to the project too, if they moved).
  const { reloadStems } = await import('./stems.js');
  missing.push(...await reloadStems(engine, resolveMediaPath, projectDir));
  changed('media', { dirty: relinked });
  if (p.beatSource === 'tempo') rebuildTempoBeats(engine, { dirty: false });
  else if (!p.clicks.length) refreshBeats(engine);

  if (missing.length) {
    status.show(`Missing audio: ${missing.join(', ')}`, 'error');
  } else if (relinked) {
    status.show('Relinked audio', 'ok');
  } else {
    status.show('', 'info', 1);
  }
}
