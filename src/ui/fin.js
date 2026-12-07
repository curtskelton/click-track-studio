// fin.js — Fin, the app's mascot (and the tour's guide): the green triangle from the
// logo (the top-left piece of the diamond), as a chunky 3D wedge, like a piece of cheese,
// seen mostly from the front. His face is an old-fashioned emoticon (":)", ":O", ";)"…)
// turned upright, in Comic Sans, low on his front. He sways left and right, looks toward
// the mouse, squashes down while he talks, hops, flips, spins, and gets an "!" over his
// head (the CSS) when he's shouting. Now and then he fidgets.
//
//   const f = createFin();     // → { el, act(mood), face(text), talk(ms), poke() }
//   someBox.append(f.el);        // (size: CSS --fin-size, 96 px unless set)
//   f.act('flip');               // idle · lean · shout (held) · hop · flip · spin (once)
//   f.face(';)');                // any short emoticon, written sideways as usual
//
// He's drawn live with WebGL: a small ray tracer (the same idea as the start screen's 3D
// logo, tools/make-start-logo.js) renders the wedge at whatever angle the
// animation asks for. Without WebGL he falls back to the flat drawing (finSvg) and the
// CSS moves in styles.css. finIcon() is a still picture of him for small places.

const FACE_FONT = '"Comic Sans MS", "Comic Neue", cursive';
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MOODS = ['idle', 'hop', 'flip', 'spin', 'shout', 'lean'];
const ONCE = ['hop', 'flip', 'spin'];
let count = 0; // (each flat Fin needs its own ids inside its SVG)

// ---------- The flat drawing (the fallback, and the shape) ----------

// The triangle (the logo's top-left piece: a vertical right side, a flat bottom, the slope
// from bottom-left up to the top-right), with softly rounded corners.
const PTS = [[104, 10], [104, 110], [8, 110]];
const RADII = [5, 4, 8];
function roundedPath(pts, radii) {
  const f = (n) => Math.round(n * 100) / 100;
  return pts.map((p, i) => {
    const a = pts[(i + 2) % 3];
    const b = pts[(i + 1) % 3];
    const toward = (q, r) => {
      const dx = q[0] - p[0];
      const dy = q[1] - p[1];
      const len = Math.hypot(dx, dy);
      const t = Math.min(r, len / 3) / len;
      return [p[0] + dx * t, p[1] + dy * t];
    };
    const s = toward(a, radii[i]);
    const e = toward(b, radii[i]);
    return `${i ? 'L' : 'M'}${f(s[0])},${f(s[1])} Q${f(p[0])},${f(p[1])} ${f(e[0])},${f(e[1])}`;
  }).join(' ') + ' Z';
}
export const FIN_PATH = roundedPath(PTS, RADII);

// The flat drawing; face: an emoticon on it (see createFin's face()).
export function finSvg(face = '') {
  const n = ++count;
  const d = FIN_PATH;
  return `<svg class="fin-svg" viewBox="0 0 120 120" aria-hidden="true">
    <defs>
      <linearGradient id="fz-g${n}" x1="20" y1="10" x2="104" y2="110" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#9bf5b3"/><stop offset="0.45" stop-color="#34c062"/><stop offset="1" stop-color="#137036"/>
      </linearGradient>
      <clipPath id="fz-c${n}"><path d="${d}"/></clipPath>
    </defs>
    <path d="${d}" fill="url(#fz-g${n})"/>
    <g clip-path="url(#fz-c${n})"><path d="${d}" fill="none" stroke="#fff" stroke-opacity="0.4" stroke-width="3"/></g>
    <path d="${d}" fill="none" stroke="#0d3a1c" stroke-opacity="0.55" stroke-width="1.2" stroke-linejoin="round"/>
    <text class="fin-face" x="72" y="90" transform="rotate(90 72 90)" text-anchor="middle" dominant-baseline="central" font-family="${FACE_FONT}" font-weight="700" font-size="24" fill="#0b2a15">${esc(face)}</text>
  </svg>`;
}

// ---------- The 3D Fin ----------

const SHADER = `
precision highp float;
uniform vec2 uRes;
uniform mat3 uRot;     // object → world
uniform vec3 uView;    // the framing: x, y (where the picture's centre is), half the picture's height
uniform sampler2D uFace; // his face: the emoticon, turned upright (white on clear; see faceTexture)
uniform float uFaceOn;
// His triangle (the logo's piece; right angle bottom-right; units: about 1 = his width),
// measured from his middle, pushed out front to back into a wedge.
const vec2 MID = vec2(0.107, -0.107);
const vec2 CORE = vec2(0.038, -0.038); // the middle of his triangle (where the bulge is from)
const float K = 0.03;  // how round his corners are, seen from the front
const float D = 0.24;  // half his depth, front to back
const float E = 0.035; // how round his edges are
const float P = 0.1;   // how pudgy: how much his sides bulge
const vec3 FACE = vec3(-0.06, -0.12, 0.46); // where his face is on his front (x, y), and its size

// How far inside his triangle a point is, with the corners smoothed (the nearest side,
// softened, so there are no creases where two sides meet).
float inside(vec2 p) {
  p += MID;
  float e0 = 0.42 - p.x;                          // the right side
  float e1 = p.y + 0.42;                          // the bottom
  float e2 = (p.x - p.y + 0.1) * 0.70710678;      // the slope
  float m = min(min(e0, e1), e2);
  return m - K * log(exp(-(e0 - m) / K) + exp(-(e1 - m) / K) + exp(-(e2 - m) / K));
}
// A wedge with soft edges, its sides bulging a little (blended with a ball): a chunk of cheese.
float body(vec3 p) {
  vec2 w = vec2(E - inside(p.xy), abs(p.z) - D + E);
  float wedge = min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - E;
  float ball = length(vec3(p.xy - CORE, p.z)) - 0.5;
  return mix(wedge, ball, P);
}
vec3 normalAt(vec3 p) {
  const vec2 k = vec2(1.0, -1.0);
  const float e = 0.0015;
  return normalize(k.xyy * body(p + k.xyy * e) + k.yyx * body(p + k.yyx * e) + k.yxy * body(p + k.yxy * e) + k.xxx * body(p + k.xxx * e));
}

vec4 shade(vec2 frag) {
  vec2 uv = (frag - 0.5 * uRes) / (0.5 * uRes.y);
  vec3 ro = vec3(uView.xy, 3.4);
  vec3 rd = normalize(vec3(uv * uView.z / 3.4, -1.0));
  mat3 inv = mat3(uRot[0][0], uRot[1][0], uRot[2][0], uRot[0][1], uRot[1][1], uRot[2][1], uRot[0][2], uRot[1][2], uRot[2][2]);
  vec3 o = inv * ro, d = inv * rd;
  // (skip rays that miss his bounding ball)
  float b = dot(o, d), c = dot(o, o) - 0.8;
  if (b * b - c < 0.0) return vec4(0.0);
  float t = -b - sqrt(b * b - c);
  float hit = -1.0;
  for (int i = 0; i < 90; i++) {
    float h = body(o + d * t);
    if (h < 0.0008) { hit = t; break; }
    t += h * 0.8;
    if (t > 5.0) break;
  }
  if (hit < 0.0) return vec4(0.0);
  vec3 po = o + d * hit;
  vec3 no = normalAt(po);
  vec3 n = uRot * no;
  vec3 v = -rd;
  // green, lighter toward the top-left and the front (like the logo's piece)
  float g = clamp(0.5 + 0.7 * (po.y * 0.6 - po.x * 0.35) + 0.3 * po.z, 0.0, 1.0);
  vec3 base = mix(vec3(0.04, 0.34, 0.14), vec3(0.45, 0.93, 0.57), g);
  vec3 L = normalize(vec3(0.1, 0.75, 0.65));
  float diff = pow(max(dot(n, L) * 0.6 + 0.4, 0.0), 1.5);
  float fill = max(dot(n, normalize(vec3(0.7, -0.3, 0.5))), 0.0);
  vec3 hv = normalize(L + v);
  float spec = pow(max(dot(n, hv), 0.0), 80.0) * 0.85 + pow(max(dot(n, hv), 0.0), 9.0) * 0.07;
  float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  vec3 col = base * (0.25 + 0.85 * diff + 0.2 * fill) + vec3(spec) + fres * vec3(0.5, 1.0, 0.65) * 0.3;
  // his face: printed on his front, dark green
  vec2 fuv = (po.xy - FACE.xy) / FACE.z + 0.5;
  if (uFaceOn > 0.5 && no.z > 0.5 && all(greaterThan(fuv, vec2(0.0))) && all(lessThan(fuv, vec2(1.0)))) {
    float ink = texture2D(uFace, fuv).a * smoothstep(0.55, 0.8, no.z);
    col = mix(col, vec3(0.03, 0.13, 0.06) * (0.7 + 0.5 * diff), ink);
  }
  return vec4(col, 1.0);
}
void main() {
  // 2 × 2 samples per pixel: smooth edges
  vec4 acc = vec4(0.0);
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    vec4 c = shade(gl_FragCoord.xy + (vec2(float(i), float(j)) - 0.5) * 0.5);
    acc += vec4(c.rgb * c.a, c.a);
  }
  gl_FragColor = acc * 0.25;
}`;

function makeRenderer(canvas, { keep = false } = {}) {
  let gl = null;
  try {
    gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, preserveDrawingBuffer: keep });
  } catch { gl = null; }
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; };
  const vs = sh(gl.VERTEX_SHADER, 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }');
  const fs = sh(gl.FRAGMENT_SHADER, SHADER);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const uRes = gl.getUniformLocation(prog, 'uRes');
  const uRot = gl.getUniformLocation(prog, 'uRot');
  const uView = gl.getUniformLocation(prog, 'uView');
  const uFaceOn = gl.getUniformLocation(prog, 'uFaceOn');
  gl.uniform1i(gl.getUniformLocation(prog, 'uFace'), 0);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  let faceOn = 0;
  return {
    // His face: an emoticon ('' for none).
    face(text) {
      faceOn = text ? 1 : 0;
      if (!text) return;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, faceTexture(text));
    },
    draw({ yaw, pitch, roll }, view = LIVE) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniformMatrix3fv(uRot, false, rotation(yaw, pitch, roll));
      gl.uniform3f(uView, ...view);
      gl.uniform1f(uFaceOn, faceOn);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    lost: () => gl.isContextLost(),
    free: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  };
}

// The face, as a picture for the shader: the emoticon in Comic Sans, turned a quarter
// clockwise so it stands upright (":)": the eyes on top, the smile under them).
function faceTexture(text) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  let size = 150;
  g.font = `700 ${size}px ${FACE_FONT}`;
  const w = g.measureText(text).width;
  if (w > 200) { size = Math.floor((size * 200) / w); g.font = `700 ${size}px ${FACE_FONT}`; }
  g.translate(128, 128);
  g.rotate(Math.PI / 2);
  g.textAlign = 'center';
  g.letterSpacing = `${Math.round(size * 0.1)}px`; // (a little room between his eyes and his mouth)
  g.translate(size * 0.05, 0);
  g.textBaseline = 'middle';
  g.fillStyle = g.strokeStyle = '#fff';
  g.lineWidth = size * 0.06; // (a bit bolder than the font, to read when he's small)
  g.lineJoin = 'round';
  g.strokeText(text, 0, 0);
  g.fillText(text, 0, 0);
  return c;
}

// Roll · yaw · pitch (z · y · x), column by column for WebGL.
function rotation(yaw, pitch, roll) {
  const [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
  const ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]];
  const rx = [[1, 0, 0], [0, cp, -sp], [0, sp, cp]];
  const rz = [[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]];
  const mul = (a, b) => a.map((row) => [0, 1, 2].map((j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j]));
  const m = mul(rz, mul(ry, rx));
  return new Float32Array([m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]]);
}

// How he stands when nothing's going on: facing you, seen a little from above. (He sways
// from side to side from there, showing a bit of his right side, then his slope.)
const REST = { yaw: 0, pitch: 0.14, roll: 0 };
// Framing. Live: the canvas is half again as big as his box (room for flips; see .fin-3d
// in styles.css), centred on his middle. The icon: just him, centred.
const LIVE = [0, 0.04, 0.95];
const ICON = [-0.16, 0.16, 0.58];

// A still picture of him (e.g. on the start screen's Take the Tour), as an <img>; the flat
// drawing if there's no WebGL.
let iconUrl;
export function finIcon() {
  if (iconUrl === undefined) {
    iconUrl = null;
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 72;
      const r = makeRenderer(c, { keep: true });
      if (r) { r.draw({ ...REST, yaw: -0.3 }, ICON); iconUrl = c.toDataURL('image/png'); r.free(); }
    } catch { iconUrl = null; }
  }
  return iconUrl ? `<img class="fin-icon" src="${iconUrl}" alt="">` : finSvg();
}

// ---------- Moving ----------

const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
const clamp01 = (k) => Math.max(0, Math.min(1, k));
const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
let pointer = null; // (the mouse, for looking at it)
window.addEventListener('pointermove', (e) => { pointer = [e.clientX, e.clientY]; }, { passive: true });

// One move: how long it takes, and what it adds to the pose at time u (seconds into it).
// h: his height in px. Pose: yaw / pitch / roll (radians), x / y (px), sx / sy (squash:
// he squashes down, wider and shorter, never taller and thinner).
function jump(u, k0, k1, height, pose) {
  if (u < k0) { const k = u / k0; pose.sx *= 1 + 0.14 * k; pose.sy *= 1 - 0.16 * k; return 0; }
  if (u < k1) { const k = (u - k0) / (k1 - k0); pose.y -= height * 4 * k * (1 - k); const r = Math.max(0, 1 - k * 5); pose.sx *= 1 + 0.14 * r; pose.sy *= 1 - 0.16 * r; return k; }
  const k = clamp01((u - k1) / 0.2); pose.sx *= 1 + 0.12 * (1 - k) * Math.sin(k * Math.PI + 0.3); pose.sy *= 1 - 0.13 * (1 - k) * Math.sin(k * Math.PI + 0.3); return 1;
}
const MOVES = {
  hop: { dur: 0.9, run(u, p, h) { jump(u, 0.14, 0.62, h * 0.45, p); } },
  flip: { dur: 1.15, run(u, p, h) { const k = jump(u, 0.14, 0.85, h * 0.7, p); p.pitch -= 2 * Math.PI * ease(k); } },
  spin: { dur: 1.1, run(u, p, h) { const k = jump(u, 0.1, 0.9, h * 0.3, p); p.yaw += 2 * Math.PI * ease(k); } },
  look: { dur: 1.8, run(u, p) { p.yaw += 0.7 * Math.sin(Math.PI * clamp01(u / 1.8)) * p.side; p.pitch += 0.12 * Math.sin(Math.PI * clamp01(u / 1.8)); } },
  wiggle: { dur: 0.8, run(u, p) { p.roll += 0.13 * Math.sin(u * 28) * (1 - u / 0.8); } },
  nod: { dur: 0.5, run(u, p, h) { const s = Math.sin(Math.PI * clamp01(u / 0.5)); p.pitch += 0.28 * s; p.y += h * 0.03 * s; } },
  dizzy: { dur: 2.2, run(u, p, h) { const k = u / 2.2; p.yaw += 4 * Math.PI * (1 - (1 - clamp01(k * 1.6)) ** 3); p.roll += 0.3 * Math.sin(u * 7) * (1 - k); p.x += h * 0.06 * Math.sin(u * 5) * (1 - k); } },
};

export function createFin({ size = null, face = ':)' } = {}) {
  const el = document.createElement('div');
  el.className = 'fin idle';
  if (size) el.style.setProperty('--fin-size', `${size}px`);
  el.innerHTML = `
    <div class="fin-shadow"></div>
    <div class="fin-body"></div>
    <span class="fin-shout">!</span>`;
  const body = el.querySelector('.fin-body');
  const shadow = el.querySelector('.fin-shadow');
  const canvas = document.createElement('canvas');
  canvas.className = 'fin-3d';
  const renderer = makeRenderer(canvas);
  if (renderer) { el.classList.add('is3d'); body.append(canvas); } else { el.classList.add('flat'); body.innerHTML = finSvg(face); }
  let faceNow = null;
  // His face: an emoticon, as you'd type it (":)", ";)", ":O", ">:/"…).
  function setFace(text = ':)') {
    if (text === faceNow) return;
    faceNow = text;
    if (renderer) renderer.face(text);
    else { const f = body.querySelector('.fin-face'); if (f) f.textContent = text; }
    run();
  }

  let mood = 'idle'; // what he's doing on this slide (idle · lean · shout)
  let move = null; // a one-off move: { name, t0, side }
  let back = null;
  let talkUntil = 0;
  let nextFidget = 0;
  let raf = 0;
  let last = 0;
  const pose = { yaw: REST.yaw, pitch: REST.pitch, roll: REST.roll, look: [0, 0], scale: 1 };
  const pokes = [];

  const setClass = (m) => { for (const x of MOODS) el.classList.remove(x); void body.offsetWidth; el.classList.add(m); };
  const start = (name) => { move = { name, t0: performance.now() / 1000, side: Math.random() < 0.5 ? -1 : 1 }; };

  // Do a move (hop / flip / spin, then back to idle) or settle into a mood (idle / lean / shout).
  function act(m = 'idle') {
    if (!MOODS.includes(m)) m = 'idle';
    clearTimeout(back);
    setClass(m);
    if (ONCE.includes(m)) {
      mood = 'idle';
      start(m);
      back = setTimeout(() => setClass(mood), 1300);
    } else {
      mood = m;
      if (!move) start('nod');
    }
    run();
  }
  // He bounces a little while his words come in.
  const talk = (ms) => { talkUntil = performance.now() + ms; run(); };
  // Clicked: a hop, a flip or a spin; poke him a lot and he gets dizzy.
  function poke() {
    const now = performance.now();
    pokes.push(now);
    while (pokes.length && now - pokes[0] > 3000) pokes.shift();
    if (pokes.length >= 5) { pokes.length = 0; clearTimeout(back); start('dizzy'); run(); return; }
    act(['hop', 'flip', 'spin'][Math.floor(Math.random() * 3)]);
  }

  function frame(nowMs) {
    raf = 0;
    if (!el.isConnected || !el.getClientRects().length || !renderer || renderer.lost()) return; // (not shown: stop)
    const t = nowMs / 1000;
    const dt = Math.min(0.1, last ? t - last : 0.016);
    last = t;
    const h = el.clientHeight || 96;
    // Where he's looking: toward the mouse, a little.
    let look = [0, 0];
    if (pointer) {
      const r = el.getBoundingClientRect();
      look = [Math.max(-1, Math.min(1, (pointer[0] - (r.left + r.width / 2)) / 500)), Math.max(-1, Math.min(1, (pointer[1] - (r.top + r.height / 2)) / 400))];
    }
    const f = 1 - Math.exp(-dt * 4);
    pose.look = [pose.look[0] + (look[0] - pose.look[0]) * f, pose.look[1] + (look[1] - pose.look[1]) * f];
    // The mood: where he settles.
    const calm = still();
    const want = { yaw: REST.yaw, pitch: REST.pitch, roll: REST.roll, scale: 1 };
    if (mood === 'lean') { want.yaw += 0.2; want.roll -= 0.08; }
    if (mood === 'shout') { want.scale = 1.07; want.pitch += 0.1; }
    const g = 1 - Math.exp(-dt * 5);
    for (const k of ['yaw', 'pitch', 'roll', 'scale']) pose[k] += (want[k] - pose[k]) * g;
    const p = { yaw: pose.yaw + pose.look[0] * 0.3, pitch: pose.pitch + pose.look[1] * 0.25, roll: pose.roll, x: 0, y: 0, sx: pose.scale, sy: pose.scale, side: move?.side || 1 };
    if (!calm) {
      // Breathing, and swaying from side to side (lingering at each end).
      const sw = Math.sin(t * 1.1);
      p.yaw += 0.36 * Math.sign(sw) * Math.abs(sw) ** 0.6;
      p.pitch += 0.05 * Math.sin(t * 0.83);
      p.roll += 0.025 * Math.sin(t * 0.47);
      p.y -= h * 0.025 * (0.5 + 0.5 * Math.sin(t * 2));
      p.sy *= 1 + 0.018 * Math.sin(t * 2 + 1.6);
      p.sx *= 1 - 0.012 * Math.sin(t * 2 + 1.6);
      // Talking: little bounces.
      const talking = Math.max(0, talkUntil - nowMs) > 0;
      if (talking) { const b = Math.abs(Math.sin(t * 11)); p.sy *= 1 - 0.06 * b; p.sx *= 1 + 0.035 * b; }
      // Shouting: a shake every so often.
      if (mood === 'shout') { const c = (t % 1.6) / 0.5; if (c < 1) { p.roll += 0.08 * Math.sin(t * 40) * (1 - c); p.x += h * 0.02 * Math.sin(t * 53) * (1 - c); } }
    }
    // The current move.
    if (move) {
      const m = MOVES[move.name];
      const u = t - move.t0;
      if (u >= m.dur) move = null; else m.run(u, p, h);
    }
    // Now and then, when he's just standing there: a look around, a little hop, a wiggle.
    if (!calm && !move && mood !== 'shout') {
      if (!nextFidget) nextFidget = t + 6 + Math.random() * 6;
      else if (t > nextFidget) { nextFidget = 0; start(['look', 'look', 'hop', 'wiggle'][Math.floor(Math.random() * 4)]); }
    }
    // Draw: the angle in 3D, the hop and squash as a CSS transform, the shadow under him.
    const px = Math.round(h * 1.5 * (window.devicePixelRatio || 1)); // (the canvas is 150% of his box)
    if (canvas.width !== px) { canvas.width = px; canvas.height = px; }
    renderer.draw({ yaw: p.yaw, pitch: p.pitch, roll: p.roll });
    body.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) scale(${p.sx.toFixed(3)}, ${p.sy.toFixed(3)})`;
    const lift = clamp01(-p.y / (h * 0.7));
    shadow.style.transform = `scale(${(1 - lift * 0.45).toFixed(3)})`;
    shadow.style.opacity = (1 - lift * 0.5).toFixed(2);
    run();
  }
  function run() { if (renderer && !raf) raf = requestAnimationFrame(frame); }

  el.addEventListener('click', poke);
  setFace(face);
  return { el, act, face: setFace, talk, poke, get is3d() { return Boolean(renderer); } };
}
