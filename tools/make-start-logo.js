// make-start-logo.js — Draws the 3D logo on the start screen (build/start-logo.png): the
// diamond as three thick, beveled slabs of glossy black metal, the top-left one in the
// app's green, seen at an angle from above, with a soft green light underneath that
// shows through the gaps. Ray-traced on the graphics card (WebGL) in a hidden Electron
// window; transparent background, 1024 × 1024 (drawn at 2048 and halved for smooth edges).
// (The look came out of the logo ideas in Documents\Click Track Studio\Logo Ideas
// (2026-12-06), make-3d.js; the flat logo is drawn by make-icon.js.)
//
// Run it with Electron; it isn't part of the app itself, only run it to change the picture:
//   node_modules\electron\dist\electron.exe tools\make-start-logo.js [--try <folder>] [--turn <deg>]
// --try also renders all-black and all-chrome versions and writes them, with the mix, to
// <folder> instead of build/. --mat <0…1> picks the mix.

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const TRY = process.argv.includes('--try') ? process.argv[process.argv.indexOf('--try') + 1] : null;

// ---------- The shape, in 3D units (from the 1000 px drawing: 400 px = 1 unit) ----------
const CX = 500, TOP = 75, BOTTOM = 915, MID = 495, HALF = 405, GAP = 42, g2 = GAP / 2;
const leftAt = (y) => (y <= MID ? CX - HALF * (y - TOP) / (MID - TOP) : CX - HALF * (BOTTOM - y) / (BOTTOM - MID));
const yAtX = (x) => TOP + (MID - TOP) * (CX - x) / HALF;
const P = {
  tl: [[CX - g2, yAtX(CX - g2)], [CX - g2, MID - g2], [leftAt(MID - g2), MID - g2]],
  tr: [[CX + g2, yAtX(CX - g2)], [2 * CX - leftAt(MID - g2), MID - g2], [CX + g2, MID - g2]],
  bot: [[leftAt(MID + g2), MID + g2], [2 * CX - leftAt(MID + g2), MID + g2], [CX, BOTTOM]],
};
const u = ([x, y]) => `vec2(${((x - CX) / 400).toFixed(4)}, ${(-(y - MID) / 400).toFixed(4)})`;
const tri = (k) => P[k].map(u).join(', ');

// ---------- The camera ----------
// ro: camera position, ta: where it looks, up: which way is up on screen (+z = out of the
// logo's face), fov: degrees. Seen from the front left, above: the green corner nearest.
const VIEW = { ro: [-2.25, -2.9, 3.6], ta: [0.08, 0.02, -0.05], up: [0, 0, 1], fov: 30 };
// TURN: degrees the logo is turned clockwise on screen (the camera goes around it). 30°
// (2026-12-06, user: "more like the diamond shape as opposed to square"), then back a tad
// to 22° (same day); 0 = the first look. --turn <deg> overrides it, to try angles.
const TURN = process.argv.includes('--turn') ? Number(process.argv[process.argv.indexOf('--turn') + 1]) : 22;
{
  const r = (TURN * Math.PI) / 180;
  const [x, y, z] = VIEW.ro;
  VIEW.ro = [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r), z];
}
// mat: 0 = chrome, 1 = glossy black; in between, a mix. MAT: the dark slabs' look: glossy
// black with some chrome in it (2026-12-06, user: "a little lighter/more chrome looking").
// --mat <0…1> overrides it, to try looks.
const MAT = process.argv.includes('--mat') ? Number(process.argv[process.argv.indexOf('--mat') + 1]) : 0.8;
const RENDERS = TRY
  ? [{ file: path.join(TRY, 'start-black.png'), mat: 1 }, { file: path.join(TRY, 'start-chrome.png'), mat: 0 }, { file: path.join(TRY, `start-mix.png`), mat: MAT }]
  : [{ file: path.join(__dirname, '..', 'build', 'start-logo.png'), mat: MAT }];

const SHADER = `
precision highp float;
uniform vec2 uRes;
uniform vec3 uRo, uCu, uCv, uCw;
uniform float uF, uMat;

const float H = 0.085;   // half the slab thickness
const float RR = 0.022;  // edge rounding
const vec3 GREEN = vec3(0.16, 1.0, 0.36);

float sdTriangle(vec2 p, vec2 p0, vec2 p1, vec2 p2) {
  vec2 e0 = p1 - p0, e1 = p2 - p1, e2 = p0 - p2;
  vec2 v0 = p - p0, v1 = p - p1, v2 = p - p2;
  vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0);
  vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0);
  vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
  float s = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(min(vec2(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)),
                   vec2(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))),
                   vec2(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}
float slab(vec3 p, float d2) {
  vec2 w = vec2(d2 + RR, abs(p.z) - (H - RR));
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - RR;
}
float ndot(vec2 a, vec2 b) { return a.x * b.x - a.y * b.y; }
float sdRhombus(vec2 p, vec2 b) {
  p = abs(p);
  float h = clamp(ndot(b - 2.0 * p, b) / dot(b, b), -1.0, 1.0);
  float d = length(p - 0.5 * b * vec2(1.0 - h, 1.0 + h));
  return d * sign(p.x * b.y + p.y * b.x - b.x * b.y);
}
// The light under the slabs: a thin glowing diamond just behind them.
float lightDist(vec3 p) {
  float d2 = sdRhombus(p.xy, vec2(0.86, 0.9));
  vec2 w = vec2(d2, abs(p.z + H + 0.09) - 0.004);
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0));
}
// distance, and which piece (0 tl, 1 tr, 2 bottom)
vec2 map(vec3 p) {
  float a = slab(p, sdTriangle(p.xy, ${tri('tl')}));
  float b = slab(p, sdTriangle(p.xy, ${tri('tr')}));
  float c = slab(p, sdTriangle(p.xy, ${tri('bot')}));
  vec2 r = vec2(a, 0.0);
  if (b < r.x) r = vec2(b, 1.0);
  if (c < r.x) r = vec2(c, 2.0);
  return r;
}
vec3 normalAt(vec3 p) {
  vec2 e = vec2(0.0007, 0.0);
  return normalize(vec3(map(p + e.xyy).x - map(p - e.xyy).x, map(p + e.yxy).x - map(p - e.yxy).x, map(p + e.yyx).x - map(p - e.yyx).x));
}
float ao(vec3 p, vec3 n) {
  float o = 0.0, s = 1.0;
  for (int i = 1; i <= 5; i++) { float h = 0.012 * float(i * i); o += (h - map(p + n * h).x) * s; s *= 0.7; }
  return clamp(1.0 - 3.0 * o, 0.0, 1.0);
}
// The studio the metal reflects (the slabs' front faces point to +z): dark, with soft
// light boxes above and a bright horizon; green light everywhere below.
float sb(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }
vec3 env(vec3 d) {
  // A chrome studio: bright sky above a sharp horizon, dark ground under it. The horizon
  // is tilted so it runs just across the faces (the classic chrome-logo reflection).
  vec3 hn = normalize(vec3(-0.2, 1.0, -0.3));
  float hz = dot(d, hn);
  vec3 sky = mix(vec3(0.5, 0.54, 0.6), vec3(1.05, 1.05, 1.08), smoothstep(0.02, 0.45, hz));
  vec3 ground = mix(vec3(0.16, 0.17, 0.19), vec3(0.015), smoothstep(-0.02, -0.55, hz));
  vec3 c = mix(ground, sky, smoothstep(-0.008, 0.008, hz));
  c += vec3(1.0) * 0.9 * exp(-abs(hz - 0.015) * 60.0);                       // a bright line on the horizon
  float th = acos(clamp(d.z, -1.0, 1.0));
  float ph = atan(d.y, d.x);
  c += vec3(1.0) * 2.0 * sb(th, 0.5, 0.8, 0.08) * sb(ph, 2.2, 2.9, 0.15);       // a soft box, upper left
  c *= 1.0 - smoothstep(1.9, 2.4, th);                                         // nothing much straight below…
  c += GREEN * 2.2 * smoothstep(2.3, 2.9, th);                                 // …except the green light
  return c;
}

// The black's studio: dark, with one big soft box the faces sweep across, a small one for
// the bevels, a thin rim line all around, and the green light below.
vec3 envDark(vec3 d) {
  float th = acos(clamp(d.z, -1.0, 1.0));
  float ph = atan(d.y, d.x);
  vec3 c = vec3(0.0);
  c += vec3(1.0, 1.0, 1.03) * 4.5 * sb(th, 0.74, 0.86, 0.08) * sb(ph, 0.2, 1.7, 0.35);
  c += vec3(1.0) * 4.0 * sb(th, 0.25, 0.42, 0.05) * sb(ph, 2.0, 3.0, 0.15);
  c += vec3(0.85, 0.9, 1.0) * 1.4 * exp(-abs(th - 1.42) * 22.0);
  c += GREEN * 2.2 * smoothstep(2.3, 2.9, th);
  return c;
}

void main() {
  vec2 q = (2.0 * gl_FragCoord.xy - uRes) / uRes.y;
  vec3 rd = normalize(q.x * uCu + q.y * uCv + uF * uCw);
  vec3 ro = uRo;
  float t = 0.0, glow = 0.0;
  vec2 hit = vec2(-1.0);
  for (int i = 0; i < 260; i++) {
    vec3 p = ro + rd * t;
    vec2 m = map(p);
    float dl = lightDist(p);
    float step = min(m.x, max(dl * 0.6, 0.006));
    glow += exp(-dl * 30.0) * step * 7.0 + exp(-dl * 11.0) * step * 0.45;
    if (m.x < 0.0004) { hit = m; break; }
    t += step;
    if (t > 12.0) break;
  }
  vec3 col = vec3(0.0);
  float alpha = 0.0;
  if (hit.x >= 0.0) {
    vec3 p = ro + rd * t;
    vec3 n = normalAt(p);
    // the flat faces bulge very slightly (like a shallow lens), so reflections sweep across them
    float w = smoothstep(0.9, 0.995, abs(n.z));
    n = normalize(n + w * vec3(p.xy * 0.2, 0.0) * sign(n.z));
    vec3 v = -rd;
    vec3 r = reflect(rd, n);
    bool green = hit.y < 0.5;
    float fr = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 5.0);
    if (green) {
      // green: a satin painted metal (its own color, lit from the top left, a soft sheen)
      vec3 key = normalize(vec3(-0.45, 0.25, 0.86));
      vec3 base = vec3(0.035, 0.52, 0.12);
      col = base * (0.28 + 0.95 * max(dot(n, key), 0.0)) + env(r) * (0.05 + 0.6 * fr) * 0.5;
    } else {
      // glossy black: dark, with the studio's lights gliding over it (stronger at an angle);
      // chrome: the bright studio; uMat mixes them (1 = all black, 0 = all chrome)
      float F = 0.04 + 0.96 * fr;
      vec3 black = vec3(0.0015) + envDark(r) * F;
      vec3 f0 = vec3(0.86, 0.88, 0.92);
      vec3 chrome = env(r) * (f0 + (1.0 - f0) * fr);
      col = mix(chrome, black, uMat);
    }
    // green light from the panel underneath, on the nearby faces and edges
    float dl = lightDist(p);
    col += GREEN * exp(-dl * 13.0) * (clamp(-n.z, 0.0, 1.0) * 2.2 + 0.45 * (1.0 - clamp(n.z * 1.5, 0.0, 1.0))); // (not on the faces looking up)
    col *= mix(0.35, 1.0, ao(p, n));
    alpha = 1.0;
  }
  if (hit.x >= 0.0) glow *= 0.25; // (the haze shows around the slabs, not over them)
  col += GREEN * glow * 0.55;
  float ga = clamp(glow * 0.55, 0.0, 1.0);
  alpha = max(alpha, ga);
  col = 1.0 - exp(-col * 1.25);
  col = pow(col, vec3(1.0 / 2.2));
  gl_FragColor = vec4(col, alpha);
}`;

const norm = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => a.map((x, i) => x - b[i]);

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { backgroundThrottling: false } });
  await win.loadURL('data:text/html,<html><body></body></html>');
  await win.webContents.executeJavaScript(`(() => {
    const S = 2048;
    const c = document.createElement('canvas'); c.width = c.height = S;
    const gl = c.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: false, alpha: true, antialias: false });
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }'));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, ${JSON.stringify(SHADER)}));
    gl.linkProgram(prog); gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    window.render = (cam) => {
      const U = (n) => gl.getUniformLocation(prog, n);
      gl.viewport(0, 0, S, S);
      gl.uniform2f(U('uRes'), S, S);
      gl.uniform3fv(U('uRo'), cam.ro); gl.uniform3fv(U('uCu'), cam.cu); gl.uniform3fv(U('uCv'), cam.cv); gl.uniform3fv(U('uCw'), cam.cw);
      gl.uniform1f(U('uF'), cam.f); gl.uniform1f(U('uMat'), cam.mat);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.SCISSOR_TEST);
      const T = 128;
      for (let y = 0; y < S; y += T) for (let x = 0; x < S; x += T) { gl.scissor(x, y, T, T); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.finish(); }
      gl.disable(gl.SCISSOR_TEST);
      // 2048 → 1024 (each output pixel averages 2 × 2: smooth edges)
      const o = document.createElement('canvas'); o.width = o.height = 1024;
      const g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, 1024, 1024);
      return o.toDataURL('image/png').split(',')[1];
    };
    return gl.getParameter(gl.RENDERER);
  })()`).then((r) => console.log('renderer:', r));

  const cw = norm(sub(VIEW.ta, VIEW.ro));
  const cu = norm(cross(cw, VIEW.up));
  const cv = cross(cu, cw);
  for (const r of RENDERS) {
    const b64 = await win.webContents.executeJavaScript(`render(${JSON.stringify({ ro: VIEW.ro, cu, cv, cw, f: 1 / Math.tan((VIEW.fov * Math.PI) / 360), mat: r.mat })})`);
    fs.mkdirSync(path.dirname(r.file), { recursive: true });
    fs.writeFileSync(r.file, Buffer.from(b64, 'base64'));
    console.log('Wrote', r.file);
  }
  app.exit(0);
});
