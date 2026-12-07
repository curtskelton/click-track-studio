// main.js — The Electron "main process": the behind-the-scenes half of the app.
//
// Electron apps have two halves:
//   • main process (this file): runs Node.js, can touch the file system, opens the
//     window, shows native Open/Save dialogs, and builds the menu bar.
//   • renderer (everything in /src): the web page you actually see and click on.
// For safety the page can't touch files directly. It asks this file to do it by
// sending named messages ("IPC" = inter-process communication). preload.js lists
// exactly which messages the page is allowed to send.

const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, nativeTheme, screen, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const { pathToFileURL } = require('node:url');
const video = require('./videoProxies.js'); // light pass videos: FFmpeg, info, proxies
const diagnostics = require('./diagnostics.js'); // black screens / freezes: a diary, recovery, the graphics switch
const fileTypes = require('./fileAssociation.js'); // double-click a .cts file to open it; the CTS logo on them
const preview = require('./previewEncoder.js'); // the H.264 preview export's video maker (FFmpeg)
const updater = require('./updater.js'); // the installed app's updates (GitHub Releases)

// ---- Each version keeps its OWN data folder (settings, autosave, window size…), next to
//      the others', so the versions can live side by side without touching each other's
//      autosave. The first time 2.0 starts, it copies an older version's preferences over
//      (1.5's, 1.3's, 1.2's, 1.1's, or else V1's; not 1.4's: 1.5 was built on 1.3, and 1.4
//      was a side branch), but not its autosave. All 2.0 betas share one data folder.
//      (Tests that set their own data folder are left alone.) The installed app (named
//      "Click Track Studio") uses the same 2.0 folder as this folder version.
const V1_DATA = path.join(app.getPath('appData'), 'click-track-studio');
const DEFAULT_DATA = [V1_DATA, path.join(app.getPath('appData'), 'Click Track Studio')];
const OLDER_DATA = ['1.5', '1.3', '1.2', '1.1'].map((v) => path.join(app.getPath('appData'), `click-track-studio-${v}`)).concat(V1_DATA);
const OWN_DATA = path.join(app.getPath('appData'), 'click-track-studio-2.0');
if (DEFAULT_DATA.includes(app.getPath('userData'))) {
  if (!fsSync.existsSync(OWN_DATA)) {
    try {
      const from = OLDER_DATA.find((d) => fsSync.existsSync(d));
      fsSync.mkdirSync(OWN_DATA, { recursive: true });
      for (const name of ['Local Storage', 'window-state.json', 'last-folder.txt', 'graphics.json']) {
        const src = from && path.join(from, name);
        if (src && fsSync.existsSync(src)) fsSync.cpSync(src, path.join(OWN_DATA, name), { recursive: true });
      }
    } catch { /* starting fresh is fine too */ }
  }
  app.setPath('userData', OWN_DATA);
}

// Crash reports kept on this computer, and the "use the graphics card" switch (must be set
// before the app is ready).
diagnostics.beforeReady();

// We start audio ourselves (Space / Play), so don't wait for a mouse click first.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// "media://" is a private web address scheme we invent so the page can load any
// local file (audio, video, image) by its real path, e.g. media://file/C%3A%5Csong.wav
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, bypassCSP: true },
  },
]);

let win = null;
let isDirty = false;     // does the open project have unsaved changes? (the page tells us)
let allowClose = false;  // set once the user has decided what to do with unsaved changes

// ---- The window opens the way it was closed: same size and place, maximized or
//      full screen. Remembered in window-state.json in the app's data folder. ----

const windowStateFile = () => path.join(app.getPath('userData'), 'window-state.json');

// { bounds: {x, y, width, height}, maximized, fullScreen } — or a first-run default
// (maximized). A saved size / place is only used if it's still on a connected screen.
function loadWindowState() {
  let state = null;
  try { state = JSON.parse(fsSync.readFileSync(windowStateFile(), 'utf8')); } catch { /* first run */ }
  if (!state || typeof state !== 'object') return { bounds: null, maximized: true, fullScreen: false };
  const b = state.bounds;
  const valid = b && [b.x, b.y, b.width, b.height].every(Number.isFinite);
  const onScreen = valid && screen.getAllDisplays().some(({ workArea: w }) => (
    b.x < w.x + w.width - 50 && b.x + b.width > w.x + 50 && b.y >= w.y - 10 && b.y < w.y + w.height - 50));
  return { bounds: onScreen ? b : null, maximized: Boolean(state.maximized), fullScreen: Boolean(state.fullScreen) };
}

function saveWindowState() {
  if (!win || win.isDestroyed()) return;
  const state = {
    bounds: win.getNormalBounds(), // its size when NOT maximized, for when you restore it
    maximized: win.isMaximized(),
    fullScreen: win.isFullScreen(),
  };
  try { fsSync.writeFileSync(windowStateFile(), JSON.stringify(state)); } catch { /* not important */ }
}

function createWindow() {
  const saved = loadWindowState();
  win = new BrowserWindow({
    width: saved.bounds?.width ?? 1440,
    height: saved.bounds?.height ?? 900,
    ...(saved.bounds ? { x: saved.bounds.x, y: saved.bounds.y } : {}),
    show: false, // shown once it's maximized / full screen, so it doesn't jump
    minWidth: 980,
    minHeight: 600,
    backgroundColor: '#0c0c0c',
    // The app's logo (made by tools/make-icon.js): taskbar, window corner, Alt+Tab.
    icon: path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    title: 'Click Track Studio', // (the page adds the version: projectPanel.js)
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,       // page and preload can't mess with each other
      nodeIntegration: false,       // page can't use Node.js directly
      backgroundThrottling: false,  // keep timing smooth even when the window isn't focused
    },
  });

  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.once('ready-to-show', () => {
    if (saved.fullScreen) win.setFullScreen(true);
    else if (saved.maximized) win.maximize();
    win.show();
  });

  // Unsaved changes? Don't close yet: the page asks "Save changes…?" in its own dialog
  // (matching the rest of the app), then calls closeNow (app:closeNow) if it's OK to go.
  win.on('close', (event) => {
    saveWindowState();
    if (allowClose || !isDirty) return;
    event.preventDefault();
    win.webContents.send('menu', 'confirmClose');
  });

  // Windows: letting go of Alt puts the focus on the menu bar (then Space opens "File").
  // That's right for Alt on its own, but not when Alt was held for the mouse: Alt+wheel
  // zooming, Alt+drag duplicating. The page tells us when that happens (app:altWithMouse),
  // and then that Alt release is kept away from the menu.
  let altWithMouse = false;
  ipcMain.removeAllListeners('app:altWithMouse');
  ipcMain.on('app:altWithMouse', () => { altWithMouse = true; });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.key !== 'Alt') return;
    if (input.type === 'keyDown' && !input.isAutoRepeat) altWithMouse = false;
    if (input.type === 'keyUp' && altWithMouse) {
      altWithMouse = false;
      event.preventDefault();
    }
  });

  diagnostics.watchWindow(win); // (crashes, freezes, repainting after a graphics reset)
  win.on('closed', () => { win = null; });
}

// Serve media://file/<encoded path> by reading that file from disk.
function registerMediaProtocol() {
  protocol.handle('media', async (request) => {
    const { pathname } = new URL(request.url);
    const filePath = decodeURIComponent(pathname.slice(1));
    // Passing the headers along keeps "Range" requests working (video seeking).
    const response = await net.fetch(pathToFileURL(filePath).toString(), { headers: request.headers });
    // The page lives at file:// and this is media://, which the browser treats as a
    // different "origin". This header says "yes, the page may read this".
    const headers = new Headers(response.headers);
    headers.set('Access-Control-Allow-Origin', '*');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  });
}

// The page tells us the recent projects (it keeps the list) so File → Open Recent can show them.
let recentList = [];

let menuState = {}; // (View menu check marks, from the page)
function buildMenu() {
  const send = (command, arg) => () => win?.webContents.send('menu', command, arg);
  const base = (p) => p.split(/[\\/]/).pop().replace(/\.(cts|clicktrack)$/i, '');
  const recentItems = recentList.length
    ? recentList.map((p) => ({ label: base(p), sublabel: p, toolTip: p, click: send('openRecent', p) }))
    : [{ label: 'No recent projects', enabled: false }];
  const isMac = process.platform === 'darwin';

  // registerAccelerator:false = show the shortcut in the menu but let the page
  // handle the key itself (so Ctrl+Z inside a text box still undoes typing).
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Project', click: send('new') },
        { label: 'Open Project…', click: send('open') },
        { label: 'Open Recent', submenu: recentItems },
        { type: 'separator' },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', click: send('save') },
        { label: 'Save As…', accelerator: 'CmdOrCtrl+Shift+S', click: send('saveAs') },
        { label: 'Increment and Save', accelerator: 'CmdOrCtrl+Alt+S', click: send('incrementSave') },
        { label: 'Tag Version and Increment…', accelerator: 'CmdOrCtrl+Shift+Alt+S', click: send('incrementSaveTag') },
        { type: 'separator' },
        { label: 'Recover Autosave…', click: send('recover') },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit', label: 'Exit' },
      ],
    },
    {
      // The menu bar holds files, the standard edit commands, playback and on / off
      // switches. Tools that change hits live in the right-click menus (and their keys).
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', registerAccelerator: false, click: send('undo') },
        { label: 'Redo', accelerator: 'CmdOrCtrl+Shift+Z', registerAccelerator: false, click: send('redo') },
        { type: 'separator' },
        { label: 'Cut Hits', accelerator: 'CmdOrCtrl+X', registerAccelerator: false, click: send('cut') },
        { label: 'Copy Hits', accelerator: 'CmdOrCtrl+C', registerAccelerator: false, click: send('copy') },
        { label: 'Paste Hits', accelerator: 'CmdOrCtrl+V', registerAccelerator: false, click: send('paste') },
        { label: 'Duplicate Hits', accelerator: 'CmdOrCtrl+D', registerAccelerator: false, click: send('duplicate') },
        { type: 'separator' },
        { label: 'Select All Hits', accelerator: 'CmdOrCtrl+A', registerAccelerator: false, click: send('selectAll') },
        { label: 'Delete Selected Hits', accelerator: 'Delete', registerAccelerator: false, click: send('deleteSelection') },
        { label: 'Deselect All', accelerator: 'CmdOrCtrl+Shift+A', registerAccelerator: false, click: send('clearSelection') },
      ],
    },
    // (No Playback menu: play, jump, loop, mute, metronome and snap all have their own
    // keys and buttons. Import and Export are in the Project panel, with their keys.)
    {
      // On / off switches, with a check mark when on (the page reports the state: see
      // app:menuState below).
      label: 'View',
      submenu: [
        { label: 'Beat Lines', type: 'checkbox', checked: Boolean(menuState.beatLines), click: send('toggleBeatLines') },
        { label: 'Rectified Waveforms', type: 'checkbox', checked: Boolean(menuState.rectified), click: send('toggleRectified') },
        { label: 'Slips', type: 'checkbox', checked: Boolean(menuState.slips), click: send('toggleSlips') },
        { label: 'Late Hits', type: 'checkbox', checked: Boolean(menuState.lateHits), click: send('toggleLateHits') },
        { label: 'Audio Scrubbing', type: 'checkbox', checked: Boolean(menuState.scrubAudio), click: send('toggleScrubAudio') },
        { type: 'separator' },
        { label: 'Reset Panel Layout', click: send('resetLayout') },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        ...diagnostics.menuItems(() => win),
        { type: 'separator' },
        { label: 'Keyboard Shortcuts…', accelerator: 'CmdOrCtrl+Alt+K', click: send('keyboardShortcuts') },
        { label: 'Tour…', click: send('tour') },
        { label: 'Check for Updates…', click: send('checkUpdates') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---- Messages the page can send us (see preload.js) ----

// File pickers open in the folder you picked something from last time (remembered in
// last-folder.txt in the app's data folder), so adding more pictures from the same
// folder is quick.
const lastFolderFile = () => path.join(app.getPath('userData'), 'last-folder.txt');
function lastFolder() {
  try {
    const dir = fsSync.readFileSync(lastFolderFile(), 'utf8').trim();
    return dir && fsSync.existsSync(dir) ? dir : undefined;
  } catch {
    return undefined;
  }
}

ipcMain.handle('dialog:openFiles', async (_event, { title, filters, multi }) => {
  const result = await dialog.showOpenDialog(win, {
    title,
    filters,
    defaultPath: lastFolder(),
    properties: multi ? ['openFile', 'multiSelections'] : ['openFile'],
  });
  if (result.canceled) return [];
  try { fsSync.writeFileSync(lastFolderFile(), path.dirname(result.filePaths[0])); } catch { /* not important */ }
  return result.filePaths;
});

ipcMain.handle('dialog:saveFile', async (_event, { title, defaultPath, filters }) => {
  const result = await dialog.showSaveDialog(win, { title, defaultPath, filters });
  return result.canceled ? null : result.filePath;
});

ipcMain.handle('fs:readText', (_event, filePath) => fs.readFile(filePath, 'utf8'));

// "Safe save": write to a temporary file first, then swap it in. If the app or
// computer crashes mid-save, the old project file is still intact.
ipcMain.handle('fs:writeText', async (_event, filePath, text) => {
  const tmp = `${filePath}.tmp`;
  await fs.writeFile(tmp, text, 'utf8');
  try {
    await fs.rename(tmp, filePath);
  } catch {
    // Some setups (e.g. a file open in another program) block the swap; write directly instead.
    await fs.writeFile(filePath, text, 'utf8');
    await fs.rm(tmp, { force: true });
  }
});

// Binary files (PNG images, WAV audio) for the Premiere export.
ipcMain.handle('fs:writeBinary', (_event, filePath, data) => fs.writeFile(filePath, Buffer.from(data)));

ipcMain.handle('fs:makeDir', (_event, dirPath) => fs.mkdir(dirPath, { recursive: true }));

// The file names in a folder (for Increment and Save: which versions already exist).
ipcMain.handle('fs:listDir', async (_event, dirPath) => {
  try {
    return await fs.readdir(dirPath);
  } catch {
    return [];
  }
});

// Rename a file (Tag This Version: the version you're leaving gets its tag). Never
// replaces an existing file.
ipcMain.handle('fs:rename', async (_event, from, to) => {
  try {
    await fs.access(to);
    throw new Error(`${path.basename(to)} already exists`);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  await fs.rename(from, to);
});

// "Show in Folder" after an export: open the folder with the file selected.
ipcMain.on('shell:showInFolder', (_event, filePath) => {
  if (typeof filePath === 'string' && filePath) shell.showItemInFolder(filePath);
});

ipcMain.handle('fs:exists', async (_event, filePath) => {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
});

// The app's version (package.json's "version", e.g. "1.1.0"), for the status bar.
ipcMain.handle('app:version', () => {
  try { return require('./package.json').version; } catch { return app.getVersion(); }
});

// ---- Updates (the installed app only: see updater.js) ----
ipcMain.handle('update:status', () => updater.getStatus());
ipcMain.handle('update:check', () => updater.check());
// "Restart to Update" (the page has already asked about unsaved changes).
ipcMain.on('update:restart', () => {
  if (!updater.restartToUpdate()) return;
  allowClose = true;
  win?.close();
});

ipcMain.handle('app:autosavePath', async () => {
  const file = path.join(app.getPath('userData'), 'autosave.cts');
  // From before project files were .cts: carry the old autosave over (once).
  const old = path.join(app.getPath('userData'), 'autosave.clicktrack');
  try {
    await fs.access(file);
  } catch {
    try { await fs.rename(old, file); } catch { /* there wasn't one */ }
  }
  return file;
});

// ---- Videos (light pass videos): FFmpeg, their info, preview copies (videoProxies.js) ----
// Proxies go in "CTS Proxies" next to the project, or in the app's data folder if the
// project hasn't been saved yet. Both folders are searched for copies already made.
const proxyDirs = (projectDir) => [projectDir ? path.join(projectDir, 'CTS Proxies') : null, path.join(app.getPath('userData'), 'CTS Proxies')];
ipcMain.handle('video:ffmpeg', () => video.findFfmpeg(__dirname));

// The H.264 preview export (see previewEncoder.js): start, frames, finish / cancel.
ipcMain.handle('preview:start', (_event, opts) => {
  const ff = video.findFfmpeg(__dirname);
  if (!ff) return { ok: false, error: 'FFmpeg wasn\'t found on this computer.' };
  try {
    preview.start(ff, opts);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
});
ipcMain.handle('preview:frame', (_event, bytes) => preview.frame(bytes));
ipcMain.handle('preview:repeat', () => preview.repeat());
ipcMain.handle('preview:finish', () => preview.finish());
ipcMain.handle('preview:cancel', () => preview.cancel());
ipcMain.handle('video:probe', async (_event, file) => {
  try {
    return await video.probe(file);
  } catch (err) {
    return { error: err.message };
  }
});
ipcMain.handle('proxy:find', (_event, file, projectDir) => video.findProxies(file, proxyDirs(projectDir)));
ipcMain.handle('proxy:make', (_event, { file, projectDir, maxBytes, info, start }) => {
  const dir = proxyDirs(projectDir).find(Boolean);
  video.makeProxies({ file, dir, maxBytes, info, start }, (event) => win?.webContents.send('proxy:event', event));
});
ipcMain.handle('proxy:clear', async (_event, file, projectDir) => {
  video.forgetAll(); // (close any open copies first, so they can be deleted)
  await video.clearProxies(file, proxyDirs(projectDir));
});
ipcMain.handle('video:readFrame', (_event, file, offset, length) => video.readFrame(file, offset, length));

ipcMain.on('app:setRecent', (_event, list) => {
  recentList = Array.isArray(list) ? list.filter((p) => typeof p === 'string').slice(0, 10) : [];
  buildMenu();
});

// The View menu's check marks: the page sends what's on whenever it changes.
ipcMain.on('app:menuState', (_event, state) => {
  if (JSON.stringify(state) === JSON.stringify(menuState)) return;
  menuState = state || {};
  buildMenu();
});

ipcMain.on('app:setDirty', (_event, dirty) => { isDirty = Boolean(dirty); });

ipcMain.on('app:closeNow', () => {
  allowClose = true;
  win?.close();
});

// ---- Project files: double-click to open (see fileAssociation.js) ----

// Started by double-clicking a project? Its path, until the page asks for it (once).
let launchFile = fileTypes.projectFromArgs(process.argv);
ipcMain.handle('app:launchFile', () => {
  const f = launchFile;
  launchFile = null;
  return f;
});

// Only one copy of this version runs: a second one (from double-clicking another project
// while this one is open) hands its file over and quits.
const isFirstCopy = app.requestSingleInstanceLock();
if (!isFirstCopy) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const file = fileTypes.projectFromArgs(argv);
    if (file) win.webContents.send('menu', 'openRecent', file); // (asks about unsaved changes first)
  });
}

// ---- Start-up ----

app.whenReady().then(() => {
  if (!isFirstCopy) return; // (a second copy: it handed its file over and is quitting)
  nativeTheme.themeSource = 'dark'; // dark title bar and menus
  registerMediaProtocol();
  diagnostics.afterReady();
  buildMenu();
  createWindow();
  // Project files: the CTS logo, and open with a double-click (set up once, quietly).
  // (Not from the test suite, which sets CTS_APP: tests don't touch the registry.)
  // The installed app: its own .exe opens them and gives them its icon. The folder
  // version: electron.exe with this folder, and the .ico in build/.
  const where = app.isPackaged
    ? { exe: process.execPath, appDir: null, icon: process.execPath }
    : { exe: process.execPath, appDir: __dirname, icon: path.join(__dirname, 'build', 'icon.ico') };
  if (!process.env.CTS_APP) fileTypes.ensureRegistered(where)
    .catch((err) => diagnostics.log(`File types not registered: ${err.message}`));
  updater.init({ sendToPage: (s) => win?.webContents.send('update:status', s), logLine: (t) => diagnostics.log(t) });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => updater.whenAllClosed()); // (quits; or installs a ready update and reopens)
