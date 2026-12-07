// timelineMenus.js — The right-click menus of the timeline's layers. The house style for
// every menu in the app: Title Case labels, no counts ("Copy", not "Copy 3 selected
// hits"), the shortcut in grey at the right, no submenus just to group commands (a
// submenu only for picking a value: a fade shape, an opacity, which section…), and items
// that can't apply right now are left out (or greyed out when it's only where you clicked).
// The menus:
//   • a hit (or several selected): razor (cut it in two there), fade in / fade out shape,
//     clip effects (its own effects, on top of the layer's: open, remove, copy, paste),
//     copy, copy to section, paste, reverse (across their layers), shuffle (onto other layers), remove gaps,
//     volume trigger, snap to markers, save its look as a preset
//   • an empty spot in a lane: add a hit, add a full length hit, paste here, select all of the
//     layer's hits
//   • a layer's name (or several selected): rename, color, opacity, copy / paste effects,
//     select hits, groups, add (un-synced) layers, convert, delete. Kept short on purpose:
//     the blend mode is its badge by the name, effects are its fx switch, the light pass
//     is its picture icon, moving is dragging its L number, and Add Full Length Hit is in
//     the "+ Add" menu above the timeline.
//   • a layer's picture icon: Video Settings… (a video), Import… (a light pass picture or
//     video), Solid Color… (a little panel of colors; Change Solid Color… once it is one),
//     Placeholder, Remove
//   • a group's title: open / fold, rename, color, paste effects, select, add layer,
//     ungroup, delete (like a layer's: its blend badge, fx switch and L numbers do the rest)
// (The beats row, stems, sections strip and ruler have their own menus.)

import { store } from '../state/store.js';
import * as actions from '../state/actions.js';
import { shapesFor } from '../util/fadeShapes.js';
import { cleanDesign } from '../state/project.js';
import { showContextMenu } from './contextMenu.js';
import { ask } from './askDialog.js';
import { status } from './status.js';
import { copiedEffects, copyEffectsFrom, pasteEffectsTo } from './effectsClipboard.js';
import { pickLayerPicture, removeLayerPicture, confirmDeleteLayers } from './layerTools.js';
import { LAYER_COLORS, DEFAULT_LAYER_COLOR } from '../util/colors.js';
import { BLEND_MODES, blendOf } from '../util/blendModes.js';
import { hasChangedEffects } from '../util/effects.js';
import * as sections from '../state/sections.js';
import { getLanes } from '../state/lanes.js';

const SOLID_TIP = 'A hit that covers the whole song';

// "Blend mode ▸": Lighten (the default), Screen, Add, Normal. ids: the layers.
function blendMenu(ids) {
  const layers = ids.map((id) => store.layer(id)).filter(Boolean);
  return {
    label: 'Blend Mode',
    title: 'How the layer mixes with the layers below',
    submenu: BLEND_MODES.map((m) => ({
      label: m.id === 'lighten' ? `${m.label} (default)` : m.label,
      title: m.title,
      checked: layers.length > 0 && layers.every((l) => blendOf(l).id === m.id),
      onClick: () => actions.setLayersBlend(ids, m.id),
    })),
  };
}

// A group's own blend mode (its nest's, in Premiere): how the whole group mixes in.
function groupBlendMenu(group) {
  return {
    label: 'Blend Mode',
    title: 'How the group mixes with the layers below',
    submenu: BLEND_MODES.map((m) => ({
      label: m.id === 'lighten' ? `${m.label} (default)` : m.label,
      title: m.title,
      checked: blendOf(group).id === m.id,
      onClick: () => actions.setGroupBlend(group.id, m.id),
    })),
  };
}

// The Solid Color layer's colors (plus Custom…).
const SOLID_COLORS = [
  { name: 'Black', value: '#000000' },
  { name: 'Dark Gray', value: '#404040' },
  { name: 'Gray', value: '#808080' },
  { name: 'Light Gray', value: '#c0c0c0' },
  { name: 'White', value: '#ffffff' },
  { name: 'Red', value: '#ff0000' },
  { name: 'Orange', value: '#ff8000' },
  { name: 'Yellow', value: '#ffff00' },
  { name: 'Green', value: '#00ff00' },
  { name: 'Cyan', value: '#00ffff' },
  { name: 'Blue', value: '#0000ff' },
  { name: 'Magenta', value: '#ff00ff' },
];

// A row of the soft colors (White is the default). ids: the layers to color.
function colorSwatches(ids) {
  const layers = ids.map((id) => store.layer(id)).filter(Boolean);
  const now = new Set(layers.map((l) => l.color ?? null));
  return {
    swatches: LAYER_COLORS.map((c) => ({ color: c.value || DEFAULT_LAYER_COLOR, title: c.name + (c.value ? '' : ' (Default)'), selected: now.size === 1 && now.has(c.value) })),
    onPick: (color) => actions.setLayersColor(ids, color === DEFAULT_LAYER_COLOR ? null : color),
  };
}

// The colors right in a layer's (or group's) right-click menu: the color its hits, its
// light box and its placeholder are drawn in (soft colors, so they never look like the
// app's own green and orange).
const colorMenu = (ids) => colorSwatches(ids);

// Click a layer's color bar (on the left of its name): just the colors, right there.
function showColorPicker(ids, x, y) {
  if (ids.length) showContextMenu(x + 6, y - 14, [colorSwatches(ids)]);
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// "Copy to Section ▸": just the selected hits, into other song sections, each keeping its
// place in the beat from its section's start (the section most of them are in):
//   Every Verse · Every Chorus · … · then each section by name
// Nothing in the target sections is cleared (a copy on the same frame and layer as an old
// hit takes its place). The copies come out selected.
function copyToSectionItem(picked) {
  const from = sections.sectionOfHits(picked.map((h) => h.id));
  const spans = sections.sectionSpans();
  if (!from) {
    return {
      label: 'Copy to Section',
      disabled: true,
      title: spans.length ? 'Selected hits aren\'t in a section' : 'No sections',
      onClick: () => {},
    };
  }
  const others = spans.filter((s) => s.section.id !== from.id);
  const kind = sections.sectionKind(from.name);
  const go = (targets) => {
    const r = sections.copyHitsToSections(from.id, targets.map((t) => t.section.id), { hitIds: picked.map((h) => h.id) });
    if (!r) return;
    const into = targets.length === 1 ? targets[0].section.name : plural(targets.length, 'section');
    const left = r.skipped ? ` (${r.skipped} skipped)` : '';
    status.show(`Copied ${plural(r.added, 'hit')} to ${into}${left}`, 'ok', 4000);
  };
  const items = [];
  // Every other one of its own kind.
  const sameKind = kind ? others.filter((s) => sections.sectionKind(s.section.name) === kind) : [];
  if (sameKind.length > 1) items.push({ label: `Every ${kind}`, dot: from.color, onClick: () => go(sameKind) });
  // Other kinds with more than one section: all of them at once.
  const kinds = [...new Set(others.map((s) => sections.sectionKind(s.section.name)).filter((k) => k && k !== kind))];
  for (const k of kinds) {
    const all = others.filter((s) => sections.sectionKind(s.section.name) === k);
    if (all.length > 1) items.push({ label: `Every ${k}`, dot: all[0].section.color, onClick: () => go(all) });
  }
  if (items.length) items.push('sep');
  for (const s of others) items.push({ label: s.section.name, dot: s.section.color, onClick: () => go([s]) });
  if (!others.length) items.push({ label: 'No Other Sections Yet', disabled: true, onClick: () => {} });
  return {
    label: 'Copy to Section',
    title: 'Copy to the same beat position in other sections',
    submenu: items,
  };
}

// "Shuffle…": the selected hits to random other layers, keeping their frames and looks.
// Onto the selected layer names (2 or more), or else among the layers the hits are on.
function shuffleItem(picked) {
  const chosen = [...store.layerSelection].filter((id) => store.layer(id));
  const own = [...new Set(picked.map((h) => h.layer))];
  const onSelected = chosen.length >= 2;
  const ids = onSelected ? chosen : own;
  const usable = ids.filter((id) => !store.layer(id)?.locked).length;
  if (usable < 2) return null; // (nowhere to shuffle to: left out of the menu)
  return {
    label: 'Shuffle', // (onto the selected layer names if 2 or more are selected: its tooltip says which)
    title: onSelected ? 'Move hits to random selected layers' : 'Move hits to random layers',
    onClick: () => {
      const n = actions.shuffleSelectedHits(ids);
      status.show(n ? `Shuffled ${plural(n, 'hit')}` : 'No free layers to shuffle to', n ? 'ok' : 'warn', 3000);
    },
  };
}
const UNSYNCED_TITLE = 'Each hit plays the light pass from its first frame';


export function initTimelineMenus({ timeline, runCommand, pasteAt, openClipEffects, openVideoSettings, openContinuePattern, openVolumeTrigger }) {
  // (A layer's Effects window opens from its fx switch, not from a menu: see timeline.js.
  // ↺ in that window removes them all.)
  // "Copy Effects" / "Paste Effects" on a layer's (or group's) name: one clipboard for
  // layers and hits (ui/effectsClipboard.js). Copy only when it has some; Paste only when
  // something's copied.
  const copyEffectsItem = (layer, one) => one && hasChangedEffects(layer.effects) && {
    label: 'Copy Effects',
    shortcut: 'Ctrl+Alt+C',
    title: "Copy this layer's effects",
    onClick: () => copyEffectsFrom({ layer }),
  };
  const pasteEffectsItem = (ids) => copiedEffects() && {
    label: 'Paste Effects',
    shortcut: 'Ctrl+Alt+V',
    title: `Paste effects from ${copiedEffects().from}`,
    onClick: () => pasteEffectsTo({ layerIds: ids }),
  };
  // "Clip Effects…" and friends: a hit's own effects, on top of its layer's (the Effects
  // window, for hits). `hit`: the one right-clicked (Copy Clip Effects copies its).
  const clipEffectsItems = (picked, hit, x, y) => {
    const ok = actions.clipFxHits(picked.map((h) => h.id));
    const solidOnly = !ok.length && picked.every((h) => store.layer(h.layer)?.solidColor);
    const withFx = ok.filter((h) => hasChangedEffects(h.effects));
    const hitFx = hasChangedEffects(hit.effects) ? hit.effects : null;
    return [
      {
        label: 'Clip Effects…',
        disabled: !ok.length,
        title: !ok.length
          ? (solidOnly ? 'Not available for solid colors' : 'Layer is locked')
          : 'Effects on these hits only, on top of the layer effects',
        onClick: () => openClipEffects?.(ok.map((h) => h.id), x, y),
      },
      withFx.length > 0 && {
        label: 'Remove Clip Effects',
        title: 'Remove effects from these hits',
        onClick: () => {
          const n = actions.resetHitsEffects(withFx.map((h) => h.id));
          status.show(`Removed clip effects from ${plural(n, 'hit')}`, 'ok', 3000);
        },
      },
      hitFx && {
        label: 'Copy Clip Effects',
        shortcut: 'Ctrl+Alt+C',
        title: "Copy this hit's effects",
        onClick: () => copyEffectsFrom({ hit }),
      },
      copiedEffects() && {
        label: 'Paste Clip Effects',
        shortcut: 'Ctrl+Alt+V',
        disabled: !ok.length,
        title: `Paste effects from ${copiedEffects().from}`,
        onClick: () => pasteEffectsTo({ hitIds: ok.map((h) => h.id) }),
      },
    ];
  };

  // ---------- A hit, or an empty spot in a lane ----------

  function showHitMenu(where) {
    const { layer, time, clientX, clientY } = where;
    const p = store.project;
    const copied = store.clipboard?.items.length || 0;
    const picked = p.hits.filter((h) => store.selection.has(h.id));
    const spansLayers = new Set(picked.map((h) => h.layer)).size > 1;
    const paste = {
      label: 'Paste Here',
      shortcut: 'Ctrl+V',
      disabled: !copied,
      title: copied ? 'Paste at this position' : 'Nothing copied',
      onClick: () => {
        // With the magnet on, the pattern starts on the marker nearest where you clicked.
        const fps = p.settings.fps;
        const t = p.settings.magnet && actions.hasGrid() ? actions.gridSnap(time) : time;
        pasteAt(Math.round(t * fps), p.layers.indexOf(layer));
      },
    };
    if (!where.hit) {
      // An empty spot in the lane.
      showContextMenu(clientX, clientY, [
        {
          // (The same as double-clicking there: on the nearest marker with the magnet on.)
          label: 'Add Hit Here',
          disabled: layer.locked,
          title: layer.locked ? 'Layer is locked' : 'Add a hit at this position',
          onClick: () => {
            const hit = actions.addHit(layer.id, Math.max(0, time), { snap: p.settings.magnet && actions.hasGrid() });
            if (!hit) return;
            store.selection.clear();
            store.selection.add(hit.id);
            store.emit('selection');
          },
        },
        {
          label: 'Add Full Length Hit',
          disabled: layer.locked,
          title: SOLID_TIP,
          onClick: () => addSolids([layer.id]),
        },
        paste,
        { label: 'Select Hits', title: 'Select all hits on this layer', disabled: layer.locked, onClick: () => actions.selectLayerHits(layer.id) },
      ]);
      return;
    }
    // Razor: cut the hit (or all the selected hits playing there) in two at the
    // PLAYHEAD (W does the same with the selected hits). Greyed out when the playhead
    // isn't inside this hit.
    const razorFrame = Math.floor(timeline.engine.position * p.settings.fps + 1e-6);
    const hitStart = Math.round(where.hit.time * p.settings.fps);
    const hitLane = getLanes().get(where.hit.layer);
    const hitPlays = hitLane ? hitLane.lens[hitLane.hits.indexOf(where.hit)] ?? 0 : 0;
    const playheadIn = razorFrame > hitStart && razorFrame < hitStart + hitPlays;
    const razor = {
      label: 'Razor at Playhead',
      shortcut: 'W',
      disabled: !playheadIn || layer.locked,
      title: !playheadIn
        ? 'Playhead must be inside the hit'
        : 'Split at the playhead',
      onClick: () => {
        const n = actions.razorHits(picked.map((h) => h.id), razorFrame);
        status.show(n ? `Split ${plural(n, 'hit')}` : 'Nothing to split', n ? 'ok' : 'warn', 3000);
      },
    };
    // Disable / Enable (like Premiere): a disabled hit stays on the timeline, drawn dark,
    // but shows nothing, and is a disabled clip in the Premiere XML. If any of the picked hits are
    // on, this turns them all off; if they're all off, it turns them back on.
    const turnOff = picked.some((h) => !h.disabled);
    const disableItem = {
      label: turnOff ? 'Disable' : 'Enable',
      shortcut: 'D',
      disabled: layer.locked,
      title: turnOff
        ? 'Disable the selected hits'
        : 'Enable the selected hits',
      onClick: () => {
        const n = actions.setHitsDisabled(picked.map((h) => h.id), turnOff);
        if (n) status.show(`${turnOff ? 'Disabled' : 'Enabled'} ${plural(n, 'hit')}`, 'ok', 3000);
      },
    };
    // (Items that need two or more hits, other layers or markers are left out when they
    // can't apply.)
    const oneLink = actions.selectionIsOneLink();
    const linked = picked.some((h) => h.link != null);
    showContextMenu(clientX, clientY, [
      razor,
      disableItem,
      'sep',
      ...fadeShapeMenus(picked),
      'sep',
      ...clipEffectsItems(picked.length ? picked : [where.hit], where.hit, clientX, clientY),
      'sep',
      { label: 'Copy', shortcut: 'Ctrl+C', onClick: () => runCommand('copy') },
      paste,
      copyToSectionItem(picked),
      {
        label: 'Continue Pattern…',
        title: 'Repeat the selected hits',
        onClick: () => openContinuePattern?.(clientX, clientY),
      },
      'sep',
      spansLayers && {
        label: 'Reverse',
        title: 'Reverse the order across layers',
        onClick: () => runCommand('reverseLayers'),
      },
      shuffleItem(picked),
      picked.length > 1 && {
        label: 'Remove Gaps',
        shortcut: 'F',
        title: 'Extend each hit to the next one',
        onClick: () => {
          const n = actions.removeGaps(picked.map((h) => h.id));
          status.show(n ? `Removed gaps on ${plural(n, 'hit')}` : 'No gaps', n ? 'ok' : 'info', 3000);
        },
      },
      actions.hasGrid() && {
        label: 'Snap to Markers',
        shortcut: 'A',
        title: 'Move to the nearest beat markers',
        onClick: () => runCommand('snapSelected'),
      },
      spansLayers && !oneLink && {
        label: 'Link',
        shortcut: 'Ctrl+L',
        title: 'Crossfade where the hits overlap',
        onClick: () => runCommand('link'),
      },
      linked && {
        label: 'Unlink',
        shortcut: 'Ctrl+L',
        title: actions.unlinkCanBreak()
          ? 'Remove from the link'
          : 'Remove the selected hits from the link',
        onClick: () => runCommand('unlink'),
      },
      actions.unlinkCanBreak() && {
        label: 'Unlink and Break the Chain',
        title: 'Remove and split the link in two',
        onClick: () => runCommand('unlinkBreak'),
      },
      {
        label: picked.some((h) => h.trigger) ? 'Change Volume Trigger…' : 'Volume Trigger…',
        title: 'Brightness follows the audio level',
        onClick: () => openVolumeTrigger?.(picked.map((h) => h.id), clientX, clientY),
      },
      'sep',
      {
        label: 'Save Look as Preset',
        title: 'Save length and fades as a preset',
        onClick: () => {
          const h = picked[0];
          const look = cleanDesign({ ...h, fadeInShape: h.fadeInShape, fadeOutShape: h.fadeOutShape });
          const preset = actions.saveHitPreset(`Hit ${p.hitPresets.length + 1}`, look);
          status.show(`Saved preset "${preset.name}"`, 'ok', 3000);
        },
      },
    ]);
  }

  // "Fade in ▸" and "Fade out ▸": No fade, Cross Dissolve, or a special shape. A ✓ marks
  // what the selected hits all share.
  function fadeShapeMenus(picked) {
    const n = picked.length;
    const menuFor = (side) => {
      const key = side === 'in' ? 'fadeInShape' : 'fadeOutShape';
      const lenKey = side === 'in' ? 'fadeIn' : 'fadeOut';
      const now = new Set(picked.map((h) => (!(h[lenKey] > 0) ? 'none' : h[key] || 'dissolve')));
      const pick = (id, label) => () => {
        const what = `Fade ${side}: ${label}`;
        const r = actions.setFadeShape(side, id, what);
        if (!r.count) return;
        const note = '';
        status.show(`${what} on ${plural(r.count, 'hit')}${note}`, 'ok', 3000);
      };
      return [
        { label: 'No Fade', title: `Remove fade ${side}`, checked: now.size === 1 && now.has('none'), onClick: pick('none', 'No fade') },
        ...shapesFor(side).map((s) => ({ label: s.label, title: s.title, checked: now.size === 1 && now.has(s.id), onClick: pick(s.id, s.label) })),
      ];
    };
    const whose = n === 1 ? "hit's" : `${n} selected hits'`;
    return [
      { label: 'Fade In', title: 'Fade-in shape', submenu: menuFor('in') },
      { label: 'Fade Out', title: 'Fade-out shape', submenu: menuFor('out') },
    ];
  }

  // ---------- A layer's name (or the selected layers') ----------

  function showLayerMenu(layer, x, y) {
    const p = store.project;
    const ids = p.layers.filter((l) => store.layerSelection.has(l.id)).map((l) => l.id);
    if (!ids.includes(layer.id)) ids.splice(0, ids.length, layer.id);
    const layers = ids.map((id) => store.layer(id));
    const one = layers.length === 1;
    const grouped = layers.filter((l) => l.group != null);
    const otherGroups = p.groups.filter((g) => !layers.every((l) => l.group === g.id));
    showContextMenu(x, y, [
      one && { label: 'Rename', onClick: () => timeline.startRename(timeline.rows.indexOf(layer)) },
      colorMenu(ids),
      {
        label: 'Opacity',
        title: 'Layer opacity',
        submenu: [100, 90, 80, 70, 60, 50, 40, 30, 20, 10].map((v) => ({
          label: `${v}%`,
          checked: layers.every((l) => (l.opacity ?? 100) === v),
          onClick: () => actions.setLayersOpacity(ids, v),
        })),
      },
      'sep',
      copyEffectsItem(layer, one),
      pasteEffectsItem(ids),
      'sep',
      {
        label: 'Select Hits',
        title: one ? 'Select all hits on this layer' : 'Select all hits on these layers',
        onClick: () => {
          store.selection.clear();
          for (const id of ids) actions.selectLayerHits(id, { add: true });
        },
      },
      'sep',
      {
        label: 'New Group',
        shortcut: 'Ctrl+G',
        onClick: () => {
          const group = actions.createGroup(ids);
          status.show('Group created', 'ok', 2000);
          requestAnimationFrame(() => timeline.startGroupRename(group.id));
        },
      },
      otherGroups.length > 0 && {
        label: 'Move to Group',
        submenu: otherGroups.map((g) => ({ label: g.name, onClick: () => actions.setLayersGroup(ids, g.id) })),
      },
      grouped.length > 0 && { label: 'Take Out of Group', onClick: () => actions.setLayersGroup(grouped.map((l) => l.id), null) },
      'sep',
      { label: 'Add Layer', title: 'Add a layer above', onClick: () => addLayerAbove(layer.id) },
      { label: 'Add Layers', title: 'Add several layers above', submenu: severalLayers(layer.id) },
      { label: 'Add Un-synced Layer', title: UNSYNCED_TITLE, onClick: () => addLayerAbove(layer.id, { animation: true }) },
      layers.every((l) => l.animation)
        ? { label: one ? 'Convert to Synced Layer' : 'Convert to Synced Layers', title: 'The light pass runs in sync with the song', onClick: () => convert(ids, false) }
        : { label: one ? 'Convert to Un-synced Layer' : 'Convert to Un-synced Layers', title: UNSYNCED_TITLE, onClick: () => convert(ids, true) },
      { label: one ? 'Delete Layer' : 'Delete Layers', onClick: () => confirmDeleteLayers(ids) },
    ]);
  }

  // The picture icon's own menu: the light pass items. With several layers selected,
  // "Placeholder" and "Remove" go for all of them. (Only on the picture icon, to keep the
  // layer name's menu short. `short` is always on now; "Light Pass" was for that menu.)
  function pictureItems(layer, ids, x = 0, y = 0, { short = true } = {}) {
    const layers = ids.map((id) => store.layer(id)).filter(Boolean);
    const one = layers.length === 1;
    const allPlaceholder = layers.every((l) => !l.viewerImage && !l.video && !l.solidColor && l.placeholder);
    const anySolid = layers.some((l) => l.solidColor);
    return [
      layers.some((l) => l.video) && {
        label: 'Video Settings…',
        title: one
          ? 'Loop, start frame and proxies'
          : 'Loop, start frame and proxies for the selected layers',
        onClick: () => openVideoSettings(layers.filter((l) => l.video).map((l) => l.id), x, y),
      },
      one && {
        label: short ? 'Import…' : 'Import Light Pass…',
        title: 'Choose an image or video',
        onClick: () => pickLayerPicture(layer.id),
      },
      {
        label: anySolid ? 'Change Solid Color…' : 'Solid Color…',
        title: 'Use a solid color',
        onClick: () => showSolidColorPicker(ids, x, y),
      },
      {
        label: short ? 'Placeholder' : 'Use Placeholder',
        checked: allPlaceholder,
        title: 'Use a placeholder in the layer color',
        onClick: () => actions.setLayersPlaceholder(ids, !allPlaceholder),
      },
      layers.some((l) => l.viewerImage || l.video || l.placeholder || l.solidColor) && {
        label: short ? 'Remove' : 'Remove Light Pass',
        title: 'Remove the media. Hits are kept.',
        onClick: () => (one ? removeLayerPicture(layer.id) : actions.setLayersPlaceholder(ids, false)),
      },
    ];
  }

  // The solid color panel: a few colors right there (neutrals, then pure light colors),
  // and Custom… for any other.
  function showSolidColorPicker(ids, x, y) {
    const layers = ids.map((id) => store.layer(id)).filter(Boolean);
    const row = (colors) => ({
      swatches: colors.map((c) => ({ color: c.value, title: c.name, selected: layers.length > 0 && layers.every((l) => l.solidColor === c.value) })),
      onPick: (color) => actions.setLayersSolidColor(ids, color),
    });
    showContextMenu(x, y, [
      row(SOLID_COLORS.slice(0, 5)),
      row(SOLID_COLORS.slice(5)),
      'sep',
      { label: 'Custom…', title: 'Choose any color', onClick: () => pickSolidColor(ids) },
    ]);
  }

  // Right-click a layer's picture icon (the selected layers' if it's one of them).
  function showPictureMenu(layer, x, y) {
    const ids = store.project.layers.filter((l) => store.layerSelection.has(l.id)).map((l) => l.id);
    if (!ids.includes(layer.id)) ids.splice(0, ids.length, layer.id);
    showContextMenu(x, y, pictureItems(layer, ids, x, y, { short: true }));
  }

  // Right-click below all the layer names.
  function showEmptyNamesMenu(x, y) {
    showContextMenu(x, y, [
      { label: 'Add Layer', onClick: () => addLayerAbove(null) },
      { label: 'Add Layers', title: 'Add several layers on top', submenu: severalLayers(null) },
      { label: 'Add Un-synced Layer', title: UNSYNCED_TITLE, onClick: () => addLayerAbove(null, { animation: true }) },
    ]);
  }

  // "Add Layers ▸ 2 / 3 / 4…": that many at once (one Ctrl+Z).
  function severalLayers(aboveId) {
    return [2, 3, 4, 5, 6, 8, 10, 12].map((n) => ({
      label: `${n}`,
      onClick: () => {
        const added = actions.addLayers(n, { aboveId });
        timeline.pickLayers(added.map((l) => l.id), {});
        status.show(`Added ${n} layers`, 'ok', 3000);
      },
    }));
  }

  function addLayerAbove(aboveId, { animation = false } = {}) {
    const layer = actions.addLayer({ aboveId, animation });
    timeline.pickLayers([layer.id], {});
    status.show(`Added ${layer.name}`, 'ok', 3000);
  }

  // Turn layers into un-synced layers (or back to synced). It only changes how their hits
  // play (here and in Premiere); Ctrl+Z undoes it.
  function convert(ids, toAnimation) {
    const layers = ids.map((id) => store.layer(id)).filter(Boolean);
    const who = layers.length === 1 ? `"${layers[0].name}"` : `${layers.length} layers`;
    const n = actions.setLayersAnimation(ids, toAnimation);
    if (n) {
      status.show(`Converted ${who} to ${toAnimation ? 'un-synced' : 'synced'}`, 'ok', 3000);
    }
  }

  // ---------- A group's title ----------
  // The same names and order as a layer's menu (no Opacity: that's per layer).

  function showGroupMenu(row, x, y) {
    const g = row.group;
    const ids = row.members.map((m) => m.id);
    const unlocked = row.members.filter((m) => !m.locked).map((m) => m.id);
    showContextMenu(x, y, [
      { label: g.collapsed ? 'Open' : 'Fold', title: g.collapsed ? 'Expand the group' : 'Collapse the group', onClick: () => actions.toggleGroup(g.id) },
      { label: 'Rename', onClick: () => timeline.startGroupRename(g.id) },
      colorMenu(ids),
      'sep',
      pasteEffectsItem(ids),
      'sep',
      { label: 'Select Layers', title: 'Select the layers in this group', onClick: () => timeline.pickLayers(ids, {}) },
      {
        label: 'Select Hits',
        title: 'Select all hits in this group',
        onClick: () => {
          store.selection.clear();
          for (const id of unlocked) actions.selectLayerHits(id, { add: true });
        },
      },
      'sep',
      { label: 'Add Layer', title: 'Add a layer to this group', onClick: () => addLayerAbove(row.members[0]?.id ?? null) },
      { label: 'Ungroup', title: 'Ungroup. Layers are kept.', onClick: () => actions.ungroup(g.id) },
      { label: 'Delete Group', title: 'Delete the group and its layers', onClick: () => confirmDeleteLayers(ids) },
    ]);
  }

  // A Solid Color in any color: the system's color picker.
  function pickSolidColor(ids) {
    const input = document.createElement('input');
    input.type = 'color';
    input.value = store.layer(ids[0])?.solidColor || '#000000';
    input.addEventListener('change', () => actions.setLayersSolidColor(ids, input.value));
    input.click();
  }

  // ---------- Full length hits (called "solids" in the code) ----------

  // "Add Full Length Hit": a hit that fills the whole song on each of these layers, so the layer is
  // on all the time (a base look, a background…). See actions.addSolid.
  function addSolids(ids) {
    const p = store.project;
    const seconds = timeline.engine.duration || timeline.contentDuration || 180;
    const added = actions.addSolid(ids, Math.ceil(seconds * p.settings.fps));
    if (!added.length) return;
    const crowded = added.some((h) => p.hits.some((o) => o.layer === h.layer && o.id !== h.id));
    status.show(crowded
      ? 'Added a full length hit. Other hits on the layer cut it short.'
      : `Added ${added.length > 1 ? `${added.length} full length hits` : 'a full length hit'}`, crowded ? 'warn' : 'ok', 4000);
  }

  // The blend mode menu on a layer's name: just the modes, right there.
  function showBlendPicker(ids, x, y) {
    showContextMenu(x, y, blendMenu(ids).submenu);
  }

  // The same on a group's name: the group's own mode.
  function showGroupBlendPicker(groupId, x, y) {
    const g = store.project.groups.find((gr) => gr.id === groupId);
    if (g) showContextMenu(x, y, groupBlendMenu(g).submenu);
  }

  return { showHitMenu, showLayerMenu, showPictureMenu, showEmptyNamesMenu, showGroupMenu, showColorPicker, showBlendPicker, showGroupBlendPicker, addSolids, SOLID_TIP };
}
