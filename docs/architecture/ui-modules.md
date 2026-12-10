# UI modules: commands, panels, shared state and layouts

Status: **plan**. Nothing here is built yet. This note says how the 3D Design workspace moves from one large
template to small modules, in steps that keep the app working and the tests passing after every commit. The Mod IDE
and the Ship Builder can follow the same pattern later.

## 1. Goal

- Every window (viewport, texture canvas, outliner, palette, block properties, history...) is its own module.
- Every action (Brush, Fill, Rot 90, + Cube, New Block...) is a command, defined once and used by the ribbon, the
  toolbars, the menus, the command palette and keyboard shortcuts.
- Windows never call each other. They read shared state and react to its changes.
- Where each window sits is data (a layout preset), so trying a new layout means editing a preset, not code.
- Built-in features and plugins use the same contracts, so a new tool is one file.

What this is not: no UI framework, no rewrite of `src/core`, no change to file formats, and no loading of plugin code
from the internet.

## 2. How 3D Design is wired today

Already modular:

- `src/core` has no DOM or Three.js code, and a repo rule keeps it that way.
- The plugin registry (`src/core/plugins`) has commands, ribbon placement, panels, importers, exporters, validators
  and entity actions. `src/ui/plugins/plugin-host.ts` docks plugin panels and runs plugin commands; see
  `docs/EXTENSIONS.md`.
- The ribbon is declared as data (`src/ui/components/ribbon.ts`).
- The dock manager (`src/ui/components/dock-manager.ts`) keeps layout as data with pure functions
  (`dockPanel`, `floatPanel`, `tabPanel`, `snapTargetAt`...).
- The store has typed change events: `store.subscribe((kind, detail) => ...)`.

Still a monolith:

- **One template.** `src/ui/studio/studio-state-and-shell.ts` writes the whole workspace as one `innerHTML` string
  with about 110 element ids. The outliner, UV editor, painter and viewport live in their own files but fill parts of
  that template.
- **Panels are DOM fragments, not modules.** `workspace-shell.ts` registers dock panels by finding nodes the template
  already made (`reg('st-uv', ..., [#st-pane-uv])`), and the dock manager has panel-specific sizes written into it
  (`panelId === 'st-uv' ? 360 : ...`).
- **The ribbon drives the UI by clicking DOM elements.** Most ribbon buttons have a target like
  `{ click: '#st-add-box' }` (46 across the three workspaces; 11 use `{ action }`). Moving or renaming a control breaks
  the ribbon, and the button's lit state is read back from the DOM.
- **One shared context for everything.** `StudioContext` has about 110 fields that mix selection, tool settings, view
  toggles, drag state in progress and Three.js objects. Every module receives all of it, and 25 places call
  `syncAll()`, which redraws everything.
- **Shortcuts are spread out.** `keydown` handlers live in `studio-panel.ts`, the outliner and the UV editor.

## 3. The contracts

Five small contracts. Names are provisional; the shapes are what matters.

### 3.1 Command

```ts
interface Command {              // src/ui/commands/registry.ts
  id: string;                    // 'studio.part.addBox'
  label: string;                 // '+ Cube'
  icon?: string;
  title?: string;
  shortcut?: string | string[];  // 'Ctrl+D', '1', '['; modifiers must match exactly
  enabled?(): boolean;           // greyed out when false
  checked?(): boolean;           // lit state for toggles and tools
  keyWhen?(): boolean;           // extra condition for the shortcut only
  run(): void;
}
```

- A workspace creates its commands when it mounts, as closures over its own state, and registers them in
  `appCommands` (`register()` returns the remover used on dispose). 3D Design: `src/ui/studio/studio-commands.ts`.
- The ribbon target `{ command: 'studio.part.addBox' }` runs the command and reads `enabled` and `checked` from it,
  never from the DOM. Keyboard shortcuts are found with `appCommands.findByShortcut(e, 'studio.')`.
- `appCommands.onRun()` lets the ribbon relight after a shortcut.
- Still to do: the command palette and menus listing these commands, and the Preferences shortcut editor editing
  their shortcuts; plugin commands joining the same registry (step 6).

### 3.2 Shared workspace state

`StudioContext` is split by what the data is:

| Slice | Holds | Who changes it |
| --- | --- | --- |
| `selection` | part, face, cylinder surface, UV rectangle | outliner, viewport, texture canvas (through commands) |
| `tool` | mode (edit / paint), viewport tool, draw tool, brush size, opacity, symmetry, colour, layer | toolbars, palette, shortcuts |
| `view` | split ratio, zoom, overlays (grid, UVs, wireframe), snap and grid step | view commands |
| `hover` | texel under the cursor, hovered face | viewport, texture canvas |

```ts
interface Slice<T> {                     // src/ui/state/slice.ts
  get(): Readonly<T>;
  set(patch: Partial<T>): void;          // notifies once, and only if a value changed
  on(fn: (next: T, prev: T) => void): () => void;
}
```

- 3D Design: `src/ui/studio/studio-state.ts` has the `tool` slice (mode, viewport tool, draw tool, brush size, colour,
  layer). During the migration `bridgeField()` turns the matching `StudioContext` fields into accessors for the slice,
  so old code writing `ctx.colorHex` notifies the slice's listeners without being changed.

- The mod data itself stays in `StudioStore`, with its existing change events and undo.
- Drag state in progress and Three.js objects are private to the panel that owns them (the viewport owns the
  renderer, camera, gizmos and meshes).
- Notifications are synchronous. A window whose redraw is expensive coalesces it to one per animation frame itself
  (the palette does this for its texture colours), so a brush stroke does not redraw every window per pixel.
- This replaces `syncAll()`: each panel redraws only when the slices it reads change.

### 3.3 Panel (tool window)

```ts
interface PanelDef {             // src/ui/workspace/panel.ts
  id: string;                    // 'studio.palette'; existing dock ids ('st-uv', 'st-outliner') are kept
  title: string;
  icon?: string;
  defaultZone?: 'left' | 'right' | 'bottom';
  defaultTabWith?: string;       // dock id to share tabs with by default
  mount(host: HTMLElement): PanelInstance;   // the workspace binds its state in a closure, as for commands
}
interface PanelInstance {
  dispose(): void;
  onShow?(): void;               // panel became visible (tab switch, expanded)
}
```

- 3D Design lists its module panels in `ModelStudioPanel.modulePanels()`; the shell gives each an empty box in its
  default column and registers it with the dock manager. First module: the palette strip
  (`src/ui/studio/panels/palette-panel.ts`).

- A panel builds its own DOM inside `host`, reads shared state and the store, and calls commands. It does not import
  other panels.
- The panel keeps its element ids, so the tests that query them keep working.
- The dock manager mounts panels by id from a registry, instead of adopting nodes from a template. Sizes move from
  the dock manager into `minSize`.
- Plugin panels (`PluginPanelDescriptor`) already have `mount(container, env) => dispose`; they become the same
  contract.

### 3.4 Layout preset

```ts
interface LayoutPreset {
  id: string;                    // 'studio.classic' | 'studio.balanced' | 'studio.compact'
  name: string;
  root: LayoutNode;              // nested splits and tab stacks
  collapseBelow?: Record<string, number>;   // panel/area id -> collapse to a labelled strip under this width
}
type LayoutNode =
  | { split: 'row' | 'column'; sizes: number[]; children: LayoutNode[] }
  | { tabs: string[]; active?: string }      // panel ids
  | { strip: string; children: LayoutNode }; // collapsible side area with a vertical label
```

- Presets live in code as data; the user's changes (dragged dividers, moved panels) are saved on top, as the dock
  layout is now. Saved layouts from older versions are migrated or reset to the preset.
- Presets are switched from the View menu. The current workspace becomes `classic`. `balanced` is the 50/50 split
  with the palette strip, and `compact` collapses the side areas on small windows.

**Done so far (step 4).** The full `LayoutNode` tree waits for step 6, when the dock manager mounts module panels
instead of adopting the template's columns. Until then `src/ui/studio/studio-layout.ts` gives the three presets'
behaviour on the existing columns, as settings saved in `sbx.studio.layout.v1`:

- *Balanced* (default) keeps the texture editor's share of the centre (half, until the divider is dragged; a
  double-click on the divider resets it) as the window or the side columns change size. Switching it off gives
  *Classic*, where the texture editor keeps its width in pixels.
- *Compact*: each side column is open, folded or automatic. Automatic folds the left column below 1100 px and the
  right one (parts list, palette) below 900 px. A folded column is a 28 px strip with a vertical label; clicking it
  opens the column.
- The View ribbon tab has Balanced Split, Left Panels and Right Panels, all commands (`studio.layout.balanced`,
  `studio.side.left`, `studio.side.right`).

### 3.5 Toolbars

A toolbar is a list of command ids, per mode:

```ts
const PAINT_TOOLBAR = ['studio.tool.brush', 'studio.tool.eraser', 'studio.tool.fill', 'studio.tool.picker', '|',
  'studio.brush.size', 'studio.brush.opacity', 'studio.brush.symmetry', '|', 'studio.layer.select', '...more'];
```

- Value controls (size, opacity, layer) are commands with a `control` description (slider, segmented, select) bound to
  a shared-state field.
- Items that do not fit go into the More menu automatically.
- The ribbon groups use the same command ids, so a button and its toolbar twin always agree.

## 4. Rules

- Dependencies point one way: `src/core` <- shared state and commands <- panels <- shell. Panels never import panels.
- Only commands and store methods change data. Panels change shared state only through commands or `slice.set`.
- No `querySelector` across panels. A panel only queries inside its own host.
- Undo stays in `StudioStore`; a command that edits data goes through it.
- Every contract is testable without a browser: commands and slices are plain objects, panels mount in the mock DOM,
  layout functions are pure.

## 5. Migration steps

Each step is one or a few commits. The app works and the full suite passes after each.

1. **Command registry for 3D Design.** Register commands for every studio ribbon button, calling the same functions
   the buttons call today. Add `{ command }` ribbon targets and switch the studio groups to them. Move studio shortcuts
   into one table. The DOM buttons stay for now, so nothing visible changes.
2. **Shared state slices.** Move selection, tool, view and hover out of `StudioContext` into slices with change events.
   `StudioContext` points at the slices during the move, so modules can switch one at a time. Replace `syncAll()`
   calls with slice listeners as each module switches.
3. **Panel contract and host.** The dock manager mounts registered panels. First the new **palette strip** (new code,
   nothing to untangle), then History (already built separately), then Outliner, Block properties, Textures, Transform,
   the texture canvas and the viewport. The big template shrinks with each move and is gone at the end.
4. **Layout presets.** Implement `LayoutPreset` on top of the dock layout; add `classic`, `balanced` and `compact`;
   pick from the View menu; collapse rules by window width.
5. **Mode toolbars, mode line and linked highlight.** The one-row toolbar per mode from command lists; a mode line
   panel that reads the slices; the selected and hovered face shown on both the model and the texture through the
   `selection` and `hover` slices.
6. **Plugin API.** Plugins can add commands to toolbars, add studio panels with the panel contract, read the shared
   slices, and ship layout presets. Update `docs/EXTENSIONS.md` with a small example tool.

Later, the same steps for the Mod IDE and the Ship Builder.

## 6. Risks

- **Tests use element ids.** Panels keep their ids, and steps 1-3 move code without renaming anything.
- **Saved dock layouts** in users' browsers refer to today's panel ids. Ids are kept; a layout that does not match the
  new structure falls back to the preset.
- **Redraw storms** when many windows listen to the same slice. Notifications are coalesced per frame, and the
  viewport and canvas already draw in `requestAnimationFrame`.
- **Half-migrated code** is harder to read for a while. Each step finishes one module completely before the next
  starts, and this note records which modules are done.

## 7. Progress

Build order (each step also delivers part of the balanced layout):

- [x] 1. Mid-grey canvas backgrounds (Preferences > Appearance > 3D Design canvas background: Grey or Dark). Zoom to fit already existed for both views.
- [x] 2. Command registry for 3D Design (section 5, step 1). 56 commands; every 3D Design ribbon button and
  single-key shortcut goes through them. 29 still drive the panel's own button or select box until their panel
  becomes a module. The Blender-style modal keys (G/R/S with axes) stay in the panel for now.
- [x] 3. Shared state slices and the panel contract; the palette strip as the first panel (a Palette window in the
  right column: current colour and hex field, the texture's own colours, presets).
- [x] 4. Layout presets: classic, balanced, compact (as settings on the existing columns, see 3.4; the layout tree
  comes with step 6). Also fixed the app being at least ~1250 px wide however small the window was.
- [x] 5. One-row toolbar per mode, mode line, linked face highlight.
  - [x] Mode line under the two canvases (`src/ui/studio/panels/mode-line.ts`): mode, tool, part, face, texture and
    size, texel under the pointer (face and texel in the 6-face cross), grid and snap. It reads the new `selection`
    slice (part and face, bridged from `store.selectedPartId` and `ctx.selectedFace`) and `hover` slice (bridged
    from `ctx.hover2dPx` and `ctx.hover3dTexel`).
  - [x] One-row texture toolbar per mode from command lists, with a More menu. `src/ui/commands/command-toolbar.ts`
    builds a row from command ids (icon or label, lit and greyed from the command, `|` separators) and moves what does
    not fit into More; `src/ui/studio/studio-toolbars.ts` holds the Paint and Edit lists (draw tools, layers, brush
    size, stamps; Auto-UV, Box Net, layers, stamps). It replaces the vertical tool rail and the layer pills, which stay
    in the page hidden for the code that still reads them. Brush settings are hidden in Edit mode (`.tp-paint-only`).
    Value controls (size, opacity, symmetry) are still the options row, not commands.
  - [x] Linked highlight, model side: in Edit mode the selected face is filled with the accent colour on the model
    (`syncSelectedFaceOverlay`, driven by the `selection` slice), matching its outline on the texture. The face under
    the pointer in 3D gets a dashed outline on the texture; the 3D hover is now tracked for every tool, with the brush
    outline only for Paint 3D.
  - [x] Linked highlight, texture side: the face under the pointer on the texture (its cell in the 6-face cross, or
    its UV rectangle) gets a dashed outline on the model, in both modes (`faceAtTexturePx`, `syncHoverFaceOverlay`,
    driven by the `hover` slice).
- [x] 6. Remaining panels moved into modules; the big template removed.
  - [x] History (`src/ui/studio/panels/history-panel.ts`), out of the workspace shell. A module window that shares
    tabs with another (`defaultTabWith`) now starts right after it in the column.
  - [x] Parts Outliner (`src/ui/studio/panels/outliner-panel.ts`). The panel builds its header, buttons and tree,
    keeps its own folded nodes, and changes the block only through the actions it is given
    (`createStudioOutlinerPanel` in `outliner-and-inspector.ts`). The workspace mounts it into an empty slot in the
    right column (`#st-outliner-box`), so the dock finds it where it always was and tests that build the workspace
    without the shell still see it. `renderOutliner(ctx)` now only asks the panel to redraw. Add Cube, Add Cylinder
    and Auto-UV are plain functions the commands call, no longer button presses. The parts pane no longer shrinks
    below its windows, which had let Spacebox Block cover the Outliner; the column scrolls instead.
  - [x] Spacebox Block (`src/ui/studio/panels/block-props-panel.ts`), the same way: a slot in the right column
    (`#st-blockdef-box`), the form built by the panel, edits through `createStudioBlockPropsPanel`. The panel keeps the
    Raw JSON switch itself; `blockJson(project)` builds the preview and `renderMeta(ctx)` only asks the panel to redraw.
  - [x] Transform (`src/ui/studio/panels/transform-panel.ts`): edits the part it is handed and reports `live` (while
    typing) or `commit` (a button). The units switch and size anchor are the panel's own. The quick actions (centre,
    floor, snap, pivot, rotation, mirror) are plain geometry in `src/ui/studio/part-actions.ts`, so the Mirror, Floor
    and Bake commands call them directly instead of pressing the panel's buttons.
  - [x] Textures (`src/ui/studio/panels/textures-panel.ts`): rows, rename, keyboard and the PNG file picker are the
    panel's; add, import, delete, rename and "use for face / for all" are functions in `uv-editor-2d.ts` handed to it
    by `createStudioTexturesPanel`.
  - [x] Project Blocks (`src/ui/studio/panels/blocks-panel.ts`): header, search, file buttons and list in one window
    (the search text is the panel's own); select and remove are `selectWorkspaceBlock` / `removeWorkspaceBlock`.
  - [x] The big template is gone: every window but two builds its own DOM, and the texture editor and 3D viewport
    markup moved to `src/ui/studio/views/texture-editor-view.ts` and `viewport-view.ts`. `renderStudioShell` is now the
    toolbar, the four column slots and the New Block dialog (66 lines, was about 230).
  - [x] Texture editor and 3D viewport as full module panels. Their markup has its own files, but their behaviour is
    still wired by `uv-editor-2d.ts`, `pixel-painter.ts`, `canvas-2d-renderer.ts`, `viewport-gizmos.ts` and
    `viewport-3d.ts` through the shared context. They need the 2D and 3D renderers as services the panels call
    (render, hit test, overlays) before they can mount and unmount like the other windows.
    - [x] Renderer services: `src/ui/studio/services/texture-canvas-service.ts` (render, mini view, hit test, size,
      zoom, face clip rect, its own ResizeObserver) and `viewport-service.ts` (request a frame, resize, pick part /
      face / floor, hover, overlays, mesh and texture upload, camera framing), kept on the context as `ctx.texCanvas`
      and `ctx.viewportSvc`. The 3D code no longer redraws the texture editor: the texture side of the linked
      highlight and the mini view follow `state.hover`, and each canvas watches its own size.
    - [x] Code outside a renderer's own files reaches it through its service (`texCanvasOf(ctx)`,
      `viewportOf(ctx)`, created on first use): the workspace, Outliner, Transform, block I/O, the texture editor's
      3D calls and the viewport's 2D calls. The renderers' own files (2D: `canvas-2d-renderer.ts`, `pixel-painter.ts`,
      `uv-editor-2d.ts`; 3D: `viewport-3d.ts`, `viewport-gizmos.ts`, `viewport-input.ts`) still call their internals.
    - [x] Texture editor panel: `src/ui/studio/panels/texture-editor-panel.ts` builds the editor in `#st-col-uv`,
      `src/ui/studio/texture-editor.ts` wires it (controls, canvas input, command toolbar, the canvas service's
      resize tracking) and unwires it on dispose. The Paint 3D quick bar and the mini view's Split button moved to
      `bindViewportPaintBar`, since they belong to the viewport.
    - [x] 3D view panel: `src/ui/studio/panels/viewport-panel.ts` builds the bars and overlays in `#st-vp-wrap`;
      `src/ui/studio/viewport.ts` creates the renderer, wires the bars, gizmos, Paint 3D quick bar and pointer input,
      and disposes the renderer with the panel. Both editor panels use `src/ui/workspace/wired-panel.ts` (markup from
      a view, behaviour wired by the workspace, everything taken down on dispose). The workspace template is now
      only the header, empty slots and the New Block dialog.
    - [x] Render loop in the viewport service: `start` / `stop` / `renderNow` (one frame queued at a time, a draw
      only when something asked for one), and the canvas background setting is followed there too.
    - [x] Pointer input on the model: `src/ui/studio/viewport-input.ts` (modal transform confirm / cancel, Paint 3D
      strokes, orbit on empty space, click to pick or place, hover batched to one raycast per frame, the size /
      position readout). The viewport panel binds it and removes every listener on dispose; hiding the workspace drops
      a waiting hover through the panel's new `onHide`.
    - [x] Texture editor and viewport bindings take their host (`qIn(host, ...)`) instead of looking ids up in the
      whole workspace; a test binds both from detached hosts with an empty workspace root. Brush size and opacity are
      shared tool state (`state.tool.brushSize`, `state.tool.opacity`); each window shows them with
      `syncBrushControls(ctx, host)`, so the texture editor and the Paint 3D bar no longer touch each other's DOM.
- [x] 7. Plugin API for 3D Design (section 5, step 6; how-to in `docs/EXTENSIONS.md`, section 4.6).
  - `env.studio` (`StudioPluginApi` in `src/core/plugins/types.ts`): read-only views of the `tool`, `selection` and
    `hover` slices, `runCommand` / `commandIds` for the workspace's commands, `pushUndo`, and `projectChanged` to
    redraw after a plugin edits the project. Present while 3D Design is open, also for panels mounted earlier.
  - Plugin commands for 3D Design become workspace commands (`src/ui/studio/studio-plugins.ts`): they run from the
    command search and, with `toolbar: ['studio.texture.paint' | 'studio.texture.edit']`, get a button on the texture
    toolbar after its first group. `when` greys the button out; a plugin cannot take a built-in command's id.
  - `registerLayoutPreset` adds a `Layout: <label>` command that applies the preset's centre split and side columns
    (`StudioLayoutController.applyPreset`).
  - Plugin panels for 3D Design use the existing `registerPanel` (mount returns its dispose, the same contract as
    module panels) and are docked by the workspace shell.
  - Example: `src/ui/plugins/texture-helpers-plugin.ts` (built in, off by default): Mirror layer on the Paint
    toolbar, a Paint focus layout, and a Brush panel that follows `studio.tool`.

### Mod IDE

The same steps as 3D Design, one at a time. The Mod IDE is a list of sections (Overview, Blocks, Items, Mobs, ...,
`src/ui/panels/*`), each a large panel with its own list, inspector and preview.

- [x] 1. Command registry for the Mod IDE (`src/ui/mod/mod-commands.ts`). 21 `mod.*` commands, one per Mod IDE ribbon
  button, and the ribbon now runs them (`{ command }` targets). They do what the buttons did: menu actions (Open
  Folder, Save Folder, Export .zip, Rebuild Atlases, ...), fixed controls (Load GameSet, Sync to Ships), and the open
  section's own buttons found by their label (`findWorkspaceControl`, shared with the ribbon: New, Duplicate, Delete,
  Move Up / Down, Raw JSON, Wiki, Reset, Edit 3D Mesh, Inactive, Wireframe, Turntable, Test Door). A command is greyed
  out when the open section has no such button, and the checkbox toggles are lit while ticked. Commands that are a
  menu action are still listed once in the command search (`MOD_COMMAND_ACTIONS`). Shortcuts stay in the menu bar
  (Ctrl+O, Ctrl+S, ...), which already has one table.
- [x] 2. Shared state for the Mod IDE (`src/ui/mod/mod-state.ts`, `hub.state`): the open section and the selected
  block, item and mob as slices. The hub's `section` and the sections' own selection fields (`selectedIndex`,
  `selectedId`) are accessors over them (`bridgeField`), so no write site changed; the section nav follows the slice.
  Sections can offer their list actions as `EntryActions` (`enabled` / `run` for New, Duplicate, Delete, Move Up /
  Down); the `mod.entry.*` commands run those directly and only fall back to finding the button by its label. A
  section that offers list actions but leaves one out has that command greyed out (Mobs have no order, so no Move Up /
  Down).
  - [x] Blocks, Items and Mobs offer `EntryActions` (`entryActions()` on each panel; their own buttons run the same
    code). Move Up / Down and Duplicate / Delete are greyed out when they cannot run (first or last entry, nothing
    selected).
  - [x] Projectiles the same way (New, Duplicate, Delete; its selection is `selection.projectileId`).
  - [x] Disassembly (all five, on the selected rule) and Loot (New, Duplicate, Delete, on the selected table). Their
    row buttons and the commands call the same methods.
  - [x] Player (New, Duplicate, Delete on the game modes, only while the Game Modes tab is open; the built-in modes
    cannot be deleted) and Tutorials (New, Duplicate, Delete on the tracks).
  - [x] Generation, on the list of the open tab: asteroids (New, Duplicate, Delete), biomes (New, Delete) and
    structures (New piece, Delete); greyed out on the biome map and the generator settings.
  - [x] Recipes, on the list of the open tab: blueprints (New, Delete), processing recipes (New, Duplicate, Delete) and
    categories (New, Delete). Deleting still asks first, from the ribbon too.
  - Every section with a list now offers its list actions. The label search stays as the fallback for a section that
    offers none (its list commands are then greyed out unless such a button is on screen). Their
    buttons either work on several lists in one section (blueprints and processes, asteroids and biomes, chapters and
    steps) or sit on each row, so "New" or "Delete" needs a choice of list first; that comes with the panel split in
    step 3.
  - [x] Inspector and preview commands, first in Blocks: Edit 3D Mesh and the Inactive, Wireframe and Turntable
    toggles are section actions too (`EntryAction.checked` lights the toggles). An inspector or preview action a
    section leaves out is still found by its label, unlike a list action (`sectionAction` in `mod-commands.ts`).
  - [x] Raw JSON, Reset and Test Door the same way. Every section with a Raw JSON button has an `openRawJson()` that
    the button and the ribbon both run; the section adapter offers it as the `rawJson` action
    (`src/ui/mod/section-panels.ts`). Items, Mobs and Projectiles offer `reset` (the preview camera), and Blocks
    offers `doorTest` (greyed out unless the block is a door). Wiki stays on the label search on purpose: the
    MediaWiki plugin adds that button, so no section owns it. A list action is greyed out only in a section that
    has a list; elsewhere a command a section leaves out is still looked up by label.
- [x] 3. Sections as module panels (panel contract), starting with the smallest (Sounds, Loot, Disassembly) and ending
  with Blocks, Items, Mobs and Generation.
  - [x] `src/ui/mod/section-panels.ts`: a section is a `SectionPanelDef` (a `PanelDef` with its section). The hub mounts
    it into the section's frame on the first visit (`mountPanel`, so a failing section reports an error instead of
    breaking the workspace), calls `refresh` on later visits (which reuses the kept DOM on a tab switch when the section
    can), takes its list actions from it, and disposes it with the workspace. `sectionPanel(meta, create, firstDraw)`
    wraps a section that is still one class. All 16 sections are mounted this way (`modSectionPanels`); the hub has no
    per-section fields or branches left and imports none of the section classes. The definitions of Blocks, Items,
    Mobs and Projectiles share their selection (`state.selection`); All Files reports its file count (`count`), which
    the hub shows on the nav badge.
  - [x] Split the multi-list sections (Recipes, Generation, Tutorials, Player) into one panel per list, each with its
    own list actions.
    - [x] Player: `PlayerPanel` is a tab host (top bar, tab buttons, Raw JSON, store subscription) for
      `PlayerSpawnPanel` and `GameModesPanel` (`src/ui/panels/player/`). Both live as long as the section, so the
      selected mode survives a tab switch; the open tab's panel draws into the body frame. The game modes' list actions
      are the panel's own; the host only greys them out on the spawn tab.
    - [x] Tutorials: `TutorialsPanel` keeps the top bar (track picker, New / Duplicate / Delete, Raw JSON) and the undo
      baselines; `TutorialTreePanel` (chapters and steps) and `TutorialInspectorPanel` (the track's settings, then the
      selected chapter or step with its tasks) draw into their own frames (`src/ui/panels/tutorials/`). They share
      the selection and the save through `TutorialEditorContext`. The ribbon's list actions stay on the tracks.
    - [x] Recipes: `RecipesPanel` keeps the top bar, the tab switch, the store subscription, the batched loading and
      the reuse key; `CraftingRecipesPanel`, `ProcessingRecipesPanel` and `RecipeCategoriesPanel`
      (`src/ui/panels/recipes/`) each own their selection, filters, list actions and Raw JSON target, and add their
      part to the reuse key. `recipes-shared.ts` holds `RecipesContext` and the icon and equation HTML.
    - [x] Generation: `GenerationPanel` keeps the top bar, the tab switch, the store subscription (it routes a changed
      asteroid or biome to its tab), the reuse key and the teardown; `AsteroidsTabPanel`, `BiomeMapTabPanel`,
      `BiomesTabPanel`, `StructuresTabPanel` and `GeneratorSettingsTabPanel` (`src/ui/panels/generation/`) each
      draw into the stage and own their selection, state, list actions and Raw JSON target (the biome map and the
      generator settings fall back to the generator file). The asteroid and structure tabs re-attach their own 3D
      preview when the section comes back from the cache. `generation-shared.ts` holds `GenerationContext`,
      `GenerationTab` and the three save helpers.
- [x] 4. Layout presets, mode toolbar and plugin API for the Mod IDE, as for 3D Design.
  - [x] Plugin API (`src/ui/mod/mod-plugins.ts`, how-to in `docs/EXTENSIONS.md`, section 4.7): once the Mod IDE is
    open, plugins get `env.mod` (`ModPluginApi`): read-only views of the `section` and `selection` slices,
    `openSection`, and `runCommand` / `commandIds` for the `mod.*` commands. Plugin commands, menus and panels for the
    Mod IDE already worked through the plugin host and the command search.
  - [x] Layout: the section list is open, folded or automatic (`src/ui/mod/mod-layout.ts`, saved in
    `sbx.mod.layout.v1`), like the side columns of 3D Design. Folded, it is a 38 px column of section icons with the
    names as tooltips; automatic folds it when the Mod IDE is narrower than 900 px. The View ribbon tab has Section
    List (`mod.layout.nav`), which folds or opens it.
  - [x] Plugin layout presets for the Mod IDE: `registerLayoutPreset` with `workspace: 'mod'` and `nav` becomes a
    `Layout: <label>` command that sets the section list (`modLayoutPresetCommands` in `src/ui/mod/mod-plugins.ts`).
  - [x] Mode toolbar: not needed. The sections have no modes of their own; each section's own toolbar row (and the
    Mod ribbon, which now runs commands) already plays that part. Revisit if a section grows modes.

### Ship Builder

The same steps once more, scaled to what the Ship Builder has. Today it is one closure controller
(`src/ui/ships/ship-builder-panel.ts`) over a core (`ship-builder-core.ts`) and a fixed template in `index.html`
(`#ws-ships`): source rows on the left, the viewport with its tool and camera bars in the middle, and the block
picker, shapes, crop and blueprint settings on the right. Every Ships ribbon button clicks a control by its selector.

- [x] 1. Command registry (`src/ui/ships/ship-commands.ts`): one `ships.*` command per Ships ribbon button (20),
  calling the controller's `actions` (`ShipActions`) instead of clicking controls. Tools, Hollow, Mirror Z and
  Auto-Rotate are lit from the builder's own state; Undo, Redo, Save Profile and Export are greyed out like their
  buttons. The Ships ribbon uses `{ command }` targets. The builder's keyboard shortcuts stay where they are.
- [x] 2. Shared state (`src/ui/ships/ship-state.ts`): slices for the tool, the selection (the picked source row and
  the block to place) and the view (auto-rotate). The builder's `S.tool`, `S.placeId` and `S.selection` are bridged
  over them (`bridgeShipState`), so its own writes reach the listeners; a tool change from anywhere is applied by a
  listener, and the turntable button is lit from the view slice. The controller exposes them as `shipState`.
- [x] 3. Panels: the source list, the viewport bar and the settings column build their own DOM as module panels
  (the panel contract, `src/ui/ships/panels/`), and `#ws-ships` keeps only the frames (`#ships-left`, `#vhead`,
  `#ships-right`) plus the hidden ribbon hook bar. The source list owns its rows, filter, grouping and row picking
  (`createSourceList`); the viewport bar runs the builder's actions and is lit from the tool and view slices. The
  settings column builds its markup but the builder still binds its controls; that logic moves box by box later.
  The core no longer assumes the settings column or the stats are mounted.
- [x] 4. Layout presets (`src/ui/ships/ship-layout.ts`): Source List and Settings Column toggles
  (`ships.layout.sourceList`, `ships.layout.settings`, on the View ribbon tab) and three presets as `Layout:`
  commands (All Columns, Source and View, Viewport Only). They fold the column splitters, which save the choice
  with the widths in the window layout. The controller exposes the columns as `layout` (`ShipLayout`).
- [x] 5. Mode line (`src/ui/ships/panels/mode-line-panel.ts`) along the bottom of the viewport: the tool, then the
  picked source row (Remap) or the block to place with its facing and roll (Place), then the block count, size and
  chunks, e.g. `Place · Hull Block · Facing Up · Roll 90° · 989 blocks · 23×9×29 · 4 chunks`. It reads the slices
  (facing and roll joined the selection slice) and hears new results through the core's `onResult`.
- [x] 6. Plugin API (`src/ui/ships/ship-plugins.ts`): `env.ships` (`ShipsPluginApi`: views of the tool, selection
  and view slices, `setTool`, `runCommand` for `ships.*` ids, `commandIds`), bound at start-up by `main.ts`. Layout
  presets with `workspace: 'ships'` set `source` and `settings` and become `Layout:` commands. How-to in
  `docs/EXTENSIONS.md`, section 4.8.

The Ship Builder plan is done. Left for later: the settings column's own logic (the picker, profile, cross-section
and structure info boxes) still lives in the controller and moves into the panel box by box; the builder's keyboard
shortcuts are not commands yet.
