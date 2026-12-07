// previewEncoder.js — (main process) Export Video's video maker. The page draws every
// frame (export/previewExport.js) and hands each one over here, as raw pixels; FFmpeg
// turns them into an H.264 .mp4 preview that plays anywhere, with the song's audio laid
// under it (if asked for).
//
// New concept — a "pipe": FFmpeg reads the frames from its input as they come (no
// temporary image files). When it's busy, writing waits until it has room again
// ("backpressure"), so memory stays small however long the song is.
//
// Settings not chosen in the window follow Premiere's own defaults:
//   • H.264 like Premiere's "Match Source – High bitrate" preset: High profile, 1-pass VBR,
//     10 Mb/s (at most 12) for 1080p at 30 fps, scaled for other sizes / frame rates;
//     sound AAC 320 kb/s, 48 kHz
//   • color: Rec. 709 (HD), converted and labelled like Premiere's exports, so colors
//     look the same in Premiere, After Effects and players
//
// One export at a time.

const { spawn } = require('node:child_process');
const fs = require('node:fs');

let job = null; // { child, out, error, done (promise of the exit code), last (the last frame) }

// The FFmpeg command line. (Kept separate so it can be tested.)
//   width / height – the frame size (even numbers: H.264 needs them)
//   fpsNum / fpsDen – the frame rate, exactly (29.97 = 30000 / 1001)
//   audio – { path, start (s), duration (s), filter } or null: the song, from `start`,
//           `filter` choosing its music side (see previewExport.js)
function ffmpegArgs({ out, width, height, fpsNum, fpsDen, audio }) {
  const args = [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-framerate', `${fpsNum}/${fpsDen}`, '-i', 'pipe:0',
  ];
  if (audio) args.push('-ss', audio.start.toFixed(3), '-t', audio.duration.toFixed(3), '-i', audio.path);
  args.push('-map', '0:v');
  if (audio) {
    args.push('-map', '1:a');
    if (audio.filter) args.push('-af', audio.filter);
    args.push('-c:a', 'aac', '-b:a', '320k', '-ar', '48000');
  }
  // (No chapters or data tracks from the song file: a WAV's cue points would otherwise come
  // along as an empty "text" track.)
  args.push('-map_chapters', '-1', '-dn', '-sn');
  // Rec. 709 color, like Premiere: the RGB frames are turned into video colors with HD's
  // formula (FFmpeg's own default is the older SD one, which shifts colors a little), and
  // the file says so.
  args.push('-vf', 'scale=out_color_matrix=bt709:out_range=tv,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv');
  // H.264 like Premiere's "Match Source – High bitrate": 10 Mb/s (max 12) at 1080p30, scaled
  // by size and frame rate. yuv420p plays everywhere; faststart lets it start playing
  // straight away when streamed or dropped into a browser.
  const scale = (width * height * (fpsNum / fpsDen)) / (1920 * 1080 * 30);
  const mbps = (n) => `${Math.max(1, Math.round(n * scale * 10) / 10)}M`;
  args.push('-c:v', 'libx264', '-profile:v', 'high', '-preset', 'medium', '-b:v', mbps(10), '-maxrate', mbps(12), '-bufsize', mbps(24), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out);
  return args;
}

// Start an export. Throws if FFmpeg can't be started.
function start(ffmpeg, opts) {
  if (job) cancel();
  const child = spawn(ffmpeg, ffmpegArgs(opts), { windowsHide: true });
  const j = { child, out: opts.out, error: '' };
  child.stderr.on('data', (d) => { j.error = (j.error + d.toString()).slice(-4000); });
  child.stdin.on('error', () => { /* (FFmpeg quit early: its message is in j.error) */ });
  j.done = new Promise((resolve) => {
    child.on('error', (err) => { j.error += String(err.message || err); resolve(-1); });
    child.on('close', (code) => resolve(code));
  });
  job = j;
}

// One frame (raw RGBA bytes). Resolves once FFmpeg has room for the next.
function frame(bytes) {
  const j = job;
  if (!j || j.child.stdin.destroyed) return Promise.resolve(false);
  j.last = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength); // (kept for repeat())
  return write(j, j.last);
}

// The same frame again (nothing changed since the last one): no new pixels to send over.
function repeat() {
  const j = job;
  if (!j || !j.last || j.child.stdin.destroyed) return Promise.resolve(false);
  return write(j, j.last);
}

function write(j, buf) {
  return new Promise((resolve) => {
    const ok = j.child.stdin.write(buf);
    if (ok) resolve(true);
    else j.child.stdin.once('drain', () => resolve(true));
  });
}

// All frames are in: let FFmpeg finish the file. Resolves { ok, error }.
async function finish() {
  const j = job;
  if (!j) return { ok: false, error: 'No export running' };
  j.child.stdin.end();
  const code = await j.done;
  job = null;
  return code === 0 ? { ok: true } : { ok: false, error: j.error.trim() || `FFmpeg stopped (code ${code})` };
}

// Stop and throw the half-made file away.
function cancel() {
  const j = job;
  if (!j) return;
  job = null;
  try { j.child.stdin.destroy(); } catch { /* ignore */ }
  try { j.child.kill(); } catch { /* ignore */ }
  j.done.then(() => { try { fs.unlinkSync(j.out); } catch { /* never written */ } });
}

module.exports = { ffmpegArgs, start, frame, repeat, finish, cancel };
