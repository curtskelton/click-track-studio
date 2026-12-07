// contextMenu.js — The small menu that appears when you right-click (on the timeline).
//
// Usage: showContextMenu(x, y, [{ label: 'Add constant beat…', onClick: () => … }, 'sep', …])
// It closes when you pick something, click elsewhere, scroll, or press Esc.
// A row of color dots: { swatches: [{ color, title, selected }], onPick: (color) => … }
// Items can also have dot: '#color' (a small colored dot), checked: true (a ✓) and
// shortcut: 'Ctrl+C' (shown in grey at the right, like Premiere).
// An item with submenu: [ …items… ] opens a second menu beside it (hover or click),
// like "Fade In ▸". Items left out (null / false) are skipped, and a 'sep' never shows
// first, last or twice in a row, so menus can leave out what doesn't apply.

let menu = null;

export function closeContextMenu() {
  menu?.remove();
  menu = null;
}

export function showContextMenu(x, y, items) {
  closeContextMenu();
  menu = document.createElement('div');
  menu.className = 'ctx-menu';
  build(menu, items);
  document.body.appendChild(menu);
  // Keep it inside the window.
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(x, window.innerWidth - r.width - 6)}px`;
  menu.style.top = `${Math.min(y, window.innerHeight - r.height - 6)}px`;
}

// Leave out empty items, and separators that would show first, last or twice in a row.
function tidy(items) {
  const out = [];
  for (const item of items) {
    if (!item) continue;
    if (item === 'sep' && (!out.length || out[out.length - 1] === 'sep')) continue;
    out.push(item);
  }
  while (out[out.length - 1] === 'sep') out.pop();
  return out;
}

// Fill a menu (or submenu) element with its items.
function build(box, list) {
  const items = tidy(list);
  let openSub = null; // this menu's open submenu, if any
  const closeSub = () => {
    openSub?.el.remove();
    openSub?.button.classList.remove('open');
    openSub = null;
  };
  for (const item of items) {
    if (item === 'sep') {
      box.appendChild(Object.assign(document.createElement('div'), { className: 'ctx-sep' }));
      continue;
    }
    if (item.swatches) {
      const row = document.createElement('div');
      row.className = 'ctx-swatches';
      for (const sw of item.swatches) {
        const dot = document.createElement('button');
        dot.className = `ctx-swatch${sw.selected ? ' selected' : ''}`;
        dot.style.setProperty('--sw', sw.color);
        dot.title = sw.title || '';
        dot.addEventListener('click', () => {
          closeContextMenu();
          item.onPick(sw.color);
        });
        row.appendChild(dot);
      }
      row.addEventListener('mouseenter', closeSub);
      box.appendChild(row);
      continue;
    }
    const b = document.createElement('button');
    b.textContent = item.label;
    // A colored dot before the label (section names), and a ✓ for the current choice.
    if (item.dot) {
      const dot = document.createElement('span');
      dot.className = 'ctx-dot';
      dot.style.background = item.dot;
      b.prepend(dot);
    }
    if (item.checked) b.classList.add('checked');
    if (item.shortcut) b.dataset.key = item.shortcut; // (drawn by the CSS, so it isn't part of the label)
    b.disabled = Boolean(item.disabled);
    if (item.title) b.title = item.title;
    if (item.submenu) {
      b.classList.add('has-sub');
      const open = () => {
        if (b.disabled || openSub?.button === b) return;
        closeSub();
        const el = document.createElement('div');
        el.className = 'ctx-menu ctx-sub';
        build(el, item.submenu);
        box.appendChild(el); // inside the main menu, so clicking it doesn't close the menu
        // Beside the item; on the other side if there's no room on the right.
        const br = b.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        const right = br.right + 2;
        el.style.left = `${right + r.width > window.innerWidth - 6 ? br.left - r.width - 2 : right}px`;
        el.style.top = `${Math.max(6, Math.min(br.top - 5, window.innerHeight - r.height - 6))}px`;
        b.classList.add('open');
        openSub = { el, button: b };
      };
      b.addEventListener('mouseenter', open);
      b.addEventListener('click', open);
    } else {
      b.addEventListener('mouseenter', closeSub);
      b.addEventListener('click', () => {
        closeContextMenu();
        item.onClick();
      });
    }
    box.appendChild(b);
  }
}

document.addEventListener('pointerdown', (e) => {
  if (menu && !menu.contains(e.target)) closeContextMenu();
}, true);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menu) closeContextMenu();
}, true);
window.addEventListener('wheel', () => closeContextMenu(), { passive: true });
window.addEventListener('blur', () => closeContextMenu());
