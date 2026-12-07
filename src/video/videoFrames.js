// videoFrames.js — Which frame of a light pass video shows when. The Viewer and the
// Premiere export both use this, so what you see here is what Premiere plays.
//
// Inside a layer's nest the video sits from the nest's first frame:
//   • Start at frame: the video starts from that frame of itself (its "in" point).
//   • Loop: when it ends, another copy starts right away, again and again. Each copy
//     starts on a whole frame of the sequence (Premiere can only place clips on frames).
//
// Different frame rates (tested in Premiere): a video plays at its own real speed, and on
// each sequence frame Premiere shows the video frame that's playing at that moment,
// rounded DOWN:   video frame = in point + floor(frames into the clip × video fps ÷ sequence fps)
// e.g. a 24 fps video in a 30 fps sequence: 0 0 1 2 3 4 4 5 6… (some frames shown twice),
//      a 30 fps video in a 24 fps sequence: 0 1 2 3 5 6 7 8 10… (some skipped).
// A looped copy restarts that count at its own first frame.
//
// The video's info is { fpsNum, fpsDen, frames, start, loop, width, height, … }: its frame
// rate as an exact fraction (29.97 is 30000/1001), how many frames it has, and the two
// Video settings.

export const videoFps = (v) => v.fpsNum / v.fpsDen;

// How many of the video's frames one copy plays (from Start at frame to its end).
export const copyFrames = (v) => Math.max(1, v.frames - clampStart(v));
const clampStart = (v) => Math.min(Math.max(0, Math.round(v.start || 0)), Math.max(0, v.frames - 1));

// Where copy c starts, in the nest's frames (sequence frame rate seqFps).
export function copyStart(v, c, seqFps) {
  return Math.round((c * copyFrames(v) * seqFps) / videoFps(v));
}

// The video frame the nest shows on its frame n, or null (before the start, or after
// the end when it doesn't loop).
export function videoFrameAt(v, n, seqFps) {
  if (!(n >= 0) || !v?.frames) return null;
  const r = videoFps(v) / seqFps;
  let c = 0;
  if (v.loop) {
    c = Math.max(0, Math.floor((n * r) / copyFrames(v)));
    while (c > 0 && copyStart(v, c, seqFps) > n) c--;
    while (copyStart(v, c + 1, seqFps) <= n) c++;
  } else if (n >= copyStart(v, 1, seqFps)) {
    return null;
  }
  const k = n - copyStart(v, c, seqFps);
  return Math.min(v.frames - 1, clampStart(v) + Math.floor(k * r + 1e-9));
}

// The video's copies in a nest nestFrames long, as Premiere clips:
// [{ start, end } (nest frames), { in, out } (the video's own frames)].
export function nestCopies(v, nestFrames, seqFps) {
  const out = [];
  const r = videoFps(v) / seqFps;
  const inF = clampStart(v);
  for (let c = 0; ; c++) {
    const start = copyStart(v, c, seqFps);
    if (start >= nestFrames || (c > 0 && !v.loop)) break;
    const full = copyStart(v, c + 1, seqFps);
    const end = Math.min(full, nestFrames);
    // A whole copy runs to the video's end; one cut short by the nest's end only as far
    // as it's seen.
    const outF = end === full ? v.frames : Math.min(v.frames, inF + Math.ceil((end - start) * r));
    if (end > start) out.push({ start, end, in: inF, out: outF });
    if (c > 100000) break; // (safety)
  }
  return out;
}

// "29.97", "24", "23.976": a frame rate as people write it.
export function fpsText(fps) {
  const named = [[24000 / 1001, '23.976'], [30000 / 1001, '29.97'], [60000 / 1001, '59.94'], [48000 / 1001, '47.952'], [120000 / 1001, '119.88']];
  for (const [value, text] of named) if (Math.abs(fps - value) < 0.0005) return text;
  return String(Math.round(fps * 1000) / 1000);
}

// Does the video's frame rate differ from the sequence's (even a little, like 29.97 vs 30)?
export const fpsMismatch = (v, seqFps) => Math.abs(videoFps(v) - seqFps) > 1e-6;

// The red warning text for a mismatch (or '' when they match).
export function mismatchText(v, seqFps) {
  if (!fpsMismatch(v, seqFps)) return '';
  const vf = videoFps(v);
  const near = Math.abs(vf - seqFps) < 0.1; // 29.97 vs 30, 23.976 vs 24
  return `Video is ${fpsText(vf)} fps, project is ${fpsText(seqFps)} fps. `
    + (near
      ? `Frames will drift (about 1 every ${Math.round(1 / Math.abs(vf - seqFps))} s).`
      : `Frames will be ${vf < seqFps ? 'repeated' : 'skipped'}.`);
}

// A layer's video, tidied (from a saved file, say), or null:
// { path, width, height, fpsNum, fpsDen, frames, codec, alpha, loop, start }.
export function cleanVideo(v) {
  if (!v || typeof v.path !== 'string' || !v.path) return null;
  const pos = (n, def) => (Number.isFinite(n) && n > 0 ? n : def);
  const frames = Math.round(pos(v.frames, 1));
  return {
    path: v.path,
    width: Math.round(pos(v.width, 1920)),
    height: Math.round(pos(v.height, 1080)),
    fpsNum: pos(v.fpsNum, 30),
    fpsDen: pos(v.fpsDen, 1),
    frames,
    codec: typeof v.codec === 'string' ? v.codec : '',
    alpha: Boolean(v.alpha),
    loop: Boolean(v.loop),
    start: Math.min(Math.max(0, Math.round(Number(v.start) || 0)), frames - 1),
  };
}
