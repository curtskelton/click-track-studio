// shortcutsDialog.js — View → Keyboard Shortcuts… (Ctrl+Alt+K): every shortcut and mouse
// action, shown on a drawn keyboard and mouse (read only; nothing can be changed here).
// Made for finding things: type a feature ("loop", "razor", "time selection") and the keys
// and mouse buttons that do it light up, with the list underneath.
//
//   • With no search, each key with a shortcut is filled in its kind's color (Application,
//     Editing, Playback & Navigation, Mouse) with a short name on it; a small dot = it has
//     one with another modifier. Keys that do nothing stay dim and don't react.
//   • Click Ctrl, Shift or Alt on the drawn keyboard (or hold the real ones) to see those.
//   • Point at a key or mouse part: the list shows everything it does. Point at a row in
//     the list: its key lights up, with its modifiers pressed.
//
// SHORTCUTS below must match input/keyboard.js (the plain and Ctrl keys), main.js (the
// menu keys) and timeline.js (Q). Keys are e.code names, so the drawing is the physical
// keyboard whatever its layout.

import { escapeHtml } from '../util/escape.js';

const $ = (id) => document.getElementById(id);

// ---------- What there is ----------
// mods: '', or any of ctrl / shift / alt joined in that order with '+'.
const KINDS = [
  { id: 'app', name: 'Application' },
  { id: 'edit', name: 'Editing' },
  { id: 'nav', name: 'Playback & Navigation' },
  { id: 'mouse', name: 'Mouse' },
];
const S = (code, mods, kind, name, short = name) => ({ code, mods, kind, name, short });
export const SHORTCUTS = [
  // Application
  S('KeyS', 'ctrl', 'app', 'Save'),
  S('KeyS', 'ctrl+shift', 'app', 'Save As…', 'Save As'),
  S('KeyS', 'ctrl+alt', 'app', 'Increment and Save', 'Incre­ment'),
  S('KeyS', 'ctrl+shift+alt', 'app', 'Tag Version and Increment…', 'Tag Save'),
  S('KeyZ', 'ctrl', 'app', 'Undo'),
  S('KeyZ', 'ctrl+shift', 'app', 'Redo'),
  S('KeyY', 'ctrl', 'app', 'Redo'),
  S('KeyI', 'ctrl', 'app', 'Import Layers…', 'Import'),
  S('KeyM', 'ctrl', 'app', 'Export XML'),
  S('KeyM', 'ctrl+shift', 'app', 'Export Video…', 'Export Video'),
  S('KeyK', 'ctrl+alt', 'app', 'Keyboard Shortcuts…', 'Short­cuts'),
  S('Backquote', '', 'app', 'Maximize Panel', 'Maxi­mize'),
  S('F11', '', 'app', 'Full Screen'),
  // Editing
  S('KeyC', 'ctrl', 'edit', 'Copy Hits', 'Copy'),
  S('KeyX', 'ctrl', 'edit', 'Cut Hits', 'Cut'),
  S('KeyV', 'ctrl', 'edit', 'Paste Hits', 'Paste'),
  S('KeyD', 'ctrl', 'edit', 'Duplicate Hits', 'Dupli­cate'),
  S('KeyC', 'ctrl+alt', 'edit', 'Copy Effects', 'Copy FX'),
  S('KeyV', 'ctrl+alt', 'edit', 'Paste Effects', 'Paste FX'),
  S('KeyL', 'ctrl', 'edit', 'Link / Unlink', 'Link'),
  S('KeyG', 'ctrl', 'edit', 'New Group'),
  S('KeyA', 'ctrl', 'edit', 'Select All Hits', 'Select All'),
  S('KeyA', 'ctrl+shift', 'edit', 'Deselect All', 'Select None'),
  S('Delete', '', 'edit', 'Delete Selected Hits', 'Delete'),
  S('Backspace', '', 'edit', 'Delete Selected Hits', 'Delete'),
  S('Escape', '', 'edit', 'Clear Selection', 'Dese­lect'),
  S('KeyW', '', 'edit', 'Razor at Playhead', 'Razor'),
  S('KeyA', '', 'edit', 'Snap to Markers', 'Snap'),
  S('KeyD', '', 'edit', 'Disable / Enable', 'Dis­able'),
  S('KeyF', '', 'edit', 'Remove Gaps'),
  S('KeyQ', '', 'edit', 'Quick Hit (hold Q and click)', 'Quick Hit'),
  S('ArrowLeft', 'alt', 'edit', 'Nudge 1 Frame Earlier', 'Nudge −1'),
  S('ArrowRight', 'alt', 'edit', 'Nudge 1 Frame Later', 'Nudge +1'),
  S('ArrowLeft', 'shift+alt', 'edit', 'Nudge 5 Frames Earlier', 'Nudge −5'),
  S('ArrowRight', 'shift+alt', 'edit', 'Nudge 5 Frames Later', 'Nudge +5'),
  // Playback & Navigation
  S('Space', '', 'nav', 'Play / Pause'),
  S('KeyJ', '', 'nav', 'Play Backward', 'Back­ward'),
  S('KeyK', '', 'nav', 'Stop'),
  S('KeyL', '', 'nav', 'Play Forward', 'For­ward'),
  S('Home', '', 'nav', 'Go to Start', 'Start'),
  S('End', '', 'nav', 'Go to End', 'End'),
  S('ArrowLeft', '', 'nav', 'Previous Frame', '−1 Frame'),
  S('ArrowRight', '', 'nav', 'Next Frame', '+1 Frame'),
  S('ArrowLeft', 'shift', 'nav', 'Back 5 Frames', '−5 Frames'),
  S('ArrowRight', 'shift', 'nav', 'Forward 5 Frames', '+5 Frames'),
  S('PageUp', '', 'nav', 'Previous Frame', '−1 Frame'),
  S('PageDown', '', 'nav', 'Next Frame', '+1 Frame'),
  S('PageUp', 'shift', 'nav', 'Back 5 Frames', '−5 Frames'),
  S('PageDown', 'shift', 'nav', 'Forward 5 Frames', '+5 Frames'),
  S('ArrowUp', '', 'nav', 'Previous Beat', 'Prev Beat'),
  S('ArrowDown', '', 'nav', 'Next Beat'),
  S('ArrowUp', 'shift', 'nav', 'Previous Bar', 'Prev Bar'),
  S('ArrowDown', 'shift', 'nav', 'Next Bar'),
  S('KeyI', '', 'nav', 'Mark Loop In', 'Loop In'),
  S('KeyO', '', 'nav', 'Mark Loop Out', 'Loop Out'),
  S('KeyI', 'shift', 'nav', 'Go to Loop In', 'Go to In'),
  S('KeyO', 'shift', 'nav', 'Go to Loop Out', 'Go to Out'),
  S('Backslash', '', 'nav', 'Zoom to Fit', 'Fit'),
];
// The mouse: code = the part of the drawn mouse; how = how you do it (the list and the
// details show it); short = the name on the part (the first one for those modifiers).
const M = (code, mods, how, name, short = '') => ({ code, mods, kind: 'mouse', how, name, short });
export const MOUSE = [
  // Left button
  M('MouseLeft', '', 'Click', 'Select a hit, or move the playhead (ruler)', 'Select'),
  M('MouseLeft', '', 'Drag a hit', 'Move it (up / down: another layer)'),
  M('MouseLeft', '', 'Drag on empty space', 'Box-select hits'),
  M('MouseLeft', '', 'Drag a hit\'s edge', 'Change its length'),
  M('MouseLeft', '', 'Drag ◢ / ◣ on a selected hit', 'Change its fades'),
  M('MouseLeft', '', 'Double-click a lane', 'Add Hit'),
  M('MouseLeft', '', 'Hold Q + click a lane', 'Quick Hit on the nearest beat'),
  M('MouseLeft', '', 'Double-click the sections strip', 'Add Section'),
  M('MouseLeft', '', 'Double-click a name', 'Rename a layer, group, stem or section'),
  M('MouseLeft', '', 'Drag a layer\'s L number', 'Reorder layers (into or out of groups)'),
  M('MouseLeft', '', 'Click a layer\'s color bar', 'Layer Color'),
  M('MouseLeft', '', 'Click a layer\'s picture icon', 'Choose its light pass'),
  M('MouseLeft', '', 'Drag across eye / S / lock', 'Set many layers at once'),
  M('MouseLeft', '', 'Drop files on the layer names', 'Import Layers'),
  M('MouseLeft', 'ctrl', 'Ctrl + click', 'Add to / remove from the selection', 'Add'),
  M('MouseLeft', 'ctrl', 'Ctrl + drag hits', 'Move in one direction only (time or layer)'),
  M('MouseLeft', 'ctrl', 'Ctrl + click S', 'Solo only this one'),
  M('MouseLeft', 'shift', 'Shift + click a layer name', 'Select a range of layers', 'Range'),
  M('MouseLeft', 'shift', 'Shift + drag', 'Place freely (no snapping)'),
  M('MouseLeft', 'shift', 'Shift + drag the ruler', 'Draw a loop'),
  M('MouseLeft', 'alt', 'Alt + drag a hit or section', 'Duplicate it', 'Duplicate'),
  // Right button
  M('MouseRight', '', 'Click', 'Menu for whatever is under the mouse', 'Menu'),
  M('MouseRight', '', 'Drag across the top rows', 'Time selection (+ Add tools fill only it)', 'Time Select'),
  M('MouseRight', '', 'Drag a time selection\'s edge', 'Change it'),
  M('MouseRight', 'ctrl', 'Ctrl + right-drag the top rows', 'Add another time selection', 'Add Time'),
  // Wheel (and pressing it)
  M('MouseWheel', '', 'Wheel', 'Scroll the timeline', 'Scroll'),
  M('MouseWheel', '', 'Middle-drag', 'Pan'),
  M('MouseWheel', 'shift', 'Shift + wheel', 'Scroll the lanes', 'Lanes'),
  M('MouseWheel', 'ctrl', 'Ctrl + wheel', 'Zoom in time (over the layer names: lane height)', 'Zoom'),
  M('MouseWheel', 'alt', 'Alt + wheel', 'Zoom in time', 'Zoom'),
  // Just pointing
  M('MouseBody', 'ctrl', 'Ctrl + point at a layer name', 'See only that layer in the Viewer', 'Peek'),
  M('MouseBody', '', 'Point at a button or outline', 'What it is, and its shortcut'),
];
// Other words people search with (the name and the keys are searched too).
const TAGS = {
  'Razor at Playhead': 'cut split blade',
  'Snap to Markers': 'align beat quantize',
  'Remove Gaps': 'close gaps fill',
  'Disable / Enable': 'mute off hide turn',
  'Quick Hit (hold Q and click)': 'add place new hit beat',
  'Play / Pause': 'start stop playback',
  'Play Backward': 'reverse shuttle rewind',
  'Play Forward': 'shuttle fast',
  'Stop': 'pause shuttle',
  'Link / Unlink': 'crossfade',
  'Duplicate Hits': 'copy repeat',
  'Clear Selection': 'deselect escape',
  'Zoom to Fit': 'zoom whole song',
  'Mark Loop In': 'loop repeat', 'Mark Loop Out': 'loop repeat', 'Go to Loop In': 'loop', 'Go to Loop Out': 'loop',
  'Maximize Panel': 'full big panel',
  'Increment and Save': 'version',
  'Tag Version and Increment…': 'version',
  'Import Layers…': 'add pictures videos light pass',
  'Export XML': 'premiere edit sequence',
  'Copy Effects': 'fx look', 'Paste Effects': 'fx look',
  'Add Hit': 'new place',
  'Duplicate it': 'copy',
  'Place freely (no snapping)': 'snap off free',
  'Time selection (+ Add tools fill only it)': 'select range time area',
  'Add another time selection': 'select range time',
  'See only that layer in the Viewer': 'solo preview peek',
  'Draw a loop': 'loop repeat',
  'Zoom in time (over the layer names: lane height)': 'zoom',
  'Zoom in time': 'zoom',
  'Scroll the timeline': 'scroll',
  'Menu for whatever is under the mouse': 'right click context options',
  'Rename a layer, group, stem or section': 'name',
  'Reorder layers (into or out of groups)': 'move order track',
};
const PARTS = { MouseLeft: 'Left button', MouseRight: 'Right button', MouseWheel: 'Wheel', MouseBody: 'Pointing' };
const ALL = [...SHORTCUTS, ...MOUSE];
const howText = (s) => (s.kind === 'mouse' ? s.how : comboText(s.code, s.mods));

// ---------- The keyboard ----------
// [code, label, width in key units]; null = a gap of that width. Rows top to bottom; the
// navigation keys and arrows are a block of their own on the right.
const MAIN = [
  [['Escape', 'Esc'], [null, 1], ['F1', 'F1'], ['F2', 'F2'], ['F3', 'F3'], ['F4', 'F4'], [null, 0.5], ['F5', 'F5'], ['F6', 'F6'], ['F7', 'F7'], ['F8', 'F8'], [null, 0.5], ['F9', 'F9'], ['F10', 'F10'], ['F11', 'F11'], ['F12', 'F12']],
  [['Backquote', '`'], ['Digit1', '1'], ['Digit2', '2'], ['Digit3', '3'], ['Digit4', '4'], ['Digit5', '5'], ['Digit6', '6'], ['Digit7', '7'], ['Digit8', '8'], ['Digit9', '9'], ['Digit0', '0'], ['Minus', '-'], ['Equal', '='], ['Backspace', 'Backspace', 2]],
  [['Tab', 'Tab', 1.5], ['KeyQ', 'Q'], ['KeyW', 'W'], ['KeyE', 'E'], ['KeyR', 'R'], ['KeyT', 'T'], ['KeyY', 'Y'], ['KeyU', 'U'], ['KeyI', 'I'], ['KeyO', 'O'], ['KeyP', 'P'], ['BracketLeft', '['], ['BracketRight', ']'], ['Backslash', '\\', 1.5]],
  [['CapsLock', 'Caps Lock', 1.75], ['KeyA', 'A'], ['KeyS', 'S'], ['KeyD', 'D'], ['KeyF', 'F'], ['KeyG', 'G'], ['KeyH', 'H'], ['KeyJ', 'J'], ['KeyK', 'K'], ['KeyL', 'L'], ['Semicolon', ';'], ['Quote', "'"], ['Enter', 'Enter', 2.25]],
  [['ShiftLeft', 'Shift', 2.25], ['KeyZ', 'Z'], ['KeyX', 'X'], ['KeyC', 'C'], ['KeyV', 'V'], ['KeyB', 'B'], ['KeyN', 'N'], ['KeyM', 'M'], ['Comma', ','], ['Period', '.'], ['Slash', '/'], ['ShiftRight', 'Shift', 2.75]],
  [['ControlLeft', 'Ctrl', 1.25], ['MetaLeft', 'Win', 1.25], ['AltLeft', 'Alt', 1.25], ['Space', 'Space', 6.25], ['AltRight', 'Alt', 1.25], ['MetaRight', 'Win', 1.25], ['ContextMenu', 'Menu', 1.25], ['ControlRight', 'Ctrl', 1.25]],
];
const NAV = [
  [['PrintScreen', 'PrtSc'], ['ScrollLock', 'ScrLk'], ['Pause', 'Pause']],
  [['Insert', 'Ins'], ['Home', 'Home'], ['PageUp', 'PgUp']],
  [['Delete', 'Del'], ['End', 'End'], ['PageDown', 'PgDn']],
  [],
  [[null, 1], ['ArrowUp', '↑']],
  [['ArrowLeft', '←'], ['ArrowDown', '↓'], ['ArrowRight', '→']],
];
const MOD_OF = { ControlLeft: 'ctrl', ControlRight: 'ctrl', ShiftLeft: 'shift', ShiftRight: 'shift', AltLeft: 'alt', AltRight: 'alt' };
const MAIN_W = 15; // key units
const NAV_GAP = 0.5;
const ROW_GAP = 0.35; // (the function row sits a little apart, like a real keyboard)
const MOUSE_GAP = 0.8;
const MOUSE_W = 3.1;
const MOUSE_H = 4.3;

const KEY_NAMES = { Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', PageUp: 'Page Up', PageDown: 'Page Down', Escape: 'Esc' };
export function keyName(code) {
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  return code;
}
const MOD_NAMES = { ctrl: 'Ctrl', shift: 'Shift', alt: 'Alt' };
export function comboText(code, mods) {
  return [...(mods ? mods.split('+').map((m) => MOD_NAMES[m]) : []), keyName(code)].join('+');
}
const modsOf = (set) => ['ctrl', 'shift', 'alt'].filter((m) => set.has(m)).join('+');

// Does a shortcut match what was typed? (Every word must be found somewhere.)
function matches(s, term) {
  if (!term) return true;
  const text = `${s.name} ${howText(s)} ${TAGS[s.name] || ''} ${PARTS[s.code] || ''}`.toLowerCase();
  return term.split(/\s+/).every((w) => text.includes(w));
}

// ---------- The window ----------
export function initShortcutsDialog() {
  const dlg = $('keys-dialog');
  const latched = new Set(); // modifiers clicked on the drawn keyboard
  const held = new Set();    // modifiers held on the real one
  let pointed = null;        // the key / mouse part pointed at (its code; only ones that do something)
  let found = null;          // a list row pointed at: { code, mods }
  const term = () => $('keys-search').value.trim().toLowerCase();

  dlg.innerHTML = `
    <div class="kb-head">
      <div><h1>Keyboard Shortcuts</h1><p class="dialog-sub">Search a feature to see its keys. Click Ctrl, Shift or Alt to see more.</p></div>
      <div class="kb-legend">${KINDS.map((k) => `<span><span class="kb-swatch kind-${k.id}"></span>${k.name}</span>`).join('')}</div>
      <button type="button" class="icon-btn kb-close" id="keys-close" title="Close (Esc)">✕</button>
    </div>
    <div class="kb-search"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg><input type="search" id="keys-search" placeholder="Search features: loop, razor, time selection…" spellcheck="false" autocomplete="off"></div>
    <div class="kb-frame"><div class="kb-board" id="keys-board"></div></div>
    <div class="kb-list-head" id="keys-list-head"></div>
    <div class="kb-list" id="keys-list"></div>`;

  // Draw the keys once (positions in key units: CSS does the sizing with --u).
  const board = $('keys-board');
  const place = (rows, x0) => rows.forEach((row, r) => {
    let x = x0;
    const y = r + (r > 0 ? ROW_GAP : 0);
    for (const [code, label, w = 1] of row) {
      if (code) {
        const key = document.createElement('div');
        key.className = 'kb-key';
        key.dataset.code = code;
        key.style.cssText = `left:calc(${x} * var(--u)); top:calc(${y} * var(--u)); width:calc(${w} * var(--u) - var(--kgap)); height:calc(var(--u) - var(--kgap));`;
        key.innerHTML = `<span class="kb-cap">${escapeHtml(label)}</span><span class="kb-cmd"></span>`;
        board.appendChild(key);
      }
      x += code ? w : label;
    }
  });
  place(MAIN, 0);
  place(NAV, MAIN_W + NAV_GAP);
  // The mouse, right of the arrows: a boxy body with two buttons across the top and a wheel.
  const rowsTall = MAIN.length + ROW_GAP;
  const mouse = document.createElement('div');
  mouse.className = 'kb-mouse';
  mouse.style.cssText = `left:calc(${MAIN_W + NAV_GAP + 3 + MOUSE_GAP} * var(--u)); top:calc(${(rowsTall - MOUSE_H) / 2 + 0.1} * var(--u)); width:calc(${MOUSE_W} * var(--u)); height:calc(${MOUSE_H} * var(--u));`;
  const CAPS = { MouseLeft: 'Left', MouseRight: 'Right', MouseWheel: '', MouseBody: '' };
  mouse.innerHTML = ['MouseBody', 'MouseLeft', 'MouseRight', 'MouseWheel'].map((code) => `<div class="kb-key kb-part ${code}" data-code="${code}"><span class="kb-cap">${CAPS[code]}</span><span class="kb-cmd"></span></div>`).join('');
  board.appendChild(mouse);
  board.style.setProperty('--cols', MAIN_W + NAV_GAP + 3 + MOUSE_GAP + MOUSE_W);
  board.style.setProperty('--rows', rowsTall);

  const used = (code) => ALL.some((s) => s.code === code);
  const live = (code) => used(code) || Boolean(MOD_OF[code]); // (reacts to the mouse)
  const shown = () => (found ? found.mods : modsOf(new Set([...latched, ...held])));

  function drawKeys() {
    const mods = shown();
    const t = found ? '' : term(); // (a row pointed at shows exactly its key)
    const hits = t ? ALL.filter((s) => matches(s, t)) : null;
    for (const key of board.querySelectorAll('.kb-key')) {
      const code = key.dataset.code;
      const part = key.classList.contains('kb-part');
      // Searching: the keys / buttons of what matches (any modifier); the rest fade.
      const here = hits
        ? hits.find((s) => s.code === code)
        : ALL.find((s) => s.code === code && s.mods === mods && (!part || s.short));
      const other = !hits && !here && used(code);
      const pressed = !hits && MOD_OF[code] && mods.split('+').includes(MOD_OF[code]);
      const cls = ['kb-key'];
      if (part) cls.push('kb-part', code);
      if (MOD_OF[code]) cls.push('kb-mod');
      if (here) cls.push('on', `kind-${here.kind}`);
      if (other) cls.push('has-other');
      if (pressed) cls.push('pressed');
      if (!live(code)) cls.push('idle');
      if (hits && !here && !(part && code === 'MouseBody')) cls.push('faded');
      if (code === (found?.code ?? pointed)) cls.push('pointed');
      key.className = cls.join(' ');
      key.querySelector('.kb-cmd').textContent = here ? (here.short || '') : '';
      key.title = here ? `${howText(here)}: ${here.name}` : '';
    }
  }

  // The list: what was searched for (or what the pointed key / mouse part does), grouped by
  // kind; one row per command, its keys side by side.
  function drawList() {
    const code = pointed && used(pointed) ? pointed : null;
    const t = term();
    const pick = code ? ALL.filter((s) => s.code === code) : ALL.filter((s) => matches(s, t));
    $('keys-list-head').innerHTML = code
      ? `<kbd>${escapeHtml(PARTS[code] || keyName(code))}</kbd>`
      : t ? `${pick.length} result${pick.length === 1 ? '' : 's'}` : 'All shortcuts';
    let html = '';
    for (const kind of KINDS) {
      const byName = new Map();
      for (const s of pick.filter((x) => x.kind === kind.id)) {
        if (!byName.has(s.name)) byName.set(s.name, []);
        byName.get(s.name).push(s);
      }
      if (!byName.size) continue;
      html += `<div class="kb-group"><span class="kb-swatch kind-${kind.id}"></span>${kind.name}</div>`;
      html += [...byName].map(([name, list]) => `<div class="kb-row" data-code="${list[0].code}" data-mods="${list[0].mods}"><span>${escapeHtml(name)}</span><span class="kb-keys">${list.map((s) => `<kbd>${escapeHtml(howText(s))}</kbd>`).join('')}</span></div>`).join('');
    }
    $('keys-list').innerHTML = html || '<p class="kb-empty">No matches. Try another word.</p>';
  }
  const redraw = () => { drawKeys(); drawList(); };

  // Pointing and clicking. (Keys that do nothing don't react, nor does the mouse's body:
  // its few actions are written on it and found by search.)
  board.addEventListener('pointerover', (e) => {
    const code = e.target.closest('.kb-key')?.dataset.code;
    const next = code && code !== 'MouseBody' && live(code) ? code : null;
    if (next === pointed) return;
    pointed = next;
    redraw();
  });
  board.addEventListener('pointerleave', () => { if (pointed) { pointed = null; redraw(); } });
  board.addEventListener('click', (e) => {
    const mod = MOD_OF[e.target.closest('.kb-key')?.dataset.code];
    if (!mod) return;
    if (latched.has(mod)) latched.delete(mod); else latched.add(mod);
    if (term()) { $('keys-search').value = ''; drawList(); } // (back to the whole keyboard)
    drawKeys();
  });
  $('keys-list').addEventListener('pointerover', (e) => {
    const row = e.target.closest('.kb-row[data-code]');
    const next = row ? { code: row.dataset.code, mods: row.dataset.mods } : null;
    if (next?.code === found?.code && next?.mods === found?.mods) return;
    found = next;
    drawKeys();
  });
  $('keys-list').addEventListener('pointerleave', () => { found = null; drawKeys(); });
  $('keys-search').addEventListener('input', () => { found = null; redraw(); });
  $('keys-close').addEventListener('click', () => dlg.close());

  // The real modifier keys show their shortcuts while held (not while typing a search).
  // (Alt's default is stopped, so letting go of it doesn't jump to the menu bar.)
  const realMod = (e, down) => {
    const mod = { Control: 'ctrl', Shift: 'shift', Alt: 'alt' }[e.key];
    if (!mod) return;
    if (mod === 'alt') e.preventDefault();
    if (down) held.add(mod); else held.delete(mod);
    if (!term()) drawKeys();
  };
  dlg.addEventListener('keydown', (e) => realMod(e, true));
  dlg.addEventListener('keyup', (e) => realMod(e, false));
  dlg.addEventListener('close', () => { held.clear(); });

  function open() {
    if (dlg.open) return;
    latched.clear(); held.clear(); pointed = null; found = null;
    $('keys-search').value = '';
    redraw();
    dlg.showModal();
    $('keys-search').focus();
  }
  return { open };
}
