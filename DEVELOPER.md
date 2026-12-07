# Click Track Studio: code map

Electron app. The page (`src/`) uses ES modules; `main.js` is the main process.
User-facing text follows [WORDING.md](WORDING.md). Tests live in
`Documents\Click Track Studio\CTS Tests` (`sh run-suite.sh "<app folder>" full`).

**Rule:** the Viewer and Export Video must look exactly like the exported XML in the
editor, quirks included. Any change to `export/xmeml.js` needs the matching change in
`video/composite.js` / `video/frameRecipe.js`.

```
main.js              Main process: window, menus (File / Edit / View, check marks from
                     app:menuState), dialogs, file access
preload.js           The bridge: the only main-process calls the page may make
updater.js           Updates for the installed app (electron-updater, GitHub Releases);
                     off in the folder version and the tests
diagnostics.js       Diagnostics Log, crash / freeze recovery, Hardware Acceleration
fileAssociation.js   .cts / .clicktrack registration (HKCU), checked at every start
                     (skipped when CTS_APP is set, i.e. under the test suite)
videoProxies.js      FFmpeg: video info, making proxies, reading frames. findFfmpeg: bin\ffmpeg.exe
                     (folder version), resources\bin\ffmpeg.exe (installed app), else the PATH
bin/ffmpeg.exe       FFmpeg for the installer (not in Git: too big). tools/get-ffmpeg.js downloads
                     one pinned version and checks its checksum; release / dist run it
previewEncoder.js    Export Video: frames in, FFmpeg writes the .mp4
build/icon.png, .ico, icon-small.png  App and file icon, top-bar logo (drawn by tools/make-icon.js)
build/start-logo.png   The 3D logo on the start screen (drawn by tools/make-start-logo.js)
tools/make-tour-shots.js  Makes the tour's screenshots (src/tour/*.png) and their marks
                     (src/tour/shots.js): builds a demo project, poses the app for each
                     slide. Run it after changing what a screenshot should show
src/
  index.html         Layout: Project panel, Viewer, Timeline, dialogs
  styles.css         Dark theme
  app.js             Creates everything and wires it together; runCommand() runs every
                     command (buttons, keys, menus); status bar counts
  state/
    project.js       Project data shape, defaults, save format
    store.js         Current state + change events
    actions.js       Every edit: hits, layers, settings, Remove Gaps (per layer)…
    history.js       Undo / redo
    layerOrder.js    Where dragged layers / groups land
    sections.js      Song sections, copying hits between them, the loop
    sectionCompare.js Compare With Other …: missing / different hits, majority wins
    timeRanges.js    The time selection
    fittedBeats.js   Slipped beats: saved, rebuilt, reset
    lateHits.js      Hits that start after their beat
    links.js         Linked hits: crossfades from overlaps
    lanes.js         Hits per layer, layer brightness at a time
  audio/
    engine.js        Playback, speed, mutes, stems, loop, master clock (Web Audio)
    metronome.js     Metronome ticks
    stems.js         Stems: add, remove, rename, mute, solo, load
    audioFiles.js    Song and click loading, sides, moved files
    clickDetect.js   Click detection; which side is the click
    timecode.js      Detects a timecode side
    tempo.js         Tempo (BPM) and beat positions
    waveform.js      Waveform data
    volumeLevels.js  Volume trigger levels per frame
  export/
    exportPremiere.js  Project → Export → XML (options in the panel) and file writing
    xmeml.js         FCP 7 XML builder; mainTrackCount() (tracks on export, a group = 1),
                     groupSpans() (group nest clips only where the group has hits),
                     CTS look marker text
    previewExport.js Project → Export → Video (options in the panel) and frame drawing
    wav.js           WAV writer
  io/
    projectFile.js   New / Open / Save / Increment and Save / Autosave
  input/
    keyboard.js      Keyboard shortcuts
  timeline/
    timeline.js      Canvas timeline: drawing, mouse editing, layer names, groups, fade handles
    sectionStrip.js  Sections strip, loop band, time selection
    waveTiles.js     Cached waveform strips (rectified), drawn from the peaks
  ui/
    layout.js        Panel splitters (remembered); ` maximizes a panel
    projectPanel.js  Project panel: sections and their fold state (sections + subsections)
    hitsPanel.js     Project → Hit: next hit or selected hits, preview, presets
    beatsSection.js  Project → Beats & mix
    stemsList.js     Project → Audio → Stems rows
    proxyList.js     Project → Sequence → Proxies
    viewerPanel.js   Viewer: pictures, resolution, exposure, resize cache, stale frames
    fpsMeter.js      Viewer fps counter (skips stale frames; 0 fps when stalled)
    transportBar.js  Timeline top bar (+ Add menu is in app.js)
    timelineMenus.js Right-click menus: hits, layer names, groups
    sectionMenus.js  Right-click menus: sections, ruler, loop, time selection
    slipsPanel.js    Slips: find / show / hide, Slip Settings, Beats row menu
    contextMenu.js   Right-click menu widget (submenus, color rows, shortcut hints)
    effectsPopup.js  Effects / Clip Effects window
    effectsClipboard.js Copy / paste effects (layers and hits)
    constantBeatPanel.js, continuePatternPanel.js, quickFillPanel.js,
    volumeTriggerPanel.js   The floating + Add / right-click boxes
    floatPanel.js    Dragging floating boxes; their remembered "More" fold
    patternChoices.js Which layers a pattern spreads across
    hitChoice.js     The Hit menu (next hit or a preset)
    layerTools.js    Picking light passes, deleting layers
    massImport.js    Import Layers
    newerVersionsDialog.js Find Newer Versions
    videoSettings.js Video Settings window
    newProjectDialog.js, tagDialog.js, askDialog.js, progressDialog.js  Dialogs
    scrubNumbers.js  Drag-to-change number boxes
    status.js        Status bar messages
    shortcutsDialog.js View → Keyboard Shortcuts…: drawn keyboard and mouse (read only).
                     Its SHORTCUTS / MOUSE lists must match keyboard.js, main.js and timeline.js
    tour.js          The tour (start screen → Take the Tour, View → Tour…): the slideshow
    tourSlides.js    What the tour says, slide by slide
    fin.js           Fin, the mascot and the tour's guide: the logo's green triangle as a
                     3D wedge (a chunk of cheese) with an emoticon face, drawn live with WebGL
                     (a small ray tracer; the face is a texture on his front), and his moves;
                     the flat drawing and CSS moves without WebGL; finIcon()
  tour/              The tour's screenshots and shots.js (made by tools/make-tour-shots.js)
  util/
    time.js          Seconds ↔ frames ↔ timecode; frameAt (the frame a beat falls in)
    grid.js          Beat markers, spacing, bars
    snap.js          Nearest-marker search
    syncGuides.js    Snapping to other hits' edges
    beatPos.js       Time ↔ beat position
    beatFit.js       Slips: drum hit near each marker
    onsets.js        Sound onsets (Drum Fill / Guitar Solo)
    constantBeat.js  Constant Beat frames and patterns
    pattern.js       Paste repeat length (whole beats)
    continuePattern.js Continue Pattern repeats
    envelope.js      Fade shape over time; fewest keyframes for it
    fadeShapes.js    Bright Curve, Dark Curve, Smooth, Flicker, Steps
    blendModes.js    Lighten, Screen, Add, Normal; black solid rules
    colors.js        Shared palette (layers and sections)
    effects.js       Effects math (Lumetri basics, ProcAmp Hue, Tint)
    effectsRenderer.js Effects on the GPU (Viewer and Export Video)
    placeholder.js   Placeholder picture
    versionName.js   Increment and Save / tag naming
    newerVersions.js Finding newer media versions
    escape.js        HTML escaping
    path.js          Path helpers
  video/
    videoFrames.js   Which video frame shows when, loops, Start at frame
    proxies.js       Proxy status and frame loading (page side)
    frameRecipe.js   What shows at one moment (shared by Viewer and Export Video)
    composite.js     Mixes layers like the editor does, groups as nests (shared)
```

## Releases

The installer is made by **electron-builder** ("build" in package.json): a one-click,
per-user NSIS installer, `dist\Click-Track-Studio-Setup-<version>.exe`. Only the files
listed under "build" → "files" go in (plus the "dependencies" from node_modules).
Releases live on GitHub: [curtskelton/click-track-studio](https://github.com/curtskelton/click-track-studio/releases).
The installed app finds new ones through `latest.yml`, which every release carries.

To make a new release:

1. Bump `"version"` in package.json (2.0.0-beta.2 → 2.0.0-beta.3; it shows as "Beta 2.3").
   The window title, status bar and start screen follow it.
2. Run the tests (`sh run-suite.sh "<app folder>" full` in CTS Tests).
3. Commit and push (the release is tagged on what's on GitHub; the script checks).
4. `npm run release` (tools/release.js): builds the installer, then makes the GitHub
   release with the GitHub CLI and uploads the installer, its .blockmap and latest.yml.
   Needs the GitHub CLI signed in (`gh auth login`). If a run stops halfway, run it
   again: it replaces the files on the release that's already there.

`npm run dist` builds the installer into dist\ without uploading (to try it first).
Both get FFmpeg first (tools/get-ffmpeg.js → bin\), and the installer carries it in
resources\bin (package.json → build → extraResources).
Installed apps pick the release up at their next check. The installer isn't signed, so
Windows shows an "unknown publisher" warning the first time.
