// proxyList.js — The proxies part of the Project panel's Sequence section:
//   • Max proxy size: a Medium or High proxy that would be bigger isn't made (Low always
//     is). For all videos and all projects. Raising it makes the skipped ones.
//   • The list of the project's light pass videos and how their proxies are doing:
//     ready, being made (how far), waiting, or skipped (over the size limit).
// (The proxies themselves: video/proxies.js. A layer's own video options: Video settings.)

import { store } from '../state/store.js';
import { basename } from '../util/path.js';
import { proxyInfo, maxProxyBytes, setMaxProxyBytes, TIER_LABELS } from '../video/proxies.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export function initProxyList() {
  const max = $('seq-max-proxy');
  const list = $('proxy-list');
  max.addEventListener('change', () => {
    const gb = Number(max.value);
    if (gb > 0) setMaxProxyBytes(gb * 1e9);
  });

  function render() {
    if (document.activeElement !== max) max.value = String(Math.round((maxProxyBytes() / 1e9) * 100) / 100);
    // Each video once (several layers can share one).
    const videos = new Map();
    for (const l of store.project.layers) {
      if (!l.video) continue;
      if (!videos.has(l.video.path)) videos.set(l.video.path, []);
      videos.get(l.video.path).push(l.name);
    }
    if (!videos.size) {
      list.innerHTML = '<p class="hint proxy-empty">No video layers</p>';
      return;
    }
    let html = '';
    for (const [path, layers] of videos) {
      const info = proxyInfo(path);
      const tiers = info?.manifest?.tiers || {};
      const parts = ['low', 'medium', 'high'].map((t) => {
        const ti = tiers[t];
        if (ti?.file) return `<span class="ok" title="${ti.width}×${ti.height}">${TIER_LABELS[t]} ✓</span>`;
        if (ti?.skipped) return `<span class="skip" title="${esc(ti.skipped)}${ti.estimate ? ` (about ${(ti.estimate / 1e9).toFixed(2)} GB)` : ''}">${TIER_LABELS[t]}: too big</span>`;
        if (info?.making?.stage.includes(t)) return `<span class="busy">${TIER_LABELS[t]} ${info.making.percent}%</span>`;
        if (info?.error) return `<span class="skip">${TIER_LABELS[t]}: —</span>`;
        return `<span class="wait">${TIER_LABELS[t]}…</span>`;
      });
      html += `<div class="proxy-item" title="${esc(path)}${info?.error ? `\n${esc(info.error)}` : ''}">
        <div class="proxy-name">${esc(basename(path))} <em>${esc(layers.join(', '))}</em></div>
        <div class="proxy-tiers">${parts.join(' · ')}</div>
      </div>`;
    }
    list.innerHTML = html;
  }

  store.on((kind) => {
    if (['proxies', 'layers', 'project', 'undo'].includes(kind)) render();
  });
  render();
}
