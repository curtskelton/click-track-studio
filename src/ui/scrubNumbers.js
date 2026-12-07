// scrubNumbers.js — Adobe-style number boxes ("scrubby" or "hot text"), for every number
// box in the app:
//   • the number shows in the highlight color, with no up/down arrows
//   • press on it and drag left / right to make it smaller / bigger
//     (hold Shift to go 10× faster, Alt for slow and fine)
//   • just click (no drag) to type a number instead; Enter or clicking away keeps it,
//     Esc puts the old one back
// While dragging, the box sends 'input' events (so live previews update) and one
// 'change' event when you let go (so it's a single undo step).

const PX_PER_STEP = 3; // mouse movement (pixels) for one step

export function installScrubNumbers() {
  document.addEventListener('pointerdown', (e) => {
    const input = e.target.closest?.('input[type="number"]');
    if (!input || input.disabled || input.readOnly || e.button !== 0) return;
    if (document.activeElement === input) return; // already typing in it: normal text editing
    e.preventDefault(); // don't start typing yet
    input.setPointerCapture(e.pointerId);

    const step = Number(input.step) || 1;
    const min = input.min === '' ? -Infinity : Number(input.min);
    const max = input.max === '' ? Infinity : Number(input.max);
    const decimals = (String(input.step).split('.')[1] || '').length;
    const start = Number(input.value) || (Number.isFinite(min) ? Math.max(min, 0) : 0);
    const startX = e.clientX;
    let dragging = false;
    let last = input.value;

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      if (!dragging && Math.abs(dx) < 3) return;
      if (!dragging) {
        dragging = true;
        document.body.classList.add('scrubbing');
        input.classList.add('scrubbing');
      }
      const speed = ev.shiftKey ? 10 : ev.altKey ? 0.2 : 1;
      const steps = Math.trunc((dx / PX_PER_STEP) * speed);
      const value = Math.min(max, Math.max(min, start + steps * step));
      const text = value.toFixed(decimals);
      if (text !== last) {
        last = text;
        input.value = text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    };
    const onUp = () => {
      input.removeEventListener('pointermove', onMove);
      input.removeEventListener('pointerup', onUp);
      input.removeEventListener('pointercancel', onUp);
      document.body.classList.remove('scrubbing');
      input.classList.remove('scrubbing');
      if (dragging) {
        input.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        // A plain click: type a number.
        input.focus();
        input.select();
      }
    };
    input.addEventListener('pointermove', onMove);
    input.addEventListener('pointerup', onUp);
    input.addEventListener('pointercancel', onUp);
  }, true);
}
