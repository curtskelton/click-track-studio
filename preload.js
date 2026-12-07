// preload.js — The safe "bridge" between the page and the main process.
//
// It runs before the page loads and puts a small object called `window.api` on the
// page. Only the functions listed here exist, so even if something went wrong in the
// page it couldn't, say, delete random files. Each function just forwards a named
// message to main.js and returns its answer.

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,

  // Native file pickers (questions are asked inside the app: see askDialog.js)
  openFiles: (options) => ipcRenderer.invoke('dialog:openFiles', options),       // → array of paths
  saveFileDialog: (options) => ipcRenderer.invoke('dialog:saveFile', options),   // → path or null

  // Files
  readText: (filePath) => ipcRenderer.invoke('fs:readText', filePath),
  writeText: (filePath, text) => ipcRenderer.invoke('fs:writeText', filePath, text),
  writeBinary: (filePath, bytes) => ipcRenderer.invoke('fs:writeBinary', filePath, bytes),
  makeDir: (dirPath) => ipcRenderer.invoke('fs:makeDir', dirPath),
  exists: (filePath) => ipcRenderer.invoke('fs:exists', filePath),
  showInFolder: (filePath) => ipcRenderer.send('shell:showInFolder', filePath), // opens its folder, file selected
  listDir: (dirPath) => ipcRenderer.invoke('fs:listDir', dirPath), // → file names in a folder
  renameFile: (from, to) => ipcRenderer.invoke('fs:rename', from, to), // never replaces a file
  pathForFile: (file) => webUtils.getPathForFile(file), // full path of a file dropped on the window

  // Videos (see videoProxies.js)
  ffmpegPath: () => ipcRenderer.invoke('video:ffmpeg'),                       // → path or null
  probeVideo: (file) => ipcRenderer.invoke('video:probe', file),              // → info or { error }
  findProxies: (file, projectDir) => ipcRenderer.invoke('proxy:find', file, projectDir), // → { dir, manifest } | null
  makeProxies: (job) => ipcRenderer.invoke('proxy:make', job),                // progress comes as proxy events
  clearProxies: (file, projectDir) => ipcRenderer.invoke('proxy:clear', file, projectDir),
  readFrame: (file, offset, length) => ipcRenderer.invoke('video:readFrame', file, offset, length), // → bytes
  onProxyEvent: (callback) => ipcRenderer.on('proxy:event', (_event, e) => callback(e)),

  // App
  appVersion: () => ipcRenderer.invoke('app:version'),          // → "1.5.0"
  launchFile: () => ipcRenderer.invoke('app:launchFile'),       // → the project double-clicked to start the app, or null
  // Updates (the installed app only; see updater.js): { state: off · checking · current · downloading · ready · error, version }
  updateStatus: () => ipcRenderer.invoke('update:status'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  restartToUpdate: () => ipcRenderer.send('update:restart'),
  onUpdateStatus: (callback) => ipcRenderer.on('update:status', (_event, s) => callback(s)),

  // The H.264 preview export (previewEncoder.js): start → a frame at a time → finish / cancel
  previewStart: (opts) => ipcRenderer.invoke('preview:start', opts),     // → { ok, error }
  previewFrame: (bytes) => ipcRenderer.invoke('preview:frame', bytes),   // resolves when FFmpeg has room for the next
  previewRepeat: () => ipcRenderer.invoke('preview:repeat'),             // the last frame again (nothing changed)
  previewFinish: () => ipcRenderer.invoke('preview:finish'),             // → { ok, error }
  previewCancel: () => ipcRenderer.invoke('preview:cancel'),
  autosavePath: () => ipcRenderer.invoke('app:autosavePath'),
  setDirty: (dirty) => ipcRenderer.send('app:setDirty', dirty),
  closeNow: () => ipcRenderer.send('app:closeNow'),
  altWithMouse: () => ipcRenderer.send('app:altWithMouse'), // Alt was held for a wheel / click (see main.js)
  setRecent: (paths) => ipcRenderer.send('app:setRecent', paths), // fills File → Open Recent
  setMenuState: (state) => ipcRenderer.send('app:menuState', state), // View menu check marks
  // A menu item was picked: command is its name, arg is extra info (like which file).
  onMenu: (callback) => ipcRenderer.on('menu', (_event, command, arg) => callback(command, arg)),
});
