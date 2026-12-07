# CTS wording guide

How every piece of on-screen text in Click Track Studio is written: menus, buttons,
tooltips, status messages, dialogs and empty states. Calibrated with the user on
2026-12-05 from real examples. Follow it for anything new.

## The rules

1. **Minimal.** Say the one thing the person needs. No explanations of how CTS works
   inside, no history, no asides in brackets.
2. **Professional and standard.** Phrase it the way pro audio / video software does
   (Premiere, Resolve, Pro Tools, Ableton).
3. **No other products' names.** Never write "Premiere", "Resolve" or other programs.
   Say "XML", "export", "sequence", "track". (FFmpeg is the one exception: it's a named
   requirement the person has to install.)
4. **No coaching.** No "Ctrl+Z takes it back", "you can also…", "nothing to change
   here". Shortcuts belong in menus and tooltips, not in messages.
5. **Sentence fragments are fine.** "Snapping enabled", "No media". No trailing period on
   one-phrase messages; a period between two short sentences.

## By kind of text

| Kind | Rule | Example |
|---|---|---|
| Status after an action | The result, nothing else | `Snapping enabled` · `Imported 4 light passes` |
| Warning | The fact, then the shortest fix | `No beat markers. Load a click track or song first.` |
| Error | What failed, then what happened | `FFmpeg not found. Videos skipped.` |
| Tooltip | The name, plus at most one short line | `Max proxy size` · `Snap: hits snap to beats and other hits` |
| Empty state | Two or three words | `No media` · `No hits` |
| Question dialog | Standard dialog phrasing, short buttons | `"Show.xml" already exists. Replace it?` |
| Progress | What's happening, with "…" | `Exporting…` · `Reading Pass 1.png… (2 of 8)` |
| Menus, buttons | Title Case, verb first, "…" if it opens a window | `Export XML…` · `Add Layer` |

## Words

- **Use:** hit, layer, group, light pass, beat marker, section, snap, sequence, track,
  export, proxy, nest, placeholder, solid.
- **Avoid:** Premiere (and other products), "please", "successfully", "simply", "just",
  exclamation marks, first person ("I couldn't…").

## Before / after

| Before | After |
|---|---|
| Black Solid: Premiere's V1, under all your layers. Every export adds it, so blended layers' fades work in Premiere (nothing to change here) | Black Solid (V1). Added on export. |
| Snap on: hits snap to the beat markers and to other hits | Snapping enabled |
| Metronome on, but there are no beat markers yet (Beats & mix). | No beat markers. Load a click track or song first. |
| Imported 4 light passes (2 into empty layers, 2 new). Ctrl+Z takes them all away. | Imported 4 light passes |
| Videos need FFmpeg (a free video tool), and it wasn't found on this computer. Importing just the pictures. | FFmpeg not found. Videos skipped. |
| Max proxy size: a Medium or High proxy (preview copy of a video) that would be bigger than this isn't made… | Max proxy size |
| Click the picture icon on a layer's name to pick its light pass, or right-click it → Use placeholder… | No media |
| Replace Show.xml? An export with this name is already in… If it's open in Premiere, close it there… | "Show.xml" already exists. Replace it? |
