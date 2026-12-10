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

## 4. The Typed Extension Points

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

### 4.6 3D Design: toolbar commands, shared state and layout presets

While the 3D Design workspace is open, every runtime context (`run`, panel `mount`) has `env.studio`:

| Member | What it gives |
| --- | --- |
| `tool.get()` / `tool.on(fn)` | Edit or Paint mode, draw tool, brush size, opacity (0.05 to 1), colour, layer being painted (`on`, `off`, `em`) |
| `selection.get()` / `selection.on(fn)` | Selected part id and face |
| `hover.get()` / `hover.on(fn)` | Texel under the pointer on the texture canvas and on the model |
| `runCommand(id)` / `commandIds()` | The workspace's own commands (`studio.part.addBox`, `studio.draw.fill`, ...) |
| `pushUndo()` | Records an undo step; call it before changing `env.store.project` |
| `projectChanged('paint' \| 'block')` | Redraws the texture and the model after a change (`block` also refreshes the lists) |

`on(fn)` returns its remover: call it when your panel is disposed. `env.studio` is `undefined` before 3D Design has
been opened, so check it.

A command with `workspace: 'studio'` shows in the command search while 3D Design is open. Add `toolbar` to give it a
button on the texture toolbar, after the first group (`'studio.texture.paint'` in Paint mode,
`'studio.texture.edit'` in Edit mode). `icon` names a ribbon or studio icon, `checked` lights the button, and `when`
greys it out. A plugin command cannot take the id of a built-in command.

`registerLayoutPreset` adds a `Layout: <label>` command. A preset sets any of: `center` (`balanced` keeps the
texture editor's share of the centre, `classic` its width), `uvShare` (0.2 to 0.8), and `left` / `right` (`auto`,
`open`, `folded`).

Example: a toolbar button that flips the layer being painted, and a layout. The
built-in **Texture Helpers (example)** plugin (`src/ui/plugins/texture-helpers-plugin.ts`, off by default, turn it on
in Preferences > Add-ons) is this code:

```ts
activate(ctx) {
  ctx.registerCommand({
    id: 'texture-helpers.mirror',
    label: 'Mirror layer',
    category: 'Texture',
    icon: 'mirror',
    workspace: 'studio',
    toolbar: ['studio.texture.paint'],
    run: (env) => {
      const studio = env.studio;
      const store = env.store as StudioStore | undefined;
      if (!studio || !store) return;
      const tex = store.project.texture;
      const layer = studio.tool.get().layer as 'on' | 'off' | 'em';
      studio.pushUndo();
      mirrorRgbaHorizontally(tex[layer], tex.width, tex.height);
      studio.projectChanged('paint');
    },
  });
  ctx.registerLayoutPreset({
    id: 'texture-helpers.paint-focus', label: 'Paint focus', workspace: 'studio',
    center: 'balanced', uvShare: 0.65, left: 'folded',
  });
}
```

A plugin panel follows the shared tool state the same way: draw once, then return the remover from `env.studio.tool.on`
as the panel's dispose:

```ts
ctx.registerPanel({
  id: 'my-plugin.layer', title: 'Layer', workspace: 'studio', defaultZone: 'right',
  mount: (container, env) => {
    const el = container as HTMLElement;
    if (!env.studio) return;
    const draw = (t: StudioToolSnapshot) => { el.textContent = `Painting the ${t.layer} layer`; };
    draw(env.studio.tool.get());
    return env.studio.tool.on(draw);
  },
});
```

Test it with `bindStudioPlugins(ctx, { host, layout })` from `src/ui/studio/studio-plugins.ts` on a studio context and
a `ToolkitPluginHost` over a fresh `PluginRegistry` (see `tests/studio-plugins.test.ts`).

### 4.7 Mod IDE: open section, shared selection and commands

Once the Mod IDE has been opened, every runtime context has `env.mod` (`ModPluginApi`):

| Member | What it gives |
| --- | --- |
| `section.get()` / `section.on(fn)` | The open section (`overview`, `blocks`, `items`, `mobs`, `projectiles`, `recipes`, `generation`, ...) |
| `selection.get()` / `selection.on(fn)` | The selected block (`blockIndex`), item, mob and projectile |
| `openSection(id)` | Opens a section; false when there is no such section |
| `runCommand(id)` / `commandIds()` | The Mod IDE commands (`mod.entry.new`, `mod.entry.duplicate`, `mod.file.save`, ...); other ids are refused |

`mod.entry.*` act on the list of the open section (or of its open tab: Generation, Recipes, Player), as the ribbon's
New, Duplicate, Delete and Move Up / Down do. Change mod data through `env.store` as before; the open section redraws
on store changes. `env.mod` is `undefined` until the Mod IDE has been opened, so check it.

`registerLayoutPreset` with `workspace: 'mod'` adds a `Layout: <label>` command for the Mod IDE; `nav` sets the
section list (`auto` folds it on narrow windows, `open`, `folded`):

```ts
ctx.registerLayoutPreset({ id: 'my-plugin.roomy', label: 'Roomy', workspace: 'mod', nav: 'folded' });
```

A panel that follows the selected item:

```ts
ctx.registerPanel({
  id: 'my-plugin.item-notes', title: 'Item notes', workspace: 'mod', defaultZone: 'right',
  mount: (container, env) => {
    const el = container as HTMLElement;
    if (!env.mod) return;
    const draw = (sel: ModSelectionSnapshot) => { el.textContent = sel.itemId ?? 'No item selected'; };
    draw(env.mod.selection.get());
    return env.mod.selection.on(draw);
  },
});
```

Test it with `createModPluginApi(hub)` or `bindModPlugins(hub, host)` from `src/ui/mod/mod-plugins.ts` (see
`tests/mod-plugins.test.ts`).

### 4.8 Ship Builder: tool, selection, view and commands

Every runtime context has `env.ships` (`ShipsPluginApi`) once the Ship Builder exists (it is built at start-up):

| Member | What it gives |
| --- | --- |
| `tool.get()` / `tool.on(fn)` | The tool: `remap`, `place` or `erase` |
| `selection.get()` / `selection.on(fn)` | The picked source row (`source`: `key`, `ids`, `props`), the block to place (`placeId`) and its facing (`placeDir`, 0 Down to 5 Forward) and roll (`placeRot`, quarter turns) |
| `view.get()` / `view.on(fn)` | The viewport turntable (`autoRotate`) |
| `setTool(tool)` | Picks Remap, Place or Erase |
| `runCommand(id)` / `commandIds()` | The Ship Builder commands (`ships.source.open`, `ships.tool.place`, `ships.shape.hollow`, `ships.view.top`, `ships.export.sbs`, `ships.layout.viewport`, ...); other ids are refused |

The built-in panels (source list, viewport bar, mode line) read the same state, so a plugin's `setTool` or
`runCommand` shows there at once. The ids are listed in `src/ui/ships/ship-commands.ts` and
`src/ui/ships/ship-layout.ts`.

`registerLayoutPreset` with `workspace: 'ships'` adds a `Layout: <label>` command for the Ship Builder; `source` and
`settings` fold or open the left and right columns (`open` or `folded`; a column left out stays as it is):

```ts
ctx.registerLayoutPreset({ id: 'my-plugin.picker', label: 'Picker Only', workspace: 'ships', source: 'folded', settings: 'open' });
```

A panel that shows the block the Place tool attaches:

```ts
ctx.registerPanel({
  id: 'my-plugin.place-info', title: 'Placing', workspace: 'ships', defaultZone: 'right',
  mount: (container, env) => {
    const el = container as HTMLElement;
    if (!env.ships) return;
    const draw = (sel: ShipSelectionSnapshot) => { el.textContent = sel.placeId ?? 'Nothing to place'; };
    draw(env.ships.selection.get());
    return env.ships.selection.on(draw);
  },
});
```

Test it with `createShipsPluginApi(builder)` or `bindShipPlugins(builder, host)` from `src/ui/ships/ship-plugins.ts`
(see `tests/ship-plugins.test.ts`).

---

## 5. Plugin Lifecycle & Error Isolation

1. **`register(plugin)`:** Idempotently registers `plugin.manifest.id`, hydrates persisted `{ enabled, scope, settings }` from `sbx.plugin.<id>` (or `legacyStorageKey` via `migrateSettings`), and activates the plugin immediately if `enabled && isPluginScopeActive(scope, workspaceContext.extendsMod)`.
2. **`activate(ctx)`:** Called once when transitioning from inactive to active. May return an optional cleanup callback `() => void`.
   - **Fault Isolation:** If `activate(ctx)` throws an exception, `PluginRegistry` catches it, rolls back any partial registrations made during that `activate` call, records the message on `state.error`, and continues running all other plugins normally. Validators are likewise wrapped in `try/catch` during `runValidators(input)`.
3. **`deactivate()`:** Called when the plugin transitions from active to inactive (disabled by the user or out-of-scope when switching between a standalone GameSet and an Extension Mod). All registered commands, exporters, importers, validators, panels, entity actions and layout presets for that plugin are automatically removed prior to `deactivate()`.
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
