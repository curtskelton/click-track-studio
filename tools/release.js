// release.js — Publishes a new version: builds the Windows installer and puts it on the
// GitHub Releases page (github.com/curtskelton/click-track-studio/releases), where
// everyone's installed app finds it (updater.js).
//
//   1. Bump "version" in package.json (2.0.0-beta.1 → 2.0.0-beta.2: "Beta 2.1" → "Beta 2.2"),
//      and the window title in main.js, src/index.html and src/ui/projectPanel.js.
//   2. npm run release
//
// It signs in to GitHub with the GitHub CLI's login ("gh auth login" once on this
// computer); the login is handed to electron-builder and never written anywhere.

const { execFileSync, spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const GH = ['gh', 'C:\Program Files\GitHub CLI\gh.exe'].find((g) => {
  try { execFileSync(g, ['--version'], { stdio: 'ignore' }); return true; } catch { return false; }
});
if (!GH) { console.error('The GitHub CLI (gh) is needed: winget install GitHub.cli, then gh auth login.'); process.exit(1); }
let token = '';
try { token = execFileSync(GH, ['auth', 'token'], { encoding: 'utf8' }).trim(); } catch { /* below */ }
if (!token) { console.error('Not signed in to GitHub: run gh auth login first.'); process.exit(1); }

const root = path.join(__dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
console.log(`Releasing ${version}…`);
const builder = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder');
const r = spawnSync(builder, ['--win', '--publish', 'always'], { cwd: root, stdio: 'inherit', shell: true, env: { ...process.env, GH_TOKEN: token } });
process.exit(r.status ?? 1);
