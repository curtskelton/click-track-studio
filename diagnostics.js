// diagnostics.js — (main process) What to do when the window goes black or freezes, and
// a plain-text diary of it, so we can find out why.
//
// The app's window is drawn by a separate "GPU process" that talks to the graphics card.
// If the graphics card is switched or reset (a laptop flipping between its Intel and
// NVIDIA chips, a monitor waking up or going away, Parsec connecting or disconnecting,
// the graphics driver restarting), that process can crash, and the window turns black
// and stops repainting, so it looks frozen. So:
//
//   • Everything like that is written to diagnostics.log in the app's data folder
//     (View → Diagnostics Log…): graphics or page crashes, the page not responding,
//     screens added / removed / changed, sleep and wake. Also the page's own errors.
//   • Crash reports ("minidumps") are kept on this computer (never sent anywhere), in
//     the Crashpad folder next to it.
//   • After a graphics crash or a screen change, the window is told to repaint itself.
//     If the page itself crashes, it's reloaded (your work is autosaved).
//   • If the page stops responding for a while, you're asked: keep waiting, or reload.
//   • View → Use Graphics Card (Hardware Acceleration): turn it off to test whether the
//     black screens come from the graphics side (it takes effect after a restart).

const { app, crashReporter, screen, powerMonitor, dialog, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const logFile = () => path.join(app.getPath('userData'), 'diagnostics.log');
const settingsFile = () => path.join(app.getPath('userData'), 'graphics.json');
const MAX_LOG = 1e6; // 1 MB: past that, only the newer half is kept

function stamp() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// Add a line to the diary.
function log(text) {
  try {
    const file = logFile();
    try {
      if (fs.statSync(file).size > MAX_LOG) {
        const keep = fs.readFileSync(file, 'utf8').slice(-MAX_LOG / 2);
        fs.writeFileSync(file, `(older lines removed)\n${keep.slice(keep.indexOf('\n') + 1)}`);
      }
    } catch { /* no log yet */ }
    fs.appendFileSync(file, `${stamp()}  ${text}\n`);
  } catch { /* the diary is never allowed to cause trouble itself */ }
}

// ---------- The hardware acceleration switch ----------

function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) || {}; } catch { return {}; }
}
const hardwareAccelerationOn = () => readSettings().hardwareAcceleration !== false;

// Turn it on / off. Takes effect the next time the app starts, so it offers to restart.
async function setHardwareAcceleration(on, win) {
  try { fs.writeFileSync(settingsFile(), JSON.stringify({ ...readSettings(), hardwareAcceleration: on })); } catch { /* ignore */ }
  log(`Hardware acceleration turned ${on ? 'ON' : 'OFF'} (from the next start)`);
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    message: on ? 'Enable hardware acceleration?' : 'Disable hardware acceleration?',
    detail: 'Takes effect after restart.',
    buttons: ['Restart Now', 'Later'],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) {
    app.relaunch();
    win.close(); // (asks about unsaved changes first; if you cancel, nothing restarts)
  }
}

// ---------- Setting up ----------

// Before the app is ready: crash reports kept locally, and the graphics switch.
function beforeReady() {
  try { crashReporter.start({ uploadToServer: false }); } catch { /* not essential */ }
  if (!hardwareAccelerationOn()) app.disableHardwareAcceleration();
}

let lastWin = null;
const repaint = (why) => {
  // Ask the window to draw itself again, now and a moment later (the graphics process may
  // still be starting up again).
  for (const delay of [300, 1500]) {
    setTimeout(() => {
      if (lastWin && !lastWin.isDestroyed()) lastWin.webContents.invalidate();
    }, delay);
  }
  if (why) log(`  → asked the window to repaint (${why})`);
};

// Once the app is ready: the start line, and everything that isn't about one window.
function afterReady() {
  let gpu = '';
  try {
    const f = app.getGPUFeatureStatus();
    gpu = `gpu_compositing=${f.gpu_compositing}, 2d_canvas=${f['2d_canvas']}, webgl2=${f.webgl2}`;
  } catch { /* ignore */ }
  const displays = screen.getAllDisplays().map((d) => `${d.size.width}x${d.size.height}@${d.scaleFactor}`).join(', ');
  log(`---- Started: Click Track Studio ${app.getVersion()}, Electron ${process.versions.electron}, hardware acceleration ${hardwareAccelerationOn() ? 'ON' : 'OFF'}; ${gpu}; screens: ${displays}`);
  app.getGPUInfo('basic').then((info) => {
    const list = (info.gpuDevice || []).map((g) => `${vendorName(g.vendorId)} ${g.deviceId.toString(16)}${g.active ? ' (in use)' : ''} driver ${g.driverVersion || '?'}`);
    if (list.length) log(`Graphics: ${list.join(' | ')}`);
  }).catch(() => {});

  app.on('child-process-gone', (_e, d) => {
    log(`!! ${d.type} process gone: ${d.reason} (exit code ${d.exitCode}${d.name ? `, ${d.name}` : ''})`);
    if (d.type === 'GPU') {
      repaint('graphics process restarted');
      setTimeout(() => log(`  graphics now: ${gpuStatus()}`), 3000);
    }
  });
  screen.on('display-added', (_e, d) => { log(`Screen added: ${d.size.width}x${d.size.height}`); repaint('screen added'); });
  screen.on('display-removed', (_e, d) => { log(`Screen removed: ${d.size.width}x${d.size.height}`); repaint('screen removed'); });
  screen.on('display-metrics-changed', (_e, d, changed) => {
    if (!changed.length) return;
    log(`Screen changed (${changed.join(', ')}): ${d.size.width}x${d.size.height}@${d.scaleFactor}`);
    repaint();
  });
  // Is the graphics card really in use? (Right at the start it can still say "software"
  // while the graphics process starts, so it's noted again a few seconds later.)
  setTimeout(() => log(`Graphics in use: ${gpuStatus()}`), 6000);
  for (const ev of ['suspend', 'resume', 'lock-screen', 'unlock-screen']) {
    powerMonitor.on(ev, () => {
      log(`Computer: ${ev}`);
      if (ev === 'resume' || ev === 'unlock-screen') repaint(ev);
    });
  }
}

// The window: page crashes, freezes, and the page's own errors.
function watchWindow(win) {
  lastWin = win;
  const wc = win.webContents;
  wc.on('render-process-gone', (_e, d) => {
    log(`!! The page crashed: ${d.reason} (exit code ${d.exitCode})`);
    if (d.reason === 'clean-exit') return;
    setTimeout(() => {
      if (win.isDestroyed()) return;
      log('  → reloading the page (the work is in the autosave)');
      wc.reload();
    }, 600);
  });

  // Not responding: note when it starts and ends; after a while, offer to reload.
  let stuckSince = 0;
  let asking = false;
  wc.on('unresponsive', () => {
    stuckSince = Date.now();
    log('!! The page stopped responding');
    setTimeout(async () => {
      if (!stuckSince || asking || win.isDestroyed()) return;
      asking = true;
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning',
        message: 'Click Track Studio is not responding',
        detail: 'Your work is autosaved.',
        buttons: ['Wait', 'Reload'],
        defaultId: 0,
        cancelId: 0,
      });
      asking = false;
      if (response === 1 && !win.isDestroyed()) {
        log('  → reloaded by you after it stopped responding');
        wc.forcefullyCrashRenderer();
        wc.reload();
      }
    }, 10000);
  });
  wc.on('responsive', () => {
    if (stuckSince) log(`The page is responding again (after ${((Date.now() - stuckSince) / 1000).toFixed(1)} s)`);
    stuckSince = 0;
  });

  // The page's own errors (at most 50 per run, so the diary doesn't fill up).
  let errors = 0;
  wc.on('console-message', (e) => {
    if (e.level !== 'error' && e.level !== 3) return;
    if (++errors > 50) return;
    log(`Page error: ${String(e.message).slice(0, 400)}${e.sourceId ? ` (${path.basename(e.sourceId)}:${e.lineNumber})` : ''}`);
  });
  // Coming back to the window: make sure it's drawn.
  win.on('restore', () => repaint());
  win.on('show', () => repaint());
}

// The menu items (View menu).
function menuItems(getWin) {
  return [
    {
      label: 'Hardware Acceleration',
      type: 'checkbox',
      checked: hardwareAccelerationOn(),
      click: (item) => setHardwareAcceleration(item.checked, getWin()),
    },
    {
      label: 'Diagnostics Log…',
      click: () => {
        if (!fs.existsSync(logFile())) log('(log opened)');
        shell.openPath(logFile());
      },
    },
  ];
}

function gpuStatus() {
  try {
    const f = app.getGPUFeatureStatus();
    return `gpu_compositing=${f.gpu_compositing}, 2d_canvas=${f['2d_canvas']}, webgl2=${f.webgl2}`;
  } catch { return '?'; }
}

function vendorName(id) {
  return { 0x10de: 'NVIDIA', 0x8086: 'Intel', 0x1002: 'AMD', 0x1414: 'Microsoft' }[id] || `vendor ${id.toString(16)}`;
}

module.exports = { beforeReady, afterReady, watchWindow, menuItems, log };
