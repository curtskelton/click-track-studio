// escape.js — Makes text safe to put inside HTML: a file called "<b>.wav" shows as
// those characters instead of turning the rest of the row bold.
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
