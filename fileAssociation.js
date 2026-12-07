// fileAssociation.js — (main process) Double-clicking a project file (.cts, or an old
// .clicktrack) opens it in Click Track Studio, and Windows shows those files with the CTS
// logo.
//
// Two parts:
//   • Opening: when Windows starts the app for a file, the file's path comes in on the
//     command line (process.argv). If the app is already open, Windows starts a second
//     copy; that copy hands the path to the first one ("second-instance") and quits, so
//     the project opens in the window you already have.
//   • Registering (automatic, at every start: see ensureRegistered): writes a few entries in
//     YOUR part of the Windows registry (HKEY_CURRENT_USER\Software\Classes, no admin
//     rights needed, nothing for other users) that say: .cts files are "Click Track
//     Studio projects", shown with this icon, opened by this app. Whichever version you
//     do it from is the one that opens them (do it again from a newer version later).
//
// New concept — the registry: Windows' own settings database. File types live in it as
// keys like ".cts" → "ClickTrackStudio.Project", and that type's icon and open command.
// We use Windows' own "reg" tool to write them.

const path = require('node:path');
const fs = require('node:fs');
const { execFile } = require('node:child_process');

const PROJECT_EXTS = ['.cts', '.clicktrack'];
const PROG_ID = 'ClickTrackStudio.Project';

// The project file in a command line, if there is one (and it exists).
function projectFromArgs(argv = []) {
  for (const a of argv.slice(1)) {
    if (typeof a !== 'string' || !PROJECT_EXTS.some((x) => a.toLowerCase().endsWith(x))) continue;
    try { if (fs.statSync(a).isFile()) return path.resolve(a); } catch { /* not there */ }
  }
  return null;
}

// The registry entries for this copy of the app: [[key, value]] (the key's default value).
//   exe     – the program to run (electron.exe; the installed app: its own .exe)
//   appDir  – this app's folder (given to electron.exe so it runs this version; null for
//             the installed app, whose .exe knows its own)
//   icon    – the .ico shown on the files (or the installed .exe, whose icon it is)
function associationEntries({ exe, appDir, icon }) {
  const base = 'HKCU\\Software\\Classes';
  return [
    ...PROJECT_EXTS.map((x) => [`${base}\\${x}`, PROG_ID]),
    [`${base}\\${PROG_ID}`, 'Click Track Studio project'],
    [`${base}\\${PROG_ID}\\DefaultIcon`, `"${icon}",0`],
    [`${base}\\${PROG_ID}\\shell\\open\\command`, appDir ? `"${exe}" "${appDir}" "%1"` : `"${exe}" "%1"`],
  ];
}

// The arguments for Windows' "reg add" tool, one list per entry.
const regAddArgs = (entries) => entries.map(([key, value]) => ['add', key, '/ve', '/d', value, '/f']);

const run = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, { windowsHide: true }, (err, _out, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve()));
});

// What a registry key's default value is now ('' if it has none, null if it isn't there).
const readDefault = (key) => new Promise((resolve) => {
  execFile('reg', ['query', key, '/ve'], { windowsHide: true }, (err, out) => {
    if (err) { resolve(null); return; }
    const m = /REG_\w+\s+(.*)$/m.exec(String(out));
    resolve(m ? m[1].trim() : '');
  });
});

// Are .cts files already set up to open with (and show the icon of) this copy of the app?
async function isRegistered(where) {
  for (const [key, value] of associationEntries(where)) {
    if ((await readDefault(key)) !== value) return false;
  }
  return true;
}

// At start: set the file types up if they aren't (first run, or the app was moved), so
// project files show the CTS logo and open with a double-click. Returns true if it wrote.
async function ensureRegistered(where) {
  if (process.platform !== 'win32') return false;
  if (await isRegistered(where)) return false;
  await registerFileTypes(where);
  return true;
}

// Write the entries, then ask Explorer to refresh its icons. Windows only.
async function registerFileTypes({ exe, appDir, icon }) {
  if (process.platform !== 'win32') throw new Error('Only on Windows.');
  for (const args of regAddArgs(associationEntries({ exe, appDir, icon }))) await run('reg', args);
  // Show the new icons now rather than after the next restart. (Not essential.)
  try { await run('ie4uinit.exe', ['-show']); } catch { /* the icons appear a bit later then */ }
}

module.exports = { projectFromArgs, associationEntries, regAddArgs, registerFileTypes, isRegistered, ensureRegistered, PROJECT_EXTS };
