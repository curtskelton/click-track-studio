// colors.js — The app's one color palette, used by both the layers and the song
// sections (Verse, Chorus…).
//
// A layer's color is what its hits, its light box's glow, its color bar on the left of its
// name, the faint wash behind its lane and its placeholder picture are drawn in. New
// layers are White (the default); pick a color any time: click its color bar, or
// right-click its name → Color. Every hue is here, all at about half saturation and the
// same brightness, so they stay soft next to the app's own strong green (selected / on)
// and orange (mute buttons, warnings).

export const DEFAULT_LAYER_COLOR = '#f0f0f0';

// The palette, in the order it's shown: around the color wheel, then Slate (a grey blue).
export const PALETTE = [
  { name: 'Red', value: '#cf6e76' },
  { name: 'Orange', value: '#d18e61' },
  { name: 'Gold', value: '#c7b660' },
  { name: 'Lime', value: '#92b95b' },
  { name: 'Green', value: '#61b876' },
  { name: 'Teal', value: '#54b6b2' },
  { name: 'Azure', value: '#5ea6c9' },
  { name: 'Blue', value: '#7594d1' },
  { name: 'Indigo', value: '#8a82d6' },
  { name: 'Purple', value: '#a979c9' },
  { name: 'Magenta', value: '#ca72a5' },
  { name: 'Slate', value: '#8f9cae' },
];

// A layer's choices: White (value null = the default) and then the palette.
export const LAYER_COLORS = [{ name: 'White', value: null }, ...PALETTE];

// The softer colors of an earlier version → the matching color now.
export const OLD_COLORS = {
  '#f2a7b5': '#cf6e76', '#f5bfd9': '#ca72a5', '#d6b4f0': '#a979c9', '#b9b4f2': '#8a82d6', '#a9bdf2': '#7594d1',
  '#a6d4f2': '#5ea6c9', '#a3e0e0': '#54b6b2', '#f2e2a0': '#c7b660', '#e3cfb0': '#8f9cae',
};

const KNOWN = new Set(LAYER_COLORS.map((c) => c.value).filter(Boolean));

// The section colors of an earlier version (before sections shared this palette) → the
// palette color each one became, matching what its preset name (Verse, Chorus…) uses now.
const OLD_SECTION_COLORS = {
  '#5b8bd9': '#7594d1', '#9b7fd8': '#ca72a5', '#d46f8c': '#cf6e76', '#c9a443': '#c7b660', '#46a8a0': '#54b6b2',
  '#5fb3d9': '#5ea6c9', '#b9785a': '#8f9cae', '#b06aa6': '#a979c9', '#8fb35a': '#8a82d6', '#8a94a6': '#8f9cae',
};

// A section's color when loading a project: a palette color stays; an old one becomes
// the matching palette color; anything else becomes Blue.
export function sectionColor(value) {
  if (KNOWN.has(value)) return value;
  return OLD_SECTION_COLORS[String(value).toLowerCase()] || '#7594d1';
}

// A layer's color (its own, or the default white).
export function layerColor(layer) {
  return layer?.color && KNOWN.has(layer.color) ? layer.color : DEFAULT_LAYER_COLOR;
}

// Is this one of the colors above? (Used when loading a project.)
export const isLayerColor = (value) => KNOWN.has(value);

// The name of a layer's color ("White", "Rose"…).
export const layerColorName = (layer) => LAYER_COLORS.find((c) => c.value === (layer?.color || null))?.name || 'White';
