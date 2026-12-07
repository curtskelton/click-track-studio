// make-icon.js — Draws the app's logo and saves it as the app icon:
//   build/icon.png  (512 × 512)
//   build/icon-small.png  (36 × 36, the logo in the app's top bar)
//   build/icon.ico  (all the sizes Windows uses: taskbar, shortcut, window title…)
//
// The logo (chosen 2026-12-06): the diamond a hit makes when its fade in and fade out
// meet at the same point. Two triangles on top, split by a thin gap, one below, in
// polished chrome, with the top-left triangle in the app's green. No background square
// (see-through around it). A faint darker edge keeps the white chrome visible on light
// taskbars. Small sizes (under 64 px) get wider gaps and no glow so they stay crisp.
// The ideas it came from are in Documents\Click Track Studio\Logo Ideas (2026-12-06)
// (chrome-tiles/b-green-corner-mark). The logos before this one are kept in
// build\old logo (2026-11) and build\old logo (2026-12-05).
//
// Run it with Electron (it borrows Electron's built-in browser to draw):
//   node_modules\electron\dist\electron.exe tools\make-icon.js
// It isn't part of the app itself; run it only if you change the logo.

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const SIZES = [16, 24, 32, 48, 64, 128, 256];
const OUT = path.join(__dirname, '..', 'build');

// The logo as an SVG (a 1000 × 1000 drawing), adjusted for the size it's drawn at.
function logoSvg(size) {
  const small = size < 64;
  // The diamond: a little bigger in the box when small (no glow to leave room for).
  const k = small ? 1.1 : 1;
  const CX = 500, MID = 495, TOP = MID - 420 * k, BOTTOM = MID + 420 * k, HALF = 405 * k;
  // The gaps: about 1.7 px wide at the smallest sizes, so they don't disappear.
  const GAP = Math.max(42, (1.7 * 1000) / size), g2 = GAP / 2;
  const leftAt = (y) => (y <= MID ? CX - HALF * (y - TOP) / (MID - TOP) : CX - HALF * (BOTTOM - y) / (BOTTOM - MID));
  const yAtX = (x) => TOP + (MID - TOP) * (CX - x) / HALF;
  const pieces = {
    tl: [[CX - g2, yAtX(CX - g2)], [CX - g2, MID - g2], [leftAt(MID - g2), MID - g2]],
    tr: [[CX + g2, yAtX(CX - g2)], [2 * CX - leftAt(MID - g2), MID - g2], [CX + g2, MID - g2]],
    bot: [[leftAt(MID + g2), MID + g2], [2 * CX - leftAt(MID + g2), MID + g2], [CX, BOTTOM]],
  };
  const radii = { tl: [7, 5, 16], tr: [7, 16, 5], bot: [16, 16, 22] };
  const f = (n) => Math.round(n * 10) / 10;
  // A triangle with softly rounded corners.
  const rounded = (pts, rs) => pts.map((p, i) => {
    const a = pts[(i + 2) % 3], b = pts[(i + 1) % 3];
    const toward = (q, r) => { const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy); const t = Math.min(r, len / 3) / len; return [p[0] + dx * t, p[1] + dy * t]; };
    const s = toward(a, rs[i]), e = toward(b, rs[i]);
    return `${i ? 'L' : 'M'}${f(s[0])},${f(s[1])} Q${f(p[0])},${f(p[1])} ${f(e[0])},${f(e[1])}`;
  }).join(' ') + ' Z';
  const d = Object.fromEntries(Object.keys(pieces).map((key) => [key, rounded(pieces[key], radii[key])]));
  const grad = (id, stops) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="330" y1="${f(TOP)}" x2="670" y2="${f(BOTTOM)}">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
  const edge = Math.max(8, 1000 / size); // the faint dark edge: about 1 px, never thinner
  const piece = (key, fill, shine) => `<path d="${d[key]}" fill="url(#${fill})"/>`
    + (small ? '' : `<g clip-path="url(#c-${key})"><path d="${d[key]}" fill="none" stroke="#fff" stroke-opacity="${shine}" stroke-width="6"/></g>`)
    + `<path d="${d[key]}" fill="none" stroke="#3c424c" stroke-opacity="${small ? 0.7 : 0.45}" stroke-width="${f(edge)}" stroke-linejoin="round"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="${size}" height="${size}">
  <defs>
    ${grad('green', [[0, '#9bf5b3'], [0.45, '#34c062'], [1, '#137036']])}
    ${grad('chrome', [[0, '#ffffff'], [0.45, '#c9ced6'], [1, '#555c68']])}
    ${Object.keys(d).map((key) => `<clipPath id="c-${key}"><path d="${d[key]}"/></clipPath>`).join('')}
    <filter id="glow" x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur in="SourceGraphic" stdDeviation="14" result="b"/><feColorMatrix in="b" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 0.4 0" result="soft"/><feMerge><feMergeNode in="soft"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <g${small ? '' : ' filter="url(#glow)"'}>${piece('tl', 'green', 0.35)}${piece('tr', 'chrome', 0.55)}${piece('bot', 'chrome', 0.55)}</g>
</svg>`;
}

// Draws it in a hidden browser window (it can turn an SVG into a PNG).
function drawScript(size) {
  return `(async () => {
    const img = new Image();
    img.src = 'data:image/svg+xml;base64,${Buffer.from(logoSvg(size)).toString('base64')}';
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = ${size};
    c.getContext('2d').drawImage(img, 0, 0, ${size}, ${size});
    return c.toDataURL('image/png').split(',')[1];
  })()`;
}

// An .ico file can hold PNG pictures directly: a small header, one entry per size,
// then the PNGs one after another.
function buildIco(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // 1 = icon
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e);     // width (0 means 256)
    header.writeUInt8(size >= 256 ? 0 : size, e + 1); // height
    header.writeUInt16LE(1, e + 4);                    // colour planes
    header.writeUInt16LE(32, e + 6);                   // bits per pixel
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<html><body></body></html>');
  fs.mkdirSync(OUT, { recursive: true });
  const pngs = [];
  for (const size of SIZES) {
    const b64 = await win.webContents.executeJavaScript(drawScript(size));
    pngs.push({ size, data: Buffer.from(b64, 'base64') });
  }
  fs.writeFileSync(path.join(OUT, 'icon.ico'), buildIco(pngs));
  const big = await win.webContents.executeJavaScript(drawScript(512));
  fs.writeFileSync(path.join(OUT, 'icon.png'), Buffer.from(big, 'base64'));
  // For the app's top bar (shown at 18 px, sharp on high-DPI screens): drawn the small way.
  const bar = await win.webContents.executeJavaScript(drawScript(36));
  fs.writeFileSync(path.join(OUT, 'icon-small.png'), Buffer.from(bar, 'base64'));
  console.log('Wrote build/icon.ico, build/icon.png and build/icon-small.png');
  app.quit();
});
