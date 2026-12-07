// layout.js — Makes the gaps between the panels draggable ("splitters"), so you can
// give any panel more room. Sizes are remembered for next time. Double-click a splitter
// to put that one back to its starting size.
//
// How it works: each panel size is a CSS variable on #app (--top-h, --project-w, …) that
// styles.css uses to lay out the grid. Dragging a splitter just changes that variable.
//
// ` (the key left of 1, the same key as ~; Premiere's shortcut too): the panel under the
// mouse fills the whole window. ` again puts everything back. Only classes change
// (.has-max on #app, .panel-max on the panel): the other panels are just hidden, so
// nothing is lost, and each panel redraws itself at its new size.

const STORAGE_KEY = 'cts.layout';

// For each splitter in index.html (data-split="…"):
//   cssVar  – the size it changes
//   panel   – the panel whose size that is (measured when a drag starts)
//   axis    – 'x' (left/right) or 'y' (up/down)
//   sign    – +1 if dragging right/down makes the panel bigger, -1 if it makes it smaller
//   min     – smallest size (px)
//   keep    – how much room must stay for the other panels in that row / column (px)
// (Top row, left to right: Project | Viewer. The Project panel leaves 320 px for the
// Viewer.)
const SPLITS = {
  project: { cssVar: '--project-w', panel: 'panel-project', axis: 'x', sign: 1, min: 260, keep: () => 320 },
  rows: { cssVar: '--top-h', panel: null, axis: 'y', sign: 1, min: 150, keep: () => 230 },
};

const app = () => document.getElementById('app');

// The current size of a panel, in px.
function size(cssVar, panelId) {
  if (cssVar === '--top-h') return document.querySelector('.top-row').getBoundingClientRect().height;
  return document.getElementById(panelId).getBoundingClientRect().width;
}

function load() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}
function save(sizes) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(sizes)); } catch { /* not important */ }
}

export function initLayout({ onResize } = {}) {
  const sizes = load();

  // Keep a size inside its limits for the current window size.
  function clampSize(name, px) {
    const s = SPLITS[name];
    const total = s.axis === 'x' ? window.innerWidth : window.innerHeight;
    return Math.round(Math.max(s.min, Math.min(px, total - s.keep())));
  }

  function apply(name, px) {
    app().style.setProperty(SPLITS[name].cssVar, `${px}px`);
  }

  // Put back the saved sizes (squeezed to fit, if the window got smaller).
  function applyAll() {
    for (const name of Object.keys(SPLITS)) {
      if (sizes[name] != null) apply(name, clampSize(name, sizes[name]));
    }
    onResize?.();
  }

  for (const el of document.querySelectorAll('.splitter')) {
    const name = el.dataset.split;
    const s = SPLITS[name];
    if (!s) continue;

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      el.classList.add('dragging');
      document.body.classList.add(s.axis === 'x' ? 'resizing-v' : 'resizing-h');
      const start = s.axis === 'x' ? e.clientX : e.clientY;
      const startSize = size(s.cssVar, s.panel);

      const onMove = (ev) => {
        const now = s.axis === 'x' ? ev.clientX : ev.clientY;
        sizes[name] = clampSize(name, startSize + s.sign * (now - start));
        apply(name, sizes[name]);
        onResize?.();
      };
      // Listen on the whole window, so the drag keeps going even when the mouse moves
      // faster than the thin bar can follow.
      const onUp = () => {
        el.classList.remove('dragging');
        document.body.classList.remove('resizing-v', 'resizing-h');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        save(sizes);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });

    // Double-click: back to the starting size.
    el.addEventListener('dblclick', () => {
      delete sizes[name];
      app().style.removeProperty(s.cssVar);
      save(sizes);
      onResize?.();
    });
  }

  window.addEventListener('resize', applyAll);
  applyAll();

  // ---- ` : the panel under the mouse fills the window (again: back to normal) ----
  let mouse = { x: -1, y: -1 };
  window.addEventListener('pointermove', (e) => { mouse = { x: e.clientX, y: e.clientY }; }, { passive: true, capture: true });
  const maxed = () => document.querySelector('.panel.panel-max');
  function toggleMaximize() {
    const now = maxed();
    if (now) {
      now.classList.remove('panel-max');
      now.closest('.row')?.classList.remove('max-row');
      app().classList.remove('has-max');
      onResize?.();
      return null;
    }
    const panel = document.elementFromPoint(mouse.x, mouse.y)?.closest('#app > .row > .panel');
    if (!panel) return undefined; // (the mouse isn't over a panel)
    panel.classList.add('panel-max');
    panel.closest('.row').classList.add('max-row');
    app().classList.add('has-max');
    onResize?.();
    return panel;
  }

  // View → Reset Panel Layout
  function reset() {
    if (maxed()) toggleMaximize();
    for (const name of Object.keys(SPLITS)) {
      delete sizes[name];
      app().style.removeProperty(SPLITS[name].cssVar);
    }
    save(sizes);
    onResize?.();
  }

  return { reset, toggleMaximize };
}
