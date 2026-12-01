// Built-in MediaWiki Exporter plugin (`builtin.mediawiki`) and non-reentrant bidirectional
// storage bridge with `sbx.addon.wiki.v1` (`src/core/wiki-prefs.ts`).

import {
  pluginStorageKey,
  type PluginActivationContext,
  type PluginRecordState,
  type PluginRegistry,
  type PluginRuntimeContext,
  type PluginScope,
  type ToolkitPlugin,
} from '../../core/plugins';
import {
  BUILTIN_WIKI_PRESETS,
  DEFAULT_WIKI_ADDON_PREFS,
  WIKI_ADDON_STORAGE_KEY,
  cloneWikiAddonPrefs,
  cloneWikiPreset,
  loadWikiAddonPrefs,
  normalizeWikiImageSize,
  onWikiAddonPrefsChange,
  saveWikiAddonPrefs,
  type WikiAddonPrefs,
  type WikiParserPreset,
} from '../../core/wiki-prefs';
import type { StudioProject } from '../../core/model-studio';
import type { ItemJSON } from '../../core/items';
import type { MobJSON } from '../../core/mobs';
import type { StudioStore } from '../studio-store';
import { handleDynamicImportFailure } from '../components/chunk-recovery';

export const MEDIAWIKI_PLUGIN_ID = 'builtin.mediawiki';

function safeGetStorageItem(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.getItem === 'function') {
      return localStorage.getItem(key);
    }
  } catch {
    /* ignore unavailable storage */
  }
  return null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function wikiPrefsToPluginDraft(prefs: WikiAddonPrefs): {
  enabled: boolean;
  scope: PluginScope;
  settings: Record<string, unknown>;
} {
  const clean = cloneWikiAddonPrefs(prefs);
  return {
    enabled: clean.enabled,
    scope: clean.scope,
    settings: {
      showListLinks: clean.showListLinks,
      imageSize: String(clean.imageSize),
      activePresetId: clean.activePresetId,
      customPresets: clean.customPresets.map(cloneWikiPreset),
    },
  };
}

export function pluginStateToWikiPrefs(
  state: Pick<PluginRecordState, 'enabled' | 'scope' | 'settings'>,
  fallback?: WikiAddonPrefs,
): WikiAddonPrefs {
  const base = fallback ?? loadWikiAddonPrefs();
  const s = state.settings ?? {};
  const customPresets = Array.isArray(s.customPresets)
    ? (s.customPresets as WikiParserPreset[]).map(cloneWikiPreset)
    : base.customPresets.map(cloneWikiPreset);
  return cloneWikiAddonPrefs({
    enabled: state.enabled,
    scope: state.scope,
    showListLinks: typeof s.showListLinks === 'boolean' ? s.showListLinks : base.showListLinks,
    imageSize: s.imageSize !== undefined ? normalizeWikiImageSize(s.imageSize) : base.imageSize,
    activePresetId:
      typeof s.activePresetId === 'string' && s.activePresetId.length > 0
        ? s.activePresetId
        : base.activePresetId,
    customPresets,
  });
}

function wikiPrefsEqual(a: WikiAddonPrefs, b: WikiAddonPrefs): boolean {
  return (
    a.enabled === b.enabled &&
    a.scope === b.scope &&
    a.showListLinks === b.showListLinks &&
    a.imageSize === b.imageSize &&
    a.activePresetId === b.activePresetId &&
    JSON.stringify(a.customPresets) === JSON.stringify(b.customPresets)
  );
}

function resolveStore(env: PluginRuntimeContext): StudioStore | null {
  if (env.store && typeof env.store === 'object') {
    return env.store as StudioStore;
  }
  return null;
}

async function loadWikiModalModule(env: PluginRuntimeContext) {
  try {
    return await import('../components/wiki-modal');
  } catch (err) {
    if (
      handleDynamicImportFailure(err, 'MediaWiki Exporter', (ctx) =>
        env.status?.(`Update deployed on server; reload to open ${ctx}`),
      )
    ) {
      return null;
    }
    env.error?.(err instanceof Error ? err.message : String(err));
    return null;
  }
}

async function runWikiPackExport(env: PluginRuntimeContext): Promise<void> {
  const store = resolveStore(env);
  if (!store) return;
  const mod = await loadWikiModalModule(env);
  if (!mod) return;
  try {
    const msg = await mod.exportWikiPackZipAsync(store, { includeBlockRenders: true });
    env.status?.(msg);
  } catch (err) {
    env.error?.(err instanceof Error ? err.message : String(err));
  }
}

function extractBlockProject(store: StudioStore, entity: unknown): StudioProject | null {
  if (isPlainRecord(entity)) {
    if (isPlainRecord(entity.project) && 'meta' in entity.project && 'elements' in entity.project) {
      return entity.project as unknown as StudioProject;
    }
    if ('meta' in entity && 'elements' in entity) {
      return entity as unknown as StudioProject;
    }
    if (typeof entity.blockId === 'string') {
      const hit = store.workspace.projects.find((p) => p.meta.blockId === entity.blockId);
      if (hit) return hit;
    }
  }
  return store.project ?? null;
}

function extractItemTarget(store: StudioStore, entity: unknown): { itemId: string; item: ItemJSON } | null {
  if (isPlainRecord(entity)) {
    const itemId =
      typeof entity.itemId === 'string'
        ? entity.itemId
        : typeof entity.id === 'string'
        ? entity.id
        : null;
    if (itemId) {
      const item = isPlainRecord(entity.item)
        ? (entity.item as unknown as ItemJSON)
        : store.entities.items.get(itemId);
      if (item) return { itemId, item };
    }
  }
  return null;
}

function extractMobTarget(
  store: StudioStore,
  entity: unknown,
): { mobId: string; mob: MobJSON; pngDataUrl: string | null } | null {
  if (isPlainRecord(entity)) {
    const mobId =
      typeof entity.mobId === 'string'
        ? entity.mobId
        : typeof entity.id === 'string'
        ? entity.id
        : null;
    if (mobId) {
      const mob = isPlainRecord(entity.mob)
        ? (entity.mob as unknown as MobJSON)
        : store.entities.mobs.get(mobId);
      if (!mob) return null;
      let pngDataUrl: string | null = null;
      if (typeof entity.pngDataUrl === 'string') {
        pngDataUrl = entity.pngDataUrl;
      } else if (typeof entity.renderWikiPng === 'function') {
        pngDataUrl = (entity.renderWikiPng as (size: number) => string | null)(
          loadWikiAddonPrefs().imageSize,
        );
      }
      return { mobId, mob, pngDataUrl };
    }
  }
  return null;
}

export const MEDIAWIKI_PLUGIN: ToolkitPlugin = {
  manifest: {
    id: MEDIAWIKI_PLUGIN_ID,
    name: 'MediaWiki Exporter',
    version: '1.0.0',
    description:
      'Generate MediaWiki articles, Infobox templates, 600px 3D PNG renders, and Special:Import XML bundles for Blocks, Items, and Mobs.',
    author: 'olekkut',
    category: 'exporter',
    scope: 'all',
    defaultEnabled: true,
    builtIn: true,
    settingsSchema: [
      {
        key: 'showListLinks',
        label: 'Show Spacebox Wiki links in lists',
        type: 'boolean',
        defaultValue: true,
        description: 'Show external wiki page links next to entries in Blocks, Items & Mobs lists.',
      },
      {
        key: 'imageSize',
        label: 'Export image size',
        type: 'select',
        defaultValue: '512',
        description:
          'PNG resolution for 3D Block & Mob renders and nearest-neighbor Item sprite upscaling.',
        options: [
          { value: '256', label: '256 x 256' },
          { value: '512', label: '512 x 512' },
          { value: '600', label: '600 x 600' },
          { value: '1024', label: '1,024 x 1,024' },
        ],
      },
      {
        key: 'activePresetId',
        label: 'Active Wiki Parser Preset',
        type: 'select',
        defaultValue: 'spacebox-miraheze',
        description: 'Parser template and category mapping preset.',
        options: BUILTIN_WIKI_PRESETS.map((p) => ({ value: p.id, label: p.name })),
      },
    ],
    capabilities: {
      commands: true,
      exporters: true,
      entityActions: true,
    },
  },
  legacyStorageKey: WIKI_ADDON_STORAGE_KEY,
  migrateSettings(raw: unknown) {
    if (!isPlainRecord(raw)) return null;
    const prefs = cloneWikiAddonPrefs({
      ...DEFAULT_WIKI_ADDON_PREFS,
      ...(raw as Partial<WikiAddonPrefs>),
      customPresets: Array.isArray(raw.customPresets)
        ? (raw.customPresets as WikiParserPreset[])
        : [],
    });
    return wikiPrefsToPluginDraft(prefs);
  },
  activate(ctx: PluginActivationContext): void {
    ctx.registerCommand({
      id: 'tools:export-wiki-pack',
      label: 'Export MediaWiki Pack (.zip)',
      category: 'Tools',
      hint: 'Tools',
      keywords: 'wiki mediawiki export zip blocks items mobs infobox xml',
      menuGroup: 'Tools',
      run: runWikiPackExport,
    });

    ctx.registerExporter({
      id: 'mediawiki-pack',
      label: 'Export MediaWiki Pack (.zip)',
      extensions: ['.zip'],
      description: 'MediaWiki articles, Infobox templates, 3D PNG renders & Special:Import XML',
      exportWorkspace: runWikiPackExport,
    });

    ctx.registerEntityAction({
      id: 'builtin.mediawiki:block',
      buttonId: 'blk-wiki-btn',
      className: 'dcc-icon-btn rb-hook',
      label: 'Wiki',
      title: 'Generate MediaWiki BlockInfobox source & 600px 3D PNG',
      entityKinds: ['block'],
      run: async (env, entity) => {
        const store = resolveStore(env);
        if (!store) return;
        const project = extractBlockProject(store, entity);
        if (!project) return;
        const mod = await loadWikiModalModule(env);
        mod?.openBlockWikiModal(store, project, env.status);
      },
    });

    ctx.registerEntityAction({
      id: 'builtin.mediawiki:item',
      buttonId: 'it-wiki-btn',
      className: 'dcc-icon-btn',
      label: 'Wiki',
      title: 'Generate MediaWiki ItemInfobox source & Sprite PNG',
      entityKinds: ['item'],
      run: async (env, entity) => {
        const store = resolveStore(env);
        if (!store) return;
        const target = extractItemTarget(store, entity);
        if (!target) return;
        const mod = await loadWikiModalModule(env);
        mod?.openItemWikiModal(store, target.itemId, target.item, env.status);
      },
    });

    ctx.registerEntityAction({
      id: 'builtin.mediawiki:mob',
      buttonId: 'mo-wiki-btn',
      className: 'dcc-icon-btn',
      label: 'Wiki',
      title: 'Generate MediaWiki MobInfobox source & 3D PNG',
      entityKinds: ['mob'],
      run: async (env, entity) => {
        const store = resolveStore(env);
        if (!store) return;
        const target = extractMobTarget(store, entity);
        if (!target) return;
        const mod = await loadWikiModalModule(env);
        mod?.openMobWikiModal(store, target.mobId, target.mob, target.pngDataUrl, env.status);
      },
    });
  },
};

interface MediaWikiBridgeState {
  syncing: boolean;
  lastWikiRaw: string | null;
  lastPluginRaw: string | null;
  dispose: () => void;
}

const REGISTRY_BRIDGES = new WeakMap<PluginRegistry, MediaWikiBridgeState>();

/**
 * Reconciles `registry`'s `builtin.mediawiki` state if `localStorage.getItem(WIKI_ADDON_STORAGE_KEY)`
 * was written directly or reset externally (e.g. between unit tests).
 */
export function reconcileMediaWikiExternalStorage(registry: PluginRegistry): void {
  const bridge = REGISTRY_BRIDGES.get(registry);
  if (!bridge || bridge.syncing) return;

  const currentWikiRaw = safeGetStorageItem(WIKI_ADDON_STORAGE_KEY);
  const currentPluginRaw = safeGetStorageItem(pluginStorageKey(MEDIAWIKI_PLUGIN_ID));

  if (currentWikiRaw === bridge.lastWikiRaw && currentPluginRaw === bridge.lastPluginRaw) {
    return;
  }

  bridge.syncing = true;
  try {
    if (currentWikiRaw !== bridge.lastWikiRaw && currentWikiRaw !== null) {
      const prefs = loadWikiAddonPrefs();
      registry.applyDraftState(MEDIAWIKI_PLUGIN_ID, wikiPrefsToPluginDraft(prefs));
    } else if (currentPluginRaw !== bridge.lastPluginRaw && currentPluginRaw !== null) {
      try {
        const parsed = JSON.parse(currentPluginRaw) as {
          enabled?: boolean;
          scope?: PluginScope;
          settings?: Record<string, unknown>;
        };
        if (isPlainRecord(parsed)) {
          registry.applyDraftState(MEDIAWIKI_PLUGIN_ID, {
            enabled: parsed.enabled,
            scope: parsed.scope,
            settings: isPlainRecord(parsed.settings) ? parsed.settings : undefined,
          });
          const st = registry.getState(MEDIAWIKI_PLUGIN_ID);
          if (st) saveWikiAddonPrefs(pluginStateToWikiPrefs(st));
        }
      } catch {
        /* ignore malformed external JSON */
      }
    } else if (currentWikiRaw === null && currentPluginRaw === null) {
      // Storage was cleared / freshly stubbed: restore default in-memory state if drifted.
      const st = registry.getState(MEDIAWIKI_PLUGIN_ID);
      const defDraft = wikiPrefsToPluginDraft(DEFAULT_WIKI_ADDON_PREFS);
      if (
        st &&
        (st.enabled !== defDraft.enabled ||
          st.scope !== defDraft.scope ||
          String(st.settings.imageSize ?? '512') !== String(defDraft.settings.imageSize) ||
          Boolean(st.settings.showListLinks ?? true) !== Boolean(defDraft.settings.showListLinks) ||
          String(st.settings.activePresetId ?? 'spacebox-miraheze') !==
            String(defDraft.settings.activePresetId))
      ) {
        registry.applyDraftState(MEDIAWIKI_PLUGIN_ID, defDraft);
      }
    }
    bridge.lastWikiRaw = safeGetStorageItem(WIKI_ADDON_STORAGE_KEY);
    bridge.lastPluginRaw = safeGetStorageItem(pluginStorageKey(MEDIAWIKI_PLUGIN_ID));
  } finally {
    bridge.syncing = false;
  }
}

/**
 * Installs a non-reentrant bidirectional bridge between `registry` (`builtin.mediawiki`)
 * and `wiki-prefs.ts` (`sbx.addon.wiki.v1`) so mutating either side updates the other once.
 */
export function bindMediaWikiRegistryBridge(registry: PluginRegistry): () => void {
  const existing = REGISTRY_BRIDGES.get(registry);
  if (existing) {
    reconcileMediaWikiExternalStorage(registry);
    return existing.dispose;
  }

  const state: MediaWikiBridgeState = {
    syncing: false,
    lastWikiRaw: safeGetStorageItem(WIKI_ADDON_STORAGE_KEY),
    lastPluginRaw: safeGetStorageItem(pluginStorageKey(MEDIAWIKI_PLUGIN_ID)),
    dispose: () => {},
  };
  REGISTRY_BRIDGES.set(registry, state);

  // If `sbx.addon.wiki.v1` already exists in localStorage and `sbx.plugin.builtin.mediawiki` didn't
  // or differs on initial bind, reconcile so legacy preferences take immediate effect.
  if (state.lastWikiRaw !== null && state.lastPluginRaw === null) {
    state.syncing = true;
    try {
      registry.applyDraftState(MEDIAWIKI_PLUGIN_ID, wikiPrefsToPluginDraft(loadWikiAddonPrefs()));
      state.lastWikiRaw = safeGetStorageItem(WIKI_ADDON_STORAGE_KEY);
      state.lastPluginRaw = safeGetStorageItem(pluginStorageKey(MEDIAWIKI_PLUGIN_ID));
    } finally {
      state.syncing = false;
    }
  }

  const unsubWiki = onWikiAddonPrefsChange((prefs) => {
    if (state.syncing) return;
    if (!registry.getState(MEDIAWIKI_PLUGIN_ID)) return;
    state.syncing = true;
    try {
      registry.applyDraftState(MEDIAWIKI_PLUGIN_ID, wikiPrefsToPluginDraft(prefs));
      state.lastWikiRaw = safeGetStorageItem(WIKI_ADDON_STORAGE_KEY);
      state.lastPluginRaw = safeGetStorageItem(pluginStorageKey(MEDIAWIKI_PLUGIN_ID));
    } finally {
      state.syncing = false;
    }
  });

  const unsubRegistry = registry.subscribe(() => {
    if (state.syncing) return;
    const rec = registry.getState(MEDIAWIKI_PLUGIN_ID);
    if (!rec) return;
    const currentWiki = loadWikiAddonPrefs();
    const nextWiki = pluginStateToWikiPrefs(rec, currentWiki);
    if (wikiPrefsEqual(currentWiki, nextWiki) && safeGetStorageItem(WIKI_ADDON_STORAGE_KEY) !== null) {
      state.lastWikiRaw = safeGetStorageItem(WIKI_ADDON_STORAGE_KEY);
      state.lastPluginRaw = safeGetStorageItem(pluginStorageKey(MEDIAWIKI_PLUGIN_ID));
      return;
    }
    state.syncing = true;
    try {
      saveWikiAddonPrefs(nextWiki);
      state.lastWikiRaw = safeGetStorageItem(WIKI_ADDON_STORAGE_KEY);
      state.lastPluginRaw = safeGetStorageItem(pluginStorageKey(MEDIAWIKI_PLUGIN_ID));
    } finally {
      state.syncing = false;
    }
  });

  state.dispose = () => {
    unsubWiki();
    unsubRegistry();
    REGISTRY_BRIDGES.delete(registry);
  };

  return state.dispose;
}
