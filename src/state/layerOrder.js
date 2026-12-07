// layerOrder.js — Where layers land when you drag them up or down in the timeline's
// layer names (by the grip on their left), alone, several at once, or a whole group.
//
// The timeline describes what's on screen as a list of rows, top to bottom:
//   { kind: 'layer', layerId, groupId }       a layer (groupId: its group if it's in one)
//   { kind: 'groupHead', groupId }            an open group's title row (its layers follow)
//   { kind: 'folded', groupId, memberIds }    a folded group (one row for all its layers)
// and where you let go as a "gap": 0 = above the first row, 1 = between rows 0 and 1…
//
// Dropped just under an open group's title, or between two of its layers: they join that
// group. Anywhere else: they're on their own (out of any group). A whole group always
// lands between other layers / groups, never inside another group.
//
// Nothing here touches the screen, so it can be tested on its own.

import { gatherGroups } from './project.js';

// layers: the project's list (layers[0] = the bottom layer). movingIds: the layers being
// moved. Returns the new list, with each moved layer's `group` set (a copy of each layer
// is NOT made: the same layer objects, reordered).
export function reorderLayers(layers, rows, movingIds, gap, { asGroup = null } = {}) {
  const moving = new Set(movingIds);
  // Top to bottom, without the ones being moved.
  const topDown = [...layers].reverse();
  const movers = topDown.filter((l) => moving.has(l.id));
  if (!movers.length) return layers;
  const rest = topDown.filter((l) => !moving.has(l.id));

  // Which group do they join? (A whole group being moved keeps itself.)
  const below = rows[gap];
  const above = rows[gap - 1];
  let target = null;
  if (below?.kind === 'layer' && below.groupId != null && !moving.has(below.layerId)) target = below.groupId;
  else if (above?.kind === 'groupHead') target = above.groupId;
  if (asGroup != null && target === asGroup) target = null;

  // The first layer at or below the gap that isn't moving: they go just above it.
  let anchor = null;
  for (let i = gap; i < rows.length && !anchor; i++) {
    const r = rows[i];
    if (r.kind === 'layer' && !moving.has(r.layerId)) anchor = r.layerId;
    else if (r.kind === 'groupHead' || r.kind === 'folded') {
      const top = rest.find((l) => l.group === r.groupId);
      if (top) anchor = top.id;
    }
  }
  // A whole group can't go inside another group: then it goes above that group.
  if (asGroup != null && anchor != null) {
    const a = rest.find((l) => l.id === anchor);
    if (a && a.group != null && target == null) {
      const top = rest.find((l) => l.group === a.group);
      if (top) anchor = top.id;
    }
  }

  const at = anchor == null ? rest.length : rest.findIndex((l) => l.id === anchor);
  for (const l of movers) l.group = asGroup != null ? asGroup : target;
  rest.splice(at, 0, ...movers);
  return gatherGroups(rest.reverse());
}
