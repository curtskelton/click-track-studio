// projectFile.js — New / Open / Save / Save As / Increment and Save / Autosave for
// .cts project files, plus the list of recent projects offered when the app starts.
//
// Increment and Save (Ctrl+Alt+S) saves the project as the next version ("Song_V03" →
// "Song_V04") and carries on in the new file; the old one stays as it was.
// Tag This Version and Increment (Ctrl+Shift+Alt+S) first names the version you're
// LEAVING ("Song_V03" is saved and renamed "Song_V03_good-chorus"), then carries on in
// the next one, untagged ("Song_V04"). The naming rules are in util/versionName.js.
//
// A .cts file is plain JSON text (you can open it in Notepad). Projects from before were
// called .clicktrack; they still open, and saving one keeps it where it is (Save As or
// Increment and Save makes a .cts). It stores
// the full paths of your audio files, not the audio itself, so keep the files
// where they are. If you move the whole folder, files sitting next to the project
// file are found automatically.

import { store, changed, setDirty } from '../state/store.js';
import { createProject, normalizeProject, serializeProject } from '../state/project.js';
import { reloadProjectMedia, resetMedia } from '../audio/audioFiles.js';
import { askNewProject } from '../ui/newProjectDialog.js';
import { foldSectionsForNewProject } from '../ui/projectPanel.js';
import { basename, dirname, joinPath } from '../util/path.js';
import { nextVersion, taggedVersion } from '../util/versionName.js';
import { askTag } from '../ui/tagDialog.js';
import { status } from '../ui/status.js';
import { ask } from '../ui/askDialog.js';

export const PROJECT_EXT = 'cts';
const OPEN_FILTERS = [{ name: 'Click Track Studio Project', extensions: ['cts', 'clicktrack'] }];
const SAVE_FILTERS = [{ name: 'Click Track Studio Project', extensions: ['cts'] }];
// "Song_V03.cts" (or an older "Song_V03.clicktrack") → "Song_V03"
export const withoutProjectExt = (name) => name.replace(/\.(cts|clicktrack)$/i, '');
const isProjectFile = (name) => /\.(cts|clicktrack)$/i.test(name);
const AUTOSAVE_EVERY_MS = 10_000; // (small and quick to write, so often: a crash loses little)

// ---------- Recent projects (kept in the app's local storage, newest first) ----------
const RECENT_KEY = 'cts.recentProjects';
const RECENT_MAX = 5;

function recentProjects() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(list) ? list.filter((p) => typeof p === 'string') : [];
  } catch {
    return [];
  }
}

// A project file was renamed: its place in the recent list moves to the new name.
function renameRecent(from, to) {
  const list = recentProjects().map((p) => (p.toLowerCase() === from.toLowerCase() ? to : p));
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* not important */ }
  window.api.setRecent(list);
}

function rememberRecent(path) {
  if (!path) return;
  const same = (a) => a.toLowerCase() === path.toLowerCase(); // Windows paths ignore case
  const list = [path, ...recentProjects().filter((p) => !same(p))].slice(0, RECENT_MAX);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* not important */ }
  window.api.setRecent(list);
}

let engine = null;

export function initProjectFiles(audioEngine) {
  engine = audioEngine;
  window.api.setRecent(recentProjects()); // fill File → Open Recent
  setInterval(autosave, AUTOSAVE_EVERY_MS);
}

// If there are unsaved changes, ask what to do. Returns true if it's OK to continue.
async function confirmDiscard() {
  if (!store.dirty) return true;
  const choice = await ask({
    message: 'Save changes to the current project?',
    buttons: ['Save', "Don't Save", 'Cancel'],
  });
  if (choice === 0) return saveProject();
  return choice === 1;
}

// Swap in a different project object and reset everything that belonged to the old one.
function installProject(project, path) {
  engine.clear();
  resetMedia();
  store.project = project;
  store.projectPath = path;
  store.selection.clear();
  store.activeLayerId = null;
  store.layerSelection.clear();
  store.history.clear();
  engine.setMix(project.settings);
  changed('project', { dirty: false });
  setDirty(false);
  store.autosavePending = false;
}

const formatText = (s) => `${s.fps} fps · ${s.width}×${s.height}`;

// When the app opens: ask for a new project's settings, or open / recover one.
export async function startup() {
  // Started by double-clicking a project file: open it straight away.
  const launch = await window.api.launchFile?.();
  if (launch && (await openProjectFile(launch))) return;
  const autosavePath = await window.api.autosavePath();
  const canRecover = await window.api.exists(autosavePath);
  for (;;) {
    // Only offer recent projects that are still where they were.
    const recent = [];
    for (const path of recentProjects()) if (await window.api.exists(path)) recent.push(path);
    const choice = await askNewProject({ startup: true, canRecover, recent });
    if (choice.action === 'openPath') {
      if (await openProjectFile(choice.path)) return;
      continue;
    }
    if (choice.action === 'open') {
      const [path] = await window.api.openFiles({ title: 'Open Project', filters: OPEN_FILTERS });
      if (path && (await openProjectFile(path))) return;
      continue;
    }
    if (choice.action === 'recover') {
      if (await openProjectFile(autosavePath, { recovered: true })) return;
      continue;
    }
    installProject(createProject(choice), null);
    foldSectionsForNewProject();
    status.show(`New project · ${formatText(store.project.settings)}`, 'info', 4000);
    return;
  }
}

export async function newProject() {
  if (!(await confirmDiscard())) return;
  const choice = await askNewProject();
  if (!choice) return;
  installProject(createProject(choice), null);
  foldSectionsForNewProject();
  status.show(`New project · ${formatText(store.project.settings)}`, 'ok');
}

export async function saveProject() {
  if (!store.projectPath) return saveProjectAs();
  return saveProjectTo(store.projectPath);
}

export async function saveProjectAs() {
  const path = await window.api.saveFileDialog({
    title: 'Save Project',
    defaultPath: store.projectPath ? `${withoutProjectExt(store.projectPath)}.${PROJECT_EXT}` : `Untitled.${PROJECT_EXT}`,
    filters: SAVE_FILTERS,
  });
  if (!path) return false;
  return saveProjectTo(path);
}

// Save as the next version, and keep working in it. withTag: ask for a tag first.
// A project that was never saved gets a normal Save As instead (it has no name yet).
export async function incrementAndSave({ withTag = false } = {}) {
  if (!store.projectPath) {
    status.show('Save the project first', 'info', 3000);
    return saveProjectAs();
  }
  const folder = dirname(store.projectPath);
  let current = withoutProjectExt(basename(store.projectPath));
  const others = (await window.api.listDir(folder)).filter(isProjectFile).map(withoutProjectExt);
  let renamedFrom = null;

  // 1. With a tag: save the version you're leaving, then rename it with the tag.
  if (withTag) {
    const tag = await askTag({
      prefix: taggedVersion(current).prefix,
      current,
      next: nextVersion(current, others).name,
      folder,
    });
    if (tag === null) return false; // cancelled
    const tagged = taggedVersion(current, tag).name;
    if (tag && tagged !== current) { // (no tag: just increment, nothing is renamed)
      const from = store.projectPath;
      const to = joinPath(folder, `${tagged}.${PROJECT_EXT}`);
      if (await window.api.exists(to)) {
        status.show(`${tagged}.${PROJECT_EXT} already exists`, 'error');
        return false;
      }
      if (!(await saveProjectTo(from))) return false; // this version, with your latest changes
      try {
        await window.api.renameFile(from, to);
      } catch (err) {
        status.show(`Saved. Couldn't rename to ${tagged}.`, 'error');
        return false;
      }
      renameRecent(from, to);
      store.projectPath = to;
      renamedFrom = current;
      current = tagged;
      others.push(tagged);
    }
  }

  // 2. The next version, untagged, which you carry on in.
  const { name } = nextVersion(current, others);
  const path = joinPath(folder, `${name}.${PROJECT_EXT}`);
  if (await window.api.exists(path)) { // can't happen with the numbering, but never overwrite
    status.show(`${name}.${PROJECT_EXT} already exists`, 'error');
    return false;
  }
  const ok = await saveProjectTo(path);
  if (ok) {
    status.show(renamedFrom
      ? `Tagged ${current}. Now editing ${name}.`
      : `Saved ${name}.${PROJECT_EXT}`, 'ok', 4000);
  }
  return ok;
}

export async function saveProjectTo(path) {
  try {
    await window.api.writeText(path, serializeProject(store.project));
    store.projectPath = path;
    rememberRecent(path);
    setDirty(false);
    store.autosavePending = false;
    store.emit('meta');
    status.show(`Saved ${basename(path)}`, 'ok');
    return true;
  } catch (err) {
    status.show(`Couldn't save. ${err.message}`, 'error');
    return false;
  }
}

export async function openProject() {
  if (!(await confirmDiscard())) return;
  const [path] = await window.api.openFiles({ title: 'Open Project', filters: OPEN_FILTERS });
  if (path) await openProjectFile(path);
}

// File → Open Recent.
export async function openRecent(path) {
  if (!(await confirmDiscard())) return;
  if (!(await window.api.exists(path))) {
    status.show(`${basename(path)} not found`, 'warn');
    return;
  }
  await openProjectFile(path);
}

// recovered = true when opening the autosave file: it re-links to the project it
// came from, and stays "unsaved" so you remember to save it.
export async function openProjectFile(path, { recovered = false } = {}) {
  let data;
  let project;
  try {
    data = JSON.parse(await window.api.readText(path));
    project = normalizeProject(data);
  } catch (err) {
    status.show(`Couldn't open ${basename(path)}`, 'error');
    return false;
  }
  const projectPath = recovered ? data.autosaveOf || null : path;
  installProject(project, projectPath);
  if (!recovered) rememberRecent(path);
  await reloadProjectMedia(engine, dirname(projectPath || path));
  if (recovered) {
    setDirty(true);
    status.show(`Recovered autosave (${new Date(data.savedAt).toLocaleString()})`, 'ok', 5000);
  } else if (!document.querySelector('.status-msg.error')) {
    status.show(`Opened ${basename(path)} · ${formatText(project.settings)}`, 'ok');
  }
  return true;
}

export async function recoverAutosave() {
  const path = await window.api.autosavePath();
  if (!(await window.api.exists(path))) {
    status.show('No autosave found', 'warn');
    return;
  }
  if (!(await confirmDiscard())) return;
  await openProjectFile(path, { recovered: true });
}

// Every 30 seconds: if anything changed, write a backup copy to the app's own folder.
// Autosave right now (after something big, like an import), if anything changed.
export function autosaveNow() {
  store.autosavePending = true;
  return autosave();
}

async function autosave() {
  if (!store.autosavePending || !store.dirty) return;
  store.autosavePending = false;
  try {
    const path = await window.api.autosavePath();
    await window.api.writeText(path, serializeProject(store.project, { autosaveOf: store.projectPath }));
  } catch (err) {
    console.warn('Autosave failed:', err);
  }
}
