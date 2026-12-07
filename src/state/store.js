// store.js — The app's single "source of truth": the open project plus on-screen state.
//
// New concept — events: when something changes, we call changed('hits') and every
// part of the screen that cares (timeline, panels, viewer, status bar) gets told and
// redraws itself. Parts never update each other directly, which keeps them simple.
//
// Kinds of change:
//   'hits'      hits added/moved/deleted
//   'layers'    layer list or layer settings changed (also used after undo/redo)
//   'selection' which hits are selected
//   'timeRanges' the time selection changed (right-drag across the top; see timeRanges.js)
//   'active'    which layer was last clicked in the timeline's layer names
//   'settings'  fps, grid, volumes, mutes…
//   'media'     song / click track file loaded or its channel changed
//   'clicks'    click detection ran
//   'meta'      file name or saved/unsaved state
//   'viewer'    a viewer image finished loading (or wasn't found)
//   'project'   a whole different project was opened or created

import { createProject } from './project.js';
import { History } from './history.js';
import { syncLinks } from './links.js';

export const store = {
  project: createProject(),
  projectPath: null,       // where the project is saved (null = never saved)
  dirty: false,            // unsaved changes?
  autosavePending: false,  // changes since the last autosave?
  selection: new Set(),    // ids of selected hits
  activeLayerId: null,     // the last layer clicked in the timeline's layer names (not saved)
  pickedLast: 'hits',       // what was clicked last: 'hits' or 'layers' (copy / paste effects keys)
  layerSelection: new Set(), // ids of the layers selected in the timeline's layer names (not saved)
  timeRanges: [],          // the time selection: [{ start, end }] seconds (see timeRanges.js; not saved)
  viewerPeek: null,        // Ctrl + pointing at a layer's name: { ids, name } the Viewer shows alone (not saved)
  sectionCompare: null,    // comparing sections: { name } ("Chorus 1": all the choruses; see sectionCompare.js; not saved)
  clipboard: null,         // copied hits (see copySelected in actions.js; not saved)
  hitsVersion: 0,          // goes up on every hit/layer change (lets caches know to rebuild)
  history: new History(),

  _listeners: new Set(),
  _layerMap: null,

  // Find a layer by id (fast, cached).
  layer(id) {
    if (!this._layerMap) this._layerMap = new Map(this.project.layers.map((l) => [l.id, l]));
    return this._layerMap.get(id);
  },

  on(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  },

  emit(kind) {
    for (const fn of this._listeners) fn(kind);
  },
};

// Report a change. Pass { dirty: false } for changes that don't need saving.
export function changed(kind, { dirty = true } = {}) {
  // Hits cut short by this change are trimmed for real (actions.js: trimCutHits). A whole
  // new project, or Undo / Redo, only notes how long everything plays.
  if (store.trimCutHits && (kind === 'hits' || kind === 'layers' || kind === 'project')) {
    store.hitsVersion++; // (so the lanes are worked out fresh)
    store.trimCutHits({ noteOnly: kind === 'project' || store.historyJump });
  }
  // Linked hits: their crossfades follow where they overlap now (see links.js).
  if (kind === 'hits' || kind === 'layers' || kind === 'project') syncLinks(store.project);
  if (kind === 'hits' || kind === 'layers' || kind === 'project') store.hitsVersion++;
  if (kind === 'layers' || kind === 'project') store._layerMap = null;
  if (dirty) setDirty(true);
  store.emit(kind);
}

export function setDirty(dirty) {
  if (dirty) store.autosavePending = true;
  if (store.dirty === dirty) return;
  store.dirty = dirty;
  window.api?.setDirty(dirty);
  store.emit('meta');
}
