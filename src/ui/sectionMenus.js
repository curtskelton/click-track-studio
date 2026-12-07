// sectionMenus.js — The menus for song sections and the loop (the strip along the top
// of the timeline and the ruler under it):
//   - right-click a section: rename, color, loop it, select / copy / delete its hits,
//     remove the label
//   - right-click an empty part, or double-click: add a section, picking its name from
//     a list (Intro, Verse, Chorus…) or typing your own
//   - the loop: on / off, start / end at the playhead, clear
//   - right-click inside the time selection: loop it, select / delete its hits, zoom to it
// The edits themselves are in state/sections.js.

import { store } from '../state/store.js';
import * as sections from '../state/sections.js';
import { SECTION_COLORS, SECTION_PRESETS } from '../state/sections.js';
import { showContextMenu } from './contextMenu.js';
import { ask } from './askDialog.js';
import { status } from './status.js';
import { formatTimecode } from '../util/time.js';
import * as timeRanges from '../state/timeRanges.js';
import { sameKindSpans, compareName, pluralName, compareSections, compareSummary } from '../state/sectionCompare.js';

export function initSectionMenus({ engine, timeline }) {
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // ---------- Naming ----------

  // The list of names. For an existing section it renames it; otherwise it adds a new
  // section at `time` with the name you pick.
  function nameSection({ section = null, time = 0, clientX, clientY }) {
    const current = section ? sections.sectionKind(section.name) : null;
    const pick = (name) => {
      if (section) {
        sections.renameSection(section.id, name);
        return;
      }
      const s = sections.addSection(time, name, { songEnd: engine.duration });
      if (!s) status.show('A section already starts here', 'warn');
    };
    const custom = () => {
      if (section) {
        timeline.startSectionRename(section.id);
        return;
      }
      const s = sections.addSection(time, 'Section', { songEnd: engine.duration });
      if (s) timeline.startSectionRename(s.id);
      else status.show('A section already starts here', 'warn');
    };
    showContextMenu(clientX, clientY, [
      ...SECTION_PRESETS.map((p) => ({ label: p.name, dot: p.color, checked: p.name === current, onClick: () => pick(p.name) })),
      'sep',
      { label: 'Custom Name…', onClick: custom },
    ]);
  }

  // ---------- Copying a section's hits to other sections ----------

  // "Copy to Section ▸" (the same list as on selected hits): every one of its kind, then
  // each other section.
  function copyItems(span) {
    const from = span.section;
    const others = sections.sectionSpans().filter((o) => o.section.id !== from.id);
    const kind = sections.sectionKind(from.name);
    const sameKind = kind ? others.filter((o) => sections.sectionKind(o.section.name) === kind) : [];
    const items = [];
    if (sameKind.length > 1) items.push({ label: `Every ${kind}`, dot: from.color, onClick: () => copyTo(span, sameKind) });
    if (items.length) items.push('sep');
    for (const o of others) items.push({ label: o.section.name, dot: o.section.color, onClick: () => copyTo(span, [o]) });
    if (!others.length) items.push({ label: 'No Other Sections', disabled: true, onClick: () => {} });
    return items;
  }

  async function copyTo(span, targets) {
    const already = targets.reduce((n, t) => n + sections.countHitsIn(t.start, t.end), 0);
    let replace = false;
    if (already) {
      const where = targets.length === 1 ? targets[0].section.name : `those ${targets.length} sections`;
      const choice = await ask({
        message: `${where} already ${already === 1 ? 'has 1 hit' : `has ${already} hits`}`,
        buttons: ['Replace', 'Add', 'Cancel'],
      });
      if (choice === 2) return;
      replace = choice === 0;
    }
    const r = sections.copyHitsToSections(span.section.id, targets.map((t) => t.section.id), { replace });
    if (!r) return;
    const into = targets.length === 1 ? targets[0].section.name : plural(targets.length, 'section');
    const left = r.skipped ? ` (${r.skipped} skipped)` : '';
    status.show(`Copied ${plural(r.added, 'hit')} to ${into}${left}`, 'ok', 3000);
  }

  // ---------- The discrepancy checker ----------

  // "Compare With Other Choruses": dashed orange outlines on the timeline where a chorus
  // is missing a hit most of the others have, or has one that looks different (see
  // state/sectionCompare.js). Only when two or more sections share the name. While it's
  // on, the same item stops it (so do Esc and clicking an empty spot).
  function compareItem(s) {
    if (sameKindSpans(s.name, store.project).length < 2) return null;
    const kind = compareName(s.name);
    const on = store.sectionCompare && compareName(store.sectionCompare.name).toLowerCase() === kind.toLowerCase();
    if (on) return { label: 'Stop Comparing', onClick: stopComparing };
    return {
      label: `Compare With Other ${pluralName(kind)}`,
      title: `Show differences between ${pluralName(kind).toLowerCase()}`,
      onClick: () => {
        const result = compareSections(s.name, store.project);
        store.sectionCompare = { name: s.name };
        store.emit('compare');
        status.show(compareSummary(result), result.ghosts.length ? 'warn' : 'ok', 8000);
      },
    };
  }

  function stopComparing() {
    if (!store.sectionCompare) return;
    store.sectionCompare = null;
    store.emit('compare');
  }

  // ---------- Right-click above the layers ----------

  function showTopMenu({ area, section: span, time, clientX, clientY }) {
    const loop = sections.getLoop();
    // A section: only that section's things.
    if (span) {
      const s = span.section;
      const n = sections.countHitsIn(span.start, span.end);
      showContextMenu(clientX, clientY, [
        { label: 'Rename…', onClick: () => nameSection({ section: s, clientX, clientY }) },
        {
          swatches: SECTION_COLORS.map((c) => ({ color: c.value, title: c.name, selected: c.value === s.color })),
          onPick: (color) => sections.updateSection(s.id, { color }, 'Section color'),
        },
        'sep',
        { label: 'Loop This Section', onClick: () => startLoop(span.start, span.end) },
        {
          label: 'Select Its Time',
          title: 'Set the time selection to this section',
          onClick: () => timeRanges.setRange({ start: span.start, end: span.end }),
        },
        timeRanges.hasRanges() && {
          label: 'Add Its Time to the Selection',
          title: 'Add this section to the time selection',
          onClick: () => timeRanges.setRange({ start: span.start, end: span.end }, { add: true }),
        },
        n > 0 && {
          label: 'Select Hits',
          title: 'Select hits in this section',
          onClick: () => {
            const k = sections.selectHitsIn(span.start, span.end);
            status.show(`Selected ${plural(k, 'hit')} in ${s.name}`, 'info', 2500);
          },
        },
        n > 0 && {
          label: 'Copy to Section',
          title: 'Copy hits to other sections',
          submenu: copyItems(span),
        },
        compareItem(s),
        'sep',
        n > 0 && {
          label: 'Delete Hits',
          title: 'Delete hits in this section',
          onClick: () => {
            const k = sections.deleteHitsIn(span.start, span.end);
            status.show(`Deleted ${plural(k, 'hit')} in ${s.name}`, 'info', 2500);
          },
        },
        {
          label: 'Remove Label',
          title: 'Remove the section. Hits are kept.',
          onClick: () => sections.deleteSection(s.id),
        },
      ]);
      return;
    }
    // The ruler, the song's waveform or an empty part of the strip: sections, the loop,
    // the time selection. (Adding a section at the playhead: only on the strip and ruler.)
    const strip = area === 'sections';
    const locked = Boolean(store.project.settings.sectionsLocked);
    const at = sections.snapEdge(engine.position);
    showContextMenu(clientX, clientY, [
      strip && { label: 'Add Section Here…', onClick: () => nameSection({ time, clientX, clientY }) },
      (strip || area === 'ruler') && { label: 'Add Section at Playhead…', onClick: () => nameSection({ time: engine.position, clientX, clientY }) },
      'sep',
      { label: 'Loop Start at Playhead', shortcut: 'I', onClick: () => setLoopEdge('start', at) },
      { label: 'Loop End at Playhead', shortcut: 'O', onClick: () => setLoopEdge('end', at) },
      { label: loop.on ? 'Loop Off' : 'Loop On', disabled: !loop.on && !sections.hasLoopRange() && !store.project.clicks.length && !engine.hasAudio, onClick: () => toggleLoop() },
      sections.hasLoopRange() && { label: 'Clear Loop', onClick: () => sections.setLoop({ on: false, start: 0, end: 0 }) },
      'sep',
      timeRanges.hasRanges() && { label: 'Clear Time Selection', shortcut: 'Esc', onClick: () => timeRanges.clearRanges() },
      strip && {
        label: locked ? 'Unlock Sections' : 'Lock Sections',
        title: locked ? 'Allow sections to be moved' : 'Prevent sections from being moved',
        onClick: () => timeline.toggleSectionsLock(),
      },
    ]);
  }

  // ---------- Right-click inside the time selection ----------

  // The stretch under the mouse, or null if `time` isn't inside the time selection.
  function rangeAt(time) {
    return timeRanges.getRanges().find((r) => time >= r.start && time < r.end) || null;
  }

  function showRangeMenu({ time, clientX, clientY }) {
    const ranges = timeRanges.getRanges();
    const r = rangeAt(time) || ranges[0];
    if (!r) return false;
    const n = sections.countHitsInRanges(ranges);
    const first = ranges[0].start;
    const last = ranges[ranges.length - 1].end;
    showContextMenu(clientX, clientY, [
      { label: 'Loop Selection', title: 'Loop this range', onClick: () => startLoop(r.start, r.end) },
      {
        label: 'Select Hits',
        title: 'Select hits in the time selection',
        disabled: !n,
        onClick: () => {
          const k = sections.selectHitsInRanges(ranges);
          status.show(`Selected ${plural(k, 'hit')}`, 'info', 2500);
        },
      },
      {
        label: 'Delete Hits',
        title: 'Delete hits in the time selection',
        disabled: !n,
        onClick: () => {
          const k = sections.deleteHitsInRanges(ranges);
          status.show(`Deleted ${plural(k, 'hit')}`, 'info', 2500);
        },
      },
      'sep',
      { label: 'Zoom to Selection', onClick: () => timeline.zoomToRange(first, last) },
      { label: 'Clear Time Selection', shortcut: 'Esc', onClick: () => timeRanges.clearRanges() },
    ]);
    return true;
  }

  // ---------- The loop ----------

  function startLoop(start, end) {
    sections.setLoop({ start, end, on: true });
    const fps = store.project.settings.fps;
    status.show(`Looping ${formatTimecode(start, fps)} – ${formatTimecode(end, fps)}`, 'info', 2500);
  }

  // Set one end of the loop at time t (keeping the other end if it makes sense).
  function setLoopEdge(edge, t) {
    const has = sections.hasLoopRange();
    let { start, end } = sections.getLoop();
    if (edge === 'start') {
      start = t;
      if (!has || end <= t) {
        const d = sections.defaultLoopAt(t); // e.g. 4 bars from here
        end = d.end > t ? d.end : t + 8;
      }
    } else {
      end = t;
      if (!has || start >= t) start = Math.max(0, t - 8);
    }
    sections.setLoop({ start, end });
  }

  function toggleLoop() {
    const loop = sections.getLoop();
    if (loop.on) {
      sections.setLoop({ on: false });
      status.show('Loop off', 'info', 1500);
      return;
    }
    // No loop yet: loop the section (or the 4 bars) at the playhead.
    if (!sections.hasLoopRange()) {
      const d = sections.defaultLoopAt(engine.currentTime());
      startLoop(d.start, d.end);
      return;
    }
    sections.setLoop({ on: true });
    status.show('Loop on', 'info', 1500);
  }

  // The engine loops while settings.loop is on (applied when you let go of a loop drag).
  store.on((kind) => {
    if (!['settings', 'project'].includes(kind)) return;
    if (timeline.drag && /^loop/.test(timeline.drag.type)) return;
    const l = sections.getLoop();
    engine.setLoop(l.on && sections.hasLoopRange() ? { start: l.start, end: l.end } : null);
  });

  return { showTopMenu, showRangeMenu, rangeAt, nameSection, toggleLoop, setLoopEdge, stopComparing };
}
