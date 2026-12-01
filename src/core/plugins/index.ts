// Public barrel for the pure Core Plugin Registry (`src/core/plugins/*`).
// Strictly pure TypeScript: zero browser DOM globals and zero 3D engine imports.

export {
  PLUGIN_STORAGE_PREFIX,
  PLUGIN_STORAGE_VERSION,
  buildDefaultPluginSettings,
  cloneSettingValue,
  isPluginScopeActive,
  isValidPluginScope,
  loadPluginStoredState,
  pluginStorageKey,
  sanitizePluginSettings,
  savePluginStoredState,
  type HydratedPluginState,
  type PluginStorageLike,
} from './storage';

export { PluginRegistry, globalPluginRegistry } from './registry';

export type {
  PluginActivationContext,
  PluginCapabilitiesDescriptor,
  PluginCategory,
  PluginCommand,
  PluginDiagnostic,
  PluginDiagnosticSeverity,
  PluginEntityAction,
  PluginEntityKind,
  PluginEvalContext,
  PluginExporter,
  PluginImporter,
  PluginPanelDescriptor,
  PluginRecordState,
  PluginRuntimeContext,
  PluginScope,
  PluginSettingField,
  PluginValidator,
  RegisteredPluginCommand,
  RegisteredPluginEntityAction,
  RegisteredPluginExporter,
  RegisteredPluginImporter,
  RegisteredPluginPanel,
  RegisteredPluginValidator,
  ToolkitPlugin,
  ToolkitPluginManifest,
} from './types';
