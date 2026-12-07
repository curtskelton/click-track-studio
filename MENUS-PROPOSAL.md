# Click Track Studio 1.2 — Menu tidy-up (proposal)

> **Decided and built (2026-11-18).** Your answers: Title Case everywhere; no counts at
> all; "Override current hits" and a plain **Add** button everywhere; groups say "Move
> Up" and have no Opacity; the hit menu keeps just Copy and Paste (no Cut / Delete); the
> menu bar is only files, the standard edit commands, playback and on / off switches (the
> hit tools left it). No submenus just to group commands: every command shows as soon as
> the menu opens (a submenu only for picking a value: a fade shape, an opacity, a section,
> how many layers). My calls on the rest: items that can't apply are hidden, Move Up /
> Down stay, shortcuts show in grey. Constant Beat and Continue Pattern keep their own
> start / end controls (they're built around the playhead and the selected hits), while
> Drum Fill and Volume Trigger now share one Where list.

I went through every right-click menu, the menu bar, the + Add menu and the four tool
windows (Constant Beat, Continue Pattern, Drum Fill / Guitar Solo, Volume Trigger).
Nothing here is built yet. We'll agree first, like the shortcut sheet.

**How to answer:** reply with numbers, for example *"1 yes, 7 no, 15 hide them, B Title
Case"*. Anything you don't mention, I'll take as a yes.

- **Part 1 (1–13)**: places where one menu or window does something differently from the others.
- **Part 2 (14–21)**: shorter, tidier layouts for the busiest menus.
- **Part 3 (A–D)**: questions.

(Already fixed, no need to answer: a tooltip and the README still mentioned layer keys,
and the README listed hide / solo / lock in the layer menu, which isn't there.)

---

## Part 1 — Things that don't match

| # | What's different now | Proposal |
|---|---|---|
| **1** | **Capital letters.** The menu bar and + Add use Title Case ("Constant Beat"); right-click menus and window titles use sentence case ("Add hit here", "Constant beat"). | One style for every menu item and window title (see question A). Tooltips and messages stay normal sentences. |
| **2** | **Counts are written 6 ways:** "Razor here (3 selected hits)", "Disable (3 hits)", "Copy 3 selected hits", "Snap 3 selected hits to markers", "Add solids (3 layers)", "Convert 3 to synced layers". | No counts on hits and layers: you can already see what's selected. Keep a count only where you can't see it, like a section's hits: "Select Hits (12)". |
| **3** | **Wordy labels:** "Copy this hit", "Select all hits on this layer", "Snap this hit to markers". | Short verbs: "Copy", "Select Hits", "Snap to Markers". The tooltip still explains. |
| **4** | **Copying to other sections works two ways.** On a hit it's a submenu (Copy to section ▸). On a section it's "Copy its hits to…", which opens a second menu. | Both become a **Copy to Section ▸** submenu with the same list. |
| **5** | **Right-clicking a section also shows the loop items** (loop start / end at playhead, loop on / off, clear loop), so the section menu runs to about 15 lines. | A section's menu is only about that section. The loop items stay on the ruler and empty strip (see 20). |
| **6** | **"Override current hits"** (Constant Beat, Continue Pattern, Drum Fill) vs **"Replace the hits already there"** (Volume Trigger), for the same idea. | One wording everywhere: **"Replace hits already there"** (plainer than "override"). |
| **7** | **Picking where hits go: four tools, three ways.** Drum Fill and Volume Trigger have a *Where* dropdown. Constant Beat has start / end frames plus an "Only in the time selection" box. Continue Pattern has Section end / Selection end / Song end buttons. Volume Trigger's dropdown has no "The loop". | The same **Where** dropdown in all four: Time selection · each section · The loop · Whole song · From / To. (From / To shows the frame boxes.) |
| **8** | **The button says "Add"** in Volume Trigger but **"Add hits"** in the other three. | **"Add Hits"** everywhere. |
| **9** | **Reset:** Drum Fill always shows it, Constant Beat only sometimes, Volume Trigger never. | Every tool window has Reset in the same spot, shown only once you've changed something. |
| **10** | **Group menu vs layer menu name the same things differently:** "Move group up" vs "Move up", "Select all its hits" vs "Select all hits on this layer", "Add a layer to it" vs "Add layer". The group menu also has no Opacity. | Same names, same order. Groups get Opacity too. |
| **11** | **Right-click menus don't show shortcuts.** Only a few tooltips mention one, like "(Ctrl+K)". | Show the key in grey at the right of each item, like Premiere and the menu bar. (This fits well once the shortcut sheet is agreed.) |
| **12** | **The menu bar is missing things** you can do elsewhere: Disable / Enable, Razor, Remove Gaps, Shuffle, Continue Pattern, Sync Guides, Go to End. And "Add Song Section at Playhead" sits in **View**. | Add them (see question D for where). Move Add Song Section out of View. |
| **13** | **The hit menu has Copy and Paste, but no Cut or Delete.** Premiere's clip menu has all of them. | One block: **Cut · Copy · Paste Here · Delete**. |

---

## Part 2 — Tidier menus

`▸` = a submenu. Items in *italics* only appear when they apply.

**14. Hits** (today: up to 17 lines → 14)
```
Razor Here
Disable                    (Enable when they're all off)
──────────
Fade In            ▸
Fade Out           ▸
──────────
Cut
Copy
Paste Here
Delete
──────────
Copy to Section    ▸
Continue Pattern…
Arrange            ▸   Reverse Across Layers · Shuffle Across Layers · Remove Gaps · Snap to Markers
Link               (Unlink when they're linked)
  Unlink and Break the Chain    (only when it can)
Volume Trigger…
──────────
Save Look as Preset
```

**15. Items that need two or more hits** (Reverse, Shuffle, Remove Gaps, Link) are greyed
out today when only one hit is selected. Hide them instead? (Question B.)

**16. A layer's name** (today: 22 lines → 13)
```
Rename
Color              ▸
Blend Mode         ▸
Opacity            ▸
──────────
Light Pass         ▸   Choose Picture or Video… · Use Placeholder · Remove · Video Settings…
Effects…
  Remove Effects   (only when it has some)
──────────
Add Solid
Select Hits
──────────
Group              ▸   New Group · Move to Group ▸ · Take Out of Group
──────────
Add Layer          ▸   1 Layer · 2 / 3 / 4 / 6 / 8 / 12 Layers · Un-synced Layer
Convert to Un-synced Layer    (or back to Synced)
Delete Layer
```

**17. Drop "Move Up / Move Down"** from the layer, group and stem menus: dragging the L
number (or a stem's name) already does it. (Question C.)

**18. A group's title**: the same order and names as 16, plus Open / Fold at the top and
Ungroup above Delete.

**19. A song section**
```
Rename…
(the color swatches)
──────────
Loop This Section
Select Its Time
  Add Its Time to the Selection    (only when there's a time selection)
Select Hits (12)
Copy to Section    ▸
──────────
Delete Hits (12)
Remove Label
```

**20. The ruler, or an empty spot in the strip**
```
Add Section Here…          (strip only)
Add Section at Playhead…
──────────
Loop Start at Playhead
Loop End at Playhead
Loop On                    (Loop Off when it's on)
  Clear Loop               (only when there's a loop)
──────────
  Clear Time Selection     (only when there is one)
Lock Sections              (strip only)
```

**21. A stem** (optional): just **Rename** and **Remove Stem**. Its own M / S buttons are
right there for mute and solo, and dragging moves it.

---

## Part 3 — Questions

- **A. Capital letters (1):** **Title Case** everywhere ("Add Hit Here", like Premiere and
  the menu bar, my pick), or **sentence case** ("Add hit here")?
- **B. Items that can't apply (15):** **hide** them (shorter menus, my pick), or **grey them
  out** (you always see they exist)?
- **C. Move Up / Move Down (17):** drop them, or keep them?
- **D. The menu bar (12):** add the missing hit tools to **Edit**, or give them their own
  **Timeline** menu (Razor, Disable, Snap, Link, Reverse, Shuffle, Remove Gaps, Continue
  Pattern, Add Song Section), with Edit keeping just Undo, Cut / Copy / Paste and Select?
  (My pick: a Timeline menu.)
