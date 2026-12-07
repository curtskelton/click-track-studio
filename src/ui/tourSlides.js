// tourSlides.js — What the tour says, slide by slide (the tour itself is ui/tour.js).
//
// Each slide:
//   kind    'hero'   a big title (Fin in the middle)
//           'goal'   a statement, big
//           'shot'   a screenshot of the app (tour/<shot>.png) with numbered marks, and
//                    points beside it; a point with `mark` gets that mark's number
//           'keys'   a few big keys
//   fin     { mood, face, say }: what Fin does (see ui/fin.js; bang: false = shout without
//           the "!" over his head), the face on his front (an
//           old-fashioned emoticon: ":)", ":O", ";)", ":D", "B)", ":/", ">:/", ":3"), and
//           what he says
//   part    'Overview' or 'Tips & Tricks' (not shown; for the code)
// Keep it short: a title and a few points. Text: **bold**, *italic*, [[Key]] is drawn as a key.
// The slides' text follows WORDING.md. Fin's lines are his own voice (the user's rule,
// 2026-12-06): all lower case, no punctuation but apostrophes and "!" ("CG" and "3D"
// stay capitals), a quote in *italics* instead of quotation marks, "->" typed out.
//
// The screenshots and where their marks go are made by tools/make-tour-shots.js
// (tour/shots.js). Remake them after changing what a screenshot should show.

export const SLIDES = [
  // ---------- Overview ----------
  {
    id: 'intro',
    part: 'Overview',
    kind: 'hero',
    title: 'Click Track Studio',
    sub: 'A quick tour.',
    fin: { mood: 'flip', face: ':)', say: 'hello! i’m a charismatic 3D sprite to make you like this program let’s dive in!' },
  },
  {
    id: 'goal',
    part: 'Overview',
    kind: 'goal',
    title: 'Big Asterisk',
    text: 'This software isn’t intended to create your final render. The main objective is to create an XML for your preferred NLE and export there.',
    fin: { mood: 'lean', face: ':)', say: 'built for premiere but support for other software is in the works!' },
  },
  {
    id: 'layout',
    part: 'Overview',
    kind: 'shot',
    shot: 'layout',
    title: 'Layout',
    points: [
      { mark: 'project', text: '**Project**: general settings, and where you import and export.' },
      { mark: 'viewer', text: '**Viewer**: a preview of what the exported XML will look like.' },
      { mark: 'timeline', text: '**Timeline**: the click track and audio on top for reference, the frame-based editor below.' },
    ],
    fin: { mood: 'shout', bang: false, face: ':O', say: 'double check your frame rate!' }, // (the shake, without the "!" over his head)
  },
  {
    id: 'hits',
    part: 'Overview',
    kind: 'shot',
    shot: 'hits',
    title: 'Hits',
    points: [
      { text: 'A **hit** reveals the light pass of the layer it’s on.' },
      { text: 'Drag the triangles to create **fade ins** and **fade outs**.' },
      { text: 'Right-click a hit to see other fade options.' },
    ],
    fin: { mood: 'hop', face: ':D', say: 'hey that looks like me!' },
  },

  // ---------- Tips & Tricks ----------
  {
    id: 'add',
    part: 'Tips & Tricks',
    kind: 'shot',
    shot: 'add',
    title: '+ Add',
    points: [
      { mark: 'range', text: '**Right-click drag** above the layers to select time.' },
      { mark: 'layers', text: '[[Shift]]-click layer names to choose the light passes.' },
      { mark: 'menu', text: '**+ Add** makes constant beats, strobes, drum fills and more.' },
      { mark: 'box', text: 'The green hits are a preview. Nothing is added until **Add**.' },
    ],
    fin: { mood: 'spin', face: ':D', say: 'volume trigger is my favorite effect' },
  },
  {
    id: 'placeholders',
    part: 'Tips & Tricks',
    kind: 'shot',
    shot: 'picture',
    title: 'Placeholders',
    points: [
      { mark: 'icon', text: 'The **picture icon** sets a layer’s light pass.' },
      { mark: 'menu', text: 'Right-click it → **Placeholder**: program the show before the renders exist.' },
      { text: '**Find Newer Versions** checks for higher version numbers and replaces the old ones.' },
    ],
    fin: { mood: 'lean', face: 'B)', say: 'get started animating while your CG renders in the background' },
  },
  {
    id: 'effects',
    part: 'Tips & Tricks',
    kind: 'shot',
    shot: 'effects',
    title: 'Temp Effects',
    points: [
      { mark: 'fx', text: 'Right-click **fx** on a layer: temperature, exposure, saturation and more.' },
      { mark: 'window', text: 'Preview only. The export notes the values in each nest.' },
      { text: 'Right-click a hit → **Clip Effects** for just that hit.' },
    ],
    fin: { mood: 'idle', face: ':/', say: 'perfect for when the director is leaning over your shoulder and *just wants to see what it’d look like*' },
  },
  {
    id: 'sections',
    part: 'Tips & Tricks',
    kind: 'shot',
    shot: 'sections',
    title: 'Labels',
    points: [
      { mark: 'strip', text: 'Double-click the strip to add Intro, Verse, Chorus…' },
      { mark: 'menu', text: 'Right-click a section to loop it, select its hits, or **Copy to Section**.' },
    ],
    fin: { mood: 'hop', face: ';)', say: 'do it nice then paste it twice' },
  },
  {
    id: 'pattern',
    part: 'Tips & Tricks',
    kind: 'shot',
    shot: 'pattern',
    title: 'Patterns',
    points: [
      { mark: 'box', text: 'Select a few hits → right-click → **Continue Pattern** to repeat them up to the section end.' },
    ],
    fin: { mood: 'flip', face: ':)', say: 'the lazy get lazier' },
  },
  {
    id: 'groups',
    part: 'Tips & Tricks',
    kind: 'shot',
    shot: 'groups',
    title: 'Groups and Blend Modes',
    points: [
      { mark: 'group', text: 'Select layer names → [[Ctrl+G]]: one nest, one blend mode.' },
      { mark: 'blend', text: '**Lighten** is the default. Screen, Add and Normal too.' },
    ],
    fin: { mood: 'lean', face: '>:/', say: 'designed to match premiere’s wonky blend mode logic' },
  },
  {
    id: 'keys',
    part: 'Tips & Tricks',
    kind: 'keys',
    title: 'Pro Tips',
    keys: [
      ['Q', 'Hold for a preview, left-click to place quick hits'],
      ['W', 'Cut hits at the playhead'],
      ['A', 'Snap to beat markers'],
      ['F', 'Remove the gaps between hits'],
    ],
    fin: { mood: 'spin', face: ':)', say: 'learn all the shortcuts in view -> keyboard shortcuts' },
  },
  {
    id: 'export',
    part: 'Tips & Tricks',
    kind: 'shot',
    shot: 'export',
    title: 'Export XML',
    points: [
      { mark: 'xml', text: '[[Ctrl+M]] exports the XML next to the project.' },
      { mark: 'nest', text: '**Nest Each Layer**: swap the picture in a nest and every hit updates.' },
    ],
    fin: { mood: 'idle', face: ';)', say: 'nesting each layer can slow down premiere but it helps when you need to make changes' },
  },
  {
    id: 'outro',
    part: 'Tips & Tricks',
    kind: 'hero',
    title: 'Break a leg!',
    fin: { mood: 'flip', face: ':3', say: 'ok love you bye' },
  },
];
