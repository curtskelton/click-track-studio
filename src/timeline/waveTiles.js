// waveTiles.js — Draws the timeline's waveforms (song, click track, stems) without lag.
//
// Drawing a waveform means thousands of thin bars, too slow to do on every screen refresh
// on a big, sharp monitor. So each waveform is cut into narrow STRIPS (512 screen pixels
// wide). Each strip is drawn once into an off-screen picture and then simply copied onto
// the timeline every frame, which is very fast.
//
// New strips are needed when you scroll, zoom, resize, or mute / solo (the color
// changes). To never freeze the screen, only a few milliseconds per frame are spent
// drawing new strips; the rest wait for the next frames:
//   • While playing, the strips for the NEXT page are prepared ahead of time, a little
//     each frame, so when the timeline jumps to keep up with the playhead they're ready.
//   • After zooming, the old strips are STRETCHED to the new zoom right away (a bit soft
//     for a moment), and sharp ones replace them over the next few frames.
//
// Zoomed in far (past the peaks' 200 a second), each peak is a few pixels wide, so the
// waveform looks a little blocky. (V1.5 drew those strips from the samples for full
// detail; the 2.0 Beta went back to the peaks only, 2026-12-06: the detail made the
// timeline lag.)
//
// Rectified (View → Rectified Waveforms): only the top half, standing on the bottom of
// the row (the two halves are the same for a mono song).
//
// New concept — "time budget": instead of doing all the work at once (and making the
// picture stutter), do at most a few milliseconds of it per frame and continue next frame.

const TILE = 512;      // width of one strip, in screen pixels
const BUDGET_MS = 5;   // most time per frame spent drawing new strips

export class WaveTiles {
  constructor() {
    this.sets = new WeakMap(); // waveform data → { cur, old } sets of strips
    this.budgetEnd = 0;
    this.unfinished = false;   // true if some strip in view still needs drawing
  }

  // Call at the start of every timeline frame.
  startFrame() {
    this.budgetEnd = performance.now() + BUDGET_MS;
    this.unfinished = false;
  }

  // Draw waveform `pk` in the area left…left+width (screen pixels), rows y0…y0+h.
  // view = { left, width, scrollX, pps (pixels per second), dpr (screen sharpness),
  // rectified (top half only) }.
  draw(g, pk, view, y0, h, color, playing) {
    const { left, width, scrollX, pps, dpr } = view;
    const rectified = Boolean(view.rectified);
    const key = `${pps}|${dpr}|${h}|${color}|${rectified}`;
    let e = this.sets.get(pk);
    if (!e) {
      e = { cur: null, old: null };
      this.sets.set(pk, e);
    }
    if (!e.cur || e.cur.key !== key) {
      // Zoom / size / color changed: start a new set, keeping the old one to stretch
      // until the new strips are drawn (the most complete one, if zooming in steps).
      if (e.cur && e.cur.tiles.size && (e.cur.complete || !e.old)) e.old = e.cur;
      e.cur = { key, pps, dpr, h, color, rectified, tiles: new Map(), complete: false };
    }
    const set = e.cur;
    const songPx = (pk.data.length / pk.rate) * pps;
    const k0 = Math.max(0, Math.floor((scrollX * pps) / TILE));
    const k1 = Math.min(Math.floor((scrollX * pps + width) / TILE), Math.floor(songPx / TILE));
    // Where strip k goes, on whole real pixels so neighbouring strips meet without a seam.
    const xOf = (k) => Math.round((left + k * TILE - scrollX * pps) * dpr) / dpr;

    g.save();
    g.beginPath();
    g.rect(left, y0, width, h);
    g.clip();
    let complete = true;
    for (let k = k0; k <= k1; k++) {
      let tile = set.tiles.get(k);
      // Draw a missing strip now if there's time left this frame, or if we're stopped and
      // have nothing to show instead (then a short wait is better than a gap).
      if (!tile && (performance.now() < this.budgetEnd || (!playing && !e.old))) {
        tile = this.render(pk, k, set);
        set.tiles.set(k, tile);
      }
      const x = xOf(k);
      const w = xOf(k + 1) - x;
      if (tile) g.drawImage(tile, x, y0, w, h);
      else {
        complete = false;
        if (e.old) this.stretch(g, e.old, view, x, x + w, y0, h);
      }
    }
    g.restore();
    set.complete = complete;
    if (complete) e.old = null; // everything in view is sharp: the stretched copy can go
    else this.unfinished = true;

    // While playing, prepare one strip of the next page per frame (if there's time).
    if (playing && complete) {
      const ahead = Math.ceil(width / TILE) + 1;
      for (let k = k1 + 1; k <= Math.min(k1 + ahead, Math.floor(songPx / TILE)); k++) {
        if (set.tiles.has(k)) continue;
        if (performance.now() < this.budgetEnd) set.tiles.set(k, this.render(pk, k, set));
        break;
      }
    }

    // Forget strips far from view, so zooming far in doesn't fill up memory.
    const keep = Math.ceil(width / TILE) + 2;
    if (set.tiles.size > keep * 4) {
      for (const k of set.tiles.keys()) if (k < k0 - keep || k > k1 + keep * 2) set.tiles.delete(k);
    }
  }

  // Draw strip k of a waveform into its own small off-screen picture.
  render(pk, k, set) {
    const { pps, dpr, h, color, rectified } = set;
    const canvas = new OffscreenCanvas(Math.round(TILE * dpr), Math.max(1, Math.round(h * dpr)));
    const og = canvas.getContext('2d');
    og.setTransform(dpr, 0, 0, dpr, 0, 0);
    const t0 = (k * TILE) / pps;
    const mid = h / 2;
    const amp = (h / 2 - 4) / pk.max;
    // Rectified: bars stand on the bottom of the row, twice as tall.
    const base = h - 2;
    const ampR = (h - 6) / pk.max;
    const path = new Path2D();
    for (let x = 0; x < TILE; x++) {
      const i0 = Math.max(0, Math.floor((t0 + x / pps) * pk.rate));
      if (i0 >= pk.data.length) break;
      const i1 = Math.min(pk.data.length, Math.max(i0 + 1, Math.floor((t0 + (x + 1) / pps) * pk.rate)));
      let m = 0;
      for (let i = i0; i < i1; i++) if (pk.data[i] > m) m = pk.data[i];
      if (rectified) {
        const hh = Math.max(0.5, m * ampR);
        path.rect(x, base - hh, 1, hh);
      } else {
        const hh = Math.max(0.5, m * amp);
        path.rect(x, mid - hh, 1, hh * 2);
      }
    }
    og.fillStyle = color;
    og.fill(path);
    return canvas;
  }

  // Fill the screen area x0…x1 with the old set's strips, stretched to the current zoom.
  stretch(g, old, view, x0, x1, y0, h) {
    const { left, scrollX, pps } = view;
    g.save();
    g.beginPath();
    g.rect(x0, y0, x1 - x0, h);
    g.clip();
    const scale = pps / old.pps;
    for (const [j, tile] of old.tiles) {
      const x = left + ((j * TILE) / old.pps - scrollX) * pps;
      const w = TILE * scale;
      if (x + w <= x0 || x >= x1) continue;
      g.drawImage(tile, x, y0, w, h);
    }
    g.restore();
  }
}
