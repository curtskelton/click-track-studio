// make-tour-shots.js — Makes the tour's screenshots (src/tour/*.png) and where their marks go
// (src/tour/shots.js), from the real app in a hidden window.
//
// It builds a small demo show first: six made-up light passes (drawn here, kept in a temp
// folder), a song, song sections and some hits, then poses the app for each slide (a menu
// open, a box open…) and takes a picture of that part of the window.
//
// Run it from this app's folder (the song is optional; it defaults to the test song):
//   node_modules\electron\dist\electron.exe tools\make-tour-shots.js ["song.wav"]
// Then look at the pictures: the tour shows them as they are.

const { app, BrowserWindow, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const APP = path.join(__dirname, '..');
const OUT = path.join(APP, 'src', 'tour');
const DEMO = path.join(os.tmpdir(), 'cts-tour-demo');
const SONG = process.argv.slice(2).find((a) => /\.(wav|mp3|aiff?|m4a|flac)$/i.test(a))
  || path.join(APP, '..', 'CTS Tests', 'fixtures', '16. WE DON\'T TALK 03_15_00_00.wav');
const WIDTH = 1600;
const HEIGHT = 1000;
const MAX_PX = 1800; // the widest a screenshot is saved (the tour shows them up to ~900 px)

process.env.CTS_APP = APP; // (so the app doesn't touch the file types in the registry)
BrowserWindow.prototype.show = function () {};
BrowserWindow.prototype.focus = function () {};
BrowserWindow.prototype.maximize = function () {};
BrowserWindow.prototype.setFullScreen = function () {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The demo light passes: dark stage looks with colored beams (1920 × 1080).
const LOOKS = [
  ['Back Rim', { beams: 7, from: 'top', color: [235, 240, 255], spread: 0.9, width: 0.05, glow: 0.25 }],
  ['Floor Green', { pools: 4, color: [60, 255, 120], glow: 0.35 }],
  ['Haze Magenta', { beams: 5, from: 'fan', color: [255, 60, 200], spread: 1.2, width: 0.08, glow: 0.4 }],
  ['Key Warm', { beams: 2, from: 'side', color: [255, 170, 70], spread: 0.3, width: 0.16, glow: 0.3 }],
  ['Wash Blue', { wash: true, color: [40, 90, 255], glow: 0.3 }],
];
const drawLooks = `(() => {
  const LOOKS = ${JSON.stringify(LOOKS)};
  return LOOKS.map(([name, o]) => {
    const c = document.createElement('canvas'); c.width = 1920; c.height = 1080;
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 1920, 1080);
    g.globalCompositeOperation = 'lighter';
    const rgba = (a) => 'rgba(' + o.color.join(',') + ',' + a + ')';
    // haze glow
    const hz = g.createRadialGradient(960, 420, 50, 960, 420, 1100);
    hz.addColorStop(0, rgba(o.glow * 0.5)); hz.addColorStop(1, rgba(0));
    g.fillStyle = hz; g.fillRect(0, 0, 1920, 1080);
    if (o.wash) {
      const w = g.createLinearGradient(0, 0, 0, 1080); w.addColorStop(0, rgba(0.02)); w.addColorStop(0.6, rgba(0.25)); w.addColorStop(1, rgba(0.6));
      g.fillStyle = w; g.fillRect(0, 0, 1920, 1080);
    }
    for (let i = 0; i < (o.beams || 0); i++) {
      const k = o.beams === 1 ? 0.5 : i / (o.beams - 1);
      let sx, sy, ex, ey;
      if (o.from === 'top') { sx = 260 + k * 1400; sy = -40; ex = sx + (k - 0.5) * 500 * o.spread; ey = 1100; }
      else if (o.from === 'fan') { sx = 960; sy = 1120; ex = 960 + (k - 0.5) * 3000 * o.spread; ey = -100; }
      else { sx = i ? 2000 : -80; sy = 220; ex = i ? 700 : 1220; ey = 1080; }
      const len = Math.hypot(ex - sx, ey - sy); const ang = Math.atan2(ey - sy, ex - sx);
      g.save(); g.translate(sx, sy); g.rotate(ang);
      const half = len * o.width;
      const bg = g.createLinearGradient(0, 0, len, 0); bg.addColorStop(0, rgba(0.95)); bg.addColorStop(0.6, rgba(0.35)); bg.addColorStop(1, rgba(0.05));
      g.fillStyle = bg; g.filter = 'blur(14px)';
      g.beginPath(); g.moveTo(0, -6); g.lineTo(len, -half); g.lineTo(len, half); g.lineTo(0, 6); g.closePath(); g.fill();
      g.restore();
    }
    for (let i = 0; i < (o.pools || 0); i++) {
      const x = 360 + i * 400; const pg = g.createRadialGradient(x, 900, 10, x, 900, 260);
      pg.addColorStop(0, rgba(0.95)); pg.addColorStop(1, rgba(0));
      g.save(); g.translate(0, 900); g.scale(1, 0.35); g.translate(0, -900); g.fillStyle = pg; g.fillRect(x - 300, 600, 600, 600); g.restore();
      const sp = g.createLinearGradient(x, 0, x, 900); sp.addColorStop(0, rgba(0)); sp.addColorStop(1, rgba(0.35));
      g.fillStyle = sp; g.filter = 'blur(20px)'; g.beginPath(); g.moveTo(x - 20, 0); g.lineTo(x + 20, 0); g.lineTo(x + 170, 900); g.lineTo(x - 170, 900); g.fill(); g.filter = 'none';
    }
    return [name, c.toDataURL('image/png').split(',')[1]];
  });
})()`;

const USERDATA = path.join(os.tmpdir(), 'cts-tour-shots-userdata');
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level >= 3) console.log('[page]', String(e.message).slice(0, 300)); });
  win.webContents.once('did-finish-load', () => run(win).catch((err) => { console.log('ERROR', err); }).finally(() => app.exit(0)));
});
fs.rmSync(USERDATA, { recursive: true, force: true });
app.setPath('userData', USERDATA);
require(path.join(APP, 'main.js'));

async function run(win) {
  const js = (code) => win.webContents.executeJavaScript(code);
  const q = async (code) => JSON.parse(await js(`JSON.stringify(${code})`));
  const waitFor = async (code, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await q(code)) return true; await sleep(150); } throw new Error(`timed out: ${code}`); };
  const shots = {};
  // A picture of rect (window px), with marks { key: rect } → percent of the picture.
  const snap = async (name, rect, marks = {}) => {
    win.webContents.invalidate(); await sleep(350);
    await win.webContents.capturePage({ x: 0, y: 0, width: 4, height: 4 }); await sleep(200); // (makes sure the latest frame is painted)
    const r = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.w), height: Math.round(rect.h) };
    let img = await win.webContents.capturePage(r);
    if (img.getSize().width > MAX_PX) img = img.resize({ width: MAX_PX, quality: 'best' });
    fs.writeFileSync(path.join(OUT, `${name}.png`), img.toPNG());
    const pct = (v) => Math.round(v * 1000) / 10;
    const m = {};
    for (const [k, b] of Object.entries(marks)) {
      if (!b) { console.log(`  (no mark "${k}" on ${name})`); continue; }
      const x0 = Math.max(b.x, rect.x), y0 = Math.max(b.y, rect.y);
      const x1 = Math.min(b.x + b.w, rect.x + rect.w), y1 = Math.min(b.y + b.h, rect.y + rect.h);
      m[k] = { x: pct((x0 - rect.x) / rect.w), y: pct((y0 - rect.y) / rect.h), w: pct((x1 - x0) / rect.w), h: pct((y1 - y0) / rect.h) };
    }
    shots[name] = { file: `${name}.png`, w: img.getSize().width, h: img.getSize().height, marks: m };
    console.log(`${name}: ${img.getSize().width}×${img.getSize().height}`, Object.keys(m).join(' '));
  };
  // Page helpers (window coordinates).
  await js(`window.__t = {
    box: (el) => { if (typeof el === 'string') el = document.querySelector(el); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; },
    canvas: () => cts.timeline.canvas.getBoundingClientRect(),
    // A rect in timeline canvas px → window px.
    tl: (x, y, w, h) => { const c = cts.timeline.canvas.getBoundingClientRect(); return { x: c.left + x, y: c.top + y, w, h }; },
    row: (layerId) => cts.timeline.rows.findIndex((r) => r.id === layerId),
    headerW: () => cts.timeline.xAt(cts.timeline.scrollX),
    union: (...bs) => { bs = bs.filter(Boolean); const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y)); return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y }; },
    menu: () => window.__t.box('.ctx-menu'),
    rightClick: (x, y) => { const c = cts.timeline.canvas; const r = c.getBoundingClientRect(); c.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + x, clientY: r.top + y })); },
    closeAll: () => { document.querySelector('.ctx-menu')?.remove(); for (const id of ['cb-close', 'qf-close', 'cp-close', 'fx-close', 'vt-close']) { const b = document.getElementById(id); if (b && b.offsetParent) b.click(); } document.querySelectorAll('.add-menu, .dropdown-menu').forEach((m) => m.remove()); },
  }; 0`);

  win.setSize(WIDTH, HEIGHT);
  await waitFor(`Boolean(document.getElementById('new-project-dialog')?.open)`);
  await sleep(500);
  await js(`document.getElementById('np-create').click(); 0`);
  await sleep(400);

  // ---- The demo show ----
  fs.mkdirSync(DEMO, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });
  const looks = await js(drawLooks);
  const files = looks.map(([name, b64]) => { const f = path.join(DEMO, `${name}.png`); fs.writeFileSync(f, Buffer.from(b64, 'base64')); return f; });
  // The song keeps a neutral name in the panel.
  const song = path.join(DEMO, `Demo Song${path.extname(SONG)}`);
  if (!fs.existsSync(song)) fs.copyFileSync(SONG, song);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [song] });
  await js(`document.getElementById('btn-load-song').click(); 0`);
  await waitFor(`cts.engine.duration > 0 && cts.store.project.clicks.length > 40`, 30000);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files });
  await js(`cts.runCommand('importLayers'); 0`);
  await waitFor(`cts.store.project.layers.filter((l) => l.image || l.viewerImage).length >= 5`, 20000).catch(() => {});
  await sleep(800);
  const plan = await js(`(async () => {
    const S = await import('./state/sections.js');
    const p = cts.store.project; const A = cts.actions; const fps = p.settings.fps;
    const beats = p.clicks; const per = p.settings.grid?.beatsPerBar || 4;
    const bar = (n) => beats[Math.min(beats.length - 1, n * per)];
    const L = p.layers; // bottom first: 0 Back Rim … 4 Wash Blue, 5 empty
    // Sections
    for (const [b, name] of [[0, 'Intro'], [8, 'Verse'], [16, 'Chorus'], [24, 'Verse'], [32, 'Chorus'], [40, 'Bridge'], [48, 'Outro']]) S.addSection(bar(b), name, { songEnd: cts.engine.duration });
    const hit = (li, t, len, fi, fo) => { const h = A.addHit(L[li].id, t, { checkpointLabel: null }); if (h) { h.length = len; h.fadeIn = fi; h.fadeOut = fo; } return h; };
    // Intro: a slow blue wash per bar
    for (let b = 0; b < 8; b++) hit(4, bar(b), Math.round((bar(b + 1) - bar(b)) * fps), 8, 20);
    // Verses: warm key on each bar, rim on beats 2 and 4
    for (const v of [8, 24]) for (let b = v; b < v + 8; b++) {
      hit(3, bar(b), 12, 0, 12);
      hit(0, beats[b * per + 1], 6, 0, 6); hit(0, beats[b * per + 3], 6, 0, 6);
    }
    // Choruses: a chase on every beat across the layers, wash on the downbeats
    for (const c of [16, 32]) for (let k = 0; k < 8 * per; k++) {
      const t = beats[c * per + k]; hit(k % 4, t, 18, 0, 16);
      if (k % per === 0) hit(4, t, 26, 0, 24);
    }
    // Outro: one bar of a chase (for Continue Pattern)
    for (let k = 0; k < per; k++) hit(k % 4, beats[48 * per + k], 18, 0, 16);
    // The empty top layer: a placeholder for a pass that isn't rendered yet
    L[5].name = 'Strobe White';
    cts.store.emit('hits');
    return { chorus: bar(16), chorusEnd: bar(24), verse: bar(8), verseEnd: bar(16), bridge: bar(40), outro: bar(48), barLen: bar(17) - bar(16), beat: beats[1] - beats[0] };
  })()`);
  // The top (empty) layer becomes a placeholder.
  await js(`(() => { const p = cts.store.project; const top = p.layers[p.layers.length - 1]; const i = window.__t.row(top.id);
    cts.timeline.onContextMenu({ layer: top, onPicture: true, inHeader: true, clientX: 300, clientY: 300 }); })(); 0`);
  await sleep(200);
  await js(`(() => { const b = [...document.querySelectorAll('.ctx-menu button')].find((x) => /^Placeholder/.test(x.textContent)); b?.click(); document.querySelector('.ctx-menu')?.remove(); })(); 0`);
  await sleep(300);
  // In the chorus, with several lights on.
  const showAt = async (t, pps, scroll) => {
    await js(`(() => { cts.engine.seek(${t}); const tl = cts.timeline; tl.pxPerSec = ${pps}; tl.scrollX = ${scroll}; tl.scrollY = 0; tl.clampScroll?.(); tl.requestDraw(); })(); 0`);
    await sleep(900);
  };

  // ---- 1. The layout ----
  await showAt(plan.chorus + plan.beat * 1.3, 28, Math.max(0, plan.chorus - 22));
  await snap('layout', { x: 0, y: 0, w: WIDTH, h: await q('window.innerHeight') }, await q(`({ project: __t.box('#panel-project'), viewer: __t.box('#panel-viewer'), timeline: __t.box('#panel-timeline') })`));

  // ---- 2. Hits: some selected (their fade handles, the triangles, show), some with
  // curved fades (Right-click → fade shapes). Put back after the picture. ----
  await js(`(() => { const p = cts.store.project; const L = p.layers; const end = ${plan.chorus + plan.beat * 16};
    const inChorus = (li) => p.hits.filter((h) => h.layer === L[li].id && h.time >= ${plan.chorus} - 0.01 && h.time < end).sort((a, b) => a.time - b.time);
    window.__undoHits = p.hits.map((h) => ({ h, fadeIn: h.fadeIn, fadeOut: h.fadeOut, fadeInShape: h.fadeInShape, fadeOutShape: h.fadeOutShape }));
    const set = (h, fi, fo, si, so) => { h.fadeIn = fi; h.fadeOut = fo; if (si) h.fadeInShape = si; if (so) h.fadeOutShape = so; };
    inChorus(4).forEach((h, i) => set(h, 8, 18, i % 2 ? 'smooth' : null, 'slowFinish'));          // the wash: smooth / bright curves
    inChorus(2).forEach((h, i) => set(h, 0, 16, null, i % 2 ? null : 'slowStart'));             // magenta: every other one a dark curve
    const sel = [...inChorus(0).slice(0, 2), ...inChorus(1).slice(0, 2), ...inChorus(3).slice(0, 1)];
    for (const h of sel) set(h, 4, 9);                                                          // straight fades in and out
    cts.store.selection.clear(); for (const h of sel) cts.store.selection.add(h.id);
    cts.store.emit('hits'); cts.store.emit('selection'); })(); 0`);
  await showAt(plan.chorus + plan.beat * 1.3, 240, plan.chorus - plan.beat * 0.6); // (close: the triangles show)
  await snap('hits', await q(`(() => { const c = __t.canvas(); return { x: c.left, y: c.top, w: c.width, h: Math.min(c.height, 470) }; })()`), await q(`(() => {
    const t = cts.timeline; const p = cts.store.project; const fps = p.settings.fps;
    const L = p.layers[1]; const i = __t.row(L.id); const y = t.laneY(i); const lh = t.laneY(i + 1) - y;
    const h = p.hits.filter((x) => x.layer === L.id && x.time >= ${plan.chorus}).sort((a, b) => a.time - b.time)[0];
    const x0 = t.xAt(h.time), w = h.length / fps * t.pxPerSec, fo = h.fadeOut / fps * t.pxPerSec;
    const hw = __t.headerW();
    return {
      layer: __t.tl(hw - 46, y + 2, 44, lh - 4),
      hit: __t.tl(x0 - 3, y + 1, w + 6, lh - 2),
      fade: __t.tl(x0 + w - fo - 2, y + 4, fo + 6, lh - 8),
      beat: __t.tl(x0 - 30, 20, 60, 30),
    };
  })()`));
  await js(`(() => { for (const u of window.__undoHits) { u.h.fadeIn = u.fadeIn; u.h.fadeOut = u.fadeOut; for (const k of ['fadeInShape', 'fadeOutShape']) { if (u[k]) u.h[k] = u[k]; else delete u.h[k]; } }
    cts.store.selection.clear(); cts.store.emit('hits'); cts.store.emit('selection'); })(); 0`);

  // ---- 3. Time selection (right-click inside it) ----
  await showAt(plan.chorus, 80, plan.chorus - 2.5);
  await js(`cts.timeRanges.setRange({ start: ${plan.chorus}, end: ${plan.chorus + plan.barLen * 4} }); 0`); await sleep(300);
  await js(`__t.rightClick(cts.timeline.xAt(${plan.chorus + plan.barLen * 3.3}), 75); 0`); await sleep(300);
  await snap('range', await q(`(() => { const c = __t.canvas(); return { x: c.left, y: c.top, w: c.width, h: Math.min(c.height, 420) }; })()`), await q(`(() => {
    const t = cts.timeline; const x0 = t.xAt(${plan.chorus}), x1 = t.xAt(${plan.chorus + plan.barLen * 4});
    return { range: __t.tl(x0, 0, x1 - x0, 128), menu: __t.menu() };
  })()`));
  await js(`__t.closeAll(); cts.timeRanges.clearRanges(); 0`);

  // ---- 4. + Add (Constant Beat, in a time selection, on four selected layers) ----
  await showAt(plan.bridge, 40, plan.bridge - 6);
  await js(`cts.timeRanges.setRange({ start: ${plan.bridge}, end: ${plan.bridge + plan.barLen * 4} }); 0`); await sleep(300);
  await js(`(() => { const p = cts.store.project; cts.store.layerSelection.clear(); for (const l of p.layers.slice(0, 4)) cts.store.layerSelection.add(l.id); cts.store.emit('layerSelection'); })(); 0`);
  await js(`document.getElementById('btn-add-menu').click(); 0`); await sleep(300);
  const addMenu = await q(`__t.menu()`);
  await js(`(() => { const b = [...document.querySelectorAll('.ctx-menu button')].find((x) => /^Constant Beat/.test(x.textContent)); b?.click(); })(); 0`); await sleep(500);
  await js(`(() => { const s = document.getElementById('cb-pattern'); const o = [...s.options].find((x) => /Chase Up/i.test(x.textContent)); if (o) { s.value = o.value; s.dispatchEvent(new Event('change')); } })(); 0`); await sleep(500);
  await snap('add', await q(`__t.box('#panel-timeline')`), await q(`(() => {
    const t = cts.timeline; const p = cts.store.project; const ids = p.layers.slice(0, 4).map((l) => __t.row(l.id)); const y0 = t.laneY(Math.min(...ids)), y1 = t.laneY(Math.max(...ids) + 1);
    const x0 = t.xAt(${plan.bridge}), x1 = Math.min(t.xAt(${plan.bridge + plan.barLen * 4}), document.getElementById('beat-panel').getBoundingClientRect().left - __t.canvas().left - 6); // (the part the box doesn't cover)
    return { range: __t.tl(x0, 0, x1 - x0, 128), menu: __t.box('#btn-add-menu'), layers: __t.tl(2, y0, __t.headerW() - 4, y1 - y0), box: __t.box('#beat-panel') };
  })()`));
  await js(`__t.closeAll(); cts.timeRanges.clearRanges(); cts.store.layerSelection.clear(); cts.store.emit('layerSelection'); 0`);

  // ---- 5. Placeholders: right-click a picture icon (Strobe White, already a placeholder) ----
  await showAt(plan.chorus, 28, Math.max(0, plan.chorus - 22));
  await js(`(() => { const t = cts.timeline; const p = cts.store.project; const L = p.layers[5]; const i = __t.row(L.id); const r = t.pictureRect(t.laneY(i));
    t.onContextMenu({ layer: L, onPicture: true, inHeader: true, clientX: __t.canvas().left + r.x + r.w, clientY: __t.canvas().top + r.y + r.h }); window.__pic = r; })(); 0`); await sleep(300);
  await snap('picture', await q(`(() => { const c = __t.canvas(); return { x: c.left, y: c.top + 100, w: Math.min(c.width, 820), h: Math.min(c.height - 100, 360) }; })()`), await q(`(() => {
    const r = window.__pic; return { icon: __t.tl(r.x - 3, r.y - 3, r.w + 6, r.h + 6), menu: __t.menu() };
  })()`));
  await js(`__t.closeAll(); 0`);

  // ---- 6. Temp effects ----
  await js(`(() => { const L = cts.store.project.layers[4]; cts.actions.setLayersEffect([L.id], 'lumetri', { on: true, temperature: 45, saturation: 130 }); })(); 0`);
  await showAt(plan.chorus + plan.beat * 1.3, 28, Math.max(0, plan.chorus - 22));
  await js(`(() => { const t = cts.timeline; const L = cts.store.project.layers[4]; const i = __t.row(L.id); const r = t.switchRects(t.laneY(i)).fx; window.__fx = r;
    t.onEffects({ ids: [L.id], clientX: __t.canvas().left + r.x + 150, clientY: __t.canvas().top + r.y - 300 }); })(); 0`); await sleep(600);
  await snap('effects', { x: 0, y: 0, w: WIDTH, h: await q('window.innerHeight') }, await q(`(() => { const r = window.__fx; return { fx: __t.tl(r.x - 4, r.y - 4, r.w + 8, r.h + 8), window: __t.box('#fx-panel') }; })()`));
  await js(`__t.closeAll(); 0`);

  // ---- 7. Song sections ----
  await showAt(plan.verse, 12, 0);
  await js(`(async () => { const S = await import('./state/sections.js'); const span = S.sectionSpans().filter((s) => s.section.name.startsWith('Chorus'))[0]; window.__span = span;
    const t = cts.timeline; const x = t.xAt(span.start + (span.end - span.start) * 0.4);
    t.onContextMenu({ area: 'sections', section: span, time: span.start, clientX: __t.canvas().left + x, clientY: __t.canvas().top + 12 }); })(); 0`); await sleep(400);
  await snap('sections', await q(`(() => { const c = __t.canvas(); return { x: c.left, y: c.top, w: c.width, h: Math.min(c.height, 430) }; })()`), await q(`(() => {
    const c = __t.canvas(); return { strip: __t.tl(__t.headerW(), 0, c.width - __t.headerW(), 18), menu: __t.menu() };
  })()`));
  await js(`__t.closeAll(); 0`);

  // ---- 8. Continue Pattern ----
  await showAt(plan.outro, 60, plan.outro - 1.5);
  await js(`(() => { const p = cts.store.project; const hs = p.hits.filter((h) => h.time >= ${plan.outro} - 0.01 && h.time < ${plan.outro + plan.beat * 3.9});
    cts.store.selection.clear(); for (const h of hs) cts.store.selection.add(h.id); cts.store.emit('selection');
    const t = cts.timeline; cts.continuePattern.open({ clientX: __t.canvas().left + t.xAt(${plan.outro + plan.beat * 9}), clientY: __t.box('#panel-timeline').y - 120 }); })(); 0`); await sleep(700);
  await snap('pattern', await q(`(() => { const u = __t.union(__t.box('#panel-timeline'), __t.box('#pattern-panel')); return { x: u.x, y: u.y, w: u.w, h: Math.min(u.h, window.innerHeight - u.y) }; })()`), await q(`({ box: __t.box('#pattern-panel') })`));
  await js(`__t.closeAll(); cts.store.selection.clear(); cts.store.emit('selection'); 0`);

  // ---- 9. Groups ----
  await js(`(() => { const p = cts.store.project; cts.store.layerSelection.clear(); cts.store.layerSelection.add(p.layers[1].id); cts.store.layerSelection.add(p.layers[2].id); cts.store.emit('layerSelection'); cts.runCommand('newGroup'); })(); 0`);
  await sleep(500);
  await waitFor(`Boolean(document.querySelector('.lane-rename'))`, 5000).catch(() => {});
  await js(`(() => { const i = document.querySelector('.lane-rename'); if (i) i.value = 'Beams'; cts.timeline.renaming?.finish?.(); cts.store.layerSelection.clear(); cts.store.emit('layerSelection'); })(); 0`);
  await sleep(300);
  await showAt(plan.chorus + plan.beat * 1.3, 40, plan.chorus - 4);
  await snap('groups', await q(`(() => { const c = __t.canvas(); return { x: c.left, y: c.top + 100, w: Math.min(c.width, 900), h: Math.min(c.height - 100, 380) }; })()`), await q(`(() => {
    const t = cts.timeline; const i = t.rows.findIndex((r) => r.isGroupHead || r.isGroup); if (i < 0) return {}; const y = t.laneY(i); const lh = t.laneY(i + 1) - y;
    const b = t.blendRect(y); return { group: __t.tl(2, y + 1, __t.headerW() - 4, lh - 2), blend: __t.tl(b.x - 3, b.y - 3, b.w + 6, b.h + 6) };
  })()`));

  // ---- 10. Beats ----
  await js(`(() => { for (const d of document.querySelectorAll('#panel-project details.section')) d.open = d.dataset.section === 'mix'; })(); 0`);
  await showAt(plan.verse + plan.beat * 0.25, 40, plan.verse - 3); // (just after a hit starts: the Viewer shows it)
  await snap('beats', { x: 0, y: 0, w: WIDTH, h: await q('window.innerHeight') }, await q(`({ tempo: __t.box('.tempo-actions'), row: __t.tl(__t.headerW(), 18, __t.canvas().width - __t.headerW(), 32) })`));

  // ---- 11. Export ----
  await js(`(() => { for (const d of document.querySelectorAll('#panel-project details.section')) d.open = d.dataset.section === 'export'; })(); 0`);
  await sleep(400);
  await snap('export', await q(`__t.box('#panel-project')`), await q(`({ xml: __t.box('#btn-export-xml'), nest: __t.box(document.getElementById('xml-nests').closest('label')) })`));

  // ---- shots.js ----
  const body = `// shots.js — Made by tools/make-tour-shots.js: the tour's screenshots (in this folder)
// and where each mark goes on them (percent of the picture). Don't edit by hand.
export const SHOTS = ${JSON.stringify(shots, null, 2)};
`;
  fs.writeFileSync(path.join(OUT, 'shots.js'), body);
  console.log('done:', Object.keys(shots).length, 'shots');
}
