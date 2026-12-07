// patternChoices.js — Which layers a pattern (chase, ping-pong, random) can spread across,
// shared by the "Constant beat" and "Drum fill / guitar solo" panels: the layers
// you selected in the layer names (when 2 or more are), the clicked layer's group, or all
// layers. Locked layers are always left out.

import { store } from '../state/store.js';

// The unlocked layers selected in the layer names (bottom first).
export function selectedLayers() {
  return store.project.layers.filter((l) => store.layerSelection.has(l.id) && !l.locked);
}

// Returns [{ id: 'selected' | 'group' | 'all', label, layers (bottom first) }] — only
// choices with 2+ layers. The selected layers come first.
export function acrossChoices(layer) {
  const p = store.project;
  const choices = [];
  const picked = selectedLayers();
  if (picked.length > 1) choices.push({ id: 'selected', label: 'Selected Layers', layers: picked });
  if (layer.group != null) {
    const g = p.groups.find((x) => x.id === layer.group);
    const members = p.layers.filter((l) => l.group === layer.group && !l.locked);
    if (members.length > 1) choices.push({ id: 'group', label: `Group "${g.name}"`, layers: members });
  }
  const all = p.layers.filter((l) => !l.locked);
  if (all.length > 1) choices.push({ id: 'all', label: 'All Layers', layers: all });
  return choices;
}

// The "Across" choice to start with: the selected layers when 2 or more are selected,
// else the one used last time (if it's still there), else the first.
export function startingAcross(layer, last) {
  const choices = acrossChoices(layer);
  if (choices[0]?.id === 'selected') return 'selected';
  return choices.some((c) => c.id === last) ? last : choices[0]?.id || 'group';
}

// The "Across" row (which layers a pattern spreads over). Hidden when there's nothing to
// choose: no pattern, or only one set of layers it could use. (A random pattern still
// shows its Shuffle button, on a row called "Order" then.)
export function showAcross(row, select, choices, pattern) {
  const one = choices.length <= 1;
  row.hidden = pattern === 'single' || (one && pattern !== 'random');
  select.hidden = one;
  row.firstElementChild.textContent = one ? 'Order' : 'Across';
}

// The little note next to a tool's title: the layer's name, or how many layers.
export function layersNote(set) {
  return set.length > 1 ? `${set.length} layers` : set[0]?.name || '';
}

// The layers a pattern uses: just `layer` for 'single', else the chosen set.
export function patternSet(layer, pattern, across) {
  if (pattern === 'single') return [layer];
  const choices = acrossChoices(layer);
  const pick = choices.find((c) => c.id === across) || choices[0];
  return pick ? pick.layers : [layer];
}
