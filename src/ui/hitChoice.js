// hitChoice.js — The "Hit" menu in the Constant beat panel: which
// look the new hits get. Either the next hit designed in the HITS panel, or one of the
// presets saved there ("Basic", "Long fade out"…).
//
// A choice is stored as 'design' or 'preset:<id>'.

import { store } from '../state/store.js';
import { cleanDesign } from '../state/project.js';

// Fill a <select> with the choices, and select `value` (if it still exists).
export function fillHitSelect(select, value = 'design') {
  const d = cleanDesign(store.project.hitDesign);
  const options = [`<option value="design">Next hit (HITS panel) · ${short(d)}</option>`];
  for (const pr of store.project.hitPresets) options.push(`<option value="preset:${pr.id}">${escapeHtml(pr.name)} · ${short(pr)}</option>`);
  select.innerHTML = options.join('');
  select.value = validChoice(value);
}

// The choice itself if it still exists, otherwise 'design'.
export function validChoice(value) {
  const m = /^preset:(\d+)$/.exec(value || '');
  return m && store.project.hitPresets.some((pr) => pr.id === Number(m[1])) ? value : 'design';
}

// The look { length, fadeIn, fadeOut, fadeInShape, fadeOutShape } for a choice.
export function lookForChoice(value) {
  const m = /^preset:(\d+)$/.exec(value || '');
  const preset = m && store.project.hitPresets.find((pr) => pr.id === Number(m[1]));
  return cleanDesign(preset || store.project.hitDesign);
}

function short(d) {
  const x = cleanDesign(d);
  const parts = [`${x.length}f`];
  if (x.fadeIn) parts.push(`in ${x.fadeIn}`);
  if (x.fadeOut) parts.push(`out ${x.fadeOut}`);
  return parts.join(' · ');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
