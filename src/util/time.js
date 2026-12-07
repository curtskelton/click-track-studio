// time.js — Converting between seconds, frames and timecode text.
//
// Everything here lives on whole frames, like in Premiere: a hit always starts exactly
// on a frame. Hit times are stored in seconds, but always as frame ÷ fps. These
// helpers convert between seconds, frames and timecode.

export const FPS_OPTIONS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];

export function secondsToFrames(seconds, fps) {
  return Math.round(seconds * fps);
}

export function framesToSeconds(frames, fps) {
  return frames / fps;
}

// Move a time to the nearest frame. Exactly halfway goes to the EARLIER frame.
export function snapToFrame(seconds, fps) {
  return Math.max(0, Math.ceil(seconds * fps - 0.5 - 1e-9)) / fps;
}

// Move a time to the frame it falls in (the one at or before it). Used for taps, and for
// anything that lands on a beat marker: a beat between two frames goes to the earlier
// one, so the light lands on time or a hair before the sound, never after it. (A frame
// early looks right; a frame late looks out of sync.)
export function floorToFrame(seconds, fps) {
  return Math.max(0, Math.floor(seconds * fps + 1e-6)) / fps;
}

// The frame a time falls in (at or before it), as a frame number. Section labels and the
// loop sit EXACTLY on their beat (usually between two frames); this is the frame they
// belong to, the same frame a hit on that beat starts on. (A time already on a frame
// gives that frame.)
export function frameAt(seconds, fps) {
  return Math.max(0, Math.floor(seconds * fps + 1e-6));
}

// Which frame a (frame-aligned) time is on: 2.5 s at 30 fps → 75.
export function frameOf(seconds, fps) {
  return Math.round(seconds * fps);
}

const pad = (n) => String(n).padStart(2, '0');

// 75.5 s at 30 fps → "00:01:15:15" (hours:minutes:seconds:frames, non-drop-frame)
export function formatTimecode(seconds, fps) {
  const base = Math.round(fps);
  let f = Math.max(0, Math.round(seconds * fps));
  const ff = f % base;
  f = Math.floor(f / base);
  const ss = f % 60;
  f = Math.floor(f / 60);
  const mm = f % 60;
  const hh = Math.floor(f / 60);
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}

// 75.5 → "1:15" (decimals = 0) or "1:15.50" (decimals = 2)
export function formatClock(seconds, decimals = 0) {
  const neg = seconds < 0;
  const s = Math.abs(seconds);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  const secText = decimals > 0 ? rest.toFixed(decimals).padStart(3 + decimals, '0') : pad(Math.floor(rest));
  return `${neg ? '-' : ''}${m}:${secText}`;
}
