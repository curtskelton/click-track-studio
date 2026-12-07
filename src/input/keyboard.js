// keyboard.js — Listens to the keyboard for the whole app: the shortcuts (Space, Delete,
// Ctrl+Z, S, I / O…). (Layers used to be played with keys too, Q W E R…; that's gone in
// 1.2, which leaves every letter free for shortcuts.)
//
// New concept — key codes: e.code names the PHYSICAL key ("KeyS", "Digit1") no matter
// your keyboard layout or whether Shift is held. (e.key would give "s", "S", or something
// else on a French keyboard.)
//
// We listen in the "capture" phase (the `true` at the end of addEventListener), which
// means we see every key press first, before buttons or other elements do.

// Is the user typing into a text/number box? Then leave their keys alone.
function isTyping(el) {
  if (!el) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName !== 'INPUT') return false;
  return !['checkbox', 'radio', 'range', 'button', 'color'].includes(el.type);
}

// onCommand(name) → named shortcuts, see the lists below (app.js runs them).
export function installKeyboard({ onCommand }) {
  window.addEventListener('keydown', (e) => {
    // 1. A dialog (like "New project") is open: let it have the keyboard.
    if (document.querySelector('dialog[open]')) return;

    // 2. Typing in a box: Enter keeps what you typed, Escape puts the old text back.
    //    Either way you leave the box.
    if (isTyping(e.target)) {
      if (e.key === 'Escape' && e.target.tagName === 'INPUT') e.target.value = e.target.defaultValue;
      if (e.key === 'Escape' || e.key === 'Enter') e.target.blur();
      return;
    }

    // 3. Ctrl / Cmd shortcuts.
    if (e.ctrlKey || e.metaKey) {
      let cmd = null;
      if (e.code === 'KeyZ') cmd = e.shiftKey ? 'redo' : 'undo';
      else if (e.code === 'KeyY') cmd = 'redo';
      else if (e.code === 'KeyA') cmd = e.shiftKey ? 'clearSelection' : 'selectAll'; // Ctrl+Shift+A: deselect all, like Premiere
      else if (e.code === 'KeyC') cmd = e.altKey ? 'copyEffects' : 'copy'; // Ctrl+Alt+C: copy effects (a layer's or a hit's)
      else if (e.code === 'KeyX') cmd = 'cut';
      else if (e.code === 'KeyV') cmd = e.altKey ? 'pasteEffects' : 'paste'; // Ctrl+Alt+V: paste them onto the selected layers / hits
      else if (e.code === 'KeyD') cmd = 'duplicate';
      else if (e.code === 'KeyL') cmd = 'link'; // link / unlink the selected hits (like Premiere)
      else if (e.code === 'KeyG' && !e.shiftKey) cmd = 'newGroup'; // a new group from the selected layers
      else if (e.code === 'KeyI' && !e.shiftKey && !e.altKey) cmd = 'importLayers'; // Ctrl+I: Import Layers (Project → Sequence)
      else if (e.code === 'KeyM' && !e.altKey) cmd = e.shiftKey ? 'exportPreview' : 'exportXml'; // Ctrl+M / Ctrl+Shift+M (Project → Export)
      if (cmd) {
        e.preventDefault();
        onCommand(cmd);
      }
      return; // let the menu handle Ctrl+S…
    }

    // 4. Plain shortcuts (the shortcut sheet, SHORTCUTS-PROPOSAL.md). No keys for on / off
    //    switches like Snap: too easy to hit by accident.
    const letters = {
      KeyI: e.shiftKey ? 'toLoopIn' : 'loopIn',        // I mark in (loop start) · Shift+I go to it (Premiere's)
      KeyO: e.shiftKey ? 'toLoopOut' : 'loopOut',      // O mark out (loop end) · Shift+O go to it (Premiere's)
      KeyW: e.shiftKey ? null : 'razorPlayhead',       // W razor the selected hits at the playhead
      KeyA: e.shiftKey ? null : 'snapSelected',        // A align (snap) the selected hits to the markers
      KeyD: e.shiftKey ? null : 'toggleDisable',       // D disable / enable the selected hits
      KeyF: e.shiftKey ? null : 'removeGaps',          // F remove the gaps between the selected hits
      KeyJ: e.shiftKey ? null : 'shuttleBack',         // J play backward (again: 2x) (Premiere's)
      KeyK: e.shiftKey ? null : 'shuttleStop',         // K pause (Premiere's)
      KeyL: e.shiftKey ? null : 'shuttleForward',      // L play forward (again: 2x) (Premiere's)
      Backquote: 'maximizePanel',                      // ` (~ key) the panel under the mouse fills the window (Premiere's)
      // (Q is held down to place a quick hit on a beat marker: see timeline.js, Q+click.)
    };
    if (letters[e.code] && !e.altKey) {
      e.preventDefault();
      if (!e.repeat) onCommand(letters[e.code]);
      return;
    }
    const commands = {
      Space: 'togglePlay',
      Home: 'toStart',
      End: 'toEnd',
      Delete: 'deleteSelection',
      Backspace: 'deleteSelection',
      Escape: 'clearSelection',
      // Alt + arrows nudge the selected hits; plain arrows move the playhead.
      ArrowLeft: e.altKey ? (e.shiftKey ? 'nudgeLeftBig' : 'nudgeLeft') : e.shiftKey ? 'stepBackBig' : 'stepBack',
      ArrowRight: e.altKey ? (e.shiftKey ? 'nudgeRightBig' : 'nudgeRight') : e.shiftKey ? 'stepForwardBig' : 'stepForward',
      // Page Up / Page Down: one frame back / forward too (Shift: 5), right by the arrows.
      PageUp: e.shiftKey ? 'stepBackBig' : 'stepBack',
      PageDown: e.shiftKey ? 'stepForwardBig' : 'stepForward',
      // ↑ / ↓ jump by beats (Shift: by bars).
      ArrowUp: e.shiftKey ? 'prevBar' : 'prevBeat',
      ArrowDown: e.shiftKey ? 'nextBar' : 'nextBeat',
      Backslash: 'zoomFit',
    };
    if (commands[e.code]) {
      e.preventDefault();
      if (!(e.repeat && e.code === 'Space')) onCommand(commands[e.code]);
    }
  }, true);

  // Alt held for a mouse action (Alt+wheel zoom, Alt+drag duplicate): tell main.js, so
  // letting go of Alt doesn't put the focus on the menu bar (where Space would open "File").
  let altReported = false;
  const altMouse = (e) => {
    if (!e.altKey || altReported) return;
    altReported = true;
    window.api?.altWithMouse?.();
  };
  window.addEventListener('wheel', altMouse, { capture: true, passive: true });
  window.addEventListener('pointerdown', altMouse, true);
  window.addEventListener('keydown', (e) => { if (e.key === 'Alt' && !e.repeat) altReported = false; }, true);
  window.addEventListener('keyup', (e) => { if (e.key === 'Alt') altReported = false; }, true);

  // Stop Space from also "clicking" whichever button was last clicked.
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space' && !isTyping(e.target)) e.preventDefault();
  }, true);
}
