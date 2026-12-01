// Versioned plugin settings persistence (`sbx.plugin.<id>`), legacy key migration,
// schema-driven defaults, and workspace scope evaluation (`all` / `gamesets` / `mods`).
// Strictly pure TypeScript: zero browser DOM globals and zero 3D engine imports.

import type { PluginScope, PluginSettingField, ToolkitPlugin } from './types';

export const PLUGIN_STORAGE_PREFIX = 'sbx.plugin.';
export const PLUGIN_STORAGE_VERSION = 1;

export interface PluginStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export function pluginStorageKey(id: string): string {
  return `${PLUGIN_STORAGE_PREFIX}${id}`;
}

export function isValidPluginScope(value: unknown): value is PluginScope {
  return value === 'all' || value === 'gamesets' || value === 'mods';
}

/**
 * Evaluates whether a plugin configured with `scope` should be active for a workspace's `Extends` value:
 * - `'all'` -> always `true`
 * - `'gamesets'` -> active when `extendsMod` is empty or `'empty'` (standalone GameSets)
 * - `'mods'` -> active when `extendsMod` is non-empty and not `'empty'` (Extension mods)
 */
export function isPluginScopeActive(scope: PluginScope, extendsMod?: string): boolean {
  if (scope === 'all') return true;
  const norm = typeof extendsMod === 'string' ? extendsMod.trim().toLowerCase() : '';
  const isStandaloneGameSet = !norm || norm === 'empty';
  return scope === 'gamesets' ? isStandaloneGameSet : !isStandaloneGameSet;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function cloneSettingValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => cloneSettingValue(item)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = cloneSettingValue(v);
    }
    return out as T;
  }
  return value;
}

export function buildDefaultPluginSettings(
  schema?: ReadonlyArray<PluginSettingField>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!schema) return out;
  for (const field of schema) {
    out[field.key] = cloneSettingValue(field.defaultValue);
  }
  return out;
}

export function sanitizePluginSettings(
  raw: Record<string, unknown> | null | undefined,
  schema?: ReadonlyArray<PluginSettingField>,
): Record<string, unknown> {
  const out = buildDefaultPluginSettings(schema);
  if (!raw || !isPlainObject(raw)) return out;

  const schemaByKey = new Map<string, PluginSettingField>();
  for (const field of schema ?? []) {
    schemaByKey.set(field.key, field);
  }

  for (const [key, val] of Object.entries(raw)) {
    const field = schemaByKey.get(key);
    if (!field) {
      out[key] = cloneSettingValue(val);
      continue;
    }

    switch (field.type) {
      case 'boolean':
        if (typeof val === 'boolean') {
          out[key] = val;
        }
        break;
      case 'string':
        if (typeof val === 'string') {
          out[key] = val;
        }
        break;
      case 'number': {
        const num = typeof val === 'number' ? val : Number(val);
        if (typeof val !== 'boolean' && val !== null && val !== '' && Number.isFinite(num)) {
          let clamped = num;
          if (typeof field.min === 'number') clamped = Math.max(field.min, clamped);
          if (typeof field.max === 'number') clamped = Math.min(field.max, clamped);
          out[key] = clamped;
        }
        break;
      }
      case 'select': {
        if (typeof val === 'string' && val.length > 0) {
          if (typeof field.defaultValue === 'number') {
            const asNum = Number(val);
            out[key] = Number.isFinite(asNum) ? asNum : out[key];
          } else {
            out[key] = val;
          }
        } else if (typeof val === 'number' && Number.isFinite(val)) {
          out[key] = typeof field.defaultValue === 'number' ? val : String(val);
        }
        break;
      }
    }
  }

  return out;
}

function getDefaultStorage(): PluginStorageLike | null {
  try {
    if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.getItem === 'function') {
      return localStorage;
    }
  } catch {
    /* storage blocked or unavailable */
  }
  return null;
}

export interface HydratedPluginState {
  enabled: boolean;
  scope: PluginScope;
  settings: Record<string, unknown>;
  migratedFromLegacy: boolean;
}

export function loadPluginStoredState(
  plugin: Pick<ToolkitPlugin, 'manifest' | 'legacyStorageKey' | 'migrateSettings'>,
  storage?: PluginStorageLike | null,
): HydratedPluginState {
  const store = storage === undefined ? getDefaultStorage() : storage;
  const manifest = plugin.manifest;
  const defaults = (): HydratedPluginState => ({
    enabled: manifest.defaultEnabled,
    scope: manifest.scope,
    settings: buildDefaultPluginSettings(manifest.settingsSchema),
    migratedFromLegacy: false,
  });

  if (!store) return defaults();

  try {
    const primaryRaw = store.getItem(pluginStorageKey(manifest.id));
    if (primaryRaw) {
      const parsed = JSON.parse(primaryRaw) as unknown;
      if (isPlainObject(parsed)) {
        return {
          enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : manifest.defaultEnabled,
          scope: isValidPluginScope(parsed.scope) ? parsed.scope : manifest.scope,
          settings: sanitizePluginSettings(
            isPlainObject(parsed.settings) ? parsed.settings : undefined,
            manifest.settingsSchema,
          ),
          migratedFromLegacy: false,
        };
      }
    }
  } catch {
    /* fall through to legacy or defaults */
  }

  if (plugin.legacyStorageKey) {
    try {
      const legacyText = store.getItem(plugin.legacyStorageKey);
      if (legacyText) {
        const legacyParsed = JSON.parse(legacyText) as unknown;
        const migrated = plugin.migrateSettings
          ? plugin.migrateSettings(legacyParsed)
          : isPlainObject(legacyParsed)
          ? {
              enabled: typeof legacyParsed.enabled === 'boolean' ? legacyParsed.enabled : undefined,
              scope: isValidPluginScope(legacyParsed.scope) ? legacyParsed.scope : undefined,
              settings: legacyParsed,
            }
          : null;
        if (migrated) {
          return {
            enabled: typeof migrated.enabled === 'boolean' ? migrated.enabled : manifest.defaultEnabled,
            scope: isValidPluginScope(migrated.scope) ? migrated.scope : manifest.scope,
            settings: sanitizePluginSettings(migrated.settings, manifest.settingsSchema),
            migratedFromLegacy: true,
          };
        }
      }
    } catch {
      /* ignore malformed legacy storage */
    }
  }

  return defaults();
}

export function savePluginStoredState(
  pluginId: string,
  state: { enabled: boolean; scope: PluginScope; settings: Record<string, unknown> },
  storage?: PluginStorageLike | null,
): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(
      pluginStorageKey(pluginId),
      JSON.stringify({
        version: PLUGIN_STORAGE_VERSION,
        enabled: state.enabled,
        scope: state.scope,
        settings: state.settings,
      }),
    );
  } catch {
    /* ignore quota or restricted storage errors */
  }
}
