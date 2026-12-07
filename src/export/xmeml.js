// xmeml.js — Writes the Final Cut Pro 7 XML ("xmeml") text that Premiere Pro imports
// as a ready-made sequence.
//
// What ends up in Premiere (what shows there is what shows in CTS's Viewer):
//   • every layer, with its track's eye on only if the layer shows in the Viewer: a hidden
//     layer's track is off, and if any layer is soloed, every other layer's is
//   • a disabled hit is a disabled clip (right-click it → Enable, in Premiere)
//   • the song on A1; with Include Stems, each stem on its own MUTED track under it
//   • one video track per layer, bottom layer first, starting at V<settings.firstTrack>
//     (V2 or higher; empty tracks fill in between, so you can keep your own footage under
//     the hits)
//   • a BLACK SOLID on V1, under everything, and one at the bottom of every nest that's
//     placed with a blend mode (a Color Matte, "CTS Black Solid", in the 04 Solids bin).
//     In Premiere a clip with a blend mode ignores its opacity when nothing is under it,
//     so without these the fades wouldn't show. Black is what Lighten, Screen and Add
//     ignore, so the picture doesn't change. (See solidUnder in util/blendModes.js. The
//     timeline shows where as thin "Black Solid" lines.)
//   • one clip per hit, starting on the hit's frame. Hits on one layer never overlap: a
//     hit that would run into the next one ends where the next one starts (the app's
//     timeline shows it the same way)
//   • its fades as opacity keyframes on the clip: as few straight keyframes as give the
//     same picture on every frame. (CTS's export always does this now: bakeFades. The
//     Cross Dissolve way below is kept for the tests of older versions.)
//   • every hit clip set to its layer's blend mode (Lighten unless you changed it), so
//     overlapping light passes combine the same way as in the app's Viewer
//   • the layer's opacity (if under 100%) set once, on the picture inside the layer's
//     nest: open the nest, click the picture, Effect Controls → Opacity, and every hit on
//     that track follows. (Premiere has no opacity for a whole track. The blend mode has
//     to stay on each hit clip: it mixes with what's on the tracks below, which a nest
//     can't see.)
//   • a layer with effects (its Effects… window) gets a "CTS look" marker at 0:00 inside
//     its nest, listing what to add to the picture there to match the Viewer: which
//     Premiere effect, which settings, in which order. (Premiere's XML import drops
//     effects themselves, so they can't be written in directly.)
//   • hits with CLIP EFFECTS (right-click a hit → Clip Effects…): the hits on a layer
//     that share the same look all show one LOOK NEST ("L02 Lightpass 1 · Look 1", in
//     the 05 Look Nests bin) instead of the layer's nest. A look nest holds the layer's
//     nest (the whole nest long, in sync) and a "CTS look" marker saying what to add to
//     that clip. So in Premiere you add each look ONCE, it goes on top of the layer's
//     own effects (exactly the order CTS draws them), and swapping the light pass inside
//     the layer's nest still changes every hit. A layer with clip effects always keeps
//     its nest, even with pictures directly on the tracks.
//   • a solid (a hit that fills the song) is simply one clip as long as the song
//   • the song on audio track A1
//   • PICTURES DIRECTLY ON THE TRACKS (an export option, layerNests: false): each hit is
//     a clip of the layer's picture itself instead of a copy of its nest. Lighter for
//     Premiere to play. The layer's opacity goes on every hit clip instead (and a
//     picture that isn't the sequence's size gets its Scale on every clip); a layer with
//     effects gets its "CTS look" note as a marker on the main sequence. To swap a light
//     pass for every hit at once: right-click the picture in the Project panel →
//     Replace Footage. Light pass VIDEOS keep their nests either way.
//   • GROUPS AS NESTS (always, from the app: groupNests): each group becomes one nest, on ONE
//     track of the main sequence, with its layers' tracks inside it (each with its hits,
//     exactly as above), so a big project comes in organized like the app's groups
//     instead of 50 tracks in one sequence. Layers not in a group stay on the main
//     sequence. The group's clip uses the GROUP's own blend mode (Lighten for a new
//     group); inside the nest every hit keeps its own layer's. That's exactly how CTS
//     draws a group (video/composite.js), so it looks the same here and in Premiere.
//     (The L numbers then name the layers' tracks inside their group's nest, not the
//     main sequence's tracks.)
//   • a SOLID COLOR layer (picture icon → Solid Color) becomes a real Premiere COLOR
//     MATTE ("SOLID L01 Black Solid"), whose color you can change in Premiere. Its master
//     is in the 04 Solids bin, and like a video it always keeps its layer nest, with the
//     matte inside pointing to that master (<masterclipid>). Written exactly the way that
//     imported cleanly in Premiere (the "Color Matte Test": a matte that only REUSES
//     another by its id doesn't translate).
//   • everything tidy in the Project panel, in numbered bins (folders), all inside one
//     bin named like the saved file ("My Edit"), so the whole export stays together:
//     My Edit (bin)
//       My Edit                 the main sequence
//       00 Group Nests          (groups as nests only) one nest per group, "L02–05 Washes"
//       01 Layer Nests          one nest per layer, "L02 Lightpass 1" (L number = video
//                               track)
//       02 Audio                the song
//       03 Temp Art             the picture inside each nest ("TEMP L02 Lightpass 1.png"
//                               for a placeholder, or your Viewer image)
//       04 Solids               (Solid Color layers only) their Color Mattes
//       05 Look Nests           (clip effects only) one nest per look, "L02 Lightpass 1 ·
//                               Look 1"
//
// Cross Dissolve has one limit: where two hits on a layer touch (one ends exactly where
// the next starts), Premiere can only put ONE transition on that cut, which would
// dissolve one clip into the other. So the fades right at such a cut are written as
// opacity keyframes instead, which look exactly like the app.
// What each hit's clip shows: every layer gets its own nested sequence, named by its L
// number and name ("L02 Lightpass 1"), holding its picture (its Viewer image, or a placeholder). Every
// hit on that layer's track is a copy of that nest. In Premiere you can open the nest
// and drop something else into it (your own nest, a video…), and every hit on that
// track shows it.
// Each nest is exactly as long as the main sequence, and stays IN SYNC with it: a hit
// doesn't start the nest from its beginning, it reveals the nest at that moment (the
// clip's in point = the hit's own frame). So a tint keyframed inside a nest, or a video
// render of the whole song, lines up with the song in every hit.
// UN-SYNCED layers are the exception, on purpose: each of their hits plays the nest from
// its FIRST frame (in point 0), like a one-shot clip (a light roll across the stage), and
// their nest is only as long as their longest hit (at least 10 seconds).
//
// New concept — references by id: the first time a file or nested sequence appears it's
// written out in full with an id; after that it's just <file id="…"/>, meaning "the same
// one again". That's how hundreds of clips can all share one nest.
//
// New concept — XML: text made of nested <tags>value</tags>, a bit like HTML. This
// file has no browser-specific code, so it can be tested on its own with Node.

import { hitLength, hitFadeIn, hitFadeOut, trackNumber, isLayerShown } from '../state/project.js';
import { blendOf, solidUnder } from '../util/blendModes.js';
import { nestCopies, videoFps } from '../video/videoFrames.js';
import { fadeFrames, hitShapes, opacityKeyframes, triggerKeyframes } from '../util/envelope.js';
import { levelAt } from '../audio/volumeLevels.js';
import { isSpecialShape } from '../util/fadeShapes.js';
import { hasActiveEffects, premiereSteps, effectSets, effectsKey } from '../util/effects.js';

// 29.97 → timebase 30 + "NTSC" (Premiere's way of writing 30000/1001 fps).
export function rateFor(fps) {
  const timebase = Math.round(fps);
  const ntsc = Math.abs(fps - timebase) > 0.001;
  return { timebase, ntsc, exact: ntsc ? (timebase * 1000) / 1001 : timebase };
}

// C:\Users\me\My Song.wav → file://localhost/C%3a/Users/me/My%20Song.wav
export function pathToUrl(path) {
  const parts = String(path).replace(/\\/g, '/').split('/');
  const encoded = parts.map((part, i) => (i === 0 && /^[A-Za-z]:$/.test(part) ? `${part[0]}%3a` : encodeURIComponent(part)));
  let joined = encoded.join('/');
  if (!joined.startsWith('/')) joined = `/${joined}`;
  return `file://localhost${joined}`;
}

const escapeXml = (s) => String(s).replace(/[<>&'"]/g, (c) => ({
  '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;',
}[c]));

// ---------- Names and bins (folders) in Premiere ----------
// Everything lands in Premiere in three numbered bins, so they stay in this order:
// The solids that go under blended nests (and on V1), as Color Mattes in the 04 Solids bin.
export const UNDER_SOLIDS = { '#000000': { name: 'CTS Black Solid', id: 'cts-black' } };
export const BINS = { groups: '00 Group Nests', nests: '01 Layer Nests', audio: '02 Audio', art: '03 Temp Art', solids: '04 Solids', looks: '05 Look Nests' };
// "L02": a track number with two digits, so names sort in track order (L02 … L12). A
// layer's L number is also its Premiere video track: L03 = V3.
export const trackLabel = (n) => `L${String(n).padStart(2, '0')}`;
// A layer's nest: "L02 Lightpass 1".
export const nestName = (project, index) => `${trackLabel(trackNumber(project, index))} ${project.layers[index].name}`;

// The clips for one layer. Each is { start, end, dissolveIn, dissolveOut (frames, 0 =
// none), keyframes: [[frame, opacity%], …] | null, opacity% }.
// A hit that would run into the next one ends where the next one starts, with its fades
// squeezed to fit (two clips can't overlap on one track). Two hits on the same frame
// become one clip.
// fades: 'dissolve' (Cross Dissolve transitions where possible) or 'keyframes'.
// A disabled hit (hit.disabled) becomes a disabled clip (disabled: true). It holds its
// spot: the hit before it ends where it starts, exactly as the app plays it.
export function layerClips(hits, layer, fpsExact, fades = 'keyframes') {
  const starts = [];
  for (const hit of [...hits].sort((a, b) => a.time - b.time)) {
    const frame = Math.max(0, Math.round(hit.time * fpsExact));
    const last = starts[starts.length - 1];
    if (last && last.frame === frame) {
      if (last.hit.disabled && !hit.disabled) last.hit = hit; // (same frame: the enabled one wins)
      continue;
    }
    starts.push({ frame, hit });
  }
  // The hits fade up to 100%: the layer's own opacity is set ONCE, on the picture inside
  // its nest (see writeLayerNest), so in Premiere it's one place to change, not every hit.
  const peak = 100;
  const clips = [];
  for (let i = 0; i < starts.length; i++) {
    const { frame, hit } = starts[i];
    const len = Math.max(1, Math.round(hitLength(hit, layer)));
    const next = starts[i + 1];
    const end = next ? Math.min(frame + len, next.frame) : frame + len;
    const dur = end - frame;
    // Fades in whole frames, fitted into what the clip plays. Cut short by the next hit
    // (it starts before this one ends): the clip ends on the frame before it, and still
    // fades out completely by then (as keyframes: a transition can't sit on a cut where
    // two clips touch).
    let [fi, fo] = fadeFrames(dur, hitFadeIn(hit, layer), hitFadeOut(hit, layer)).map(Math.round);
    if (fi + fo > dur) fo = dur - fi;
    // Which fades can be transitions? Not at a cut where the clip touches its neighbour,
    // and not a fade with a special shape (Slow start, Flicker…: transitions are straight).
    const shapes = hitShapes(hit);
    const touchesPrev = clips.length > 0 && !clips[clips.length - 1].disabled && clips[clips.length - 1].end === frame;
    const touchesNext = Boolean(next) && !next.hit.disabled && end === next.frame; // (a disabled one leaves a gap)
    const dissolveIn = fades === 'dissolve' && fi > 0 && !touchesPrev && !isSpecialShape(shapes?.in) ? fi : 0;
    const dissolveOut = fades === 'dissolve' && fo > 0 && !touchesNext && !isSpecialShape(shapes?.out) ? fo : 0;
    // Whatever isn't a transition becomes keyframes (as few as give the same picture).
    // A volume trigger: its opacity also follows how loud its audio is at each frame of
    // the SONG (keyframes); its fades stay transitions where they can (Premiere multiplies
    // the two, just like the app).
    const kf = hit.trigger
      ? triggerKeyframes(dur, dissolveIn ? 0 : fi, dissolveOut ? 0 : fo, dur, peak, shapes, (f) => levelAt(hit.trigger, (frame + f) / fpsExact, fpsExact))
      : opacityKeyframes(dur, dissolveIn ? 0 : fi, dissolveOut ? 0 : fo, dur, peak, shapes);
    const shaped = (fi > 0 && isSpecialShape(shapes?.in)) || (fo > 0 && isSpecialShape(shapes?.out));
    // Its clip effects, if they show (they go in a look nest: see buildXmeml).
    const clipFx = effectSets(layer, { effects: hit.effects })?.includes(hit.effects) ? hit.effects : null;
    clips.push({ start: frame, end, dissolveIn, dissolveOut, shaped, triggered: Boolean(hit.trigger), ...kf, ...(clipFx ? { clipFx } : {}), ...(hit.disabled ? { disabled: true } : {}) });
  }
  return clips;
}

// (opacityKeyframes lives in util/envelope.js, so the timeline can show the same keyframes.)
export { opacityKeyframes };

// A tiny helper that writes indented XML lines.
class XmlWriter {
  constructor() {
    this.lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<!DOCTYPE xmeml>'];
    this.depth = 0;
  }
  open(tag, attrs = '') {
    this.lines.push(`${'  '.repeat(this.depth)}<${tag}${attrs ? ` ${attrs}` : ''}>`);
    this.depth++;
  }
  close(tag) {
    this.depth--;
    this.lines.push(`${'  '.repeat(this.depth)}</${tag}>`);
  }
  leaf(tag, value) {
    this.lines.push(`${'  '.repeat(this.depth)}<${tag}>${escapeXml(value)}</${tag}>`);
  }
  empty(tag, attrs) {
    this.lines.push(`${'  '.repeat(this.depth)}<${tag} ${attrs}/>`);
  }
  rate(r) {
    this.open('rate');
    this.leaf('timebase', r.timebase);
    this.leaf('ntsc', r.ntsc ? 'TRUE' : 'FALSE');
    this.close('rate');
  }
  timecode(r) {
    this.open('timecode');
    this.rate(r);
    this.leaf('string', '00:00:00:00');
    this.leaf('frame', 0);
    this.leaf('displayformat', 'NDF');
    this.close('timecode');
  }
  text() {
    return `${this.lines.join('\n')}\n`;
  }
}

// project: the Click Track project
// placeholders: Map layerId → { name, path, width, height }  (image files written by the export)
// song: { name, path, seconds, sampleRate, channels } or null
// sequenceName: what the sequence is called in Premiere
// groupNests: each group in its own nest (see the notes at the top)
// layerNests: false = pictures directly on the tracks (see the notes at the top)
// bakeFades: every fade as opacity keyframes, no Cross Dissolves
// stems: [{ id, name, path, seconds, sampleRate, channels }], each on a muted audio track
// Returns { xml, clipCount (disabledCount of them disabled), trackCount, hiddenTracks,
// dissolveCount, keyframedFades, shapedFades }
// (keyframedFades: clips with keyframes only because they touch a neighbour;
// shapedFades: clips with a special fade shape).
export function buildXmeml({ project, placeholders, song, sequenceName, groupNests = false, layerNests = true, bakeFades = false, stems = [] }) {
  const s = project.settings;
  const r = rateFor(s.fps);
  const x = new XmlWriter();

  // Work out every layer's clips first, so we know how long the sequence is.
  const byLayer = new Map(project.layers.map((l) => [l.id, []]));
  for (const h of project.hits) byLayer.get(h.layer)?.push(h);
  // Cross Dissolves (keyframes only where they can't be used), or with bakeFades every fade
  // as opacity keyframes on its clip (no transitions at all).
  const fades = bakeFades ? 'keyframes' : 'dissolve';
  const tracks = project.layers.map((layer) => ({ layer, clips: layerClips(byLayer.get(layer.id), layer, r.exact, fades) }));
  const songFrames = song ? Math.ceil(song.seconds * r.exact) : 0;
  const stemFrames = (st) => Math.ceil(st.seconds * r.exact);
  let duration = songFrames;
  for (const st of stems) duration = Math.max(duration, stemFrames(st));
  for (const t of tracks) for (const c of t.clips) duration = Math.max(duration, c.end);
  // A layer that doesn't show in the Viewer (hidden, or not soloed while another is): its
  // track is switched off.
  const trackOn = (layer) => isLayerShown(project, layer);
  const hiddenTracks = tracks.filter((t) => t.clips.length && !trackOn(t.layer)).length;

  // Clip effects: hits on a layer that share the same look share one LOOK NEST (n = 1, 2…
  // per layer, in the order they first appear). clip.look = its look's number.
  for (const t of tracks) {
    const looks = new Map(); // effectsKey → { n, fx }
    for (const c of t.clips) {
      if (!c.clipFx) continue;
      const key = effectsKey(c.clipFx);
      if (!looks.has(key)) looks.set(key, { n: looks.size + 1, fx: c.clipFx });
      c.look = looks.get(key).n;
    }
    t.looks = [...looks.values()];
  }

  const emptyBelow = trackNumber(project, 0) - 1; // (V1, the black solid, and any empty tracks)
  const used = tracks.filter((t) => t.clips.length && placeholders.get(t.layer.id)); // (every layer with hits has a picture)
  // A layer whose hits are clips of its picture itself (pictures directly on the tracks;
  // videos always keep their nest).
  const looksOf = new Map(tracks.map((t) => [t.layer.id, t.looks]));
  const isDirect = (layer) => !layerNests && !placeholders.get(layer.id)?.video && !placeholders.get(layer.id)?.solid && !looksOf.get(layer.id)?.length; // (videos, Solid Colors and layers with clip effects keep their nests)
  const nested = used.filter((t) => !isDirect(t.layer));
  // How long a layer's nest is: the whole sequence (in sync), or for an un-synced layer
  // its longest hit (at least 10 seconds), since every hit starts it from the top.
  const nestLength = (t) => (t.layer.animation
    ? Math.max(r.timebase * 10, ...t.clips.map((c) => c.end - c.start))
    : duration);

  // ---- One layer's track: its hits as clips of its nest (on the main sequence, or inside
  //      its group's nest).
  let clipId = 0;
  let clipCount = 0;
  let dissolveCount = 0;
  let keyframedFades = 0;
  let shapedFades = 0;
  let triggered = 0; // volume trigger clips
  let disabledCount = 0; // disabled hits (disabled clips)
  const writeTrack = ({ layer, clips }) => {
    x.open('track');
    x.leaf('enabled', trackOn(layer) ? 'TRUE' : 'FALSE'); // (not showing: off)
    x.leaf('locked', 'FALSE');
    const name = nestName(project, project.layers.indexOf(layer));
    const anim = Boolean(layer.animation);
    const direct = isDirect(layer);
    const ph = placeholders.get(layer.id);
    const nestDuration = direct ? STILL_LENGTH(r) : nestLength({ layer, clips });
    const layerOpacity = layer.opacity ?? 100;
    for (const clip of clips) {
      clipId++;
      clipCount++;
      if (clip.disabled) disabledCount++;
      // Items on a track go in time order: fade-in transition, the clip, fade-out transition.
      if (clip.dissolveIn) {
        writeDissolve(x, r, clip.start, clip.start + clip.dissolveIn, 'start-black');
        dissolveCount++;
      }
      if (clip.triggered) triggered++;
      else if (clip.shaped) shapedFades++;
      else if (clip.keyframes) keyframedFades++;
      x.open('clipitem', `id="clipitem-${clipId}"`);
      x.leaf('name', name); // named like its nest: "L02 Lightpass 1"
      x.leaf('enabled', clip.disabled ? 'FALSE' : 'TRUE');
      x.leaf('duration', nestDuration);
      x.rate(r);
      x.leaf('start', clip.start);
      x.leaf('end', clip.end);
      // In sync: the hit shows the nest's frame at the same time as the main sequence.
      // (An un-synced layer's hit plays its nest from the first frame instead. A picture
      // directly on the track is the same on every frame, so it starts at 0.)
      const inPoint = direct || anim ? 0 : clip.start;
      x.leaf('in', inPoint);
      x.leaf('out', inPoint + clip.end - clip.start);
      x.leaf('compositemode', blendOf(layer).xml); // the layer's blend mode, like the Viewer
      if (direct) {
        // The picture itself (from the 03 Temp Art bin), its Scale if it isn't the
        // sequence's size, and the layer's opacity times the hit's own.
        x.empty('file', `id="file-layer-${layer.id}"`);
        if (ph.width && ph.height && (ph.width !== s.width || ph.height !== s.height)) writeScale(x, Math.max(s.width / ph.width, s.height / ph.height) * 100);
        const k = layerOpacity / 100;
        const o = k === 1 ? clip : { ...clip, opacity: Math.round(clip.opacity * k * 100) / 100, keyframes: clip.keyframes && clip.keyframes.map(([when, v]) => [when, Math.round(v * k * 100) / 100]) };
        if (o.keyframes || o.opacity !== 100) writeOpacity(x, o, inPoint);
      } else if (clip.look) {
        x.empty('sequence', `id="sequence-look-${layer.id}-${clip.look}"`); // its look nest, from the 05 Look Nests bin
        if (clip.keyframes || clip.opacity !== 100) writeOpacity(x, clip, inPoint);
      } else {
        x.empty('sequence', `id="sequence-layer-${layer.id}"`); // the nest, from the 01 Layer Nests bin
        if (clip.keyframes || clip.opacity !== 100) writeOpacity(x, clip, inPoint);
      }
      x.close('clipitem');
      if (clip.dissolveOut) {
        writeDissolve(x, r, clip.end - clip.dissolveOut, clip.end, 'end-black');
        dissolveCount++;
      }
    }
    x.close('track');
  };
  // The video format block every sequence starts with.
  const writeFormat = () => {
    x.open('format');
    x.open('samplecharacteristics');
    x.rate(r);
    x.leaf('width', s.width);
    x.leaf('height', s.height);
    x.leaf('anamorphic', 'FALSE');
    x.leaf('pixelaspectratio', 'square');
    x.leaf('fielddominance', 'none');
    x.leaf('colordepth', 24);
    x.close('samplecharacteristics');
    x.close('format');
  };
  // Song sections as markers (named, at each section's first frame: for a label exactly
  // on a beat, the frame that beat falls in, like a hit on it).
  const writeMarkers = () => {
    for (const sec of (project.sections || []).slice().sort((a, b) => a.start - b.start)) {
      x.open('marker');
      x.leaf('comment', '');
      x.leaf('name', sec.name);
      x.leaf('in', Math.max(0, Math.floor(sec.start * r.exact + 1e-6)));
      x.leaf('out', -1);
      x.close('marker');
    }
  };

  // ---- What goes on the main sequence's tracks, bottom first: a layer each, or (groups
  //      as nests) one whole group for a run of its layers. A group with no hits at all
  //      is just an empty track.
  const units = [];
  for (const tr of tracks) {
    const g = groupNests && tr.layer.group != null ? (project.groups || []).find((gr) => gr.id === tr.layer.group) : null;
    const last = units[units.length - 1];
    if (g && last?.group === g) last.tracks.push(tr);
    else units.push({ group: g, tracks: [tr] });
  }
  units.forEach((u, k) => {
    if (!u.group) return;
    u.id = `group-${u.group.id}-${k}`;
    u.hasClips = u.tracks.some((tr) => tr.clips.length);
    const nums = u.tracks.map((tr) => trackNumber(project, project.layers.indexOf(tr.layer)));
    const lo = Math.min(...nums);
    const hi = Math.max(...nums);
    u.name = `${trackLabel(lo)}${hi > lo ? `–${String(hi).padStart(2, '0')}` : ''} ${u.group.name}`;
    // The group's clip: the group's own blend mode (its nest's mode, like in the Viewer).
    u.mode = blendOf(u.group).xml;
    u.solid = solidUnder(blendOf(u.group), 'group'); // (the solid at the bottom of its nest)
  });
  const groupUnits = units.filter((u) => u.group && u.hasClips);

  x.open('xmeml', 'version="4"');

  // ---- One bin that holds everything, named like the saved file.
  openBin(x, sequenceName);

  // ---- The bins. Each picture and the song are described in full once, in their bin;
  //      the nests and the main sequence just refer to them by id.
  openBin(x, BINS.art);
  for (const t of used) if (!placeholders.get(t.layer.id).solid) writeMasterStill(x, r, placeholders.get(t.layer.id), `file-layer-${t.layer.id}`);
  closeBin(x);
  const solids = used.filter((t) => placeholders.get(t.layer.id).solid);
  // Which solid each layer's nest gets (Solid Colors don't need one: they cover the frame).
  const nestSolid = (t) => (placeholders.get(t.layer.id)?.solid ? null : solidUnder(blendOf(t.layer), 'layer'));
  const underColors = new Set(['#000000', ...nested.map(nestSolid).filter(Boolean)]);
  openBin(x, BINS.solids); // (always: the black solid on V1)
  for (const c of underColors) writeMasterMatte(x, r, { name: UNDER_SOLIDS[c].name, solid: c }, UNDER_SOLIDS[c].id);
  for (const t of solids) writeMasterMatte(x, r, placeholders.get(t.layer.id), `file-layer-${t.layer.id}`);
  closeBin(x);
  if (song || stems.length) {
    openBin(x, BINS.audio);
    if (song) writeMasterAudio(x, r, song, songFrames, 'song');
    for (const st of stems) writeMasterAudio(x, r, st, stemFrames(st), `stem-${st.id}`);
    closeBin(x);
  }
  if (nested.length) openBin(x, BINS.nests);
  for (const t of nested) writeLayerNest(x, r, t.layer.id, nestName(project, project.layers.indexOf(t.layer)), placeholders.get(t.layer.id), nestLength(t), s, t.layer.opacity ?? 100, t.layer.effects, nestSolid(t));
  if (nested.length) closeBin(x);
  // Look nests (clip effects): each holds its layer's nest, the whole nest long and in
  // sync, plus a "CTS look" marker saying what to add to that clip. (After the layer
  // nests, since they refer to them.)
  const withLooks = nested.filter((t) => t.looks.length);
  if (withLooks.length) {
    openBin(x, BINS.looks);
    for (const t of withLooks) {
      const layerNest = nestName(project, project.layers.indexOf(t.layer));
      const len = nestLength(t);
      for (const look of t.looks) {
        x.open('sequence', `id="sequence-look-${t.layer.id}-${look.n}"`);
        x.leaf('name', lookNestName(layerNest, look.n));
        x.leaf('duration', len);
        x.rate(r);
        x.timecode(r);
        x.open('media');
        x.open('video');
        writeFormat();
        x.open('track');
        x.leaf('enabled', 'TRUE');
        x.leaf('locked', 'FALSE');
        x.open('clipitem', `id="clipitem-look-${t.layer.id}-${look.n}"`);
        x.leaf('name', layerNest);
        x.leaf('enabled', 'TRUE');
        x.leaf('duration', len);
        x.rate(r);
        x.leaf('start', 0);
        x.leaf('end', len);
        x.leaf('in', 0);
        x.leaf('out', len);
        x.empty('sequence', `id="sequence-layer-${t.layer.id}"`); // its layer's nest
        x.close('clipitem');
        x.close('track');
        x.close('video');
        writeNestAudio(x);
        x.close('media');
        x.open('marker');
        x.leaf('comment', clipLookNote(look.fx, layerNest));
        x.leaf('name', 'CTS look');
        x.leaf('in', 0);
        x.leaf('out', -1);
        x.close('marker');
        x.close('sequence');
      }
    }
    closeBin(x);
  }
  if (groupUnits.length) {
    openBin(x, BINS.groups);
    for (const u of groupUnits) {
      x.open('sequence', `id="sequence-${u.id}"`);
      x.leaf('name', u.name);
      x.leaf('duration', duration);
      x.rate(r);
      x.timecode(r);
      x.open('media');
      x.open('video');
      writeFormat();
      if (u.solid) writeSolidTrack(x, r, u.solid, duration, `group-${u.id}`); // (under its layers)
      for (const tr of u.tracks) writeTrack(tr); // its layers, bottom first
      x.close('video');
      writeNestAudio(x);
      x.close('media');
      writeMarkers(); // (the song sections, inside the group too)
      x.close('sequence');
    }
    closeBin(x);
  }

  // ---- The main sequence (in the top bin, next to the three above).
  x.open('sequence', 'id="sequence-1"');
  x.leaf('name', sequenceName);
  x.leaf('duration', duration);
  x.rate(r);
  x.timecode(r);
  x.open('media');

  // ---- Video: the first <track> is V1. layers[0] is the bottom layer, so the layers
  //      go in list order, after any empty tracks that sit underneath them.
  x.open('video');
  writeFormat();

  // V1: the black solid, under everything. Then any tracks between it and the bottom
  // layer: empty, for your own footage.
  writeSolidTrack(x, r, '#000000', duration, 'main');
  for (let i = 1; i < emptyBelow; i++) {
    x.open('track');
    x.leaf('enabled', 'TRUE');
    x.leaf('locked', 'FALSE');
    x.close('track');
  }

  for (const u of units) {
    if (!u.group) {
      writeTrack(u.tracks[0]);
      continue;
    }
    // A group as a nest: clips of its nest, in sync, ONLY where its layers have hits (runs
    // of hits less than a second apart share one clip), so the nest isn't played where
    // it's empty. (None of its layers showing: the group's track is off too.)
    x.open('track');
    x.leaf('enabled', u.tracks.some((tr) => trackOn(tr.layer)) ? 'TRUE' : 'FALSE');
    x.leaf('locked', 'FALSE');
    groupSpans(u, Math.round(r.exact)).forEach(([start, end], k) => {
      x.open('clipitem', `id="clipitem-${u.id}${k ? `-${k + 1}` : ''}"`);
      x.leaf('name', u.name);
      x.leaf('enabled', 'TRUE');
      x.leaf('duration', duration);
      x.rate(r);
      x.leaf('start', start);
      x.leaf('end', end);
      x.leaf('in', start);
      x.leaf('out', end);
      x.leaf('compositemode', u.mode);
      x.empty('sequence', `id="sequence-${u.id}"`); // the group's nest, from the 00 Group Nests bin
      x.close('clipitem');
    });
    x.close('track');
  }
  x.close('video');

  // ---- Audio: the song on A1, then the stems, each on its own track, muted (a track
  //      that's off), so only the song is heard.
  x.open('audio');
  x.leaf('numOutputChannels', 2);
  x.open('format');
  x.open('samplecharacteristics');
  x.leaf('depth', 16);
  x.leaf('samplerate', song?.sampleRate || stems[0]?.sampleRate || 48000);
  x.close('samplecharacteristics');
  x.close('format');
  const writeAudioTrack = (a, frames, id, on) => {
    x.open('track');
    x.leaf('enabled', on ? 'TRUE' : 'FALSE');
    x.leaf('locked', 'FALSE');
    x.open('clipitem', `id="clipitem-${id}"`);
    x.leaf('name', a.name);
    x.leaf('enabled', 'TRUE');
    x.leaf('duration', frames);
    x.rate(r);
    x.leaf('start', 0);
    x.leaf('end', frames);
    x.leaf('in', 0);
    x.leaf('out', frames);
    x.empty('file', `id="file-${id}"`); // the audio, from the 02 Audio bin
    x.open('sourcetrack');
    x.leaf('mediatype', 'audio');
    x.leaf('trackindex', 1);
    x.close('sourcetrack');
    x.close('clipitem');
    x.close('track');
  };
  if (song) writeAudioTrack(song, songFrames, 'song', true);
  for (const st of stems) writeAudioTrack(st, stemFrames(st), `stem-${st.id}`, false);
  x.close('audio');

  x.close('media');

  // Song sections become sequence markers.
  writeMarkers();
  // Pictures directly on the tracks: each layer's "CTS look" note (its effects) as a
  // marker here, named after the layer (with nests it's inside the layer's nest).
  for (const t of used) {
    if (!isDirect(t.layer)) continue;
    const note = lookNote(t.layer.effects, t.layer.opacity ?? 100);
    if (!note) continue;
    x.open('marker');
    x.leaf('comment', note);
    x.leaf('name', `CTS look: ${nestName(project, project.layers.indexOf(t.layer))}`);
    x.leaf('in', 0);
    x.leaf('out', -1);
    x.close('marker');
  }

  x.close('sequence');
  closeBin(x); // (the one bin around everything)
  x.close('xmeml');
  const lookMarkers = used.filter((t) => lookNote(t.layer.effects)).length; // layers with a "CTS look" marker
  const lookNests = withLooks.reduce((n, t) => n + t.looks.length, 0); // clip looks (look nests)
  return { xml: x.text(), clipCount, trackCount: units.length, groupNests: groupUnits.length, disabledCount, hiddenTracks, dissolveCount, keyframedFades: fades === 'dissolve' ? keyframedFades : 0, shapedFades, lookMarkers, lookNests, triggered };
}

// How long a still picture's clip is in Premiere (an hour: longer than any song).
const STILL_LENGTH = (r) => r.timebase * 60 * 60;

// A still image file, described in full.
function writeFile(x, r, ph, id, duration) {
  x.open('file', `id="${id}"`);
  x.leaf('name', ph.name);
  x.leaf('pathurl', pathToUrl(ph.path));
  x.rate(r);
  x.leaf('duration', duration);
  x.timecode(r);
  x.open('media');
  x.open('video');
  x.open('samplecharacteristics');
  x.rate(r);
  x.leaf('width', ph.width);
  x.leaf('height', ph.height);
  x.leaf('anamorphic', 'FALSE');
  x.leaf('pixelaspectratio', 'square');
  x.leaf('fielddominance', 'none');
  x.close('samplecharacteristics');
  x.close('video');
  x.close('media');
  x.close('file');
}

// A bin (a folder in Premiere's Project panel) and what's in it.
function openBin(x, name) {
  x.open('bin');
  x.leaf('name', name);
  x.open('children');
}
function closeBin(x) {
  x.close('children');
  x.close('bin');
}

// A picture as a "master clip" in a bin, with its file described in full.
function writeMasterStill(x, r, ph, fileId) {
  if (ph.video) {
    writeMasterVideo(x, ph, fileId);
    return;
  }
  const len = r.timebase * 60 * 60;
  x.open('clip', `id="masterclip-${fileId}"`);
  x.leaf('name', ph.name);
  x.leaf('duration', len);
  x.rate(r);
  x.leaf('ismasterclip', 'TRUE');
  x.open('media');
  x.open('video');
  x.open('track');
  x.open('clipitem', `id="clipitem-master-${fileId}"`);
  x.leaf('name', ph.name);
  x.leaf('duration', len);
  x.rate(r);
  x.leaf('start', 0);
  x.leaf('end', len);
  x.leaf('in', 0);
  x.leaf('out', len);
  writeFile(x, r, ph, fileId, len);
  x.close('clipitem');
  x.close('track');
  x.close('video');
  x.close('media');
  x.close('clip');
}

// A Solid Color layer's Color Matte as a master clip (04 Solids bin).
function writeMasterMatte(x, r, ph, fileId) {
  const len = r.timebase * 60 * 60;
  x.open('clip', `id="masterclip-${fileId}"`);
  x.leaf('name', ph.name);
  x.leaf('duration', len);
  x.rate(r);
  x.leaf('ismasterclip', 'TRUE');
  x.open('media');
  x.open('video');
  x.open('track');
  writeMatte(x, r, ph, `matte-master-${fileId}`, len, len, null);
  x.close('generatoritem');
  x.close('track');
  x.close('video');
  x.close('media');
  x.close('clip');
}

// A track holding one of the UNDER_SOLIDS (`color`), `length` frames long from 0:00.
// `where` keeps its id unique.
function writeSolidTrack(x, r, color, length, where) {
  const u = UNDER_SOLIDS[color];
  x.open('track');
  x.leaf('enabled', 'TRUE');
  x.leaf('locked', 'FALSE');
  writeMatte(x, r, { name: u.name, solid: color }, `${u.id}-${where}`, length, r.timebase * 60 * 60, `masterclip-${u.id}`);
  x.close('generatoritem');
  x.close('track');
}

// A Color Matte on a track: `length` frames from the start; `masterId` points it to its
// master clip in the 04 Solids bin. The color goes in twice, under Premiere's name for it
// (fillcolor) and Final Cut's (color), exactly as tested.
function writeMatte(x, r, ph, id, length, duration, masterId) {
  const hex = ph.solid.replace('#', '');
  const [red, green, blue] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  x.open('generatoritem', `id="${id}"`);
  x.leaf('name', ph.name);
  x.leaf('enabled', 'TRUE');
  x.leaf('duration', duration);
  x.rate(r);
  x.leaf('start', 0);
  x.leaf('end', length);
  x.leaf('in', 0);
  x.leaf('out', length);
  if (masterId) x.leaf('masterclipid', masterId);
  x.open('effect');
  x.leaf('name', 'Color');
  x.leaf('effectid', 'Color');
  x.leaf('effectcategory', 'Matte');
  x.leaf('effecttype', 'generator');
  x.leaf('mediatype', 'video');
  for (const [attrs, pid] of [['authoringApp="PremierePro"', 'fillcolor'], ['', 'color']]) {
    x.open('parameter', attrs || undefined);
    x.leaf('parameterid', pid);
    x.leaf('name', 'Color');
    x.open('value');
    x.leaf('alpha', 255);
    x.leaf('red', red);
    x.leaf('green', green);
    x.leaf('blue', blue);
    x.close('value');
    x.close('parameter');
  }
  x.close('effect');
}

// The song as a master clip in the Audio bin, with its file described in full.
function writeMasterAudio(x, r, song, frames, id) {
  x.open('clip', `id="masterclip-${id}"`);
  x.leaf('name', song.name);
  x.leaf('duration', frames);
  x.rate(r);
  x.leaf('ismasterclip', 'TRUE');
  x.open('media');
  x.open('audio');
  x.open('track');
  x.open('clipitem', `id="clipitem-master-${id}"`);
  x.leaf('name', song.name);
  x.leaf('duration', frames);
  x.rate(r);
  x.leaf('start', 0);
  x.leaf('end', frames);
  x.leaf('in', 0);
  x.leaf('out', frames);
  x.open('file', `id="file-${id}"`);
  x.leaf('name', song.name);
  x.leaf('pathurl', pathToUrl(song.path));
  x.rate(r);
  x.leaf('duration', frames);
  x.timecode(r);
  x.open('media');
  x.open('audio');
  x.open('samplecharacteristics');
  x.leaf('depth', 16);
  x.leaf('samplerate', song.sampleRate);
  x.close('samplecharacteristics');
  x.leaf('channelcount', song.channels);
  x.close('audio');
  x.close('media');
  x.close('file');
  x.open('sourcetrack');
  x.leaf('mediatype', 'audio');
  x.leaf('trackindex', 1);
  x.close('sourcetrack');
  x.close('clipitem');
  x.close('track');
  x.close('audio');
  x.close('media');
  x.close('clip');
}

// A light pass video as a master clip in a bin (03 Temp Art), described in full at its own
// frame rate.
function writeMasterVideo(x, ph, fileId) {
  const v = ph.video;
  const vr = rateFor(videoFps(v));
  x.open('clip', `id="masterclip-${fileId}"`);
  x.leaf('name', ph.name);
  x.leaf('duration', v.frames);
  x.rate(vr);
  x.leaf('ismasterclip', 'TRUE');
  x.open('media');
  x.open('video');
  x.open('track');
  x.open('clipitem', `id="clipitem-master-${fileId}"`);
  x.leaf('name', ph.name);
  x.leaf('duration', v.frames);
  x.rate(vr);
  x.leaf('start', 0);
  x.leaf('end', v.frames);
  x.leaf('in', 0);
  x.leaf('out', v.frames);
  x.open('file', `id="${fileId}"`);
  x.leaf('name', ph.name);
  x.leaf('pathurl', pathToUrl(v.path));
  x.rate(vr);
  x.leaf('duration', v.frames);
  x.timecode(vr);
  x.open('media');
  x.open('video');
  x.open('samplecharacteristics');
  x.rate(vr);
  x.leaf('width', v.width);
  x.leaf('height', v.height);
  x.leaf('anamorphic', 'FALSE');
  x.leaf('pixelaspectratio', 'square');
  x.leaf('fielddominance', 'none');
  x.close('samplecharacteristics');
  x.close('video');
  x.close('media');
  x.close('file');
  x.close('clipitem');
  x.close('track');
  x.close('video');
  x.close('media');
  x.close('clip');
}

// A layer's nested sequence ("L02 Lightpass 1"): the sequence's size and frame rate, with the
// layer's placeholder image on V1 for `duration` frames. In Premiere you replace what's
// inside it with your own light pass. `opacity`: the layer's opacity (%), put on that
// picture (or video) when it's under 100. `effects`: the layer's effects, written as a
// "CTS look" marker (see lookMarker). `solid`: the color of the solid under the picture
// (on V1, the picture then on V2), or null for none (see solidUnder).
function writeLayerNest(x, r, id, name, ph, duration, s, opacity = 100, effects = null, solid = null) {
  const layerOpacity = () => { if (opacity < 100) writeOpacity(x, { opacity, keyframes: null }); };
  const end = () => {
    writeNestAudio(x);
    x.close('media');
    lookMarker(x, effects, opacity);
    x.close('sequence');
  };
  x.open('sequence', `id="sequence-layer-${id}"`);
  x.leaf('name', name);
  x.leaf('duration', duration);
  x.rate(r);
  x.timecode(r);
  x.open('media');
  x.open('video');
  x.open('format');
  x.open('samplecharacteristics');
  x.rate(r);
  x.leaf('width', s.width);
  x.leaf('height', s.height);
  x.leaf('anamorphic', 'FALSE');
  x.leaf('pixelaspectratio', 'square');
  x.leaf('fielddominance', 'none');
  x.leaf('colordepth', 24);
  x.close('samplecharacteristics');
  x.close('format');
  if (solid) writeSolidTrack(x, r, solid, duration, `layer-${id}`);
  x.open('track');
  x.leaf('enabled', 'TRUE');
  x.leaf('locked', 'FALSE');
  if (ph.video) {
    // A light pass video: copies of it as Premiere clips (one, or back to back when it
    // loops), each placed on a whole frame. start / end count in the nest's frames, in /
    // out in the video's own frames, exactly as tested in Premiere (videoFrames.js).
    const v = ph.video;
    const vr = rateFor(videoFps(v));
    nestCopies(v, duration, r.exact).forEach((c, k) => {
      x.open('clipitem', `id="clipitem-nest-${id}-${k + 1}"`);
      x.leaf('name', ph.name);
      x.leaf('enabled', 'TRUE');
      x.leaf('duration', v.frames);
      x.rate(vr);
      x.leaf('start', c.start);
      x.leaf('end', c.end);
      x.leaf('in', c.in);
      x.leaf('out', c.out);
      x.leaf('pixelaspectratio', 'square');
      x.leaf('anamorphic', 'FALSE');
      x.empty('file', `id="file-layer-${id}"`); // the video, from the 03 Temp Art bin
      layerOpacity();
      x.close('clipitem');
    });
    x.close('track');
    x.close('video');
    end();
    return;
  }
  if (ph.solid) {
    // A Solid Color: its Color Matte, pointing to the master in the 04 Solids bin.
    writeMatte(x, r, ph, `matte-nest-${id}`, duration, r.timebase * 60 * 60, `masterclip-file-layer-${id}`);
    layerOpacity();
    x.close('generatoritem');
    x.close('track');
    x.close('video');
    end();
    return;
  }
  x.open('clipitem', `id="clipitem-nest-${id}"`);
  x.leaf('name', ph.name);
  x.leaf('enabled', 'TRUE');
  x.leaf('duration', r.timebase * 60 * 60);
  x.rate(r);
  x.leaf('start', 0);
  x.leaf('end', duration);
  x.leaf('in', 0);
  x.leaf('out', duration);
  // (No alphatype: Premiere reads the picture's own transparency, so a light pass with a
  // see-through background stays see-through.)
  x.leaf('pixelaspectratio', 'square');
  x.leaf('anamorphic', 'FALSE');
  x.empty('file', `id="file-layer-${id}"`); // its picture, from the 03 Temp Art bin
  // A linked original that isn't the sequence's size (Media: Link to the original files):
  // scaled up / down so it fills the frame, like the Viewer shows it.
  if (ph.width && ph.height && (ph.width !== s.width || ph.height !== s.height)) {
    writeScale(x, Math.max(s.width / ph.width, s.height / ph.height) * 100);
  }
  layerOpacity();
  x.close('clipitem');
  x.close('track');
  x.close('video');
  end();
}

// Motion → Scale (%), on a clip.
function writeScale(x, percent) {
  x.open('filter');
  x.open('effect');
  x.leaf('name', 'Basic Motion');
  x.leaf('effectid', 'basic');
  x.leaf('effectcategory', 'motion');
  x.leaf('effecttype', 'motion');
  x.leaf('mediatype', 'video');
  x.open('parameter', 'authoringApp="PremierePro"');
  x.leaf('parameterid', 'scale');
  x.leaf('name', 'Scale');
  x.leaf('valuemin', 0);
  x.leaf('valuemax', 1000);
  x.leaf('value', Math.round(percent * 1000) / 1000);
  x.close('parameter');
  x.close('effect');
  x.close('filter');
}

// A layer's effects, as a note for Premiere: a marker named "CTS look" at 0:00 in its
// nest, whose comment lists what to add to the picture in the nest, in order, e.g.
//   1. Lumetri Color → Basic Correction: Temperature 20, Exposure 0.5
//   2. ProcAmp: Hue -20°
// (Nothing when the layer has no effects, or its fx switch is off.)
export function lookNote(effects, opacity = 100) {
  if (!hasActiveEffects(effects)) return '';
  const lines = premiereSteps(effects).map((st, i) => `${i + 1}. ${st.effect}: ${st.settings.map(([label, v]) => `${label} ${v}`).join(', ')}`);
  return [
    'Add to the clip in this nest, in order:',
    ...lines,
    ...(opacity < 100 ? [`Opacity already set (${opacity}%).`] : []),
  ].join('\n');
}
function lookMarker(x, effects, opacity) {
  const note = lookNote(effects, opacity);
  if (!note) return;
  x.open('marker');
  x.leaf('comment', note);
  x.leaf('name', 'CTS look');
  x.leaf('in', 0);
  x.leaf('out', -1);
  x.close('marker');
}

// How many video tracks the export puts on the main sequence for the layers: one per
// layer, but a run of a group's layers is ONE track (its nest). Same rule as buildXmeml.
export function mainTrackCount(project) {
  let n = 0;
  let last;
  for (const layer of project.layers) {
    const g = layer.group != null ? (project.groups || []).find((gr) => gr.id === layer.group) : null;
    if (!g || g !== last) n++;
    last = g;
  }
  return n;
}

// Where a group's nest clip goes on the main sequence: [start, end] frames covering all
// of its layers' hits, with runs closer than `join` frames merged into one span.
export function groupSpans(u, join) {
  const spans = u.tracks.flatMap((tr) => tr.clips.map((c) => [c.start, c.end])).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [s, e] of spans) {
    const last = out[out.length - 1];
    if (last && s <= last[1] + join) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

// A look nest's name: "L02 Lightpass 1 · Look 1".
export const lookNestName = (layerNest, n) => `${layerNest} · Look ${n}`;

// A look nest's "CTS look" note: what to add to the clip inside it, in order.
export function clipLookNote(fx, layerNest) {
  const lines = premiereSteps(fx).map((st, i) => `${i + 1}. ${st.effect}: ${st.settings.map(([label, v]) => `${label} ${v}`).join(', ')}`);
  return [
    'Add to the clip in this nest, in order:',
    ...lines,
    `Shared by all hits with this look. Layer effects go in ${layerNest}.`,
  ].join('\n');
}

// A nest's (empty) audio part.
function writeNestAudio(x) {
  x.open('audio');
  x.leaf('numOutputChannels', 2);
  x.open('format');
  x.open('samplecharacteristics');
  x.leaf('depth', 16);
  x.leaf('samplerate', 48000);
  x.close('samplecharacteristics');
  x.close('format');
  x.close('audio');
}

// A Cross Dissolve at the start of a clip (fading in from nothing: 'start-black') or at
// its end (fading out to nothing: 'end-black'). On an empty part of a track, Premiere's
// Cross Dissolve fades the clip from / to transparent, just like an opacity fade.
function writeDissolve(x, r, start, end, alignment) {
  x.open('transitionitem');
  x.rate(r);
  x.leaf('start', start);
  x.leaf('end', end);
  x.leaf('alignment', alignment);
  x.open('effect');
  x.leaf('name', 'Cross Dissolve');
  x.leaf('effectid', 'Cross Dissolve');
  x.leaf('effectcategory', 'Dissolve');
  x.leaf('effecttype', 'transition');
  x.leaf('mediatype', 'video');
  x.leaf('wipecode', 0);
  x.leaf('wipeaccuracy', 100);
  x.leaf('startratio', 0);
  x.leaf('endratio', 1);
  x.leaf('reverse', 'FALSE');
  x.close('effect');
  x.close('transitionitem');
}

// Keyframe times count in the clip's SOURCE (the nest's own timeline, like Premiere's own
// exports do), so they're shifted by the clip's in point (`inPoint`).
function writeOpacity(x, clip, inPoint = 0) {
  x.open('filter');
  x.open('effect');
  x.leaf('name', 'Opacity');
  x.leaf('effectid', 'opacity');
  x.leaf('effectcategory', 'motion');
  x.leaf('effecttype', 'motion');
  x.leaf('mediatype', 'video');
  x.open('parameter', 'authoringApp="PremierePro"');
  x.leaf('parameterid', 'opacity');
  x.leaf('name', 'Opacity');
  x.leaf('valuemin', 0);
  x.leaf('valuemax', 100);
  x.leaf('value', clip.opacity);
  for (const [when, value] of clip.keyframes || []) {
    x.open('keyframe');
    x.leaf('when', inPoint + when);
    x.leaf('value', value);
    x.close('keyframe');
  }
  x.close('parameter');
  x.close('effect');
  x.close('filter');
}
