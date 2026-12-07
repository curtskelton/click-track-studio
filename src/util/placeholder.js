// placeholder.js — The placeholder picture for a layer with no light pass picture yet:
// a frame in the layer's color with a soft checkerboard (two close tones of that color,
// in exact 100 × 100-pixel squares of the sequence, from the top-left corner, so you can
// see the frame's position and scale if you move it)
// and just the layer's name in the middle. The checkers are low-contrast on purpose: a
// strong grey checkerboard means "transparent" in Adobe apps, and overlapping layers in
// Lighten mode would turn busy. The same
// picture goes into the layer's nest in the Premiere export, and shows in the Viewer when
// the layer is set to "Use placeholder", so you can animate the timing before your real
// light passes exist.

const CHECKER_PX = 100; // one square, in the sequence's pixels

// An UN-SYNCED layer's placeholder is the negative of that: a dark frame with the same
// faint 100-pixel checkerboard in the layer's color, and "▶ name" in its color, so it's
// never mistaken for a regular light pass, here or in Premiere.

// Draw it on a 2D canvas context, filling width × height.
//   color  the layer's color (white unless you picked one)
//   name   the layer's name ("Lightpass 1")
//   scale  drawn pixels per sequence pixel (1 for the export; smaller when the Viewer draws
//          a shrunk copy), so the squares are always 100 sequence pixels
//   animation  true for an un-synced layer (the dark, striped look)
export function drawPlaceholder(g, { width, height, color, name, scale = 1, animation = false }) {
  if (animation) {
    drawAnimationPlaceholder(g, { width, height, color, name, scale });
    return;
  }
  g.save();
  g.fillStyle = color;
  g.fillRect(0, 0, width, height);
  // Every other square a little darker (the same color, 7% toward black).
  const square = CHECKER_PX * scale;
  g.fillStyle = 'rgba(0, 0, 0, 0.07)';
  for (let row = 0; row * square < height; row++) {
    for (let col = row % 2; col * square < width; col += 2) {
      g.fillRect(Math.round(col * square), Math.round(row * square), Math.round((col + 1) * square) - Math.round(col * square), Math.round((row + 1) * square) - Math.round(row * square));
    }
  }
  g.fillStyle = 'rgba(0, 0, 0, 0.5)';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const unit = Math.min(width, height);
  // As big as fits: about a tenth of the frame's height, smaller if the name is long.
  let size = Math.round(unit * 0.1);
  g.font = `600 ${size}px "Segoe UI", system-ui, sans-serif`;
  const room = width * 0.85;
  const w = g.measureText(name).width;
  if (w > room) {
    size = Math.max(1, Math.floor((size * room) / w));
    g.font = `600 ${size}px "Segoe UI", system-ui, sans-serif`;
  }
  g.fillText(name, width / 2, height / 2);
  g.restore();
}

function drawAnimationPlaceholder(g, { width, height, color, name, scale }) {
  g.save();
  g.fillStyle = '#0c0c0c';
  g.fillRect(0, 0, width, height);
  // Every other square faintly in the layer's color (100 sequence pixels, like the
  // regular placeholder's squares).
  const square = CHECKER_PX * scale;
  g.fillStyle = color;
  g.globalAlpha = 0.09;
  for (let row = 0; row * square < height; row++) {
    for (let col = row % 2; col * square < width; col += 2) {
      g.fillRect(Math.round(col * square), Math.round(row * square), Math.round((col + 1) * square) - Math.round(col * square), Math.round((row + 1) * square) - Math.round(row * square));
    }
  }
  g.globalAlpha = 1;
  // ▶ and the name, in the layer's color.
  const unit = Math.min(width, height);
  let size = Math.round(unit * 0.1);
  const label = `▶  ${name}`;
  g.font = `600 ${size}px "Segoe UI", system-ui, sans-serif`;
  const room = width * 0.85;
  const w = g.measureText(label).width;
  if (w > room) {
    size = Math.max(1, Math.floor((size * room) / w));
    g.font = `600 ${size}px "Segoe UI", system-ui, sans-serif`;
  }
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, width / 2, height / 2);
  g.restore();
}

// The placeholder as PNG file bytes (for the export).
export async function placeholderPng(opts) {
  const canvas = new OffscreenCanvas(opts.width, opts.height);
  drawPlaceholder(canvas.getContext('2d'), opts);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
}
