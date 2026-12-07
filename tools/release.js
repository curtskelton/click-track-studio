// release.js — Publishes a new version: builds the Windows installer and puts it on the
// GitHub Releases page (github.com/curtskelton/click-track-studio/releases), where
// everyone's installed app finds it (updater.js).
//
//   1. Bump "version" in package.json (2.0.0-beta.2 → 2.0.0-beta.3: "Beta 2.2" → "Beta 2.3").
//      The window title, status bar and start screen follow it.
//   2. Commit and push (the release is tagged on what's on GitHub).
//   3. npm run release
//
// It gets FFmpeg first (tools/get-ffmpeg.js). electron-builder only builds (dist\); the
// GitHub CLI ("gh auth login" once on this computer) makes the release and uploads the
// installer, its .blockmap and latest.yml.
// If the release is already there (a run that stopped halfway), the files are replaced.

const { execFileSync, spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const { version } = pkg;
const { owner, repo } = pkg.build.publish[0];
const REPO = `${owner}/${repo}`;
const stop = (msg) => { console.error(msg); process.exit(1); };

const GH = ['gh', path.join(process.env.ProgramFiles || 'C:/Program Files', 'GitHub CLI', 'gh.exe')].find((g) => {
  try { execFileSync(g, ['--version'], { stdio: 'ignore' }); return true; } catch { return false; }
});
if (!GH) stop('The GitHub CLI (gh) is needed: winget install GitHub.cli, then gh auth login.');
try { execFileSync(GH, ['auth', 'status'], { stdio: 'ignore' }); } catch { stop('Not signed in to GitHub: run gh auth login first.'); }

// The code on GitHub should be the code being released.
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
if (git('status', '--porcelain')) stop('There are changes that aren\'t committed. Commit and push first.');
try { if (git('rev-list', '--count', '@{u}..HEAD') !== '0') stop('There are commits that aren\'t pushed. Push first.'); } catch { stop('This branch isn\'t on GitHub yet. Push first.'); }

// "2.0.0-beta.2" → "Beta 2.2" (like the app's versionLabel)
const m = /^(\d+)\.\d+\.\d+-beta\.(\d+)$/.exec(version);
const title = m ? `Beta ${m[1]}.${m[2]}` : version.replace(/\.0$/, '');
const tag = `v${version}`;
console.log(`Releasing ${title} (${version})…`);

// FFmpeg goes in the installer (bin\ffmpeg.exe; downloaded once, not in the repo)
const ff = spawnSync(process.execPath, [path.join(__dirname, 'get-ffmpeg.js')], { cwd: root, stdio: 'inherit' });
if (ff.status !== 0 || !fs.existsSync(path.join(root, 'bin', 'ffmpeg.exe'))) stop('Couldn\'t get FFmpeg.');

// Build (with node directly, no shell: the folder path has spaces)
const builder = path.join(root, 'node_modules', 'electron-builder', 'cli.js');
const b = spawnSync(process.execPath, [builder, '--win', '--publish', 'never'], { cwd: root, stdio: 'inherit' });
if (b.status !== 0) stop('The build failed.');

const dist = path.join(root, 'dist');
const exe = path.join(dist, `Click-Track-Studio-Setup-${version}.exe`);
const files = [exe, `${exe}.blockmap`, path.join(dist, 'latest.yml')];
for (const f of files) if (!fs.existsSync(f)) stop(`Missing ${path.basename(f)} in dist.`);
if (!fs.readFileSync(files[2], 'utf8').includes(`version: ${version}`)) stop('latest.yml is for another version.');

let exists = true;
try { execFileSync(GH, ['release', 'view', tag, '-R', REPO], { stdio: 'ignore' }); } catch { exists = false; }
const notes = `Download **Click-Track-Studio-Setup-${version}.exe** below and run it. Installed copies update on their own.`;
const args = exists
  ? ['release', 'upload', tag, ...files, '--clobber', '-R', REPO]
  : ['release', 'create', tag, ...files, '--title', title, '--notes', notes, '--target', git('rev-parse', 'HEAD'), '-R', REPO];
const r = spawnSync(GH, args, { cwd: root, stdio: 'inherit' });
if (r.status !== 0) stop('Uploading to GitHub failed.');
if (exists) execFileSync(GH, ['release', 'edit', tag, '--title', title, '-R', REPO], { stdio: 'inherit' });
console.log(`Done: https://github.com/${REPO}/releases/tag/${tag}`);
