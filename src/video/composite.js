// composite.js — Mixes one frame's layers onto a canvas the way Premiere does, groups
// included. The Viewer (ui/viewerPanel.js) and Export Video (export/previewExport.js)
// both use it, so they always match each other, and Premiere.
//
// New concept — a group is a NEST: its layers are mixed on a separate, empty
// (transparent) picture first, each with its own blend mode; then that picture is
// blended into the frame with the GROUP's own blend mode. Inside the nest, the blending
// is the ordinary kind (the web's standard "compositing and blending" rules, which the
// canvas follows): a Lighten / Screen / Add layer over an empty part of the nest simply
// shows as it is, and over another layer it blends with it. That's what Premiere does
// too: checked side by side with the "Group Nest Test" (PREMIERE TESTING folder), case
// by case, including a layer blending over one that's fading in.
// Layers that aren't in a group are drawn straight onto the frame, as before.
// A group set to Lighten, Screen or Add has a BLACK SOLID at the bottom of its nest in
// Premiere (so its layers' fades work there, see solidUnder in util/blendModes.js), so
// here it's mixed on black instead of on nothing: that's what Premiere then shows.
//
// Premiere's way, quirks included, so CTS looks exactly like the imported XML:
//   • A blended layer's NEST holds its picture at the layer's own opacity OVER A BLACK
//     SOLID. So the picture is first laid over black at that opacity ("flattened"), and
//     only then is that whole frame blended in, at the hit's fade. (For Lighten at under
//     100% that's a little darker than fading the picture itself would be.)
//   • In a nest with nothing at the bottom (a Normal group), a blended clip with nothing
//     under it IGNORES ITS OPACITY in Premiere: it shows at full strength, so its fades
//     don't show (it pops on and off). Here too: the first blended layer drawn into such
//     a group, with nothing lit under it, is drawn at full strength.
//
// items, bottom first: { pic (something drawImage takes) or solid ('#rrggbb'),
//   x, y, w, h (where it goes), alpha (0–1: the clip's opacity, the hit's fade), inner
//   (0–1: the layer's opacity inside its nest; 1 if missing), flat (true: over black
//   inside its nest), mode (canvas blend), group (id or null) }
// The frame `g` should already be cleared to black.

const NORMAL = 'source-over'; // (the canvas's name for Normal)

// scratch: an object kept between frames, holding the spare canvas groups are mixed on.
// groupSolids: group id → the color its nest starts from (null / missing: nothing).
export function compositeFrame(g, items, { width, height, groupModes, groupSolids = null, scratch }) {
  const sz = { width, height, scratch };
  let i = 0;
  while (i < items.length) {
    const gid = items[i].group ?? null;
    if (gid == null) {
      paint(g, items[i], sz); // (the frame starts black: always something under)
      i++;
      continue;
    }
    // The group's layers (they always sit together), mixed on their own…
    let j = i;
    while (j < items.length && items[j].group === gid) j++;
    const nest = mixNest(items.slice(i, j), sz, groupSolids?.get(gid) || null);
    // …then the whole group, with the group's blend mode.
    g.globalCompositeOperation = groupModes?.get(gid) || 'lighten';
    g.globalAlpha = 1;
    g.drawImage(nest, 0, 0, width, height);
    i = j;
  }
  g.globalCompositeOperation = NORMAL;
  g.globalAlpha = 1;
}

// One group's layers on an empty (transparent) picture, or on `under` (a color: the
// solid at the bottom of its nest). Returns that canvas.
function mixNest(list, sz, under = null) {
  const { width, height, scratch } = sz;
  if (!scratch.buf || scratch.buf.width !== width || scratch.buf.height !== height) scratch.buf = new OffscreenCanvas(width, height);
  const b = scratch.buf.getContext('2d');
  b.globalCompositeOperation = NORMAL;
  b.globalAlpha = 1;
  b.clearRect(0, 0, width, height);
  if (under) {
    b.fillStyle = under;
    b.fillRect(0, 0, width, height);
  }
  // Is something under the next layer yet? (Premiere's quirk: see the top of this file.)
  let covered = Boolean(under);
  for (const it of list) {
    const full = !covered && it.mode !== NORMAL;
    paint(b, it, sz, full);
    if (full || it.alpha > 0) covered = true;
  }
  b.globalCompositeOperation = NORMAL;
  b.globalAlpha = 1;
  return scratch.buf;
}

// One layer. full: nothing under it in a nest without a solid, so (like Premiere) its
// opacity is ignored and it shows at full strength.
function paint(ctx, it, sz, full = false) {
  const inner = it.inner ?? 1;
  const outer = full ? 1 : it.alpha;
  if (it.flat && it.pic) {
    // Its nest, like Premiere's: black, the picture over it at the layer's opacity…
    const { width, height, scratch } = sz;
    if (!scratch.flat || scratch.flat.width !== width || scratch.flat.height !== height) scratch.flat = new OffscreenCanvas(width, height);
    const f = scratch.flat.getContext('2d');
    f.globalCompositeOperation = NORMAL;
    f.globalAlpha = 1;
    f.fillStyle = '#000';
    f.fillRect(0, 0, width, height);
    f.globalAlpha = inner;
    f.drawImage(it.pic, it.x, it.y, it.w, it.h);
    // …then that whole frame, blended in at the hit's fade.
    ctx.globalCompositeOperation = it.mode;
    ctx.globalAlpha = outer;
    ctx.drawImage(scratch.flat, 0, 0, width, height);
    return;
  }
  ctx.globalCompositeOperation = it.mode;
  ctx.globalAlpha = inner * outer;
  if (it.solid) {
    ctx.fillStyle = it.solid;
    ctx.fillRect(it.x, it.y, it.w, it.h);
  } else {
    ctx.drawImage(it.pic, it.x, it.y, it.w, it.h);
  }
}
