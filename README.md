# Click Track Studio

Place lighting hits in time with a song, preview them, and export them as an XML
sequence (FCP 7 XML) to import into your editing software.

For how the code is organized, see [DEVELOPER.md](DEVELOPER.md). For the rules behind
the app's text, see [WORDING.md](WORDING.md).

## Install

Download **Click-Track-Studio-Setup-….exe** from the
[Releases page](https://github.com/curtskelton/click-track-studio/releases/latest) and
run it. It installs for your Windows account only (no admin needed) and adds Start menu
and desktop shortcuts. Windows may warn that the app is from an unknown publisher: click
**More info → Run anyway**.

**Updates**: the app checks for a newer version when it starts and every few hours. A
new version downloads in the background; when it's ready, **Restart to Update** shows in
the status bar (or it installs the next time you quit). **View → Check for Updates…**
checks right away. Your projects and settings stay as they are.

Uninstall from Windows Settings → Apps.

### From the code

From a terminal in this folder (needs [Node.js](https://nodejs.org)):

```powershell
npm install
```

```powershell
npm start
```

This version doesn't update itself. Making a release: see DEVELOPER.md → Releases.

### Credits

The installed app includes [FFmpeg](https://ffmpeg.org) (GPL v3; the Windows build from
[gyan.dev](https://www.gyan.dev/ffmpeg/builds/), whose page links its source). Its
license is in the app's `resources\bin` folder.

The start screen shows the logo, **New Project** (frame rate, size, number of layers)
on the left and your **Recent Projects** on the right, with **Open Project…** (and
**Recover Autosave** when there is one) under the list. Enter opens the highlighted
project. Esc or a click outside the box starts a new project with the settings shown.
**File → New Project** shows only the New Project part. **Take the Tour**, under the
app's name, starts the tour.

`.cts` project files open in Click Track Studio when double-clicked. The app sets this
up on its own each time it starts.

**FFmpeg** (the free video tool behind light pass videos and Export Video) comes with
the installed app. The folder version uses `bin\ffmpeg.exe` (get it with
`node tools/get-ffmpeg.js`) or one already on the computer. Without any, videos are
skipped and the app says so.

## Tour

A short slideshow of the app (13 slides), presented by Fin, the app's mascot: the green
triangle from the logo as a chunky 3D wedge, like a piece of cheese, with an
old-fashioned emoticon for a face (":)", ":O", ";)"…, turned upright). He says his piece
in green text under each slide, sways from side to side, looks toward the mouse, and
fidgets now and then. The tour isn't interactive: it shows the app and explains. First
the goal (not the final render: an XML for your NLE), the layout and hits; then one
slide per trick: + Add (with time selection), placeholders, temp effects, labels (song
sections),
Continue Pattern, groups and blend modes, pro tips (Q, W, A, F), Export XML.

Open it from the start screen (**Take the Tour**) or **View → Tour…**. Next / Back, the
dots, ← → Space, Home / End; Esc or ✕ closes it. Click Fin and he hops (don't click him too much).

## Quick start

1. **New Project**: match the frame rate and size of the sequence you'll edit in.
2. **Project → Audio → Song**: load the song (or drop it on the panel). Beat markers
   are made from its tempo. A click track is optional.
3. **Import Layers…** (Ctrl+I) in **Project → Sequence**: pick your light pass pictures
   or videos. Each file becomes a layer.
4. Add hits: double-click a lane, hold **Q** and click (snaps to the nearest beat
   marker), or use **+ Add** above the timeline.
5. **File → Save** (Ctrl+S).
6. **Project → Export → Export XML** (Ctrl+M), then import the `.xml` into your editing
   software.

## Layout

```
┌───────────┬─────────────────────────┐
│  Project  │         Viewer          │
├───────────┴─────────────────────────┤
│              Timeline               │
└─────────────────────────────────────┘
```

Drag the gaps to resize. Double-click a gap, or **View → Reset Panel Layout**, to reset.
**`** (left of 1) makes the panel under the mouse fill the window; press again to return.

### Project panel

Click a section title to fold it. A new project starts with only Sequence open.

| Section | Contents |
|---|---|
| **Sequence** | Frame rate, size, **Bottom layer** (V2 by default; V1 is the black solid). **Import Layers…**, **Find Newer Versions…**. **Proxies** (max proxy size, status of each video). |
| **Audio** | Song, Sides, Click, Stems. |
| **Beats & mix** | Marker source (click track or song tempo), tempo, bars, bar 1, click detection, song / click / metronome volume. |
| **Hit** | Length and fades for new hits, or for the selected hits. Presets. |
| **Export** | **XML**: Export To, options, **Export XML** (Ctrl+M). **Video**: Size, Part, Include audio, **Export Video…** (Ctrl+Shift+M). |

### Viewer

Shows the edit as it will look after export.

- **100% / 50% / 25% / 10%**: preview resolution.
- **High / Medium / Low / Still**: which proxy videos play from. Still shows each
  video's first frame at full size (lightest).
- **☀ Exposure**: preview only. Once changed, the ☀ turns into a reset arrow; click it (or double-click the slider) to go back to 0.
- **fps** (title bar): green while every frame is shown, red when frames are dropped,
  **0 fps** when playback has stalled. Audio keeps its own clock, so hits stay in time.
- Hold **Ctrl** and point at a layer name to see only that layer.

### Timeline

The top bar: mute all and volume, go to start, play, timecode, **Loop**, **Metronome**,
**Snap**, **Marker spacing**, **Speed**, **+ Add**, and on the right **Zoom to fit** (\).

Audio rows (green) sit at the top: sections, beats, song, stems. The Frames ruler and the
layers (orange) are below.

The status bar shows `hits · selected · tracks`. **Tracks** is how many video tracks the
export will have (a group counts as one).

## Menus

| Menu | Items |
|---|---|
| **File** | New Project, Open Project…, Open Recent, Save, Save As…, Increment and Save, Tag Version and Increment…, Recover Autosave…, Exit |
| **Edit** | Undo, Redo, Copy / Cut / Paste / Duplicate Hits, Delete Selected Hits, Select All Hits, Deselect All |
| **View** | Beat Lines, Rectified Waveforms, Slips, Late Hits, Audio Scrubbing (checked when on), Reset Panel Layout, Diagnostics Log…, Hardware Acceleration, Keyboard Shortcuts…, Tour…, Check for Updates… |

Everything else is on the panels, the timeline buttons and right-click menus.

## Number boxes

Drag left / right to change (Shift: faster, Alt: finer). Click to type; Enter keeps
it, Esc cancels.

## Audio

- **Song**: click to replace, ✕ to remove.
- **Sides** (stereo files): set each side to **Music**, **Click** or **Off**. ⇄ swaps.
  The app guesses on load (empty, click and timecode sides are detected).
- **Click**: an optional separate click track. With a click, there's one beat marker
  per click.
- **Stems**: optional parts of the song (drums, bass…). Each gets volume, **M**ute,
  **S**olo (Ctrl+click: solo only this one) and a waveform row. Right-click a stem row to
  rename or reorder; or drag its name.

**View → Rectified Waveforms** shows only the top half, standing on the bottom of each row.

## Beats

**Beats & mix** chooses where markers come from:

- **Click track**: one marker per detected click. Adjust **Threshold** / **Min gap**
  and **Redetect Clicks** if clicks are missed or doubled.
- **Song tempo**: even markers from a BPM. **Detect Tempo**, **½**, **2×**. If markers
  run early or late, put the playhead on a clear beat and click **Align to Playhead**.

**Bars** sets the time signature. **Bar 1** sets the first downbeat (**Playhead** uses
the beat nearest the playhead).

**Marker spacing** (top bar): 1 = every beat, 1/2 … 1/8 = between beats, 2/1 … 8/1 =
every Nth beat.

**Snap** (on by default): hits snap to beat markers and to hit edges on other layers (a
white line shows the match). Hold **Shift** while dragging to place freely. A beat
marker glows when a dragged hit sits on that beat's frame.

**View → Beat Lines** draws beats through the layers.

The Beats row shows less as you zoom out: in-between markers once they're 10 px apart,
beats once they're 7 px apart. Further out, only bar lines show, thinned to every 2nd,
4th… bar so they stay 14 px apart.

### Slips

A slip is a beat whose drum hit lands in a different frame from its marker. Right-click
the Beats row:

- **Find Slips**: moves markers onto the drum hits. Moved markers are green, the old
  position is a faint white line.
- **Slip Settings…**: source (a drum stem works best), sensitivity, max move, smallest
  slip, and whether hits move with their beats. **Apply** (one undo).
- **Hide Slips / Show Slips** (also **View → Slips**): display only.
- **Reset Slips**: back to the tempo grid. Hits stay put.

Slips reset when the beats underneath change.

### Late hits

**View → Late Hits** marks hits that start after their beat (an orange line and ▼).
Select them and press **A** to snap them back. Hits always land on the frame a beat
falls in, so on time or slightly early, never late.

## Listening

- **Mute all** (speaker, far left) and the volume slider next to it.
- **Audio Scrubbing** (View menu): stepping frames plays that frame's audio.
- **M** on the Song / Click rows mutes them.
- **Speed**: 75 / 50 / 25%.
- **Metronome**: a tick on every marker, accented on bar 1.
- **Loop**: Shift+drag in the ruler, **I / O**, or right-click a section → **Loop This
  Section**. With no loop set, the button loops the current section.
- **Time selection**: right-drag across the top rows (Ctrl+right-drag adds more).
  **+ Add** tools fill only the selection. Esc or a click in an empty lane clears it.
  Right-click inside it: **Loop Selection**, **Select Hits**, **Delete Hits**, **Zoom to
  Selection**, **Clear Time Selection**.

## Song sections

The strip at the top of the timeline.

- Double-click to add (Intro, Verse, Chorus… or **Custom Name…**). Numbering is
  automatic (Chorus 1, Chorus 2).
- Drag ends to resize, the middle to move, Alt+drag to copy.
- Click to jump there. Double-click to rename.
- The padlock (or **Lock Sections**) prevents accidental edits.
- Right-click: **Rename…**, colors, **Loop This Section**, **Select Its Time**,
  **Select Hits**, **Copy to Section**, **Delete Hits**, **Remove Label**,
  **Compare With Other Choruses** (marks missing or different hits; majority wins;
  **Stop Comparing** or Esc ends it).
- Sections export as sequence markers.

## Hits

### Hit section

With nothing selected it shows the **Next Hit**: the look every new hit gets. New
projects start at 10 frames with a 10-frame fade out. With hits selected, changes apply
to all of them ("mixed" means they differ).

- **Length**, **Fade in**, **Fade out** and each fade's shape: Cross Dissolve
  (straight), Bright Curve, Dark Curve, Smooth, Flicker, Steps.
- **Use for New Hits**: makes the selected hit the next hit.
- **+ Save Preset**: saves the current look. Click a preset to use it; double-click to
  rename; right-click to update or delete. Presets are saved with the project.

### Editing

- Hits on one layer never overlap. A later hit cuts the earlier one short, which still
  fades out in time. A new hit on the same frame replaces the old one.
- Drag to move (up / down changes layer). Ctrl while dragging locks the direction.
  Alt+drag copies.
- Drag an edge to change length. Drag the **◢ / ◣** handles to change fades; drag the ▼
  under a ◢◣ peak to slide it.
- Right-click → **Fade In / Fade Out** for shapes, or **No Fade**.
- Everything lands on whole frames. Between frames, the earlier frame wins.

### Selected hits

| Key | Action |
|---|---|
| W | **Razor at Playhead**: cut selected hits at the playhead |
| A | **Snap to Markers** |
| D | **Disable** / **Enable** (exports as disabled clips) |
| F | **Remove Gaps**: each hit ends where the next selected hit on its layer starts |
| Ctrl+D | Duplicate after the selection, on the next whole beat |
| Ctrl+L | **Link** into crossfades (again: **Unlink**) |
| Alt+← / → | Nudge one frame (Shift: 5) |
| Ctrl+C / X / V | Copy / cut / paste. Ctrl+V repeats the pattern on the next beat |
| Ctrl+Alt+C / V | Copy / paste effects |

Right-click also has **Reverse**, **Shuffle**, **Continue Pattern…**, **Copy to
Section**, **Clip Effects…**, **Volume Trigger…** and **Save Look as Preset**.

**Linked hits** crossfade wherever they overlap, always adding up to 100%. Moving either
hit updates the crossfade. A hit in the middle of a chain offers **Unlink** or **Unlink
and Break the Chain**.

**Continue Pattern…** repeats the selected hits forward or backward: set **Repeat** (or
**Fill to** section / selection / song end), **Every**, and **Same Layers** or **Carry On
Up / Down**.

### + Add

| Item | Adds |
|---|---|
| **Constant Beat** | A steady run: spacing, start / end, hit look, pattern (This Layer Only, Chase Up / Down, Ping-Pong, Random) |
| **Strobe** | Fast flashes: one every N frames (2 = on, off, on…), each **Flash** frames long, no fades. Same box as Constant Beat: start / end, pattern, replace |
| **Drum Fill** | Short hits where sounds start in a stem or the song, on random layers |
| **Guitar Solo** | Longer, overlapping hits where sounds start |
| **Volume Trigger** | One long hit whose brightness follows the loudness of the song or a stem. Exports as opacity keyframes |
| **Full Length Hit** | One hit for the whole song (a base look or background) |

Each opens a floating box with a live green preview. Drag it by its title. Select layer
names first to choose which layers it uses. A time selection limits where hits go.

The boxes show the main settings; the rest are under **More** (folded to start, and it
stays the way you leave it). While folded, any that are on show beside it (e.g.
"More · Replace"). Under More: **Time selection only** and **Replace existing hits**
(Constant Beat, Strobe); **Sounds**, **Min gap**, **Snap to beat markers** and **Replace
existing hits** (Drum Fill, Guitar Solo). The range is one row, **From [frame] to
[frame]**, and the small playhead buttons set either end to the playhead. Drum Fill /
Guitar Solo show it only for **Where → Custom**. The footer shows the count, with the
timecodes under it.

## Layers

Each layer name shows: color bar, light box (glows as the layer lights up), name,
picture icon, **Lighten ▾** (blend mode), eye, **S**, **fx**, lock, and the **L number**
(its video track; drag it to reorder).

- **Picture icon**: click to pick a picture or video, or drop a file on the name. The
  layer takes the file's name. Grey = empty, green = set, red = missing, dashed =
  placeholder. Right-click: **Video Settings…**, **Import…**, **Solid Color…**,
  **Placeholder**, **Remove**.
- **Blend modes**: Lighten (default), Screen, Add, Normal. Exported on every clip.
- **Eye / S / lock**: hide, solo, lock. Press one and drag across others to set them
  the same. Hidden and unsoloed layers export with their tracks off.
- **Opacity** (right-click the name): 100% to 10%.
- **Un-synced layers** (**Add Un-synced Layer**, or **Convert to Un-synced Layer**):
  each hit plays the nest from its first frame. Shown as dark hits with a film strip.
- **Solid Color**: a flat color layer. Exports as a color matte.
- **Groups**: select layers → **New Group** (Ctrl+G). Fold with ▾. A group has its own
  blend mode and exports as one nest.
- Ctrl+wheel over the names changes lane height.

### Importing layers

**Import Layers…** (Ctrl+I), or drop several files on the layer names. Empty layers fill
first, then new layers are added on top, in name order (Pass 2 before Pass 10). Other
file types are skipped. Videos with a different frame rate are listed first.

**Find Newer Versions…** looks in each layer's folder for a higher version number
(`Wash_v01` → `Wash_v03`) and lets you pick which to use. Hits and settings stay.

### Light pass videos

Most video types work (ProRes, H.264, HEVC…). FFmpeg makes **proxies** for playback:

| Proxy | Size |
|---|---|
| Still | First frame, full size (made first) |
| Low | 10% |
| Medium | 25% |
| High | 50% (max 3840 wide) |

- The film strip turns orange while proxies are made, then green.
- Proxies have no transparency. Export always uses the original.
- **Max proxy size** (Sequence → Proxies, 1 GB by default) skips larger Medium / High
  proxies.
- Proxies are stored in a `CTS Proxies` folder next to the project.
- **Video Settings…**: **Loop** (on by default), **Start at frame**, details,
  **Remake Proxies**, **Delete Proxies**. Works on several selected layers at once.
- A video plays at 100% size, centered. A frame rate that differs from the project is
  shown in red; the Viewer shows the same frames the export will.

### Effects

Preview-only color adjustments: Temperature, Tint, Exposure, Contrast, Saturation, Hue,
Recolor. Nothing is baked into your media.

- **fx** on a layer: click to toggle, right-click to edit.
- **Clip Effects…** (right-click a hit): effects on single hits, on top of the layer's.
- On export, each layer with effects gets a **CTS look** marker inside its nest listing
  what to add (Lumetri Color, ProcAmp, Tint) with the values. Hits sharing clip effects share one look nest (**05 Look Nests**).

## Export XML

In **Project → Export → XML**. The options are saved with the project as you change
them; **Export XML** (Ctrl+M) exports straight away. It asks before replacing an earlier
export.

| Option | Default | |
|---|---|---|
| **Duplicate Media to Export Folder** | Off | Copies pictures into the export so it can be moved |
| **Nest Each Layer** | On | Each layer is a nest; every hit is a copy of it. Off: hits use the picture directly (lighter to play) |
| **Include Stems** | Off | Stems on muted audio tracks |

**Export To** is next to the saved project unless you **Browse…** elsewhere (not saved
yet: it asks where). The export is a folder:

```
Name/
  Name.xml
  Name media/     placeholders, resized copies, song side as WAV
```

After importing, the project has one bin with the sequence and:

| Bin | Contents |
|---|---|
| 00 Group Nests | One nest per group (only with groups) |
| 01 Layer Nests | One nest per layer, `L02 Name` |
| 02 Audio | The song |
| 03 Temp Art | Pictures and placeholders |
| 04 Solids | Black solid and Solid Color layers |
| 05 Look Nests | Clip effect looks (only when used) |

- **Use a sequence at the project's frame rate.** 29.97 and 30 drift apart over a song.
- Layer nests run the full song in sync: a hit at 1:23 shows the nest at 1:23. Replace
  the picture inside a nest and every hit on that track changes. Un-synced layers play
  from the start instead.
- Group nests appear on the main sequence only where their layers have hits.
- **V1** is a black solid under everything; blended nests get one too, so fades show
  correctly.
- Fades and volume triggers are opacity keyframes. Layer opacity is set once inside the
  nest.
- Sections are sequence markers. Disabled hits are disabled clips.

**Updating after edits:** put your own effects inside the nests or on adjustment layers,
never on single hit clips. Use the exported sequence as one clip in your main edit.
After a new export, swap it in with **Replace With Clip**.

## Export Video

In **Project → Export → Video**: an H.264 `.mp4` of the Viewer, with the song.
**Export Video…** (Ctrl+Shift+M) asks where to save it, then exports.

- **Size**: full or smaller.
- **Part**: whole song, time selection, loop, or one section. Follows the time selection
  until you pick one.
- **Include audio**: the song's music only.

Videos use their High proxy. Hidden layers are left out; solo applies.

## Projects

- `.cts` files are JSON with full paths to your media. Keep media next to the project
  if you move it. Older `.clicktrack` files still open.
- **Autosave** every 10 s with unsaved changes. **File → Recover Autosave…**.
- **Increment and Save** (Ctrl+Alt+S): `Song_V03` → `Song_V04`. Never overwrites.
- **Tag Version and Increment…** (Ctrl+Shift+Alt+S): tags the version you're leaving
  (`Song_V03_good-chorus`), then continues in `Song_V04`.
- **View → Diagnostics Log…** records crashes and freezes (kept on this computer). **View
  → Hardware Acceleration** turns the graphics card off for testing (takes effect after
  restart).

## Keyboard

| Key | Action |
|---|---|
| Space | Play / pause |
| J · K · L | Reverse · stop · forward (press again for 2×) |
| ← / → (Shift: 5) | Step one frame |
| ↑ / ↓ (Shift: bars) | Previous / next beat |
| I · O · Shift+I · Shift+O | Loop in · out · go to in · go to out |
| Q + click | Add a hit on the nearest beat marker |
| Double-click a lane | Add a hit |
| Delete | Delete selected hits |
| Ctrl+A · Ctrl+Shift+A / Esc | Select all · deselect |
| Ctrl+G | New group from selected layers |
| Ctrl+I | Import Layers… |
| Ctrl+M · Ctrl+Shift+M | Export XML · Export Video… |
| Ctrl+S · Ctrl+Alt+S | Save · Increment and Save |
| Ctrl+Z · Ctrl+Shift+Z / Ctrl+Y | Undo · redo |
| Wheel · Shift+wheel · Ctrl+wheel | Scroll time · scroll lanes · zoom |
| Middle-drag | Pan |
| ` | Maximize panel under the mouse |

Selected-hit keys (W, A, D, F, Ctrl+D, Ctrl+L…) are listed under Hits.

**View → Keyboard Shortcuts…** (Ctrl+Alt+K) shows every shortcut on a drawn keyboard and
mouse (read only). Type a feature (loop, razor, time selection…) and the keys that do it
light up, with the full list below. Click Ctrl, Shift or Alt to see their shortcuts, or point
at a key or mouse button for everything it does. On / off
switches have no keys on purpose; they're in the View menu and on the timeline.
