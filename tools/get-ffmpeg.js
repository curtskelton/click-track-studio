// get-ffmpeg.js — Puts FFmpeg in bin\ (bin\ffmpeg.exe + its license), for the installer
// (package.json → build → extraResources) and for the folder version (npm start).
//
//   node tools/get-ffmpeg.js
//
// FFmpeg is the free video tool CTS uses for light pass videos and Export Video (see
// videoProxies.js → findFfmpeg). It's too big for the GitHub repo (bin\ isn't committed),
// so this downloads one exact version from gyan.dev (the Windows builds ffmpeg.org links
// to), checks it against the checksum below and unzips just what's needed. Does nothing
// if bin\ already has this version. To move to a newer FFmpeg: change VERSION and SHA256
// (gyan.dev/ffmpeg/builds lists both), run this, test Export Video.
//
// The "essentials" build includes what CTS needs: H.264 (libx264), AAC, ProRes and the
// common video formats. It's GPL v3 licensed; its license goes along in bin\.

const https = require('node:https');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const VERSION = '9.1';
const SHA256 = 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd';
const URL = `https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-${VERSION}-essentials_build.zip`;

const root = path.join(__dirname, '..');
const bin = path.join(root, 'bin');
const stamp = path.join(bin, 'FFMPEG-VERSION.txt');

function download(url, file, redirects = 5) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'click-track-studio-build' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        resolve(download(new globalThis.URL(res.headers.location, url).href, file, redirects - 1));
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`Download failed: HTTP ${res.statusCode}`)); return; }
      const total = Number(res.headers['content-length']) || 0;
      let got = 0; let shown = -1;
      res.on('data', (d) => {
        got += d.length;
        const pct = total ? Math.floor((got / total) * 10) * 10 : -1;
        if (pct !== shown) { shown = pct; if (pct >= 0) process.stdout.write(`  ${pct}%`); }
      });
      const out = fs.createWriteStream(file);
      res.pipe(out);
      out.on('finish', () => { process.stdout.write('\n'); resolve(); });
      out.on('error', reject);
      res.on('error', reject);
    }).on('error', reject);
  });
}

async function main() {
  if (fs.existsSync(path.join(bin, 'ffmpeg.exe')) && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8').trim() === VERSION) {
    console.log(`FFmpeg ${VERSION} is already in bin\\.`);
    return;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cts-ffmpeg-'));
  try {
    const zip = path.join(tmp, 'ffmpeg.zip');
    console.log(`Downloading FFmpeg ${VERSION} (about 120 MB)…`);
    await download(URL, zip);
    const sum = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
    if (sum !== SHA256) throw new Error(`The download doesn't match its checksum (got ${sum}). Not using it.`);
    const unzipped = path.join(tmp, 'x');
    fs.mkdirSync(unzipped);
    // (Windows' own tar unzips .zip files)
    const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    execFileSync(tar, ['-xf', zip, '-C', unzipped], { stdio: 'inherit' });
    const top = path.join(unzipped, fs.readdirSync(unzipped)[0]);
    fs.mkdirSync(bin, { recursive: true });
    fs.copyFileSync(path.join(top, 'bin', 'ffmpeg.exe'), path.join(bin, 'ffmpeg.exe'));
    fs.copyFileSync(path.join(top, 'LICENSE'), path.join(bin, 'FFMPEG-LICENSE.txt'));
    fs.writeFileSync(stamp, `${VERSION}\n`);
    console.log(`FFmpeg ${VERSION} is in bin\\.`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((err) => { console.error(String(err.message || err)); process.exit(1); });
