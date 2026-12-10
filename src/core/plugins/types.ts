// Declarative manifest, typed extension points, and lifecycle contracts for the Toolkit Plugin System.
// Strictly pure TypeScript: zero browser DOM globals and zero 3D engine imports.

import type { WorkspaceValidationInput } from '../../schema/validator';

export type PluginScope = 'all' | 'gamesets' | 'mods';

export type PluginCategory = 'exporter' | 'importer' | 'validator' | 'tool' | 'panel' | 'theme';

export type PluginEntityKind = 'block' | 'item' | 'mob' | 'ship';

export interface PluginSettingField {
  key: string;
  label: string;
  type: 'boolean' | 'string' | 'number' | 'select';
  defaultValue: unknown;
  description?: string;
  options?: ReadonlyArray<{ value: string; label: string }>;
  min?: number;
  max?: number;
}

export interface PluginCapabilitiesDescriptor {
  commands?: boolean;
  layoutPresets?: boolean;
  exporters?: boolean;
  importers?: boolean;
  validators?: boolean;
  panels?: boolean;
  entityActions?: boolean;
}

export interface ToolkitPluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  author?: string;
  category: PluginCategory;
  scope: PluginScope;
  defaultEnabled: boolean;
  builtIn?: boolean;
  settingsSchema?: ReadonlyArray<PluginSettingField>;
  capabilities: PluginCapabilitiesDescriptor;
}

export interface PluginEvalContext {
  extendsMod?: string;
  activeWorkspace?: 'mod' | 'studio' | 'ships';
  activeSection?: string;
  targetVersion?: string;
}

export interface PluginRuntimeContext extends PluginEvalContext {
  store?: unknown;
  settings: Record<string, unknown>;
  status?: (msg: string) => void;
  error?: (msg: string) => void;
  /** The 3D Design workspace, once it has been opened (see `StudioPluginApi`). */
  studio?: StudioPluginApi;
  /** The Mod IDE, once it has been opened (see `ModPluginApi`). */
  mod?: ModPluginApi;
  /** The Ship Builder (see `ShipsPluginApi`). */
  ships?: ShipsPluginApi;
}

/** Read-only view of a piece of shared workspace state: its value now, and a listener for changes. */
export interface PluginStateView<T> {
  get(): Readonly<T>;
  /** Runs `fn` after every change, with the new and old values. Returns the remover; call it on dispose. */
  on(fn: (next: Readonly<T>, prev: Readonly<T>) => void): () => void;
}

export interface StudioToolSnapshot {
  editMode: 'edit' | 'paint';
  /** Draw tool id: pencil, glow, eraser, fill, line, rect, circle, shade, noise, eyedropper, shift. */
  drawTool: string;
  brushSize: number;
  /** 0.05 to 1. */
  opacity: number;
  colorHex: string;
  /** Texture layer being painted: on (active), off (inactive) or em (emissions). */
  layer: string;
}

export interface StudioSelectionSnapshot {
  partId: string | null;
  face: string | null;
}

export interface StudioHoverSnapshot {
  /** Texel under the pointer on the texture canvas. */
  texel2d: readonly [number, number] | null;
  /** Texel, face and part under the pointer on the model. */
  texel3d: { readonly slotId: string; readonly px: number; readonly py: number; readonly face: string; readonly elementId?: string } | null;
}

/**
 * What a plugin can use in the 3D Design workspace: the shared state the built-in windows use, the workspace's
 * commands, and a way to show changes it made to the project. Present on `PluginRuntimeContext.studio` once 3D Design
 * has been opened.
 */
export interface StudioPluginApi {
  readonly tool: PluginStateView<StudioToolSnapshot>;
  readonly selection: PluginStateView<StudioSelectionSnapshot>;
  readonly hover: PluginStateView<StudioHoverSnapshot>;
  /** Runs a 3D Design command by id (`studio.part.addBox`, `studio.draw.fill`, ...). False when unknown or disabled. */
  runCommand(id: string): boolean;
  /** Ids of the commands `runCommand` accepts. */
  commandIds(): string[];
  /** Records an undo step; call it before changing `store.project`. */
  pushUndo(): void;
  /**
   * Call after changing `store.project`: redraws the model and the texture and refreshes the lists. `paint` for texture
   * pixels, `block` for parts and block settings.
   */
  projectChanged(kind?: 'paint' | 'block'): void;
}

/** The open Mod IDE section (`overview`, `blocks`, `items`, `mobs`, `recipes`, ...). */
export interface ModSectionSnapshot {
  section: string;
}

/** The selected entry of the Mod IDE sections that share their selection. */
export interface ModSelectionSnapshot {
  /** Index of the selected block in the block list. */
  blockIndex: number;
  itemId: string | null;
  mobId: string | null;
  projectileId: string | null;
}

/**
 * What a plugin can use in the Mod IDE: the open section and the shared selection the built-in sections use, a way to
 * open a section, and the Mod IDE commands. Present on `PluginRuntimeContext.mod` once the Mod IDE has been opened.
 * Plugins change mod data through `env.store` as before; the open section redraws itself on store changes.
 */
export interface ModPluginApi {
  readonly section: PluginStateView<ModSectionSnapshot>;
  readonly selection: PluginStateView<ModSelectionSnapshot>;
  /** Opens a section by id. False when there is no such section. */
  openSection(section: string): boolean;
  /** Runs a Mod IDE command by id (`mod.entry.new`, `mod.file.save`, ...). False when unknown or disabled. */
  runCommand(id: string): boolean;
  /** Ids of the commands `runCommand` accepts. */
  commandIds(): string[];
}

/** The Ship Builder tool. */
export type ShipTool = 'remap' | 'place' | 'erase';

export interface ShipToolSnapshot {
  tool: ShipTool;
}

/** The Ship Builder selection: the picked source row and the block the Place tool attaches. */
export interface ShipSelectionSnapshot {
  /** The picked source row: `key` is a Minecraft block id or a material family, `ids` the ids it covers. */
  source: { key: string; ids: string[]; props: Record<string, string> } | null;
  /** Spacebox block id the Place tool attaches, or null. */
  placeId: string | null;
  /** Facing (0 Down, 1 Up, 2 Left, 3 Right, 4 Back, 5 Forward) and roll in quarter turns (0 to 3). */
  placeDir: number;
  placeRot: number;
}

export interface ShipViewSnapshot {
  /** The viewport turntable. */
  autoRotate: boolean;
}

/**
 * What a plugin can use in the Ship Builder: the tool, the selection and the view the built-in panels use, a way to
 * pick the tool, and the Ship Builder commands (`ships.*`). Present on `PluginRuntimeContext.ships`.
 */
export interface ShipsPluginApi {
  readonly tool: PluginStateView<ShipToolSnapshot>;
  readonly selection: PluginStateView<ShipSelectionSnapshot>;
  readonly view: PluginStateView<ShipViewSnapshot>;
  /** Picks the Remap, Place or Erase tool. */
  setTool(tool: ShipTool): void;
  /** Runs a Ship Builder command by id (`ships.tool.place`, `ships.export.sbs`, ...). False when unknown or disabled. */
  runCommand(id: string): boolean;
  /** Ids of the commands `runCommand` accepts. */
  commandIds(): string[];
}

/** Toolbars a plugin command can add a button to. */
export type PluginToolbarSlot = 'studio.texture.paint' | 'studio.texture.edit';

/** A 3D Design layout a plugin ships: the centre split and the side columns. Shown as a `Layout:` command. */
export interface PluginLayoutPreset {
  id: string;
  label: string;
  /** `studio` presets use `center`, `uvShare`, `left` and `right`; `mod` presets use `nav`; `ships` presets use
   * `source` and `settings`. */
  workspace: 'studio' | 'mod' | 'ships';
  /** Balanced keeps the texture editor's share of the centre; classic keeps its width in pixels. */
  center?: 'balanced' | 'classic';
  /** Texture editor's share of the centre in balanced mode, 0.2 to 0.8. */
  uvShare?: number;
  left?: 'auto' | 'open' | 'folded';
  right?: 'auto' | 'open' | 'folded';
  /** Mod IDE section list: automatic (folds on narrow windows), open or folded. */
  nav?: 'auto' | 'open' | 'folded';
  /** Ship Builder source list (left column): open or folded. Left out: unchanged. */
  source?: 'open' | 'folded';
  /** Ship Builder settings column (right): open or folded. Left out: unchanged. */
  settings?: 'open' | 'folded';
}

export interface PluginCommand {
  id: string;
  label: string;
  category: string;
  hint?: string;
  keywords?: string;
  defaultShortcut?: string;
  workspace?: 'mod' | 'studio' | 'ships' | 'any';
  menuGroup?: 'File' | 'Edit' | 'View' | 'Window' | 'Tools' | 'Help';
  /** Adds a button for this command to these toolbars (3D Design texture toolbar in Paint or Edit mode). */
  toolbar?: ReadonlyArray<PluginToolbarSlot>;
  /** Icon of the toolbar button (a ribbon or studio icon name); the label is shown when missing. */
  icon?: string;
  /** Lit state of the toolbar button, for tools and toggles. */
  checked?: (env: PluginEvalContext) => boolean;
  ribbon?: {
    workspace: 'mod' | 'studio' | 'ships';
    group: string;
    icon: string;
    buttonId?: string;
    title?: string;
  };
  when?: (env: PluginEvalContext) => boolean;
  run: (env: PluginRuntimeContext) => void | Promise<void>;
}

export interface PluginExporter {
  id: string;
  label: string;
  extensions: string[];
  description?: string;
  scope?: PluginScope;
  exportWorkspace?: (env: PluginRuntimeContext) => void | Promise<void>;
}

export interface PluginImporter {
  id: string;
  label: string;
  extensions: string[];
  description?: string;
  scope?: PluginScope;
  importFiles?: (files: Record<string, Uint8Array>, env: PluginRuntimeContext) => void | Promise<void>;
}

export type PluginDiagnosticSeverity = 'error' | 'warning' | 'deprecated' | 'info';

export interface PluginDiagnostic {
  severity: PluginDiagnosticSeverity;
  code: string;
  entityType: 'config' | 'block' | 'item' | 'projectile' | 'mob' | 'workspace';
  entityId: string;
  field?: string;
  message: string;
  suggestion?: string;
  pluginId?: string;
}

export interface PluginValidator {
  id: string;
  label: string;
  validate: (
    input: WorkspaceValidationInput,
    env: PluginEvalContext & { settings: Record<string, unknown> },
  ) => PluginDiagnostic[];
}

export interface PluginPanelDescriptor {
  id: string;
  title: string;
  workspace: 'mod' | 'studio' | 'ships';
  defaultZone?: 'left' | 'right' | 'bottom';
  icon?: string;
  mount: (container: unknown, env: PluginRuntimeContext) => (() => void) | void;
}

export interface PluginEntityAction {
  id: string;
  label: string;
  title?: string;
  icon?: string;
  buttonId?: string;
  className?: string;
  entityKinds: ReadonlyArray<PluginEntityKind>;
  when?: (env: PluginEvalContext, entity: unknown) => boolean;
  run: (env: PluginRuntimeContext, entity: unknown) => void | Promise<void>;
}

export interface PluginActivationContext {
  readonly pluginId: string;
  getSettings(): Record<string, unknown>;
  onSettingsChange(fn: (settings: Record<string, unknown>) => void): () => void;
  registerCommand(cmd: PluginCommand): () => void;
  registerExporter(exp: PluginExporter): () => void;
  registerImporter(imp: PluginImporter): () => void;
  registerValidator(val: PluginValidator): () => void;
  registerPanel(panel: PluginPanelDescriptor): () => void;
  registerEntityAction(act: PluginEntityAction): () => void;
  registerLayoutPreset(preset: PluginLayoutPreset): () => void;
}

export interface ToolkitPlugin {
  manifest: ToolkitPluginManifest;
  legacyStorageKey?: string;
  migrateSettings?(raw: unknown): {
    enabled?: boolean;
    scope?: PluginScope;
    settings?: Record<string, unknown>;
  } | null;
  activate(ctx: PluginActivationContext): void | (() => void);
  deactivate?(): void;
  dispose?(): void;
}

export interface PluginRecordState {
  manifest: ToolkitPluginManifest;
  enabled: boolean;
  scope: PluginScope;
  active: boolean;
  settings: Record<string, unknown>;
  error?: string;
}

export type RegisteredPluginCommand = PluginCommand & { readonly pluginId: string };
export type RegisteredPluginExporter = PluginExporter & { readonly pluginId: string };
export type RegisteredPluginImporter = PluginImporter & { readonly pluginId: string };
export type RegisteredPluginValidator = PluginValidator & { readonly pluginId: string };
export type RegisteredPluginPanel = PluginPanelDescriptor & { readonly pluginId: string };
export type RegisteredPluginEntityAction = PluginEntityAction & { readonly pluginId: string };
export type RegisteredPluginLayoutPreset = PluginLayoutPreset & { readonly pluginId: string };
