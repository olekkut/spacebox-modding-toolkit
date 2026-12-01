# Spacebox Modding Toolkit — Extension & Plugin Developer Guide

The Spacebox Modding Toolkit provides a typed, modular **Core Plugin Architecture** that allows built-in features (such as the MediaWiki Exporter) and custom developer extensions to register commands, exporters/importers, schema validators, dockable tool panels, and entity context actions without modifying core panels or workspace shell code.

---

## 1. Two-Layer Architecture

To preserve headless Node.js / CLI compatibility and strict architectural separation, the plugin system is split into two layers:

1. **Pure Core Registry (`src/core/plugins/`) — Zero DOM & Zero Three.js:**
   - Contains `PluginRegistry`, `globalPluginRegistry`, manifest/extension-point types (`types.ts`), and scoped settings storage (`storage.ts`).
   - Completely free of `window`, `document`, `HTMLElement`, or `three` imports so plugins, validators, and headless batch scripts can be executed and tested directly in Vitest or Node.js.
   - Panel mount containers are typed as `unknown` at the core boundary and narrowed to `HTMLElement` only inside UI-layer plugins.

2. **UI Plugin Host (`src/ui/plugins/`) — Leaf UI Adapter:**
   - Connects `PluginRegistry` to `StudioStore`, the Desktop Menu Bar, Ribbon, Command Palette (`Ctrl+K` / `F1`), `Validate & Inspect` modal, `DockManager`, `Preferences > Add-ons`, and entity inspectors (`BlocksPanel`, `ItemsPanel`, `MobsPanel`, `ShipBuilderPanel`, `OverviewPanel`).
   - Implemented as a strict leaf adapter (`plugin-host.ts`) with zero circular dependencies back into workspace shells or Mod Hub panels.

---

## 2. Plugin Manifest & Scoping

Every plugin declares a `ToolkitPluginManifest` describing its identity, default activation scope, capabilities, and optional declarative settings schema:

```ts
import type { ToolkitPluginManifest } from '../core/plugins';

export const EXAMPLE_MANIFEST: ToolkitPluginManifest = {
  id: 'community.mass-audit',
  name: 'Block Mass & Balance Auditor',
  version: '1.0.0',
  description: 'Audits block mass-to-durability ratios and adds quick inspector actions.',
  author: 'olekkut',
  category: 'validator', // 'exporter' | 'importer' | 'validator' | 'tool' | 'panel' | 'theme'
  scope: 'all',          // 'all' | 'gamesets' | 'mods'
  defaultEnabled: true,
  capabilities: {
    commands: true,
    validators: true,
    entityActions: true,
  },
  settingsSchema: [
    {
      key: 'maxMassRatio',
      label: 'Max Mass-to-Durability Ratio',
      type: 'number',
      defaultValue: 4.0,
      min: 0.5,
      max: 50,
      description: 'Warn when a block exceeds this Mass / Durability ratio.',
    },
    {
      key: 'strictMode',
      label: 'Report as Error Instead of Warning',
      type: 'boolean',
      defaultValue: false,
    },
  ],
};
```

### Workspace Activation Scopes (`PluginScope`)

A plugin is **active** if and only if `enabled === true` **and** its configured `PluginScope` matches the active workspace's `config.json` `Extends` field (`isPluginScopeActive(scope, extendsMod)`):

| `scope` | Active When | Typical Use Case |
| :--- | :--- | :--- |
| `'all'` | Always active when enabled | Universal utilities, exporters, and validators |
| `'gamesets'` | `!extendsMod \|\| extendsMod === '' \|\| extendsMod === 'empty'` | Standalone total-conversion GameSet authoring tools |
| `'mods'` | `Boolean(extendsMod && extendsMod !== 'empty')` | Extension mods layered on top of `default` or another GameSet |

Users can override both `enabled` and `scope` per plugin in **Preferences > Add-ons**.

---

## 3. Versioned Settings Persistence & Legacy Migration

Each plugin's state (`{ enabled, scope, settings }`) is persisted in `localStorage` under `sbx.plugin.<id>` (`PLUGIN_STORAGE_PREFIX = 'sbx.plugin.'`), hydrated against `manifest.settingsSchema` defaults so newly added setting keys always receive valid fallback values.

- **Draft-Until-Apply in Preferences:** Opening **Preferences > Add-ons** edits an in-memory draft copy. Neither `PluginRegistry` nor `localStorage` is mutated until the user clicks **Apply** or **OK** (**Cancel** discards all draft edits).
- **Legacy Key Migration:** Plugins migrating from older standalone keys can specify `legacyStorageKey` and `migrateSettings(raw)` on `ToolkitPlugin`:

```ts
import type { ToolkitPlugin } from '../core/plugins';

export const LEGACY_COMPAT_PLUGIN: ToolkitPlugin = {
  manifest: EXAMPLE_MANIFEST,
  legacyStorageKey: 'sbx.legacy.mass_audit.v1',
  migrateSettings(raw: unknown) {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    return {
      enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
      scope: obj.onlyMods === true ? 'mods' : 'all',
      settings: {
        maxMassRatio: typeof obj.threshold === 'number' ? obj.threshold : 4.0,
      },
    };
  },
  activate(ctx) {
    // Register capabilities here
  },
};
```

---

## 4. The 5 Typed Extension Points

Inside `activate(ctx: PluginActivationContext)`, a plugin registers its capabilities. Every `register*` call returns an `() => void` disposer, and the registry automatically cleans up all registrations belonging to `ctx.pluginId` whenever the plugin is deactivated, disabled, or unregistered.

### 4.1 Commands & Keybindings (`registerCommand`)

Commands appear automatically in the **Command Palette** (`Ctrl+K` / `F1`), optional **Desktop Menu Bar** group (`menuGroup`), and optional **Ribbon** toolbar (`ribbon`):

```ts
ctx.registerCommand({
  id: 'mass-audit:normalize-blocks',
  label: 'Normalize Custom Block Masses',
  category: 'Tools',
  hint: 'Mass Audit',
  keywords: 'mass balance physics blocks',
  defaultShortcut: 'Ctrl+Alt+M',
  workspace: 'mod',
  menuGroup: 'Tools',
  ribbon: {
    workspace: 'mod',
    group: 'Audit',
    icon: 'sliders',
    buttonId: 'rb-mass-normalize',
    title: 'Normalize block masses across workspace',
  },
  when: (env) => env.activeWorkspace === 'mod',
  run: (env) => {
    env.status?.(`Checked workspace (${env.targetVersion ?? 'default'}) with ratio ${String(env.settings.maxMassRatio)}`);
  },
});
```

### 4.2 Exporters & Importers (`registerExporter` / `registerImporter`)

Registered exporters surface automatically in `OverviewPanel` export actions and programmatic export pipelines; importers handle custom file bundles:

```ts
ctx.registerExporter({
  id: 'mass-audit:csv-report',
  label: 'Export Block Balance CSV (.csv)',
  extensions: ['.csv'],
  description: 'Exports a spreadsheet of block IDs, masses, durabilities, and drill power.',
  scope: 'all',
  exportWorkspace: async (env) => {
    env.status?.('Exported block balance CSV report.');
  },
});

ctx.registerImporter({
  id: 'mass-audit:csv-import',
  label: 'Import Block Balance CSV',
  extensions: ['.csv'],
  importFiles: async (files, env) => {
    const csvNames = Object.keys(files).filter((p) => p.endsWith('.csv'));
    env.status?.(`Imported ${csvNames.length} balance table(s).`);
  },
});
```

### 4.3 Validators & Diagnostics (`registerValidator`)

Validators run alongside built-in Spacebox schema checks in **Help > Validate & Inspect**, supporting `'error'`, `'warning'`, `'deprecated'`, and `'info'` severities:

```ts
ctx.registerValidator({
  id: 'mass-audit:ratio-check',
  label: 'Block Mass-to-Durability Ratio Validator',
  validate: (input, env) => {
    const maxRatio = Number(env.settings.maxMassRatio ?? 4.0);
    const strict = Boolean(env.settings.strictMode);
    const out = [];

    for (const block of input.blocks) {
      const mass = Number(block.Mass ?? 1);
      const dur = Math.max(1, Number(block.Durability ?? 1));
      if (mass / dur > maxRatio) {
        out.push({
          severity: strict ? ('error' as const) : ('warning' as const),
          code: 'AUDIT_MASS_RATIO',
          entityType: 'block' as const,
          entityId: block.ID,
          field: 'Mass',
          message: `Block "${block.ID}" has Mass/Durability ratio ${(mass / dur).toFixed(1)} (> ${maxRatio}).`,
          suggestion: 'Increase Durability or lower Mass to keep ship thruster handling balanced.',
        });
      }
    }
    return out;
  },
});
```

### 4.4 Dockable Panels / Tool Windows (`registerPanel`)

UI plugins can register dockable tool windows mounted directly into the active workspace's `DockManager`:

```ts
ctx.registerPanel({
  id: 'plugin-balance-summary',
  title: 'Balance Summary',
  workspace: 'mod',
  defaultZone: 'right',
  icon: 'layers',
  mount: (container, env) => {
    const el = container as HTMLElement;
    el.innerHTML = `<div style="padding:8px;font-size:11px;color:var(--text);">Target: ${env.targetVersion ?? ''}</div>`;
    return () => {
      el.innerHTML = '';
    };
  },
});
```

### 4.5 Entity Context Actions (`registerEntityAction`)

Entity context actions inject clean DCC toolbar buttons into `BlocksPanel` (`'block'`), `ItemsPanel` (`'item'`), `MobsPanel` (`'mob'`), and `ShipBuilderPanel` (`'ship'`):

```ts
ctx.registerEntityAction({
  id: 'mass-audit:inspect-block',
  buttonId: 'blk-mass-audit-btn',
  label: 'Audit Mass',
  title: 'Compute thrust-to-mass impact for this block',
  icon: 'info',
  entityKinds: ['block'],
  when: (env) => env.activeWorkspace === 'mod',
  run: (env, entity) => {
    const payload = entity as { blockId?: string };
    env.status?.(`Audited block "${payload.blockId ?? 'unknown'}".`);
  },
});
```

Standard entity payloads passed by built-in panels:
- `'block'` (`BlocksPanel`): `{ blockId: string, project: StudioProject }`
- `'item'` (`ItemsPanel`): `{ itemId: string, item: ItemJSON }`
- `'mob'` (`MobsPanel`): `{ mobId: string, mob: MobJSON }`
- `'ship'` (`ShipBuilderPanel`): `{ grid: VoxelGrid | null, blockCount: number }`

---

## 5. Plugin Lifecycle & Error Isolation

1. **`register(plugin)`:** Idempotently registers `plugin.manifest.id`, hydrates persisted `{ enabled, scope, settings }` from `sbx.plugin.<id>` (or `legacyStorageKey` via `migrateSettings`), and activates the plugin immediately if `enabled && isPluginScopeActive(scope, workspaceContext.extendsMod)`.
2. **`activate(ctx)`:** Called once when transitioning from inactive to active. May return an optional cleanup callback `() => void`.
   - **Fault Isolation:** If `activate(ctx)` throws an exception, `PluginRegistry` catches it, rolls back any partial registrations made during that `activate` call, records the message on `state.error`, and continues running all other plugins normally. Validators are likewise wrapped in `try/catch` during `runValidators(input)`.
3. **`deactivate()`:** Called when the plugin transitions from active to inactive (disabled by the user or out-of-scope when switching between a standalone GameSet and an Extension Mod). All registered commands, exporters, importers, validators, panels, and entity actions for that plugin are automatically removed prior to `deactivate()`.
4. **`dispose()`:** Called when `registry.unregister(id)` or `registry.disposeAll()` permanently tears down the plugin instance.

---

## 6. Unit Testing a Plugin (`new PluginRegistry()`)

Because `PluginRegistry` is 100% pure TypeScript, plugins can be unit-tested deterministically in Vitest without mounting a browser or WebGL context:

```ts
import { describe, it, expect } from 'vitest';
import { PluginRegistry, type ToolkitPlugin } from '../src/core/plugins';

describe('Custom Mass Audit Plugin', () => {
  it('activates in mod scope, runs validators, and cleans up on disable', () => {
    const registry = new PluginRegistry();
    let deactivated = false;

    const plugin: ToolkitPlugin = {
      manifest: {
        id: 'test.mass-audit',
        name: 'Mass Audit',
        version: '1.0.0',
        description: 'Test validator plugin',
        author: 'olekkut',
        category: 'validator',
        scope: 'mods',
        defaultEnabled: true,
        capabilities: { commands: true, validators: true },
      },
      activate(ctx) {
        ctx.registerCommand({
          id: 'test:ping',
          label: 'Ping',
          category: 'Tools',
          run: () => {},
        });
        return () => {
          deactivated = true;
        };
      },
    };

    // Standalone GameSet (extendsMod = '') -> inactive because scope is 'mods'
    registry.setWorkspaceContext({ extendsMod: '', activeWorkspace: 'mod' });
    registry.register(plugin);
    expect(registry.isActive('test.mass-audit')).toBe(false);
    expect(registry.getCommands()).toHaveLength(0);

    // Switch workspace context to an Extension Mod (extendsMod = 'default') -> activates automatically
    registry.setWorkspaceContext({ extendsMod: 'default', activeWorkspace: 'mod' });
    expect(registry.isActive('test.mass-audit')).toBe(true);
    expect(registry.getCommands().map((c) => c.id)).toContain('test:ping');

    // Disabling tears down commands and invokes cleanup disposer
    registry.disable('test.mass-audit');
    expect(registry.isActive('test.mass-audit')).toBe(false);
    expect(registry.getCommands()).toHaveLength(0);
    expect(deactivated).toBe(true);
  });
});
```
