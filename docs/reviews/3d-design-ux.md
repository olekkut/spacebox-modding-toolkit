# 3D Design workspace: UX review

Scope: the 3D Design workspace only (`src/ui/studio/*`, `src/ui/studio-panel.ts`, `src/studio/*`).
Checked in the running app with the default keymap and the ribbon on, at several window sizes.
Comparable tile/voxel modellers and browser texture editors were used only as a yardstick.

## What was checked

- Viewport toolbar: Move / Resize / Rotate / Pivot / Paint 3D, World / Local, Snap, camera strip, nav bar.
- Gizmos: drag with the mouse, Blender-style modal G / R / S, Ctrl held during a drag.
- Camera views: Fit, Front, Top, Side, Iso, ribbon and View menu entries that click them.
- Outliner: selection, eye / lock, rename, delete, keyboard access.
- Inspector: position / size / pivot / rotation fields, px vs block units, To Grid.
- UV editor 2D, pixel painter, palette and texture slots: looked at in Split and 3D layouts.
  No blocking issues found there in this pass.

## Fixed

| Problem | Fix |
| --- | --- |
| Grid snap did nothing useful: drags snapped the *offset* by 1/32 block, so parts that started off-grid stayed off-grid, and the gizmo never jumped. | Snap now lands the part's minimum corner (or the resized edge) on absolute grid lines. The gizmo is moved to the snapped spot while dragging. Same rules for modal G / R / S. Rotation snaps to 15°. |
| Snap step did not match the visible grid. | Default step is 1/16 block (one texel), with a compact step picker next to Snap: 1/16, 1/8, 1/4, 1/2, 1. Choice and on/off are remembered. |
| No way to drag freely without turning Snap off. | Hold **Ctrl** while dragging to invert snap (Blender convention). The HUD says "Snap 1/16 (Ctrl inverts)" or "Snap off". |
| Ctrl + press on a gizmo handle panned the camera instead of grabbing. | Orbit controls are paused when the press lands on a gizmo axis. |
| Snap button state was hidden when the ribbon is on. | Snap and the step picker live in the always-visible camera strip. The button has a clear on state and `aria-pressed`. |
| Inspector typed values were silently rounded to 1/32 block, and the spinner step ignored the grid. | Typed values are kept as typed (4 decimals). The spinner step follows the grid step (or 1/64 block when snap is off). Rotation steps by 15° with snap on. |
| "Snap Px" button only rounded to 1/32. | Renamed **To Grid**: snaps both box edges to the current grid step. |
| The 1/16 floor sub-grid was drawn half a texel off, so cube edges sat between lines. | Sub-grid lines are on texel edges and a little brighter. |
| Cell Bounds toggle also hid the floor grid and the origin axes. | It hides only the 1×1×1 cell wireframe. Origin axes keep their own outliner toggle. |
| The ⌂ button and Iso did the same thing, and nav bar / View menu "Fit" just reset to Iso. | ⌂ is now **Fit** (frames the selected part). Nav bar and View → Fit use it. |
| World / Local state was invisible with the ribbon on. | The World / Local button sits next to Snap, shows its state, and X / ribbon / button share one code path with a status message. |
| Delete key did nothing in the default keymap. | Delete removes the selected part in Edit mode (undoable). Shortcut list updated. |
| Deleting the last part silently did nothing. | Status bar explains why. A successful delete says "Ctrl+Z to undo". |
| Outliner rows were mouse-only. | Rows are focusable: Up / Down move, Enter / Space select, with a focus ring. |
| In the 3D layout, the paint quickbar covered the wider camera strip. | The quickbar reserves room for the strip and wraps instead. |

Snapping math lives in `src/core/studio/grid-snap.ts` and is covered by `tests/studio-grid-snap.test.ts`.

## Left as is, and why

- **Inspector size edits grow from the centre.** An odd size in texels puts both edges on half texels. Changing the anchor would change how every existing size edit behaves. Use To Grid, or drag the gizmo with snap on.
- **Switching to the 3D layout turns on Paint mode, and it stays on after going back to Split.** The mode is clearly shown, and it may be intended. Flagged only.
- **Fit frames tightly on small parts.** This is the existing framing distance. Fine for detail work, but a little close for thin parts.
- **No cursor-coordinate readout in texels while hovering.** This would be a new feature, not a fix.
- **UV editor, pixel painter and palette** got only a visual pass in this round, not a click-through of every tool.

## Follow-up status

Done in a follow-up change:

- **Texel readout (recommendation 1).** The readout in the bottom-right corner of the viewport now shows where the cursor is, in texels, in the same units as the inspector's Position: "at x, y, z" on a part, or "Floor at x, z" over the floor grid.
- **Size anchor (recommendation 2).** The Size header in the inspector has a Centre / Min / Max choice for which edge stays fixed when a size is typed. Centre is the default, so existing behaviour is unchanged. The choice is remembered.
- **Paint mode per layout (recommendation 4).** The 3D layout still turns Paint mode on, but leaving it restores the mode that was on before.
- **Fit on small parts.** Fit keeps a minimum framing distance, so very small or thin parts are no longer framed edge to edge.

- **Stick to surface (recommendation 3).** A Stick toggle next to Snap (remembered). With it on in Edit mode, + Cube and + Cyl wait for one click on another part's face and place the new part flush on it, centred on the click with its edges on the grid. Esc leaves the part where it was added.
- **Texel-density warning (recommendation 5).** The inspector notes box faces that are 1.5x off the model's typical pixels per block, or stretched more than 1.25x. The reference is the model's area-weighted median, since Spacebox textures can be 16 or 32 px per block; faces under 2 texels wide (thin panel edges) and Box-UV parts are skipped. On the stock GameSet this flags 7 of 91 blocks, all real 2x mismatches. New parts now get UVs at the model's density instead of a fixed 16 px per block, so they do not trigger it.
- **First-use snap hint (recommendation 6).** The first gizmo drag or G/R/S transform shows "Hold Ctrl to move freely" (or "to snap" when snap is off), once per browser profile.
- **Click-through of the UV editor, pixel painter and palette.** Every draw tool, the face buttons, Rot 90 / Flip / Fill (each undoes cleanly), palette tabs, swatches and Pick were exercised. Two fixes came out of it: the eyedropper no longer turns the colour black on a transparent pixel, and the "This Texture" palette leaves out near-identical shades (the stock crate went from 20 look-alike greys to 8 distinct colours).

### Cube mapping redesign

The 1-Face (All), 6-Face Cross and Custom UV modes on cube blocks were reworked so that switching modes and painting are predictable:

- **Proportional cross.** The 6-Face Cross is laid out at the block's real proportions: columns are Z, X, Z, X and rows Z, Y, Z, at one shared density (the highest native pixels per block, capped at a 2048 px cross). A tall vending machine front is now as tall in the cross as it is in 3D. Each cell shows the face name, its texture size, and a "shared" mark when several faces use one texture.
- **Texel-true painting.** Painting on the cross writes back to each face's own texture at its native size, only where pixels changed. A face that shares its texture with another updates live on both. The brush outline snaps to the face's texels, and the readout names the face, the texel and the texture file.
- **Switching without loss.** 1-Face to 6-Face copies the art into six textures at their native size. 6-Face to 1-Face asks first when faces differ, and lists them. Edit mode is kept across the switch, and undo restores the mode as well as the textures.
- **Mode follows assignments.** "Use for face" and "Use for all" re-detect the mode, so assigning one texture to every face goes back to 1-Face.
- **Resolution.** The size menu shows the real width x height of the face texture. Lowering the resolution asks first. In 6-Face mode every face texture is scaled together, and one undo restores them all.
- **Export keeps names.** Exported 6-Face blocks keep each texture's own file name instead of renaming it per face.
- **Viewport.** Opening a block frames the whole model. The 3D view keeps the model in frame when the Texture & UV editor is widened, and the viewport toolbar collapses to icons on narrow widths. On short screens the colour picker takes less height, so the texture canvas has more room.

### Tools on the 6-Face cross and the Textures panel

A second pass checked the tools that predate 6-Face mode:

- **Stamps** (Bevel, Rivets, Hazard) on the cross stamp only the selected face's texture, like stamps on other blocks. The status names the faces that share it. With no face selected they stamp every face.
- **Box UV and Auto-UV** turn a 1-Face or 6-Face cube into an unfolded net. The cube-map bar now switches to Custom UV instead of keeping the old label, and undo brings the old mode back.
- **.obj + .png export** bakes every texture into the one image, so blocks with several textures export a PNG that matches the .obj.
- **PNG import** from the toolbar names the texture it replaced and the layer, and says when the image was scaled to the texture's size.
- **Textures panel.** Each texture shows which faces use it, or "unused". A double-click renames it, and the x button deletes an unused texture. New and imported textures get unique names.
- **Texture ids.** Ids restarted on every page load, so a texture added after a reload could take the id of a saved one and faces mixed the two up. New ids are unique across loads, and duplicates in restored autosaves are repaired.
- Checked and fine: symmetry mirrors inside the face under the cursor, painting after Flip U, Flip V or Rot 90 lands where you click, Compare and Gen Inactive cover every face texture.

### Outliner, inspector, gizmo, export and keyboard

A third pass checked editing, undo, export and keyboard use:

- **Cylinder radius.** Typing in the Radius field rebuilt the inspector after every key, so focus left the field and only one digit was typed. The field now keeps focus, and position and size update in place.
- **Rename undo.** Renaming a part twice in the inspector merged both renames into one undo step. Each rename is now its own step.
- **Locked parts.** Delete removed a locked part. It now leaves it and says to unlock it in the outliner first.
- **Gizmo click.** A click on the gizmo that moved nothing added an undo step and cleared Redo. Undo is now recorded only when the part really moves.
- **Plain cube export.** Whether a block was exported as a plain cube (Size and textures, no .obj) depended on a stored flag. Cubes whose mode was detected from their faces became .obj models, half-height slabs became full cubes, and edited multi-cell blocks lost their Size. Export now decides from the block's shape: one unrotated box with no hidden faces that fills its cells, in 1-Face or 6-Face mode. A round-trip test exports such blocks and imports them again, and compares mode, texture names, Size and the texels of every layer.
- **Leaving with unsaved changes.** Closing or reloading the tab with unsaved edits gave no warning, and a recovery snapshot still waiting on its 1.2-4 s delay was lost. The browser now asks before leaving while any open document has unsaved changes, and the waiting snapshot is written as soon as the page is hidden.
- **Keyboard.** Texture rows in the Textures panel take focus: Enter or Space edits the texture, F2 renames it, Delete removes it when no face uses it, and Up / Down move between rows. F2 renames the focused part in the outliner. Enter and Esc in a rename field return focus to the row. Keys the Textures list handles no longer also reach the 3D Design shortcuts, so Delete on a texture row does not delete the selected part.
- **Screen readers.** Toggle and segment buttons (Edit / Paint, viewport tools, draw tools, layers, layouts, inspector tabs, cube-map modes, quickbar sizes and opacities, Wireframe, Grid, Cell Bounds, Turntable, State) showed their state only with a colour. They now also set `aria-pressed`, from the first render on.
- **Undo after deleting a block.** Undo history is kept per block id, and deleting a block left its history behind. A block added later with the same id could undo into the deleted block's parts and textures. Adding a block now drops any history under its id.
- **Big textures.** With a 2048 px texture, adding a part or undoing took about 0.8 s, and each undo step kept a full copy of every texture: thirty steps of three 16 MiB layers come to about 1.4 GiB for one block. Now:
  - an undo step shares the layers that did not change with the step before it, without copying them first, and a block's history is held to 256 MiB of texture data (keeping at least 5 steps). Twenty steps that leave the texture alone took about 70 MB instead of about 1 GB, and an edit no longer leaves about 48 MB of copies to collect;
  - the block list keeps the old thumbnail while editing and redraws it once edits pause (the 3D thumbnail was about 480 ms of every edit);
  - texture icons in the outliner and Textures list are sampled to 48 px and encoded only when their pixels change;
  - the colour picker's This Texture palette is worked out only while that tab shows, and samples textures over 256x256.
  - Result: adding a part now takes about 90 ms with a 2048 px texture (was 810 ms), undo about 110 ms (was 820 ms), and about 25 ms on a normal block (was 95 ms). Left as is: with 160 parts, packing the new part's UVs takes up to 26 ms, and the block list checks every block's Inactive and Emissions layers on each redraw (6 ms, about 20 ms with a 2048 px texture), since caching that would need to know when a texture is painted in place.
- Checked and fine: restoring an autosave clears undo history; multi-part blocks keep their parts through export and import (bounds differ only by rotation, faceting and touching parts that merge).

## Recommendations

1. Add a hover readout of the cursor position in texels on the floor or face under the mouse. It makes snapped placement predictable.
2. Add an option for edge-anchored size edits in the inspector (min / centre / max), so typed sizes keep one edge fixed.
3. Add face-snap ("stick to surface") placement for new parts, the way tile-based modellers build on existing faces.
4. Give Paint mode its own remembered state per layout, so going back to Split restores Edit mode.
5. Add a texel-density warning when a part's UV area does not match 16 px per block.
6. Add a short on-canvas hint the first time snap is used: "Ctrl inverts snap".
