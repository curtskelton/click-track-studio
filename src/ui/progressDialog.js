// progressDialog.js — The "Exporting…" window, like Premiere's: it pops up in the middle
// of the app while an export runs, with a progress bar, what it's doing right now and how
// far along it is, and a Cancel button. When it's done it says so in one short line, with
// Show in Folder and OK (the long description of what was made waits behind Show
// Details), so you never have to spot a message in the status bar.
//
// Usage (see export/exportPremiere.js and export/previewExport.js):
//   const prog = openProgress({ title: 'Exporting Premiere XML', file: 'Song.xml' });
//   prog.update('Layer pictures… 3 of 12', 0.25);   // text, and 0…1 done
//   if (prog.cancelled) …                           // Cancel (or Esc) was pressed
//   prog.done({ message: 'Song.xml is ready…', details: 'Exported 812 clips…', path: 'C:\\…\\Song.xml' });
//   prog.close();                                   // (cancelled or failed: just close it)
//
// New concept — a "modal" dialog: while it's open, the rest of the app can't be clicked,
// so nothing changes the project halfway through an export.

const $ = (id) => document.getElementById(id);

export function openProgress({ title, file = '', cancellable = true } = {}) {
  const dlg = $('progress-dialog');
  const state = { cancelled: false, finished: false };
  $('pg-title').textContent = title;
  $('pg-file').textContent = file;
  $('pg-file').hidden = !file;
  $('pg-result').hidden = true;
  $('pg-result').classList.remove('warn');
  $('pg-details').hidden = true;
  $('pg-details-btn').hidden = true;
  $('pg-busy').hidden = false;
  $('pg-folder').hidden = true;
  $('pg-ok').hidden = true;
  $('pg-cancel').hidden = !cancellable;
  $('pg-cancel').disabled = false;
  $('pg-cancel').textContent = 'Cancel';
  const fill = $('pg-bar-fill');
  fill.style.width = '0%';
  fill.classList.remove('done');
  $('pg-text').textContent = 'Starting…';
  $('pg-percent').textContent = '';

  let path = null;
  const close = () => {
    dlg.onclose = null;
    if (dlg.open) dlg.close();
  };
  const cancel = () => {
    if (state.finished) { close(); return; }
    if (!cancellable) return;
    state.cancelled = true;
    $('pg-cancel').disabled = true;
    $('pg-cancel').textContent = 'Canceling…';
  };
  $('pg-cancel').onclick = cancel;
  $('pg-ok').onclick = close;
  $('pg-folder').onclick = () => { if (path) window.api?.showInFolder?.(path); };
  $('pg-details-btn').onclick = () => {
    const show = $('pg-details').hidden;
    $('pg-details').hidden = !show;
    $('pg-details-btn').textContent = show ? 'Hide Details' : 'Show Details';
  };
  // Esc: Cancel while it runs, OK once it's done.
  dlg.oncancel = (e) => {
    e.preventDefault();
    cancel();
  };
  if (!dlg.open) dlg.showModal();

  return {
    get cancelled() { return state.cancelled; },
    // text: what it's doing now; frac: how much is done (0…1), or null to leave the bar.
    update(text, frac = null) {
      if (state.finished) return;
      $('pg-text').textContent = text;
      if (frac != null) {
        const pct = Math.round(Math.min(1, Math.max(0, frac)) * 100);
        fill.style.width = `${pct}%`;
        $('pg-percent').textContent = `${pct}%`;
      }
    },
    // Finished: the bar full, one short line (message), the long description behind Show
    // Details (details), Show in Folder (if there's a file) and OK.
    done({ message = '', details = '', path: madePath = null, warn = false, title: doneTitle = 'Export Finished' } = {}) {
      state.finished = true;
      path = madePath;
      $('pg-title').textContent = doneTitle;
      fill.style.width = '100%';
      fill.classList.add('done');
      $('pg-busy').hidden = true;
      $('pg-result').textContent = message;
      $('pg-result').hidden = !message;
      $('pg-result').classList.toggle('warn', warn);
      $('pg-details').textContent = details;
      $('pg-details').hidden = true;
      $('pg-details-btn').textContent = 'Show Details';
      $('pg-details-btn').hidden = !details;
      $('pg-cancel').hidden = true;
      $('pg-folder').hidden = !madePath || !window.api?.showInFolder;
      $('pg-ok').hidden = false;
      $('pg-ok').focus();
    },
    close,
  };
}
