// history.js — Undo / redo.
//
// New concept — snapshots: before every edit we save a copy of the editable parts of the
// project as text. Undo puts the previous copy back; redo goes forward again. It's simple
// and can't get out of sync, and a copy of even thousands of hits is small and fast to make.
//
// What's in a snapshot (what Ctrl+Z can undo):
//   layers (incl. hide / solo / lock), groups, hits, song sections,
//   the beat markers and everything they come from (tempo, click detection, slips),
//   stems (added / removed, M / S, volume), the hit design and the saved
//   hit presets (HITS panel), and these settings: frame rate, sequence size, bottom layer
//   number, marker spacing / bars / bar 1, and the loop's in and out.
// Left out on purpose (like Premiere): selection, zoom and scroll, the magnet, snap taps,
// metronome on / off, loop on / off, and the song / click volume and mute switches.

const audioKey = (project) => `${project.song?.path || ''}|${project.clickTrack?.path || ''}`;

// The settings that undo covers (see above).
const UNDO_SETTINGS = ['fps', 'width', 'height', 'firstTrack', 'grid'];

export class History {
  constructor(limit = 200) {
    this.limit = limit;
    this.undoStack = [];
    this.redoStack = [];
  }

  snapshot(project) {
    const s = project.settings;
    const settings = Object.fromEntries(UNDO_SETTINGS.map((k) => [k, s[k]]));
    settings.loop = { start: s.loop?.start ?? 0, end: s.loop?.end ?? 0 };
    return JSON.stringify({
      layers: project.layers,
      hits: project.hits,
      groups: project.groups,
      sections: project.sections,
      audio: audioKey(project), // which song / click track these beats belong to
      clicks: project.clicks,
      tempo: project.tempo,
      beatSource: project.beatSource,
      beatFit: project.beatFit,
      clickDetect: project.clickDetect,
      hitDesign: project.hitDesign,
      hitPresets: project.hitPresets,
      stems: (project.stems || []).map(({ missing, ...rest }) => rest),
      settings,
    });
  }

  restore(project, data) {
    const d = JSON.parse(data);
    project.layers = d.layers;
    project.hits = d.hits;
    if (d.groups) project.groups = d.groups;
    if (d.sections) project.sections = d.sections;
    // The beats only come back if they belong to the song / click track loaded now (after
    // loading a different song, undoing an older edit mustn't bring back the old beats).
    if (d.audio === audioKey(project)) {
      if (d.clicks) project.clicks = d.clicks;
      if (d.tempo) project.tempo = d.tempo;
      if (d.beatSource) project.beatSource = d.beatSource;
      if ('beatFit' in d) project.beatFit = d.beatFit;
      if (d.clickDetect) project.clickDetect = d.clickDetect;
    }
    if (d.hitDesign) project.hitDesign = d.hitDesign;
    if (d.hitPresets) project.hitPresets = d.hitPresets;
    if (d.stems) project.stems = d.stems;
    if (d.settings) {
      const { loop, ...rest } = d.settings;
      Object.assign(project.settings, rest);
      // The loop's in / out come back; whether it's on stays as it is now.
      if (loop) project.settings.loop = { ...(project.settings.loop || {}), start: loop.start, end: loop.end };
    }
  }

  // Call this BEFORE changing the project. `label` is shown when undoing ("Undid: Move hits").
  checkpoint(project, label) {
    this.undoStack.push({ label, data: this.snapshot(project) });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0; // a new edit makes the old "future" invalid
  }

  // Returns the label of what was undone, or null if there was nothing to undo.
  undo(project) {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.redoStack.push({ label: entry.label, data: this.snapshot(project) });
    this.restore(project, entry.data);
    return entry.label;
  }

  redo(project) {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    this.undoStack.push({ label: entry.label, data: this.snapshot(project) });
    this.restore(project, entry.data);
    return entry.label;
  }

  clear() {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }
}

// Does a settings change include something undo covers? (actions.updateSettings asks.)
export const isUndoableSetting = (key) => UNDO_SETTINGS.includes(key);
