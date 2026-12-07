// updater.js — (main process) Updates for the installed app.
//
// The installed app (made by electron-builder: see "build" in package.json and
// DEVELOPER.md → Releases) looks for a newer version on the project's GitHub Releases page
// a few seconds after it starts, and every few hours while it's open. A newer version
// downloads quietly in the background; once it's ready the status bar shows "Restart to
// Update". Clicking that closes the app the normal way (asking about unsaved changes),
// installs the update and opens the new version. If you just quit instead, the update
// installs then, and the next start is the new version.
// View → Check for Updates… checks right away and says what it found.
//
// Not in the folder version (npm start) or the tests: only the installed app updates.
//
// New concept — electron-updater: a standard add-on for Electron apps. It reads a small
// file the release carries (latest.yml: the newest version, its installer and a
// checksum), downloads the installer and runs it silently when the app closes.

const { app } = require('electron');

const HOURS = 4;            // how often to look again while the app stays open
const FIRST_CHECK_MS = 5000; // the first look, a few seconds after starting

let autoUpdater = null;
let status = { state: 'off' }; // off · checking · current · downloading · ready · error
let send = () => {};
let log = () => {};
let restartWhenClosed = false;

const enabled = () => app.isPackaged && !process.env.CTS_APP;

function set(next) {
  status = next;
  send(status);
}

// Start: hook up electron-updater and schedule the checks. sendToPage(status) tells the
// page; logLine(text) writes to the diagnostics diary.
function init({ sendToPage, logLine }) {
  send = sendToPage || send;
  log = logLine || log;
  if (!enabled()) return;
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = { info: () => {}, warn: (m) => log(`Updates: ${m}`), error: (m) => log(`Updates: ${m}`), debug: () => {} };
  autoUpdater.on('checking-for-update', () => { if (status.state !== 'ready' && status.state !== 'downloading') set({ state: 'checking' }); });
  autoUpdater.on('update-not-available', () => set({ state: 'current' }));
  autoUpdater.on('update-available', (info) => set({ state: 'downloading', version: info.version, percent: 0 }));
  autoUpdater.on('download-progress', (p) => set({ state: 'downloading', version: status.version, percent: Math.round(p.percent || 0) }));
  autoUpdater.on('update-downloaded', (info) => set({ state: 'ready', version: info.version }));
  autoUpdater.on('error', (err) => {
    log(`Updates: ${err?.message || err}`);
    if (status.state !== 'ready') set({ state: 'error' });
  });
  setTimeout(check, FIRST_CHECK_MS);
  setInterval(check, HOURS * 3600 * 1000).unref?.();
}

// Look for a newer version now. → the status after looking ({ state: 'off' } when this
// isn't the installed app).
async function check() {
  if (!autoUpdater) return status;
  if (status.state === 'ready' || status.state === 'downloading') return status;
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    log(`Updates: ${err?.message || err}`);
    set({ state: 'error' });
  }
  return status;
}

// "Restart to Update": remember to install once the window has really closed (after the
// unsaved-changes question, if any). See whenAllClosed.
function restartToUpdate() {
  if (status.state !== 'ready') return false;
  restartWhenClosed = true;
  return true;
}

// From main.js's window-all-closed: install and reopen (if asked), else just quit (an
// update that's ready still installs, quietly, on the way out).
function whenAllClosed() {
  if (restartWhenClosed && autoUpdater && status.state === 'ready') {
    autoUpdater.quitAndInstall(true, true); // (silent install, then open the new version)
    return;
  }
  app.quit();
}

module.exports = { init, check, restartToUpdate, whenAllClosed, getStatus: () => status, enabled };
