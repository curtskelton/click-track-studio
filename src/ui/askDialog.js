// askDialog.js — Asks a question inside the app window ("Change the sequence shape?",
// "Remove this layer?") instead of popping up a Windows message box, which looks more
// alarming than these questions are.
//
// Usage:  const choice = await ask({ message, detail, buttons: ['Do it', 'Cancel'] });
//         choice is the index of the button that was clicked (0 = the first one).
// The first button is the highlighted one. Esc picks the last button (usually "Cancel").

const $ = (id) => document.getElementById(id);

export function ask({ message, detail = '', buttons = ['OK', 'Cancel'], cancelId = buttons.length - 1, danger = false }) {
  const dlg = $('ask-dialog');
  $('ask-message').textContent = message;
  $('ask-detail').textContent = detail;
  $('ask-detail').hidden = !detail;
  $('ask-detail').classList.toggle('danger', Boolean(danger)); // (a warning: in red)
  const row = $('ask-buttons');
  // Buttons are shown right to left in importance: the first (main) one ends up on the right.
  row.innerHTML = '<span class="spacer"></span>' + buttons
    .map((label, i) => `<button type="button" class="btn${i === 0 ? ' primary' : ''}" data-i="${i}"></button>`)
    .reverse()
    .join('');
  row.querySelectorAll('button').forEach((b) => { b.textContent = buttons[Number(b.dataset.i)]; });

  return new Promise((resolve) => {
    const finish = (i) => {
      row.removeEventListener('click', onClick);
      dlg.removeEventListener('cancel', onCancel);
      dlg.close();
      resolve(i);
    };
    const onClick = (e) => {
      const b = e.target.closest('button[data-i]');
      if (b) finish(Number(b.dataset.i));
    };
    const onCancel = (e) => {
      e.preventDefault();
      finish(cancelId);
    };
    row.addEventListener('click', onClick);
    dlg.addEventListener('cancel', onCancel);
    dlg.showModal();
    row.querySelector('button[data-i="0"]').focus();
  });
}
