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
