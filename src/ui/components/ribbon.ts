// Contextual CAD ribbon below the title bar: a workspace switcher tile and labelled tool groups. Every ribbon button
// drives an existing control of the active workspace (clicking it, toggling it, or running a menu action), so all
// panel logic, DOM ids and keyboard shortcuts stay in one place.

import { escapeHtml } from '../../core/syntax-highlight';
import { ribbonIconSvg } from './icons';
import { appCommands, type CommandRegistry } from '../commands/registry';

export type RibbonWorkspace = 'mod' | 'studio' | 'ships';

/** How a ribbon button reaches its target. */
export type RibbonTarget =
  /** A registered command (src/ui/commands): run, enabled and lit state all come from it. */
  | { command: string }
  | { click: string }
  | { action: string }
  | { check: string }
  | { select: string; value: string }
  | { find: RegExp; checkbox?: boolean };

export interface RibbonButton {
  id: string;
  label: string;
  icon: string;
  title: string;
  target: RibbonTarget;
  /** Selector whose `.on` class / `checked` state lights this button up. */
  state?: string;
  /** Lit when the state element is NOT on (e.g. "UV pane" while not hidden). */
  invertState?: boolean;
  /** Sub-heading in the cluster dropdown (defaults to the cluster name). */
  cat?: string;
}

export interface RibbonGroup {
  name: string;
  buttons: RibbonButton[];
}

export interface PluginRibbonButtonSpec {
  workspace: RibbonWorkspace;
  group: string;
  button: RibbonButton;
}

export const RIBBON_WORKSPACES: ReadonlyArray<{ ws: RibbonWorkspace; title: string; short: string; icon: string; desc: string; color: string }> = [
  { ws: 'mod', title: 'Mod IDE', short: 'Mod IDE', icon: 'modIde', desc: 'GameSet & mod JSON editors, recipes, worldgen and atlases', color: '#e0a526' },
  { ws: 'studio', title: '3D Design', short: '3D Design', icon: 'studio', desc: '3D block modelling, UV layout and pixel painting', color: '#3fa7e8' },
  { ws: 'ships', title: 'Ship Builder', short: 'Ship Builder', icon: 'ship', desc: '.sbs / .schem ship and world workbench', color: '#3fb97a' },
];

const b = (id: string, label: string, icon: string, title: string, target: RibbonTarget, state?: string, invertState?: boolean, cat?: string): RibbonButton =>
  ({ id, label, icon, title, target, ...(state ? { state } : {}), ...(invertState ? { invertState } : {}), ...(cat ? { cat } : {}) });

const S = '#ws-studio ';

const WINDOW_GROUP: RibbonGroup = { name: 'Window', buttons: [
  b('rb-prefs', 'Preferences', 'settings', 'Preferences (Ctrl+,)', { action: 'app:preferences' }),
  b('rb-reset-layout', 'Reset Layout', 'layoutReset', 'Restore the default panel layout', { action: 'window:reset-layout' }),
  b('rb-ui-down', 'Smaller UI', 'scaleDown', 'Smaller UI (Ctrl+-)', { action: 'view:ui-scale-down' }, undefined, undefined, 'UI scale'),
  b('rb-ui-up', 'Larger UI', 'scaleUp', 'Larger UI (Ctrl+=)', { action: 'view:ui-scale-up' }, undefined, undefined, 'UI scale'),
] };

/**
 * Section buttons the ribbon's Duplicate runs: "Duplicate", "Copy", "Duplicate Mob", "Duplicate Selected Block".
 * Longer labels such as "Copy Sound Key" or "Copy to Pack" are other actions and must not match.
 */
export const DUPLICATE_LABEL = /^(Duplicate|Copy|Dup)(\s+(selected\s+)?\w+)?$/i;

export const RIBBON_GROUPS: Record<RibbonWorkspace, RibbonGroup[]> = {
  mod: [
    { name: 'Project', buttons: [
      b('rb-open', 'Open Folder', 'folderOpen', 'Open a Mod or GameSet folder (Ctrl+O)', { command: 'mod.project.openFolder' }),
      b('rb-gameset', 'Load GameSet', 'gameset', 'Load the base GameSet (Mods/GameSets/Default)', { command: 'mod.project.loadGameSet' }),
    ] },
    { name: 'Entity', buttons: [
      b('rb-new', 'New', 'plus', 'Create a new entry in this section', { command: 'mod.entry.new' }, undefined, undefined, 'Create'),
      b('rb-dup', 'Duplicate', 'duplicate', 'Duplicate the selected entry', { command: 'mod.entry.duplicate' }, undefined, undefined, 'Create'),
      b('rb-del', 'Delete', 'trash', 'Delete the selected entry', { command: 'mod.entry.delete' }, undefined, undefined, 'Create'),
      b('rb-up', 'Move Up', 'moveUp', 'Move the selected entry up', { command: 'mod.entry.moveUp' }, undefined, undefined, 'Order'),
      b('rb-down', 'Move Down', 'moveDown', 'Move the selected entry down', { command: 'mod.entry.moveDown' }, undefined, undefined, 'Order'),
    ] },
    { name: 'Inspector', buttons: [
      b('rb-raw', 'Raw JSON', 'json', 'Show the raw JSON of the selected entry', { command: 'mod.inspector.rawJson' }),
      b('rb-wiki', 'Wiki', 'exportZip', 'Generate MediaWiki infobox source & 600px 3D PNG for the selected entry', { command: 'mod.inspector.wiki' }),
      b('rb-reset', 'Reset Default', 'reset', 'Reset the view or value to its default', { command: 'mod.inspector.reset' }),
      b('rb-mesh', 'Edit 3D Mesh', 'mesh3d', 'Open the selected block in 3D Design', { command: 'mod.inspector.edit3d' }),
    ] },
    { name: 'Simulate', buttons: [
      b('rb-inactive', 'Active / Off', 'power', 'Preview the Inactive (unpowered) texture', { command: 'mod.preview.inactive' }, undefined, undefined, 'State'),
      b('rb-wire', 'Wireframe', 'wireframe', 'Wireframe preview', { command: 'mod.preview.wireframe' }, undefined, undefined, 'Display'),
      b('rb-turn', 'Turntable', 'turntable', 'Spin the preview', { command: 'mod.preview.turntable' }, undefined, undefined, 'Display'),
      b('rb-door', 'Test Door', 'door', 'Slide the door open and closed', { command: 'mod.preview.doorTest' }, undefined, undefined, 'State'),
    ] },
    { name: 'Validate', buttons: [
      b('rb-atlas', 'Rebuild Atlases', 'atlas', 'Recompile the texture atlases from the current blocks', { command: 'mod.validate.rebuildAtlases' }),
      b('rb-schema', 'Schema Rules', 'check', 'Spacebox v0.1.5.1 field and schema rules', { command: 'mod.validate.schemaRules' }),
    ] },
    { name: 'Package', buttons: [
      b('rb-save', 'Save Folder', 'save', 'Write the mod folder to disk (Ctrl+S)', { command: 'mod.package.save' }),
      b('rb-zip', 'Export .zip', 'exportZip', 'Export the mod pack as a .zip', { command: 'mod.package.exportZip' }),
      b('rb-wikipack', 'Wiki Pack', 'json', 'Generate MediaWiki pages, 3D PNGs & Special:Import XML archive', { command: 'mod.package.wikiPack' }),
      b('rb-sync', 'Sync to Ships', 'sync', 'Merge the open mod\'s blocks into the Ship Builder palette', { command: 'mod.package.syncToShips' }),
    ] },
    { name: 'View', buttons: [
      b('rb-mod-nav', 'Section List', 'panelLeft', 'Show or fold the section list (it folds by itself on narrow windows)', { command: 'mod.layout.nav' }, undefined, undefined, 'Layout'),
    ] },
    WINDOW_GROUP,
  ],
  studio: [
    { name: 'Mode', buttons: [
      b('rb-mode-edit', 'Edit UV/Mesh', 'editMode', 'Edit mode: parts, faces and UV rectangles', { command: 'studio.mode.edit' }),
      b('rb-mode-paint', 'Paint 2D/3D', 'paintMode', 'Paint mode: brushes on the texture and the model', { command: 'studio.mode.paint' }),
    ] },
    { name: 'Create', buttons: [
      b('rb-st-new', 'New Block', 'plus', 'Create a new 3D block from starter presets', { command: 'studio.block.new' }, undefined, undefined, 'Block'),
      b('rb-cube', '+ Cube', 'cube', 'Add a box part', { command: 'studio.part.addBox' }, undefined, undefined, 'Parts'),
      b('rb-cyl', '+ Cylinder', 'cylinder', 'Add a cylinder part', { command: 'studio.part.addCylinder' }, undefined, undefined, 'Parts'),
      b('rb-st-dup', 'Duplicate', 'duplicate', 'Duplicate the selected part (Ctrl+D)', { command: 'studio.part.duplicate' }, undefined, undefined, 'Parts'),
      b('rb-st-del', 'Delete', 'trash', 'Delete the selected part', { command: 'studio.part.delete' }, undefined, undefined, 'Parts'),
      b('rb-imp-obj', 'Import .obj', 'importObj', 'Import an .obj mesh or a .png texture', { command: 'studio.import' }, undefined, undefined, 'Import'),
      b('rb-imp-bb', 'Import .bbmodel', 'importBb', 'Import a Blockbench .bbmodel', { command: 'studio.import' }, undefined, undefined, 'Import'),
    ] },
    { name: 'Transform', buttons: [
      b('rb-move', 'Move', 'move', 'Move the selected part [1]', { command: 'studio.tool.translate' }),
      b('rb-resize', 'Resize', 'resize', 'Resize the selected part [2]', { command: 'studio.tool.scale' }),
      b('rb-rotate', 'Rotate', 'rotate', 'Rotate around the pivot [3]', { command: 'studio.tool.rotate' }),
      b('rb-pivot', 'Pivot', 'pivot', 'Move the pivot point [4]', { command: 'studio.tool.pivot' }),
      b('rb-space', 'World / Local', 'rotate', 'Toggle World / Local gizmo axes [X]', { command: 'studio.gizmo.space' }, undefined, undefined, 'Options'),
      b('rb-snap', 'Snap', 'grid', 'Snap parts to the grid (pick the step next to Snap in the viewport; hold Ctrl while dragging to invert)', { command: 'studio.snap' }, undefined, undefined, 'Options'),
    ] },
    { name: 'Arrange', buttons: [
      b('rb-mx', 'Mirror X', 'mirror', 'Mirror the part on X', { command: 'studio.part.mirrorX' }, undefined, undefined, 'Mirror'),
      b('rb-my', 'Mirror Y', 'mirror', 'Mirror the part on Y', { command: 'studio.part.mirrorY' }, undefined, undefined, 'Mirror'),
      b('rb-mz', 'Mirror Z', 'mirror', 'Mirror the part on Z', { command: 'studio.part.mirrorZ' }, undefined, undefined, 'Mirror'),
      b('rb-floor', 'Floor', 'floor', 'Drop the part onto the block floor', { command: 'studio.part.floor' }, undefined, undefined, 'Place'),
      b('rb-bake', 'Bake', 'bake', 'Bake the rotation into the geometry', { command: 'studio.part.bakeRotation' }, undefined, undefined, 'Place'),
    ] },
    { name: 'UV', buttons: [
      b('rb-autouv', 'Auto-UV', 'autoUv', 'Lay out UV islands (pixels kept)', { command: 'studio.uv.auto' }),
      b('rb-boxnet', 'Box Net', 'boxNet', 'Switch the selected box to Box UV (one unfolded net)', { command: 'studio.uv.boxNet' }),
    ] },
    { name: 'Stamp', buttons: [
      b('rb-bevel', 'Bevel', 'bevel', 'Stamp a bevel on the selected part', { command: 'studio.stamp.bevel' }),
      b('rb-rivets', 'Rivets', 'rivets', 'Stamp rivets', { command: 'studio.stamp.rivets' }),
      b('rb-hazard', 'Hazard', 'hazard', 'Stamp hazard stripes', { command: 'studio.stamp.hazard' }),
      b('rb-geninactive', 'Gen Inactive', 'genInactive', 'Generate the dimmed Inactive layer from Active', { command: 'studio.layer.generateInactive' }, undefined, undefined, 'Layers'),
    ] },
    { name: 'Layer', buttons: [
      b('rb-l-on', 'Active', 'layerActive', 'Paint the Active (powered) layer', { command: 'studio.layer.active' }),
      b('rb-l-off', 'Inactive', 'layerInactive', 'Paint the Inactive (unpowered) layer', { command: 'studio.layer.inactive' }),
      b('rb-l-em', 'Emissions', 'layerEmissions', 'Paint the glow mask', { command: 'studio.layer.emissions' }),
    ] },
    { name: 'View', buttons: [
      b('rb-uvpane', 'UV Pane', 'uvPane', 'Show or hide the 2D UV / pixel pane', { action: 'studio:toggle-uv-pane' }, `${S}.st-main.uv-hidden`, true),
      b('rb-balanced', 'Balanced Split', 'balancedSplit', 'Keep the texture editor and the 3D view sharing the centre as the window changes size (double-click the divider for half and half)', { command: 'studio.layout.balanced' }, undefined, undefined, 'Layout'),
      b('rb-side-left', 'Left Panels', 'panelLeft', 'Show or fold the left panels (they fold by themselves on narrow windows)', { command: 'studio.side.left' }, undefined, undefined, 'Layout'),
      b('rb-side-right', 'Right Panels', 'panelRight', 'Show or fold the right panels (they fold by themselves on narrow windows)', { command: 'studio.side.right' }, undefined, undefined, 'Layout'),
    ] },
    { name: 'Camera', buttons: [
      b('rb-cam-home', 'Home', 'home', 'Isometric home view', { command: 'studio.camera.home' }),
      b('rb-cam-front', 'Front', 'viewFront', 'Front view', { command: 'studio.camera.front' }),
      b('rb-cam-top', 'Top', 'viewTop', 'Top view', { command: 'studio.camera.top' }),
      b('rb-cam-side', 'Side', 'viewSide', 'Side view', { command: 'studio.camera.side' }),
    ] },
    { name: 'Display', buttons: [
      b('rb-st-wire', 'Wireframe', 'wireframe', 'Wireframe overlay', { command: 'studio.display.wireframe' }),
      b('rb-st-grid', 'Grid', 'grid', 'Floor grid', { command: 'studio.display.grid' }),
      b('rb-st-cell', 'Cell Bounds', 'cellBounds', '1x1x1 Spacebox cell box', { command: 'studio.display.cellBounds' }),
      b('rb-st-spin', 'Turntable', 'turntable', 'Turntable spin', { command: 'studio.display.turntable' }),
      b('rb-st-state', 'Active / Off', 'power', 'Preview Active vs Inactive texture [T]', { command: 'studio.display.previewState' }, undefined, undefined, 'Block state'),
      b('rb-st-door', 'Test Door', 'door', 'Slide the door open and closed', { command: 'studio.display.doorTest' }, undefined, undefined, 'Block state'),
    ] },
    { name: 'Export', buttons: [
      b('rb-exp-obj', 'Export .obj', 'exportObj', 'Download .obj + .png of this block', { command: 'studio.export.obj' }),
      b('rb-exp-bb', 'Export .bbmodel', 'exportBb', 'Download a Blockbench .bbmodel', { command: 'studio.export.bbmodel' }),
      b('rb-exp-mod', 'Export Mod .zip', 'exportMod', 'Export the whole mod pack as a Spacebox Extension', { command: 'studio.export.modZip' }),
    ] },
    WINDOW_GROUP,
  ],
  ships: [
    { name: 'Source', buttons: [
      b('rb-structure', 'Open Structure', 'openStructure', 'Open .schem, .litematic, .nbt or .sbs', { command: 'ships.source.open' }),
      b('rb-generate', 'Generate 3D', 'generate', 'Generate a structure from a formula, SDF or fractal', { command: 'ships.source.generate' }),
      b('rb-demo', 'Demo Ship', 'ship', 'Load the demo ship', { command: 'ships.source.demo' }),
    ] },
    { name: 'Tool', buttons: [
      b('rb-remap', 'Remap', 'remap', 'Click a block to pick its source type', { command: 'ships.tool.remap' }),
      b('rb-place', 'Place', 'place', 'Attach the selected Spacebox block', { command: 'ships.tool.place' }),
      b('rb-erase', 'Erase', 'erase', 'Remove blocks', { command: 'ships.tool.erase' }),
    ] },
    { name: 'History', buttons: [
      b('rb-sh-undo', 'Undo', 'undo', 'Undo the last ship edit (Ctrl+Z)', { command: 'ships.history.undo' }),
      b('rb-sh-redo', 'Redo', 'redo', 'Redo (Ctrl+Y)', { command: 'ships.history.redo' }),
    ] },
    { name: 'Shape', buttons: [
      b('rb-hollow', 'Hollow', 'hollow', 'Keep only the shell of the structure', { command: 'ships.shape.hollow' }, undefined, undefined, 'Cross-section'),
      b('rb-crop', 'Reset Crop', 'resetCrop', 'Reset the crop box', { command: 'ships.shape.resetCrop' }, undefined, undefined, 'Cross-section'),
      b('rb-flip', 'Mirror Z', 'mirror', 'Mirror the structure front to back', { command: 'ships.shape.mirror' }, undefined, undefined, 'Mirror'),
    ] },
    { name: 'View', buttons: [
      b('rb-spin', 'Auto-Rotate', 'turntable', 'Turntable', { command: 'ships.view.autoRotate' }),
      b('rb-fit', 'Fit', 'fit', 'Fit the structure (F)', { command: 'ships.view.fit' }, undefined, undefined, 'Camera'),
      b('rb-front', 'Front', 'viewFront', 'Front view', { command: 'ships.view.front' }, undefined, undefined, 'Camera'),
      b('rb-top', 'Top', 'viewTop', 'Top view', { command: 'ships.view.top' }, undefined, undefined, 'Camera'),
      b('rb-side', 'Side', 'viewSide', 'Side view', { command: 'ships.view.side' }, undefined, undefined, 'Camera'),
      b('rb-iso', 'Iso', 'viewIso', 'Isometric view', { command: 'ships.view.iso' }, undefined, undefined, 'Camera'),
      b('rb-sh-source', 'Source List', 'panelLeft', 'Show or fold the list of blocks in the structure', { command: 'ships.layout.sourceList' }, undefined, undefined, 'Layout'),
      b('rb-sh-settings', 'Settings Column', 'panelRight', 'Show or fold the block picker and settings column', { command: 'ships.layout.settings' }, undefined, undefined, 'Layout'),
    ] },
    { name: 'Export', buttons: [
      b('rb-saveprof', 'Save Profile', 'saveProfile', 'Save the block mapping profile', { command: 'ships.export.saveProfile' }, undefined, undefined, 'Profile'),
      b('rb-loadprof', 'Load Profile', 'loadProfile', 'Load a block mapping profile', { command: 'ships.export.loadProfile' }, undefined, undefined, 'Profile'),
      b('rb-sbs', 'Export .sbs', 'exportSbs', 'Export the Spacebox ship blueprint', { command: 'ships.export.sbs' }, undefined, undefined, 'Blueprint'),
    ] },
    WINDOW_GROUP,
  ],
};

export interface RibbonTab { name: string; icon: string; color: string; groups: string[] }

/** Ribbon tabs per workspace: each tab shows a set of groups (a group may sit on more than one tab). */
export const RIBBON_TABS: Record<RibbonWorkspace, ReadonlyArray<RibbonTab>> = {
  mod: [
    { name: 'Edit', icon: 'editMode', color: '#e0a526', groups: ['Project', 'Entity', 'Inspector'] },
    { name: 'Blocks & 3D', icon: 'cube', color: '#3fa7e8', groups: ['Entity', 'Inspector', 'Simulate'] },
    { name: 'Validate & Inspect', icon: 'check', color: '#68b86a', groups: ['Validate', 'Inspector'] },
    { name: 'Package & Sync', icon: 'exportZip', color: '#bc8cff', groups: ['Package', 'Project'] },
    { name: 'View', icon: 'viewIso', color: '#8c8c96', groups: ['View', 'Simulate', 'Window'] },
  ],
  studio: [
    { name: 'Model', icon: 'cube', color: '#3fa7e8', groups: ['Mode', 'Create', 'Transform', 'UV', 'Export'] },
    { name: 'UV & Paint', icon: 'paintMode', color: '#e0a526', groups: ['Mode', 'UV', 'Layer', 'Stamp', 'View'] },
    { name: 'Construct & Stamp', icon: 'bevel', color: '#d9822b', groups: ['Create', 'Arrange', 'Stamp'] },
    { name: 'Inspect', icon: 'search', color: '#68b86a', groups: ['Camera', 'Display', 'Layer'] },
    { name: 'View', icon: 'viewIso', color: '#8c8c96', groups: ['View', 'Camera', 'Display', 'Window'] },
  ],
  ships: [
    { name: 'Structure', icon: 'ship', color: '#3fb97a', groups: ['Source', 'Export', 'History'] },
    { name: 'Sculpt & Place', icon: 'place', color: '#3fa7e8', groups: ['Tool', 'History'] },
    { name: 'Cross-Section & Hollow', icon: 'hollow', color: '#d9822b', groups: ['Shape'] },
    { name: 'View', icon: 'viewIso', color: '#8c8c96', groups: ['View', 'Window'] },
  ],
};

/** Ribbon look and content, kept in localStorage. */
export interface RibbonPrefs {
  size: 'compact' | 'regular';
  buttons: 'icons' | 'labels';
  /** Show only the tab strip; a tab click opens the tools until the next command. */
  tabsOnly: boolean;
  highlightActive: boolean;
  /** Command search filters the ribbon's buttons instead of only the dropdown list. */
  searchInRibbon: boolean;
  /** `ws:Group` keys of hidden clusters. */
  hiddenGroups: string[];
  /** Ids of unpinned buttons (still listed in their cluster's dropdown). */
  hiddenButtons: string[];
  /** `ws:Tab` keys of hidden toolbar tabs. */
  hiddenTabs: string[];
}

export const DEFAULT_RIBBON_PREFS: RibbonPrefs = {
  size: 'regular', buttons: 'labels', tabsOnly: false, highlightActive: true, searchInRibbon: false, hiddenGroups: [], hiddenButtons: [], hiddenTabs: [],
};

const RIBBON_PREFS_KEY = 'sbx.ribbon.v1';

const freshPrefs = (p: Partial<RibbonPrefs> = {}): RibbonPrefs => ({
  ...DEFAULT_RIBBON_PREFS, ...p,
  hiddenGroups: (p.hiddenGroups ?? []).slice(), hiddenButtons: (p.hiddenButtons ?? []).slice(), hiddenTabs: (p.hiddenTabs ?? []).slice(),
});

export function loadRibbonPrefs(): RibbonPrefs {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(RIBBON_PREFS_KEY);
    if (raw) return freshPrefs(JSON.parse(raw) as Partial<RibbonPrefs>);
  } catch { /* storage unavailable or bad JSON */ }
  return freshPrefs();
}

export function saveRibbonPrefs(p: RibbonPrefs): void {
  try { localStorage.setItem(RIBBON_PREFS_KEY, JSON.stringify(p)); } catch { /* storage unavailable */ }
}

/** Keyboard shortcut shown in a cluster dropdown, taken from the button's tooltip ("[1]", "(Ctrl+D)"). */
export function shortcutOf(btn: RibbonButton): string {
  const m = /\[([^\]]{1,6})\]/.exec(btn.title) ?? /\(((?:Ctrl|Shift|Alt)\+[^)]+|[A-Z])\)/.exec(btn.title);
  return m ? m[1]! : '';
}

export interface RibbonOptions {
  /** Workspace chosen in the switcher. */
  onWorkspace: (ws: RibbonWorkspace) => void;
  /** Menu-style actions (`file:open-folder`, `studio:toggle-uv-pane`, `app:preferences`, ...). */
  onAction: (action: string) => void;
  onStatus?: (msg: string) => void;
  /** Where `find` targets are searched for each workspace (defaults to the workspace pane). */
  scopeFor?: (ws: RibbonWorkspace) => HTMLElement | null;
  /** Document used for selectors (tests pass a mock). */
  doc?: Pick<Document, 'querySelector'>;
  /** Initial look (defaults to the stored preferences). */
  prefs?: RibbonPrefs;
  /** Called after the user changes the look from the ribbon itself (menus, pins, double-click). */
  onPrefsChange?: (p: RibbonPrefs) => void;
  /** Element placed at the right end of the tab strip after each render (the command search box). */
  searchEl?: HTMLElement | null;
  /** Where `{ command }` targets are looked up (defaults to `appCommands`). */
  commands?: CommandRegistry;
}

/**
 * Panel controls the ribbon replaces: hidden with `display:none` but kept in the DOM (tests and handlers use them).
 * Elements can also opt in with the `rb-hook` class.
 */
export const RIBBON_HOOK_IDS: readonly string[] = [
  'it-new-item-btn', 'it-dup-item-btn', 'it-del-item-btn', 'it-move-up-btn', 'it-move-down-btn',
  'pr-new-btn', 'pr-dup-btn', 'pr-del-btn', 'mo-new-btn', 'mo-dup-btn', 'mo-del-btn',
  'tut-new-tutorial-btn', 'tut-dup-btn', 'tut-delete-btn',
  'ov-raw-json-btn', 'pl-raw-json-btn', 'it-raw-json-btn', 'pr-raw-json-btn', 'rcp-raw-json-btn', 'dis-raw-json-btn',
  'lt-raw-json-btn', 'mo-raw-json-btn', 'gen-raw-json-btn', 'tut-raw-json-btn', 'tp-raw-json-btn',
];

/** CSS that hides the hook controls. */
export const RIBBON_HOOK_CSS = `${RIBBON_HOOK_IDS.map((id) => `#ws-mod #${id}`).join(', ')}, .rb-hook { display: none !important; }`;

const HOOK_ID_SET = new Set(RIBBON_HOOK_IDS);

const textOf = (el: Element): string => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
/** Attribute text back to plain text (test DOMs keep entities as written). */
const unesc = (t: string | undefined) => t?.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** Visible on screen; a control inside a hidden `.rb-hook` wrapper counts as visible when the wrapper's parent is. */
const visible = (el: Element): boolean => {
  const hook = ((el as HTMLElement).closest?.('.rb-hook') as HTMLElement | null) ?? (HOOK_ID_SET.has((el as HTMLElement).id) ? el as HTMLElement : null);
  const probe = (hook?.parentElement ?? el) as HTMLElement;
  return typeof probe.offsetParent === 'undefined' || probe.offsetParent !== null || probe.getClientRects?.().length > 0;
};

/**
 * Finds a visible, enabled button (or, with `checkbox`, a label) inside `scope` whose text or title matches `re`. The
 * Mod IDE's Entity, Inspector and Simulate commands use it to reach the open section's own buttons.
 */
export function findWorkspaceControl(scope: ParentNode | null, re: RegExp, checkbox = false): HTMLElement | null {
  if (!scope) return null;
  const els = Array.from(scope.querySelectorAll<HTMLElement>(checkbox ? 'label' : 'button'));
  for (const el of els) {
    if (el.closest?.('#app-ribbon')) continue;
    if ((el as HTMLButtonElement).disabled || !visible(el)) continue;
    const t = textOf(el);
    if (re.test(t) || re.test((el as HTMLElement).title ?? '')) return el;
  }
  return null;
}

const PIN_SVG = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2h4l-.5 4 2.5 2.5H4L6.5 6z"/><path d="M8 8.5V14"/></svg>';

const isInsideNode = (node: EventTarget | null, root: HTMLElement): boolean => {
  if (!node || typeof node !== 'object') return false;
  if (typeof root.contains === 'function') return root.contains(node as Node);
  for (let cur = node as HTMLElement | null; cur; cur = cur.parentElement ?? null) {
    if (cur === root) return true;
  }
  return false;
};

export class Ribbon {
  private ws: RibbonWorkspace = 'mod';
  private menuOpen = false;
  private tabByWs: Record<RibbonWorkspace, string> = { mod: 'Edit', studio: 'Model', ships: 'Structure' };
  private prefs: RibbonPrefs;
  private peek = false;
  private query = '';
  private pluginButtons: PluginRibbonButtonSpec[] = [];
  private inactiveButtonIds = new Set<string>();
  /** Open popup: the Toolbar Tabs menu or a cluster's command dropdown. */
  private popup: { kind: 'tabs' } | { kind: 'cluster'; group: string } | null = null;
  private popupX = 0;

  constructor(private root: HTMLElement, private opts: RibbonOptions) {
    this.root.classList.add('app-ribbon');
    this.prefs = freshPrefs(opts.prefs ?? loadRibbonPrefs());
    this.render();
    this.root.addEventListener('click', (e) => this.onClick(e));
    this.root.addEventListener('dblclick', (e) => {
      const tab = (e.target as HTMLElement).closest?.('button') as HTMLButtonElement | null;
      if (tab?.dataset.rbTab) this.toggleCollapsed();
    });
    this.root.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.openPopup({ kind: 'tabs' }, (e as MouseEvent).clientX ?? 0);
    });
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('mousedown', (e) => {
        if (isInsideNode(e.target, this.root)) return;
        if (this.menuOpen) this.setMenuOpen(false);
        if (this.popup) { this.popup = null; this.render(); }
      });
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || (!this.menuOpen && !this.popup)) return;
        e.preventDefault?.();
        if (this.menuOpen) {
          this.setMenuOpen(false);
          (this.root.querySelector('[data-rb="ws-menu"]') as HTMLElement | null)?.focus?.();
        }
        if (this.popup) { this.popup = null; this.render(); }
      });
    }
  }

  /** Opens or closes the workspace switcher menu without re-rendering the ribbon. */
  private setMenuOpen(open: boolean): void {
    this.menuOpen = open;
    this.root.querySelector('#ribbon-ws-menu')?.classList.toggle('open', open);
    (this.root.querySelector('[data-rb="ws-menu"]') as HTMLElement | null)?.setAttribute?.('aria-expanded', String(open));
  }

  /** Updates dynamic plugin buttons and hides buttons belonging to inactive built-in plugins (e.g. `#rb-wiki`, `#rb-wikipack`). */
  setPluginButtons(buttons: PluginRibbonButtonSpec[], inactiveButtonIds: Iterable<string> = []): void {
    this.pluginButtons = buttons.slice();
    this.inactiveButtonIds = new Set(inactiveButtonIds);
    this.render();
  }

  private groupsFor(ws: RibbonWorkspace): RibbonGroup[] {
    const out: RibbonGroup[] = RIBBON_GROUPS[ws]
      .map((g) => ({
        name: g.name,
        buttons: g.buttons.filter((btn) => !this.inactiveButtonIds.has(btn.id)),
      }))
      .filter((g) => g.buttons.length > 0);

    for (const spec of this.pluginButtons) {
      if (spec.workspace !== ws || this.inactiveButtonIds.has(spec.button.id)) continue;
      let grp = out.find((g) => g.name === spec.group);
      if (!grp) {
        grp = { name: spec.group, buttons: [] };
        out.push(grp);
      }
      if (!grp.buttons.some((b) => b.id === spec.button.id)) {
        grp.buttons.push(spec.button);
      }
    }
    return out;
  }

  get workspace(): RibbonWorkspace { return this.ws; }
  get activeTab(): string { return this.tabByWs[this.ws]; }
  get preferences(): RibbonPrefs { return freshPrefs(this.prefs); }

  setWorkspace(ws: RibbonWorkspace): void {
    if (ws === this.ws && this.root.querySelector('.rb-groups')) { this.refresh(); return; }
    this.ws = ws;
    this.menuOpen = false;
    this.popup = null;
    this.render();
  }

  /** Tabs of the current workspace that are not hidden (at least one always stays). */
  visibleTabs(): RibbonTab[] {
    const all = RIBBON_TABS[this.ws];
    const shown = all.filter((t) => !this.prefs.hiddenTabs.includes(`${this.ws}:${t.name}`));
    return shown.length ? shown : [all[0]!];
  }

  /** Shows the groups of a ribbon tab of the current workspace. */
  setTab(name: string): void {
    if (!RIBBON_TABS[this.ws].some((t) => t.name === name)) return;
    this.tabByWs[this.ws] = name;
    if (this.prefs.tabsOnly) this.peek = true;
    this.render();
  }

  /** Applies new look/content preferences (from the Preferences dialog). */
  applyPrefs(p: RibbonPrefs): void {
    this.prefs = freshPrefs(p);
    this.peek = false;
    this.render();
  }

  private changePrefs(patch: Partial<RibbonPrefs>): void {
    this.prefs = freshPrefs({ ...this.prefs, ...patch });
    saveRibbonPrefs(this.prefs);
    this.opts.onPrefsChange?.(this.preferences);
    this.render();
  }

  toggleCollapsed(): void {
    this.peek = false;
    this.changePrefs({ tabsOnly: !this.prefs.tabsOnly });
  }

  /** Pins (shows on the ribbon) or unpins (dropdown only) a command. */
  togglePin(id: string): void {
    const hidden = this.prefs.hiddenButtons.includes(id);
    this.changePrefs({ hiddenButtons: hidden ? this.prefs.hiddenButtons.filter((x) => x !== id) : [...this.prefs.hiddenButtons, id] });
  }

  isPinned(id: string): boolean { return !this.prefs.hiddenButtons.includes(id); }

  /** Shows or hides a toolbar tab of the current workspace. */
  toggleTab(name: string): void {
    const key = `${this.ws}:${name}`;
    const hidden = this.prefs.hiddenTabs.includes(key);
    const next = hidden ? this.prefs.hiddenTabs.filter((k) => k !== key) : [...this.prefs.hiddenTabs, key];
    if (!hidden && RIBBON_TABS[this.ws].every((t) => next.includes(`${this.ws}:${t.name}`))) return; // keep one tab
    if (!hidden && this.tabByWs[this.ws] === name) {
      const other = RIBBON_TABS[this.ws].find((t) => !next.includes(`${this.ws}:${t.name}`));
      if (other) this.tabByWs[this.ws] = other.name;
    }
    this.changePrefs({ hiddenTabs: next });
  }

  /** Restores default tabs, pinned commands and clusters. */
  resetToolbar(): void {
    this.peek = false;
    this.changePrefs({ hiddenTabs: [], hiddenButtons: [], hiddenGroups: [], tabsOnly: false });
  }

  /** Narrows the ribbon to buttons matching a search (empty restores the tab). */
  filter(query: string): void {
    this.query = query.trim().toLowerCase();
    this.render();
  }

  private openPopup(p: Ribbon['popup'], x: number): void {
    this.popup = p;
    this.popupX = x;
    this.render();
  }

  private doc(): Pick<Document, 'querySelector'> {
    return this.opts.doc ?? document;
  }

  private scope(): HTMLElement | null {
    return this.opts.scopeFor?.(this.ws) ?? (this.doc().querySelector(`#ws-${this.ws}`) as HTMLElement | null);
  }

  /** Groups shown now: the active tab's (clusters stay even when every command is unpinned); a search shows matches. */
  visibleGroups(): RibbonGroup[] {
    const all = this.groupsFor(this.ws);
    const hiddenBtn = new Set(this.prefs.hiddenButtons);
    if (this.query) {
      const words = this.query.split(/\s+/);
      return all.map((g) => ({
        name: g.name,
        buttons: g.buttons.filter((btn) => words.every((w) => `${btn.label} ${btn.title} ${g.name}`.toLowerCase().includes(w))),
      })).filter((g) => g.buttons.length);
    }
    const tabs = this.visibleTabs();
    const tab = tabs.find((t) => t.name === this.tabByWs[this.ws]) ?? tabs[0]!;
    const knownGroupNames = new Set(RIBBON_TABS[this.ws].flatMap((t) => t.groups));
    const extraPluginGroupNames = all
      .map((g) => g.name)
      .filter((n) => !knownGroupNames.has(n));
    const candidateNames = [...tab.groups, ...extraPluginGroupNames];
    return candidateNames
      .filter((n) => !this.prefs.hiddenGroups.includes(`${this.ws}:${n}`))
      .map((n) => all.find((g) => g.name === n))
      .filter((g): g is RibbonGroup => Boolean(g))
      .map((g) => ({ name: g.name, buttons: g.buttons.filter((btn) => !hiddenBtn.has(btn.id)) }));
  }

  private popupHtml(): string {
    const pop = this.popup;
    if (!pop) return '';
    const style = `style="left:${Math.max(0, this.popupX - 20)}px"`;
    if (pop.kind === 'tabs') {
      const p = this.prefs;
      return `
      <div class="rb-pop rb-tabs-menu" id="ribbon-tabs-menu" role="menu" ${style}>
        <div class="rb-pop-h">Toolbar tabs</div>
        ${RIBBON_TABS[this.ws].map((t) => {
          const on = !p.hiddenTabs.includes(`${this.ws}:${t.name}`);
          return `<button type="button" data-rb-toggle-tab="${escapeHtml(t.name)}" class="${on ? 'on' : ''}"><span class="rb-ck">${on ? '&#10003;' : ''}</span><span class="rb-tab-ic" style="color:${t.color}">${ribbonIconSvg(t.icon, 14)}</span>${escapeHtml(t.name)}</button>`;
        }).join('')}
        <hr />
        <button type="button" data-rb="toggle-collapse" class="${p.tabsOnly ? 'on' : ''}"><span class="rb-ck">${p.tabsOnly ? '&#10003;' : ''}</span>Ribbon Tabs Only</button>
        <button type="button" data-rb="customize"><span class="rb-ck">${ribbonIconSvg('settings', 12)}</span>Customize Toolbar...</button>
        <button type="button" data-rb="reset-toolbar"><span class="rb-ck">${ribbonIconSvg('reset', 12)}</span>Reset Toolbar</button>
      </div>`;
    }
    const g = this.groupsFor(this.ws).find((x) => x.name === pop.group);
    if (!g) return '';
    let lastCat = '';
    const rows = g.buttons.map((btn) => {
      const cat = btn.cat ?? g.name;
      const head = cat !== lastCat ? `<div class="rb-pop-h">${escapeHtml(cat)}</div>` : '';
      lastCat = cat;
      const pinned = this.isPinned(btn.id);
      return `${head}<div class="rb-cm-row" data-rb-run="${btn.id}" title="${escapeHtml(btn.title)}">
          ${ribbonIconSvg(btn.icon, 16)}<span class="rb-cm-label">${escapeHtml(btn.label)}</span><kbd>${escapeHtml(shortcutOf(btn))}</kbd>
          <button type="button" class="rb-pin${pinned ? ' on' : ''}" data-rb-pin="${btn.id}" title="${pinned ? 'Unpin from the ribbon' : 'Pin to the ribbon'}">${PIN_SVG}</button>
        </div>`;
    }).join('');
    return `
      <div class="rb-pop rb-cluster-menu" id="ribbon-cluster-menu" data-cluster="${escapeHtml(g.name)}" role="menu" ${style}>
        ${rows}
        <div class="rb-pop-foot">Pinned commands show on the ribbon. Hover a row to pin or unpin it.</div>
      </div>`;
  }

  private render(): void {
    const meta = RIBBON_WORKSPACES.find((w) => w.ws === this.ws)!;
    const groups = this.visibleGroups();
    const p = this.prefs;
    const cls = this.root.classList;
    cls.toggle('rb-compact', p.size === 'compact');
    cls.toggle('rb-icons-only', p.buttons === 'icons');
    cls.toggle('rb-collapsed', p.tabsOnly && !this.peek && !this.query);
    cls.toggle('rb-no-highlight', !p.highlightActive);
    this.root.dataset.ws = this.ws;
    if (this.root.style) this.root.style.setProperty?.('--ws-accent', meta.color);
    const tabs = this.visibleTabs();
    if (!tabs.some((t) => t.name === this.tabByWs[this.ws])) this.tabByWs[this.ws] = tabs[0]!.name;
    this.root.innerHTML = `
      <div class="rb-switcher" id="ribbon-ws-switcher" title="Switch workspace">
        <button type="button" class="rb-ws-tile" data-rb="ws-menu" aria-haspopup="menu" aria-expanded="${this.menuOpen}" style="--ws-accent:${meta.color}">
          <span class="rb-ws-ic" style="color:${meta.color}">${ribbonIconSvg(meta.icon, 26)}</span>
          <b>${meta.short}</b>
          <small>Workspace &#9662;</small>
        </button>
        <div class="rb-ws-menu${this.menuOpen ? ' open' : ''}" id="ribbon-ws-menu">
          ${RIBBON_WORKSPACES.map((w) => `
            <button type="button" class="rb-ws-opt${w.ws === this.ws ? ' on' : ''}" data-rb-ws="${w.ws}">
              <span style="color:${w.color}">${ribbonIconSvg(w.icon, 28)}</span>
              <span><b>${w.title}</b><small>${w.desc}</small></span>
            </button>`).join('')}
        </div>
      </div>
      <div class="rb-body">
        <div class="rb-tabs rb-tabstrip" role="tablist">
          ${tabs.map((t) => `<button type="button" role="tab" class="rb-tab${t.name === this.tabByWs[this.ws] && !this.query ? ' on' : ''}" data-rb-tab="${escapeHtml(t.name)}" title="${escapeHtml(t.name)} (double-click to show only the tabs)">${escapeHtml(t.name)}</button>`).join('')}
          <button type="button" class="rb-tabs-plus-btn rb-tab-add" data-rb="tabs-menu" title="Toolbar tabs">+</button>
          ${this.query ? `<span class="rb-search-note">Search: "${escapeHtml(this.query)}"</span>` : ''}
        </div>
        <div class="rb-groups">
          ${groups.map((g) => `
            <div class="rb-group" data-group="${escapeHtml(g.name)}">
              <div class="rb-btns">
                ${g.buttons.map((btn) => `
                  <button type="button" class="rb-btn" id="${btn.id}" data-rb-id="${btn.id}" title="${escapeHtml(btn.title)}">
                    ${ribbonIconSvg(btn.icon, p.size === 'compact' ? 18 : 22)}
                    <span>${escapeHtml(btn.label)}</span>
                  </button>`).join('')}
              </div>
              <button type="button" class="rb-group-name" data-rb-cluster="${escapeHtml(g.name)}" title="All ${escapeHtml(g.name)} commands">${escapeHtml(g.name)} &#9662;</button>
            </div>`).join('')}
          ${groups.length ? '' : `<div class="rb-empty">${this.query ? 'No ribbon command matches.' : 'Every cluster on this tab is hidden. Use Reset Toolbar in the + menu.'}</div>`}
        </div>
      </div>${this.popupHtml()}`;
    const search = this.opts.searchEl;
    const strip = this.root.querySelector('.rb-tabs') as HTMLElement | null;
    if (search && strip) { search.remove?.(); strip.appendChild(search); }
    this.refresh();
  }

  /** The button definition for an id in the current workspace. */
  private def(id: string): RibbonButton | undefined {
    for (const g of this.groupsFor(this.ws)) for (const btn of g.buttons) if (btn.id === id) return btn;
    return undefined;
  }

  /** Finds a visible button or label in the workspace whose text or title matches. */
  findTarget(re: RegExp, checkbox = false): HTMLElement | null {
    return findWorkspaceControl(this.scope(), re, checkbox);
  }

  private commands(): CommandRegistry {
    return this.opts.commands ?? appCommands;
  }

  private resolve(btn: RibbonButton): HTMLElement | null {
    const t = btn.target;
    if ('click' in t) return this.doc().querySelector(t.click) as HTMLElement | null;
    if ('check' in t) return this.doc().querySelector(t.check) as HTMLElement | null;
    if ('select' in t) return this.doc().querySelector(t.select) as HTMLElement | null;
    if ('find' in t) return this.findTarget(t.find, t.checkbox);
    return null;
  }

  /** Runs a ribbon button by id (also used by the command palette). Returns false when nothing could run. */
  run(id: string): boolean {
    const btn = this.def(id);
    if (!btn) return false;
    const t = btn.target;
    if (this.peek) { this.peek = false; this.root.classList.toggle('rb-collapsed', this.prefs.tabsOnly && !this.query); }
    if ('action' in t) { this.opts.onAction(t.action); this.refresh(); return true; }
    if ('command' in t) {
      const ok = this.commands().run(t.command);
      if (!ok) this.opts.onStatus?.(`${btn.label}: not available here`);
      this.refresh();
      return ok;
    }
    const el = this.resolve(btn);
    if (!el || (el as HTMLButtonElement).disabled) {
      this.opts.onStatus?.(`${btn.label}: not available here`);
      return false;
    }
    if ('check' in t) {
      const inp = el as HTMLInputElement;
      inp.checked = !inp.checked;
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    } else if ('select' in t) {
      const sel = el as HTMLSelectElement;
      sel.value = t.value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      el.click();
    }
    this.refresh();
    return true;
  }

  /** Mirrors on/checked/disabled state of the targets onto the ribbon buttons. */
  refresh(): void {
    for (const g of this.groupsFor(this.ws)) {
      for (const btn of g.buttons) {
        const el = this.root.querySelector<HTMLButtonElement>(`[data-rb-id="${btn.id}"]`);
        if (!el) continue;
        if (btn.state) {
          const st = this.doc().querySelector(btn.state) as (HTMLElement & { checked?: boolean }) | null;
          const on = Boolean(st && (st.classList?.contains('on') || st.checked === true || btn.state.includes('.uv-hidden')));
          el.classList.toggle('on', btn.invertState ? !on : on);
        }
        if ('action' in btn.target) { el.disabled = false; continue; }
        if ('command' in btn.target) {
          const reg = this.commands();
          el.disabled = !reg.isEnabled(btn.target.command);
          if (reg.get(btn.target.command)?.checked) el.classList.toggle('on', reg.isChecked(btn.target.command));
          continue;
        }
        if ('find' in btn.target) {
          const found = this.findTarget(btn.target.find, btn.target.checkbox);
          el.disabled = !found;
          // Checkbox toggles found by label (Wireframe, Turntable, Inactive) show the checkbox state.
          if (btn.target.checkbox && !btn.state) {
            const box = found?.querySelector?.('input[type="checkbox"]') as HTMLInputElement | null | undefined;
            el.classList.toggle('on', Boolean(box?.checked));
          }
          continue;
        }
        const target = this.resolve(btn) as HTMLButtonElement | null;
        el.disabled = !target || Boolean(target.disabled);
      }
    }
  }

  private onClick(e: Event): void {
    const t = e.target as HTMLElement;
    const el = t.closest?.('button') as HTMLButtonElement | null;
    // Cluster dropdown rows: the pin toggles, anywhere else on the row runs the command.
    const pin = el?.dataset.rbPin;
    if (pin) { this.togglePin(pin); return; }
    const row = t.closest?.('[data-rb-run]') as HTMLElement | null;
    if (row?.dataset.rbRun) { const id = row.dataset.rbRun; this.popup = null; this.render(); this.run(id); return; }
    const insidePopup = Boolean(t.closest?.('.rb-pop'));
    if (this.popup && !insidePopup && !(el?.dataset.rb === 'tabs-menu' || el?.dataset.rbCluster)) { this.popup = null; this.render(); return; }
    if (!el || el.disabled) return;
    const rb = el.dataset.rb;
    if (rb === 'ws-menu') {
      this.setMenuOpen(!this.menuOpen);
      if (this.menuOpen) (this.root.querySelector('#ribbon-ws-menu .rb-ws-opt.on') as HTMLElement | null)?.focus?.();
      return;
    }
    if (rb === 'tabs-menu') {
      if (this.popup?.kind === 'tabs') { this.popup = null; this.render(); return; }
      this.openPopup({ kind: 'tabs' }, (e as MouseEvent).clientX ?? 0);
      return;
    }
    const cluster = unesc(el.dataset.rbCluster);
    if (cluster) {
      if (this.popup?.kind === 'cluster' && this.popup.group === cluster) { this.popup = null; this.render(); return; }
      const r = el.getBoundingClientRect?.();
      this.openPopup({ kind: 'cluster', group: cluster }, r ? r.left + 20 : (e as MouseEvent).clientX ?? 0);
      return;
    }
    if (rb === 'customize') { this.popup = null; this.render(); this.opts.onAction('app:preferences-layout'); return; }
    if (rb === 'toggle-collapse') { this.popup = null; this.toggleCollapsed(); return; }
    if (rb === 'reset-toolbar') { this.popup = null; this.resetToolbar(); return; }
    const toggleTab = unesc(el.dataset.rbToggleTab);
    if (toggleTab) { this.toggleTab(toggleTab); return; }
    const tab = unesc(el.dataset.rbTab);
    if (tab) {
      if (this.query) this.query = '';
      if (this.prefs.tabsOnly && tab === this.tabByWs[this.ws] && this.peek) { this.peek = false; this.render(); return; }
      this.setTab(tab);
      return;
    }
    const ws = el.dataset.rbWs as RibbonWorkspace | undefined;
    if (ws) {
      this.setMenuOpen(false);
      this.opts.onWorkspace(ws);
      return;
    }
    const id = el.dataset.rbId;
    if (id) this.run(id);
  }

  /** All buttons of all workspaces (for the command palette). */
  static allCommands(): Array<{ ws: RibbonWorkspace; group: string; button: RibbonButton }> {
    const out: Array<{ ws: RibbonWorkspace; group: string; button: RibbonButton }> = [];
    for (const ws of Object.keys(RIBBON_GROUPS) as RibbonWorkspace[]) {
      for (const g of RIBBON_GROUPS[ws]) for (const button of g.buttons) out.push({ ws, group: g.name, button });
    }
    return out;
  }
}
