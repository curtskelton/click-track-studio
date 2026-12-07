// effects.js — A layer's (or a hit's) look adjustments (right-click a layer's fx switch, or
// a hit → Clip Effects…). The popup shows them as one plain list; underneath they're two groups,
// each a copy of Premiere settings (same ranges and numbers), so you can rebuild the look
// in Premiere by typing in the same numbers:
//
//   1. Basic Color: Temperature, Tint, Exposure, Contrast, Saturation (in Premiere: the
//      Lumetri Color effect → Basic Correction), and Hue (in Premiere: ProcAmp's Hue,
//      since Lumetri's basics have no hue slider)
//   2. Tint (the effect): Map Black To, Map White To, Amount to Tint. It recolors the
//      picture (a white light turned amber). Not the same as Basic Color's "Tint"
//      slider, which only nudges the white balance toward green or magenta.
//
// They're applied in that order (in Premiere: Lumetri Color, then ProcAmp, then Tint).
// They're for PREVIEWING only: the Viewer shows them, nothing is baked into your files.
// Premiere's XML import drops effects, so the export can't apply them; instead it puts a
// "CTS look" marker in the layer's nest listing what to add (see lookNote in xmeml.js).
//
// How close is it? The Tint effect and Hue are simple, well-known math, so they match.
// Adobe doesn't publish how Lumetri works, so its five are a close approximation:
//   • Temperature / Tint – shift the white balance (warmer = more red, less blue;
//     Tint + = magenta, − = green), keeping the overall brightness
//   • Exposure – in stops, like a camera: +1 = twice the light
//   • Contrast – steeper (or flatter) around middle grey
//   • Saturation – 100 = unchanged, 0 = black and white, 200 = twice as colorful
//   • Hue – turns every color around the color wheel (ProcAmp's way: on the color part
//     of each pixel, Rec. 709), keeping its brightness
//
// The math is here twice: as plain JavaScript (pixelWithEffects, used by the tests) and
// as a tiny graphics-card program (GLSL, used by the Viewer, so even huge pictures change
// instantly while you drag a slider). The two must always do the same thing.
//
// A HIT can have effects of its own too (its CLIP EFFECTS: right-click it → Clip
// Effects…), the same settings. They're applied after the layer's, in the same pass on
// the graphics card (effectSets below says which apply).
//
// New concept — "linear light": picture files store brightness on a curve (sRGB) that
// suits our eyes, not the real amount of light. White balance and exposure act on real
// light, so the math first undoes that curve ("linear"), changes the light, and puts the
// curve back. Contrast and saturation then work on the curved values, like Lumetri's.

// ---------- What each effect has (ranges and defaults as in Premiere) ----------
export const EFFECTS = [
  {
    id: 'lumetri', // (its id from before it was called Basic Color; saved projects use it)
    label: 'Basic Color',
    premiere: 'Lumetri Color → Basic Correction', // where its settings live in Premiere…
    params: [
      // (kelvin: the window shows it as the light's color in Kelvin; see kelvinFromTemp)
      { id: 'temperature', label: 'Temperature', min: -100, max: 100, step: 1, def: 0, kelvin: true },
      { id: 'tint', label: 'Tint', min: -100, max: 100, step: 1, def: 0 },
      { id: 'exposure', label: 'Exposure', min: -5, max: 5, step: 0.1, def: 0 },
      { id: 'contrast', label: 'Contrast', min: -100, max: 100, step: 1, def: 0 },
      { id: 'saturation', label: 'Saturation', min: 0, max: 200, step: 1, def: 100 },
      // …except Hue (Lumetri's basics have none): ProcAmp's.
      { id: 'hue', label: 'Hue', min: -180, max: 180, step: 1, def: 0, unit: '°', premiere: 'ProcAmp' },
    ],
  },
  {
    id: 'tint',
    label: 'Tint',
    sub: 'recolor',
    premiere: 'Tint',
    params: [
      // (ui: the plainer name the effects popup shows; label: Premiere's name for it.)
      { id: 'black', label: 'Map Black To', ui: 'Recolor darks', color: true, def: '#000000' },
      { id: 'white', label: 'Map White To', ui: 'Recolor lights', color: true, def: '#ffffff' },
      { id: 'amount', label: 'Amount to Tint', ui: 'Recolor', min: 0, max: 100, step: 1, def: 0, unit: '%' },
    ],
  },
];
export const effectDef = (id) => EFFECTS.find((e) => e.id === id);

// ---------- Temperature in Kelvin (what the Effects window shows) ----------
// Lumetri's Temperature is a plain −100…100 (that's what's saved, and what you type in
// Premiere). The Effects window shows it as the COLOR OF THE LIGHT in Kelvin instead, the
// way lighting people talk: 6500 K = neutral daylight (0), lower = warmer / more orange
// (3200 K tungsten is about +90), higher = cooler / bluer. (Photo apps like Lightroom
// count the other way round: there the number is the light being corrected for.)
// New concept — mireds: a million divided by the Kelvin. Equal steps in mireds look like
// equal color changes, so the slider moves evenly in mireds: 1.35 mireds per step,
// matched to how warm / cool CTS's white balance math makes a picture at each end.
const NEUTRAL_MIRED = 1e6 / 6500;
const MIRED_PER_STEP = 1.35;
export const KELVIN_RANGE = [kelvinFromTemp(100), kelvinFromTemp(-100)]; // [warmest, coolest]
// −100…100 → Kelvin, rounded the way it's shown (50 K steps; 500 K steps above 10 000 K).
export function kelvinFromTemp(t) {
  const k = 1e6 / (NEUTRAL_MIRED + t * MIRED_PER_STEP);
  return k >= 10000 ? Math.round(k / 500) * 500 : Math.round(k / 50) * 50;
}
// Kelvin → the nearest −100…100 step.
export function tempFromKelvin(k) {
  const kk = Math.min(1e6 / (NEUTRAL_MIRED - 100 * MIRED_PER_STEP), Math.max(1e6 / (NEUTRAL_MIRED + 100 * MIRED_PER_STEP), Number(k) || 6500));
  return Math.max(-100, Math.min(100, Math.round((1e6 / kk - NEUTRAL_MIRED) / MIRED_PER_STEP)));
}
// "4550 K" (a temperature setting as the window shows it).
export const kelvinText = (t) => `${kelvinFromTemp(t)} K`;

// A whole set at its defaults: { lumetri: { on: false, temperature: 0, … }, … }. Every
// effect starts switched OFF: it switches on when you tick it or change one of its settings.
export function defaultEffects() {
  const fx = { bypass: false };
  for (const e of EFFECTS) {
    fx[e.id] = { on: false };
    for (const p of e.params) fx[e.id][p.id] = p.def;
  }
  return fx;
}

const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
// A number snapped to a setting's step (0.1 → one decimal), inside its range.
const snap = (p, v) => Number((Math.round(Math.min(p.max, Math.max(p.min, v)) / p.step) * p.step).toFixed(p.step < 1 ? 1 : 0));

// A tidy copy of a layer's effects (from a saved file, say): every value in range, and
// null when nothing is changed or switched on (so untouched layers carry nothing).
export function cleanEffects(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const fx = defaultEffects();
  fx.bypass = Boolean(raw.bypass);
  for (const e of EFFECTS) {
    const src = raw[e.id] || {};
    fx[e.id].on = src.on === true;
    for (const p of e.params) {
      const v = src[p.id];
      if (p.color) fx[e.id][p.id] = isHex(v) ? v.toLowerCase() : p.def;
      else fx[e.id][p.id] = Number.isFinite(v) ? snap(p, v) : p.def;
    }
  }
  return EFFECTS.some((e) => isChanged(fx, e.id) || fx[e.id].on) ? fx : null;
}

// Has this effect been changed from its defaults (whether it's switched on or not)?
export function isChanged(fx, id) {
  if (!fx?.[id]) return false;
  return effectDef(id).params.some((p) => fx[id][p.id] !== p.def);
}

// Is this effect doing something right now (changed, switched on, layer not bypassed)?
export const isActive = (fx, id) => Boolean(fx) && !fx.bypass && fx[id]?.on === true && isChanged(fx, id);

// Does a layer's set change the picture at all?
export const hasActiveEffects = (fx) => EFFECTS.some((e) => isActive(fx, e.id));

// Does a layer have any settings changed (switched on or off)? (Its "fx" badge.)
export const hasChangedEffects = (fx) => EFFECTS.some((e) => isChanged(fx, e.id));

// The set as it's actually applied (inactive effects at their neutral values), for the
// math below. Returns null when nothing changes the picture.
export function appliedEffects(fx) {
  if (!hasActiveEffects(fx)) return null;
  const d = defaultEffects();
  const out = {};
  for (const e of EFFECTS) out[e.id] = isActive(fx, e.id) ? fx[e.id] : d[e.id];
  return out;
}

// '#ff8800' → [1, 0.533, 0]
export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// ---------- The math, in JavaScript ----------

// Rec. 709 brightness weights (for real light, and for saturation), and the classic
// ones the Tint effect uses for "how bright is this pixel".
const K709 = [0.2126, 0.7152, 0.0722];
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toCurve = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

// The numbers the math needs, worked out once per set (shared by JS and the GPU).
export function effectUniforms(fx) {
  const a = appliedEffects(fx) || defaultEffects(); // (nothing active: all neutral)
  const lu = a.lumetri;
  const ti = a.tint;
  // White balance as three light multipliers (red, green, blue). Warmer: more red, less
  // blue. Tint +: magenta (less green), −: green. Then scaled so grey keeps its brightness.
  const t = lu.temperature / 100;
  const n = lu.tint / 100;
  const gain = [(1 + 0.3 * t) * (1 + 0.12 * n), 1 - 0.24 * n, (1 - 0.3 * t) * (1 + 0.12 * n)];
  const k = gain[0] * K709[0] + gain[1] * K709[1] + gain[2] * K709[2];
  return {
    whiteBalance: gain.map((v) => v / k),
    exposure: 2 ** lu.exposure,               // stops → how much more light
    contrast: 1 + (0.6 * lu.contrast) / 100,  // −100…100 → 0.4…1.6 around middle grey
    saturation: lu.saturation / 100,
    hueCos: Math.cos((lu.hue * Math.PI) / 180), // Hue: turns the color wheel
    hueSin: Math.sin((lu.hue * Math.PI) / 180),
    tintBlack: hexToRgb(ti.black),
    tintWhite: hexToRgb(ti.white),
    tintAmount: ti.amount / 100,
  };
}

// One pixel [r, g, b] (0–1) through the effects. (The Viewer runs the same steps on the
// graphics card: see FRAGMENT_SHADER below.)
export function pixelWithEffects([r, g, b], u) {
  // 1. Lumetri: white balance and exposure on the real light…
  let c = [r, g, b].map((v, i) => clamp01(toCurve(clamp01(toLinear(v) * u.whiteBalance[i] * u.exposure))));
  // …contrast around middle grey…
  c = c.map((v) => clamp01((v - 0.5) * u.contrast + 0.5));
  // …and saturation (keeping each pixel's brightness).
  const y = c[0] * K709[0] + c[1] * K709[1] + c[2] * K709[2];
  c = c.map((v) => clamp01(y + (v - y) * u.saturation));
  // Hue (ProcAmp's): split into brightness (Y) and color (Cb, Cr), turn the color around
  // the wheel, put it back together.
  if (u.hueSin !== 0 || u.hueCos !== 1) {
    const yy = c[0] * K709[0] + c[1] * K709[1] + c[2] * K709[2];
    const cb = (c[2] - yy) / 1.8556;
    const cr = (c[0] - yy) / 1.5748;
    const cb2 = cb * u.hueCos - cr * u.hueSin;
    const cr2 = cb * u.hueSin + cr * u.hueCos;
    const r2 = yy + 1.5748 * cr2;
    const b2 = yy + 1.8556 * cb2;
    c = [clamp01(r2), clamp01((yy - K709[0] * r2 - K709[2] * b2) / K709[1]), clamp01(b2)];
  }
  // 2. Tint: how bright the pixel is picks a color between "black" and "white"…
  const l = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  // …mixed in by Amount to Tint.
  return c.map((v, i) => v + (u.tintBlack[i] + (u.tintWhite[i] - u.tintBlack[i]) * l - v) * u.tintAmount);
}

// ---------- The same math as a graphics card program (GLSL) ----------
// New concept — a "shader": a tiny program the graphics card runs once for every pixel,
// all at the same time. That's why it's instant even on an 8000-pixel-wide picture.

export const VERTEX_SHADER = `#version 300 es
in vec2 pos;
out vec2 uv;
void main() {
  uv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}`;

export const FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D pic;
// Up to two sets, applied one after the other: the layer's effects, then the clip's
// (passes = how many there are).
uniform int passes;
uniform vec3 whiteBalance[2], tintBlack[2], tintWhite[2];
uniform float exposure[2], contrast[2], saturation[2], hueCos[2], hueSin[2], tintAmount[2];
uniform bool unpremultiply;
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toCurve(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 look(vec3 c, int i) {
  // 1. Lumetri: white balance and exposure on the real light, contrast, saturation
  c = clamp(toCurve(clamp(toLinear(c) * whiteBalance[i] * exposure[i], 0.0, 1.0)), 0.0, 1.0);
  c = clamp((c - 0.5) * contrast[i] + 0.5, 0.0, 1.0);
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = clamp(y + (c - y) * saturation[i], 0.0, 1.0);
  // Hue (ProcAmp's): turn the color part around the wheel, keep the brightness
  float yy = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float cb = (c.b - yy) / 1.8556;
  float cr = (c.r - yy) / 1.5748;
  float r2 = yy + 1.5748 * (cb * hueSin[i] + cr * hueCos[i]);
  float b2 = yy + 1.8556 * (cb * hueCos[i] - cr * hueSin[i]);
  c = clamp(vec3(r2, (yy - 0.2126 * r2 - 0.0722 * b2) / 0.7152, b2), 0.0, 1.0);
  // 2. Tint (the effect)
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  return mix(c, mix(tintBlack[i], tintWhite[i], l), tintAmount[i]);
}
void main() {
  vec4 src = texture(pic, vec2(uv.x, 1.0 - uv.y)); // (row 0 of the picture is its top)
  // Some pictures arrive with their colors already multiplied by their transparency
  // ("premultiplied"); undo that, or soft see-through edges would come out darker.
  if (unpremultiply && src.a > 0.0) src.rgb = min(src.rgb / src.a, 1.0);
  vec3 c = src.rgb;
  for (int i = 0; i < 2; i++) {
    if (i < passes) c = look(c, i);
  }
  color = vec4(c, src.a);
}`;

// The effect sets that change a hit's picture, in the order they're applied: the layer's
// own effects first, then the hit's clip effects (like Premiere: the layer's effects sit
// on the picture inside its nest, the clip's on the hit's clip). null when none do. The
// layer's fx switch (fxOff) turns both off; a clip's own fx button (its bypass) only its
// own. A Solid Color layer has none (a flat color).
export function effectSets(layer, hit = null) {
  if (!layer || layer.fxOff || layer.solidColor) return null;
  const sets = [layer.effects, hit?.effects].filter((fx) => hasActiveEffects(fx));
  return sets.length ? sets : null;
}

// One set's settings as a short text that's the same for two sets that look the same
// ('' when it changes nothing). Used to find hits that share a look.
export function effectsKey(fx) {
  return hasActiveEffects(fx) ? JSON.stringify(premiereSteps(fx)) : '';
}

// ---------- Readable summaries ----------

// What to add in Premiere for this set, in order: [{ effect: 'Lumetri Color → Basic
// Correction', settings: [[label, value], …] }, …]. Only what's changed and on (the Tint
// effect always lists its Amount, since Premiere's Tint starts at 100%).
export function premiereSteps(fx) {
  const steps = [];
  const stepFor = (name) => {
    let s = steps.find((x) => x.effect === name);
    if (!s) steps.push((s = { effect: name, settings: [] }));
    return s;
  };
  for (const e of EFFECTS) {
    if (!isActive(fx, e.id)) continue;
    for (const p of e.params) {
      const v = fx[e.id][p.id];
      if (v === p.def && !(e.id === 'tint' && p.id === 'amount')) continue;
      stepFor(p.premiere || e.premiere).settings.push([p.label, `${v}${p.unit || ''}`]);
    }
  }
  return steps;
}

// "Temperature 20, Exposure 0.5, Recolor 60%": only what's changed and on.
export function effectsSummary(fx) {
  const parts = [];
  for (const e of EFFECTS) {
    if (!isActive(fx, e.id)) continue;
    for (const p of e.params) {
      if (fx[e.id][p.id] === p.def) continue;
      // (Temperature as the light's color in Kelvin, like the Effects window shows it.)
      if (p.kelvin) parts.push(`${p.ui || p.label} ${kelvinText(fx[e.id][p.id])}`);
      else parts.push(`${p.ui || p.label} ${fx[e.id][p.id]}${p.unit || ''}`);
    }
  }
  return parts.join(', ');
}
