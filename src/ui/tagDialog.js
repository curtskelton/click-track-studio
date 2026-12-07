// tagDialog.js — The box for File → Tag This Version and Increment (Ctrl+Shift+Alt+S).
//
// The tag goes on the version you're LEAVING (by then you know what it's good for), and
// you carry on in the next version, untagged. The box spells out both steps, with the
// full file names, before anything is saved:
//   1. This version  Song_V03.cts  becomes  Song_V03_good-chorus.cts
//   2. You carry on in  Song_V04.cts  (new)
// The fixed part of the name ("Song_V03_") sits right where your typing starts.
//
// Usage: const tag = await askTag({ prefix: 'Song_V03', current: 'Song_V03', next: 'Song_V04', folder });
//        tag is the cleaned-up tag, '' for none, or null if cancelled.

import { cleanTag } from '../util/versionName.js';
import { PROJECT_EXT } from '../io/projectFile.js';

const $ = (id) => document.getElementById(id);

export function askTag({ prefix, current, next, folder }) {
  const dlg = $('tag-dialog');
  const input = $('tag-input');
  $('tag-prefix').textContent = `${prefix}_`;
  $('tag-folder').textContent = folder;
  $('tag-folder').title = folder;
  $('tag-next').textContent = `${next}.${PROJECT_EXT}`;
  input.value = '';

  // Show exactly what will happen (with the tag cleaned the same way it will be).
  const update = () => {
    const tag = cleanTag(input.value);
    $('tag-prefix').classList.toggle('dim', !tag);
    $('tag-from').textContent = `${current}.${PROJECT_EXT}`;
    $('tag-to').textContent = tag ? `${prefix}_${tag}.${PROJECT_EXT}` : '';
    $('tag-step1').classList.toggle('none', !tag);
    $('tag-becomes').textContent = tag ? 'becomes' : 'keeps its name';
    $('tag-save').textContent = tag ? 'Tag and Continue' : 'Continue';
    $('tag-note').textContent = tag && tag !== input.value.trim()
      ? 'Invalid characters become "-"' : '';
  };

  return new Promise((resolve) => {
    const finish = (value) => {
      input.removeEventListener('input', update);
      input.removeEventListener('keydown', onKey);
      $('tag-save').removeEventListener('click', onSave);
      $('tag-cancel').removeEventListener('click', onCancelClick);
      dlg.removeEventListener('cancel', onCancel);
      dlg.close();
      resolve(value);
    };
    const onSave = () => finish(cleanTag(input.value));
    const onCancelClick = () => finish(null);
    const onCancel = (e) => { e.preventDefault(); finish(null); }; // Esc
    const onKey = (e) => { if (e.key === 'Enter') { e.preventDefault(); onSave(); } };
    input.addEventListener('input', update);
    input.addEventListener('keydown', onKey);
    $('tag-save').addEventListener('click', onSave);
    $('tag-cancel').addEventListener('click', onCancelClick);
    dlg.addEventListener('cancel', onCancel);
    update();
    dlg.showModal();
    input.focus();
  });
}
