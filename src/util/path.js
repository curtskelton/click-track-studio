// path.js — Tiny helpers for file paths (works with both Windows "C:\a\b" and Mac "/a/b" paths).

// "C:\media\flash.png" → "flash.png"
export function basename(p) {
  return String(p).split(/[\\/]/).pop();
}

// "C:\media\flash.png" → "C:\media"
export function dirname(p) {
  const s = String(p);
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return i >= 0 ? s.slice(0, i) : '';
}

// ("C:\media", "flash.png") → "C:\media\flash.png"
export function joinPath(dir, name) {
  if (!dir) return name;
  const sep = dir.includes('\\') ? '\\' : '/';
  return dir.replace(/[\\/]+$/, '') + sep + name;
}

// "flash.PNG" → "png"
export function extname(p) {
  const b = basename(p);
  const i = b.lastIndexOf('.');
  return i > 0 ? b.slice(i + 1).toLowerCase() : '';
}

// A URL the page can load a local file from (served by main.js).
export function mediaUrl(p) {
  return 'media://file/' + encodeURIComponent(p);
}
