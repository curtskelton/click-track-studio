// status.js — Short messages in the bottom-left of the status bar ("Song loaded", errors…).

let timer = 0;

// kind: 'info' | 'ok' | 'warn' | 'error' | 'busy' (busy messages stay until replaced)
function show(message, kind = 'info', ms) {
  const el = document.getElementById('status-msg');
  if (!el) return;
  el.textContent = message;
  el.title = message;
  el.className = `status-msg ${kind}`;
  clearTimeout(timer);
  if (kind === 'busy') return;
  const duration = ms ?? (kind === 'error' ? 10000 : 4500);
  timer = setTimeout(() => {
    el.textContent = '';
    el.className = 'status-msg';
  }, duration);
}

export const status = { show };
