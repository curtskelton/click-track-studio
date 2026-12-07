// sectionStrip.js — Draws the song sections strip (the thin colored bands along the
// very top of the timeline), the loop band in the ruler and the time selection, and
// works out what the mouse is over there. timeline.js calls these; the edits themselves live in
// state/sections.js.
//
// `tl` is the Timeline (for xAt / tAt / sizes), `geo` holds the strip and ruler
// positions: { stripH, rulerY, rulerH, headerW, lanesTop }.

import { store } from '../state/store.js';
import { sectionSpans, getLoop, hasLoopRange } from '../state/sections.js';

const SANS = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
const EDGE_PX = 5; // how close (pixels) counts as "on an edge"

// "#5b8bd9" + 0.2 → "rgba(91,139,217,0.2)"
export function withAlpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// The sections' bands across the top. Each band has a colored line along its top and
// a thin mark at both ends (the handles you drag).
export function drawSectionStrip(tl, geo) {
  const g = tl.g;
  const { stripH, headerW } = geo;
  g.fillStyle = '#101010';
  g.fillRect(headerW, 0, tl.w - headerW, stripH);
  const spans = sectionSpans(store.project);
  if (!spans.length) {
    g.fillStyle = '#3a3a3a';
    g.font = `10px ${SANS}`;
    g.fillText('Double-click to add a section', headerW + 10, stripH - 5);
    return;
  }
  g.save();
  g.beginPath();
  g.rect(headerW, 0, tl.w - headerW, stripH);
  g.clip();
  g.font = `600 10px ${SANS}`;
  const hover = tl.sectionHover; // { id, kind } under the mouse, if any
  for (const span of spans) {
    const xs = tl.xAt(span.start);
    const xe = tl.xAt(span.end);
    if (xe < headerW || xs > tl.w) continue;
    const color = span.section.color;
    const x0 = Math.max(headerW, Math.round(xs));
    const x1 = Math.min(tl.w, Math.round(xe));
    const hot = hover && hover.id === span.section.id;
    g.fillStyle = withAlpha(color, hot ? 0.26 : 0.17);
    g.fillRect(x0, 0, x1 - x0, stripH);
    g.fillStyle = color;
    g.fillRect(x0, 0, x1 - x0, 2); // the colored line along the top
    // Both ends: a thin line, a thicker one when the mouse is on it.
    if (xs >= headerW) g.fillRect(Math.round(xs), 0, hot && hover.kind !== 'end' && hover.kind !== 'body' ? 3 : 1, stripH);
    if (xe <= tl.w) g.fillRect(Math.round(xe) - (hot && hover.kind === 'end' ? 3 : 1), 0, hot && hover.kind === 'end' ? 3 : 1, stripH);
    // The name stays readable when the start has scrolled off to the left.
    const room = x1 - x0 - 12;
    if (room > 14 && tl.renaming?.sectionId !== span.section.id) {
      g.fillStyle = 'rgba(235,235,235,0.88)';
      g.fillText(fit(g, span.section.name, room), x0 + 6, stripH - 5);
    }
  }
  // Alt+dragging a section: its copy, following the mouse (see-through, dashed outline).
  const ghost = tl.sectionGhost;
  if (ghost) {
    const x0 = Math.round(tl.xAt(ghost.start));
    const x1 = Math.round(tl.xAt(ghost.end));
    g.fillStyle = withAlpha(ghost.color, 0.35);
    g.fillRect(x0, 0, x1 - x0, stripH);
    g.strokeStyle = ghost.color;
    g.setLineDash([4, 3]);
    g.strokeRect(x0 + 0.5, 0.5, x1 - x0 - 1, stripH - 1);
    g.setLineDash([]);
    g.fillStyle = '#ffffff';
    if (x1 - x0 > 26) g.fillText(fit(g, `+ ${ghost.name}`, x1 - x0 - 12), Math.max(x0, headerW) + 6, stripH - 5);
  }
  g.restore();
}

// A faint line in each section's color down through the rows, at its start and end.
export function drawSectionLines(tl, geo) {
  const g = tl.g;
  for (const span of sectionSpans(store.project)) {
    g.fillStyle = withAlpha(span.section.color, 0.28);
    for (const t of [span.start, span.end]) {
      const x = Math.round(tl.xAt(t));
      if (x < geo.headerW || x > tl.w) continue;
      g.fillRect(x, geo.stripH, 1, tl.h - geo.stripH);
    }
  }
}

// The loop: while it's on, a green band in the ruler and everything outside it dimmed a
// little. Off: nothing shows.
export function drawLoop(tl, geo) {
  if (!hasLoopRange()) return;
  const g = tl.g;
  const loop = getLoop();
  if (!loop.on) return; // (Loop off: nothing shows, not even a grey band)
  const { rulerY, rulerH, headerW, lanesTop } = geo;
  const xs = tl.xAt(loop.start);
  const xe = tl.xAt(loop.end);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  if (xs > headerW) g.fillRect(headerW, lanesTop, Math.min(xs, tl.w) - headerW, tl.h - lanesTop);
  if (xe < tl.w) g.fillRect(Math.max(headerW, xe), lanesTop, tl.w - Math.max(headerW, xe), tl.h - lanesTop);
  if (xe < headerW || xs > tl.w) return;
  const x0 = Math.max(headerW, xs);
  const x1 = Math.min(tl.w, xe);
  g.fillStyle = 'rgba(52,192,98,0.2)';
  g.fillRect(x0, rulerY + rulerH - 9, x1 - x0, 8);
  g.fillStyle = '#34c062';
  for (const x of [xs, xe]) {
    if (x < headerW || x > tl.w) continue;
    g.fillRect(Math.round(x) - 1, rulerY + 2, 2, rulerH - 3);
  }
}

// The time selection (right-drag across the top; see state/timeRanges.js): a light band
// in the ruler, thin light lines at its ends, and everything under it lightened a little.
export function drawTimeRanges(tl, geo, ranges) {
  if (!ranges.length) return;
  const g = tl.g;
  const { stripH, rulerY, rulerH, headerW } = geo;
  const below = rulerY + rulerH;
  for (const r of ranges) {
    const xs = tl.xAt(r.start);
    const xe = tl.xAt(r.end);
    if (xe < headerW || xs > tl.w) continue;
    const x0 = Math.max(headerW, xs);
    const x1 = Math.min(tl.w, xe);
    g.fillStyle = 'rgba(255,255,255,0.045)';
    g.fillRect(x0, below, x1 - x0, tl.h - below);
    g.fillStyle = 'rgba(255,255,255,0.17)';
    g.fillRect(x0, rulerY, x1 - x0, rulerH - 10);
    for (const x of [xs, xe]) {
      if (x < headerW || x > tl.w) continue;
      g.fillStyle = 'rgba(255,255,255,0.7)';
      g.fillRect(Math.round(x), stripH, 1, below - stripH);
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.fillRect(Math.round(x), below, 1, tl.h - below);
    }
  }
}

// What's under the mouse in the sections strip:
//   { kind: 'start' | 'end', span }      – on one end of a section (drag to move it)
//   { kind: 'both', span, partner }      – where two sections touch (drags both)
//   { kind: 'body', span }               – inside a section (drag to move it, click to jump)
//   null                                 – an empty part of the strip
export function sectionHitAt(tl, geo, x, y) {
  if (y < 0 || y >= geo.stripH || x < geo.headerW) return null;
  const spans = sectionSpans(store.project);
  const fps = store.project.settings.fps;
  let best = null;
  spans.forEach((span, i) => {
    for (const kind of ['start', 'end']) {
      const ex = tl.xAt(span[kind]);
      const d = Math.abs(x - ex);
      if (d > EDGE_PX) continue;
      // A very narrow section: the half you point at decides which end.
      const mid = (tl.xAt(span.start) + tl.xAt(span.end)) / 2;
      if (kind === 'start' && x > mid && tl.xAt(span.end) - tl.xAt(span.start) < 2 * EDGE_PX) continue;
      if (kind === 'end' && x < mid && tl.xAt(span.end) - tl.xAt(span.start) < 2 * EDGE_PX) continue;
      if (!best || d < best.d) best = { kind, span, d, i };
    }
  });
  if (best) {
    // Is the next (or previous) section touching at this point?
    const touching = (a, b) => a && b && Math.round(a.end * fps) === Math.round(b.start * fps);
    if (best.kind === 'end' && touching(spans[best.i], spans[best.i + 1])) return { kind: 'both', span: best.span, partner: spans[best.i + 1] };
    if (best.kind === 'start' && touching(spans[best.i - 1], spans[best.i])) return { kind: 'both', span: spans[best.i - 1], partner: best.span };
    return { kind: best.kind, span: best.span };
  }
  const t = tl.tAt(x);
  for (const span of spans) if (t >= span.start && t < span.end) return { kind: 'body', span };
  return null;
}

// Is the mouse on one of the loop's edges in the ruler? Returns 'start', 'end' or null.
// (Loop off: it isn't shown, so its edges can't be grabbed.)
export function loopEdgeAt(tl, geo, x, y) {
  if (!hasLoopRange() || !getLoop().on || y < geo.rulerY || y >= geo.rulerY + geo.rulerH || x < geo.headerW) return null;
  const loop = getLoop();
  const ds = Math.abs(x - tl.xAt(loop.start));
  const de = Math.abs(x - tl.xAt(loop.end));
  if (Math.min(ds, de) > EDGE_PX) return null;
  return ds <= de ? 'start' : 'end';
}

// Shorten text with "…" so it fits in maxWidth pixels.
function fit(g, text, maxWidth) {
  if (g.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && g.measureText(s + '…').width > maxWidth) s = s.slice(0, -1);
  return s + '…';
}
