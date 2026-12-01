import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PLUGIN_STORAGE_PREFIX,
  PluginRegistry,
  buildDefaultPluginSettings,
  globalPluginRegistry,
  isPluginScopeActive,
  isValidPluginScope,
  loadPluginStoredState,
  pluginStorageKey,
  sanitizePluginSettings,
  savePluginStoredState,
  type PluginSettingField,
  type PluginStorageLike,
  type ToolkitPlugin,
} from '../src/core/plugins';
import { WIKI_ADDON_STORAGE_KEY } from '../src/core/wiki-prefs';

function createMemoryStorage(seed?: Record<string, string>): PluginStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>(Object.entries(seed ?? {}));
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

const SAMPLE_SCHEMA: ReadonlyArray<PluginSettingField> = [
  { key: 'includeNotes', label: 'Include Notes', type: 'boolean', defaultValue: true },
  { key: 'prefix', label: 'Prefix', type: 'string', defaultValue: 'sbx_' },
  { key: 'quality', label: 'Quality', type: 'number', defaultValue: 80, min: 10, max: 100 },
  {
    key: 'imageSize',
    label: 'Image Size',
    type: 'select',
    defaultValue: 512,
    options: [
      { value: '256', label: '256px' },
      { value: '512', label: '512px' },
      { value: '1024', label: '1024px' },
    ],
  },
  {
    key: 'presetId',
    label: 'Preset',
    type: 'select',
    defaultValue: 'spacebox-miraheze',
    options: [{ value: 'spacebox-miraheze', label: 'Official' }],
  },
];

describe('Milestone 2A: Pure Core Plugin Registry (src/core/plugins/*)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('1. Evaluates plugin scopes, hydrates schema defaults, sanitizes values, and migrates legacy storage keys', () => {
    expect(PLUGIN_STORAGE_PREFIX).toBe('sbx.plugin.');
    expect(pluginStorageKey('builtin.mediawiki')).toBe('sbx.plugin.builtin.mediawiki');
    expect(isValidPluginScope('all')).toBe(true);
    expect(isValidPluginScope('gamesets')).toBe(true);
    expect(isValidPluginScope('mods')).toBe(true);
    expect(isValidPluginScope('invalid')).toBe(false);

    // Scope matrix across GameSets vs Extension Mods
    expect(isPluginScopeActive('all', undefined)).toBe(true);
    expect(isPluginScopeActive('all', 'empty')).toBe(true);
    expect(isPluginScopeActive('all', 'default')).toBe(true);

    expect(isPluginScopeActive('gamesets', undefined)).toBe(true);
    expect(isPluginScopeActive('gamesets', '')).toBe(true);
    expect(isPluginScopeActive('gamesets', 'empty')).toBe(true);
    expect(isPluginScopeActive('gamesets', 'EMPTY')).toBe(true);
    expect(isPluginScopeActive('gamesets', 'default')).toBe(false);

    expect(isPluginScopeActive('mods', 'default')).toBe(true);
    expect(isPluginScopeActive('mods', '*')).toBe(true);
    expect(isPluginScopeActive('mods', '')).toBe(false);
    expect(isPluginScopeActive('mods', 'empty')).toBe(false);

    const defaults = buildDefaultPluginSettings(SAMPLE_SCHEMA);
    expect(defaults).toEqual({
      includeNotes: true,
      prefix: 'sbx_',
      quality: 80,
      imageSize: 512,
      presetId: 'spacebox-miraheze',
    });

    const sanitized = sanitizePluginSettings(
      {
        includeNotes: 'not-a-bool',
        prefix: 'mod_',
        quality: 250, // clamped to max 100
        imageSize: '1024', // numeric select coerced to number
        presetId: 'user-custom-preset', // custom select ID preserved
        extraData: { nested: [1, 2] },
      },
      SAMPLE_SCHEMA,
    );
    expect(sanitized).toEqual({
      includeNotes: true,
      prefix: 'mod_',
      quality: 100,
      imageSize: 1024,
      presetId: 'user-custom-preset',
      extraData: { nested: [1, 2] },
    });

    expect(sanitizePluginSettings({ quality: -5 }, SAMPLE_SCHEMA).quality).toBe(10);

    // Legacy migration from sbx.addon.wiki.v1 when primary sbx.plugin.* key is absent
    const storage = createMemoryStorage({
      [WIKI_ADDON_STORAGE_KEY]: JSON.stringify({
        enabled: false,
        scope: 'mods',
        showListLinks: false,
        imageSize: 1024,
        activePresetId: 'minimal-stub',
      }),
    });

    const wikiLikePlugin: ToolkitPlugin = {
      manifest: {
        id: 'builtin.mediawiki',
        name: 'MediaWiki Exporter',
        version: '1.0.0',
        description: 'Exports MediaWiki infoboxes and packs.',
        category: 'exporter',
        scope: 'all',
        defaultEnabled: true,
        builtIn: true,
        settingsSchema: [
          { key: 'showListLinks', label: 'Show Links', type: 'boolean', defaultValue: true },
          { key: 'imageSize', label: 'Image Size', type: 'select', defaultValue: 512 },
          { key: 'activePresetId', label: 'Preset', type: 'select', defaultValue: 'spacebox-miraheze' },
        ],
        capabilities: { commands: true, exporters: true, entityActions: true },
      },
      legacyStorageKey: WIKI_ADDON_STORAGE_KEY,
      migrateSettings(raw) {
        if (!raw || typeof raw !== 'object') return null;
        const r = raw as Record<string, unknown>;
        return {
          enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
          scope: isValidPluginScope(r.scope) ? r.scope : 'all',
          settings: {
            showListLinks: r.showListLinks,
            imageSize: r.imageSize,
            activePresetId: r.activePresetId,
          },
        };
      },
      activate() {},
    };

    const hydrated = loadPluginStoredState(wikiLikePlugin, storage);
    expect(hydrated).toEqual({
      enabled: false,
      scope: 'mods',
      migratedFromLegacy: true,
      settings: {
        showListLinks: false,
        imageSize: 1024,
        activePresetId: 'minimal-stub',
      },
    });

    // Primary storage key takes precedence once written
    savePluginStoredState(
      'builtin.mediawiki',
      {
        enabled: true,
        scope: 'gamesets',
        settings: { showListLinks: true, imageSize: 256, activePresetId: 'spacebox-miraheze' },
      },
      storage,
    );
    const reloaded = loadPluginStoredState(wikiLikePlugin, storage);
    expect(reloaded.migratedFromLegacy).toBe(false);
    expect(reloaded.enabled).toBe(true);
    expect(reloaded.scope).toBe('gamesets');
    expect(reloaded.settings.imageSize).toBe(256);
  });

  it('2. Manages full lifecycle (register, activate, scoped transitions, settings draft/reset, deactivate, dispose)', () => {
    const storage = createMemoryStorage();
    const registry = new PluginRegistry({
      storage,
      initialContext: { extendsMod: 'default', activeWorkspace: 'mod' },
    });

    let activateCount = 0;
    let cleanupCount = 0;
    let deactivateCount = 0;
    let disposeCount = 0;
    const settingsSnapshots: Array<Record<string, unknown>> = [];

    const plugin: ToolkitPlugin = {
      manifest: {
        id: 'test.lifecycle',
        name: 'Lifecycle Plugin',
        version: '0.2.0',
        description: 'Tests lifecycle transitions.',
        author: 'olekkut',
        category: 'tool',
        scope: 'mods',
        defaultEnabled: true,
        settingsSchema: SAMPLE_SCHEMA,
        capabilities: { commands: true },
      },
      activate(ctx) {
        activateCount++;
        ctx.onSettingsChange((s) => settingsSnapshots.push(s));
        ctx.registerCommand({
          id: 'lifecycle:ping',
          label: 'Ping',
          category: 'Tools',
          run: () => {},
        });
        return () => {
          cleanupCount++;
        };
      },
      deactivate() {
        deactivateCount++;
      },
      dispose() {
        disposeCount++;
      },
    };

    let notifyCount = 0;
    const unsub = registry.subscribe(() => {
      notifyCount++;
    });

    // Register is idempotent; extendsMod='default' matches scope='mods', so plugin activates immediately
    registry.register(plugin);
    registry.register(plugin);
    expect(activateCount).toBe(1);
    expect(notifyCount).toBe(1);
    expect(registry.isActive('test.lifecycle')).toBe(true);
    expect(registry.getCommands().map((c) => c.id)).toEqual(['lifecycle:ping']);

    // Identical setWorkspaceContext is a strict no-op (prevents re-entrant render loops!)
    registry.setWorkspaceContext({ extendsMod: 'default', activeWorkspace: 'mod' });
    expect(notifyCount).toBe(1);

    // Switching workspace to standalone GameSet ('empty') deactivates a 'mods'-scoped plugin
    registry.setWorkspaceContext({ extendsMod: 'empty' });
    expect(registry.isActive('test.lifecycle')).toBe(false);
    expect(cleanupCount).toBe(1);
    expect(deactivateCount).toBe(1);
    expect(registry.getCommands()).toEqual([]);

    // Switching back to an Extension mod ('default') re-activates cleanly
    registry.setWorkspaceContext({ extendsMod: 'default' });
    expect(activateCount).toBe(2);
    expect(registry.isActive('test.lifecycle')).toBe(true);

    // Settings updates, applyDraftState, and resetSettings persist and notify listeners
    registry.updateSettings('test.lifecycle', { quality: 95, prefix: 'custom_' });
    expect(settingsSnapshots.at(-1)).toMatchObject({ quality: 95, prefix: 'custom_' });
    expect(JSON.parse(storage.map.get('sbx.plugin.test.lifecycle')!).settings.quality).toBe(95);

    registry.applyDraftState('test.lifecycle', {
      enabled: false,
      scope: 'all',
      settings: { quality: 45 },
    });
    expect(registry.isActive('test.lifecycle')).toBe(false);
    expect(registry.getState('test.lifecycle')).toMatchObject({
      enabled: false,
      scope: 'all',
      active: false,
    });

    expect(registry.enable('test.lifecycle')).toBe(true);
    expect(registry.isActive('test.lifecycle')).toBe(true);

    registry.resetSettings('test.lifecycle');
    expect(registry.getState('test.lifecycle')?.settings.quality).toBe(80);
    expect(registry.getState('test.lifecycle')?.settings.prefix).toBe('sbx_');

    // Disable & unregister invoke cleanup + dispose
    expect(registry.disable('test.lifecycle')).toBe(true);
    expect(registry.isActive('test.lifecycle')).toBe(false);
    expect(registry.unregister('test.lifecycle')).toBe(true);
    expect(disposeCount).toBe(1);
    expect(registry.listPlugins()).toEqual([]);

    unsub();
    expect(globalPluginRegistry).toBeInstanceOf(PluginRegistry);
  });

  it('3. Registers, filters, and disposes all 5 extension points (commands, exporters, importers, validators, panels, entityActions)', async () => {
    const registry = new PluginRegistry({
      storage: null,
      initialContext: { extendsMod: 'default', activeWorkspace: 'mod', targetVersion: '0.1.5.1' },
    });

    const executed: string[] = [];
    let unregExtraCmd: (() => void) | undefined;

    const fullPlugin: ToolkitPlugin = {
      manifest: {
        id: 'test.all-points',
        name: 'All Extension Points',
        version: '1.0.0',
        description: 'Exercises every extension point.',
        category: 'exporter',
        scope: 'all',
        defaultEnabled: true,
        settingsSchema: [{ key: 'maxMass', label: 'Max Mass', type: 'number', defaultValue: 200 }],
        capabilities: {
          commands: true,
          exporters: true,
          importers: true,
          validators: true,
          panels: true,
          entityActions: true,
        },
      },
      activate(ctx) {
        ctx.registerCommand({
          id: 'mod:only-cmd',
          label: 'Mod Command',
          category: 'Tools',
          workspace: 'mod',
          menuGroup: 'Tools',
          run: (env) => {
            executed.push(`cmd:${String(env.settings.maxMass)}`);
          },
        });
        unregExtraCmd = ctx.registerCommand({
          id: 'ships:cond-cmd',
          label: 'Ships Conditional Command',
          category: 'Tools',
          workspace: 'ships',
          when: (env) => env.targetVersion === '0.1.6',
          run: () => {
            executed.push('ships-cmd');
          },
        });

        ctx.registerExporter({
          id: 'exp-mods-only',
          label: 'Mod Manifest (.json)',
          extensions: ['.json'],
          scope: 'mods',
          exportWorkspace: () => {
            executed.push('exported');
          },
        });

        ctx.registerImporter({
          id: 'imp-all',
          label: 'Custom Pack (.spack)',
          extensions: ['.spack'],
          importFiles: (files) => {
            executed.push(`imported:${Object.keys(files).length}`);
          },
        });

        ctx.registerValidator({
          id: 'val-mass-budget',
          label: 'Mass Budget Validator',
          validate: (input, env) => {
            const limit = Number(env.settings.maxMass ?? 200);
            return (input.blocks ?? [])
              .filter((b) => Number(b.raw.Mass ?? 0) > limit)
              .map((b) => ({
                severity: 'info' as const,
                code: 'PLUGIN_MASS_BUDGET',
                entityType: 'block' as const,
                entityId: b.id,
                field: 'Mass',
                message: `Mass exceeds budget ${limit}.`,
              }));
          },
        });

        ctx.registerPanel({
          id: 'panel-inspector',
          title: 'Plugin Inspector',
          workspace: 'mod',
          defaultZone: 'right',
          mount: () => () => {
            executed.push('panel-unmounted');
          },
        });

        ctx.registerEntityAction({
          id: 'act-block-audit',
          buttonId: 'btn-block-audit',
          label: 'Audit',
          entityKinds: ['block', 'ship'],
          when: (_env, entity) => Boolean(entity),
          run: (_env, entity) => {
            executed.push(`entity:${JSON.stringify(entity)}`);
          },
        });
      },
    };

    registry.register(fullPlugin);

    // Commands filter by workspace and `when` predicate
    expect(registry.getCommands().map((c) => c.id)).toEqual(['mod:only-cmd']);
    expect(registry.getCommands({ activeWorkspace: 'ships', targetVersion: '0.1.5.1' })).toEqual([]);
    expect(registry.getCommands({ activeWorkspace: 'ships', targetVersion: '0.1.6' }).map((c) => c.id)).toEqual([
      'ships:cond-cmd',
    ]);
    unregExtraCmd?.();
    expect(registry.getCommands({ activeWorkspace: 'ships', targetVersion: '0.1.6' })).toEqual([]);

    const modCmd = registry.getCommands()[0]!;
    expect(modCmd.pluginId).toBe('test.all-points');
    await modCmd.run({ ...registry.getWorkspaceContext(), settings: registry.getState('test.all-points')!.settings });
    expect(executed).toContain('cmd:200');

    // Exporters & Importers respect per-descriptor scope
    expect(registry.getExporters().map((e) => e.id)).toEqual(['exp-mods-only']);
    expect(registry.getExporters({ extendsMod: 'empty' })).toEqual([]);
    expect(registry.getImporters().map((i) => i.id)).toEqual(['imp-all']);

    // Validators run with current settings and stamp pluginId automatically
    const diags = registry.runValidators({
      blocks: [
        { id: 'light_hull', raw: { Mass: 50 } },
        { id: 'heavy_core', raw: { Mass: 240 } },
      ],
    });
    expect(diags).toEqual([
      {
        severity: 'info',
        code: 'PLUGIN_MASS_BUDGET',
        entityType: 'block',
        entityId: 'heavy_core',
        field: 'Mass',
        message: 'Mass exceeds budget 200.',
        pluginId: 'test.all-points',
      },
    ]);

    // Panels filter by workspace
    expect(registry.getPanels('mod').map((p) => p.id)).toEqual(['panel-inspector']);
    expect(registry.getPanels('studio')).toEqual([]);

    // Entity actions filter by entity kind and `when`
    expect(registry.getEntityActions('block', undefined, { id: 'b1' }).map((a) => a.id)).toEqual(['act-block-audit']);
    expect(registry.getEntityActions('block', undefined, null)).toEqual([]);
    expect(registry.getEntityActions('item', undefined, { id: 'i1' })).toEqual([]);

    registry.disposeAll();
    expect(registry.listPlugins()).toEqual([]);
  });

  it('4. Isolates activate() and validator.validate() exceptions without leaking partial registrations or crashing healthy plugins', () => {
    const registry = new PluginRegistry({ storage: null });
    let shouldFailActivate = true;

    const flakyPlugin: ToolkitPlugin = {
      manifest: {
        id: 'test.flaky',
        name: 'Flaky Plugin',
        version: '1.0.0',
        description: 'Throws on first activate.',
        category: 'validator',
        scope: 'all',
        defaultEnabled: true,
        capabilities: { commands: true, validators: true },
      },
      activate(ctx) {
        ctx.registerCommand({
          id: 'flaky:leaked-cmd',
          label: 'Should Not Leak',
          category: 'Tools',
          run: () => {},
        });
        if (shouldFailActivate) {
          throw new Error('Synthetic activate explosion');
        }
        ctx.registerValidator({
          id: 'flaky:bad-validator',
          label: 'Throwing Validator',
          validate: () => {
            throw new Error('Validator crash');
          },
        });
      },
    };

    const healthyPlugin: ToolkitPlugin = {
      manifest: {
        id: 'test.healthy',
        name: 'Healthy Plugin',
        version: '1.0.0',
        description: 'Remains unaffected by sibling failures.',
        category: 'validator',
        scope: 'all',
        defaultEnabled: true,
        capabilities: { validators: true },
      },
      activate(ctx) {
        ctx.registerValidator({
          id: 'healthy:check',
          label: 'Healthy Check',
          validate: () => [
            {
              severity: 'warning',
              code: 'HEALTHY_WARN',
              entityType: 'workspace',
              entityId: 'root',
              message: 'Healthy check ran.',
            },
          ],
        });
      },
    };

    registry.register(flakyPlugin);
    registry.register(healthyPlugin);

    // Flaky plugin failed cleanly: partial command rolled back, error recorded, healthy plugin active
    expect(registry.isActive('test.flaky')).toBe(false);
    expect(registry.getState('test.flaky')?.error).toBe('Synthetic activate explosion');
    expect(registry.getCommands().some((c) => c.id === 'flaky:leaked-cmd')).toBe(false);
    expect(registry.isActive('test.healthy')).toBe(true);

    // Recover flaky plugin via enable(), then verify throwing validator still doesn't break healthy validator
    shouldFailActivate = false;
    expect(registry.enable('test.flaky')).toBe(true);
    expect(registry.isActive('test.flaky')).toBe(true);
    expect(registry.getState('test.flaky')?.error).toBeUndefined();

    const diags = registry.runValidators({});
    expect(diags).toEqual([
      {
        severity: 'warning',
        code: 'HEALTHY_WARN',
        entityType: 'workspace',
        entityId: 'root',
        message: 'Healthy check ran.',
        pluginId: 'test.healthy',
      },
    ]);
  });
});
