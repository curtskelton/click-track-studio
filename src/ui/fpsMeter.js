// fpsMeter.js — The playback frame counter in the Viewer's title bar.
//
// While playing it checks whether every frame of the sequence actually reaches the screen,
// or some get skipped because the computer can't keep up:
//   green  "29.97 fps" – no frames skipped: what you see is in time with the music. It shows
//                        the sequence's own rate, never more.
//   red    "22 fps"    – frames are being skipped (lag): this is how many made it, per second.
// It counts skipped frames rather than timing them, so the screen's own little timing
// wobbles don't make the number jump. (Playing slower, frames simply come slower; only
// skipped ones count, so 50% speed still reads in full.)
// When it's red, hits can look late or jumpy on screen, but that's only the picture: the
// music keeps its own clock, so taps are still recorded at the right moment and the hits
// are still in the right place. Stopped, it just shows the sequence's frame rate, dim.

import { store } from '../state/store.js';

const WINDOW_MS = 1000; // average over the last second
const STALL_MS = 400;   // playing, but nothing new on screen for this long: it's frozen

// isStale(): the Viewer's picture is behind (a video frame that hadn't loaded): that frame
// counts as skipped, so a Viewer stuck on old frames reads red even while the timeline
// keeps moving.
export function initFpsMeter({ engine, isStale = () => false }) {
  const el = document.getElementById('fps-meter');
  let lastFrame = null;
  let seen = [];      // { t, frame } for each new frame shown in the last second
  let shown = '';
  let wasPlaying = false;
  let lastNew = 0; // when a new, up-to-date frame last reached the screen

  // A freeze (nothing new drawn for a while, even no redraws at all) shows as lag too.
  setInterval(() => {
    if (!engine.playing || !wasPlaying || !lastNew) return;
    if (performance.now() - lastNew > STALL_MS) {
      seen = [];
      lastFrame = null;
      show('0 fps', 'lag', 'Playback stalled');
    }
  }, 200);

  function show(text, cls, title) {
    const key = `${text}|${cls}`;
    if (key === shown) return;
    shown = key;
    el.textContent = text;
    el.className = `fps-meter ${cls}`;
    el.title = title;
  }

  // Called after every timeline redraw (≈60 times a second while playing).
  function update() {
    const fps = store.project.settings.fps;
    const label = Number.isInteger(fps) ? fps : fps.toFixed(2);
    if (!engine.playing) {
      if (wasPlaying || !shown) { seen = []; lastFrame = null; lastNew = 0; }
      wasPlaying = false;
      show(`${label} fps`, 'idle', 'Playback frame rate. Green = smooth, red = dropping frames.');
      return;
    }
    wasPlaying = true;
    const now = performance.now();
    const frame = Math.floor(engine.currentTime() * fps);
    if (lastFrame !== null && frame < lastFrame) seen = []; // jumped back (loop, seek): start over
    if (!lastNew) lastNew = now;
    if (frame !== lastFrame && !isStale()) {
      seen.push({ t: now, frame });
      lastFrame = frame;
      lastNew = now;
    }
    while (seen.length && now - seen[0].t > WINDOW_MS) seen.shift();
    if (seen.length < 4) return; // wait for a fair count
    // Of the frames the playhead passed in the last second, how many were drawn?
    const passed = seen[seen.length - 1].frame - seen[0].frame;
    const drawn = seen.length - 1;
    if (passed <= 0) return;
    const share = Math.min(1, drawn / passed);
    const smooth = share >= 0.93;
    // All drawn: the sequence's own rate ("29.97 fps"). Some skipped: how many made it.
    const text = share >= 0.99 ? label : String(Math.min(Math.round(fps * share), Math.floor(fps)));
    show(`${text} fps`, smooth ? 'good' : 'lag', smooth ? 'Playing smoothly' : 'Dropping frames. Hit timing is unaffected.');
  }

  update();
  return { update };
}
