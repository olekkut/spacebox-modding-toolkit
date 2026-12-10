// Pure Core Plugin Registry managing registration, scoped activation/deactivation,
// error isolation, settings updates, and typed extension-point queries.
// Strictly pure TypeScript: zero browser DOM globals and zero 3D engine imports.

import type { WorkspaceValidationInput } from '../../schema/validator';
import {
  buildDefaultPluginSettings,
  cloneSettingValue,
  isPluginScopeActive,
  isValidPluginScope,
  loadPluginStoredState,
  savePluginStoredState,
  sanitizePluginSettings,
  type PluginStorageLike,
} from './storage';
import type {
  PluginActivationContext,
  PluginCommand,
  PluginDiagnostic,
  PluginEntityAction,
  PluginLayoutPreset,
  PluginEntityKind,
  PluginEvalContext,
  PluginExporter,
  PluginImporter,
  PluginPanelDescriptor,
  PluginRecordState,
  PluginScope,
  PluginValidator,
  RegisteredPluginCommand,
  RegisteredPluginEntityAction,
  RegisteredPluginLayoutPreset,
  RegisteredPluginExporter,
  RegisteredPluginImporter,
  RegisteredPluginPanel,
  RegisteredPluginValidator,
  ToolkitPlugin,
} from './types';

interface PluginRegistryEntry {
  plugin: ToolkitPlugin;
  enabled: boolean;
  scope: PluginScope;
  active: boolean;
  settings: Record<string, unknown>;
  error?: string;
  cleanupFn?: () => void;
  commands: RegisteredPluginCommand[];
  exporters: RegisteredPluginExporter[];
  importers: RegisteredPluginImporter[];
  validators: RegisteredPluginValidator[];
  panels: RegisteredPluginPanel[];
  entityActions: RegisteredPluginEntityAction[];
  layoutPresets: RegisteredPluginLayoutPreset[];
  settingsListeners: Set<(settings: Record<string, unknown>) => void>;
}

function settingsEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function cloneRecordState(entry: PluginRegistryEntry): PluginRecordState {
  const out: PluginRecordState = {
    manifest: entry.plugin.manifest,
    enabled: entry.enabled,
    scope: entry.scope,
    active: entry.active,
    settings: cloneSettingValue(entry.settings),
  };
  if (entry.error !== undefined) {
    out.error = entry.error;
  }
  return out;
}

export class PluginRegistry {
  private readonly entries = new Map<string, PluginRegistryEntry>();
  private readonly listeners = new Set<(plugins: PluginRecordState[]) => void>();
  private readonly storage: PluginStorageLike | null | undefined;
  private workspaceCtx: PluginEvalContext;

  constructor(opts?: { storage?: PluginStorageLike | null; initialContext?: PluginEvalContext }) {
    this.storage = opts?.storage;
    this.workspaceCtx = opts?.initialContext ? { ...opts.initialContext } : {};
  }

  register(plugin: ToolkitPlugin): void {
    const id = plugin.manifest.id;
    if (!id || this.entries.has(id)) {
      return;
    }

    const hydrated = loadPluginStoredState(plugin, this.storage);
    const entry: PluginRegistryEntry = {
      plugin,
      enabled: hydrated.enabled,
      scope: hydrated.scope,
      active: false,
      settings: hydrated.settings,
      commands: [],
      exporters: [],
      importers: [],
      validators: [],
      panels: [],
      layoutPresets: [],
      entityActions: [],
      settingsListeners: new Set(),
    };

    if (hydrated.migratedFromLegacy) {
      savePluginStoredState(id, entry, this.storage);
    }

    this.entries.set(id, entry);
    this.reconcileEntry(entry);
    this.emit();
  }

  unregister(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    if (entry.active) {
      this.deactivateEntry(entry);
    }
    try {
      entry.plugin.dispose?.();
    } catch {
      /* isolate plugin dispose error */
    }
    this.entries.delete(id);
    this.emit();
    return true;
  }

  disposeAll(): void {
    if (this.entries.size === 0) return;
    for (const entry of this.entries.values()) {
      if (entry.active) {
        this.deactivateEntry(entry);
      }
      try {
        entry.plugin.dispose?.();
      } catch {
        /* isolate plugin dispose error */
      }
    }
    this.entries.clear();
    this.emit();
  }

  setWorkspaceContext(ctx: PluginEvalContext): void {
    let ctxChanged = false;
    const keys: Array<keyof PluginEvalContext> = [
      'extendsMod',
      'activeWorkspace',
      'activeSection',
      'targetVersion',
    ];
    for (const key of keys) {
      if (key in ctx && this.workspaceCtx[key] !== ctx[key]) {
        (this.workspaceCtx as Record<string, unknown>)[key] = ctx[key];
        ctxChanged = true;
      }
    }

    let activationChanged = false;
    for (const entry of this.entries.values()) {
      if (this.reconcileEntry(entry)) {
        activationChanged = true;
      }
    }

    if (ctxChanged || activationChanged) {
      this.emit();
    }
  }

  getWorkspaceContext(): PluginEvalContext {
    return { ...this.workspaceCtx };
  }

  enable(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    const wasEnabled = entry.enabled;
    const hadError = entry.error !== undefined;
    entry.enabled = true;
    delete entry.error;
    savePluginStoredState(id, entry, this.storage);
    const toggled = this.reconcileEntry(entry);
    if (!wasEnabled || hadError || toggled) {
      this.emit();
    }
    return entry.error === undefined;
  }

  disable(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    const wasEnabled = entry.enabled;
    const wasActive = entry.active;
    entry.enabled = false;
    delete entry.error;
    if (entry.active) {
      this.deactivateEntry(entry);
    }
    savePluginStoredState(id, entry, this.storage);
    if (wasEnabled || wasActive) {
      this.emit();
    }
    return true;
  }

  setScope(id: string, scope: PluginScope): void {
    if (!isValidPluginScope(scope)) return;
    const entry = this.entries.get(id);
    if (!entry || entry.scope === scope) return;
    entry.scope = scope;
    savePluginStoredState(id, entry, this.storage);
    this.reconcileEntry(entry);
    this.emit();
  }

  updateSettings(id: string, patch: Record<string, unknown>): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    const merged = sanitizePluginSettings(
      { ...entry.settings, ...patch },
      entry.plugin.manifest.settingsSchema,
    );
    if (settingsEqual(entry.settings, merged)) return;
    entry.settings = merged;
    savePluginStoredState(id, entry, this.storage);
    this.notifyPluginSettings(entry);
    this.emit();
  }

  applyDraftState(
    id: string,
    draft: { enabled?: boolean; scope?: PluginScope; settings?: Record<string, unknown> },
  ): void {
    const entry = this.entries.get(id);
    if (!entry) return;

    let changed = false;
    let settingsChanged = false;

    if (typeof draft.enabled === 'boolean' && draft.enabled !== entry.enabled) {
      entry.enabled = draft.enabled;
      delete entry.error;
      changed = true;
    }

    if (draft.scope !== undefined && isValidPluginScope(draft.scope) && draft.scope !== entry.scope) {
      entry.scope = draft.scope;
      changed = true;
    }

    if (draft.settings !== undefined) {
      const nextSettings = sanitizePluginSettings(
        { ...entry.settings, ...draft.settings },
        entry.plugin.manifest.settingsSchema,
      );
      if (!settingsEqual(entry.settings, nextSettings)) {
        entry.settings = nextSettings;
        changed = true;
        settingsChanged = true;
      }
    }

    if (!changed) return;

    savePluginStoredState(id, entry, this.storage);
    this.reconcileEntry(entry);
    if (settingsChanged) {
      this.notifyPluginSettings(entry);
    }
    this.emit();
  }

  resetSettings(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    const defaults = buildDefaultPluginSettings(entry.plugin.manifest.settingsSchema);
    if (settingsEqual(entry.settings, defaults)) return;
    entry.settings = defaults;
    savePluginStoredState(id, entry, this.storage);
    this.notifyPluginSettings(entry);
    this.emit();
  }

  listPlugins(): PluginRecordState[] {
    return Array.from(this.entries.values(), cloneRecordState);
  }

  getState(id: string): PluginRecordState | undefined {
    const entry = this.entries.get(id);
    return entry ? cloneRecordState(entry) : undefined;
  }

  isActive(id: string): boolean {
    return Boolean(this.entries.get(id)?.active);
  }

  /** Every command of every active plugin, without the workspace and `when` filters (for hosts that grey out instead). */
  listActiveCommands(): RegisteredPluginCommand[] {
    const out: RegisteredPluginCommand[] = [];
    for (const entry of this.entries.values()) {
      if (entry.active) out.push(...entry.commands);
    }
    return out;
  }

  getCommands(evalCtx?: PluginEvalContext): RegisteredPluginCommand[] {
    const env = this.resolveEvalContext(evalCtx);
    const out: RegisteredPluginCommand[] = [];
    for (const entry of this.entries.values()) {
      if (!entry.active) continue;
      for (const cmd of entry.commands) {
        if (
          cmd.workspace &&
          cmd.workspace !== 'any' &&
          env.activeWorkspace &&
          cmd.workspace !== env.activeWorkspace
        ) {
          continue;
        }
        if (cmd.when) {
          try {
            if (!cmd.when(env)) continue;
          } catch {
            continue;
          }
        }
        out.push(cmd);
      }
    }
    return out;
  }

  getExporters(evalCtx?: PluginEvalContext): RegisteredPluginExporter[] {
    const env = this.resolveEvalContext(evalCtx);
    const out: RegisteredPluginExporter[] = [];
    for (const entry of this.entries.values()) {
      if (!entry.active) continue;
      for (const exp of entry.exporters) {
        if (exp.scope && !isPluginScopeActive(exp.scope, env.extendsMod)) continue;
        out.push(exp);
      }
    }
    return out;
  }

  getImporters(evalCtx?: PluginEvalContext): RegisteredPluginImporter[] {
    const env = this.resolveEvalContext(evalCtx);
    const out: RegisteredPluginImporter[] = [];
    for (const entry of this.entries.values()) {
      if (!entry.active) continue;
      for (const imp of entry.importers) {
        if (imp.scope && !isPluginScopeActive(imp.scope, env.extendsMod)) continue;
        out.push(imp);
      }
    }
    return out;
  }

  getValidators(): RegisteredPluginValidator[] {
    const out: RegisteredPluginValidator[] = [];
    for (const entry of this.entries.values()) {
      if (!entry.active) continue;
      out.push(...entry.validators);
    }
    return out;
  }

  getLayoutPresets(workspace?: 'studio' | 'mod' | 'ships'): RegisteredPluginLayoutPreset[] {
    const out: RegisteredPluginLayoutPreset[] = [];
    for (const entry of this.entries.values()) {
      if (!entry.active) continue;
      for (const preset of entry.layoutPresets) {
        if (workspace && preset.workspace !== workspace) continue;
        out.push(preset);
      }
    }
    return out;
  }

  getPanels(workspace?: 'mod' | 'studio' | 'ships'): RegisteredPluginPanel[] {
    const out: RegisteredPluginPanel[] = [];
    for (const entry of this.entries.values()) {
      if (!entry.active) continue;
      for (const panel of entry.panels) {
        if (workspace && panel.workspace !== workspace) continue;
        out.push(panel);
      }
    }
    return out;
  }

  getEntityActions(
    kind: PluginEntityKind,
    evalCtx?: PluginEvalContext,
    entity?: unknown,
  ): RegisteredPluginEntityAction[] {
    const env = this.resolveEvalContext(evalCtx);
    const out: RegisteredPluginEntityAction[] = [];
    for (const entry of this.entries.values()) {
      if (!entry.active) continue;
      for (const act of entry.entityActions) {
        if (!act.entityKinds.includes(kind)) continue;
        if (act.when) {
          try {
            if (!act.when(env, entity)) continue;
          } catch {
            continue;
          }
        }
        out.push(act);
      }
    }
    return out;
  }

  runValidators(input: WorkspaceValidationInput, evalCtx?: PluginEvalContext): PluginDiagnostic[] {
    const env = this.resolveEvalContext(evalCtx);
    const out: PluginDiagnostic[] = [];
    for (const entry of this.entries.values()) {
      if (!entry.active || entry.validators.length === 0) continue;
      const pluginId = entry.plugin.manifest.id;
      const settingsSnap = cloneSettingValue(entry.settings);
      for (const val of entry.validators) {
        try {
          const diagnostics = val.validate(input, { ...env, settings: settingsSnap });
          if (!Array.isArray(diagnostics)) continue;
          for (const diag of diagnostics) {
            out.push(diag.pluginId ? diag : { ...diag, pluginId });
          }
        } catch {
          /* isolate validator errors so broken third-party rules never abort core validation */
        }
      }
    }
    return out;
  }

  subscribe(fn: (plugins: PluginRecordState[]) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private resolveEvalContext(override?: PluginEvalContext): PluginEvalContext {
    return override ? { ...this.workspaceCtx, ...override } : { ...this.workspaceCtx };
  }

  private reconcileEntry(entry: PluginRegistryEntry): boolean {
    const shouldBeActive =
      entry.enabled &&
      entry.error === undefined &&
      isPluginScopeActive(entry.scope, this.workspaceCtx.extendsMod);

    if (shouldBeActive && !entry.active) {
      this.activateEntry(entry);
      return true;
    }
    if (!shouldBeActive && entry.active) {
      this.deactivateEntry(entry);
      return true;
    }
    return false;
  }

  private activateEntry(entry: PluginRegistryEntry): void {
    const pluginId = entry.plugin.manifest.id;
    this.clearRegistrations(entry);

    const removeItem = <T>(list: T[], item: T): void => {
      const idx = list.indexOf(item);
      if (idx >= 0) {
        list.splice(idx, 1);
        if (entry.active) this.emit();
      }
    };

    const ctx: PluginActivationContext = {
      pluginId,
      getSettings: () => cloneSettingValue(entry.settings),
      onSettingsChange: (fn) => {
        entry.settingsListeners.add(fn);
        return () => {
          entry.settingsListeners.delete(fn);
        };
      },
      registerCommand: (cmd: PluginCommand) => {
        const reg: RegisteredPluginCommand = { ...cmd, pluginId };
        entry.commands.push(reg);
        if (entry.active) this.emit();
        return () => removeItem(entry.commands, reg);
      },
      registerExporter: (exp: PluginExporter) => {
        const reg: RegisteredPluginExporter = { ...exp, pluginId };
        entry.exporters.push(reg);
        if (entry.active) this.emit();
        return () => removeItem(entry.exporters, reg);
      },
      registerImporter: (imp: PluginImporter) => {
        const reg: RegisteredPluginImporter = { ...imp, pluginId };
        entry.importers.push(reg);
        if (entry.active) this.emit();
        return () => removeItem(entry.importers, reg);
      },
      registerValidator: (val: PluginValidator) => {
        const reg: RegisteredPluginValidator = { ...val, pluginId };
        entry.validators.push(reg);
        if (entry.active) this.emit();
        return () => removeItem(entry.validators, reg);
      },
      registerPanel: (panel: PluginPanelDescriptor) => {
        const reg: RegisteredPluginPanel = { ...panel, pluginId };
        entry.panels.push(reg);
        if (entry.active) this.emit();
        return () => removeItem(entry.panels, reg);
      },
      registerEntityAction: (act: PluginEntityAction) => {
        const reg: RegisteredPluginEntityAction = { ...act, pluginId };
        entry.entityActions.push(reg);
        if (entry.active) this.emit();
        return () => removeItem(entry.entityActions, reg);
      },
      registerLayoutPreset: (preset: PluginLayoutPreset) => {
        const reg: RegisteredPluginLayoutPreset = { ...preset, pluginId };
        entry.layoutPresets.push(reg);
        if (entry.active) this.emit();
        return () => removeItem(entry.layoutPresets, reg);
      },
    };

    try {
      const maybeCleanup = entry.plugin.activate(ctx);
      if (typeof maybeCleanup === 'function') {
        entry.cleanupFn = maybeCleanup;
      }
      entry.active = true;
      delete entry.error;
    } catch (err) {
      this.clearRegistrations(entry);
      entry.cleanupFn = undefined;
      entry.active = false;
      entry.error = err instanceof Error ? err.message : String(err);
    }
  }

  private deactivateEntry(entry: PluginRegistryEntry): void {
    entry.active = false;
    this.clearRegistrations(entry);
    const cleanup = entry.cleanupFn;
    entry.cleanupFn = undefined;
    if (cleanup) {
      try {
        cleanup();
      } catch {
        /* isolate cleanup error */
      }
    }
    try {
      entry.plugin.deactivate?.();
    } catch {
      /* isolate deactivate error */
    }
  }

  private clearRegistrations(entry: PluginRegistryEntry): void {
    entry.commands.length = 0;
    entry.exporters.length = 0;
    entry.importers.length = 0;
    entry.validators.length = 0;
    entry.panels.length = 0;
    entry.entityActions.length = 0;
    entry.layoutPresets.length = 0;
    entry.settingsListeners.clear();
  }

  private notifyPluginSettings(entry: PluginRegistryEntry): void {
    if (entry.settingsListeners.size === 0) return;
    const snap = cloneSettingValue(entry.settings);
    for (const fn of Array.from(entry.settingsListeners)) {
      try {
        fn(snap);
      } catch {
        /* isolate listener error */
      }
    }
  }

  private emit(): void {
    if (this.listeners.size === 0) return;
    const snapshot = this.listPlugins();
    for (const fn of Array.from(this.listeners)) {
      fn(snapshot);
    }
  }
}

export const globalPluginRegistry = new PluginRegistry();
