// fadeShapes.js — The special fade shapes a hit can have at its start (fade in) and / or
// end (fade out). By default a fade is a plain straight one (called Cross Dissolve, like
// Premiere's). Every fade goes to Premiere as opacity keyframes (see opacityKeyframes in
// util/envelope.js); a special shape is drawn along its real curve on the timeline.
//
// Every shape is described by its "progress": how far along the change is (0 = not
// started, 1 = done) at a point u (0…1) through the fade. A fade in shows the progress
// as its brightness; a fade out shows 1 − progress.
//
// Names: the two curves are named by how they LOOK, so one name is the same shape
// mirrored on either end of a hit: "Bright Curve" bows above a straight fade (convex,
// it stays brighter), "Dark Curve" bows below it (concave, it stays darker). Which
// progress formula that is depends on the side (see shapesFor). The ids saved in the
// project ('slowStart', 'slowFinish') stay the same, so older versions open it too.
//
// New concept — "seeded" randomness: Flicker needs uneven blinks, but they must come out
// the SAME every time (in the Viewer, on the timeline and in the export). So instead of
// real randomness it uses a little formula that turns (hit id, frame) into a number that
// looks random but is always the same for the same inputs.

export const FADE_SHAPES = [
  { id: 'dissolve', label: 'Cross Dissolve', title: 'Linear fade (default)' },
  { id: 'slowStart', label: 'Slow Start', title: 'Slow at first, then fast' },
  { id: 'slowFinish', label: 'Slow Finish', title: 'Fast at first, then slow' },
  { id: 'smooth', label: 'Smooth', title: 'S-curve' },
  { id: 'flicker', label: 'Flicker', title: 'Irregular on/off blinks' },
  { id: 'steps', label: 'Steps', title: 'Four hard steps' },
];

const KNOWN = new Set(FADE_SHAPES.map((s) => s.id));

// Is this a special shape (not the default Cross Dissolve)?
export const isSpecialShape = (shape) => shape != null && shape !== 'dissolve' && KNOWN.has(shape);

// Shapes that change only on whole frames (they jump instead of gliding).
export const isSteppedShape = (shape) => shape === 'flicker' || shape === 'steps';

// The two curves, by side: on a fade in, the one that stays brighter is the one whose
// change is quick at first (slowFinish); on a fade out it's the one that's slow at first.
const BRIGHT = { label: 'Bright Curve', title: 'Convex curve: stays brighter' };
const DARK = { label: 'Dark Curve', title: 'Concave curve: stays darker' };
const CURVES = {
  in: { slowFinish: BRIGHT, slowStart: DARK },
  out: { slowStart: BRIGHT, slowFinish: DARK },
};

// The shapes as listed for one side ('in' or 'out'): Cross Dissolve, Bright Curve, Dark
// Curve, Smooth, Flicker, Steps (each with the id saved for that side).
export function shapesFor(side) {
  const curves = CURVES[side === 'out' ? 'out' : 'in'];
  const [bright, dark] = Object.entries(curves).sort(([, a]) => (a === BRIGHT ? -1 : 1));
  return FADE_SHAPES
    .filter((s) => !curves[s.id])
    .flatMap((s) => (s.id === 'dissolve'
      ? [s, { id: bright[0], ...bright[1] }, { id: dark[0], ...dark[1] }]
      : [s]));
}

// A shape's name on that side ("Bright Curve", "Flicker"…).
export const shapeLabel = (shape, side = 'in') => shapesFor(side).find((s) => s.id === (shape || 'dissolve'))?.label || 'Cross Dissolve';

// A number 0…1 that looks random but is always the same for the same seed and frame.
export function frameRandom(seed, frame) {
  let t = (Math.imul(seed | 0, 2654435761) ^ Math.imul(frame | 0, 1597334677)) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// How far along the change is (0…1) at u (0…1) through a fade of this shape.
// seed / frame: only used by Flicker (which hit, which frame of it).
export function shapeProgress(shape, u, seed = 0, frame = 0) {
  u = Math.min(1, Math.max(0, u));
  switch (shape) {
    case 'slowStart': return u ** 3;
    case 'slowFinish': return 1 - (1 - u) ** 3;
    case 'smooth': return u * u * (3 - 2 * u);
    case 'steps': return Math.min(1, (Math.floor(u * 4) + 1) / 5);
    case 'flicker': {
      // More and more likely to be on as the fade goes along; when off, sometimes a dim glow.
      if (frameRandom(seed, frame * 2) < u ** 0.8) return 1;
      return frameRandom(seed, frame * 2 + 1) < 0.25 ? 0.3 : 0;
    }
    default: return u; // straight
  }
}
