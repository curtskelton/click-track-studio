// timeline.js — The timeline: song sections, time ruler (with the loop), beat markers
// and bar lines over the click track, the song waveform, and one lane per layer
// showing its hits as clips (a folded group is one summary lane), plus a waveform row per
// stem. Each lane's header shows its light box (which glows as the layer lights up), and
// has hide / solo / fx / lock buttons, and Ctrl+wheel over the headers
// makes every lane taller or shorter (vertical zoom). Handles mouse editing:
// select, drag (with the magnet), resize, drag fades, zoom, scroll, the M (mute)
// buttons, renaming a layer or section by double-clicking it, dragging sections and
// the loop's edges. (The sections strip and loop band are drawn by sectionStrip.js.)
//
// New concept — <canvas>: instead of creating a page element for every hit (slow
// once you have thousands), we paint everything as pixels on one canvas, and only
// the part that's on screen. We repaint only when something changes, or ~60 times
// a second while playing.
//
// Screen layout, top to bottom:
//   sections strip  |  click row (beat markers, bars)  |  song waveform  |
//   stems (one row each)  |  ruler (frames, timecode, loop)  |  lanes…
// (audio up top, in green; the ruler, video frames in orange, right above the layers)
// The left column (HEADER_W wide) shows each layer's light box, name and layer number (L1,
// L2…, the same number as the Premiere video track it will import onto). Like Premiere, the bottom lane is the lowest track: layer 1 sits
// at the bottom and the highest layer at the top. (In the project, layers[0] is the
// bottom layer, so the lanes on screen are that list upside down: see `rows`.)

import { store, changed } from '../state/store.js';
import * as actions from '../state/actions.js';
import { media } from '../audio/audioFiles.js';
import { hitLength, hitFadeIn, hitFadeOut, trackNumber, isLayerShown, hitLook, carryLook, cleanDesign, fadeOutForLength } from '../state/project.js';
import { getLanes, playedLength, laneOpacityAt, playedFades } from '../state/lanes.js';
import { baseClicks } from '../state/fittedBeats.js';
import { gridFor, firstDownbeat } from '../util/grid.js';
import { lowerIndex, nearest } from '../util/snap.js';
import { fadeFrames, envelopeAt, hitShapes } from '../util/envelope.js';
import { isSpecialShape } from '../util/fadeShapes.js';
import { snapToFrame, floorToFrame } from '../util/time.js';
import { framesLate } from '../state/lateHits.js';

// While a hit's edge is dragged: a hit at full brightness for at most a frame keeps its
// fade out running the whole way (fadeOutForLength). Back to its own value if unchanged.
function followFade(h, o) {
  const fo = fadeOutForLength(o.length, o.fadeIn, o.fadeOut, h.length);
  if (fo !== o.fadeOut) h.fadeOut = fo;
  else if (o.own.fadeOut == null) delete h.fadeOut;
  else h.fadeOut = o.own.fadeOut;
}
import { layerColor } from '../util/colors.js';
import { toggleStem, setStemFlag, renameStem, moveStemTo } from '../audio/stems.js';
import { markerOnFrame } from '../util/beatPos.js';
import { levelAt } from '../audio/volumeLevels.js';
import { drawSectionStrip, drawSectionLines, drawLoop, drawTimeRanges, sectionHitAt, loopEdgeAt } from './sectionStrip.js';
import { getRanges, setRanges, tidyRanges, clearRanges } from '../state/timeRanges.js';
import { compareSections, pluralName } from '../state/sectionCompare.js';
import { edgeFrames, bestSync, nearestEdge } from '../util/syncGuides.js';

// Sync guides: how close (pixels) a dragged hit's edge must come to another hit's start
// (or end) before it sticks there. See util/syncGuides.js.
const SYNC_PX = 8;
const RANGE_EDGE_PX = 5; // how close (pixels) to a time selection's start / end counts as on it
import { WaveTiles } from './waveTiles.js';
import { status } from '../ui/status.js';
import { syncLinks, crossfadeOf } from '../state/links.js';
import { hasActiveEffects, hasChangedEffects, effectsSummary } from '../util/effects.js';import { blendOf, solidUnder } from '../util/blendModes.js';
import { proxyInfo } from '../video/proxies.js';
import { fpsMismatch, fpsText, videoFps, mismatchText, copyStart } from '../video/videoFrames.js';
import { rateFor } from '../export/xmeml.js';
import { viewerImageState } from '../ui/viewerPanel.js';
import { renameSection, dragSection, snapEdge, setLoop, getLoop, placeSectionCopy } from '../state/sections.js';

// From the top: song sections strip, beat markers row, song waveform, the stem rows (one
// per stem, if any), the ruler (frames and timecode), then the layers. The audio rows sit
// together up top; the ruler (video: frames) sits right on top of the layers it times.
const STRIP_H = 18;
const RULER_H = 26;
const CLICK_H = 32;
const SONG_H = 50;
const STEM_H = 30;
// The layer names column's width. Drag the line between the names and the lanes to make
// it wider or narrower (remembered; double-click the line for the normal width).
const HEADER_W_DEFAULT = 320;
const HEADER_W_MIN = 280;
const HEADER_W_MAX = 560;
let HEADER_W = HEADER_W_DEFAULT;
const CLICK_Y = STRIP_H;
const SONG_Y = CLICK_Y + CLICK_H;
const STEMS_Y = SONG_Y + SONG_H;
// These change: LANE_H with the vertical zoom (Ctrl+wheel over the layer names), and
// RULER_Y / LANES_TOP with the number of stems. updateGeometry() keeps them current.
let LANE_H = 44;
let RULER_Y = STEMS_Y;
let LANES_TOP = RULER_Y + RULER_H;
export const LANE_H_MIN = 20;
export const LANE_H_MAX = 96;
const GEO = { stripH: STRIP_H, rulerY: RULER_Y, rulerH: RULER_H, headerW: HEADER_W, lanesTop: LANES_TOP };
const GRIP_W = 11;                     // the strip on a layer's left edge (its color bar)
const COLOR_W = 5;                     // how wide the color bar is drawn (click it: its color)
const COLOR_HIT = 9;                   // …and how far in from the edge a click still hits it
const INDENT = 10;                     // layers inside a group sit this much to the right
const NAME_X = 40;                     // where a lane's name starts in the header (after its light box)
const SWITCHES_W = 76;                 // the hide / solo / fx / lock buttons, right of the name
const PIC_W = 18;                      // the light pass picture icon, just left of them
const BLEND_W = 48; // the blend mode menu (Lighten ▾), between the picture icon and the eye
const nameRoom = () => HEADER_W - NAME_X - 44 - SWITCHES_W - BLEND_W - 2 - PIC_W - 4;
let NAME_W = nameRoom(); // room for a layer's name (grows with the names column)
// The "Black Solid" lines (see solidStrips): how tall they are. They stay thin whatever
// the lane height.
const SOLID_H = 4;
// Is this lane a layer (not a group's title row or a folded group)?
const isLayerRow = (r) => Boolean(r) && !r.isGroup && !r.isGroupHead;

// Colors (flat greys, green highlight). Keep these in step with styles.css.
const C = {
  bg: '#0e0e0e',
  header: '#161616',
  headerAlt: '#141414',
  headerActive: '#202020',
  rowBg: '#121212',
  laneA: '#151515',
  laneB: '#111111',
  line: '#272727',
  text: '#dddddd',
  muted: '#8f8f8f',
  faint: '#505050',
  accent: '#34c062',
  marker: '#ff8a3d',     // orange: the app's second color (busy, solo…)
  // Color code: AUDIO things are green (the waveforms, the beat markers, bars and beat
  // lines, all of which come from the sound), VIDEO things are orange (the ruler's
  // frames and timecode, frame lines). The audio green is lighter and yellower than the
  // accent green, so beat markers never look like the playhead.
  audio: '#8fd16a',      // beat markers
  audioBar: '#bdeb9c',   // bar lines (the first beat of a bar)
  audioRgb: '143,209,106',
  wave: '#5a8a5f',       // the song waveform
  clickWave: 'rgba(143,209,106,0.16)',
  video: '#ff8a3d',      // the ruler's frame ticks
  videoText: '#d9a07a',  // the ruler's timecode (a softer orange, easy to read)
  videoRgb: '255,138,61',
  playhead: '#34c062',
  rec: '#ff4d5e',
  past: 'rgba(0,0,0,0.38)',
  mute: '#ff8a3d',
  // The "Black Solid" lines: dark and quiet, so they don't look like something to edit.
  solidRow: '#050505',
  solidLine: '#1b1b1b',
};
const SANS = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
const LANE_TINT = 0.07;       // how strongly a colored layer's lane is washed with its color
const FADE_HANDLE_H = 5;      // half the height of a fade handle's triangle (◢ / ◣)
const EDGE_FIRST = 4;         // px at a hit's very ends that always resize, even over a fade handle
const MONO = '"Cascadia Mono", Consolas, Menlo, monospace';

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

export class Timeline {
  constructor(canvas, { engine, onSeek, onContextMenu, onNameSection, onPicture, onDropPicture, onDropFiles, onColorBar, onEffects, onBlendMenu }) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.engine = engine;
    this.onSeek = onSeek;
    this.onContextMenu = onContextMenu; // right-click: app.js shows a menu
    this.onNameSection = onNameSection; // double-click the sections strip: app.js offers names
    this.sectionHover = null;           // { id, kind } of the section part under the mouse
    this.waves = new WaveTiles();       // draws the waveforms in ready-made strips
    this.ghost = null; // hits the constant-beat tool would add (see constantBeat.js)
    this.fitPreview = null; // { moves: { [beat index]: time } } while Slip settings is open
    this.onAfterDraw = null; // app.js hooks the timecode and the viewer in here

    this.w = 1;
    this.h = 1;
    this.dpr = 1;
    this.pxPerSec = 80;  // zoom level
    this.scrollX = 0;    // seconds at the left edge of the lanes
    this.scrollY = 0;    // pixels scrolled down through the lanes
    this.follow = true;  // keep the playhead on screen while playing
    // How tall every lane is (vertical zoom), remembered between sessions.
    try { LANE_H = clamp(Number(localStorage.getItem('cts.laneHeight')) || 44, LANE_H_MIN, LANE_H_MAX); } catch { /* default */ }
    // How wide the layer names column is, remembered between sessions.
    try { this.setHeaderWidth(Number(localStorage.getItem('cts.headerWidth')) || HEADER_W_DEFAULT, { save: false }); } catch { /* default */ }
    // Orange beat lines down through the layers (View menu). Off unless switched on.
    try { this.beatLines = localStorage.getItem('cts.beatLines') === 'on'; } catch { this.beatLines = false; }
    // Waveforms as their top half only, standing on the bottom of the row (View menu).
    try { this.rectified = localStorage.getItem('cts.rectifiedWaves') === 'on'; } catch { this.rectified = false; }

    this.drag = null;
    this.raf = 0;
    this.renaming = null;     // { layerId | groupId | stemId | sectionId, finish } while a name is being typed
    this.onPicture = onPicture;         // the picture icon was clicked: ({ layer } or { base: true })
    this.onDropPicture = onDropPicture; // a picture file was dropped on a layer name
    this.onDropFiles = onDropFiles;     // several files (or one below the layers) dropped on the names: import them as layers
    this.onColorBar = onColorBar;       // a color bar was clicked: ({ ids, clientX, clientY })
    this.onEffects = onEffects;         // open a layer's Effects window: ({ ids, clientX, clientY })
    this.onBlendMenu = onBlendMenu;     // a blend mode menu was clicked: ({ ids, clientX, clientY }), or a group's: ({ groupId, … })
    this.hoverGrip = null;    // id of the row whose L number the mouse is over (drag it to move)
    this.arrowSpots = [];     // the fade arrows drawn last time (see addFadeArrows)
    this.rangeDraft = null;   // while right-dragging a time selection: { start, end, others, edgeAt? }
    this.rangeEdgeHover = null; // the time selection's start / end under the mouse: { index, edge } (it lights up)
    this.syncGuide = null;    // while a dragged hit is stuck to another hit's edge: that frame
    this.skipNextMenu = false; // right after a right-drag: no right-click menu
    this.mouse = null;        // where the mouse is over the timeline ({ x, y })
    this.quickKeyHeld = false; // Q held down: light up the marker a Q+click would place a hit on
    // Ctrl + pointing at a layer's (or group's) name: the Viewer shows just that light pass.
    const peekKeys = (e) => this.updatePeek(Boolean(e.ctrlKey || e.metaKey));
    window.addEventListener('keydown', peekKeys, true);
    window.addEventListener('keyup', peekKeys, true);
    window.addEventListener('blur', () => this.updatePeek(false));

    // Alt pressed / let go: show or hide that lit-up marker. (Leaving the window while
    // holding Alt never sends a key-up, so leaving counts as letting go.) Holding Alt over
    // the lanes counts as using it with the mouse, so letting go doesn't jump to the menu
    // bar (see keyboard.js).
    const quickKey = (on) => {
      if (on === this.quickKeyHeld) return;
      this.quickKeyHeld = on;
      if (this.mouse) this.requestDraw();
    };
    const typing = (el) => el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyQ' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(e.target) && !document.querySelector('dialog[open]')) quickKey(true);
    }, true);
    window.addEventListener('keyup', (e) => { if (e.code === 'KeyQ') quickKey(false); }, true);
    window.addEventListener('blur', () => quickKey(false));

    canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
    canvas.addEventListener('pointercancel', (e) => this.onPointerUp(e));
    canvas.addEventListener('dblclick', (e) => this.onDoubleClick(e));
    canvas.addEventListener('pointerleave', () => {
      this.mouse = null;
      this.updatePeek(false);
      if (this.quickKeyHeld) this.requestDraw();
      if (this.sectionHover) { this.sectionHover = null; this.requestDraw(); }
      if (this.rangeEdgeHover != null) { this.rangeEdgeHover = null; this.requestDraw(); }
    });
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      // Just let go of a right-drag (a time selection): no menu.
      if (this.skipNextMenu) {
        this.skipNextMenu = false;
        return;
      }
      // Still holding the right button (menus that open on press): wait to see if it's a drag.
      if ((this.drag?.type === 'rangeDraw' || this.drag?.type === 'rangeEdge') && !this.drag.moved) {
        this.drag.menuEvent = e;
        return;
      }
      this.showMenuFor(e);
    });

    // Drop a picture file on a layer's name (its light pass).
    this.listenForDrops(canvas);

    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    store.on(() => this.requestDraw());
    this.resize();
  }

  // Right-click: work out what's under the mouse and ask app.js for the right menu.
  showMenuFor(e) {
    const { x, y } = this.pos(e);
    const row = y >= LANES_TOP ? this.rows[this.laneAt(y)] : null;
    const layer = isLayerRow(row) ? row : null;
    const groupRow = row?.isGroup || row?.isGroupHead ? row : null;
    const inHeader = x < HEADER_W;
    // Right-click a layer's (or group's) fx switch: its Effects window (like After Effects).
    if (inHeader && (layer || groupRow) && this.switchAt(x, y) === 'fx') {
      this.onEffects?.({ ids: groupRow ? groupRow.members.map((m) => m.id) : [layer.id], clientX: e.clientX, clientY: e.clientY });
      return;
    }
    // Right-clicking a layer name that isn't selected selects just it (like a hit).
    if (inHeader && layer && !store.layerSelection.has(layer.id)) this.pickLayers([layer.id], {});
    // …on its picture icon: that icon's own menu.
    const onPicture = inHeader && layer && this.inRect(x, y, this.pictureRect(this.laneY(this.laneAt(y))));
    // Above the layers: which part (sections strip, ruler…), and the section there.
    const area = y >= LANES_TOP ? 'lanes' : y < STRIP_H ? 'sections' : y >= RULER_Y ? 'ruler' : y < SONG_Y ? 'beats' : 'rows';
    const onSection = area === 'sections' ? sectionHitAt(this, GEO, x, y)?.span || null : null;
    // Right-clicking a hit that isn't selected selects just it (like Premiere), so the
    // menu's hit options apply to the hit you clicked.
    const onHit = area === 'lanes' && !inHeader ? this.hitAt(x, y)?.hit || null : null;
    const onStem = area === 'rows' ? this.stemAt(y) : null;
    if (onHit && !store.selection.has(onHit.id)) {
      store.selection.clear();
      store.selection.add(onHit.id);
      store.emit('selection');
    }
    this.onContextMenu?.({ layer, groupRow, inHeader, onPicture, area, section: onSection, hit: onHit, stem: onStem, time: Math.max(0, this.tAt(Math.max(x, HEADER_W))), clientX: e.clientX, clientY: e.clientY });
  }

  listenForDrops(canvas) {
    const dropRow = (e) => {
      const { x, y } = this.pos(e);
      if (x >= HEADER_W || y < LANES_TOP) return null;
      const row = this.rows[this.laneAt(y)];
      return isLayerRow(row) ? row : null;
    };
    // Anywhere in the layer names column (under the top rows): a drop is welcome there.
    const inNames = (e) => {
      const { x, y } = this.pos(e);
      return x < HEADER_W && y >= LANES_TOP;
    };
    canvas.addEventListener('dragover', (e) => {
      if (inNames(e)) e.preventDefault();
    });
    canvas.addEventListener('drop', (e) => {
      if (!inNames(e)) return;
      const paths = [...(e.dataTransfer?.files || [])].map((f) => window.api.pathForFile(f)).filter(Boolean);
      if (!paths.length) return;
      e.preventDefault();
      const row = dropRow(e);
      // One file on a layer's name: that layer's light pass. Several files (or one below the
      // layers): new layers, one each (see ui/massImport.js).
      if (row && paths.length === 1) this.onDropPicture?.({ layer: row, path: paths[0] });
      else this.onDropFiles?.(paths);
    });
  }

  // ---------- Geometry ----------

  get fps() { return store.project.settings.fps; }
  // The lanes in on-screen order, top lane first (the project's list upside down).
  // Most rows are layers (the layer objects themselves). Also:
  //   { isGroupHead: true, id: 'grouphead:3', group, members } — an open group's title
  //       row (▾ name), with its layers right under it, indented
  //   { isGroup: true, id: 'group:3', group, members } — a folded group: ONE row instead
  //       of its layers, a summary lane with a mini view of all its layers' hits
  // Only layer rows hold hits: code that uses rows checks with isLayerRow().
  get rows() {
    const p = store.project;
    const out = [];
    const seen = new Set();
    for (let i = p.layers.length - 1; i >= 0; i--) {
      const l = p.layers[i];
      const group = l.group != null ? p.groups.find((g) => g.id === l.group) : null;
      if (!group) {
        out.push(l);
        continue;
      }
      if (!seen.has(group.id)) {
        seen.add(group.id);
        const members = p.layers.filter((m) => m.group === group.id).reverse();
        out.push(group.collapsed
          ? { isGroup: true, id: `group:${group.id}`, group, members }
          : { isGroupHead: true, id: `grouphead:${group.id}`, group, members });
      }
      if (!group.collapsed) out.push(l);
    }
    return out;
  }

  // The rows the way layerOrder.js describes them (for dragging layers to a new place).
  orderRows() {
    return this.rows.map((r) => {
      if (r.isGroupHead) return { kind: 'groupHead', groupId: r.group.id };
      if (r.isGroup) return { kind: 'folded', groupId: r.group.id, memberIds: r.members.map((m) => m.id) };
      return { kind: 'layer', layerId: r.id, groupId: r.group ?? null };
    });
  }
  xAt(t) { return HEADER_W + (t - this.scrollX) * this.pxPerSec; }
  tAt(x) { return this.scrollX + (x - HEADER_W) / this.pxPerSec; }
  // Where row i starts (on screen). i = rows.length: just under the bottom row.
  laneY(i) {
    const s = this.solidStrips();
    const top = i < 0 ? i * LANE_H : i < s.n ? s.tops[i] : s.rowsEnd + (i - s.n) * LANE_H;
    return LANES_TOP + top - this.scrollY;
  }
  // The row at y (-1 above the layers; rows.length or more below them). On a group's
  // Black Solid line: -2 (nothing), or with `near` the row just above it (for drags that
  // move from row to row).
  laneAt(y, { near = false } = {}) {
    if (y < LANES_TOP) return -1;
    const s = this.solidStrips();
    const cy = y - LANES_TOP + this.scrollY;
    if (cy >= s.rowsEnd) return s.n + Math.floor((cy - s.rowsEnd) / LANE_H);
    let lo = 0;
    let hi = s.n - 1;
    while (lo < hi) { // the last row starting at or above cy
      const mid = (lo + hi + 1) >> 1;
      if (s.tops[mid] <= cy) lo = mid; else hi = mid - 1;
    }
    return !near && cy >= s.tops[lo] + LANE_H ? -2 : lo;
  }
  // The gap between two rows nearest y (0 = above the top row, rows.length = under the
  // bottom one), for dropping a dragged layer.
  gapAt(y) {
    const s = this.solidStrips();
    const cy = y - LANES_TOP + this.scrollY;
    let best = 0;
    for (let k = 0; k <= s.n; k++) {
      const at = k < s.n ? s.tops[k] : s.rowsEnd;
      if (Math.abs(cy - at) < Math.abs(cy - (best < s.n ? s.tops[best] : s.rowsEnd))) best = k;
    }
    return best;
  }

  // ---------- The Black Solid lines ----------
  // Every Premiere export puts a black solid under everything (V1), and at the bottom of
  // each group's nest set to Lighten / Screen / Add (see solidUnder in util/blendModes.js),
  // so the fades of blended clips work in Premiere. The timeline shows where, as thin
  // dark lines: one under all the layers, and one at the bottom of each such open group.
  // They aren't layers (nothing to change); pointing at one says what it is.
  // Returns { after: Map(row index → { kind: 'group', group }), tops: [each row's top,
  // from the first row], rowsEnd (where the rows and group lines end), n }.
  solidStrips() {
    const p = store.project;
    const key = `${LANE_H}|${p.layers.map((l) => l.group ?? '-').join(',')}|${(p.groups || []).map((gr) => `${gr.id}${gr.collapsed ? 'c' : ''}${gr.blend || ''}`).join(',')}`;
    if (this._strips?.key === key) return this._strips;
    const rows = this.rows;
    const after = new Map();
    rows.forEach((r, i) => {
      if (!isLayerRow(r) || r.group == null) return;
      const next = rows[i + 1];
      if (isLayerRow(next) && next.group === r.group) return; // (not its group's bottom layer)
      const group = p.groups.find((gr) => gr.id === r.group);
      if (group && !group.collapsed && solidUnder(blendOf(group), 'group')) after.set(i, { kind: 'group', group });
    });
    const tops = [];
    let y = 0;
    rows.forEach((_, i) => {
      tops.push(y);
      y += LANE_H + (after.has(i) ? SOLID_H : 0);
    });
    this._strips = { key, after, tops, rowsEnd: y, n: rows.length };
    return this._strips;
  }

  // The lines on screen: [{ y, ind, kind: 'main' | 'group', group }].
  solidSpots() {
    const s = this.solidStrips();
    const spots = [];
    for (const [i, strip] of s.after) spots.push({ y: LANES_TOP + s.tops[i] + LANE_H - this.scrollY, ind: INDENT, ...strip });
    spots.push({ y: LANES_TOP + s.rowsEnd - this.scrollY, ind: 0, kind: 'main' });
    return spots;
  }
  solidLineAt(y) { return y >= LANES_TOP ? this.solidSpots().find((sp) => y >= sp.y && y < sp.y + SOLID_H) || null : null; }

  // Each line: a dark band with a faint edge on top and bottom (a group's starts at its
  // layers' indent).
  drawSolidStrips() {
    const g = this.g;
    g.save();
    g.beginPath();
    g.rect(0, LANES_TOP, this.w, this.h - LANES_TOP);
    g.clip();
    for (const sp of this.solidSpots()) {
      const y = Math.round(sp.y);
      if (y > this.h || y + SOLID_H < LANES_TOP) continue;
      g.fillStyle = C.solidRow;
      g.fillRect(sp.ind, y, this.w - sp.ind, SOLID_H);
      g.fillStyle = C.solidLine;
      g.fillRect(sp.ind, y, this.w - sp.ind, 1);
      g.fillRect(sp.ind, y + SOLID_H - 1, this.w - sp.ind, 1);
    }
    g.restore();
  }

  get contentDuration() {
    const hits = store.project.hits;
    const lastHit = hits.length ? hits[hits.length - 1].time + 2 : 0;
    return Math.max(this.engine.duration, lastHit, 10);
  }

  clampScroll() {
    const viewSecs = (this.w - HEADER_W) / this.pxPerSec;
    this.scrollX = clamp(this.scrollX, 0, Math.max(0, this.contentDuration - viewSecs * 0.5));
    const lanesH = this.solidStrips().rowsEnd + SOLID_H; // (the rows, then the Black Solid line)
    this.scrollY = clamp(this.scrollY, 0, Math.max(0, lanesH - (this.h - LANES_TOP) + 12));
  }

  zoomAt(factor, x) {
    const t = this.tAt(x);
    const min = Math.max(0.5, (this.w - HEADER_W - 24) / this.contentDuration);
    const max = this.fps * 48; // 48 px per frame
    this.pxPerSec = clamp(this.pxPerSec * factor, min, max);
    this.scrollX = t - (x - HEADER_W) / this.pxPerSec;
    this.clampScroll();
    this.requestDraw();
  }

  // Scroll so time t is on screen (when it isn't already).
  reveal(t) {
    const viewSecs = (this.w - HEADER_W) / this.pxPerSec;
    if (t < this.scrollX || t > this.scrollX + viewSecs * 0.9) {
      this.scrollX = Math.max(0, t - viewSecs * 0.3);
      this.clampScroll();
      this.requestDraw();
    }
  }

  zoomToFit() {
    this.pxPerSec = Math.max(0.5, (this.w - HEADER_W - 24) / this.contentDuration);
    this.scrollX = 0;
    this.requestDraw();
  }

  // Fill the view with start…end (a little room either side).
  zoomToRange(start, end) {
    const secs = Math.max(1 / this.fps, end - start);
    const room = secs * 0.04;
    this.pxPerSec = clamp((this.w - HEADER_W) / (secs + room * 2), 0.5, this.fps * 48);
    this.scrollX = Math.max(0, start - room);
    this.clampScroll();
    this.requestDraw();
  }

  resize() {
    const r = this.canvas.parentElement.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.w = Math.max(1, Math.floor(r.width));
    this.h = Math.max(1, Math.floor(r.height));
    // Draw at the screen's real pixel density so lines stay crisp.
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    this.draw();
  }

  // The little "M" (mute) buttons in the click and song rows.
  muteRect(rowY, rowH) {
    return { x: HEADER_W - 34, y: rowY + Math.round((rowH - 18) / 2), w: 22, h: 18 };
  }

  // Where the ruler (and the layers under it) start depends on how many stem rows there are.
  updateGeometry() {
    RULER_Y = STEMS_Y + (store.project.stems?.length || 0) * STEM_H;
    LANES_TOP = RULER_Y + RULER_H;
    GEO.rulerY = RULER_Y;
    GEO.lanesTop = LANES_TOP;
  }

  // Make the layer names column wider or narrower (the lanes get the rest of the width).
  setHeaderWidth(w, { save = true } = {}) {
    const next = clamp(Math.round(w), HEADER_W_MIN, HEADER_W_MAX);
    if (next !== HEADER_W) {
      HEADER_W = next;
      NAME_W = nameRoom();
      GEO.headerW = HEADER_W;
      this.renaming?.finish();
      this.requestDraw?.();
    }
    if (save) try { localStorage.setItem('cts.headerWidth', String(HEADER_W)); } catch { /* not important */ }
  }

  // How wide the layer names column is right now (px).
  get headerWidth() {
    return HEADER_W;
  }

  // Is (x, y) on the line between the layer names and the lanes (to drag it)?
  onHeaderEdge(x, y) {
    return Math.abs(x - HEADER_W) <= 3 && y >= STRIP_H;
  }

  // Vertical zoom: make every lane taller or shorter (all the same height), keeping the
  // lane under the mouse where it is.
  setLaneHeight(h, anchorY = LANES_TOP) {
    const next = clamp(Math.round(h), LANE_H_MIN, LANE_H_MAX);
    if (next === LANE_H) return;
    const rowUnder = (Math.max(anchorY, LANES_TOP) - LANES_TOP + this.scrollY) / LANE_H;
    LANE_H = next;
    this.scrollY = rowUnder * LANE_H - (Math.max(anchorY, LANES_TOP) - LANES_TOP);
    this.renaming?.finish();
    this.clampScroll();
    this.requestDraw();
    try { localStorage.setItem('cts.laneHeight', String(LANE_H)); } catch { /* not important */ }
  }

  // View → Rectified Waveforms (remembered for next time).
  toggleRectified() {
    this.rectified = !this.rectified;
    try { localStorage.setItem('cts.rectifiedWaves', this.rectified ? 'on' : 'off'); } catch { /* not important */ }
    this.requestDraw();
    return this.rectified;
  }

  // View → Beat Lines Across Layers (remembered for next time).
  toggleBeatLines() {
    this.beatLines = !this.beatLines;
    try { localStorage.setItem('cts.beatLines', this.beatLines ? 'on' : 'off'); } catch { /* not important */ }
    this.requestDraw();
    return this.beatLines;
  }

  // ---------- Drawing ----------

  requestDraw() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.draw();
      // Keep going while playing, or while waveform strips are still being drawn.
      if (this.engine.playing || this.waves.unfinished) this.requestDraw();
    });
  }

  draw() {
    this.updateGeometry();
    const g = this.g;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = C.bg;
    g.fillRect(0, 0, this.w, this.h);
    this.waves.startFrame();

    const now = this.engine.currentTime();
    if (this.follow && this.engine.playing && !this.drag) this.followPlayhead(now);
    this.clampScroll();

    const tA = this.tAt(HEADER_W);
    const tB = this.tAt(this.w);
    const grid = gridFor(store.project);
    this.drawLanes(tA, tB, grid);
    if (store.project.settings.showLateHits) this.drawLateHits(tA, tB, grid);
    this.drawSong();
    this.drawStems();
    this.drawClickRow(tA, tB, grid);
    this.drawSyncMarkerGlow(grid);
    this.drawFitMarks(tA, tB);
    this.drawRuler(tA, tB);
    drawLoop(this, GEO);
    const draft = this.rangeDraft;
    drawTimeRanges(this, GEO, draft ? tidyRanges([...draft.others, draft]) : getRanges());
    this.drawRangeEdgeLight();
    drawSectionLines(this, GEO);
    drawSectionStrip(this, GEO);
    this.drawSyncGuide();
    this.drawPlacePreview();
    this.drawCompareGhosts();
    this.drawHeaders(now);
    this.drawSolidStrips();
    this.drawPlayhead(now);
    this.onAfterDraw?.();
    if (this.waves.unfinished) this.requestDraw(); // finish the waveform strips next frame
  }

  followPlayhead(t) {
    const viewSecs = (this.w - HEADER_W) / this.pxPerSec;
    if (t > this.scrollX + viewSecs * 0.92 || t < this.scrollX) {
      // Playing backward (J): turn the page the other way, the playhead near the right.
      this.scrollX = Math.max(0, this.engine.dir < 0 ? t - viewSecs * 0.92 : t - viewSecs * 0.08);
    }
  }

  // Average gap between beat markers and between all markers (decides how much detail to draw).
  spacing(grid) {
    const c = store.project.clicks;
    const click = c.length > 1 ? (c[c.length - 1] - c[0]) / (c.length - 1) : 0;
    const beat = click * store.project.settings.grid.every;
    return { click, beat, sub: beat / store.project.settings.grid.subdivide };
  }

  // Zoomed out: every bar's line would be closer than minPx, so use every 2nd, 4th, 8th… bar.
  barStep(barPx, minPx) {
    let step = 1;
    while (barPx > 0 && barPx * step < minPx && step < 4096) step *= 2;
    return step;
  }

  // Vertical lines through the lanes at every marker in view (skipping same-pixel repeats).
  markerLines(grid, tA, tB, wantLevel, top, bottom) {
    const path = new Path2D();
    const { times, level } = grid;
    let lastX = -1;
    for (let k = Math.max(0, lowerIndex(times, tA)); k < times.length && times[k] <= tB; k++) {
      if (level[k] !== wantLevel) continue;
      const x = Math.round(this.xAt(times[k])) + 0.5;
      if (x === lastX) continue;
      lastX = x;
      path.moveTo(x, top);
      path.lineTo(x, bottom);
    }
    return path;
  }

  // Vertical lines at the first beat of every bar in view, or of every `step`-th bar
  // (counted from the song's first bar, so the same bars keep their lines while scrolling).
  barLines(tA, tB, top, bottom, step = 1) {
    const clicks = store.project.clicks;
    const gs = store.project.settings.grid;
    const path = new Path2D();
    const per = Math.max(1, gs.beatsPerBar || 4);
    const span = per * step;
    const d0 = firstDownbeat(0, gs);
    const k0 = Math.max(0, lowerIndex(clicks, tA));
    for (let i = d0 + Math.max(0, Math.ceil((k0 - d0) / span)) * span; i < clicks.length && clicks[i] <= tB; i += span) {
      const x = Math.round(this.xAt(clicks[i])) + 0.5;
      path.moveTo(x, top);
      path.lineTo(x, bottom);
    }
    return path;
  }

  drawLanes(tA, tB, grid) {
    const g = this.g;
    const p = store.project;
    const rows = this.rows;
    const fps = this.fps;
    const pps = this.pxPerSec;
    const w = this.w;

    g.save();
    g.beginPath();
    g.rect(HEADER_W, LANES_TOP, w - HEADER_W, this.h - LANES_TOP);
    g.clip();

    rows.forEach((layer, i) => {
      const y = this.laneY(i);
      if (y > this.h || y + LANE_H < LANES_TOP) return;
      g.fillStyle = i % 2 ? C.laneB : C.laneA;
      g.fillRect(HEADER_W, y, w - HEADER_W, LANE_H);
      // A colored layer's lane gets a faint wash of its color, so you can tell lanes
      // apart even where they have no hits.
      if (isLayerRow(layer) && layer.color) {
        g.globalAlpha = LANE_TINT;
        g.fillStyle = layerColor(layer);
        g.fillRect(HEADER_W, y, w - HEADER_W, LANE_H);
        g.globalAlpha = 1;
      }
      // The selected layers' whole lanes light up a little (green, like their names).
      if (isLayerRow(layer) && store.layerSelection.has(layer.id)) {
        g.fillStyle = 'rgba(52,192,98,0.07)';
        g.fillRect(HEADER_W, y, w - HEADER_W, LANE_H);
        g.fillStyle = 'rgba(52,192,98,0.35)';
        g.fillRect(HEADER_W, y, w - HEADER_W, 1);
        g.fillRect(HEADER_W, y + LANE_H - 1, w - HEADER_W, 1);
      }
    });

    // Marker lines down through the layers (beats stronger, in-between markers fainter),
    // only if View → Beat Lines Across Layers is on. Frame lines when zoomed way in.
    const sp = this.spacing(grid);
    if (this.beatLines && grid.times.length) {
      if (sp.sub * pps >= 14 && p.settings.grid.subdivide > 1) {
        g.strokeStyle = 'rgba(255,255,255,0.045)';
        g.stroke(this.markerLines(grid, tA, tB, 1, LANES_TOP, this.h));
      }
      if (sp.beat * pps >= 10) {
        g.strokeStyle = `rgba(${C.audioRgb},0.11)`; // (audio: green)
        g.stroke(this.markerLines(grid, tA, tB, 2, LANES_TOP, this.h));
      }
    }
    // The start of each bar: a slightly stronger line (zoomed out: every 2nd, 4th… bar,
    // at least 16 px apart).
    const lanesBarPx = sp.click * p.settings.grid.beatsPerBar * pps;
    if (this.beatLines && p.clicks.length && lanesBarPx > 0) {
      g.strokeStyle = `rgba(${C.audioRgb},0.2)`;
      g.stroke(this.barLines(tA, tB, LANES_TOP, this.h, this.barStep(lanesBarPx, 16)));
    }
    if (pps / fps >= 10) {
      const path = new Path2D();
      for (let f = Math.floor(tA * fps); f <= Math.ceil(tB * fps); f++) {
        const x = Math.round(this.xAt(f / fps)) + 0.5;
        path.moveTo(x, LANES_TOP);
        path.lineTo(x, this.h);
      }
      g.strokeStyle = `rgba(${C.videoRgb},0.06)`; // (video frames: orange)
      g.stroke(path);
    }

    // Hits, drawn like Premiere clips: a dim box for the whole clip, the bright
    // opacity shape inside it (ramps = fades), and a thin white line on top of that
    // shape (Premiere's opacity "rubber band"). A hit with clip effects has a small "fx"
    // tag in its top-left corner. A fade with a special shape (Slow start, Flicker…) is
    // drawn along its real curve, white like any fade. Each lane is drawn as a few big
    // shapes (fast) instead of one shape per hit.
    const lanes = getLanes();
    const sel = store.selection;
    // The fade arrows on selected hits (drawn last, on top): [{ hitId, kind, x, y, laneIndex }].
    const arrows = [];
    this.arrowSpots = arrows;
    // Linked hits: the hits linked to a selected one get a dashed outline, so you can see
    // the whole link at a glance (see links.js).
    const partners = this.linkPartners(sel);
    rows.forEach((layer, i) => {
      const y = this.laneY(i);
      if (y > this.h || y + LANE_H < LANES_TOP) return;
      if (layer.isGroup) {
        this.drawGroupSummary(layer, y, tA, tB, lanes);
        return;
      }
      if (layer.isGroupHead) {
        this.drawGroupHeadLane(layer, y);
        return;
      }
      const shade = layerColor(layer);
      const lane = lanes.get(layer.id);
      if (!lane || !lane.hits.length) return;
      const top = y + 5;
      const bot = y + LANE_H - 5;
      const peakY = bot - (bot - top) * ((layer.opacity ?? 100) / 100);
      const body = new Path2D();
      const shape = new Path2D();
      const band = new Path2D();
      const special = { band: new Path2D() }; // special fade shapes (white too)
      const trigger = new Path2D(); // green: a volume trigger's outline (its opacity follows the audio)
      const selected = new Path2D();
      const partnerBox = new Path2D(); // dashed: linked to a selected hit
      const chains = [];               // [x, y] of a small link mark on each linked hit
      const solids = [];               // [x, y] of the "Full Length" label on each full length hit (a solid)
      const fxTags = [];               // [x, y, on] of the "fx" tag on each hit with clip effects
      const fxNotches = [];            // [x, y, on]: the same, as a corner notch on a narrow hit
      const off = new Path2D();        // disabled hits (right-click → Disable)
      const offLabels = [];            // [x, y] of the "Disabled" label on each
      // A layer with a (not looping) video: where a hit lasts longer than the video, that
      // part has no color (nothing shows there, here or in Premiere). That's fine: it just
      // shows where the video ends.
      const noVideo = new Path2D();
      const videoEnd = this.videoEndFrames(layer); // nest frames the video lasts (Infinity = always)
      const first = Math.max(0, lowerIndex(lane.times, tA - lane.maxLen));
      let lastPx = -Infinity;
      let lastW = -1;
      for (let k = first; k < lane.hits.length && lane.times[k] <= tB; k++) {
        const hit = lane.hits[k];
        const x0 = this.xAt(hit.time);
        const len = lane.lens[k]; // shortened if the next hit on this layer starts sooner
        const wPx = Math.max(2, (len / fps) * pps);
        if (x0 + wPx < HEADER_W) continue;
        // Zoomed out, many hits land on the same pixel. Drawing them all looks
        // identical to drawing one, so skip the repeats (big speed-up).
        const px = Math.round(x0);
        if (px === lastPx && Math.abs(wPx - lastW) < 1) {
          if (sel.has(hit.id)) selected.rect(x0 - 0.5, top - 1.5, wPx + 1, bot - top + 3);
          continue;
        }
        lastPx = px;
        lastW = wPx;
        // A disabled hit: just a dark box with a dashed outline (and "Disabled" if it fits).
        // It holds its spot but shows nothing, here or in Premiere.
        if (hit.disabled) {
          off.rect(x0, top, wPx, bot - top);
          if (wPx >= 58 && LANE_H >= 24) offLabels.push([Math.max(x0, HEADER_W) + 6, (top + bot) / 2 + 4]);
          if (sel.has(hit.id)) selected.rect(x0 - 0.5, top - 1.5, wPx + 1, bot - top + 3);
          continue;
        }
        body.rect(x0, top, wPx, bot - top);
        if (hit.solid && wPx >= 96 && LANE_H >= 24) solids.push([Math.max(x0, HEADER_W) + 8, (top + bot) / 2 + 4]); // ("Full Length")
        // Clip effects (right-click → Clip Effects…): a small "fx" tag in its top-left
        // corner (green = showing, grey and struck through = switched off), or just a
        // green corner notch if the hit is too narrow for it.
        if (hasChangedEffects(hit.effects) && !layer.solidColor) {
          const on = !layer.fxOff && hasActiveEffects(hit.effects);
          if (wPx >= 22 && LANE_H >= 26) fxTags.push([Math.max(x0, HEADER_W) + 2, top + 2, on]);
          else if (x0 >= HEADER_W) fxNotches.push([x0, top, on]);
        }
        if (videoEnd !== Infinity) {
          const hf = Math.round(hit.time * fps);
          // Synced: the video runs from the song's start. Un-synced: from each hit's start.
          const from = layer.animation ? hf + videoEnd : Math.max(hf, videoEnd);
          if (from < hf + len) {
            const xa = this.xAt(from / fps);
            noVideo.rect(xa, top, x0 + wPx - xa, bot - top);
          }
        }
        if (hit.link != null) {
          if (partners.has(hit.id)) partnerBox.rect(x0 - 0.5, top - 1.5, wPx + 1, bot - top + 3);
          if (wPx >= 22 && LANE_H >= 26) chains.push([x0 + wPx - 10, top + 6]); // top right corner
        }
        const [fi, fo] = playedFades(hit, layer, len, lane.cut[k]); // (cut short by the next hit: fades fitted into what it plays)
        const shapes = hitShapes(hit);
        if (hit.trigger) {
          // A volume trigger: its opacity shape follows the audio (outlined in green).
          this.addTriggerHit({ x0, wPx, len, fi, fo, shapes, top, bot, peakY, shape, trigger, hit, fps });
          if (sel.has(hit.id)) {
            selected.rect(x0 - 0.5, top - 1.5, wPx + 1, bot - top + 3);
            this.addFadeArrows(arrows, hit, i, x0, wPx, (fi / fps) * pps, (fo / fps) * pps, (top + bot) / 2);
          }
          continue;
        }
        if (shapes && ((fi > 0 && isSpecialShape(shapes.in)) || (fo > 0 && isSpecialShape(shapes.out)))) {
          this.addShapedHit({ x0, wPx, len, fi, fo, shapes, top, bot, peakY, shape, band, special });
          if (sel.has(hit.id)) {
            selected.rect(x0 - 0.5, top - 1.5, wPx + 1, bot - top + 3);
            this.addFadeArrows(arrows, hit, i, x0, wPx, (fi / fps) * pps, (fo / fps) * pps, (top + bot) / 2);
          }
          continue;
        }
        const fiPx = (fi / fps) * pps;
        const foPx = (fo / fps) * pps;
        const yStart = fi > 0 ? bot : peakY;
        const yEnd = fo > 0 ? bot : peakY;
        shape.moveTo(x0, bot);
        shape.lineTo(x0, yStart);
        shape.lineTo(x0 + fiPx, peakY);
        shape.lineTo(x0 + wPx - foPx, peakY);
        shape.lineTo(x0 + wPx, yEnd);
        shape.lineTo(x0 + wPx, bot);
        shape.closePath();
        if (wPx >= 10) {
          band.moveTo(x0, yStart);
          band.lineTo(x0 + fiPx, peakY);
          band.lineTo(x0 + wPx - foPx, peakY);
          band.lineTo(x0 + wPx, yEnd);
        }
        if (sel.has(hit.id)) {
          selected.rect(x0 - 0.5, top - 1.5, wPx + 1, bot - top + 3);
          this.addFadeArrows(arrows, hit, i, x0, wPx, fiPx, foPx, (top + bot) / 2);
        }
      }
      // Hidden (or not soloed) layers are drawn faded.
      const fade = isLayerShown(p, layer) ? 1 : 0.3;
      if (layer.animation) {
        // An un-synced layer: the NEGATIVE of a normal hit, so it's never mistaken for
        // one: a dark clip with a bright outline, faint diagonal stripes inside its
        // opacity shape, and its rubber band in the layer's color.
        g.globalAlpha = 0.92 * fade;
        g.fillStyle = '#080808';
        g.fill(body);
        g.globalAlpha = 0.6 * fade;
        g.fillStyle = this.stripes(shade);
        g.fill(shape);
        g.globalAlpha = fade;
        g.strokeStyle = shade;
        g.lineWidth = 1.2;
        g.stroke(body);
        g.lineWidth = 1;
        g.stroke(band);
      } else {
        g.fillStyle = shade;
        g.globalAlpha = 0.16 * fade;
        g.fill(body);
        g.globalAlpha = 0.5 * fade;
        g.fill(shape);
        g.globalAlpha = fade;
        g.strokeStyle = 'rgba(0,0,0,0.45)';
        g.stroke(body);
        g.strokeStyle = 'rgba(255,255,255,0.85)';
        g.stroke(band);
      }
      g.strokeStyle = C.audio; // (audio: green)
      g.lineWidth = 1.3;
      g.stroke(trigger);
      // Special fade shapes: white, exactly like the straight fades' line.
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.stroke(special.band);
      // Disabled hits: dark, with a dashed outline in the layer's color.
      g.fillStyle = 'rgba(10,10,10,0.92)';
      g.fill(off);
      g.setLineDash([4, 3]);
      g.strokeStyle = shade;
      g.globalAlpha = 0.55 * fade;
      g.stroke(off);
      g.setLineDash([]);
      g.globalAlpha = fade;
      if (offLabels.length) {
        g.font = `10.5px ${SANS}`;
        g.fillStyle = '#6a6a6a';
        for (const [lx, ly] of offLabels) g.fillText('Disabled', lx, ly);
      }
      // No video here: the color goes, a faint dashed outline keeps the hit's length.
      g.fillStyle = 'rgba(17,17,17,0.9)';
      g.fill(noVideo);
      g.setLineDash([3, 3]);
      g.strokeStyle = 'rgba(255,255,255,0.28)';
      g.stroke(noVideo);
      g.setLineDash([]);
      g.strokeStyle = C.accent;
      g.lineWidth = 2;
      g.stroke(selected);
      g.lineWidth = 1;
      g.setLineDash([3, 3]);
      g.globalAlpha = 0.8 * fade;
      g.stroke(partnerBox);
      g.setLineDash([]);
      g.globalAlpha = fade;
      for (const [cx, cy] of chains) drawChain(g, cx, cy, layer.animation ? shade : null);
      for (const [fx, fy, on] of fxTags) drawFxTag(g, fx, fy, on);
      for (const [fx, fy, on] of fxNotches) {
        g.fillStyle = on ? C.accent : '#6a6a6a';
        g.beginPath();
        g.moveTo(fx, fy);
        g.lineTo(fx + 6, fy);
        g.lineTo(fx, fy + 6);
        g.closePath();
        g.fill();
      }
      if (solids.length) {
        g.font = `10.5px ${SANS}`;
        g.fillStyle = 'rgba(0,0,0,0.55)';
        for (const [sx, sy] of solids) g.fillText('Full Length', sx, sy);
      }
      g.globalAlpha = 1;
    });

    this.drawFadeArrows(arrows);
    this.drawGhost(rows);
    const rowCount = rows.length;

    // Darken the area after the end of the song.
    const dur = this.engine.duration;
    if (dur > 0) {
      const xEnd = this.xAt(dur);
      if (xEnd < w) {
        g.fillStyle = C.past;
        g.fillRect(Math.max(HEADER_W, xEnd), LANES_TOP, w, this.h - LANES_TOP);
      }
    }

    // Selection rectangle.
    const d = this.drag;
    if (d?.type === 'marquee' && d.active) {
      const x = Math.min(d.x0, d.x1);
      const y = Math.min(d.y0, d.y1);
      g.fillStyle = 'rgba(52,192,98,0.12)';
      g.strokeStyle = 'rgba(52,192,98,0.8)';
      g.fillRect(x, y, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
      g.strokeRect(x + 0.5, y + 0.5, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
    }

    g.fillStyle = C.faint;
    g.font = `13px ${SANS}`;
    g.textAlign = 'center';
    const cx = HEADER_W + (w - HEADER_W) / 2;
    if (!p.layers.length) {
      g.fillText('No layers', cx, this.laneY(rowCount) + 34);
    } else if (!p.hits.length && this.laneY(rowCount) + 40 < this.h) {
      g.fillText('Double-click a lane to add a hit', cx, this.laneY(rowCount) + 34);
    }
    g.textAlign = 'left';
    g.restore();
  }

  // The hits linked to the selected ones (not themselves selected): a Set of ids.
  linkPartners(sel) {
    const out = new Set();
    if (!sel.size) return out;
    const links = new Set();
    for (const h of store.project.hits) if (h.link != null && sel.has(h.id)) links.add(h.link);
    if (!links.size) return out;
    for (const h of store.project.hits) if (h.link != null && links.has(h.link) && !sel.has(h.id)) out.add(h.id);
    return out;
  }

  // How many of the nest's frames a layer's video lasts (Infinity: no video, or it loops).
  videoEndFrames(layer) {
    const v = layer?.video;
    if (!v || v.loop) return Infinity;
    return copyStart(v, 1, rateFor(store.project.settings.fps).exact);
  }

  // Faint diagonal stripes in a color (an un-synced layer's hits), as a fill pattern.
  stripes(color) {
    this.stripeCache = this.stripeCache || new Map();
    let pat = this.stripeCache.get(color);
    if (!pat) {
      const c = new OffscreenCanvas(8, 8);
      const sg = c.getContext('2d');
      sg.strokeStyle = color;
      sg.lineWidth = 1.6;
      sg.beginPath();
      sg.moveTo(-2, 10);
      sg.lineTo(10, -2);
      sg.moveTo(-2, 2);
      sg.lineTo(2, -2);
      sg.moveTo(6, 10);
      sg.lineTo(10, 6);
      sg.stroke();
      pat = this.g.createPattern(c, 'repeat');
      this.stripeCache.set(color, pat);
    }
    return pat;
  }

  // The fade handles of a selected hit: a small solid right triangle shaped like the fade
  // it changes, ◢ just inside where its fade in ends, ◣ just inside where its fade out
  // starts (when the fades meet: ◢◣ with a ▼ under them, a ◆). Drag one to change that fade on
  // every selected hit; a hit without a fade has its handle right at its edge, so you can
  // drag a fade out of it. Only when zoomed in enough to grab them.
  addFadeArrows(arrows, hit, laneIndex, x0, wPx, fiPx, foPx, midY) {
    if (wPx < 10 || LANE_H < 20) return;
    const small = wPx < 30; // a narrow hit: smaller handles, so they still fit
    const h = small ? FADE_HANDLE_H * 0.7 : FADE_HANDLE_H;
    const w = h * 1.6;
    const inX = x0 + fiPx;
    const outX = x0 + wPx - foPx;
    // Each handle's left edge (`left`): normally just inside its fade (◢ right of where
    // the fade in ends, ◣ left of where the fade out starts). When the two are too close
    // for that, they meet in the middle side by side, ◢◣, like a little pyramid.
    let inLeft = inX + 2;
    let outLeft = outX - 2 - w;
    const meet = outLeft < inLeft + w + 2;
    if (meet && outX - inX <= 1) {
      // The fades really meet (not just a narrow hit crowding its handles): ◢◣ on top
      // and an upside-down ▼ right under them, together a little ◆ diamond in the middle
      // of the hit. Drag the ▼ to slide the peak: both fades at once (one gets longer by
      // what the other loses). (Shrunk to fit if the lanes are short.)
      const d = clamp((LANE_H - 12) / 4, 2, h);
      const dw = d * 1.6;
      const mid = (inX + outX) / 2;
      const left = mid - 1 - dw;
      arrows.push({ hitId: hit.id, kind: 'fadeIn', x: inX, left, w: dw, y: midY - d - 1, h: d, small, laneIndex });
      arrows.push({ hitId: hit.id, kind: 'fadeOut', x: outX, left: mid + 1, w: dw, y: midY - d - 1, h: d, small, laneIndex });
      arrows.push({ hitId: hit.id, kind: 'fadeBoth', left, w: 2 * dw + 2, y: midY + d + 1, h: d, small, laneIndex });
      return;
    }
    if (meet) {
      const mid = (inX + outX) / 2;
      inLeft = mid - 1 - w;
      outLeft = mid + 1;
    }
    arrows.push({ hitId: hit.id, kind: 'fadeIn', x: inX, left: inLeft, w, y: midY, h, small, laneIndex });
    arrows.push({ hitId: hit.id, kind: 'fadeOut', x: outX, left: outLeft, w, y: midY, h, small, laneIndex });
  }

  drawFadeArrows(arrows) {
    if (!arrows.length) return;
    const g = this.g;
    const path = new Path2D();
    for (const a of arrows) {
      // Right triangles shaped like the fades they change: ◢ (rising) for the fade in,
      // ◣ (falling) for the fade out. (Where: see addFadeArrows.)
      const { h, w, left } = a;
      if (a.kind === 'fadeBoth') { // the ▼ under a ◢◣ pyramid (together: ◆)
        path.moveTo(left, a.y - h);
        path.lineTo(left + w, a.y - h);
        path.lineTo(left + w / 2, a.y + h);
        path.closePath();
        continue;
      }
      if (a.kind === 'fadeIn') {
        path.moveTo(left, a.y + h);
        path.lineTo(left + w, a.y + h);
        path.lineTo(left + w, a.y - h);
      } else {
        path.moveTo(left, a.y - h);
        path.lineTo(left, a.y + h);
        path.lineTo(left + w, a.y + h);
      }
      path.closePath();
    }
    g.lineJoin = 'round';
    g.lineWidth = 1.5;
    g.strokeStyle = 'rgba(0,0,0,0.55)'; // a thin dark edge, so it shows on light hits too
    g.stroke(path);
    g.lineWidth = 1;
    g.fillStyle = '#ffffff';
    g.fill(path);
  }

  // The fade handle at (x, y) that a click would grab, if any. Right on a hit's end (the
  // last EDGE_FIRST pixels, or just outside it) the edge wins: a fade handle can sit
  // against the edge (a hit with no fade out has its ◣ right there), and grabbing it
  // when you meant to resize the hit was easy. A little further in, the handle is yours.
  grabbableFadeArrow(x, y) {
    const arrow = this.fadeArrowAt(x, y);
    if (!arrow) return null;
    const under = this.hitAt(x, y);
    if (under && ((under.nearEnd && under.x1 - x <= EDGE_FIRST) || (under.nearStart && x - under.x0 <= EDGE_FIRST))) return null;
    return arrow;
  }

  // The fade handle at (x, y), if any: { hitId, kind: 'fadeIn' | 'fadeOut', laneIndex }.
  fadeArrowAt(x, y) {
    let best = null;
    let bestD = Infinity;
    for (const a of this.arrowSpots || []) {
      // (Measured from the middle of its triangle, a few pixels inside the spot.)
      const h = a.h;
      const cx = a.left + a.w / 2;
      const dx = Math.abs(x - cx);
      const dy = Math.abs(y - a.y);
      // (Small handles only catch right on them, so the rest of a narrow hit still
      // grabs the hit itself.)
      const pad = a.small ? 1 : 3;
      const reachX = a.kind === 'fadeBoth' ? a.w / 2 + 1 : h + pad;
      const reachY = a.kind === 'fadeBoth' ? h + 1 : h + pad;
      if (dx <= reachX && dy <= reachY && dx + dy < bestD) {
        best = a;
        bestD = dx + dy;
      }
    }
    return best;
  }

  // An open group's title row, on the lane side: a faint band (its layers are right below).
  drawGroupHeadLane(row, y) {
    const g = this.g;
    g.fillStyle = 'rgba(255,255,255,0.025)';
    g.fillRect(HEADER_W, y, this.w - HEADER_W, LANE_H);
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect(HEADER_W, y + LANE_H - 1, this.w - HEADER_W, 1);
  }

  // A folded group's lane: each of its layers gets a thin strip, top layer at the top,
  // with its hits as small blocks. Enough to see the rhythm without the detail.
  drawGroupSummary(row, y, tA, tB, lanes) {
    const g = this.g;
    const p = store.project;
    const fps = this.fps;
    const pps = this.pxPerSec;
    const top = y + 5;
    const h = LANE_H - 10;
    const k = row.members.length || 1;
    const stripH = h / k;
    const sel = store.selection;
    const selected = new Path2D();
    row.members.forEach((layer, j) => {
      const lane = lanes.get(layer.id);
      if (!lane || !lane.hits.length) return;
      const y0 = top + j * stripH;
      const hh = Math.max(1, stripH - (stripH > 3 ? 1 : 0));
      const body = new Path2D();
      let lastPx = -1;
      for (let n = Math.max(0, lowerIndex(lane.times, tA - lane.maxLen)); n < lane.hits.length && lane.times[n] <= tB; n++) {
        const x0 = this.xAt(lane.times[n]);
        const wPx = Math.max(1.5, (lane.lens[n] / fps) * pps);
        if (x0 + wPx < HEADER_W) continue;
        if (Math.round(x0) === lastPx) continue;
        lastPx = Math.round(x0);
        if (!lane.hits[n].disabled) body.rect(x0, y0, wPx, hh); // (a disabled hit: left empty here)
        if (sel.has(lane.hits[n].id)) selected.rect(x0 - 0.5, y0 - 0.5, wPx + 1, hh + 1);
      }
      g.globalAlpha = isLayerShown(p, layer) ? 1 : 0.35;
      if (layer.animation) {
        // (An un-synced layer: dark blocks with stripes, like its full-size hits.)
        g.fillStyle = '#080808';
        g.fill(body);
        g.fillStyle = this.stripes(layerColor(layer));
        g.fill(body);
      } else {
        g.globalAlpha *= 0.55;
        g.fillStyle = layerColor(layer);
        g.fill(body);
      }
      g.globalAlpha = 1;
    });
    g.strokeStyle = C.accent;
    g.stroke(selected);
  }

  // The constant-beat preview: hits it would add (ghostly green) and existing hits it
  // would replace (red).
  // The ghost can be one lane's preview, or a list of them (a pattern across layers).
  drawGhost(rows) {
    const list = Array.isArray(this.ghost) ? this.ghost : this.ghost ? [this.ghost] : [];
    for (const gh of list) this.drawGhostLane(rows, gh);
  }

  drawGhostLane(rows, gh) {
    const i = rows.findIndex((l) => l.id === gh.layerId);
    if (i < 0) return;
    const y = this.laneY(i);
    if (y > this.h || y + LANE_H < LANES_TOP) return;
    const g = this.g;
    const layer = rows[i];
    const fps = this.fps;
    const pps = this.pxPerSec;
    const top = y + 5;
    const bot = y + LANE_H - 5;
    const peakY = bot - (bot - top) * ((layer.opacity ?? 100) / 100);

    if (gh.doomedHits.length) {
      const red = new Path2D();
      for (const h of gh.doomedHits) {
        const x0 = this.xAt(h.time);
        const wPx = Math.max(2, (playedLength(h) / fps) * pps);
        if (x0 + wPx < HEADER_W || x0 > this.w) continue;
        red.rect(x0 - 0.5, top - 1.5, wPx + 1, bot - top + 3);
      }
      g.fillStyle = 'rgba(255,77,94,0.38)';
      g.fill(red);
      g.strokeStyle = C.rec;
      g.lineWidth = 1.5;
      g.stroke(red);
      g.lineWidth = 1;
    }

    const body = new Path2D();
    const shape = new Path2D();
    let lastPx = -Infinity;
    gh.frames.forEach((f, n) => {
      // Like real hits, a new hit is shortened if the next one starts sooner.
      const len = gh.lens[n];
      const wPx = Math.max(2, (len / fps) * pps);
      const [fi, fo] = fadeFrames(len, gh.fadeIn, gh.fadeOut);
      const fiPx = (fi / fps) * pps;
      const foPx = (fo / fps) * pps;
      const x0 = this.xAt(f / fps);
      if (x0 + wPx < HEADER_W || x0 > this.w) return;
      if (Math.round(x0) === lastPx) return;
      lastPx = Math.round(x0);
      body.rect(x0, top, wPx, bot - top);
      shape.moveTo(x0, bot);
      shape.lineTo(x0, fi > 0 ? bot : peakY);
      shape.lineTo(x0 + fiPx, peakY);
      shape.lineTo(x0 + wPx - foPx, peakY);
      shape.lineTo(x0 + wPx, fo > 0 ? bot : peakY);
      shape.lineTo(x0 + wPx, bot);
      shape.closePath();
    });
    g.fillStyle = C.accent;
    g.globalAlpha = 0.16;
    g.fill(body);
    g.globalAlpha = 0.5;
    g.fill(shape);
    g.globalAlpha = 0.9;
    g.strokeStyle = C.accent;
    g.stroke(body);
    g.globalAlpha = 1;
  }

  // A hit with a special fade shape: its opacity outline follows the real shape (curves,
  // flicker blinks, steps), not straight ramps. Straight (Cross Dissolve) parts go in the
  // `band` like other hits; special parts go in `special.band` (drawn white too).
  // A volume trigger hit (hit.trigger, see audio/volumeLevels.js): its opacity at each
  // moment is its fades × how loud its audio is at that moment of the song, so the bright
  // shape is drawn from that, a point every couple of pixels (only the part on screen,
  // since a trigger can be as long as the song), outlined in audio green.
  addTriggerHit({ x0, wPx, len, fi, fo, shapes, top, bot, peakY, shape, trigger, hit, fps }) {
    const pxPerFrame = wPx / len;
    const yOf = (v) => bot - (bot - peakY) * v;
    const fA = clamp(Math.floor((HEADER_W - x0) / pxPerFrame), 0, len);
    const fB = clamp(Math.ceil((this.w - x0) / pxPerFrame), 0, len);
    if (fB <= fA) return;
    const step = Math.max(1 / 4, 2 / pxPerFrame); // frames between points (about 2 px)
    const valueAt = (f) => envelopeAt(f, len, fi, fo, shapes) * levelAt(hit.trigger, hit.time + f / fps, fps);
    shape.moveTo(x0 + fA * pxPerFrame, bot);
    trigger.moveTo(x0 + fA * pxPerFrame, yOf(valueAt(fA)));
    for (let f = fA; f <= fB; f += step) {
      const x = x0 + f * pxPerFrame;
      const y = yOf(valueAt(Math.min(f, len - 1e-6)));
      shape.lineTo(x, y);
      trigger.lineTo(x, y);
    }
    shape.lineTo(x0 + fB * pxPerFrame, bot);
    shape.closePath();
  }

  addShapedHit({ x0, wPx, len, fi, fo, shapes, top, bot, peakY, shape, band, special }) {
    const pxPerFrame = wPx / len;
    const yOf = (v) => bot - (bot - peakY) * v;
    const xOf = (f) => x0 + f * pxPerFrame;
    const inSpecial = fi > 0 && isSpecialShape(shapes.in);
    const outSpecial = fo > 0 && isSpecialShape(shapes.out);
    const isOrange = (f) => (inSpecial && f < fi) || (outSpecial && f > len - fo);
    // Sample points: every frame edge (twice, so jumps are drawn straight up / down),
    // plus a few in between for curves when zoomed in enough to see them.
    const sub = clamp(Math.floor(pxPerFrame / 3), 1, 6);
    const pts = [];
    for (let f = 0; f <= len; f++) {
      if (f > 0) pts.push([f - 1e-6, envelopeAt(f - 1e-6, len, fi, fo, shapes)]);
      if (f < len) for (let j = 0; j < sub; j++) pts.push([f + j / sub, envelopeAt(f + j / sub, len, fi, fo, shapes)]);
    }
    pts.push([len, 0]);
    // The bright opacity shape.
    shape.moveTo(x0, bot);
    for (const [f, v] of pts) shape.lineTo(xOf(f), yOf(v));
    shape.lineTo(x0 + wPx, bot);
    shape.closePath();
    // The rubber band: straight parts in `band`, special ones in `special.band`. (The very first and
    // last points are the clip's edges, where the line starts / drops to nothing.)
    if (wPx >= 10) {
      let cur = null;
      for (let i = 0; i < pts.length - 1; i++) {
        const [fa, va] = pts[i];
        const [fb, vb] = pts[i + 1];
        if (fb >= len) break;
        const path = isOrange((fa + fb) / 2) ? special.band : band;
        if (path !== cur) {
          path.moveTo(xOf(fa), yOf(va));
          cur = path;
        }
        path.lineTo(xOf(fb), yOf(vb));
      }
      // A fade out ends at nothing on the clip's last edge.
      const [fl, vl] = pts[pts.length - 2];
      const path = isOrange(len - 1e-3) ? special.band : band;
      path.moveTo(xOf(fl), yOf(vl));
      path.lineTo(x0 + wPx, yOf(fo > 0 ? 0 : vl));
    }
  }

  // A waveform (song, click, stem): drawn in ready-made strips, see waveTiles.js.
  drawPeaks(pk, y0, h, color) {
    const width = this.w - HEADER_W;
    if (width <= 0) return;
    const view = { left: HEADER_W, width, scrollX: this.scrollX, pps: this.pxPerSec, dpr: this.dpr, rectified: this.rectified };
    this.waves.draw(this.g, pk, view, y0, h, color, this.engine.playing);
  }

  drawSong() {
    const g = this.g;
    g.fillStyle = C.rowBg;
    g.fillRect(HEADER_W, SONG_Y, this.w - HEADER_W, SONG_H);
    const pk = media.songPeaks;
    if (!pk) {
      g.fillStyle = C.faint;
      g.font = `11px ${SANS}`;
      g.fillText('No song loaded', HEADER_W + 12, SONG_Y + SONG_H / 2 + 4);
      return;
    }
    const s = store.project.settings;
    const anySolo = s.songSolo || (store.project.stems || []).some((x) => x.solo);
    const muted = anySolo ? !s.songSolo : s.songMuted; // (soloed stems silence the song)
    this.drawPeaks(pk, SONG_Y, SONG_H, muted ? '#2e3530' : C.wave);
  }

  // One row per stem, under the song: its waveform (dim when you can't hear it).
  drawStems() {
    const g = this.g;
    const stems = store.project.stems || [];
    const anySolo = store.project.settings.songSolo || stems.some((s) => s.solo); // (the song's S counts too)
    stems.forEach((s, i) => {
      const y = STEMS_Y + i * STEM_H;
      g.fillStyle = i % 2 ? C.rowBg : '#141414';
      g.fillRect(HEADER_W, y, this.w - HEADER_W, STEM_H);
      const pk = media.stems.get(s.id)?.peaks;
      const audible = anySolo ? s.solo : !s.muted;
      if (pk) this.drawPeaks(pk, y, STEM_H, audible ? '#4f8a76' : '#2a3833'); // (audio: a teal green, apart from the song's)
      else {
        g.fillStyle = C.faint;
        g.font = `11px ${SANS}`;
        g.fillText(s.missing ? 'File not found' : 'Loading…', HEADER_W + 12, y + STEM_H / 2 + 4);
      }
    });
  }

  // Where a row's S (solo) button is: just left of its M button.
  soloRect(rowY, rowH) {
    const m = this.muteRect(rowY, rowH);
    return { ...m, x: m.x - 26 };
  }

  // The click row: the click track's waveform (faint, if there is one) with the beat
  // markers on top.
  drawClickRow(tA, tB, grid) {
    const g = this.g;
    const p = store.project;
    const y0 = CLICK_Y;
    g.fillStyle = C.rowBg;
    g.fillRect(HEADER_W, y0, this.w - HEADER_W, CLICK_H);
    if (media.clickPeaks) this.drawPeaks(media.clickPeaks, y0, CLICK_H, C.clickWave);

    const clicks = p.clicks;
    if (!clicks.length) {
      g.fillStyle = C.faint;
      g.font = `11px ${SANS}`;
      const msg = media.clickBuffer
        ? 'No clicks detected. Lower the threshold in Beats & Mix.'
        : p.song
          ? 'No tempo. Detect or enter it in Beats & Mix.'
          : 'No song loaded';
      g.fillText(msg, HEADER_W + 12, y0 + 19);
      return;
    }
    const pps = this.pxPerSec;
    const sp = this.spacing(grid);
    const { every, subdivide } = p.settings.grid;

    // How much shows depends on the zoom: the further out, the fewer lines (2026-12-06:
    // "zoomed out I still see too many lines"). In-between markers need 10 px between them,
    // beats 7 px; further out only bar lines show, thinned to every 2nd, 4th… bar so
    // they stay at least 14 px apart.
    // Clicks that aren't beats: tiny dots along the bottom (only when there's room).
    if ((every > 1) && sp.click * pps >= 8) {
      const dots = new Path2D();
      let lastX = -1;
      for (let i = Math.max(0, lowerIndex(clicks, tA)); i < clicks.length && clicks[i] <= tB; i++) {
        const x = Math.round(this.xAt(clicks[i]));
        if (x === lastX) continue;
        lastX = x;
        dots.rect(x, y0 + CLICK_H - 4, 1, 2);
      }
      g.fillStyle = C.faint;
      g.fill(dots);
    }

    // In-between markers: short and dim.
    if (subdivide > 1 && sp.sub * pps >= 10) {
      g.strokeStyle = `rgba(${C.audioRgb},0.45)`;
      g.stroke(this.markerLines(grid, tA, tB, 1, y0 + CLICK_H - 11, y0 + CLICK_H - 2));
    }

    // Beats: tall and bright (audio: green); bar lines on top. (No bar / beat numbers: the
    // user found them unhelpful for this work, 2026-12-06.)
    const gs = p.settings.grid;
    const barPx = sp.click * gs.beatsPerBar * pps;
    if (sp.beat * pps >= 7) {
      g.strokeStyle = C.audio;
      g.stroke(this.markerLines(grid, tA, tB, 2, y0 + 7, y0 + CLICK_H - 2));
      g.strokeStyle = C.audioBar;
      g.stroke(this.barLines(tA, tB, y0, y0 + CLICK_H - 2));
    } else if (barPx > 0) {
      g.strokeStyle = C.audio;
      g.stroke(this.barLines(tA, tB, y0 + 7, y0 + CLICK_H - 2, this.barStep(barPx, 14)));
    }
  }

  // View → Late Hits: every hit that starts after its beat's frame (state/lateHits.js)
  // gets an orange mark along the top of its lane, from the beat marker to where the hit
  // starts, and a small ▼ on its start. (Select them and press A to put them on the beat.)
  drawLateHits(tA, tB, grid) {
    if (!grid.times.length) return;
    const g = this.g;
    const p = store.project;
    const lanes = getLanes();
    g.save();
    g.beginPath();
    g.rect(HEADER_W, LANES_TOP, this.w - HEADER_W, this.h - LANES_TOP);
    g.clip();
    g.fillStyle = C.marker;
    this.rows.forEach((row, i) => {
      if (!isLayerRow(row)) return;
      const y = this.laneY(i);
      if (y > this.h || y + LANE_H < LANES_TOP) return;
      const lane = lanes.get(row.id);
      if (!lane) return;
      for (const h of lane.hits) {
        if (h.time < tA - 1 || h.time > tB + 1) continue;
        if (!framesLate(p, h, grid)) continue;
        const xHit = Math.round(this.xAt(h.time));
        const xBeat = Math.round(this.xAt(nearest(grid.times, h.time)));
        g.fillRect(Math.min(xBeat, xHit - 3), y + 1, Math.max(3, xHit - xBeat), 2); // beat → hit
        g.beginPath(); // ▼ on the hit's start
        g.moveTo(xHit - 4, y + 3);
        g.lineTo(xHit + 4, y + 3);
        g.lineTo(xHit, y + 8);
        g.closePath();
        g.fill();
      }
    });
    g.restore();
  }

  // Slips (beats moved onto their drum hits): the beat's old place is a faint white line
  // (25%), its new place a green line, and a soft green "ghost" trail runs from the old one
  // to the new one (like a motion trail), so you can see which marker moved, and where to.
  // While Slip settings is open, the slips it would make are drawn the same way, brighter.
  drawFitMarks(tA, tB) {
    const g = this.g;
    const p = store.project;
    const preview = this.fitPreview?.moves;
    let slips = [];
    if (preview) {
      const base = baseClicks();
      slips = Object.entries(preview).map(([i, to]) => [base[i], to]);
    } else if (p.settings.showSlips !== false) {
      slips = Object.entries(p.beatFit?.moves || {}).map(([i, m]) => [m.from, p.clicks[i] ?? m.to]);
    }
    const inView = ([from, to]) => Math.max(from, to) >= tA - 0.1 && Math.min(from, to) <= tB + 0.1;
    const top = CLICK_Y + 3;
    const bottom = CLICK_Y + CLICK_H - 2;
    const green = preview ? '125,255,168' : '52,192,98';
    g.save();
    g.beginPath();
    g.rect(HEADER_W, CLICK_Y, this.w - HEADER_W, CLICK_H);
    g.clip();
    for (const slip of slips) {
      if (!inView(slip)) continue;
      const xOld = Math.round(this.xAt(slip[0])) + 0.5;
      const xNew = Math.round(this.xAt(slip[1])) + 0.5;
      // The old place: a faint white line.
      g.fillStyle = 'rgba(255,255,255,0.25)';
      g.fillRect(xOld - 0.5, top, 1, bottom - top);
      // The ghost trail: clear at the old place, green towards the new one.
      const gap = Math.abs(xNew - xOld);
      if (gap >= 2) {
        const left = Math.min(xOld, xNew);
        const trail = g.createLinearGradient(xOld, 0, xNew, 0);
        trail.addColorStop(0, `rgba(${green},0.06)`);
        trail.addColorStop(1, `rgba(${green},0.42)`);
        g.fillStyle = trail;
        g.fillRect(left, top, gap, bottom - top);
        // Ghost "echo" lines between, fading back towards the old place.
        if (gap >= 8) {
          for (const [f, a] of [[0.33, 0.22], [0.66, 0.45]]) {
            g.fillStyle = `rgba(${green},${a})`;
            g.fillRect(Math.round(xOld + (xNew - xOld) * f) - 0.5, top + 2, 1, bottom - top - 2);
          }
        }
        // …and a thin line along the bottom, joining the two.
        const line = g.createLinearGradient(xOld, 0, xNew, 0);
        line.addColorStop(0, 'rgba(255,255,255,0.4)');
        line.addColorStop(1, `rgba(${green},1)`);
        g.fillStyle = line;
        g.fillRect(left, bottom - 1.5, gap, 1.5);
      }
      // The new place: a solid green line.
      g.fillStyle = `rgb(${green})`;
      g.fillRect(xNew - 1, top, 2, bottom - top);
    }
    g.restore();
  }


  // The ruler counts in frames, like Premiere. Labels are m:ss on whole seconds, or
  // m:ss:ff when zoomed in far enough to tell single frames apart.
  drawRuler(tA, tB) {
    const g = this.g;
    g.save();
    g.translate(0, RULER_Y); // the ruler sits under the sections strip
    g.fillStyle = C.header;
    g.fillRect(HEADER_W, 0, this.w - HEADER_W, RULER_H);
    const fps = this.fps;
    const base = Math.round(fps);
    const pxPerFrame = this.pxPerSec / fps;
    // Label spacing in frames: the smallest that leaves about 90 px between labels.
    const steps = [1, 2, 5, 10, Math.round(base / 2), base, 2 * base, 5 * base, 10 * base, 15 * base,
      30 * base, 60 * base, 120 * base, 300 * base, 600 * base];
    const step = steps.find((s) => s * pxPerFrame >= 90) || steps[steps.length - 1];
    // Small ticks in between: every frame if there's room, otherwise fewer.
    const minor = [1, 5, Math.round(base / 2), base, 5 * base, 10 * base, 30 * base, 60 * base]
      .find((m) => m < step && step % m === 0 && m * pxPerFrame >= 8) || step;
    const ticks = new Path2D();
    g.fillStyle = C.videoText; // (video: orange)
    g.font = `10px ${MONO}`;
    for (let f = Math.max(0, Math.floor((tA * fps) / minor) * minor); f / fps <= tB; f += minor) {
      const x = Math.round(this.xAt(f / fps)) + 0.5;
      const major = f % step === 0;
      ticks.moveTo(x, major ? 5 : RULER_H - 6);
      ticks.lineTo(x, RULER_H);
      if (major) g.fillText(rulerLabel(f, base, step < base), x + 4, 14);
    }
    g.strokeStyle = `rgba(${C.videoRgb},0.5)`;
    g.stroke(ticks);
    g.restore();
  }

  // The small M button on the click / song / stem rows (also used for a stem's S).
  drawMuteButton(rowY, rowH, muted, { label = 'M', rect = null, color = C.mute } = {}) {
    const g = this.g;
    const r = rect || this.muteRect(rowY, rowH);
    g.beginPath();
    g.roundRect(r.x + 0.5, r.y + 0.5, r.w, r.h, 3);
    g.fillStyle = muted ? color : '#0d0d0d';
    g.fill();
    g.strokeStyle = muted ? color : '#383838';
    g.stroke();
    g.fillStyle = muted ? '#0d0d0d' : C.muted;
    g.font = `bold 10px ${SANS}`;
    g.textAlign = 'center';
    g.fillText(label, r.x + r.w / 2 + 0.5, r.y + 13);
    g.textAlign = 'left';
  }

  // The small light box in a lane's header, left of its name: it lights up in the layer's
  // color as bright as the layer is right now (ind: pushed right inside a group).
  lightRect(y, ind = 0) {
    const h = Math.min(18, LANE_H - 10);
    return { x: 14 + ind, y: y + Math.round((LANE_H - h) / 2), w: h, h };
  }

  // Where a layer's picture icon is: just left of the eye.
  pictureRect(y) {
    const size = Math.min(16, LANE_H - 8);
    return { x: HEADER_W - 44 - SWITCHES_W + 4 - BLEND_W - 2 - PIC_W - 2, y: y + Math.round((LANE_H - size) / 2), w: PIC_W, h: size };
  }

  // Where a layer's (or group's) blend mode menu is: just left of the eye.
  blendRect(y) {
    const h = Math.min(16, LANE_H - 8);
    return { x: HEADER_W - 44 - SWITCHES_W + 4 - BLEND_W - 2, y: y + Math.round((LANE_H - h) / 2), w: BLEND_W, h };
  }

  // The blend mode menu: its mode's name and a ▾. Lighten (the default) is dim; any other
  // mode is bright, so you can see at a glance which layers blend differently.
  drawBlendMenu(y, label, isDefault) {
    const g = this.g;
    const r = this.blendRect(y);
    g.beginPath();
    g.roundRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, 3);
    g.strokeStyle = isDefault ? '#333' : '#5a5a5a';
    g.stroke();
    g.fillStyle = isDefault ? '#6a6a6a' : C.text;
    g.font = `${r.h < 14 ? 9 : 9.5}px ${SANS}`;
    g.fillText(fitText(g, label, r.w - 14), r.x + 4, r.y + r.h / 2 + 3.5);
    g.beginPath(); // ▾
    g.moveTo(r.x + r.w - 9, r.y + r.h / 2 - 1.5);
    g.lineTo(r.x + r.w - 4, r.y + r.h / 2 - 1.5);
    g.lineTo(r.x + r.w - 6.5, r.y + r.h / 2 + 1.5);
    g.closePath();
    g.fill();
  }

  // A layer's opacity ("60%"), right before its picture icon, only when it isn't 100%.
  // Returns how much room it took (0 at 100%), so the name can stop short of it.
  drawOpacityLabel(y, opacity) {
    if (opacity >= 100) return 0;
    const g = this.g;
    const r = this.pictureRect(y);
    g.font = `${LANE_H < 26 ? 9.5 : 10}px ${MONO}`;
    g.fillStyle = '#c9c9c9';
    g.textAlign = 'right';
    g.fillText(`${Math.round(opacity)}%`, r.x - 3, y + LANE_H / 2 + 3.5);
    const w = g.measureText(`${Math.round(opacity)}%`).width;
    g.textAlign = 'left';
    return Math.ceil(w) + 6;
  }

  // A small picture icon (a frame with a mountain and a sun). Green: a picture is set;
  // grey: none yet; red: the file can't be found; in the layer's color with a dashed
  // frame (placeholderColor): it's showing its placeholder.
  drawPictureIcon(r, path, placeholderColor = null) {
    const g = this.g;
    const state = path ? viewerImageState(path) : 'none';
    const color = state === 'missing' ? C.rec : path ? C.accent : placeholderColor || '#4d4d4d';
    const w = Math.min(15, r.w - 2);
    const h = Math.min(12, r.h - 2);
    const x = r.x + (r.w - w) / 2;
    const y = r.y + (r.h - h) / 2;
    g.strokeStyle = color;
    g.lineWidth = 1.2;
    if (placeholderColor && !path) g.setLineDash([2, 1.5]);
    g.beginPath();
    g.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 2);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x + 2, y + h - 2);
    g.lineTo(x + w * 0.42, y + h * 0.45);
    g.lineTo(x + w * 0.62, y + h * 0.7);
    g.lineTo(x + w * 0.75, y + h * 0.55);
    g.lineTo(x + w - 2, y + h - 2);
    g.closePath();
    g.fill();
    g.beginPath();
    g.arc(x + w * 0.74, y + h * 0.3, 1.4, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 1;
  }

  // A Solid Color layer: a small square of its color (with a light edge, so black shows).
  drawSolidIcon(r, color) {
    const g = this.g;
    const w = Math.min(13, r.w - 3);
    const h = Math.min(11, r.h - 3);
    const x = r.x + (r.w - w) / 2;
    const y = r.y + (r.h - h) / 2;
    g.beginPath();
    g.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 2);
    g.fillStyle = color;
    g.fill();
    g.strokeStyle = '#8a8a8a';
    g.lineWidth = 1;
    g.stroke();
  }

  // A layer with a light pass VIDEO: a small film strip instead of the picture icon.
  // Green = its proxy is ready; orange with a bar underneath = its proxy is being made;
  // red = it can't be previewed (no FFmpeg, or a problem reading it). A red dot in the
  // corner: its frame rate differs from the project's (point at it for what that means).
  drawVideoIcon(r, v) {
    const g = this.g;
    const info = proxyInfo(v.path);
    const ready = Boolean(info?.manifest?.tiers?.low?.file);
    const color = info?.error ? C.rec : ready ? C.accent : C.marker;
    const w = Math.min(15, r.w - 2);
    const h = Math.min(12, r.h - 2);
    const x = r.x + (r.w - w) / 2;
    const y = r.y + (r.h - h) / 2;
    g.strokeStyle = color;
    g.lineWidth = 1.2;
    g.beginPath();
    g.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 2);
    g.stroke();
    g.fillStyle = color;
    for (let i = 0; i < 3; i++) { // the strip's holes, top and bottom
      g.fillRect(x + 2.5 + i * ((w - 6) / 2), y + 2, 1.6, 1.6);
      g.fillRect(x + 2.5 + i * ((w - 6) / 2), y + h - 3.6, 1.6, 1.6);
    }
    g.beginPath(); // ▶ in the middle
    g.moveTo(x + w * 0.4, y + h * 0.36);
    g.lineTo(x + w * 0.64, y + h / 2);
    g.lineTo(x + w * 0.4, y + h * 0.64);
    g.closePath();
    g.fill();
    g.lineWidth = 1;
    if (info?.making) { // being made: a thin bar showing how far
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(x, y + h + 2, w, 2);
      g.fillStyle = C.marker;
      g.fillRect(x, y + h + 2, (w * (info.making.percent || 0)) / 100, 2);
    }
    if (fpsMismatch(v, rateFor(store.project.settings.fps).exact)) {
      g.fillStyle = C.rec;
      g.beginPath();
      g.arc(x + w, y, 2.6, 0, Math.PI * 2);
      g.fill();
    }
  }

  // Where a layer's (or group's) L number is: grab it to drag the layer up or down.
  numberRect(y) {
    const h = Math.min(18, LANE_H - 8);
    return { x: HEADER_W - 45, y: y + Math.round((LANE_H - h) / 2), w: 42, h };
  }

  // The L number, drawn right-aligned. When you point at it (or drag it), a faint box
  // and grip dots show it can be dragged.
  drawNumber(y, text, hot) {
    const g = this.g;
    const r = this.numberRect(y);
    g.font = `10.5px ${MONO}`;
    if (hot) {
      g.fillStyle = 'rgba(255,255,255,0.07)';
      g.beginPath();
      g.roundRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, 3);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.16)';
      g.stroke();
      if (g.measureText(text).width < r.w - 16) drawGripDots(g, r.x + 5, y + LANE_H / 2);
    }
    g.fillStyle = hot ? C.text : C.muted;
    g.textAlign = 'right';
    g.fillText(text, HEADER_W - 10, y + LANE_H / 2 + 4);
    g.textAlign = 'left';
  }

  drawHeaders(songT = this.engine.currentTime()) {
    const lanes = getLanes();
    const fps = this.fps;
    const g = this.g;
    const p = store.project;
    const now = performance.now();

    g.fillStyle = C.header;
    g.fillRect(0, 0, HEADER_W, this.h);

    // Sections strip
    g.font = `10px ${SANS}`;
    g.fillStyle = C.faint;
    g.fillText('Sections', 14, STRIP_H - 5);
    // The sections lock: locked = solid and bright, unlocked = a faint outline.
    const sl = this.sectionsLockRect();
    const locked = Boolean(p.settings.sectionsLocked);
    drawLock(g, sl.x + 5, sl.y + 4, locked ? C.text : C.faint, !locked);

    // Click and song rows
    g.font = `11px ${SANS}`;
    g.fillStyle = C.muted;
    const beatsLabel = p.beatSource === 'tempo' ? 'Beats (tempo)' : 'Click';
    g.fillText(beatsLabel, 14, CLICK_Y + CLICK_H / 2 + 4);
    g.font = `11px ${SANS}`;
    g.fillStyle = C.muted;
    g.fillText('Song', 14, SONG_Y + SONG_H / 2 + 4);
    g.fillStyle = C.audio;
    g.fillRect(0, CLICK_Y + 1, 3, CLICK_H - 2);
    g.fillStyle = C.wave;
    g.fillRect(0, SONG_Y + 1, 3, SONG_H - 2);
    // The ruler's row (frames: video, orange).
    g.fillStyle = C.muted;
    g.fillText('Frames', 14, RULER_Y + RULER_H / 2 + 4);
    g.fillStyle = C.video;
    g.fillRect(0, RULER_Y + 1, 3, RULER_H - 2);
    this.drawMuteButton(CLICK_Y, CLICK_H, p.settings.clickMuted);
    this.drawMuteButton(SONG_Y, SONG_H, p.settings.songMuted);
    // The song's S (solo): hear it without the stems. Only when there are stems.
    if ((p.stems || []).length) this.drawMuteButton(SONG_Y, SONG_H, p.settings.songSolo, { label: 'S', rect: this.soloRect(SONG_Y, SONG_H), color: C.accent });
    // Stem rows: name, S and M.
    (p.stems || []).forEach((s, i) => {
      const y = STEMS_Y + i * STEM_H;
      g.fillStyle = i % 2 ? C.header : C.headerAlt;
      g.fillRect(0, y, HEADER_W, STEM_H);
      const dragged = this.drag?.type === 'stemReorder' && this.drag.moved && this.drag.id === s.id;
      if (dragged) { // the stem being dragged to a new place: lit, like a dragged layer
        g.fillStyle = C.headerActive;
        g.fillRect(0, y, HEADER_W, STEM_H);
      }
      g.fillStyle = '#4f8a76'; // (audio: the stems' teal green, like their waveforms)
      g.fillRect(0, y + 1, 3, STEM_H - 2);
      g.fillStyle = s.missing ? C.rec : dragged ? C.text : C.muted;
      g.font = `11px ${SANS}`;
      if (this.renaming?.stemId !== s.id) g.fillText(fitText(g, s.name, HEADER_W - 80), 14, y + STEM_H / 2 + 4);
      this.drawMuteButton(y, STEM_H, s.muted);
      this.drawMuteButton(y, STEM_H, s.solo, { label: 'S', rect: this.soloRect(y, STEM_H), color: C.accent });
      g.fillStyle = C.line;
      g.fillRect(0, y, this.w, 1);
    });

    // One header per lane: color bar · light box · name · picture · eye / S / fx / lock · layer number.
    g.save();
    g.beginPath();
    g.rect(0, LANES_TOP, HEADER_W, this.h - LANES_TOP);
    g.clip();
    this.rows.forEach((layer, i) => {
      const y = this.laneY(i);
      if (y > this.h || y + LANE_H < LANES_TOP) return;
      if (layer.isGroup || layer.isGroupHead) {
        this.drawGroupHeader(layer, y, i);
        return;
      }
      const picked = store.layerSelection.has(layer.id);
      const index = p.layers.indexOf(layer); // 0 = bottom layer
      const shade = layerColor(layer);
      const ind = layer.group != null ? INDENT : 0;
      g.fillStyle = picked ? C.headerActive : i % 2 ? C.headerAlt : C.header;
      g.fillRect(0, y, HEADER_W, LANE_H);
      if (layer.color && !picked) { // the same faint wash of its color behind its name
        g.globalAlpha = LANE_TINT * 0.8;
        g.fillStyle = shade;
        g.fillRect(0, y, HEADER_W, LANE_H);
        g.globalAlpha = 1;
      }

      // Its color bar on the left (click it to change its color). Green while selected.
      g.fillStyle = picked ? C.accent : shade;
      g.fillRect(0, y + 1, COLOR_W, LANE_H - 2);
      // Inside a group: a faint line joining it to the group's title.
      if (ind) {
        g.fillStyle = 'rgba(255,255,255,0.08)';
        g.fillRect(GRIP_W + 2, y, 1, LANE_H);
      }

      // 1. Its light box: lights up in the layer's color as bright as the layer is right
      //    now, so you can see what's lit while it plays.
      const { x: kx, y: ky, w: kw, h: kh } = this.lightRect(y, ind);
      const lane = lanes.get(layer.id);
      const lit = lane && isLayerShown(p, layer) ? laneOpacityAt(lane, songT, fps) : 0;
      g.beginPath();
      g.roundRect(kx + 0.5, ky + 0.5, kw, kh, 4);
      g.fillStyle = '#0d0d0d';
      g.fill();
      if (lit > 0.01) {
        g.save();
        g.globalAlpha = Math.min(1, lit);
        g.shadowColor = shade;
        g.shadowBlur = 10 * lit;
        g.fillStyle = shade;
        g.fill();
        g.restore();
      }
      g.strokeStyle = lit > 0.01 ? shade : '#383838';
      g.stroke();

      // 3. Its layer number (the same as its Premiere video track). Drag it to move the layer.
      const moving = this.drag?.type === 'reorder' && this.drag.ids?.includes(layer.id);
      this.drawNumber(y, `L${trackNumber(p, index)}`, this.hoverGrip === layer.id || moving);
      // 4. Its light pass picture (green: has one, grey: none yet, red: file not found),
      //    then hide / solo / fx (effects) / lock (like Premiere / After Effects).
      if (layer.video) this.drawVideoIcon(this.pictureRect(y), layer.video);
      else if (layer.solidColor) this.drawSolidIcon(this.pictureRect(y), layer.solidColor);
      else this.drawPictureIcon(this.pictureRect(y), layer.viewerImage, !layer.viewerImage && layer.placeholder ? shade : null);
      this.drawSwitches(y, { hidden: layer.hidden, solo: layer.solo, locked: layer.locked, dimmed: !isLayerShown(p, layer), fx: fxState([layer]) });

      // 2. Its name (double-click to rename). Hidden while the rename box is over it.
      //    An un-synced layer has a small film strip in front of it.
      const film = layer.animation ? FILM_W : 0;
      if (film) drawFilmIcon(g, NAME_X + ind, y + LANE_H / 2, shade);
      // Its blend mode menu (next to the eye).
      const blend = blendOf(layer);
      this.drawBlendMenu(y, blend.label, blend.id === 'lighten');
      // Its opacity, when it isn't 100%: "60%" just left of the picture icon (the name
      // makes room for it).
      const opacityRoom = this.drawOpacityLabel(y, layer.opacity ?? 100);
      if (this.renaming?.layerId !== layer.id) {
        g.fillStyle = isLayerShown(p, layer) ? C.text : C.faint;
        g.font = `${LANE_H < 26 ? 11 : 12}px ${SANS}`;
        g.fillText(fitText(g, layer.name, NAME_W - ind - film - opacityRoom), NAME_X + ind + film, y + LANE_H / 2 + 4);
      }
    });
    g.restore();
    // Dragging layers to a new place: a green line where they'll land.
    const rd = this.drag;
    if (rd?.type === 'reorder' && rd.moved && rd.gap != null) {
      g.fillStyle = C.accent;
      g.fillRect(0, Math.max(LANES_TOP, Math.round(this.laneY(rd.gap)) - 1), this.w, 2);
    }
    // …and dragging a stem: the same line between the stem rows.
    if (rd?.type === 'stemReorder' && rd.moved && rd.gap != null) {
      g.fillStyle = C.accent;
      g.fillRect(0, STEMS_Y + rd.gap * STEM_H - 1, this.w, 2);
    }

    // Borders. (The names column's edge lights up while you drag it.)
    g.fillStyle = C.line;
    g.fillRect(HEADER_W - 1, 0, 1, this.h);
    if (this.drag?.type === 'headerResize') {
      g.fillStyle = C.accent;
      g.fillRect(HEADER_W - 1, STRIP_H, 2, this.h - STRIP_H);
      g.fillStyle = C.line;
    }
    g.fillRect(0, STRIP_H - 1, HEADER_W, 1);
    g.fillRect(0, CLICK_Y - 1, this.w, 1);
    g.fillRect(0, SONG_Y - 1, this.w, 1);
    g.fillRect(0, RULER_Y - 1, this.w, 1); // (the audio rows above, the ruler below)
    g.fillRect(0, LANES_TOP - 1, this.w, 1);
  }

  // The small buttons in a lane header: eye (hide), S (solo), fx (effects), lock. Where:
  switchRects(y) {
    const size = Math.min(16, LANE_H - 8);
    const top = y + Math.round((LANE_H - size) / 2);
    const x0 = HEADER_W - 44 - SWITCHES_W + 4;
    return {
      hidden: { x: x0, y: top, w: size, h: size },
      solo: { x: x0 + 18, y: top, w: size, h: size },
      fx: { x: x0 + 36, y: top, w: size, h: size },
      locked: { x: x0 + 54, y: top, w: size, h: size },
    };
  }

  // Off: a dim outline icon. On: bright (solo on = orange).
  drawSwitches(y, { hidden, solo, locked, dimmed, noLock = false, fx = 'none' }) {
    const g = this.g;
    const r = this.switchRects(y);
    const box = (rect, on, fill) => {
      g.beginPath();
      g.roundRect(rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1, 3);
      if (on && fill) {
        g.fillStyle = fill;
        g.fill();
      }
    };
    // Eye: open when showing; crossed out (and brighter) when hidden.
    box(r.hidden, hidden);
    const ec = hidden ? C.text : dimmed ? '#3d3d3d' : '#5c5c5c';
    drawEye(g, r.hidden.x + r.hidden.w / 2, r.hidden.y + r.hidden.h / 2, r.hidden.w, ec, hidden);
    // S
    box(r.solo, solo, C.marker);
    g.fillStyle = solo ? '#0d0d0d' : '#5c5c5c';
    g.font = `bold ${r.solo.h < 14 ? 9 : 10}px ${SANS}`;
    g.textAlign = 'center';
    g.fillText('S', r.solo.x + r.solo.w / 2, r.solo.y + r.solo.h / 2 + 3.5);
    g.textAlign = 'left';
    // fx (like After Effects): green "fx" = effects on; grey and struck through = switched
    // off; plain grey (like the other switches when off) = no effects yet, click it to add
    // some. It's the only way to the layer's Effects window. (fx = null: none here.)
    if (fx) {
      const f = r.fx;
      g.font = `italic 600 ${f.h < 14 ? 9.5 : 10.5}px ${SANS}`;
      g.textAlign = 'center';
      g.fillStyle = fx === 'on' ? C.accent : fx === 'off' ? '#6a6a6a' : '#5c5c5c';
      g.fillText('fx', f.x + f.w / 2, f.y + f.h / 2 + 3.5);
      g.textAlign = 'left';
      if (fx === 'off') {
        g.strokeStyle = '#6a6a6a';
        g.beginPath();
        g.moveTo(f.x + 3, f.y + f.h - 4);
        g.lineTo(f.x + f.w - 3, f.y + 4);
        g.stroke();
      }
    }
    // Lock
    if (!noLock) drawLock(g, r.locked.x + r.locked.w / 2 - 3.5, r.locked.y + r.locked.h / 2 - 4.5, locked ? C.text : '#5c5c5c', !locked);
  }

  // Is (x, y) on a layer lane's light box? (Just for its tooltip.)
  onLightBox(x, y) {
    if (x >= HEADER_W || y < LANES_TOP) return false;
    const row = this.laneAt(y);
    const r = this.rows[row];
    if (!isLayerRow(r)) return false;
    return this.inRect(x, y, this.lightRect(this.laneY(row), r.group != null ? INDENT : 0));
  }

  // The layers a row's switches act on: a group's title row → all of its layers; a
  // layer → just that one; anything else → none.
  rowLayerIds(row) {
    if (!row) return [];
    if (row.members) return row.members.map((m) => m.id);
    return isLayerRow(row) ? [row.id] : [];
  }

  // Which switch (if any) is at (x, y) in the header of row i: 'hidden' | 'solo' | 'locked'.
  switchAt(x, y) {
    if (x >= HEADER_W || y < LANES_TOP) return null;
    const row = this.laneAt(y);
    if (!this.rows[row]) return null;
    const rects = this.switchRects(this.laneY(row));
    for (const [name, r] of Object.entries(rects)) if (this.inRect(x, y, { x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 2 })) return name;
    return null;
  }

  // A group's title row: color bars · ▾ (open) or ▸ (folded) · its name (double-click to rename)
  // · how many layers · eye / S / fx / lock (for all of its layers) · its L numbers. A folded
  // group's lane shows a mini view of all its layers' hits.
  drawGroupHeader(row, y, i) {
    const g = this.g;
    const p = store.project;
    const open = Boolean(row.isGroupHead);
    const picked = row.members.length > 0 && row.members.every((m) => store.layerSelection.has(m.id));
    g.fillStyle = picked ? C.headerActive : '#1b1b1b';
    g.fillRect(0, y, HEADER_W, LANE_H);
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect(0, y, HEADER_W, 1);
    // A small stack of the members' colors on the left edge.
    const k = row.members.length || 1;
    row.members.forEach((m, j) => {
      g.fillStyle = layerColor(m);
      g.fillRect(0, y + 1 + ((LANE_H - 2) * j) / k, COLOR_W, Math.max(1, (LANE_H - 2) / k - 1));
    });
    // ▾ open / ▸ folded
    g.fillStyle = C.muted;
    g.beginPath();
    const cy = y + LANE_H / 2;
    if (open) {
      g.moveTo(15, cy - 3);
      g.lineTo(25, cy - 3);
      g.lineTo(20, cy + 3);
    } else {
      g.moveTo(17, cy - 5);
      g.lineTo(23, cy);
      g.lineTo(17, cy + 5);
    }
    g.closePath();
    g.fill();
    if (this.renaming?.groupId !== row.group.id) {
      g.fillStyle = C.text;
      g.font = `600 12px ${SANS}`;
      const name = fitText(g, row.group.name, NAME_W + NAME_X - 32 - 22);
      g.fillText(name, 32, cy + 4);
      g.fillStyle = C.faint;
      g.font = `10.5px ${SANS}`;
      g.fillText(`${k}`, 32 + g.measureText(name).width + 14, cy + 4);
    }
    // Its own blend mode (how the whole group mixes in, like its nest in Premiere); its
    // switches change all of its layers.
    const gBlend = blendOf(row.group);
    this.drawBlendMenu(y, gBlend.label, gBlend.id === 'lighten');
    const all = (flag) => row.members.length > 0 && row.members.every((m) => m[flag]);
    this.drawSwitches(y, { hidden: all('hidden'), solo: all('solo'), locked: all('locked'), dimmed: !row.members.some((m) => isLayerShown(p, m)), fx: fxState(row.members) });
    const idx = row.members.map((m) => p.layers.indexOf(m));
    const lo = trackNumber(p, Math.min(...idx));
    const hi = trackNumber(p, Math.max(...idx));
    // (Drag its L numbers to move the whole group.)
    const moving = this.drag?.type === 'reorder' && this.drag.groupId === row.group.id;
    this.drawNumber(y, lo === hi ? `L${lo}` : `L${lo}–${hi}`, this.hoverGrip === row.id || moving);
  }

  // While you drag a hit around, a beat marker lights up in the Beats row (a bright green
  // line with a soft glow) ONLY when the hit sits on that beat's own frame: the frame the
  // beat falls in, the one best frame for it (markerOnFrame in util/beatPos.js). A frame
  // either side, nothing glows, so the glow says "this is the spot". Moving a hit (or its
  // start): its start; dragging a fade handle: where the fade in ends / the fade out
  // begins (the peak, for the ◆ under a ◢◣); resizing its end onto a sync guide: the
  // guide's frame. (The white sync line itself stays out of the audio rows.)
  drawSyncMarkerGlow(grid) {
    const d = this.drag;
    if (!d || !grid.times.length) return;
    let frame = null;
    if ((d.type === 'move' || d.type === 'resizeStart') && d.moved && d.anchor) frame = Math.round(d.anchor.time * this.fps);
    else if ((d.type === 'fadeIn' || d.type === 'fadeOut' || d.type === 'fadeBoth') && d.moved && d.fadePoint != null) frame = d.fadePoint;
    else if (this.syncGuide != null) frame = this.syncGuide;
    if (frame == null) return;
    const near = markerOnFrame(grid.times, frame, this.fps);
    if (near < 0) return; // (not on any beat's own frame: no glow)
    const x = Math.round(this.xAt(grid.times[near])) + 0.5;
    if (x < HEADER_W || x > this.w) return;
    const g = this.g;
    g.save();
    g.beginPath();
    g.rect(HEADER_W, CLICK_Y, this.w - HEADER_W, CLICK_H); // (only in the Beats row)
    g.clip();
    g.shadowColor = C.audio;
    g.shadowBlur = 10;
    g.strokeStyle = '#eaffdc';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x, CLICK_Y + 3);
    g.lineTo(x, CLICK_Y + CLICK_H - 2);
    g.stroke();
    g.restore();
  }

  // Sync guides: while a dragged hit is stuck to another hit's edge, a white line there
  // from the ruler down through the layers, with a small ▼ in the ruler.
  drawSyncGuide() {
    if (this.syncGuide == null || !this.drag) return;
    const x = Math.round(this.xAt(this.syncGuide / this.fps)) + 0.5;
    if (x < HEADER_W || x > this.w) return;
    const g = this.g;
    g.save();
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, RULER_Y);
    g.lineTo(x, this.h);
    g.stroke();
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(x - 4.5, RULER_Y);
    g.lineTo(x + 4.5, RULER_Y);
    g.lineTo(x, RULER_Y + 6);
    g.closePath();
    g.fill();
    g.restore();
  }

  // Holding Q over an empty spot in a lane: where Q+click would put a hit. The beat marker
  // nearest the mouse lights up (glowing in the Beats row, a dashed green line with a
  // small ▼ from the ruler down through the layers) and a dashed outline of the hit shows
  // in the lane. Not while dragging.
  drawPlacePreview() {
    if (!this.quickKeyHeld || this.drag || this.renaming || document.querySelector('dialog[open]')) return;
    const spot = this.placeSpot();
    if (!spot || spot.frame === null) return;
    const x = Math.round(this.xAt(spot.marker)) + 0.5;
    const g = this.g;
    g.save();
    g.beginPath();
    g.rect(HEADER_W, 0, this.w - HEADER_W, this.h);
    g.clip();
    g.shadowColor = C.audio;
    g.shadowBlur = 10;
    g.strokeStyle = '#eaffdc';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x, CLICK_Y + 3);
    g.lineTo(x, CLICK_Y + CLICK_H - 2);
    g.stroke();
    g.lineWidth = 1;
    g.strokeStyle = C.audio;
    g.setLineDash([5, 4]); // dashed, so it isn't mistaken for the playhead
    g.beginPath();
    g.moveTo(x, RULER_Y);
    g.lineTo(x, this.h);
    g.stroke();
    g.setLineDash([]);
    g.shadowBlur = 0;
    g.fillStyle = C.audio;
    g.beginPath();
    g.moveTo(x - 4.5, RULER_Y);
    g.lineTo(x + 4.5, RULER_Y);
    g.lineTo(x, RULER_Y + 6);
    g.closePath();
    g.fill();
    // The hit it would add: from its frame, as long as the next hit in the HITS panel.
    g.beginPath();
    g.rect(HEADER_W, LANES_TOP, this.w - HEADER_W, this.h - LANES_TOP);
    g.clip();
    const y = this.laneY(this.laneAt(this.mouse.y, { near: true }));
    const len = cleanDesign(store.project.hitDesign).length;
    const x0 = Math.round(this.xAt(spot.frame / this.fps)) + 0.5;
    const x1 = Math.max(x0 + 2, Math.round(this.xAt((spot.frame + len) / this.fps)) - 0.5);
    g.fillStyle = `rgba(${C.audioRgb},0.16)`;
    g.fillRect(x0, y + 4, x1 - x0, LANE_H - 8);
    g.setLineDash([4, 3]);
    g.strokeStyle = `rgba(${C.audioRgb},0.9)`;
    g.strokeRect(x0, y + 4.5, x1 - x0, LANE_H - 9);
    g.restore();
  }

  // The time selection's start or end that the mouse is on (or that's being dragged):
  // a brighter, thicker line above the layers, so you can tell a right-drag will move it.
  drawRangeEdgeLight() {
    const d = this.drag;
    const h = this.rangeEdgeHover;
    const t = d?.type === 'rangeEdge' && this.rangeDraft ? this.rangeDraft.edgeAt
      : !d && h ? getRanges()[h.index]?.[h.edge] : null;
    if (t == null) return;
    const x = this.xAt(t);
    if (x < HEADER_W || x > this.w) return;
    this.g.fillStyle = 'rgba(255,255,255,0.95)';
    this.g.fillRect(Math.round(x) - 1, STRIP_H, 3, LANES_TOP - STRIP_H);
  }

  // Comparing sections (right-click a section → Compare With Other Choruses): worked out
  // again whenever the hits or sections change, so the ghosts go away as you fix things.
  compareResult() {
    const c = store.sectionCompare;
    if (!c) return null;
    const key = `${store.hitsVersion}|${c.name}|${JSON.stringify(store.project.sections)}|${store.project.clicks.length}`;
    if (this.compareCache?.key !== key) this.compareCache = { key, result: compareSections(c.name, store.project) };
    return this.compareCache.result;
  }

  // The discrepancy checker's ghosts: a dashed orange outline where a hit is MISSING
  // (most of the other choruses have one there; faintly filled), or around a hit that
  // looks DIFFERENT from theirs (the outline shows their look).
  drawCompareGhosts() {
    const r = this.compareResult();
    if (!r || !r.ghosts.length) return;
    const g = this.g;
    g.save();
    g.beginPath();
    g.rect(HEADER_W, LANES_TOP, this.w - HEADER_W, this.h - LANES_TOP);
    g.clip();
    g.setLineDash([4, 3]);
    g.lineWidth = 1.5;
    for (const gh of r.ghosts) {
      const i = this.rows.findIndex((row) => row.id === gh.layer);
      if (i < 0) continue; // (in a folded group)
      const y = this.laneY(i);
      if (y > this.h || y + LANE_H < LANES_TOP) continue;
      const x0 = Math.round(this.xAt(gh.time)) + 0.5;
      const x1 = Math.max(x0 + 3, Math.round(this.xAt(gh.time + gh.length / this.fps)) - 0.5);
      if (x1 < HEADER_W || x0 > this.w) continue;
      if (gh.why === 'missing') {
        g.fillStyle = `rgba(${C.videoRgb},0.16)`;
        g.fillRect(x0, y + 3, x1 - x0, LANE_H - 6);
      }
      g.strokeStyle = `rgba(${C.videoRgb},0.95)`;
      g.strokeRect(x0, y + 2.5, x1 - x0, LANE_H - 5);
    }
    g.restore();
  }

  // The ghost under the mouse (for its tooltip), or null.
  compareGhostAt(x, y) {
    const r = this.compareResult();
    if (!r || x < HEADER_W || y < LANES_TOP) return null;
    const row = this.rows[this.laneAt(y)];
    if (!row) return null;
    const t = this.tAt(x);
    return r.ghosts.find((gh) => gh.layer === row.id && t >= gh.time && t < gh.time + Math.max(gh.length, 1) / this.fps) || null;
  }

  drawPlayhead(t) {
    const x = Math.round(this.xAt(t)) + 0.5;
    if (x < HEADER_W || x > this.w) return;
    const g = this.g;
    const color = C.playhead;
    g.strokeStyle = color;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, this.h);
    g.stroke();
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x - 6, RULER_Y);
    g.lineTo(x + 6, RULER_Y);
    g.lineTo(x + 6, RULER_Y + 7);
    g.lineTo(x, RULER_Y + 13);
    g.lineTo(x - 6, RULER_Y + 7);
    g.closePath();
    g.fill();
  }

  // ---------- Mouse ----------

  pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // Which hit is under (x, y)? Also reports whether the mouse is on its right edge
  // (resize) or on one of its fade handles.
  hitAt(x, y) {
    const laneIndex = this.laneAt(y);
    const layer = this.rows[laneIndex];
    if (!isLayerRow(layer) || x < HEADER_W || layer.locked) return null; // locked: hits can't be grabbed
    const lane = getLanes().get(layer.id);
    if (!lane) return null;
    const t = this.tAt(x);
    const tol = 3 / this.pxPerSec;
    for (let k = lowerIndex(lane.times, t + tol); k >= 0; k--) {
      if (lane.times[k] < t - lane.maxLen - tol) break;
      const hit = lane.hits[k];
      const len = lane.lens[k];
      const end = hit.time + Math.max(len / this.fps, 2 / this.pxPerSec);
      if (t <= end + tol) {
        const x0 = this.xAt(hit.time);
        const x1 = this.xAt(end);
        return {
          hit,
          layer,
          laneIndex,
          x0,
          x1,
          nearEnd: x1 - x0 > 12 && x1 - x <= 6,
          nearStart: x1 - x0 > 12 && x - x0 <= 6 && x1 - x > 6, // (drag it: start earlier / later)
          fade: null, // (fades are dragged by their arrows: see fadeArrowAt)
        };
      }
    }
    return null;
  }

  inRect(x, y, r) {
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }

  // Should a drag snap to the markers? Snap (the button; settings.magnet), unless Shift
  // is held while dragging: then it moves freely, frame by frame.
  magnetOn(e) {
    return store.project.settings.magnet && !e?.shiftKey && actions.hasGrid();
  }

  // Stick to other hits' starts (sync guides)? Part of Snap too (one switch). Shift while
  // dragging: free.
  guidesOn(e) {
    return Boolean(store.project.settings.magnet) && !e?.shiftKey;
  }

  // While dragging: where the other hits start (and end, with ends: true), in frames.
  // Worked out once per drag (the other hits don't move meanwhile).
  syncEdges(d, ends) {
    const key = ends ? 'syncAll' : 'syncStarts';
    if (!d[key]) d[key] = edgeFrames(getLanes(), new Set(d.orig.keys()), this.fps, { ends });
    return d[key];
  }

  // Sync guides: shift dragged edges (frames, may be fractions) onto the nearest other
  // hit's edge if one is within SYNC_PX. Returns the shift in frames, or null (then the
  // magnet / frame rounding applies). Shows the guide line while stuck.
  syncShift(e, d, frames, { ends = false } = {}) {
    const hit = this.guidesOn(e) ? bestSync(this.syncEdges(d, ends), frames, (SYNC_PX / this.pxPerSec) * this.fps) : null;
    this.syncGuide = hit ? hit.at : null;
    return hit ? hit.shift : null;
  }

  onPointerDown(e) {
    const { x, y } = this.pos(e);
    this.canvas.setPointerCapture(e.pointerId);
    this.skipNextMenu = false;

    if (e.button === 1) { // middle button: pan
      this.drag = { type: 'pan', lastX: x, lastY: y };
      return;
    }
    // Right button anywhere above the layers (sections strip, Beats row, song, stems,
    // ruler): drag to select a stretch of time (Ctrl: add another). Pressed on the
    // start or end of a time selection: drag that edge to move it instead. A plain
    // right-click still opens the menu.
    if (e.button === 2 && x >= HEADER_W && y < LANES_TOP) {
      const add = e.ctrlKey || e.metaKey;
      const grab = add ? null : this.rangeEdgeAt(x, y);
      if (grab) {
        const ranges = getRanges();
        const r = ranges[grab.index];
        this.drag = { type: 'rangeEdge', other: grab.edge === 'start' ? r.end : r.start, others: ranges.filter((_, i) => i !== grab.index), x0: x, moved: false };
        return;
      }
      this.drag = { type: 'rangeDraw', t0: Math.max(0, this.tAt(x)), x0: x, others: add ? [...getRanges()] : [], moved: false };
      return;
    }
    if (e.button !== 0) return;

    // The line between the names and the lanes: drag it to resize the names column.
    if (this.onHeaderEdge(x, y)) {
      this.drag = { type: 'headerResize', x0: x, w0: HEADER_W };
      return;
    }

    // Header column
    if (x < HEADER_W) {
      if (this.inRect(x, y, this.sectionsLockRect())) {
        this.toggleSectionsLock();
        return;
      }
      if (this.inRect(x, y, this.muteRect(CLICK_Y, CLICK_H))) {
        actions.toggleMute('click');
        return;
      }
      if (this.inRect(x, y, this.muteRect(SONG_Y, SONG_H))) {
        actions.toggleMute('song');
        return;
      }
      if ((store.project.stems || []).length && this.inRect(x, y, this.soloRect(SONG_Y, SONG_H))) {
        actions.toggleSongSolo({ only: e.ctrlKey || e.metaKey }); // Ctrl+click: just the song
        return;
      }
      // A stem's M / S (Ctrl+click S: solo just that one). Keep holding and drag up or
      // down: the other stems' M (or S) are set the same way as this one.
      const stems = store.project.stems || [];
      for (let i = 0; i < stems.length; i++) {
        const ry = STEMS_Y + i * STEM_H;
        const flag = this.inRect(x, y, this.muteRect(ry, STEM_H)) ? 'muted' : this.inRect(x, y, this.soloRect(ry, STEM_H)) ? 'solo' : null;
        if (!flag) continue;
        if (flag === 'solo' && (e.ctrlKey || e.metaKey)) { toggleStem(this.engine, stems[i].id, 'solo', { only: true }); return; }
        actions.endLive();
        const value = setStemFlag(this.engine, stems[i].id, flag);
        this.drag = { type: 'stemPaint', flag, value, last: i };
        return;
      }
      // A stem's name: drag it up or down to move the stem (like a layer). (A click without
      // dragging does nothing; double-click renames.)
      const stemHere = this.stemAt(y);
      if (stemHere && stems.length > 1) {
        this.drag = { type: 'stemReorder', id: stemHere.id, y0: y, moved: false, gap: null };
        return;
      }
      // Hide / solo / lock buttons. Ctrl+click S: solo just this one.
      const sw = this.switchAt(x, y);
      if (sw === 'fx') {
        // fx: switch the effects off / on to compare. No effects yet: open the window.
        const row = this.rows[this.laneAt(y)];
        const ids = row.members ? row.members.map((m) => m.id) : [row.id];
        const withFx = ids.filter((id) => actions.layerHasAnyEffects(store.layer(id))); // (its own or its hits' clip effects)
        if (withFx.length) actions.setEffectsBypass(withFx);
        else this.onEffects?.({ ids, clientX: e.clientX, clientY: e.clientY });
        return;
      }
      if (sw) {
        const row = this.rows[this.laneAt(y)];
        if (sw === 'solo' && (e.ctrlKey || e.metaKey)) { // solo just this one
          actions.setLayerFlag(store.project.layers.map((l) => l.id), 'solo', false);
          actions.setLayerFlag(this.rowLayerIds(row), 'solo', true);
          return;
        }
        // Flip this one. Keep holding and drag up or down: every eye (or S, or lock) you
        // pass over is set the same way, like painting it on. The whole drag = one undo.
        actions.endLive();
        const value = actions.setLayerFlag(this.rowLayerIds(row), sw, undefined, { live: 'switchPaint' });
        if (value !== undefined) this.drag = { type: 'switchPaint', flag: sw, value, last: this.laneAt(y) };
        return;
      }
      const li = this.laneAt(y);
      const row = this.rows[li];
      if (!row) return;
      const ry = this.laneY(li);
      // A group's title: its L numbers drag the whole group; its color bar colors all of
      // its layers; ▾ / ▸ opens or folds it (a folded group opens wherever you click);
      // its name selects its layers.
      if (row.isGroup || row.isGroupHead) {
        if (this.inRect(x, y, this.numberRect(ry))) {
          this.drag = { type: 'reorder', groupId: row.group.id, ids: row.members.map((m) => m.id), y0: y, moved: false, gap: null };
          return;
        }
        if (x < COLOR_HIT) {
          this.onColorBar?.({ ids: row.members.map((m) => m.id), clientX: e.clientX, clientY: e.clientY });
          return;
        }
        if (this.inRect(x, y, this.blendRect(ry))) {
          const br = this.blendRect(ry);
          const c = this.canvas.getBoundingClientRect();
          this.onBlendMenu?.({ groupId: row.group.id, clientX: c.left + br.x, clientY: c.top + br.y + br.h + 2 });
          return;
        }
        if (row.isGroup || x < 30) {
          actions.toggleGroup(row.group.id);
          return;
        }
        this.pickLayers(row.members.map((m) => m.id), e);
        return;
      }
      // A layer.
      const ind = row.group != null ? INDENT : 0;
      if (this.inRect(x, y, this.numberRect(ry))) {
        // Its L number: drag the selected layers (or just this one) to a new place.
        if (!store.layerSelection.has(row.id)) this.pickLayers([row.id], {});
        const ids = store.project.layers.filter((l) => store.layerSelection.has(l.id)).map((l) => l.id);
        this.drag = { type: 'reorder', ids, y0: y, moved: false, gap: null };
        return;
      }
      if (x < COLOR_HIT) {
        // Its color bar: pick a color (for all the selected layers, if it's one of them).
        const ids = store.layerSelection.has(row.id) ? store.project.layers.filter((l) => store.layerSelection.has(l.id)).map((l) => l.id) : [row.id];
        this.onColorBar?.({ ids, clientX: e.clientX, clientY: e.clientY });
        return;
      }
      // Its blend mode menu.
      if (this.inRect(x, y, this.blendRect(ry))) {
        const br = this.blendRect(ry);
        const c = this.canvas.getBoundingClientRect();
        const ids = store.layerSelection.has(row.id) ? store.project.layers.filter((l) => store.layerSelection.has(l.id)).map((l) => l.id) : [row.id];
        this.onBlendMenu?.({ ids, clientX: c.left + br.x, clientY: c.top + br.y + br.h + 2 });
        return;
      }
      // Its picture icon: pick its light pass picture.
      if (this.inRect(x, y, this.pictureRect(ry))) {
        this.onPicture?.({ layer: row });
        return;
      }
      // Anywhere else: select it (Shift: a range, Ctrl: add / remove one).
      this.pickLayers([row.id], e);
      return;
    }

    // Sections strip: drag either end of a section (or where two touch, both), or drag
    // the section itself to move it. A plain click jumps the playhead to its start.
    // Locked sections can't be grabbed: a click there just moves the playhead.
    if (y < STRIP_H && !store.project.settings.sectionsLocked) {
      const on = sectionHitAt(this, GEO, x, y);
      if (on && on.kind !== 'body') {
        this.drag = { type: 'sectionEdge', edge: on.kind, id: on.span.section.id, partnerId: on.partner?.section.id, x0: x, moved: false };
        return;
      }
      if (on?.kind === 'body') {
        const s = on.span.section;
        this.drag = { type: 'sectionBody', id: s.id, x0: x, t0: this.tAt(x), orig: { start: s.start, end: s.end }, moved: false };
        return;
      }
    }
    // Ruler: drag the loop's edges, or Shift+drag to draw a new loop.
    if (y >= RULER_Y && y < LANES_TOP) {
      const edge = loopEdgeAt(this, GEO, x, y);
      if (edge) {
        this.drag = { type: 'loopEdge', edge };
        return;
      }
      if (e.shiftKey) {
        this.drag = { type: 'loopDraw', t0: Math.max(0, this.tAt(x)), x0: x };
        return;
      }
    }

    // Ruler / click / song rows: move the playhead (drag to scrub). A plain click on the
    // song's or a stem's waveform also clears the time selection, like clicking empty
    // space in the lanes (Shift / Ctrl keep it).
    if (y < LANES_TOP) {
      if (y >= SONG_Y && y < RULER_Y && x >= HEADER_W && !e.shiftKey && !e.ctrlKey && !e.metaKey) clearRanges();
      this.drag = { type: 'scrub' };
      this.onSeek(Math.max(0, this.tAt(x)));
      return;
    }

    // A fade arrow on a selected hit comes first (it can sit just outside the hit), except
    // right on a hit's end: that resizes (see grabbableFadeArrow).
    const arrow = this.grabbableFadeArrow(x, y);
    let found = null;
    if (arrow) {
      const hit = store.project.hits.find((h) => h.id === arrow.hitId);
      if (hit) found = { hit, layer: store.layer(hit.layer), laneIndex: arrow.laneIndex, fade: arrow.kind, nearEnd: false };
    }
    if (!found) found = this.hitAt(x, y);
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    const sel = store.selection;
    store.pickedLast = 'hits'; // (Ctrl+Alt+C / V work on what you clicked last)
    // Working on hits: the layer names' selection goes.
    if (store.layerSelection.size && !additive) {
      store.layerSelection.clear();
      store.emit('layerSelection');
    }

    if (found) {
      const id = found.hit.id;
      // Shift/Ctrl-click a selected hit: unselect it, but only if you let go without
      // dragging (Shift+drag moves the selection freely, without snapping).
      const unselectOnClick = additive && sel.has(id);
      const wasOnlyOneOfMany = !additive && sel.has(id) && sel.size > 1 && !found.fade;
      if (additive) sel.add(id);
      else if (!sel.has(id)) {
        sel.clear();
        sel.add(id);
      }
      store.emit('selection');

      // Remember where every selected hit started, so dragging is relative to that.
      const laneIndexOf = new Map(this.rows.map((l, i) => [l.id, i]));
      // Each hit's played length, and how much room there is before the next hit.
      const room = new Map();
      for (const lane of getLanes().values()) {
        lane.hits.forEach((h, k) => {
          if (!sel.has(h.id)) return;
          const next = lane.hits[k + 1];
          const prev = lane.hits[k - 1];
          room.set(h.id, {
            len: lane.lens[k],
            gap: next ? Math.round((next.time - h.time) * this.fps) : Infinity,
            prevEnd: prev ? Math.round(prev.time * this.fps) + lane.lens[k - 1] : 0, // (frames)
          });
        });
      }
      const orig = new Map();
      let minTime = Infinity;
      let minLane = Infinity;
      let maxLane = -Infinity;
      for (const h of store.project.hits) {
        if (!sel.has(h.id)) continue;
        const li = laneIndexOf.get(h.layer); // undefined if its group is folded
        const hl = store.layer(h.layer);
        const r = room.get(h.id) || { len: hitLength(h, hl), gap: Infinity, prevEnd: 0 };
        orig.set(h.id, {
          time: h.time, laneIndex: li, layer: h.layer, length: r.len, gap: r.gap, prevEnd: r.prevEnd, fadeIn: hitFadeIn(h, hl), fadeOut: hitFadeOut(h, hl),
          look: hitLook(h, hl), // how it looks, kept if it's dragged onto another layer
          own: { length: h.length, fadeIn: h.fadeIn, fadeOut: h.fadeOut }, // its own values, put back if it returns
        });
        minTime = Math.min(minTime, h.time);
        if (li === undefined) continue;
        minLane = Math.min(minLane, li);
        maxLane = Math.max(maxLane, li);
      }
      if (minLane === Infinity) { minLane = 0; maxLane = 0; }
      // Linked hits that aren't being dragged: their fades as they are now, put back
      // before every step of the drag (so a crossfade that stops overlapping gets its
      // old fade back) and then worked out again (links.js).
      const linkOrig = new Map();
      for (const h of store.project.hits) if (h.link != null && !orig.has(h.id)) linkOrig.set(h.id, { fadeIn: h.fadeIn, fadeOut: h.fadeOut });
      // Grabbed a fade handle that's half of a crossfade: it moves that edge of the
      // crossfade (see the drag below).
      let cross = null;
      if (found.fade === 'fadeIn' || found.fade === 'fadeOut') {
        const c = crossfadeOf(store.project, found.hit, found.fade === 'fadeIn' ? 'in' : 'out');
        if (c) cross = this.crossfadeRoom(c, found.fade === 'fadeIn' ? 'in' : 'out');
      }
      this.drag = {
        linkOrig,
        cross,
        type: found.fade || (found.nearEnd ? 'resize' : found.nearStart ? 'resizeStart' : 'move'),
        x0: x,
        y0: y,
        anchor: found.hit,
        startLane: found.laneIndex,
        orig,
        minTime,
        minLane,
        maxLane,
        moved: false,
        wasOnlyOneOfMany,
        unselectOnClick,
      };
      return;
    }

    // Empty space: start a selection rectangle. A plain click on nothing clears the hit
    // selection and the time selection too, like clicking empty space in File Explorer.
    // (Shift / Ctrl keep them; so does Q, which is placing a hit.)
    if (!additive && sel.size) {
      sel.clear();
      store.emit('selection');
    }
    if (!additive && !this.quickKeyHeld) clearRanges();
    if (!additive && !this.quickKeyHeld && store.sectionCompare) { store.sectionCompare = null; store.emit('compare'); }
    this.drag = { type: 'marquee', x0: x, y0: y, x1: x, y1: y, base: new Set(sel), active: false, quickKey: this.quickKeyHeld };
  }

  onPointerMove(e) {
    const { x, y } = this.pos(e);
    this.mouse = { x, y };
    this.updatePeek(Boolean(e.ctrlKey || e.metaKey));
    if (this.quickKeyHeld) this.requestDraw(); // the lit-up marker follows the mouse
    const d = this.drag;
    if (!d) {
      this.updateCursor(x, y);
      return;
    }

    if (d.type === 'scrub') {
      this.onSeek(Math.max(0, this.tAt(x)));
      return;
    }
    if (d.type === 'headerResize') {
      this.setHeaderWidth(d.w0 + (x - d.x0), { save: false });
      this.canvas.style.cursor = 'col-resize';
      return;
    }
    // Dragging up / down after pressing an eye, S or lock: set every row passed over the
    // same way. (Every row between the last one and this one, so a fast flick skips none.)
    if (d.type === 'switchPaint') {
      if (!this.rows.length) return;
      const at = clamp(this.laneAt(y, { near: true }), 0, this.rows.length - 1);
      const step = at > d.last ? 1 : -1;
      for (let i = d.last; i !== at; ) {
        i += step;
        actions.setLayerFlag(this.rowLayerIds(this.rows[i]), d.flag, d.value, { live: 'switchPaint' });
      }
      d.last = at;
      return;
    }
    if (d.type === 'stemPaint') {
      const stems = store.project.stems || [];
      if (!stems.length) return;
      const at = clamp(Math.floor((y - STEMS_Y) / STEM_H), 0, stems.length - 1);
      const step = at > d.last ? 1 : -1;
      for (let i = d.last; i !== at; ) {
        i += step;
        setStemFlag(this.engine, stems[i].id, d.flag, d.value);
      }
      d.last = at;
      return;
    }
    if (d.type === 'stemReorder') {
      if (!d.moved && Math.abs(y - d.y0) < 4) return;
      d.moved = true;
      // The gap between two stem rows nearest the mouse (n = under the last stem).
      const n = (store.project.stems || []).length;
      d.gap = clamp(Math.round((y - STEMS_Y) / STEM_H), 0, n);
      this.requestDraw();
      return;
    }
    if (d.type === 'reorder') {
      if (!d.moved && Math.abs(y - d.y0) < 4) return;
      d.moved = true;
      // The gap between two rows nearest the mouse (n = under the bottom layer).
      const n = this.rows.length;
      d.gap = clamp(this.gapAt(y), 0, n);
      this.requestDraw();
      return;
    }
    if (d.type === 'sectionEdge' || d.type === 'sectionBody') {
      if (!d.moved) {
        if (Math.abs(x - d.x0) < 3) return;
        d.moved = true;
        // Alt + drag a section: a copy follows the mouse (the section itself stays put).
        d.duplicating = d.type === 'sectionBody' && e.altKey;
        if (!d.duplicating) actions.checkpoint(d.type === 'sectionBody' ? 'Move section' : 'Change section length');
      }
      const magnet = store.project.settings.magnet && !e.shiftKey; // Shift: free
      if (d.duplicating) {
        const s = store.project.sections.find((x2) => x2.id === d.id);
        const start = snapEdge(Math.max(0, d.orig.start + this.tAt(x) - d.t0), { magnet });
        this.sectionGhost = { start, end: start + (d.orig.end - d.orig.start), name: s?.name || '', color: s?.color || '#888' };
        this.requestDraw();
        return;
      }
      if (d.type === 'sectionBody') dragSection(d.id, 'move', this.tAt(x) - d.t0, { magnet, orig: d.orig });
      else dragSection(d.id, d.edge, Math.max(0, this.tAt(x)), { magnet, partnerId: d.partnerId });
      return;
    }
    if (d.type === 'loopEdge') {
      // Drag one edge; if it crosses the other, they swap roles.
      const loop = getLoop();
      const other = d.edge === 'start' ? loop.end : loop.start;
      const t = snapEdge(Math.max(0, this.tAt(x)), { magnet: store.project.settings.magnet && !e.shiftKey });
      if (!d.moved) { d.moved = true; actions.checkpoint('Change loop'); }
      setLoop({ start: Math.min(t, other), end: Math.max(t, other) }, { undo: null });
      d.edge = t < other ? 'start' : 'end';
      return;
    }
    if (d.type === 'rangeDraw') {
      if (!d.moved && Math.abs(x - d.x0) < 4) return;
      d.moved = true;
      const magnet = store.project.settings.magnet && !e.shiftKey; // Shift: free (frame by frame)
      const a = snapEdge(d.t0, { magnet });
      const b = snapEdge(Math.max(0, this.tAt(x)), { magnet });
      this.rangeDraft = { start: Math.min(a, b), end: Math.max(a, b), others: d.others };
      this.requestDraw();
      return;
    }
    // Right-dragging a time selection's start or end: it follows the mouse, the other
    // end stays. (Dragged past the other end, they swap; dragged onto it, the stretch
    // is gone.)
    if (d.type === 'rangeEdge') {
      if (!d.moved && Math.abs(x - d.x0) < 2) return;
      d.moved = true;
      const t = snapEdge(Math.max(0, this.tAt(x)), { magnet: store.project.settings.magnet && !e.shiftKey });
      this.rangeDraft = { start: Math.min(t, d.other), end: Math.max(t, d.other), others: d.others, edgeAt: t };
      this.requestDraw();
      return;
    }
    if (d.type === 'loopDraw') {
      if (Math.abs(x - d.x0) < 3) return;
      const magnet = store.project.settings.magnet && !e.shiftKey; // Shift: free
      const a = snapEdge(d.t0, { magnet });
      const b = snapEdge(Math.max(0, this.tAt(x)), { magnet });
      if (!d.moved) { d.moved = true; actions.checkpoint('Set loop'); }
      setLoop({ start: Math.min(a, b), end: Math.max(a, b), on: true }, { undo: null });
      return;
    }
    if (d.type === 'pan') {
      this.scrollX -= (x - d.lastX) / this.pxPerSec;
      this.scrollY -= y - d.lastY;
      d.lastX = x;
      d.lastY = y;
      this.requestDraw();
      return;
    }
    if (d.type === 'marquee') {
      d.x1 = x;
      d.y1 = y;
      if (!d.active && Math.hypot(x - d.x0, y - d.y0) < 3) return;
      d.active = true;
      this.applyMarquee(d);
      this.requestDraw();
      return;
    }

    // Move / resize / fade: ignore tiny wobbles so a click doesn't nudge anything.
    if (!d.moved) {
      if (Math.abs(x - d.x0) < 3 && Math.abs(y - d.y0) < 3) return;
      d.moved = true;
      // Alt + drag (like Premiere): duplicate. Copies stay where the hits were, and the
      // hits you're dragging are the new ones.
      d.duplicating = d.type === 'move' && e.altKey;
      const labels = { move: d.duplicating ? 'Duplicate hits' : 'Move hits', resize: 'Change length', resizeStart: 'Change start', fadeIn: 'Change fade in', fadeOut: 'Change fade out', fadeBoth: 'Change fades' };
      actions.checkpoint(labels[d.type]);
      if (d.duplicating) actions.copyHitsInPlace([...d.orig.keys()]);
    }

    const p = store.project;
    const fps = this.fps;
    const a = d.orig.get(d.anchor.id);
    if (d.type === 'move') {
      let target = a.time + (x - d.x0) / this.pxPerSec;
      // Sync guides: close to where another hit starts? Stick to it (whichever dragged hit
      // is closest). Otherwise always land on a frame (with the magnet: the frame nearest
      // the marker).
      const raw = target - a.time;
      // Holding Ctrl: one direction only, whichever way you've dragged further (checked
      // all the way through the drag): sideways, the hits keep their layers (only their
      // time changes); up / down, they keep their time, so they can't slip.
      const ctrl = e.ctrlKey || e.metaKey;
      const axis = !ctrl ? null : Math.abs(x - d.x0) > Math.abs(y - d.y0) ? 'time' : 'layers';
      const shift = axis === 'layers' ? null : this.syncShift(e, d, [...d.orig.values()].map((o) => (o.time + raw) * fps));
      if (shift !== null) target = snapToFrame(target + shift / fps, fps);
      else target = snapToFrame(this.magnetOn(e) ? actions.gridSnap(target) : target, fps);
      const dt = axis === 'layers' ? 0 : Math.max(target - a.time, -d.minTime); // never before 0:00
      const rows = this.rows;
      const pointerLane = clamp(this.laneAt(Math.max(y, LANES_TOP), { near: true }), 0, rows.length - 1);
      let dl = axis === 'time' ? 0 : clamp(pointerLane - d.startLane, -d.minLane, rows.length - 1 - d.maxLane);
      // Never onto a locked layer or a folded group: stay on the last layers that were allowed.
      const blocked = (o) => o.laneIndex !== undefined && (!isLayerRow(rows[o.laneIndex + dl]) || rows[o.laneIndex + dl].locked);
      if ([...d.orig.values()].some(blocked)) dl = d.lastDl ?? 0;
      d.lastDl = dl;
      for (const h of p.hits) {
        const o = d.orig.get(h.id);
        if (!o) continue;
        h.time = snapToFrame(o.time + dt, fps);
        h.layer = o.laneIndex === undefined ? o.layer : rows[o.laneIndex + dl].id;
        // On another layer it keeps its length and fades; back on its own layer, as it was.
        if (h.layer === o.layer) {
          for (const key of ['length', 'fadeIn', 'fadeOut']) {
            if (o.own[key] == null) delete h[key];
            else h[key] = o.own[key];
          }
        } else {
          carryLook(h, o.look, store.layer(h.layer));
        }
      }
    } else if (d.type === 'fadeBoth') {
      // The bar under a ◢◣ pyramid: slide the peak. The fade in gets longer by exactly
      // what the fade out loses (or the other way), on every selected hit, so the two
      // keep meeting. (From what you see, if a hit's fades were squeezed.)
      const seen = (o) => fadeFrames(o.length, o.fadeIn, o.fadeOut).map(Math.round);
      const [ai, ao] = seen(a);
      const start = Math.round(a.time * fps);
      let raw = ((x - d.x0) / this.pxPerSec) * fps;
      // The magnet: the peak (full brightness) lands on the frame of the nearest beat marker.
      if (this.magnetOn(e)) raw = Math.round(actions.gridSnap((start + ai + raw) / fps) * fps) - start - ai;
      const df = Math.round(clamp(raw, -ai, ao));
      d.fadePoint = start + ai + df; // (its beat marker lights up: drawSyncMarkerGlow)
      for (const h of p.hits) {
        const o = d.orig.get(h.id);
        if (!o) continue;
        const [fi, fo] = seen(o);
        const k = clamp(df, -fi, fo);
        h.fadeIn = fi + k;
        h.fadeOut = fo - k;
      }
    } else if (d.cross) {
      // A fade handle that's half of a crossfade between two linked hits: it moves that
      // edge of the crossfade, and the other hit follows (the fades are then worked out
      // from the new overlap, below). Always at least 1 frame of crossfade.
      //  ◣ on the earlier hit = where the crossfade starts = where the later hit starts
      //    (its end stays put, so it gets longer / shorter).
      //  ◢ on the later hit = where the crossfade ends = where the earlier hit ends.
      const c = d.cross;
      const df = Math.round(((x - d.x0) / this.pxPerSec) * fps);
      const A = p.hits.find((h) => h.id === c.a);
      const B = p.hits.find((h) => h.id === c.b);
      if (A && B && c.side === 'out') {
        const s = clamp(c.bStart + df, Math.max(c.aStart, c.bPrevEnd), Math.min(c.aEnd, c.bEnd) - 1);
        B.time = s / fps;
        B.length = c.bEnd - s;
      } else if (A && B) {
        const e2 = clamp(c.aEnd + df, Math.max(c.bStart, c.aStart) + 1, Math.min(c.bEnd, c.aNextStart));
        A.length = e2 - c.aStart;
      }
    } else if (d.type === 'fadeIn' || d.type === 'fadeOut') {
      // Drag a fade handle: the dragged hit's fade follows the mouse (in whole frames),
      // and every other selected hit's fade changes by the same amount. A fade stops
      // where the hit's other fade begins, so the two never overlap and the other one
      // never moves (if they added up to more than the hit, both would be squeezed).
      // (If a hit's fades add up to more than the hit, they're drawn squeezed to fit:
      // the drag starts from what you see, and the other fade keeps its shown length.)
      const other = d.type === 'fadeIn' ? 'fadeOut' : 'fadeIn';
      const seen = (o) => {
        const [fi, fo] = fadeFrames(o.length, o.fadeIn, o.fadeOut).map(Math.round);
        return { fadeIn: fi, fadeOut: fo };
      };
      const sa = seen(a);
      const room = (v) => Math.max(0, a.length - v[other]);
      const dx = ((x - d.x0) / this.pxPerSec) * fps;
      let want = d.type === 'fadeIn' ? sa.fadeIn + dx : sa.fadeOut - dx;
      // The magnet, like moving a hit: the point the handle moves (where the fade in ends
      // = full brightness, or where the fade out begins) lands on the frame of the nearest
      // beat marker. Shift: freely, frame by frame.
      const start = Math.round(a.time * fps);
      const pointAt = (v) => (d.type === 'fadeIn' ? start + v : start + a.length - v);
      if (this.magnetOn(e)) {
        const snapped = Math.round(actions.gridSnap(pointAt(want) / fps) * fps);
        want = d.type === 'fadeIn' ? snapped - start : start + a.length - snapped;
      }
      const df = Math.round(clamp(want, 0, room(sa))) - sa[d.type];
      d.fadePoint = pointAt(sa[d.type] + df); // (its beat marker lights up: drawSyncMarkerGlow)
      for (const h of p.hits) {
        const o = d.orig.get(h.id);
        if (!o) continue;
        const so = seen(o);
        h[d.type] = clamp(so[d.type] + df, 0, Math.max(0, o.length - so[other]));
        if (o.fadeIn + o.fadeOut > o.length) h[other] = so[other]; // no longer squeezed
      }
    } else if (d.type === 'resizeStart') {
      // Drag a hit's START (its left edge): it starts earlier or later and its end stays
      // put, so it gets longer or shorter. With the magnet on, the start snaps to a
      // marker. It can't go back past where the previous hit on its layer ends (hits
      // never overlap), or before 0:00, and it's always at least 1 frame long.
      let startT = a.time + (x - d.x0) / this.pxPerSec;
      // Sync guides: stick to another hit's start or end; else the magnet.
      const move = (startT - a.time) * fps;
      const shift = this.syncShift(e, d, [...d.orig.values()].map((o) => o.time * fps + move), { ends: true });
      if (shift !== null) startT += shift / fps;
      else if (this.magnetOn(e)) startT = actions.gridSnap(startT);
      const df = Math.round(startT * fps) - Math.round(a.time * fps);
      for (const h of p.hits) {
        const o = d.orig.get(h.id);
        if (!o) continue;
        const s0 = Math.round(o.time * fps);
        const end = s0 + o.length;
        const s1 = clamp(s0 + df, Math.max(0, o.prevEnd), end - 1);
        h.time = s1 / fps;
        h.length = end - s1;
        if (h.link != null) { // (its fades as they were, then the crossfades below)
          h.fadeIn = o.fadeIn;
          h.fadeOut = o.fadeOut;
        } else followFade(h, o);
      }
    } else {
      // Resize: with the magnet on, the dragged hit's END snaps to a marker. A hit can't
      // be stretched past the start of the next hit on its layer (hits never overlap).
      let endT = a.time + a.length / fps + (x - d.x0) / this.pxPerSec;
      // Sync guides: stick to another hit's start or end; else the magnet.
      const move = (x - d.x0) / this.pxPerSec * fps;
      const shift = this.syncShift(e, d, [...d.orig.values()].map((o) => o.time * fps + o.length + move), { ends: true });
      if (shift !== null) endT += shift / fps;
      else if (this.magnetOn(e)) endT = actions.gridSnap(endT);
      const df = Math.round((endT - a.time) * fps) - a.length;
      for (const h of p.hits) {
        const o = d.orig.get(h.id);
        if (!o) continue;
        h.length = clamp(o.length + df, 1, o.gap);
        if (h.link != null) { // (its fades as they were, then the crossfades below)
          h.fadeIn = o.fadeIn;
          h.fadeOut = o.fadeOut;
        } else followFade(h, o);
      }
    }
    // Linked hits: back to their own fades, then every crossfade from where things are now.
    if (d.linkOrig.size || d.cross) {
      for (const h of p.hits) {
        const o = d.linkOrig.get(h.id);
        if (o) Object.assign(h, o);
      }
      syncLinks(p);
    }
    store.hitsVersion++;
    this.requestDraw();
  }

  onPointerUp(e) {
    const d = this.drag;
    this.drag = null;
    this.syncGuide = null;
    if (!d) return;
    // Q+click (no drag) on an empty spot in a lane: a hit on the nearest beat marker.
    if (d.type === 'marquee' && !d.active && d.quickKey && e?.type === 'pointerup') {
      this.mouse = this.pos(e);
      this.placeHitOnMarker();
    }
    if (d.type === 'headerResize') this.setHeaderWidth(HEADER_W); // (remember it)
    if (d.type === 'switchPaint' || d.type === 'stemPaint') actions.endLive(); // (one undo step)
    // Let go of a right-drag across the top: that's the time selection now (no menu).
    if (d.type === 'rangeDraw' || d.type === 'rangeEdge') {
      if (d.moved && this.rangeDraft) {
        setRanges([...this.rangeDraft.others, this.rangeDraft]);
        this.skipNextMenu = true; // (the menu event comes right after letting go)
      } else if (d.menuEvent) {
        this.showMenuFor(d.menuEvent); // a plain right-click after all
      }
      this.rangeDraft = null;
    }
    // A plain click on a section (no drag): jump to its start.
    if (d.type === 'sectionBody' && !d.moved) this.onSeek(d.orig.start);
    // Let go of an Alt+dragged section: the copy lands there (taking the space it covers).
    if (d.duplicating && this.sectionGhost) {
      actions.checkpoint('Duplicate section');
      placeSectionCopy(d.id, this.sectionGhost.start);
      this.sectionGhost = null;
    }
    // Let go of dragged layers / a group: they move there.
    if (d.type === 'stemReorder' && d.moved && d.gap != null) moveStemTo(d.id, d.gap); // a stem
    if (d.type === 'reorder' && d.moved && d.gap != null) {
      if (d.groupId != null) actions.moveGroupTo(d.groupId, this.orderRows(), d.gap);
      else actions.moveLayersTo(d.ids, this.orderRows(), d.gap);
    }
    // A loop drag only reaches the speakers once you let go (see app.js).
    if (d.type === 'loopEdge' || d.type === 'loopDraw') changed('settings');
    const editsHits = ['move', 'resize', 'resizeStart', 'fadeIn', 'fadeOut', 'fadeBoth'].includes(d.type);
    if (editsHits && d.moved) {
      // A solid whose end you dragged: you chose its length, so it's a normal hit now
      // (it no longer follows the end of the song).
      if (d.type === 'resize') for (const h of store.project.hits) if (d.orig.has(h.id)) delete h.solid;
      // Dropped hits onto the same frame as others on a layer? The dropped ones win.
      if (d.type === 'move') actions.removeStackedHits(new Set(d.orig.keys()));
      actions.sortHits();
      changed('hits');
    } else if (editsHits && d.unselectOnClick) {
      // Shift/Ctrl-click (no drag) on a selected hit → unselect it.
      store.selection.delete(d.anchor.id);
      store.emit('selection');
    } else if (editsHits && d.wasOnlyOneOfMany) {
      // Plain click on one hit of a bigger selection → select just that one.
      store.selection.clear();
      store.selection.add(d.anchor.id);
      store.emit('selection');
    }
    this.requestDraw();
  }

  // For dragging a crossfade's edge: where both hits are, and how far the edge can go
  // (the other hits on their layers are in the way). All in frames.
  crossfadeRoom(c, side) {
    const p = store.project;
    const fps = this.fps;
    const f = (t) => Math.round(t * fps);
    const aStart = f(c.a.time);
    const aEnd = aStart + hitLength(c.a, store.layer(c.a.layer));
    const bStart = f(c.b.time);
    const bEnd = bStart + hitLength(c.b, store.layer(c.b.layer));
    // The later hit can't start before the hit before it on its layer ends…
    let bPrevEnd = 0;
    for (const h of p.hits) {
      if (h.layer !== c.b.layer || h.id === c.b.id || h.time >= c.b.time) continue;
      bPrevEnd = Math.max(bPrevEnd, f(h.time) + hitLength(h, store.layer(h.layer)));
    }
    // …and the earlier hit can't end after the next hit on its layer starts.
    let aNextStart = Infinity;
    for (const h of p.hits) {
      if (h.layer !== c.a.layer || h.id === c.a.id || h.time <= c.a.time) continue;
      aNextStart = Math.min(aNextStart, f(h.time));
    }
    return { side, a: c.a.id, b: c.b.id, aStart, aEnd, bStart, bEnd, bPrevEnd, aNextStart };
  }

  applyMarquee(d) {
    const rows = this.rows;
    const tA = this.tAt(Math.min(d.x0, d.x1));
    const tB = this.tAt(Math.max(d.x0, d.x1));
    const la = Math.max(0, this.laneAt(Math.max(Math.min(d.y0, d.y1), LANES_TOP), { near: true }));
    const lb = Math.min(rows.length - 1, this.laneAt(Math.max(d.y0, d.y1), { near: true }));
    const sel = store.selection;
    sel.clear();
    for (const id of d.base) sel.add(id);
    const lanes = getLanes();
    for (let i = la; i <= lb; i++) {
      // A folded group's lane: all of its layers.
      for (const layer of rows[i].isGroup ? rows[i].members : [rows[i]]) {
        const lane = lanes.get(layer.id);
        if (!lane || layer.locked) continue;
        for (let k = Math.max(0, lowerIndex(lane.times, tA - lane.maxLen)); k < lane.hits.length && lane.times[k] <= tB; k++) {
          const h = lane.hits[k];
          if (h.time + lane.lens[k] / this.fps >= tA) sel.add(h.id);
        }
      }
    }
    store.emit('selection');
  }

  onDoubleClick(e) {
    const { x, y } = this.pos(e);
    if (this.onHeaderEdge(x, y)) {
      this.setHeaderWidth(HEADER_W_DEFAULT);
      return;
    }
    // Sections strip: double-click a section to rename it, or an empty spot to add one.
    // Either way app.js shows the list of names (Verse, Chorus… or your own).
    if (y < STRIP_H && x >= HEADER_W) {
      const on = sectionHitAt(this, GEO, x, y);
      this.onNameSection?.({ section: on ? on.span.section : null, time: Math.max(0, this.tAt(x)), clientX: e.clientX, clientY: e.clientY });
      return;
    }
    // Double-click a stem's name: rename it.
    const stem = x < HEADER_W ? this.stemAt(y) : null;
    if (stem) {
      const sy = STEMS_Y + store.project.stems.indexOf(stem) * STEM_H;
      if (!this.inRect(x, y, this.muteRect(sy, STEM_H)) && !this.inRect(x, y, this.soloRect(sy, STEM_H))) this.startStemRename(stem.id);
      return;
    }
    // Double-click a lane header: rename that layer.
    if (x < HEADER_W) {
      const row = this.laneAt(y);
      const r = this.rows[row];
      if (!r || this.switchAt(x, y) || x < COLOR_HIT || this.inRect(x, y, this.numberRect(this.laneY(row)))) return;
      if (r.isGroup || r.isGroupHead) this.startGroupRename(r.group.id);
      else if (isLayerRow(r) && !this.inRect(x, y, this.pictureRect(this.laneY(row)))) this.startRename(row);
      return;
    }
    // Double-click an empty spot in a lane: add a hit there.
    if (y < LANES_TOP || this.hitAt(x, y)) return;
    const layer = this.rows[this.laneAt(y)];
    if (!isLayerRow(layer) || layer.locked) return;
    // Near where another hit starts (sync guides): right there. Else on a frame (with the
    // magnet: on the nearest marker).
    const near = this.guidesOn(e)
      ? nearestEdge(edgeFrames(getLanes(), new Set(), this.fps), this.tAt(x) * this.fps, (SYNC_PX / this.pxPerSec) * this.fps)
      : null;
    const hit = near !== null
      ? actions.addHit(layer.id, near / this.fps, { snap: false })
      : actions.addHit(layer.id, Math.max(0, this.tAt(x)), { snap: this.magnetOn(e) }); // lands on a frame
    if (hit) {
      store.selection.clear();
      store.selection.add(hit.id);
      store.emit('selection');
    }
  }

  // The time selection's start or end under the mouse (within a few pixels), anywhere
  // above the layers: { index, edge: 'start' | 'end' } or null. The nearest one wins.
  rangeEdgeAt(x, y) {
    if (x < HEADER_W || y < 0 || y >= LANES_TOP) return null;
    let best = null;
    let bestDist = RANGE_EDGE_PX + 0.5;
    getRanges().forEach((r, index) => {
      for (const edge of ['start', 'end']) {
        const dist = Math.abs(x - this.xAt(r[edge]));
        if (dist < bestDist) {
          bestDist = dist;
          best = { index, edge };
        }
      }
    });
    return best;
  }

  // ---------- Ctrl + pointing at a name: the Viewer shows just that layer ----------

  // ctrl: is Ctrl held? With the mouse over a layer's name, the Viewer shows only that
  // light pass, at full brightness (over a group's title: all its layers). Let go of
  // Ctrl, or move off the names, and it's back to normal. (store.viewerPeek, read by
  // viewerPanel.js; not while dragging.)
  updatePeek(ctrl) {
    const m = this.mouse;
    let peek = null;
    if (ctrl && m && !this.drag && m.x < HEADER_W && m.y >= LANES_TOP) {
      const row = this.rows[this.laneAt(m.y)];
      if (isLayerRow(row)) peek = { ids: [row.id], name: row.name };
      else if (row?.members?.length) peek = { ids: row.members.map((l) => l.id), name: row.group?.name || 'Group' };
    }
    const now = store.viewerPeek ? store.viewerPeek.ids.join(',') : '';
    if ((peek ? peek.ids.join(',') : '') === now) return;
    store.viewerPeek = peek;
    store.emit('peek');
  }

  // ---------- Q+click: a hit on the nearest beat marker ----------

  // Where a Q+click (hold Q, click) would put a hit: the layer whose lane is under the mouse, and the
  // frame of the beat marker nearest the mouse (`marker` is that marker's exact time;
  // frame null when there are no markers). null when the mouse isn't over an empty spot
  // in a layer's lane (a click on a hit selects it as usual), or the
  // layer is locked.
  placeSpot() {
    const m = this.mouse;
    if (!m || m.x < HEADER_W || m.x > this.w || m.y < LANES_TOP || m.y > this.h) return null;
    const layer = this.rows[this.laneAt(m.y)];
    if (!isLayerRow(layer) || layer.locked || this.hitAt(m.x, m.y)) return null;
    const times = gridFor(store.project).times;
    if (!times.length) return { layer, frame: null };
    const marker = nearest(times, Math.max(0, this.tAt(m.x)));
    // The frame the marker falls in (a hair early beats a hair late), like the magnet.
    return { layer, marker, frame: Math.round(floorToFrame(marker, this.fps) * this.fps) };
  }

  // Q+click on an empty spot in a lane: a hit on the beat marker nearest the mouse,
  // selected. (If that marker already has a hit on this layer, it's just selected.)
  // Returns true if the click was used.
  placeHitOnMarker() {
    if (this.renaming) return false;
    const spot = this.placeSpot();
    if (!spot) return false;
    if (spot.frame === null) {
      status.show('No beat markers', 'info', 2500);
      return true;
    }
    const select = (hit) => {
      store.selection.clear();
      store.selection.add(hit.id);
      store.emit('selection');
    };
    const there = store.project.hits.find((h) => h.layer === spot.layer.id && Math.round(h.time * this.fps) === spot.frame);
    if (there) {
      select(there);
      status.show('A hit is already on that marker', 'info', 2500);
      return true;
    }
    const hit = actions.addHit(spot.layer.id, spot.frame / this.fps, { snap: false });
    if (hit) select(hit);
    return true;
  }

  // Renaming a layer from its lane header. You can't type into canvas pixels, so a
  // real text box is laid over the name, and removed again on Enter, Escape or a
  // click elsewhere.
  startRename(row) {
    const layer = this.rows[row];
    if (!isLayerRow(layer)) return;
    const ind = layer.group != null ? INDENT : 0;
    this.renaming?.finish();
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'lane-rename';
    input.value = layer.name;
    input.defaultValue = layer.name; // Escape puts this back (see keyboard.js)
    input.spellcheck = false;
    const film = layer.animation ? FILM_W : 0;
    input.style.left = `${NAME_X - 5 + ind + film}px`;
    input.style.top = `${this.laneY(row) + (LANE_H - 24) / 2}px`;
    input.style.width = `${NAME_W + 10 - ind - film}px`;
    const finish = () => {
      if (!this.renaming) return;
      this.renaming = null;
      input.remove();
      const name = input.value.trim();
      if (name && name !== layer.name) actions.updateLayer(layer.id, { name }, 'Rename layer');
      this.requestDraw();
    };
    this.renaming = { layerId: layer.id, finish };
    input.addEventListener('blur', finish);
    this.canvas.parentElement.appendChild(input);
    input.focus();
    input.select();
    this.requestDraw();
  }

  // Select layers in the layer names. Plain click: just these. Ctrl: add / remove them.
  // Shift: everything from the last one clicked to this one.
  pickLayers(ids, e) {
    const pick = store.layerSelection;
    const layerRows = this.rows.filter(isLayerRow);
    if (e.shiftKey && this.layerAnchor != null && ids.length === 1) {
      const a = layerRows.findIndex((l) => l.id === this.layerAnchor);
      const b = layerRows.findIndex((l) => l.id === ids[0]);
      if (a >= 0 && b >= 0) {
        if (!(e.ctrlKey || e.metaKey)) pick.clear();
        for (let i = Math.min(a, b); i <= Math.max(a, b); i++) pick.add(layerRows[i].id);
      }
    } else if (e.ctrlKey || e.metaKey) {
      const allIn = ids.every((id) => pick.has(id));
      for (const id of ids) {
        if (allIn) pick.delete(id);
        else pick.add(id);
      }
      this.layerAnchor = ids[ids.length - 1];
    } else {
      pick.clear();
      for (const id of ids) pick.add(id);
      this.layerAnchor = ids[ids.length - 1];
    }
    store.activeLayerId = ids[ids.length - 1];
    store.pickedLast = 'layers'; // (Ctrl+Alt+C / V work on what you clicked last)
    store.emit('layerSelection');
  }

  // Rename a group: a text box over its name in its title row.
  startGroupRename(groupId) {
    const i = this.rows.findIndex((r) => (r.isGroup || r.isGroupHead) && r.group.id === groupId);
    const group = store.project.groups.find((gr) => gr.id === groupId);
    if (i < 0 || !group) return;
    this.renaming?.finish();
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'lane-rename';
    input.value = group.name;
    input.defaultValue = group.name; // Escape puts this back (see keyboard.js)
    input.spellcheck = false;
    input.style.left = '27px';
    input.style.top = `${this.laneY(i) + (LANE_H - 24) / 2}px`;
    input.style.width = `${NAME_X + NAME_W - 27}px`;
    const finish = () => {
      if (!this.renaming) return;
      this.renaming = null;
      input.remove();
      const name = input.value.trim();
      if (name && name !== group.name) actions.renameGroup(groupId, name);
      this.requestDraw();
    };
    this.renaming = { groupId, finish };
    input.addEventListener('blur', finish);
    this.canvas.parentElement.appendChild(input);
    input.focus();
    input.select();
    this.requestDraw();
  }

  // The lock button at the right end of the "Sections" header.
  sectionsLockRect() {
    return { x: HEADER_W - 30, y: 1, w: 18, h: STRIP_H - 2 };
  }

  // Lock / unlock the section labels (saved with the project).
  toggleSectionsLock() {
    const locked = !store.project.settings.sectionsLocked;
    actions.updateSettings({ sectionsLocked: locked });
    status.show(locked ? 'Sections locked' : 'Sections unlocked', 'info', 2000);
    this.requestDraw();
  }

  // The stem whose row is at y (or null).
  stemAt(y) {
    const stems = store.project.stems || [];
    const i = Math.floor((y - STEMS_Y) / STEM_H);
    return y >= STEMS_Y && i >= 0 && i < stems.length ? stems[i] : null;
  }

  // Rename a stem: a text box over its name in the stem's row (like renaming a layer).
  startStemRename(id) {
    const stems = store.project.stems || [];
    const i = stems.findIndex((s) => s.id === id);
    if (i < 0) return;
    const stem = stems[i];
    this.renaming?.finish();
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'lane-rename';
    input.value = stem.name;
    input.defaultValue = stem.name; // Escape puts this back (see keyboard.js)
    input.spellcheck = false;
    input.style.left = '9px';
    input.style.top = `${STEMS_Y + i * STEM_H + (STEM_H - 24) / 2}px`;
    input.style.width = `${HEADER_W - 80}px`;
    const finish = () => {
      if (!this.renaming) return;
      this.renaming = null;
      input.remove();
      renameStem(id, input.value);
      this.requestDraw();
    };
    this.renaming = { stemId: id, finish };
    input.addEventListener('blur', finish);
    this.canvas.parentElement.appendChild(input);
    input.focus();
    input.select();
    this.requestDraw();
  }

  // Rename a section: a text box over its band in the strip (like renaming a layer).
  startSectionRename(id) {
    const section = store.project.sections.find((s) => s.id === id);
    if (!section) return;
    this.renaming?.finish();
    // Make sure its start is on screen.
    if (this.xAt(section.start) < HEADER_W || this.xAt(section.start) > this.w - 60) {
      this.scrollX = Math.max(0, section.start - 20 / this.pxPerSec);
      this.clampScroll();
    }
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'lane-rename section-rename';
    input.value = section.name;
    input.defaultValue = section.name;
    input.spellcheck = false;
    input.style.left = `${Math.max(HEADER_W, this.xAt(section.start)) + 2}px`;
    input.style.top = '0px';
    input.style.width = '150px';
    const finish = () => {
      if (!this.renaming) return;
      this.renaming = null;
      input.remove();
      const name = input.value.trim();
      if (name && name !== section.name) renameSection(id, name);
      this.requestDraw();
    };
    this.renaming = { sectionId: id, finish };
    input.addEventListener('blur', finish);
    this.canvas.parentElement.appendChild(input);
    input.focus();
    input.select();
    this.requestDraw();
  }

  onWheel(e) {
    e.preventDefault();
    this.renaming?.finish();
    const { x, y } = this.pos(e);
    // Ctrl (or Alt) + wheel over the layer names: every lane taller / shorter.
    if ((e.ctrlKey || e.metaKey || e.altKey) && x < HEADER_W) {
      this.setLaneHeight(LANE_H * Math.exp(-e.deltaY * 0.0015), y);
      return;
    }
    // Over the lanes: zoom in time.
    if (e.ctrlKey || e.metaKey || e.altKey) {
      this.zoomAt(Math.exp(-e.deltaY * 0.002), Math.max(x, HEADER_W));
      return;
    }
    if (e.shiftKey || x < HEADER_W) {
      // (Windows turns Shift+wheel into a sideways scroll, so accept either.)
      this.scrollY += e.deltaY || e.deltaX;
    } else {
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      this.scrollX += delta / this.pxPerSec;
    }
    this.clampScroll();
    this.requestDraw();
  }

  updateCursor(x, y) {
    // Light up the time selection's start / end under the mouse (right-drag it to move it).
    const edge = this.rangeEdgeAt(x, y);
    if (JSON.stringify(edge) !== JSON.stringify(this.rangeEdgeHover)) {
      this.rangeEdgeHover = edge;
      this.requestDraw();
    }
    // Light up the section (or its end) under the mouse.
    const on = y < STRIP_H && !store.project.settings.sectionsLocked ? sectionHitAt(this, GEO, x, y) : null;
    const hover = on ? { id: on.span.section.id, kind: on.kind === 'both' ? 'end' : on.kind } : null;
    if (JSON.stringify(hover) !== JSON.stringify(this.sectionHover)) {
      this.sectionHover = hover;
      this.requestDraw();
    }
    // The L number under the mouse lights up (drag it to move the layer / group).
    const gripRow = x < HEADER_W && y >= LANES_TOP ? this.rows[this.laneAt(y)] : null;
    const grip = gripRow && this.inRect(x, y, this.numberRect(this.laneY(this.laneAt(y)))) ? gripRow.id : null;
    const onColorBar = gripRow && x < COLOR_HIT;
    const onBlend = Boolean(gripRow) && this.inRect(x, y, this.blendRect(this.laneY(this.laneAt(y))));
    if (grip !== this.hoverGrip) {
      this.hoverGrip = grip;
      this.requestDraw();
    }
    const headRow = x < HEADER_W && y >= LANES_TOP ? this.rows[this.laneAt(y)] : null;
    const headY = headRow ? this.laneY(this.laneAt(y)) : 0;
    const onPicture = headRow && isLayerRow(headRow) && this.inRect(x, y, this.pictureRect(headY));
    const pictureTip = () => {
      if (headRow.video) {
        const v = headRow.video;
        const info = proxyInfo(v.path);
        const proxy = info?.error ? `\n${info.error}`
          : info?.making ? `\nCreating proxy… ${info.making.percent}%`
            : info?.manifest?.tiers?.low?.file ? '' : '\nProxy not ready';
        const warn = mismatchText(v, rateFor(store.project.settings.fps).exact);
        return `${v.path}\n${v.width}×${v.height} · ${fpsText(videoFps(v))} fps · ${v.frames} frames${v.loop ? ' · loops' : ''}${v.start ? ` · starts at frame ${v.start}` : ''}${proxy}${warn ? `\n⚠ ${warn}` : ''}`;
      }
      const path = headRow.viewerImage;
      const state = path ? viewerImageState(path) : 'none';
      if (!path && headRow.placeholder) return 'Placeholder';
      if (!path) return 'No media. Click to add.';
      return `${path}${state === 'missing' ? '\nFile not found' : ''}`;
    };
    let cursor = 'default';
    const sw = this.switchAt(x, y);
    const solidLine = this.solidLineAt(y);
    let tip = solidLine ? (solidLine.kind === 'main'
      ? 'Black Solid (V1). Added on export.'
      : 'Black Solid. Added on export.')
      : sw === 'hidden' ? 'Toggle visibility'
      : sw === 'solo' ? 'Solo. Ctrl+click to solo only this layer.'
        : sw === 'locked' ? 'Lock'
        : sw === 'fx' ? fxTip(headRow)
          : this.onLightBox(x, y) ? 'Layer level'
          : grip ? (gripRow.members ? 'Video tracks. Drag to reorder.' : 'Video track. Drag to reorder.')
          : onColorBar ? 'Label color'
          : onBlend ? `Blend mode: ${blendOf(gripRow.members ? gripRow.group : gripRow).label}`
          : onPicture ? pictureTip()
          : headRow?.isGroupHead || headRow?.isGroup ? 'Group'
          : this.inRect(x, y, this.sectionsLockRect()) ? (store.project.settings.sectionsLocked ? 'Unlock sections' : 'Lock sections')
            : x < HEADER_W && y >= CLICK_Y && y < SONG_Y && !this.inRect(x, y, this.muteRect(CLICK_Y, CLICK_H)) ? 'Beat markers'
            : x < HEADER_W && y >= LANES_TOP ? ''
              : x < HEADER_W && this.stemAt(y) && !this.inRect(x, y, this.muteRect(STEMS_Y + store.project.stems.indexOf(this.stemAt(y)) * STEM_H, STEM_H)) && !this.inRect(x, y, this.soloRect(STEMS_Y + store.project.stems.indexOf(this.stemAt(y)) * STEM_H, STEM_H))
                ? 'Stem' : '';
    if (!tip && x >= HEADER_W && y >= LANES_TOP && !this.drag) {
      const over = this.hitAt(x, y);
      const n = over ? actions.linkedTo(over.hit).length : 0;
      if (n) tip = `Linked to ${n} other hit${n === 1 ? '' : 's'}`;
      // A hit with clip effects: what they are.
      if (!tip && over && hasChangedEffects(over.hit.effects)) {
        const fx = over.hit.effects;
        tip = over.layer.fxOff ? 'Clip effects (bypassed)'
          : hasActiveEffects(fx) ? `Clip effects: ${effectsSummary(fx)}`
            : 'Clip effects (off)';
      }
      // Over the part of a hit where its layer's video has already ended?
      const end = over ? this.videoEndFrames(over.layer) : Infinity;
      if (!tip && end !== Infinity) {
        const f = Math.floor(this.tAt(x) * this.fps);
        const hf = Math.round(over.hit.time * this.fps);
        if (over.layer.animation ? f - hf >= end : f >= end) {
          tip = 'Past the end of the video';
        }
      }
    }
    // Over a discrepancy checker ghost: what's off.
    const ghost = !this.drag ? this.compareGhostAt(x, y) : null;
    if (ghost) {
      const kinds = pluralName(this.compareResult().kind).toLowerCase();
      const look = `${ghost.length} frames, fade in ${ghost.fadeIn}, fade out ${ghost.fadeOut}`;
      tip = ghost.why === 'missing'
        ? `Missing: most ${kinds} have a hit here (${look})`
        : `Differs from most ${kinds}: ${look}${ghost.want.endsWith('|1') ? ', disabled' : ''}${ghost.fx === 'with' ? ', different clip effects' : ghost.fx === 'without' ? ', no clip effects' : ''}`;
    }
    if (this.canvas.title !== tip) this.canvas.title = tip;
    if (sw) cursor = 'pointer';
    else if (x < HEADER_W) {
      const stemRows = (store.project.stems || []).map((_, i) => STEMS_Y + i * STEM_H);
      const onMute = this.inRect(x, y, this.muteRect(CLICK_Y, CLICK_H)) || this.inRect(x, y, this.muteRect(SONG_Y, SONG_H))
        || stemRows.some((ry) => this.inRect(x, y, this.muteRect(ry, STEM_H)) || this.inRect(x, y, this.soloRect(ry, STEM_H)))
        || (stemRows.length > 0 && this.inRect(x, y, this.soloRect(SONG_Y, SONG_H)));
      const onLane = this.laneAt(y) >= 0 && this.laneAt(y) < this.rows.length;
      if (onMute || onLane || this.inRect(x, y, this.sectionsLockRect())) cursor = 'pointer';
      if (grip) cursor = this.drag?.type === 'reorder' ? 'grabbing' : 'grab';
      // A stem's name: drag it to move the stem.
      if (!onMute && this.stemAt(y) && store.project.stems.length > 1) cursor = this.drag?.type === 'stemReorder' ? 'grabbing' : 'grab';
    } else if (y < STRIP_H) {
      const on = store.project.settings.sectionsLocked ? null : sectionHitAt(this, GEO, x, y);
      cursor = on && on.kind !== 'body' ? 'ew-resize' : on ? 'grab' : 'col-resize';
    } else if (loopEdgeAt(this, GEO, x, y)) {
      cursor = 'ew-resize';
    } else if (y < LANES_TOP) {
      cursor = 'col-resize';
    } else if (this.grabbableFadeArrow(x, y)) {
      cursor = 'pointer'; // a fade handle: a hand (the hit's ends are ↔), so you can tell which you'll grab
    } else {
      const found = this.hitAt(x, y);
      if (found) cursor = found.nearEnd || found.nearStart ? 'ew-resize' : 'grab';
    }
    if (this.onHeaderEdge(x, y)) {
      cursor = 'col-resize';
      const edgeTip = 'Drag to resize. Double-click to reset.';
      if (this.canvas.title !== edgeTip) this.canvas.title = edgeTip;
    }
    if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
  }
}

// A tiny padlock, 7 px wide, top-left at (x, y). outline = just its outline (unlocked look).
// A tiny film strip (an un-synced layer's mark, before its name), centered on cy.
const FILM_W = 17;
function drawFilmIcon(g, x, cy, color) {
  const w = 12;
  const h = 10;
  const y = Math.round(cy - h / 2);
  g.strokeStyle = color;
  g.lineWidth = 1.2;
  g.strokeRect(x + 0.5, y + 0.5, w, h);
  g.fillStyle = color;
  for (let i = 0; i < 3; i++) {
    g.fillRect(x + 2 + i * 3.5, y + 1.5, 1.6, 1.6);
    g.fillRect(x + 2 + i * 3.5, y + h - 2, 1.6, 1.6);
  }
  g.lineWidth = 1;
}

// The fx switch's look for some layers: 'on' (effects showing), 'off' (switched off),
// or 'none' (no effects yet).
// Counts the layer's own effects and its hits' clip effects; its fx switch (fxOff)
// turns both off.
function fxState(layers) {
  const withFx = layers.filter((l) => hasChangedEffects(l.effects) || clipFxHitsOf(l).length);
  if (!withFx.length) return 'none';
  return withFx.some((l) => !l.fxOff && (hasActiveEffects(l.effects) || clipFxHitsOf(l).some((h) => hasActiveEffects(h.effects)))) ? 'on' : 'off';
}

// A layer's hits that have clip effects (switched on or off).
function clipFxHitsOf(layer) {
  return getLanes().get(layer.id)?.hits.filter((h) => hasChangedEffects(h.effects)) || [];
}

// The small "fx" tag on a hit with clip effects, top-left at (x, y): a dark pill with
// "fx" in green (showing) or grey and struck through (switched off), like the layer's
// fx switch.
function drawFxTag(g, x, y, on) {
  const w = 15;
  const h = 11;
  g.fillStyle = 'rgba(12,12,12,0.78)';
  g.beginPath();
  g.roundRect(x, y, w, h, 3);
  g.fill();
  g.font = `italic 600 9px ${SANS}`;
  g.textAlign = 'center';
  g.fillStyle = on ? C.accent : '#6a6a6a';
  g.fillText('fx', x + w / 2, y + h - 2.5);
  g.textAlign = 'left';
  if (!on) {
    g.strokeStyle = '#6a6a6a';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x + 3, y + h - 2);
    g.lineTo(x + w - 3, y + 2);
    g.stroke();
  }
}

// What the fx switch says when you point at it.
function fxTip(row) {
  const layers = row?.members || (row ? [row] : []);
  const state = fxState(layers);
  if (state === 'none') return 'Effects';
  const one = layers.length === 1 ? layers[0] : null;
  const clips = layers.reduce((n, l) => n + clipFxHitsOf(l).length, 0);
  const own = one && hasActiveEffects(one.effects) ? effectsSummary(one.effects) : '';
  const clipText = clips ? `${clips === 1 ? '1 hit has' : `${clips} hits have`} clip effects` : '';
  const what = one && state === 'on' ? `: ${[own, clipText].filter(Boolean).join('; ')}` : '';
  return state === 'on'
    ? `Effects${what}`
    : 'Effects (bypassed)';
}

// A small chain link (two linked rings) centered on (cx, cy): marks a linked hit. White
// with a thin dark edge, so it shows on any hit; color: drawn in that color instead.
function drawChain(g, cx, cy, color) {
  const path = new Path2D();
  path.roundRect(cx - 5.5, cy - 2.5, 6.5, 5, 2.5);
  path.roundRect(cx - 1, cy - 2.5, 6.5, 5, 2.5);
  g.lineWidth = 2.6;
  g.strokeStyle = 'rgba(0,0,0,0.6)';
  g.stroke(path);
  g.lineWidth = 1.2;
  g.strokeStyle = color || 'rgba(255,255,255,0.92)';
  g.stroke(path);
  g.lineWidth = 1;
}

// Six small dots (two columns of three): "grab here to drag".
function drawGripDots(g, x, cy) {
  g.fillStyle = 'rgba(255,255,255,0.45)';
  for (const dx of [0, 3]) for (const dy of [-4, 0, 4]) g.fillRect(x + dx, cy + dy - 0.5, 1.6, 1.6);
}

function drawLock(g, x, y, color, outline = false) {
  g.strokeStyle = color;
  g.lineWidth = 1.2;
  g.beginPath();
  g.arc(x + 3.5, y + 3.5, 2.2, Math.PI, 0);
  g.stroke();
  if (outline) g.strokeRect(x + 0.5, y + 4, 6, 4.5);
  else {
    g.fillStyle = color;
    g.fillRect(x, y + 3.5, 7, 5);
  }
  g.lineWidth = 1;
}

// A small eye, centered at (cx, cy), about `size` px wide. crossed = with a line through it.
function drawEye(g, cx, cy, size, color, crossed) {
  const w = size * 0.42;
  const h = size * 0.26;
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(cx - w, cy);
  g.quadraticCurveTo(cx, cy - h * 2, cx + w, cy);
  g.quadraticCurveTo(cx, cy + h * 2, cx - w, cy);
  g.stroke();
  g.beginPath();
  g.arc(cx, cy, 1.7, 0, Math.PI * 2);
  g.fill();
  if (crossed) {
    g.beginPath();
    g.moveTo(cx - w, cy + w * 0.8);
    g.lineTo(cx + w, cy - w * 0.8);
    g.stroke();
  }
  g.lineWidth = 1;
}

// Frame 1815 at 30 fps → "1:00" or, with frames, "1:00:15".
function rulerLabel(frame, base, withFrames) {
  const pad = (n) => String(n).padStart(2, '0');
  const secs = Math.floor(frame / base);
  const text = `${Math.floor(secs / 60)}:${pad(secs % 60)}`;
  return withFrames ? `${text}:${pad(frame % base)}` : text;
}

// Shorten text with "…" so it fits in maxWidth pixels.
function fitText(g, text, maxWidth) {
  if (g.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (g.measureText(text.slice(0, mid) + '…').width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo) + '…';
}
