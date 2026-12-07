// versionName.js — The naming behind "Increment and Save" (Ctrl+Alt+S) and "Tag This
// Version and Increment" (Ctrl+Shift+Alt+S), like Blender and After Effects.
//
// Increment (nextVersion):
//   Song_V03              → Song_V04
//   Song_V03_good-chorus  → Song_V04            (a tag describes one version, so it's dropped)
//   Song v7 / Song-v7     → Song v8 / Song-v8   (your own style is kept: V or v, space,
//                                               _ or -, and how many digits: V09 → V10)
//   Song (no number)      → Song_V02            (the file you have counts as version 1)
//
// Tag (taggedVersion): the version you're LEAVING gets the tag, since by then you know what
// it's good for. Then you carry on in the next number, untagged:
//   Song_V03 + "good-chorus"  → Song_V03_good-chorus, then on to Song_V04
//   Song_V03_drop + "big-drop" → Song_V03_big-drop    (a new tag replaces the old one)
//   Song + "first-pass"       → Song_V01_first-pass   (no number yet: it's version 1)
//
// It never overwrites: the new number is one more than the HIGHEST version of that song
// already in the folder (tagged or not), so going back to V02 and incrementing from there
// gives the next free number (say V06), not V03 again.
//
// This file has no browser-specific code, so it can be tested on its own with Node.

// Song_V03_good-chorus → { stem: 'Song', sep: '_', v: 'V', number: 3, digits: 2, tag: 'good-chorus' }
// A name with no version number → number 0 (so the next one is version 2, see nextVersion).
export function parseVersion(name) {
  // Look at every "v + digits" in the name, left to right, and take the first one that is
  // really a version: followed by nothing or by "_tag", and (for a lowercase v) after a
  // space, _ or - so a word like "Mov3" isn't mistaken for version 3. "SongV03" is fine.
  for (const m of name.matchAll(/([ _-]?)([vV])(\d+)/g)) {
    const stem = name.slice(0, m.index);
    const after = name.slice(m.index + m[0].length);
    if (after !== '' && !/^_./.test(after)) continue;
    if (m[2] === 'v' && m[1] === '' && stem !== '') continue;
    return { stem, sep: m[1], v: m[2], number: Number(m[3]), digits: m[3].length, tag: after.slice(1) };
  }
  return { stem: name, sep: '_', v: 'V', number: 0, digits: 2, tag: '' };
}

// Characters Windows doesn't allow in a file name become "-". Spaces stay as you typed them.
export function cleanTag(tag) {
  return String(tag).replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim().replace(/[. ]+$/, '');
}

// The next version's name (without ".cts").
//   current  – the open project's name, e.g. "Song_V03"
//   existing – names of the other projects in the same folder (without extension)
//   tag      – optional, e.g. "good-chorus"
// The current version's name with a tag (same number). Returns { prefix, name }:
// prefix is the part before the tag ("Song_V03"), shown left of where you type it.
export function taggedVersion(current, tag = '') {
  const cur = parseVersion(current);
  const prefix = `${cur.stem}${cur.sep}${cur.v}${String(Math.max(cur.number, 1)).padStart(cur.digits, '0')}`;
  const t = cleanTag(tag);
  return { prefix, name: `${prefix}${t ? `_${t}` : ''}` };
}

export function nextVersion(current, existing = [], tag = '') {
  const cur = parseVersion(current);
  const same = (p) => p.stem.toLowerCase() === cur.stem.toLowerCase() && p.number > 0;
  let highest = Math.max(cur.number, 1); // an unnumbered file counts as version 1
  for (const name of existing) {
    const p = parseVersion(name);
    if (same(p)) highest = Math.max(highest, p.number);
  }
  const number = String(highest + 1).padStart(cur.digits, '0');
  const t = cleanTag(tag);
  return {
    // "Song_V04_" — the part before the tag, shown to the left of where you type it
    prefix: `${cur.stem}${cur.sep}${cur.v}${number}`,
    name: `${cur.stem}${cur.sep}${cur.v}${number}${t ? `_${t}` : ''}`,
  };
}
