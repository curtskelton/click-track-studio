// tour.js — The tour: a short slideshow of the app, presented by Fin (ui/fin.js).
// Opened from the start screen (Take the Tour) and View → Tour. Not interactive: it
// shows the app (real screenshots, tour/*.png, with numbered marks) and Fin explains.
// Kept plain on purpose: a title, a few points, Fin and his line, the dots.
//
//   Next / Back, the dots, ← → Space, Home / End. Esc or ✕ closes it.
//
// The slides are in ui/tourSlides.js; the screenshots and their marks come from
// tools/make-tour-shots.js (tour/shots.js).

import { createFin } from './fin.js';
import { SLIDES } from './tourSlides.js';
import { SHOTS } from '../tour/shots.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// **bold**, *italic* and [[Key]] (drawn as keys; "Ctrl+Alt+K" becomes three).
export function fmt(text) {
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\[\[(.+?)\]\]/g, (_m, k) => keys(k));
}
const keys = (k) => (k.length > 1 && k.includes('+') ? k.split('+') : [k]).map((x) => `<kbd>${x}</kbd>`).join('<i>+</i>');
const WORD_MS = 55; // (Fin's words come in one by one, this far apart)

export function initTour() {
  let dlg = null;
  let fin = null;
  let index = 0;
  let onClose = null;

  function build() {
    dlg = document.createElement('dialog');
    dlg.id = 'tour-dialog';
    dlg.className = 'tour';
    dlg.innerHTML = `
      <button type="button" class="tour-close" id="tour-close" title="Close (Esc)" aria-label="Close">✕</button>
      <div class="tour-stage" id="tour-stage"></div>
      <div class="tour-guide" id="tour-guide"><p class="tour-say" id="tour-say"></p></div>
      <div class="tour-nav">
        <div class="tour-dots" id="tour-dots">${SLIDES.map((s, i) => `<button type="button" class="tour-dot" data-i="${i}" aria-label="${esc(s.title)}"></button>`).join('')}</div>
        <button type="button" class="btn" id="tour-back">Back</button>
        <button type="button" class="btn primary" id="tour-next">Next</button>
      </div>`;
    document.body.append(dlg);
    fin = createFin(); // (his size comes from the CSS: bigger on the title slides; click him and he hops)
    dlg.querySelector('#tour-guide').prepend(fin.el);
    dlg.querySelector('#tour-close').addEventListener('click', close);
    dlg.querySelector('#tour-back').addEventListener('click', () => go(index - 1));
    dlg.querySelector('#tour-next').addEventListener('click', () => (index >= SLIDES.length - 1 ? close() : go(index + 1)));
    dlg.querySelector('#tour-dots').addEventListener('click', (e) => {
      const d = e.target.closest('.tour-dot');
      if (d) go(Number(d.dataset.i));
    });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    dlg.addEventListener('keydown', (e) => {
      if (e.target.closest('input, select, textarea')) return;
      const k = e.key;
      if (k === 'ArrowRight' || k === 'PageDown' || (k === ' ' && !e.target.closest('button'))) { e.preventDefault(); if (index < SLIDES.length - 1) go(index + 1); }
      else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); go(index - 1); }
      else if (k === 'Home') { e.preventDefault(); go(0); }
      else if (k === 'End') { e.preventDefault(); go(SLIDES.length - 1); }
    });
  }

  // ---------- Drawing a slide ----------

  function shotHtml(s) {
    const shot = SHOTS[s.shot];
    const marks = (s.points || []).filter((p) => p.mark);
    // A mark's number sits on its top-left corner; beside it for a tiny mark (an icon, so
    // the number doesn't hide it); top-right when it would land on an earlier number (a
    // box opened right under its button, say).
    const badges = [];
    const near = (a, b) => Math.abs(a[0] - b[0]) < shot.w * 0.04 && Math.abs(a[1] - b[1]) < shot.w * 0.04;
    const boxes = shot ? marks.map((p, i) => {
      const m = shot.marks?.[p.mark];
      if (!m) return '';
      const at = (x) => [(x / 100) * shot.w, (m.y / 100) * shot.h];
      const small = m.w < 3.5;
      const right = !small && badges.some((b) => near(b, at(m.x)));
      badges.push(at(right ? m.x + m.w : m.x));
      const style = `left:${m.x}%;top:${m.y}%;width:${m.w}%;height:${m.h}%`;
      return `<div class="tour-mark${small ? ' small' : right ? ' num-right' : ''}" style="${style}"><span class="tour-num">${i + 1}</span></div>`;
    }).join('') : '';
    const img = shot
      ? `<img src="tour/${esc(shot.file)}" alt="" style="aspect-ratio:${shot.w} / ${shot.h}">`
      : '<div class="tour-noshot">Screenshot missing</div>';
    let n = 0;
    const points = (s.points || []).map((p) => (p.mark
      ? `<li><span class="tour-num">${++n}</span><span>${fmt(p.text)}</span></li>`
      : `<li class="plain"><span>${fmt(p.text)}</span></li>`)).join('');
    return `
      <div class="tour-shotgrid${shot && shot.w / shot.h >= 3 ? ' wide' : ''}">
        <figure class="tour-shot"><div class="tour-shot-frame">${img}${boxes}</div></figure>
        <div class="tour-text">
          <h2>${esc(s.title)}</h2>
          <ul class="tour-points">${points}</ul>
        </div>
      </div>`;
  }

  function slideHtml(s) {
    if (s.kind === 'hero') return `<div class="tour-hero"><h1>${esc(s.title)}</h1>${s.sub ? `<p>${fmt(s.sub)}</p>` : ''}</div>`;
    if (s.kind === 'goal') return `<div class="tour-center"><h1 class="tour-goal">${esc(s.title)}</h1><p class="tour-lead">${fmt(s.text)}</p></div>`;
    if (s.kind === 'list') {
      return `<div class="tour-center"><h2>${esc(s.title)}</h2><ol class="tour-list">${s.items.map((x) => `<li>${fmt(x)}</li>`).join('')}</ol></div>`;
    }
    if (s.kind === 'keys') {
      const rows = s.keys.map(([k, d]) => `<div class="tour-key"><kbd>${esc(k)}</kbd><span>${esc(d)}</span></div>`).join('');
      return `<div class="tour-center"><h2>${esc(s.title)}</h2><div class="tour-keys">${rows}</div>${s.note ? `<p class="tour-note">${fmt(s.note)}</p>` : ''}</div>`;
    }
    return shotHtml(s);
  }

  // Fin's line: the words come in one at a time while he talks (all of the text is
  // there at once; only how it shows is staggered).
  function say(text) {
    const p = dlg.querySelector('#tour-say');
    p.innerHTML = fmt(text || '');
    let w = 0;
    const walk = (node) => {
      for (const c of [...node.childNodes]) {
        if (c.nodeType === Node.TEXT_NODE) {
          const parts = c.textContent.split(/(\s+)/);
          const frag = document.createDocumentFragment();
          for (const part of parts) {
            if (!part) continue;
            if (/^\s+$/.test(part)) { frag.append(part); continue; }
            const span = document.createElement('span');
            span.className = 'w';
            span.style.animationDelay = `${0.25 + (w++ * WORD_MS) / 1000}s`;
            span.textContent = part;
            frag.append(span);
          }
          c.replaceWith(frag);
        } else if (c.nodeName === 'KBD') {
          c.classList.add('w');
          c.style.animationDelay = `${0.25 + (w++ * WORD_MS) / 1000}s`;
        } else walk(c);
      }
    };
    walk(p);
    fin.talk(250 + w * WORD_MS + 250);
  }

  function go(i) {
    if (i < 0 || i >= SLIDES.length) return;
    const dir = i >= index ? 1 : -1;
    index = i;
    const s = SLIDES[i];
    const stage = dlg.querySelector('#tour-stage');
    const slide = document.createElement('div');
    slide.className = `tour-slide kind-${s.kind}`;
    slide.dataset.id = s.id;
    slide.style.setProperty('--dir', dir);
    slide.innerHTML = slideHtml(s);
    stage.replaceChildren(slide);
    // A screenshot that can't load: say so instead of an empty frame.
    slide.querySelector('img')?.addEventListener('error', (e) => { e.target.replaceWith(Object.assign(document.createElement('div'), { className: 'tour-noshot', textContent: 'Screenshot missing' })); });
    dlg.classList.toggle('hero', s.kind === 'hero');
    dlg.querySelectorAll('.tour-dot').forEach((d) => d.classList.toggle('on', Number(d.dataset.i) === i));
    dlg.querySelector('#tour-back').disabled = i === 0;
    dlg.querySelector('#tour-next').textContent = i === SLIDES.length - 1 ? 'Done' : 'Next';
    fin.face(s.fin?.face || ':)');
    fin.el.classList.toggle('no-bang', s.fin?.bang === false);
    fin.act(s.fin?.mood || 'idle');
    say(s.fin?.say);
  }

  function open({ start = 0, closed = null } = {}) {
    if (!dlg) build();
    onClose = closed;
    index = 0;
    if (!dlg.open) dlg.showModal();
    go(Math.max(0, Math.min(SLIDES.length - 1, start)));
    dlg.querySelector('#tour-next').focus();
  }

  function close() {
    if (!dlg?.open) return;
    dlg.close();
    const done = onClose;
    onClose = null;
    done?.();
  }

  return { open, close, go: (i) => go(i), get index() { return index; }, get isOpen() { return Boolean(dlg?.open); }, get fin() { return fin; } };
}

let tour = null;
// One tour for the whole app.
export function getTour() {
  if (!tour) tour = initTour();
  return tour;
}
