// project.js — What a project IS: the shape of the data saved in a .cts file, and its defaults.
//
// A project is one plain JavaScript object (which is why it can be saved as JSON text):
//   settings    – frame rate, resolution, beat-marker grid, volumes, mutes…
//   song        – { path, name, sides } of the song file. For a stereo file, sides is
//                 { left, right }, each 'music', 'click' or 'off' (so one file can hold
//                 the music on one side and a click on the other). null for a mono file.
//   clickTrack  – { path, name } of a separate click track file, or null
//   beatSource  – where the beat markers come from: 'clicks' (the click) or
//                 'tempo' (evenly spaced beats from tempo.bpm and tempo.firstBeat)
//   tempo       – { bpm, firstBeat, confidence } (found from the song, or typed in)
//   clicks      – the beat times in seconds, sorted: detected clicks, or beats made
//                 from the tempo
//   layers      – name, key (only used up to 1.1), default length / fades (frames),
//                 opacity (%), and an optional viewerImage (a picture shown ONLY in the
//                 app's Viewer panel, which also goes into the layer's nest when
//                 exporting to Premiere).
//                 layers[0] is the BOTTOM layer (lowest video track), like Premiere:
//                 it is layer L<settings.firstTrack> (= that video track in Premiere),
//                 the next one up is the next number… V1 is always CTS's black solid
//                 (see BLACK_SOLID in export/xmeml.js), so firstTrack is at least 2.
//   groups      – [{ id, name, collapsed, blend }]: groups of layers. A
//                 layer's `group` is a group id (or null). A group's layers always sit
//                 next to each other in the list, and each still has its own L number /
//                 track. A group works like a nested sequence in Premiere: its layers are
//                 mixed on their own first, then blended in with the group's `blend`
//                 (Lighten for new groups; see video/composite.js).
//   hitDesign   – how the next hit you place looks: { length, fadeIn, fadeOut (frames),
//                 fadeInShape, fadeOutShape } (see the HITS panel). Every new hit (a key
//                 tap, a double-click, a pasted beat…) gets a copy of it.
//   hitPresets  – [{ id, name, length, fadeIn, fadeOut, fadeInShape, fadeOutShape }]: hit
//                 designs you saved and named ("Basic", "Long fade out"…), for this project.
//   hits        – { id, layer, time } — one per tap. `time` is always exactly on a frame
//                 (frame ÷ fps seconds), and a layer never has two hits on one frame
//                 (the newer one replaces the older). Each hit carries its own
//                 length / fadeIn / fadeOut (older projects kept these per layer). And it
//                 can have a special fade shape: fadeInShape / fadeOutShape ('slowStart',
//                 'flicker'…, see util/fadeShapes.js); without one, a fade is a plain
//                 Cross Dissolve. `link`: hits sharing one are linked, and crossfade
//                 where they overlap (fadeInSync is worked out for that; see links.js).
//                 `solid: true`: a SOLID, a hit that lasts from its start to the end of
//                 the song (right-click a layer → Add solid). It keeps filling the song
//                 if the song changes. It's how a layer stays on all the time: a base
//                 look, a background… (It replaced the old "Base Look" row.)
//                 `effects`: the hit's own CLIP EFFECTS (right-click it → Clip Effects…),
//                 the same settings as a layer's effects (util/effects.js), applied on
//                 top of the layer's, like an effect on a clip in Premiere. Left out when
//                 it has none. (Added in 1.5: older versions open the file without them.)
//   sections    – [{ id, name, start, end, color }]: song sections (Verse, Chorus…) shown
//                 as colored bands along the top of the timeline (seconds; they never
//                 overlap). Exported to Premiere as sequence markers.
//   patterns    – reserved for a later feature

import { snapToFrame } from '../util/time.js';
import { isLayerColor, OLD_COLORS, sectionColor } from '../util/colors.js';
import { cleanEffects } from '../util/effects.js';
import { cleanVideo } from '../video/videoFrames.js';
import { isBlendMode, DEFAULT_BLEND } from '../util/blendModes.js';
import { cleanTrigger } from '../audio/volumeLevels.js';

// '#rrggbb' (a Solid Color layer's color).
export const isHexColor = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

export const PROJECT_FORMAT = 'clicktrack'; // the marker inside every project file (kept, so old ones still open)
export const PROJECT_VERSION = 4;
// Version 3: one hit design for all layers (layers no longer have a length / fades: every
// hit has its own), Q W E R T… keys, and the base look always gets its own track.
// Version 4: no more Base Look row: solids instead. An older project's base look becomes
// a bottom layer called "Base" holding one solid (see normalizeProject).

// Physical keys handed out to new layers, in this order (see keyboard.js for "key codes").
// Letters first, along the keyboard rows (Q W E R T…), then numbers (the number pad works
// the same as the number row).
// (I, O, M and S are left out: they're Premiere-style shortcuts. You can still give one
// to a layer yourself; then that key plays the layer instead.)
export const LETTER_KEYS = 'QWERTYUPADFGHJKLZXCVBN'.split('').map((c) => 'Key' + c);
export const DEFAULT_KEY_ORDER = [...LETTER_KEYS, ...'1234567890'.split('').map((d) => 'Digit' + d)];

export const DEFAULT_LAYER_NAME = 'Lightpass';
export const DEFAULT_ANIMATION_NAME = 'Un-synced'; // (new un-synced layers: "Un-synced 1"…)

// What a hit's length and fades are when nothing says otherwise (also for hits in older
// project files that never saved them, so those keep looking the same).
export const HIT_DEFAULTS = {
  length: 10,    // frames
  fadeIn: 0,     // frames
  fadeOut: 4,    // frames
  fadeInShape: null,  // null = straight (Cross Dissolve), or 'slowStart', 'flicker'… (fadeShapes.js)
  fadeOutShape: null,
};

// How a new project's hits look until you design your own in the HITS panel: 10 frames,
// fading out the whole way (full brightness for just its first frame; lights decay).
export const NEW_HIT_DESIGN = { ...HIT_DEFAULTS, fadeOut: 10 };

export const LAYER_DEFAULTS = {
  key: null,
  opacity: 100,  // percent, the brightest the layer gets
  viewerImage: null, // path of a picture: shown in the Viewer, and put in the layer's Premiere nest
  solidColor: null,  // OR a flat color ('#000000'): a Solid Color layer (picture icon →
                     // Solid Color), like Premiere's Color Matte
  video: null,       // OR a light pass video: { path, size, frame rate, frames, loop, start…
                     // } (see video/videoFrames.js). A layer has a picture or a video.
  placeholder: false, // no picture yet: show its placeholder in the Viewer instead (tinted its color)
  color: null,       // one of the colors in util/colors.js, or null = the default white
  animation: false,  // an UN-SYNCED layer (saved as "animation", its first name): in
                     // Premiere each hit plays its nest from the
                     // nest's first frame (a one-shot clip, like a light roll), instead of
                     // revealing it in sync with the song like every other layer
  group: null,       // id of the group (folder) it's in, or null
  hidden: false,     // hidden from the Viewer (its Premiere track is exported switched off)
  solo: false,       // when any layer is soloed, only soloed layers show in the Viewer (and only
                     // their Premiere tracks are exported switched on)
  locked: false,     // its hits can't be selected, moved, added or deleted
  blend: 'lighten',  // how its light mixes with the layers under it (util/blendModes.js);
                     // used by the Viewer and written into the Premiere export
  effects: null,     // its look adjustments in its Effects window (preview only; see
                     // util/effects.js), or null when it has none
  fxOff: false,      // its fx switch is off: its effects AND its hits' clip effects don't
                     // show (to compare with the original). (Kept in step with
                     // effects.bypass, which is how versions before 1.5 saved it.)
};

// The Export Premiere XML window's checkboxes, saved in the project (so each project keeps
// its own): what a new project, or one saved before they were, starts with. (Fades are
// always opacity keyframes now, so there's no checkbox for them.)
export const XML_EXPORT_DEFAULTS = {
  linkMedia: true,   // Duplicate Media to Export Folder OFF (true = link to the originals, false = copies)
  layerNests: true,  // Nest Each Layer ON
  includeStems: false, // Include Stems OFF
};

// The lowest track a layer can go on: V1 is reserved for the black solid every export
// puts under everything (blend modes in Premiere need something under them for opacity
// to work; the timeline shows it as the "Black Solid" line under the layers).
export const FIRST_TRACK_MIN = 2;

export const GRID_DEFAULTS = {
  every: 1,      // show a beat marker on every Nth click…
  startAt: 1,    // …counting from this click number. It's also where bar 1 begins.
  subdivide: 4,  // split each beat into this many parts (4 = a marker every 1/4 beat)
  beatsPerBar: 4, // the time signature: 4 = 4/4, 3 = 3/4 (a waltz)…
};

export function createProject({ fps = 30, width = 1920, height = 1080, layerCount = 0 } = {}) {
  const project = {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    nextId: 1,
    settings: {
      fps,
      width,
      height,
      songVolume: 1,
      clickVolume: 0.7,
      songMuted: false,
      songSolo: false,           // the song's S: hear the song without the stems
      clickMuted: false,
      grid: { ...GRID_DEFAULTS },
      firstTrack: FIRST_TRACK_MIN, // the bottom layer's track (L2 = Premiere's V2; V1 is the
                                 // black solid). Higher leaves empty tracks under your layers
                                 // (Project panel → Sequence).
      magnet: true,              // Snap: dragged / added hits snap to the beat markers and stick
                                 // to where other hits start (util/syncGuides.js)
      snapWhileRecording: true,  // snap taps to markers as you record
      metronome: false,          // tick on every beat while playing
      metronomeVolume: 0.6,
      loop: { on: false, start: 0, end: 0 }, // play a stretch over and over (seconds)
      showSlips: true,           // mark slipped (fitted) beats green on the timeline
      showLateHits: false,       // View → Late Hits: mark hits that start after their beat (lateHits.js)
      sectionsLocked: false,     // section labels can't be dragged (clicks just move the playhead)
      xmlExport: { ...XML_EXPORT_DEFAULTS }, // the Export Premiere XML window's checkboxes
    },
    song: null,
    clickTrack: null,
    clickDetect: { threshold: 0.2, minGapMs: 80 },
    beatSource: 'clicks',
    tempo: { bpm: null, firstBeat: 0, confidence: null },
    clicks: [],
    layers: [],
    hits: [],
    hitDesign: { ...NEW_HIT_DESIGN },
    hitPresets: [],
    groups: [],
    sections: [],
    stems: [],
    beatFit: null, // beats moved onto their slips (see fittedBeats.js)
    patterns: [],
  };
  for (let i = 0; i < layerCount; i++) project.layers.push(createLayer(project));
  return project;
}

// A hit design (or preset) with sensible numbers: length ≥ 1 frame, fades ≥ 0, and only
// fade shapes that exist.
export function cleanDesign(d = {}) {
  const num = (v, min, fallback) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.max(min, Math.round(Number(v))) : fallback);
  const shape = (v) => (typeof v === 'string' && v && v !== 'dissolve' ? v : null);
  return {
    length: num(d.length, 1, HIT_DEFAULTS.length),
    fadeIn: num(d.fadeIn, 0, HIT_DEFAULTS.fadeIn),
    fadeOut: num(d.fadeOut, 0, HIT_DEFAULTS.fadeOut),
    fadeInShape: shape(d.fadeInShape),
    fadeOutShape: shape(d.fadeOutShape),
  };
}

// The look fields a new hit gets from a design: length and fades always, the fade shapes
// only when they're special (a plain fade has none).
export function lookFromDesign(design) {
  const d = cleanDesign(design);
  const look = { length: d.length, fadeIn: d.fadeIn, fadeOut: d.fadeOut };
  if (d.fadeInShape) look.fadeInShape = d.fadeInShape;
  if (d.fadeOutShape) look.fadeOutShape = d.fadeOutShape;
  return look;
}

// Hand out a unique number for a new hit or layer.
export function newId(project) {
  return project.nextId++;
}

// A new layer (or an un-synced layer: { animation: true }), named "Lightpass 7" /
// "Un-synced 1" and given the next free key.
export function createLayer(project, { name, animation = false } = {}) {
  const usedKeys = new Set(project.layers.map((l) => l.key));
  const usedNames = new Set(project.layers.map((l) => l.name));
  const base = animation ? DEFAULT_ANIMATION_NAME : DEFAULT_LAYER_NAME;
  let n = animation ? project.layers.filter((l) => l.animation).length + 1 : project.layers.length + 1;
  while (usedNames.has(`${base} ${n}`)) n++;
  return {
    ...LAYER_DEFAULTS,
    id: newId(project),
    name: name || `${base} ${n}`,
    key: DEFAULT_KEY_ORDER.find((k) => !usedKeys.has(k)) ?? null,
    animation: Boolean(animation),
    color: null, // white, the default (pick a color any time: click its color bar)
  };
}

// The length / fades a hit actually uses (its own value if set, otherwise its layer's).
export const hitLength = (hit, layer) => hit.length ?? layer?.length ?? HIT_DEFAULTS.length;
export const hitFadeIn = (hit, layer) => hit.fadeIn ?? layer?.fadeIn ?? HIT_DEFAULTS.fadeIn;
export const hitFadeOut = (hit, layer) => hit.fadeOut ?? layer?.fadeOut ?? HIT_DEFAULTS.fadeOut;

// Does this hit have its own length / fades (instead of following its layer)?
export const hitHasOwnValues = (hit) => hit.length != null || hit.fadeIn != null || hit.fadeOut != null;

// How a hit looks: its length and fades (its own, or its layer's), and its fade shapes.
export const hitLook = (hit, layer) => ({
  length: hitLength(hit, layer), fadeIn: hitFadeIn(hit, layer), fadeOut: hitFadeOut(hit, layer),
  fadeInShape: hit.fadeInShape, fadeOutShape: hit.fadeOutShape,
  trigger: hit.trigger, // (a volume trigger travels with its hit: copies, pastes, shuffles…)
  effects: hit.effects, // (so do its clip effects, like effects on a clip in Premiere)
});

// A layer's effects with their bypass set to `off` (its fx switch), or null.
export function syncedBypass(fx, off) {
  if (fx) fx.bypass = off;
  return fx;
}

// A hit moved or copied onto another layer keeps how it looked: wherever its length / fades
// differ from the new layer's, it keeps them as its own (so a 10-frame hit stays 10 frames
// on a layer whose hits are 6). Where they're the same, it simply follows its new layer.
export function carryLook(hit, look, toLayer) {
  for (const key of ['length', 'fadeIn', 'fadeOut']) {
    if (look[key] === toLayer[key]) delete hit[key];
    else hit[key] = look[key];
  }
  // Fade shapes belong to the hit itself (layers don't have them).
  for (const key of ['fadeInShape', 'fadeOutShape']) {
    if (look[key]) hit[key] = look[key];
    else delete hit[key];
  }
  // So does a volume trigger (a copy of it, so changing one hit's doesn't change another's).
  if (look.trigger) hit.trigger = { ...look.trigger };
  else delete hit.trigger;
  // And its clip effects (a copy too). A Solid Color layer has none: a flat color.
  if (look.effects && !toLayer.solidColor) hit.effects = structuredClone(look.effects);
  else delete hit.effects;
}

// The layer number (L1, L2…) of the layer at `index` (0 = bottom layer). It's the same
// as the video track number it lands on in Premiere.
export const trackNumber = (project, index) => Math.max(FIRST_TRACK_MIN, project.settings.firstTrack || 0) + index;

const ROLES = ['music', 'click', 'off'];

// The song and click track, from a saved file. Older projects described the audio
// differently ("channel": both / left / right, and one file used for both song and
// click); they're converted to sides here.
function normalizeAudio(raw) {
  const rawSong = raw.song?.path ? raw.song : null;
  let rawClick = raw.clickTrack?.path ? raw.clickTrack : null;
  let song = null;
  if (rawSong) {
    let sides = null;
    if (rawSong.sides && typeof rawSong.sides === 'object') {
      sides = {
        left: ROLES.includes(rawSong.sides.left) ? rawSong.sides.left : 'music',
        right: ROLES.includes(rawSong.sides.right) ? rawSong.sides.right : 'music',
      };
    } else if (rawSong.channel === 'left' || rawSong.channel === 'right') {
      const other = rawSong.channel === 'left' ? 'right' : 'left';
      sides = { left: 'off', right: 'off' };
      sides[rawSong.channel] = 'music';
      // The same file was also the "click track" on the other side.
      if (rawClick && rawClick.path === rawSong.path) {
        sides[other] = rawClick.timecode ? 'off' : 'click'; // a timecode side isn't a click
        rawClick = null;
      }
    } else if (rawSong.channel) {
      sides = { left: 'music', right: 'music' };
    }
    song = { path: rawSong.path, name: rawSong.name || rawSong.path, sides };
  }
  // A separate "click track" that was really timecode isn't a click track.
  if (rawClick?.timecode) rawClick = null;
  const clickTrack = rawClick ? { path: rawClick.path, name: rawClick.name || rawClick.path } : null;
  return { song, clickTrack };
}

// Take data read from a file and fill in anything missing, so older or hand-edited
// project files still open. Throws if it isn't a Click Track project at all.
export function normalizeProject(raw) {
  if (!raw || raw.format !== PROJECT_FORMAT) {
    throw new Error('This file is not a Click Track project.');
  }
  const base = createProject();
  const rawSettings = raw.settings || {};
  const settings = { ...base.settings, ...rawSettings, grid: { ...GRID_DEFAULTS, ...(rawSettings.grid || {}) } };
  // (Saved before the export checkboxes were: the defaults. Only true / false kept.)
  const xe = rawSettings.xmlExport || {};
  settings.xmlExport = Object.fromEntries(Object.entries(XML_EXPORT_DEFAULTS).map(([k, d]) => [k, typeof xe[k] === 'boolean' ? xe[k] : d]));

  // Version 1 files kept their snap options under settings.snap.
  if (rawSettings.snap) {
    const s = rawSettings.snap;
    if (!rawSettings.grid) settings.grid = { ...GRID_DEFAULTS, every: s.every ?? 1, startAt: s.startAt ?? 1, subdivide: 1 };
    if (rawSettings.magnet === undefined && s.whenEditing !== undefined) settings.magnet = Boolean(s.whenEditing);
    if (rawSettings.snapWhileRecording === undefined) settings.snapWhileRecording = Boolean(s.whileRecording);
    delete settings.snap;
  }
  delete settings.padsGroup; // (from when there was a Pads panel)
  delete settings.syncGuides; // (its own switch until 2026-12-05: now part of Snap, settings.magnet)
  // The bottom layer's track (V1…V99).
  // (Saved with the bottom layer on V1, before V1 was the black solid: it moves up to V2,
  // so every L number goes up one.)
  settings.firstTrack = Math.min(99, Math.max(FIRST_TRACK_MIN, Math.round(Number(settings.firstTrack)) || FIRST_TRACK_MIN));
  delete settings.exportFades;    // (fades are always Cross Dissolves now, or keyframes for special shapes)
  delete settings.exportBaseLook; // (the base look is exported whenever it has a picture)
  delete settings.exportLayersAs; // (a setting from a test version)
  delete settings.latencyMs;      // (the old "Tap offset" setting, now removed)

  const { song, clickTrack } = normalizeAudio(raw);
  if (raw.clickTrack?.timecode) settings.clickMuted = false; // it was only muted because it was timecode
  const hasClick = Boolean(clickTrack) || (song?.sides && Object.values(song.sides).includes('click'));
  const project = {
    ...base,
    settings,
    song,
    clickTrack,
    clickDetect: { ...base.clickDetect, ...(raw.clickDetect || {}) },
    beatSource: raw.beatSource === 'tempo' || !hasClick ? 'tempo' : 'clicks',
    tempo: { ...base.tempo, ...(raw.tempo || {}) },
    clicks: Array.isArray(raw.clicks) ? raw.clicks.filter(Number.isFinite).sort((a, b) => a - b) : [],
    // Only keep the fields layers use now (version 1 layers also had image/video file info).
    layers: (raw.layers || []).map((l) => ({
      ...LAYER_DEFAULTS,
      id: l.id,
      name: l.name || 'Layer',
      key: typeof l.key === 'string' ? l.key.replace(/^Numpad(\d)$/, 'Digit$1') : null, // number pad = number row
      opacity: l.opacity ?? LAYER_DEFAULTS.opacity,
      viewerImage: typeof l.viewerImage === 'string' && l.viewerImage ? l.viewerImage : null,
      solidColor: isHexColor(l.solidColor) ? l.solidColor.toLowerCase() : null,
      video: cleanVideo(l.video),
      placeholder: Boolean(l.placeholder),
      animation: Boolean(l.animation),
      color: isLayerColor(l.color) ? l.color : OLD_COLORS[l.color] || null,
      group: l.group ?? null,
      hidden: Boolean(l.hidden),
      solo: Boolean(l.solo),
      locked: Boolean(l.locked),
      effects: syncedBypass(cleanEffects(l.effects), Boolean(l.fxOff || l.effects?.bypass)),
      fxOff: Boolean(l.fxOff || l.effects?.bypass), // (older files: effects.bypass)
      blend: isBlendMode(l.blend) ? l.blend : DEFAULT_BLEND,
    })),
    patterns: Array.isArray(raw.patterns) ? raw.patterns : [],
  };
  // Groups: drop ones that are broken, forget memberships of groups that don't exist,
  // and make sure each group's layers sit together.
  project.groups = (Array.isArray(raw.groups) ? raw.groups : [])
    .filter((g) => g && Number.isFinite(g.id))
    .map((g) => ({ id: g.id, name: String(g.name || 'Group'), collapsed: Boolean(g.collapsed), blend: isBlendMode(g.blend) ? g.blend : null }));
  // Fitted beats: keep them if they look right (they're checked against the beats again
  // when the markers are rebuilt).
  const bf = raw.beatFit;
  project.beatFit = bf && typeof bf.basis === 'string' && bf.moves && typeof bf.moves === 'object'
    ? { basis: bf.basis, moves: Object.fromEntries(Object.entries(bf.moves).filter(([, m]) => Number.isFinite(m?.from) && Number.isFinite(m?.to))) }
    : null;

  // Stems: extra audio files (drums, bass…), see audio/stems.js.
  project.stems = (Array.isArray(raw.stems) ? raw.stems : [])
    .filter((s) => s && Number.isFinite(s.id) && typeof s.path === 'string')
    .map((s) => ({ id: s.id, name: String(s.name || 'Stem'), path: s.path, volume: Number.isFinite(s.volume) ? s.volume : 1, muted: Boolean(s.muted), solo: Boolean(s.solo) }));

  // Sections: keep good ones, in time order.
  // (Sections from before they had an end last until the next one starts; the last one
  // gets 16 seconds. No section may run into the next.)
  project.sections = (Array.isArray(raw.sections) ? raw.sections : [])
    .filter((s) => s && Number.isFinite(s.id) && Number.isFinite(s.start))
    .map((s) => ({ id: s.id, name: String(s.name || 'Section'), start: Math.max(0, s.start), end: Number.isFinite(s.end) ? s.end : null, color: sectionColor(s.color) })) // (exactly as saved: on a beat, or on a frame)
    .sort((a, b) => a.start - b.start);
  project.sections.forEach((s, i) => {
    const next = project.sections[i + 1];
    if (s.end == null) s.end = next ? next.start : s.start + 16;
    if (next && s.end > next.start) s.end = next.start;
    if (s.end <= s.start) s.end = s.start + 1;
  });
  const loop = rawSettings.loop || {};
  settings.loop = { on: Boolean(loop.on), start: Number(loop.start) || 0, end: Number(loop.end) || 0 };

  const groupIds = new Set(project.groups.map((g) => g.id));
  for (const l of project.layers) if (!groupIds.has(l.group)) l.group = null;
  project.layers = gatherGroups(project.layers);
  // A group from before groups had a blend mode: the one its layers share (Lighten if
  // they differ), which is what the Premiere export always gave its nest.
  for (const g of project.groups) {
    if (g.blend) continue;
    const modes = new Set(project.layers.filter((l) => l.group === g.id).map((l) => l.blend || DEFAULT_BLEND));
    g.blend = modes.size === 1 ? [...modes][0] : DEFAULT_BLEND;
  }

  const layerIds = new Set(project.layers.map((l) => l.id));
  // Hits always start on a whole frame (older projects could have them in between).
  // Every hit has its own length and fades. (Older projects kept them per layer: a hit
  // without its own takes its old layer's, so it looks exactly as it did.)
  const oldLayer = new Map((raw.layers || []).map((l) => [l.id, l]));
  project.hits = keepNewestPerFrame((raw.hits || [])
    .filter((h) => Number.isFinite(h.time) && layerIds.has(h.layer))
    .map((h) => {
      const l = oldLayer.get(h.layer) || {};
      return {
        ...h,
        time: snapToFrame(h.time, settings.fps),
        length: h.length ?? l.length ?? HIT_DEFAULTS.length,
        fadeIn: h.fadeIn ?? l.fadeIn ?? HIT_DEFAULTS.fadeIn,
        fadeOut: h.fadeOut ?? l.fadeOut ?? HIT_DEFAULTS.fadeOut,
        // A volume trigger (audio/volumeLevels.js): tidied, or left out.
        ...(h.trigger ? { trigger: cleanTrigger(h.trigger) } : {}),
        // Its clip effects: tidied, or left out (below).
        effects: cleanEffects(h.effects),
      };
    }), settings.fps)
    .sort((a, b) => a.time - b.time);

  // The hit design and saved presets (older projects: the bottom layer's look).
  const firstOld = (raw.layers || [])[0] || {};
  project.hitDesign = cleanDesign(raw.hitDesign || { length: firstOld.length, fadeIn: firstOld.fadeIn, fadeOut: firstOld.fadeOut });
  project.hitPresets = (Array.isArray(raw.hitPresets) ? raw.hitPresets : [])
    .filter((pr) => pr && Number.isFinite(pr.id))
    .map((pr) => ({ id: pr.id, name: String(pr.name || 'Hit'), ...cleanDesign(pr) }));

  // Older projects played layers with the number keys: they move to Q W E R T…, in the
  // same order (1 → Q, 2 → W…). Letters you picked yourself stay.
  if (!(raw.version >= 3)) {
    const digitOrder = (k) => (k === 'Digit0' ? 10 : Number(k.slice(5)));
    const used = new Set(project.layers.map((l) => l.key));
    const free = LETTER_KEYS.filter((k) => !used.has(k));
    project.layers
      .filter((l) => /^Digit\d$/.test(l.key || ''))
      .sort((a, b) => digitOrder(a.key) - digitOrder(b.key))
      .forEach((l) => { if (free.length) l.key = free.shift(); });
  }

  // Make sure new ids never collide with ones already in the file.
  let maxId = Math.max(0, ...project.groups.map((g) => g.id), ...project.sections.map((s) => s.id), ...project.stems.map((s) => s.id));
  for (const item of project.layers) maxId = Math.max(maxId, item.id);
  for (const item of project.hits) maxId = Math.max(maxId, item.id);
  for (const item of project.hitPresets) maxId = Math.max(maxId, item.id);
  project.nextId = Math.max(Number(raw.nextId) || 1, maxId + 1);

  // Solids: just a flag (their length is fitted to the song when it loads: fitSolids).
  for (const h of project.hits) {
    if (h.solid) h.solid = true;
    else delete h.solid;
    if (!h.effects) delete h.effects; // (no clip effects: nothing saved)
  }

  // Projects from before solids: the Base Look (a picture under everything) becomes the
  // bottom layer, "Base", holding one solid from the start, with a Normal blend (as the
  // base look was), on the track the base look was on, so every layer keeps its track
  // number. Its eye and S carry over too.
  if (raw.baseLook && typeof raw.baseLook.path === 'string' && raw.baseLook.path) {
    const fps = project.settings?.fps || settings.fps;
    const lastEnd = Math.max(0, ...project.hits.map((h) => Math.round(h.time * fps) + (h.length || 0)));
    const layer = {
      ...LAYER_DEFAULTS,
      id: project.nextId++,
      name: 'Base',
      key: null,
      viewerImage: raw.baseLook.path,
      blend: 'normal',
      color: '#8f9cae', // (Slate, like the old Base Look row)
      hidden: Boolean(raw.baseHidden),
      solo: Boolean(raw.baseSolo),
    };
    project.layers.unshift(layer);
    // (As long as the song once it has loaded: until then, past the last hit, or 3 minutes.)
    project.hits.unshift({ id: project.nextId++, layer: layer.id, time: 0, length: Math.max(lastEnd, 180 * fps), fadeIn: 0, fadeOut: 0, solid: true });
    settings.firstTrack = Math.max(FIRST_TRACK_MIN, settings.firstTrack - 1);
  }
  return project;
}

// Does this layer show in the Viewer right now? If any layer is soloed, only
// soloed layers show; otherwise every layer that isn't hidden.
// Solo works like Premiere / After Effects: as soon as any layer is soloed, only the
// soloed ones show. Otherwise everything that isn't hidden.
export function anySolo(project) {
  return project.layers.some((l) => l.solo);
}
export function isLayerShown(project, layer) {
  if (anySolo(project)) return Boolean(layer.solo);
  return !layer.hidden;
}

// One hit per frame per layer: where several hits start on the same frame of a layer,
// keep only the newest (the highest id, since ids count up). Returns the kept hits.
export function keepNewestPerFrame(hits, fps) {
  const newest = new Map(); // "layer:frame" → hit
  for (const h of hits) {
    const key = `${h.layer}:${Math.round(h.time * fps)}`;
    const other = newest.get(key);
    if (!other || h.id > other.id) newest.set(key, h);
  }
  return hits.filter((h) => newest.get(`${h.layer}:${Math.round(h.time * fps)}`) === h);
}

// Keep each group's layers next to each other: walking up from the bottom layer, the
// first time a group's layer is met, all of that group's layers go there (in their
// order). Ungrouped layers keep their places. Returns the new list.
// A hit's fade out for a new length. Lights are meant to decay: a hit that's at full
// brightness for at most ONE frame (its fade out begins right where its fade in ends,
// usually its very first frame) keeps it that way when it gets longer or shorter: the fade
// out grows / shrinks with it (10 frames with a 10-frame fade out, stretched to 20: a
// 20-frame fade out). A hit that holds full brightness longer than that, or has no fade
// out, keeps its fade out as it is. All in frames.
export function fadeOutForLength(oldLength, fadeIn, fadeOut, newLength) {
  const hold = oldLength - fadeIn - fadeOut; // frames at full brightness
  if (fadeOut <= 0 || hold > 1) return fadeOut;
  return Math.max(1, newLength - fadeIn - Math.max(0, hold));
}

export function gatherGroups(layers) {
  const out = [];
  const placed = new Set();
  for (const layer of layers) {
    if (layer.group == null) {
      out.push(layer);
    } else if (!placed.has(layer.group)) {
      placed.add(layer.group);
      out.push(...layers.filter((l) => l.group === layer.group));
    }
  }
  return out;
}

// Turn the project into JSON text for saving. `extra` adds fields (used by autosave).
export function serializeProject(project, extra = {}) {
  // `missing` is only a temporary on-screen flag, so don't save it.
  const strip = (ref) => {
    if (!ref) return ref;
    const { missing, ...rest } = ref;
    return rest;
  };
  const data = {
    ...project,
    song: strip(project.song),
    clickTrack: strip(project.clickTrack),
    stems: (project.stems || []).map(strip),
    savedAt: new Date().toISOString(),
    savedBy: 'Click Track Studio 0.2',
    ...extra,
  };
  return JSON.stringify(data, null, 2);
}
