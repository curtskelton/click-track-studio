// floatPanel.js — Makes the small floating boxes (Constant beat, Quick fill, Slip
// settings) free to move: drag one by its title bar anywhere in the app window, not just
// over the timeline. "+ Add" opens its box right under the button, so you notice it.
//
// New idea: position: fixed. A "fixed" element is placed relative to the window itself
// (left / top in window pixels), not to the panel it sits in, so it can go anywhere and
// never gets cut off by the timeline's edges. To be safe it's also moved to the end of
// the page (document.body), outside every other panel.

const MARGIN = 8;     // keep this far from the window's edges
const KEEP_TOP = 40;  // at least this much of a box (its title bar) stays on screen

// Set a box's top-left corner (window pixels), kept inside the window.
function moveTo(panel, left, top) {
  const r = panel.getBoundingClientRect();
  const maxLeft = Math.max(MARGIN, window.innerWidth - r.width - MARGIN);
  const maxTop = Math.max(MARGIN, window.innerHeight - KEEP_TOP);
  panel.style.left = `${Math.round(Math.min(Math.max(MARGIN, left), maxLeft))}px`;
  panel.style.top = `${Math.round(Math.min(Math.max(MARGIN, top), maxTop))}px`;
  panel.dataset.placed = '1';
}

// Open a box right under a button (or anything on screen): its left edge lines up with
// the button's, a little below it. If there's no room below, it's moved up to fit.
export function placeUnder(panel, anchorRect) {
  if (panel.hidden) return;
  const h = panel.getBoundingClientRect().height;
  let top = anchorRect.bottom + 6;
  if (top + h > window.innerHeight - MARGIN) top = window.innerHeight - h - MARGIN;
  moveTo(panel, anchorRect.left, top);
}

// Make a box float freely. head: its title bar (drag it to move the box).
export function makeFloating(panel, head) {
  document.body.appendChild(panel);
  panel.classList.add('free');

  // The first time it opens without a place of its own (not from "+ Add"): the top
  // right of the timeline, like before. After that it stays where you left it.
  const firstPlace = () => {
    if (panel.hidden || panel.dataset.placed) return;
    const tl = document.getElementById('panel-timeline')?.getBoundingClientRect();
    const w = panel.getBoundingClientRect().width;
    if (tl) moveTo(panel, tl.right - w - 14, tl.top + 56);
    else moveTo(panel, window.innerWidth - w - 14, 80);
  };
  // (Watches for the box being shown: its `hidden` attribute going away.)
  new MutationObserver(firstPlace).observe(panel, { attributes: true, attributeFilter: ['hidden'] });

  // Drag by the title bar (not its buttons).
  head.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, select, input')) return;
    e.preventDefault();
    const r = panel.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    const onMove = (ev) => moveTo(panel, ev.clientX - dx, ev.clientY - dy);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });

  // The window got smaller: pull the box back into view.
  window.addEventListener('resize', () => {
    if (!panel.hidden && panel.dataset.placed) {
      const r = panel.getBoundingClientRect();
      moveTo(panel, r.left, r.top);
    }
  });
}

// A box's "More" fold (<details>): starts folded, and stays the way you leave it
// (a screen preference, so it's kept on this computer, not in the project).
export function rememberFold(details, key) {
  try { details.open = localStorage.getItem(key) === 'open'; } catch { /* folded */ }
  details.addEventListener('toggle', () => {
    try { localStorage.setItem(key, details.open ? 'open' : 'closed'); } catch { /* not important */ }
  });
}
