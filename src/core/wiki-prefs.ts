// Core Plugin / Add-on preferences and configurable parser presets for the MediaWiki Exporter.
// Pure TypeScript (safe localStorage access; zero DOM / Three.js imports).

export type WikiScope = 'all' | 'gamesets' | 'mods';
export type WikiImageSyntax = 'plain' | 'file-thumb';
export type WikiImageSize = 256 | 512 | 600 | 1024;

export const WIKI_IMAGE_SIZES: readonly WikiImageSize[] = [256, 512, 600, 1024];

export interface WikiParserPreset {
  id: string;
  name: string;
  builtIn?: boolean;
  baseUrl: string;
  blockTemplate: string;
  itemTemplate: string;
  mobTemplate: string;
  imageSyntax: WikiImageSyntax;
  includeSpecs: boolean;
  includeObtaining: boolean;
  includeUsage: boolean;
  includeMobDrops: boolean;
  includeRecipeInInfobox: boolean;
  blockCategory: string;
  itemCategory: string;
  mobCategory: string;
}

export interface WikiAddonPrefs {
  enabled: boolean;
  showListLinks: boolean;
  scope: WikiScope;
  imageSize: WikiImageSize;
  activePresetId: string;
  customPresets: WikiParserPreset[];
}

export const WIKI_ADDON_STORAGE_KEY = 'sbx.addon.wiki.v1';

export const BUILTIN_WIKI_PRESETS: readonly WikiParserPreset[] = [
  {
    id: 'spacebox-miraheze',
    name: 'Spacebox Miraheze Wiki (Official)',
    builtIn: true,
    baseUrl: 'https://spacebox.miraheze.org/wiki',
    blockTemplate: 'BlockInfobox',
    itemTemplate: 'ItemInfobox',
    mobTemplate: 'MobInfobox',
    imageSyntax: 'plain',
    includeSpecs: true,
    includeObtaining: true,
    includeUsage: true,
    includeMobDrops: true,
    includeRecipeInInfobox: true,
    blockCategory: 'Blocks',
    itemCategory: 'Items',
    mobCategory: 'Mobs',
  },
  {
    id: 'miraheze-file-thumb',
    name: 'Spacebox Wiki ([[File:...|thumb]] Images)',
    builtIn: true,
    baseUrl: 'https://spacebox.miraheze.org/wiki',
    blockTemplate: 'BlockInfobox',
    itemTemplate: 'ItemInfobox',
    mobTemplate: 'MobInfobox',
    imageSyntax: 'file-thumb',
    includeSpecs: true,
    includeObtaining: true,
    includeUsage: true,
    includeMobDrops: true,
    includeRecipeInInfobox: true,
    blockCategory: 'Blocks',
    itemCategory: 'Items',
    mobCategory: 'Mobs',
  },
  {
    id: 'minimal-stub',
    name: 'Minimal Infobox Stub',
    builtIn: true,
    baseUrl: 'https://spacebox.miraheze.org/wiki',
    blockTemplate: 'BlockInfobox',
    itemTemplate: 'ItemInfobox',
    mobTemplate: 'MobInfobox',
    imageSyntax: 'plain',
    includeSpecs: false,
    includeObtaining: true,
    includeUsage: false,
    includeMobDrops: false,
    includeRecipeInInfobox: true,
    blockCategory: 'Blocks',
    itemCategory: 'Items',
    mobCategory: 'Mobs',
  },
];

export const DEFAULT_WIKI_ADDON_PREFS: WikiAddonPrefs = {
  enabled: true,
  showListLinks: true,
  scope: 'all',
  imageSize: 512,
  activePresetId: 'spacebox-miraheze',
  customPresets: [],
};

const listeners = new Set<(prefs: WikiAddonPrefs) => void>();

export function cloneWikiPreset(p: WikiParserPreset): WikiParserPreset {
  return { ...p };
}

export function normalizeWikiImageSize(v: unknown): WikiImageSize {
  const n = Number(v);
  if (n === 256 || n === 512 || n === 600 || n === 1024) return n;
  return 512;
}

export function cloneWikiAddonPrefs(p: WikiAddonPrefs): WikiAddonPrefs {
  return {
    enabled: p.enabled !== false,
    showListLinks: p.showListLinks !== false,
    scope: p.scope === 'gamesets' || p.scope === 'mods' ? p.scope : 'all',
    imageSize: normalizeWikiImageSize(p.imageSize),
    activePresetId: typeof p.activePresetId === 'string' && p.activePresetId ? p.activePresetId : 'spacebox-miraheze',
    customPresets: Array.isArray(p.customPresets) ? p.customPresets.map((c) => cloneWikiPreset(c)) : [],
  };
}

export function getAllWikiPresets(prefs: WikiAddonPrefs): WikiParserPreset[] {
  return [...BUILTIN_WIKI_PRESETS.map(cloneWikiPreset), ...(prefs.customPresets ?? []).map(cloneWikiPreset)];
}

export function getActiveWikiPreset(prefs: WikiAddonPrefs): WikiParserPreset {
  const all = getAllWikiPresets(prefs);
  return all.find((p) => p.id === prefs.activePresetId) ?? cloneWikiPreset(BUILTIN_WIKI_PRESETS[0]!);
}

/** Creates a new editable custom preset cloned from `base` (defaults to Official Miraheze preset). */
export function createCustomWikiPreset(name: string, base?: WikiParserPreset): WikiParserPreset {
  const src = base ?? BUILTIN_WIKI_PRESETS[0]!;
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom';
  return {
    ...src,
    id: `custom-${slug}-${Date.now().toString(36).slice(-4)}`,
    name: name.trim() || 'Custom Wiki Preset',
    builtIn: false,
  };
}

/**
 * Returns whether the MediaWiki Exporter add-on should be active for a workspace
 * given its `Extends` setting (`'empty'` or empty string = Base GameSet; anything else = Extension Mod).
 */
export function isWikiAddonActiveForWorkspace(prefs: WikiAddonPrefs, extendsMod: string | undefined): boolean {
  if (!prefs.enabled) return false;
  const ext = (extendsMod ?? '').trim().toLowerCase();
  const isGameSet = ext === '' || ext === 'empty';
  if (prefs.scope === 'gamesets') return isGameSet;
  if (prefs.scope === 'mods') return !isGameSet;
  return true;
}

export function loadWikiAddonPrefs(): WikiAddonPrefs {
  try {
    if (typeof localStorage === 'undefined') return cloneWikiAddonPrefs(DEFAULT_WIKI_ADDON_PREFS);
    const raw = localStorage.getItem(WIKI_ADDON_STORAGE_KEY);
    if (!raw) return cloneWikiAddonPrefs(DEFAULT_WIKI_ADDON_PREFS);
    const parsed = JSON.parse(raw) as Partial<WikiAddonPrefs>;
    return cloneWikiAddonPrefs({
      ...DEFAULT_WIKI_ADDON_PREFS,
      ...parsed,
      customPresets: Array.isArray(parsed.customPresets) ? parsed.customPresets : [],
    });
  } catch {
    return cloneWikiAddonPrefs(DEFAULT_WIKI_ADDON_PREFS);
  }
}

export function saveWikiAddonPrefs(prefs: WikiAddonPrefs): void {
  const clean = cloneWikiAddonPrefs(prefs);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WIKI_ADDON_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    /* ignore storage errors */
  }
  for (const fn of listeners) fn(cloneWikiAddonPrefs(clean));
}

export function onWikiAddonPrefsChange(fn: (prefs: WikiAddonPrefs) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
