// blendModes.js — How a layer's light mixes with the layers under it (its "blend mode").
// Just the essentials. Lighten is the default for every layer.
//
// New concept — blend modes: normally a picture on top simply covers what's under it.
// A blend mode changes the rule for each pixel:
//   • Lighten  – keep whichever is brighter, top or bottom. Lights never stack up
//                brighter than the brightest one (the default).
//   • Screen   – overlapping lights get brighter, softly, never quite blowing out.
//   • Add      – the lights' brightness is added up: overlaps get much brighter and can
//                blow out to white, like real light (Premiere: Linear Dodge (Add)).
//   • Normal   – no blending: it covers what's under it.
//
// The Viewer draws each layer with its mode, and the Premiere export gives every clip of
// that layer the same mode (Premiere reads blend modes from the XML; it's how every
// export already set Lighten).

export const DEFAULT_BLEND = 'lighten';

// id: what's saved · canvas: the Viewer's drawing rule · xml: the name in the Premiere XML
export const BLEND_MODES = [
  { id: 'lighten', label: 'Lighten', canvas: 'lighten', xml: 'lighten', short: '', title: 'Keeps the brighter pixel (default)' },
  { id: 'screen', label: 'Screen', canvas: 'screen', xml: 'screen', short: 'scr', title: 'Brightens softly' },
  { id: 'add', label: 'Add', canvas: 'lighter', xml: 'add', short: 'add', title: 'Adds brightness (Linear Dodge)' },
  { id: 'normal', label: 'Normal', canvas: 'source-over', xml: 'normal', short: 'norm', title: 'No blending' },
];

const byId = new Map(BLEND_MODES.map((m) => [m.id, m]));

// Is this one of the modes above? (Used when loading a project. Multiply was one up to
// 2026-11-23: a project's Multiply layers open as Lighten, its Multiply groups as Lighten.)
export const isBlendMode = (id) => byId.has(id);

// A layer's mode (its own, or Lighten).
export const blendOf = (layer) => byId.get(layer?.blend) || byId.get(DEFAULT_BLEND);

// The SOLID that goes under a nest's contents in Premiere, or null for none.
// Why: in Premiere, a clip with a blend mode (anything but Normal) ignores its opacity
// when there's nothing under it, so its fades don't show (found 2026-11-23). A solid
// under it fixes that. It's black, which Lighten, Screen and Add all ignore (black adds
// no light), so the picture doesn't change. Normal needs none.
//   kind 'layer': inside a layer's nest (its picture is placed with the layer's mode)
//   kind 'group': inside a group's nest
// (The main sequence always gets black on V1: CTS's own picture starts from black.)
export function solidUnder(mode, kind = 'layer') { // (the same for both kinds now)
  const id = typeof mode === 'string' ? mode : mode?.id;
  return id === 'lighten' || id === 'screen' || id === 'add' ? '#000000' : null;
}
