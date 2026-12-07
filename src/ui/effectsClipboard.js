// effectsClipboard.js — Copy and paste EFFECTS: a layer's effects, or a hit's clip
// effects, onto other layers or hits. Ctrl+Alt+C / Ctrl+Alt+V, or right-click a layer's
// name → Copy Effects / Paste Effects, right-click a hit → Copy Clip Effects / Paste Clip
// Effects (like Premiere's Paste Attributes).
//
// There's ONE clipboard for both, so a layer's look can go onto some hits (as their clip
// effects) and a hit's look onto a layer. Pasting replaces what's there (one Ctrl+Z).
//
// The keys work on what you clicked last: hits (copy from the first selected hit that has
// clip effects, paste onto every selected hit) or layer names (copy from the layer you
// clicked, paste onto every selected layer). The copy lasts until the app closes.

import { store } from '../state/store.js';
import * as actions from '../state/actions.js';
import { hasChangedEffects } from '../util/effects.js';
import { nestName } from '../export/xmeml.js';
import { status } from './status.js';

let copied = null; // { fx, from: 'L02 Lightpass 1' | 'a hit on L02 Lightpass 1' }

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const layerLabel = (layer) => nestName(store.project, store.project.layers.indexOf(layer));

// What's copied (or null).
export const copiedEffects = () => copied;

// Copy a layer's effects ({ layer }) or a hit's clip effects ({ hit }). Returns true if
// there was something to copy.
export function copyEffectsFrom({ layer = null, hit = null }) {
  if (hit) {
    if (!hasChangedEffects(hit.effects)) {
      status.show('No clip effects to copy', 'warn', 2500);
      return false;
    }
    copied = { fx: { ...structuredClone(hit.effects), bypass: false }, from: `a hit on ${layerLabel(store.layer(hit.layer))}` };
  } else if (layer) {
    if (!hasChangedEffects(layer.effects)) {
      status.show('No effects to copy', 'warn', 2500);
      return false;
    }
    copied = { fx: { ...structuredClone(layer.effects), bypass: false }, from: layerLabel(layer) };
  } else return false;
  status.show(`Copied effects from ${copied.from}`, 'ok', 2500);
  return true;
}

// Paste onto layers ({ layerIds }, as their effects) or hits ({ hitIds }, as their clip
// effects). Returns how many changed.
export function pasteEffectsTo({ layerIds = null, hitIds = null }) {
  if (!copied) {
    status.show('No effects copied', 'warn', 2500);
    return 0;
  }
  if (hitIds) {
    const n = actions.pasteHitsEffects(hitIds, copied.fx);
    status.show(n ? `Pasted effects to ${plural(n, 'hit')}`
      : "Can't paste to locked or solid color layers", n ? 'ok' : 'warn', 3000);
    return n;
  }
  const n = actions.pasteLayersEffects(layerIds || [], copied.fx);
  status.show(n ? `Pasted effects to ${plural(n, 'layer')}` : 'No layers selected', n ? 'ok' : 'warn', 3000);
  return n;
}

// What the keys work on: what you clicked last (hits or layer names).
function keyTarget() {
  const hits = store.project.hits.filter((h) => store.selection.has(h.id)).sort((a, b) => a.time - b.time);
  const layers = store.project.layers.filter((l) => store.layerSelection.has(l.id));
  const useLayers = layers.length && (store.pickedLast === 'layers' || !hits.length);
  return useLayers ? { layers } : hits.length ? { hits } : null;
}

// Ctrl+Alt+C.
export function copyEffectsKey() {
  const t = keyTarget();
  if (!t) {
    status.show('No layer or hit selected', 'info', 2500);
    return false;
  }
  if (t.layers) {
    const layer = t.layers.find((l) => l.id === store.activeLayerId) || t.layers[0];
    return copyEffectsFrom({ layer });
  }
  return copyEffectsFrom({ hit: t.hits.find((h) => hasChangedEffects(h.effects)) || t.hits[0] });
}

// Ctrl+Alt+V.
export function pasteEffectsKey() {
  const t = keyTarget();
  if (!t) {
    status.show('No layers or hits selected', 'info', 2500);
    return 0;
  }
  return t.layers ? pasteEffectsTo({ layerIds: t.layers.map((l) => l.id) }) : pasteEffectsTo({ hitIds: t.hits.map((h) => h.id) });
}
