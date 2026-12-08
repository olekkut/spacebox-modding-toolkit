# App UX review (shell, Mod IDE and Ship Builder)

**Scope.** This review covers the following parts of the app:

- the app shell: title bar, ribbon, workspace switcher, command search, File backstage and Preferences;
- the dock and window manager;
- the Mod IDE sections and their modals;
- the Ship Builder panels.

The 3D Design workspace (`src/ui/studio/*`, `src/ui/studio-panel.ts`, `src/studio/*`) is out of scope.

**Method.** The dev server ran with the base GameSet 0.1.5.1 loaded (`/?dev`), plus the demo ship in Ship Builder. Every Mod IDE section, sub-tab, ribbon tab and dialog was opened at 1280x800 and at 1920x1080. Each was checked for:

- whether it works and whether its state is visible;
- whether the label or tooltip is clear;
- whether the keyboard can reach it;
- console errors;
- controls that duplicate another control;
- anything cut off or off screen.

Scripted checks in the page also looked for controls without an accessible name, controls past the right edge, clipped text, and icon-only buttons without a tooltip.

**Status values.**

- **OK**: works as expected.
- **Bug**: wrong behaviour.
- **Friction**: works, but is confusing or awkward.
- **A11y**: a keyboard or screen-reader gap.

**Outcome values.**

- **Fixed**: fixed in this branch.
- **Left**: left for later; see the recommendations.
- **—**: nothing to do.

## Elements checked

| Area | Element | Status | Outcome | Note |
|---|---|---|---|---|
| Ribbon | Workspace menu (Mod IDE / 3D Design / Ship Builder) | Bug | Fixed | It stayed open on Escape and on a click outside. Both now close it, and focus returns to the tile. The tile reports `aria-expanded`. |
| Ribbon | Duplicate | Bug | Fixed | In Sounds it ran "Copy Sound Key", which also left an unhandled clipboard rejection in the console. In Texture Pack it ran "Copy to Pack". The label matcher now only accepts "Duplicate/Copy/Dup" plus at most one noun. |
| Ribbon | Raw JSON | Bug | Fixed | It was greyed out in Items, Player and Projectiles, because those panels labelled the button "[ ] Raw JSON". The labels now read "{ } Raw JSON", like the other sections. |
| Ribbon | Toggle buttons that drive panel checkboxes (View tab) | Friction | Fixed | The ribbon button did not show whether the option was on. It now mirrors the checkbox state. |
| Ribbon | Enabled state after async work (Export .sbs, Save Profile) | Bug | Fixed | These stayed disabled after the demo ship or a structure finished loading, until the next click. The ribbon now refreshes when a control in the stage changes its `disabled` state. The refresh is coalesced to one per frame. |
| Ribbon | Tabs, collapse, tab double-click | OK | — | |
| Command search | Arrow keys, Enter, click | OK | — | |
| Command search | Escape | Friction | Fixed | It closed the list but kept the typed text. It now clears the query. |
| Command search | Duplicate entries | Friction | Left | "Export .zip" and "Export Mod Pack (.zip)" both appear, as do "Export .sbs" and "Export Ship Blueprint (.sbs)". These are the ribbon and menu labels for the same command. |
| File backstage | Open, rail navigation, Escape | OK | — | |
| File backstage | Keyboard focus | A11y | Fixed | Focus stayed on the page behind the backstage. It now moves to the selected rail item, stays put when the backstage re-renders, and returns to the File button on close. |
| Preferences | Pages, search, Apply/Cancel, Escape, role=dialog | OK | — | |
| Preferences | Keyboard focus | A11y | Fixed | Focus stayed on the page behind the dialog. It now moves to the active page button and returns to the opener on close. |
| Raw JSON editor (modal) | Format, Revert, Copy, Apply, syntax status | OK | — | |
| Raw JSON editor (modal) | Escape, focus, dialog role | A11y | Fixed | It had no Escape, focus was not moved, and it had no dialog semantics. It now has `role="dialog"`, the text area takes focus, and Escape or the × button closes it. If the text was edited and not applied, it asks before discarding. The × button has a name. |
| Dock | Float, dock, collapse, drag, snap overlay | OK | — | Float and dock buttons have tooltips. |
| Dock | "…" window menu | A11y | Fixed | Escape did not close it. It now does, and focus returns to the "…" button. The first item takes focus when the menu opens. |
| Dock | Reopening a closed panel | Friction | Left | Only "Reset window layout" brings a closed panel back. |
| Dock | Snap menu items | Friction | Left | It offers the top-left and bottom-right quarters only. |
| Dock | Floating window size | Friction | Left | A floating window can extend below the bottom of the viewport. |
| Collapsible sections | `.box` headers and `.dcc-sec-hdr` headers | A11y | Fixed | They were mouse-only. They are now in the tab order with `role="button"` and `aria-expanded`, and Enter or Space toggles them. Keys typed in controls inside a header are ignored. |
| Mod IDE / Overview | Audit, counts, icon, wiki export | OK | — | |
| Mod IDE / Blocks | List, editor, 3D preview, sound fields | OK | — | |
| Mod IDE / Blocks | Long names in the list | Friction | Fixed | Names cut off by the column width (for example "Basic Aluminium Crate") had no tooltip. The row now shows the full name on hover. |
| Mod IDE / Blocks | Names longer than 20 characters | OK | — | Before merging the current `dev`, names were cut to 20 characters on import. `dev` now keeps the file's own `Name`, and it was re-checked after the merge. |
| Mod IDE / Items | Long names in the list | Friction | Fixed | Same as Blocks: the tooltip shows the name and the id. |
| Mod IDE / Player | Starting inventory table at 1280px | Bug | Fixed | The table pushed the move and remove buttons off screen. The columns now share the width, the table scrolls inside its box, and the cells wrap. |
| Mod IDE / Player, Loot, Generation, Tutorials | Icon-only buttons (move, remove) | A11y | Fixed | Arrow and × buttons had no tooltip or name. They now have one, for example "Move item up" or "Remove entry". The wording avoids the ribbon's Move and Delete labels, so the ribbon does not pick these buttons up by mistake. One exception: "Delete asteroid" in Generation is meant to be picked up by the ribbon's Delete, and that delete can be undone. |
| Mod IDE / Sounds | Copy Sound Key | Friction | Fixed | It gave no feedback, and a blocked clipboard caused an unhandled rejection. The button label now briefly reads "Copied" or "Clipboard blocked". |
| Mod IDE / Sounds | Playback, import, usages | OK | — | |
| Mod IDE / Recipes, Disassembly, Loot | Panel toolbars | Friction | Left | Each keeps its own New, Delete, Duplicate and Move buttons alongside the ribbon, which offers the same commands. |
| Mod IDE / Recipes, Disassembly, Loot, Tutorials, Ships | Panel Undo/Redo | Friction | Left | These are a second Undo/Redo next to the title-bar Undo/Redo ("Undo Last Ship Edit" in Ships). |
| Mod IDE / Ships | Labels | Friction | Left | "Thrust Burn (60s)" shows a bare number with "/ N", and the unit is unclear. "Reset to 0.1.6 Defaults" is shown even when the target version is 0.1.5.1. |
| Mod IDE / dynamic parameters | Adding a parameter | Friction | Left | There are two ways to do it: the "+ Add parameter (N)" picker with a key/value/Add row, and a separate "+ Add parameter" button. |
| Mod IDE / Projectiles, Mobs, Generation, Tutorials, Atlases | Sections at 1280px and 1920px | OK | — | No console errors and nothing off screen. |
| Mod IDE / several | Some inputs without a label (sound path fields, tutorial step hint, atlas progress Cancel) | A11y | Left | These have a visible caption that is not tied to the input. |
| Migration modal | Open, Escape, buttons | OK | — | |
| Texture painter | Escape; hex, RGB and swatches | OK | — | It has no HSL field (yardstick comparison only). |
| Item picker | Search focus, keyboard selection | OK | — | |
| Ship Builder | Cross-Section crop grid | Bug | Fixed | The grid had 3 columns while each row has 5 cells, so the Min/Max sliders and numbers wrapped out of line with their headers. It now has 5 columns. |
| Ship Builder | Hollow thickness field | A11y | Fixed | Added an accessible name. |
| Ship Builder | Structure, Sculpt & Place, View tabs; export; block list | OK | — | |
| Navigation | URL hash (`#ships`, `#mod`) | Friction | Left | The hash updates when the workspace changes, but changing the hash by hand or with Back does not switch the workspace. |

## Follow-up status

Done in the follow-up change: items 1–6 below, plus the missing snap quarters and keeping floating windows inside the viewport from item 8. For item 4, ships.json only exists from Spacebox 0.1.6, so the button now reads "Reset to Defaults" and the panel notes when the target version ignores the file. The panel-local Undo in the empty Ships state (after removing ships.json) is kept as a contextual recovery button.

Done in the second follow-up: item 7 (the shell switches workspace on `hashchange` and `popstate`, and workspace switches push a history entry, so Back, Forward and pasted links work), and the rest of item 8: property captions in the Recipes, Disassembly, Loot, Generation, Tutorials and Sounds panels are tied to their fields with `for`, the progress bar's icon-only Cancel button has a name, and the texture painter's colour picker has an H/S/L row next to Hex and RGB.

Done in a third pass (Ship Builder, file pickers, Blocks panel and leaving the page):

- **Same file twice.** Picking the same file again in a file picker did nothing, because the browser sends no change event for an unchanged value. The Ship Builder (GameSet, model, profile), Mobs, Overview and Sounds pickers now clear the value after reading it, so a file edited outside the app can be loaded again.
- **Ship Builder Target menu.** After Undo, Redo or Load Profile the Target menu still showed the old profile. It now follows the profile, and a loaded custom profile is listed as "Custom: <name>".
- **Blocks panel.** Duplicating the same block twice gave two blocks with one id, whose files overwrite each other on export, and New Block could take an existing id after a delete. Undo did not remove the new block either. New Block and Duplicate now make the id unique, and one Undo removes the block.
- **Leaving the page.** Closing or reloading with unsaved changes gave no warning. The browser now asks first, and a recovery snapshot that is waiting to be written is written as soon as the page is hidden.
- Checked and fine in the Ship Builder: export and generator limits, crop, and undo of place and erase.
- **Blocks panel order and delete.** Move Up, Move Down and Delete recorded their undo step in the selected block's own model history, so Undo neither put the order back nor brought a deleted block back. One Undo now reverts each.
- **Second copies.** Duplicating a loot table or a tutorial track always used `<id>_copy`, so a second duplicate replaced the first copy and any edits made to it. Game-mode copies shared one Key, and so one file under GameModes. Tutorial chapter and step copies, and new chapters and steps after a delete, could repeat an id. All of these now take the first free id (`<id>_copy`, `<id>_copy_2`, and so on), and a duplicated chapter's steps get new ids too. Items, projectiles, mobs and asteroids already did this.

Done in a fourth pass (ids, renames and fields that saved nothing):

- **Block ids.** The id fields in the Blocks panel and 3D Design renamed the block on every keystroke with no check, so typing another block's id gave two blocks one id. Typing through another id on the way to a longer one also moved undo histories between the two blocks. An empty or taken id is now refused: the field is outlined, its tooltip says why, and leaving it puts the id in use back. A taken id in the Raw JSON editor is reported and not applied.
- **Tutorial settings.** The Tutorial Configuration section showed only for a tutorial with no chapters, and its Id, Display Name and Description fields had no handlers. It now sits above the chapter and step inspectors. The Id field renames the tutorial and its file (a taken id is refused, and Undo renames it back), and Name and Description are saved.
- **Chapter reward.** The Completion Reward item and count in the Chapter inspector had no handlers either. They now set the chapter's first reward, and an empty item removes it.
- **Fields nothing reads.** A scan of every input, select, textarea and button with an id found no other control that nothing reads. The rest are wired through data attributes.
- **Loot table rename.** Renaming onto a taken id did nothing and said nothing. It now reports the clash and puts the real id back in the field.
- **Deleting an item.** Recipes, machine recipes, disassembly rules, loot tables, mobs, tutorials, projectiles and block drops or ingredients could be left naming an item that no longer exists, with no word from the app or the validator. Delete stays one undoable step, and the status now lists what still names the item.
- Left as is: Duplicate in the Disassembly panel points the copy at `<item>_copy`, an item that does not exist, presumably so the copy does not clash with the original rule. Whether it should open the item picker instead is a design choice.

## Recommendations (priority order)

1. **Use one Undo/Redo.** The panel-local Undo/Redo buttons in Recipes, Disassembly, Loot, Tutorials and Ships duplicate the title-bar Undo/Redo, and some of them also reset the "last saved" snapshot. Route them through the shared history and remove the panel buttons.
2. **Let the ribbon own the list commands.** Recipes, Disassembly and Loot still show their own New, Delete, Duplicate and Move buttons. Hide them the way other panels' hook controls are hidden, so each command has one place.
3. **Add "Reopen panel" to the dock.** Today a closed dock panel comes back only through Reset window layout. Add the closed panels to the "…" menu (or a View menu) using the existing dock-home logic.
4. **Make the Ships labels match the target version.** Show "Reset to <target> Defaults" for the selected game version, and give "Thrust Burn (60s)" a clear unit or a short tooltip.
5. **Merge the two add-parameter paths** in the dynamic parameters editor into one picker with a value field.
6. **Remove duplicate commands from command search.** Show one entry per command id ("Export Mod Pack (.zip)" and "Export Ship Blueprint (.sbs)").
7. **Follow the URL hash.** Switch workspace on `hashchange`, so Back and Forward and pasted links work.
8. **Small polish:**
   - tie the remaining input captions to their inputs;
   - add the two missing snap quarters (top-right and bottom-left);
   - keep floating windows inside the viewport;
   - consider an HSL field in the texture painter's colour picker.
