// videoProxies.js — The main process's video work (it needs FFmpeg, a free video tool
// that runs as a separate program). Used by main.js; the page asks for these through
// preload.js:
//
//   • findFfmpeg()      where FFmpeg is: CTS's own copy (bin/ffmpeg.exe) if it has one,
//                       otherwise one already on the computer (on the PATH)
//   • probe(file)       a video's size, exact frame rate, length, codec, transparency
//   • proxies           small "preview copies" of a video, so many videos can play in the
//                       Viewer without lag (the export always uses the ORIGINAL file)
//   • readFrame(…)      the bytes of one frame of a proxy
//
// New concept — proxies: your light passes are huge ProRes 4444 files that a web page
// can't even play. So FFmpeg makes three small copies of each, at 50%, 25% and 10% of the
// original's size (same shape), laid over black (they have no transparency). Each copy
// is a plain stack of JPEG pictures, one per frame, plus an "index" saying where each
// frame starts in the file. The Viewer then reads exactly the frame it needs, so it can
// show precisely the frame Premiere will, and jump anywhere instantly.
//
// STILL: before any of that, the video's first frame (as CTS plays it: its Start at
// frame) is saved as one full-size PNG (keeping its transparency), in about a second. The
// Viewer's "Still" proxy setting shows it instead of the video: the lightest of all.
//
// The smallest copy (Low) is made first, so the video can play soon. Then Medium and
// High are made together (reading the big original only once more). A copy that would be
// bigger than the size limit (Settings: 1 GB unless you change it) isn't made; its size
// is estimated from the Low one first, and FFmpeg is also told to stop at the limit.
//
// Proxies live in a "CTS Proxies" folder next to the project (or in the app's own data
// folder for a project that isn't saved yet). Each video's copies are named after it plus
// a short code made from its path, size and date, so a changed file gets new copies.

const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const crypto = require('node:crypto');

// ---------- FFmpeg ----------

let ffmpegPath; // found once
function findFfmpeg(appDir) {
  if (ffmpegPath !== undefined) return ffmpegPath;
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const candidates = [path.join(appDir, 'bin', exe)];
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'bin', exe));
  for (const dir of (process.env.PATH || '').split(path.delimiter)) if (dir) candidates.push(path.join(dir, exe));
  ffmpegPath = candidates.find((c) => {
    try { return fsSync.statSync(c).isFile(); } catch { return false; }
  }) || null;
  return ffmpegPath;
}

// Run FFmpeg. onLine(text) gets each progress / message line as it comes.
// Resolves { code, stdout, stderr }.
function run(args, { onLine, onStart } = {}) {
  return new Promise((resolve, reject) => {
    const ff = findFfmpeg(__dirname);
    if (!ff) {
      reject(new Error('FFmpeg wasn\'t found'));
      return;
    }
    const child = spawn(ff, args, { windowsHide: true });
    onStart?.(child);
    const out = [];
    let err = '';
    let partial = '';
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => {
      const text = d.toString();
      err += text;
      if (err.length > 200000) err = err.slice(-100000); // (keep the end only)
      if (!onLine) return;
      partial += text;
      const lines = partial.split(/[\r\n]+/);
      partial = lines.pop();
      for (const line of lines) onLine(line);
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout: Buffer.concat(out).toString(), stderr: err }));
  });
}

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

// ---------- What's in a video ----------

// { width, height, fpsNum, fpsDen, frames, seconds, codec, pixFmt, alpha } or throws.
async function probe(file) {
  // Reading 3 frames' timing (without decoding anything) gives the EXACT frame rate;
  // the text FFmpeg prints about the file gives the rest.
  const { stdout, stderr } = await run(['-hide_banner', '-i', file, '-map', '0:v:0', '-frames:v', '3', '-c', 'copy', '-f', 'framemd5', '-']);
  const video = /Stream #\d+:\d+[^:]*: Video: ([^\n]+)/.exec(stderr);
  if (!video) throw new Error('No video in this file');
  const line = video[1];
  const size = /(?:^|[ ,])(\d{2,5})x(\d{2,5})(?=[ ,\[]|$)/.exec(line);
  const parts = line.split(/,(?![^(]*\))/).map((s) => s.trim()); // (commas outside brackets)
  const codec = parts[0].replace(/\s*\([0-9a-z]{4} \/ 0x[0-9A-Fa-f]+\)/, '').trim(); // "prores (4444)"
  const pixFmt = (parts[1] || '').split('(')[0].trim();
  const alpha = /^(yuva|rgba|bgra|argb|abgr|gbrap|ya)/.test(pixFmt);
  // Frame rate from the timing: "#tb 0: 1/30000" and each frame's duration (1001).
  let fpsNum = 0;
  let fpsDen = 1;
  const tb = /#tb 0: (\d+)\/(\d+)/.exec(stdout);
  const first = stdout.split('\n').find((l) => /^\s*0,/.test(l));
  if (tb && first) {
    const dur = Number(first.split(',')[3]);
    if (dur > 0) {
      fpsNum = Number(tb[2]);
      fpsDen = Number(tb[1]) * dur;
    }
  }
  if (!fpsNum) { // (fallback: the "29.97 fps" FFmpeg prints)
    const f = /([\d.]+) fps/.exec(line);
    const v = f ? Number(f[1]) : 30;
    const ntsc = { 23.98: 24000, 23.976: 24000, 29.97: 30000, 59.94: 60000, 47.95: 48000, 119.88: 120000 }[v];
    if (ntsc) { fpsNum = ntsc; fpsDen = 1001; } else { fpsNum = Math.round(v * 1000); fpsDen = 1000; }
  }
  const g = gcd(fpsNum, fpsDen);
  fpsNum /= g;
  fpsDen /= g;
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(stderr);
  const seconds = d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0;
  return {
    width: size ? Number(size[1]) : 0,
    height: size ? Number(size[2]) : 0,
    fpsNum,
    fpsDen,
    frames: Math.max(1, Math.round((seconds * fpsNum) / fpsDen)), // (exact count comes with the Low proxy)
    seconds,
    codec,
    pixFmt,
    alpha,
  };
}

// ---------- Proxies ----------

const TIERS = ['low', 'medium', 'high'];
const QUALITY = { low: 8, medium: 6, high: 4 }; // JPEG quality (lower = better, bigger)
// ~How big each copy is per pixel compared with Low (bigger pictures squeeze a little
// better, which makes up for their better quality; measured on a ProRes light pass).
const QUALITY_SIZE = { low: 1, medium: 1.05, high: 1.1 };

// The three sizes: 50% (but at most 3840 wide), 25%, 10% of the original, same shape,
// never narrower than 320 (or the original), always even numbers.
function tierSizes(w, h) {
  const fit = (scale, cap) => {
    let tw = w * scale;
    if (cap && tw > cap) tw = cap;
    tw = Math.max(Math.min(320, w), tw);
    const th = (tw * h) / w;
    const even = (v) => Math.max(2, Math.round(v / 2) * 2);
    return { width: even(tw), height: even(th) };
  };
  return { high: fit(0.5, 3840), medium: fit(0.25), low: fit(0.1) };
}

// A short code for this exact file (path + size + last change), so a changed file gets
// new copies.
async function keyFor(file) {
  const st = await fs.stat(file);
  return crypto.createHash('sha1').update(`${path.resolve(file).toLowerCase()}|${st.size}|${Math.round(st.mtimeMs)}`).digest('hex').slice(0, 12);
}
const stemOf = (file) => path.basename(file).replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 60);
const names = (file, key, dir) => ({
  manifest: path.join(dir, `${stemOf(file)}.${key}.json`),
  tier: (t) => path.join(dir, `${stemOf(file)}.${key}.${t}.mjpeg`),
  index: (t) => path.join(dir, `${stemOf(file)}.${key}.${t}.idx.json`),
  still: (start) => path.join(dir, `${stemOf(file)}.${key}.still${start ? `-${start}` : ''}.png`),
});

// The copies already made for a video, looking in each folder: { dir, manifest } or null.
async function findProxies(file, dirs) {
  let key;
  try { key = await keyFor(file); } catch { return null; } // (the original is missing)
  for (const dir of dirs) {
    if (!dir) continue;
    try {
      const manifest = JSON.parse(await fs.readFile(names(file, key, dir).manifest, 'utf8'));
      for (const t of TIERS) { // (only copies whose files are really there)
        const tier = manifest.tiers?.[t];
        if (tier?.file && !(fsSync.existsSync(tier.file) && fsSync.existsSync(tier.index))) delete manifest.tiers[t];
      }
      for (const [start, still] of Object.entries(manifest.stills || {})) if (!fsSync.existsSync(still)) delete manifest.stills[start];
      return { dir, manifest };
    } catch { /* not in this folder */ }
  }
  return null;
}

// Where each frame starts in a proxy: FFmpeg lists every frame's size, in order.
async function indexOf(file) {
  const { stdout } = await run(['-hide_banner', '-f', 'mjpeg', '-i', file, '-c', 'copy', '-f', 'framemd5', '-']);
  const offsets = [0];
  for (const line of stdout.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const size = Number(line.split(',')[4]);
    if (size > 0) offsets.push(offsets[offsets.length - 1] + size);
  }
  const total = (await fs.stat(file)).size;
  if (offsets[offsets.length - 1] !== total) throw new Error('Couldn\'t index the proxy');
  return offsets; // frame i = bytes offsets[i] … offsets[i + 1]
}

// One job at a time (each one reads a huge original; two at once would just be slower).
const queue = [];
let busy = false;
let current = null; // { file, child }

// Make the missing copies of a video. send(event) reports to the page:
//   { type: 'still', file, start, still }  its first frame, as a PNG (made first)
//   { type: 'progress', file, stage: 'low' | 'medium+high', percent }
//   { type: 'tier', file, tier, info }    a copy is ready
//   { type: 'skipped', file, tier, reason }
//   { type: 'error', file, message }
//   { type: 'finished', file, dir, manifest }
function makeProxies(job, send) {
  if (queue.some((j) => j.file === job.file) || current?.file === job.file) return; // (already on it)
  queue.push(job);
  pump(send);
}

async function pump(send) {
  if (busy) return;
  const job = queue.shift();
  if (!job) return;
  busy = true;
  current = { file: job.file, child: null };
  try {
    await makeOne(job, send);
  } catch (err) {
    send({ type: 'error', file: job.file, message: err.message });
  }
  current = null;
  busy = false;
  pump(send);
}

async function makeOne({ file, dir, maxBytes, info, start = 0 }, send) {
  await fs.mkdir(dir, { recursive: true });
  const key = await keyFor(file);
  const n = names(file, key, dir);
  let manifest;
  try { manifest = JSON.parse(await fs.readFile(n.manifest, 'utf8')); } catch { manifest = null; }
  if (!manifest || manifest.key !== key) manifest = { source: file, key, frames: info.frames, alpha: info.alpha, tiers: {} };
  manifest.stills = manifest.stills || {};
  const sizes = tierSizes(info.width, info.height);
  const save = () => fs.writeFile(n.manifest, JSON.stringify(manifest, null, 1));
  // (Premultiplying lays the picture over black: see-through parts become black.)
  const pre = info.alpha ? 'format=yuva444p,premultiply=inplace=1,' : '';
  const scale = (t) => `scale=${sizes[t].width}:${sizes[t].height}:flags=area,format=yuvj420p`;
  const progress = (stage) => (line) => {
    const m = /frame=\s*(\d+)/.exec(line);
    if (m) send({ type: 'progress', file, stage, percent: Math.min(100, Math.round((100 * Number(m[1])) / Math.max(1, manifest.frames))) });
  };
  const finishTier = async (t) => {
    const index = await indexOf(n.tier(t));
    await fs.writeFile(n.index(t), JSON.stringify(index));
    const bytes = index[index.length - 1];
    manifest.tiers[t] = { file: n.tier(t), index: n.index(t), frames: index.length - 1, bytes, ...sizes[t] };
    return manifest.tiers[t];
  };

  // 0. The still: the first frame as CTS plays it (frame `start`), full size, as a PNG.
  //    Only that one frame is decoded, so it's quick even for a huge ProRes.
  const first = Math.max(0, Math.round(start) || 0);
  if (!manifest.stills[first] || !fsSync.existsSync(manifest.stills[first])) {
    const out = n.still(first);
    const pick = first ? ['-vf', `select=eq(n\\,${first})`] : [];
    const r = await run(['-hide_banner', '-y', '-i', file, '-map', '0:v:0', '-an', '-sn', '-dn', ...pick, '-frames:v', '1',
      '-c:v', 'png', '-pix_fmt', info.alpha ? 'rgba' : 'rgb24', '-f', 'image2', out], { onStart: (c) => { current.child = c; } });
    if (r.code === 0 && fsSync.existsSync(out)) {
      manifest.stills[first] = out;
      await save();
      send({ type: 'still', file, start: first, still: out });
    }
  }

  // 1. Low, on its own (so the video can play soon).
  if (!manifest.tiers.low?.file) {
    send({ type: 'progress', file, stage: 'low', percent: 0 });
    const r = await run(['-hide_banner', '-y', '-i', file, '-map', '0:v:0', '-an', '-sn', '-dn', '-vf', pre + scale('low'),
      '-c:v', 'mjpeg', '-q:v', String(QUALITY.low), '-f', 'mjpeg', n.tier('low')], { onLine: progress('low'), onStart: (c) => { current.child = c; } });
    if (r.code !== 0) throw new Error(lastLine(r.stderr) || 'FFmpeg couldn\'t read this video');
    const t = await finishTier('low');
    manifest.frames = t.frames; // the exact number of frames
    await save();
    send({ type: 'tier', file, tier: 'low', info: t, frames: t.frames });
  }

  // 2. Medium and High together, unless they'd be over the size limit.
  const low = manifest.tiers.low;
  const area = (t) => sizes[t].width * sizes[t].height;
  const want = [];
  for (const t of ['medium', 'high']) {
    if (manifest.tiers[t]?.file) continue;
    const estimate = Math.round(low.bytes * (area(t) / (low.width * low.height)) * QUALITY_SIZE[t]);
    if (estimate > maxBytes) {
      manifest.tiers[t] = { skipped: 'over the size limit', estimate };
      send({ type: 'skipped', file, tier: t, reason: manifest.tiers[t].skipped });
    } else {
      delete manifest.tiers[t];
      want.push(t);
    }
  }
  await save();
  if (want.length) {
    send({ type: 'progress', file, stage: want.join('+'), percent: 0 });
    // One read of the original, split into one scaled copy per size:
    //   [0:v]premultiply…,split=2[mediumIn][highIn];[mediumIn]scale…[medium];[highIn]scale…[high]
    const graph = want.length === 1
      ? `[0:v]${pre}${scale(want[0])}[${want[0]}]`
      : `[0:v]${pre}split=${want.length}${want.map((t) => `[${t}In]`).join('')};${want.map((t) => `[${t}In]${scale(t)}[${t}]`).join(';')}`;
    const args = ['-hide_banner', '-y', '-i', file, '-filter_complex', graph];
    for (const t of want) args.push('-map', `[${t}]`, '-an', '-c:v', 'mjpeg', '-q:v', String(QUALITY[t]), '-fs', String(maxBytes), '-f', 'mjpeg', n.tier(t));
    const r = await run(args, { onLine: progress(want.join('+')), onStart: (c) => { current.child = c; } });
    if (r.code !== 0) throw new Error(lastLine(r.stderr) || 'FFmpeg couldn\'t make the bigger proxies');
    for (const t of want) {
      let tier = null;
      try { tier = await finishTier(t); } catch { tier = null; }
      if (!tier || tier.frames < manifest.frames) {
        // Stopped at the size limit (or broken): not kept.
        await fs.rm(n.tier(t), { force: true });
        await fs.rm(n.index(t), { force: true });
        manifest.tiers[t] = { skipped: 'over the size limit' };
        send({ type: 'skipped', file, tier: t, reason: manifest.tiers[t].skipped });
      } else {
        send({ type: 'tier', file, tier: t, info: tier });
      }
    }
    await save();
  }
  send({ type: 'finished', file, dir, manifest });
}

const lastLine = (text) => String(text).trim().split(/[\r\n]+/).filter(Boolean).pop() || '';

// Delete a video's copies (in every folder given). The page re-makes them when needed.
async function clearProxies(file, dirs) {
  let key;
  try { key = await keyFor(file); } catch { key = null; }
  for (const dir of dirs) {
    if (!dir) continue;
    let list = [];
    try { list = await fs.readdir(dir); } catch { continue; }
    const stem = stemOf(file);
    for (const name of list) {
      if (name.startsWith(`${stem}.`) && (!key || name.includes(`.${key}.`))) await fs.rm(path.join(dir, name), { force: true });
    }
  }
}

// ---------- Reading frames ----------
// The page asks for one frame's bytes at a time; the files stay open for speed.
const open = new Map(); // file → FileHandle
async function readFrame(file, offset, length) {
  let fh = open.get(file);
  if (!fh) {
    if (open.size >= 48) { // (don't keep too many open)
      const [oldFile, oldFh] = open.entries().next().value;
      open.delete(oldFile);
      oldFh.close().catch(() => {});
    }
    fh = await fs.open(file, 'r');
    open.set(file, fh);
  }
  const buf = Buffer.alloc(length);
  await fh.read(buf, 0, length, offset);
  return buf;
}
function forget(file) {
  const fh = open.get(file);
  if (fh) {
    open.delete(file);
    fh.close().catch(() => {});
  }
}

function forgetAll() {
  for (const fh of open.values()) fh.close().catch(() => {});
  open.clear();
}

module.exports = { findFfmpeg, probe, findProxies, makeProxies, clearProxies, readFrame, forget, forgetAll, tierSizes, TIERS };
