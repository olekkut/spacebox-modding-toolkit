// Pure Preferences state, keybinding override normalization, conflict detection,
// and safe `localStorage` persistence for Window Manager, Appearance, Workspace Defaults, and Shortcuts.
// Strictly pure TypeScript: zero browser DOM globals and zero 3D engine imports.

import { LATEST_VERSION_ID, isSupportedVersionId, type SpaceboxVersionId } from '../schema/versions';

export type UiDensity = 'compact' | 'comfortable';

export interface AppearancePrefs {
  density: UiDensity;
  activeBorderStyle: 'accent' | 'subtle' | 'none';
  accentIntensity: number;
  animationsEnabled: boolean;
  /** Background behind the 3D Design viewport and texture canvas: neutral grey so the art stands out, or the dark UI colour. */
  canvasBackground: CanvasBackground;
}

export type CanvasBackground = 'grey' | 'dark';

/** Colour for a canvas background setting. */
export function canvasBackgroundColor(mode: CanvasBackground): string {
  return mode === 'dark' ? '#141416' : '#3a3a40';
}

export interface WindowManagerPrefs {
  defaultMode: 'hybrid' | 'tiling' | 'floating';
  innerGap: number;
  outerGap: number;
  magneticSnap: boolean;
  showSnapGuides: boolean;
  snapThreshold: number;
  snapAnimations: boolean;
  activePresetId: string;
}

export interface WorkspaceDefaultsPrefs {
  defaultTargetVersion: SpaceboxVersionId;
  defaultAuthor: string;
  defaultExtends: string;
  autoSyncModToShips: boolean;
}

export type KeybindingOverrideMap = Record<string, string>;

export type ShortcutCategory = 'Shell' | 'Window Manager' | '3D Studio' | 'Ship Builder';

export interface ShortcutActionDescriptor {
  id: string;
  label: string;
  category: ShortcutCategory;
  defaultShortcut: string;
}

export interface PrefsStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const APPEARANCE_STORAGE_KEY = 'sbx.prefs.appearance.v1';
export const WM_PREFS_STORAGE_KEY = 'sbx.prefs.wm.v1';
export const WORKSPACE_DEFAULTS_STORAGE_KEY = 'sbx.prefs.workspaceDefaults.v1';
export const KEYBINDS_STORAGE_KEY = 'sbx.prefs.keybinds.v1';

export const DEFAULT_APPEARANCE_PREFS: Readonly<AppearancePrefs> = Object.freeze({
  density: 'compact',
  activeBorderStyle: 'accent',
  accentIntensity: 100,
  animationsEnabled: true,
  canvasBackground: 'grey',
});

export const DEFAULT_WM_PREFS: Readonly<WindowManagerPrefs> = Object.freeze({
  defaultMode: 'hybrid',
  innerGap: 6,
  outerGap: 6,
  magneticSnap: true,
  showSnapGuides: false,
  snapThreshold: 12,
  snapAnimations: true,
  activePresetId: 'default-studio',
});

export const DEFAULT_WORKSPACE_DEFAULTS: Readonly<WorkspaceDefaultsPrefs> = Object.freeze({
  defaultTargetVersion: LATEST_VERSION_ID,
  defaultAuthor: 'olekkut',
  defaultExtends: 'default',
  autoSyncModToShips: true,
});

export const BUILTIN_SHORTCUT_CATALOG: readonly ShortcutActionDescriptor[] = Object.freeze([
  // Shell
  { id: 'file:new-mod', label: 'New Mod / Start Screen', category: 'Shell', defaultShortcut: 'Ctrl+N' },
  { id: 'file:open-folder', label: 'Open Mod or GameSet Folder', category: 'Shell', defaultShortcut: 'Ctrl+O' },
  { id: 'file:save-folder', label: 'Save Folder', category: 'Shell', defaultShortcut: 'Ctrl+S' },
  { id: 'file:export-mod-zip', label: 'Export Mod Pack (.zip)', category: 'Shell', defaultShortcut: 'Ctrl+Shift+S' },
  { id: 'edit:undo', label: 'Undo', category: 'Shell', defaultShortcut: 'Ctrl+Z' },
  { id: 'edit:redo', label: 'Redo', category: 'Shell', defaultShortcut: 'Ctrl+Y' },
  { id: 'app:preferences', label: 'Open Preferences', category: 'Shell', defaultShortcut: 'Ctrl+,' },
  { id: 'shell:command-palette', label: 'Search Commands Palette', category: 'Shell', defaultShortcut: 'Ctrl+K' },

  // Window Manager (matches `DEFAULT_WM_KEYBINDS` action IDs)
  { id: 'wm:focus-left', label: 'Focus Left Tile', category: 'Window Manager', defaultShortcut: 'Alt+ArrowLeft' },
  { id: 'wm:focus-right', label: 'Focus Right Tile', category: 'Window Manager', defaultShortcut: 'Alt+ArrowRight' },
  { id: 'wm:focus-up', label: 'Focus Upper Tile', category: 'Window Manager', defaultShortcut: 'Alt+ArrowUp' },
  { id: 'wm:focus-down', label: 'Focus Lower Tile', category: 'Window Manager', defaultShortcut: 'Alt+ArrowDown' },
  { id: 'wm:swap-left', label: 'Swap with Left Tile', category: 'Window Manager', defaultShortcut: 'Alt+Shift+ArrowLeft' },
  { id: 'wm:swap-right', label: 'Swap with Right Tile', category: 'Window Manager', defaultShortcut: 'Alt+Shift+ArrowRight' },
  { id: 'wm:swap-up', label: 'Swap with Upper Tile', category: 'Window Manager', defaultShortcut: 'Alt+Shift+ArrowUp' },
  { id: 'wm:swap-down', label: 'Swap with Lower Tile', category: 'Window Manager', defaultShortcut: 'Alt+Shift+ArrowDown' },
  { id: 'wm:toggle-float', label: 'Toggle Active Window Float / Tile', category: 'Window Manager', defaultShortcut: 'Alt+F' },
  { id: 'wm:toggle-monocle', label: 'Toggle Active Window Monocle', category: 'Window Manager', defaultShortcut: 'Alt+M' },
  { id: 'wm:toggle-split', label: 'Toggle Split Orientation', category: 'Window Manager', defaultShortcut: 'Alt+V' },
  { id: 'wm:shrink-tile', label: 'Shrink Active Tile', category: 'Window Manager', defaultShortcut: 'Alt+Shift+[' },
  { id: 'wm:grow-tile', label: 'Grow Active Tile', category: 'Window Manager', defaultShortcut: 'Alt+Shift+]' },

  // 3D Studio
  { id: 'studio:grab', label: 'Modal Grab / Move (Blender)', category: '3D Studio', defaultShortcut: 'G' },
  { id: 'studio:rotate', label: 'Modal Rotate (Blender)', category: '3D Studio', defaultShortcut: 'R' },
  { id: 'studio:scale', label: 'Modal Scale (Blender)', category: '3D Studio', defaultShortcut: 'S' },
  { id: 'studio:duplicate', label: 'Duplicate Selected Part (Blender)', category: '3D Studio', defaultShortcut: 'Shift+D' },
  { id: 'studio:delete', label: 'Delete Selected Part (Blender)', category: '3D Studio', defaultShortcut: 'Delete' },
  { id: 'studio:hide-selected', label: 'Hide Selected Part (Blender)', category: '3D Studio', defaultShortcut: 'H' },
  { id: 'studio:unhide-all', label: 'Unhide All Parts (Blender)', category: '3D Studio', defaultShortcut: 'Alt+H' },
  { id: 'studio:frame-selected', label: 'Frame Selected Part (Blender)', category: '3D Studio', defaultShortcut: '.' },

  // Ship Builder
  { id: 'ships:export-sbs', label: 'Export Ship Blueprint (.sbs)', category: 'Ship Builder', defaultShortcut: 'Ctrl+E' },
  { id: 'ships:fit-camera', label: 'Fit Structure in Camera', category: 'Ship Builder', defaultShortcut: 'F' },
]);

const MODIFIER_NAMES = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph']);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function getDefaultStorage(): PrefsStorageLike | null {
  try {
    if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.getItem === 'function') {
      return localStorage;
    }
  } catch {
    /* storage blocked or unavailable */
  }
  return null;
}

function normalizeSingleKeyToken(key: string, code = ''): string {
  if (code === 'BracketLeft' || key === '[' || key === '{') return '[';
  if (code === 'BracketRight' || key === ']' || key === '}') return ']';
  if (code === 'Comma' || key === ',' || key === '<') return ',';
  if (code === 'Period' || key === '.' || key === '>') return '.';
  if (code === 'Slash' || key === '/' || key === '?') return '/';
  if (code === 'Minus' || key === '-' || key === '_') return '-';
  if (code === 'Equal' || key === '=' || key === '+') return '=';

  if (key.length === 1) {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3).toUpperCase();
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (key === ' ') return 'Space';
    return key.toUpperCase();
  }

  const low = key.toLowerCase();
  if (low === 'arrowleft' || low === 'left') return 'ArrowLeft';
  if (low === 'arrowright' || low === 'right') return 'ArrowRight';
  if (low === 'arrowup' || low === 'up') return 'ArrowUp';
  if (low === 'arrowdown' || low === 'down') return 'ArrowDown';
  if (low === 'escape' || low === 'esc') return 'Escape';
  if (low === 'del' || low === 'delete') return 'Delete';
  if (low === 'backspace') return 'Backspace';
  if (low === 'enter' || low === 'return') return 'Enter';
  if (low === 'space' || low === 'spacebar') return 'Space';
  if (low === 'tab') return 'Tab';
  return key;
}

/**
 * Normalizes either a shortcut string (`"ctrl+shift+s"`) or a keyboard event descriptor
 * into canonical `"Ctrl+Alt+Shift+Key"` format. Returns `""` when empty/modifier-only/`"none"`.
 */
export function normalizeShortcutCombo(
  input:
    | string
    | {
        key: string;
        code?: string;
        ctrlKey?: boolean;
        metaKey?: boolean;
        altKey?: boolean;
        shiftKey?: boolean;
      },
): string {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed || trimmed.toLowerCase() === 'none') return '';
    const tokens = trimmed
      .split('+')
      .map((p) => p.trim())
      .filter(Boolean);
    if (tokens.length === 0) return '';

    let ctrl = false;
    let alt = false;
    let shift = false;
    let keyToken = '';

    for (const part of tokens) {
      const low = part.toLowerCase();
      if (low === 'ctrl' || low === 'control' || low === 'cmd' || low === 'meta') {
        ctrl = true;
      } else if (low === 'alt' || low === 'option') {
        alt = true;
      } else if (low === 'shift') {
        shift = true;
      } else {
        keyToken = normalizeSingleKeyToken(part);
      }
    }
    if (!keyToken || MODIFIER_NAMES.has(keyToken)) return '';
    const ordered: string[] = [];
    if (ctrl) ordered.push('Ctrl');
    if (alt) ordered.push('Alt');
    if (shift) ordered.push('Shift');
    ordered.push(keyToken);
    return ordered.join('+');
  }

  const rawKey = typeof input.key === 'string' ? input.key : '';
  const rawCode = typeof input.code === 'string' ? input.code : '';
  if (!rawKey && !rawCode) return '';
  if (MODIFIER_NAMES.has(rawKey)) return '';
  const keyToken = normalizeSingleKeyToken(rawKey, rawCode);
  if (!keyToken || MODIFIER_NAMES.has(keyToken)) return '';

  const ordered: string[] = [];
  if (input.ctrlKey || input.metaKey) ordered.push('Ctrl');
  if (input.altKey) ordered.push('Alt');
  if (input.shiftKey) ordered.push('Shift');
  ordered.push(keyToken);
  return ordered.join('+');
}

export function resolveEffectiveKeybindings(
  catalog: readonly ShortcutActionDescriptor[] = BUILTIN_SHORTCUT_CATALOG,
  overrides: KeybindingOverrideMap = {},
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const item of catalog) {
    out[item.id] = normalizeShortcutCombo(item.defaultShortcut);
  }
  for (const [id, rawCombo] of Object.entries(overrides)) {
    if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
    if (typeof rawCombo !== 'string') continue;
    if (rawCombo.trim().toLowerCase() === 'none') {
      out[id] = '';
    } else {
      const norm = normalizeShortcutCombo(rawCombo);
      if (norm) out[id] = norm;
    }
  }
  return out;
}

function scopesOverlap(scopeA: string, scopeB: string): boolean {
  if (!scopeA || !scopeB || scopeA === 'global' || scopeB === 'global') return true;
  if (scopeA === 'Shell' || scopeB === 'Shell') return true;
  if (scopeA === 'Window Manager' || scopeB === 'Window Manager') return true;
  return scopeA === scopeB;
}

/**
 * Detects duplicate keybinding assignments across `effectiveMap`.
 * When `scopes` is provided, two actions conflict only if their scopes overlap
 * (global `Shell` / `Window Manager` actions overlap with every workspace).
 */
export function detectKeybindingConflicts(
  effectiveMap: Record<string, string>,
  scopes?: Record<string, string>,
): Array<{ shortcut: string; actionIds: string[] }> {
  const byCombo = new Map<string, string[]>();
  for (const [actionId, rawCombo] of Object.entries(effectiveMap)) {
    const combo = normalizeShortcutCombo(rawCombo);
    if (!combo) continue;
    const list = byCombo.get(combo) ?? [];
    list.push(actionId);
    byCombo.set(combo, list);
  }

  const conflicts: Array<{ shortcut: string; actionIds: string[] }> = [];
  for (const [shortcut, ids] of byCombo.entries()) {
    if (ids.length < 2) continue;
    if (!scopes) {
      conflicts.push({ shortcut, actionIds: ids.slice().sort() });
      continue;
    }
    const colliding = new Set<string>();
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i]!;
        const b = ids[j]!;
        if (scopesOverlap(scopes[a] ?? 'global', scopes[b] ?? 'global')) {
          colliding.add(a);
          colliding.add(b);
        }
      }
    }
    if (colliding.size >= 2) {
      conflicts.push({ shortcut, actionIds: Array.from(colliding).sort() });
    }
  }

  return conflicts.sort((a, b) => a.shortcut.localeCompare(b.shortcut));
}

export function buildCatalogScopeMap(
  catalog: readonly ShortcutActionDescriptor[] = BUILTIN_SHORTCUT_CATALOG,
): Record<string, string> {
  const scopes: Record<string, string> = {};
  for (const item of catalog) {
    scopes[item.id] = item.category;
  }
  return scopes;
}

// ---------- Clone & Sanitize Helpers ----------

export function cloneAppearancePrefs(raw?: Partial<AppearancePrefs> | null): AppearancePrefs {
  const density: UiDensity = raw?.density === 'comfortable' ? 'comfortable' : 'compact';
  const activeBorderStyle: AppearancePrefs['activeBorderStyle'] =
    raw?.activeBorderStyle === 'subtle' || raw?.activeBorderStyle === 'none'
      ? raw.activeBorderStyle
      : 'accent';
  return {
    density,
    activeBorderStyle,
    accentIntensity: clampInt(raw?.accentIntensity, 50, 100, DEFAULT_APPEARANCE_PREFS.accentIntensity),
    animationsEnabled:
      typeof raw?.animationsEnabled === 'boolean'
        ? raw.animationsEnabled
        : DEFAULT_APPEARANCE_PREFS.animationsEnabled,
    canvasBackground: raw?.canvasBackground === 'dark' ? 'dark' : 'grey',
  };
}

export function cloneWindowManagerPrefs(raw?: Partial<WindowManagerPrefs> | null): WindowManagerPrefs {
  const defaultMode: WindowManagerPrefs['defaultMode'] =
    raw?.defaultMode === 'tiling' || raw?.defaultMode === 'floating' ? raw.defaultMode : 'hybrid';
  const activePresetId =
    typeof raw?.activePresetId === 'string' && raw.activePresetId.trim().length > 0
      ? raw.activePresetId.trim()
      : DEFAULT_WM_PREFS.activePresetId;
  return {
    defaultMode,
    innerGap: clampInt(raw?.innerGap, 0, 16, DEFAULT_WM_PREFS.innerGap),
    outerGap: clampInt(raw?.outerGap, 0, 16, DEFAULT_WM_PREFS.outerGap),
    magneticSnap:
      typeof raw?.magneticSnap === 'boolean' ? raw.magneticSnap : DEFAULT_WM_PREFS.magneticSnap,
    showSnapGuides:
      typeof raw?.showSnapGuides === 'boolean'
        ? raw.showSnapGuides
        : DEFAULT_WM_PREFS.showSnapGuides,
    snapThreshold: clampInt(raw?.snapThreshold, 4, 32, DEFAULT_WM_PREFS.snapThreshold),
    snapAnimations:
      typeof raw?.snapAnimations === 'boolean'
        ? raw.snapAnimations
        : DEFAULT_WM_PREFS.snapAnimations,
    activePresetId,
  };
}

export function cloneWorkspaceDefaultsPrefs(
  raw?: Partial<WorkspaceDefaultsPrefs> | null,
): WorkspaceDefaultsPrefs {
  const defaultTargetVersion: SpaceboxVersionId =
    typeof raw?.defaultTargetVersion === 'string' && isSupportedVersionId(raw.defaultTargetVersion)
      ? raw.defaultTargetVersion
      : DEFAULT_WORKSPACE_DEFAULTS.defaultTargetVersion;
  const defaultAuthor =
    typeof raw?.defaultAuthor === 'string'
      ? raw.defaultAuthor.slice(0, 64)
      : DEFAULT_WORKSPACE_DEFAULTS.defaultAuthor;
  const defaultExtends =
    typeof raw?.defaultExtends === 'string'
      ? raw.defaultExtends.trim().slice(0, 64)
      : DEFAULT_WORKSPACE_DEFAULTS.defaultExtends;
  return {
    defaultTargetVersion,
    defaultAuthor,
    defaultExtends,
    autoSyncModToShips:
      typeof raw?.autoSyncModToShips === 'boolean'
        ? raw.autoSyncModToShips
        : DEFAULT_WORKSPACE_DEFAULTS.autoSyncModToShips,
  };
}

export function cloneKeybindingOverrides(raw?: KeybindingOverrideMap | null): KeybindingOverrideMap {
  const out: KeybindingOverrideMap = {};
  if (!isPlainObject(raw)) return out;
  for (const [id, val] of Object.entries(raw)) {
    if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
    if (typeof val !== 'string') continue;
    if (val.trim().toLowerCase() === 'none') {
      out[id] = 'none';
    } else {
      const norm = normalizeShortcutCombo(val);
      if (norm) out[id] = norm;
    }
  }
  return out;
}

// ---------- Storage Loaders & Savers ----------

export function loadAppearancePrefs(storage?: PrefsStorageLike | null): AppearancePrefs {
  const s = storage === undefined ? getDefaultStorage() : storage;
  if (!s) return cloneAppearancePrefs(DEFAULT_APPEARANCE_PREFS);
  try {
    const raw = s.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return cloneAppearancePrefs(DEFAULT_APPEARANCE_PREFS);
    const parsed = JSON.parse(raw) as unknown;
    return isPlainObject(parsed)
      ? cloneAppearancePrefs(parsed as Partial<AppearancePrefs>)
      : cloneAppearancePrefs(DEFAULT_APPEARANCE_PREFS);
  } catch {
    return cloneAppearancePrefs(DEFAULT_APPEARANCE_PREFS);
  }
}

export function saveAppearancePrefs(
  prefs: Partial<AppearancePrefs>,
  storage?: PrefsStorageLike | null,
): AppearancePrefs {
  const clean = cloneAppearancePrefs(prefs);
  const s = storage === undefined ? getDefaultStorage() : storage;
  try {
    s?.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    /* ignore storage errors */
  }
  return clean;
}

export function loadWindowManagerPrefs(storage?: PrefsStorageLike | null): WindowManagerPrefs {
  const s = storage === undefined ? getDefaultStorage() : storage;
  if (!s) return cloneWindowManagerPrefs(DEFAULT_WM_PREFS);
  try {
    const raw = s.getItem(WM_PREFS_STORAGE_KEY);
    if (!raw) return cloneWindowManagerPrefs(DEFAULT_WM_PREFS);
    const parsed = JSON.parse(raw) as unknown;
    return isPlainObject(parsed)
      ? cloneWindowManagerPrefs(parsed as Partial<WindowManagerPrefs>)
      : cloneWindowManagerPrefs(DEFAULT_WM_PREFS);
  } catch {
    return cloneWindowManagerPrefs(DEFAULT_WM_PREFS);
  }
}

export function saveWindowManagerPrefs(
  prefs: Partial<WindowManagerPrefs>,
  storage?: PrefsStorageLike | null,
): WindowManagerPrefs {
  const clean = cloneWindowManagerPrefs(prefs);
  const s = storage === undefined ? getDefaultStorage() : storage;
  try {
    s?.setItem(WM_PREFS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    /* ignore storage errors */
  }
  return clean;
}

export function loadWorkspaceDefaultsPrefs(
  storage?: PrefsStorageLike | null,
): WorkspaceDefaultsPrefs {
  const s = storage === undefined ? getDefaultStorage() : storage;
  if (!s) return cloneWorkspaceDefaultsPrefs(DEFAULT_WORKSPACE_DEFAULTS);
  try {
    const raw = s.getItem(WORKSPACE_DEFAULTS_STORAGE_KEY);
    if (!raw) return cloneWorkspaceDefaultsPrefs(DEFAULT_WORKSPACE_DEFAULTS);
    const parsed = JSON.parse(raw) as unknown;
    return isPlainObject(parsed)
      ? cloneWorkspaceDefaultsPrefs(parsed as Partial<WorkspaceDefaultsPrefs>)
      : cloneWorkspaceDefaultsPrefs(DEFAULT_WORKSPACE_DEFAULTS);
  } catch {
    return cloneWorkspaceDefaultsPrefs(DEFAULT_WORKSPACE_DEFAULTS);
  }
}

export function saveWorkspaceDefaultsPrefs(
  prefs: Partial<WorkspaceDefaultsPrefs>,
  storage?: PrefsStorageLike | null,
): WorkspaceDefaultsPrefs {
  const clean = cloneWorkspaceDefaultsPrefs(prefs);
  const s = storage === undefined ? getDefaultStorage() : storage;
  try {
    s?.setItem(WORKSPACE_DEFAULTS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    /* ignore storage errors */
  }
  return clean;
}

export function loadKeybindingOverrides(storage?: PrefsStorageLike | null): KeybindingOverrideMap {
  const s = storage === undefined ? getDefaultStorage() : storage;
  if (!s) return {};
  try {
    const raw = s.getItem(KEYBINDS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return isPlainObject(parsed) ? cloneKeybindingOverrides(parsed as KeybindingOverrideMap) : {};
  } catch {
    return {};
  }
}

export function saveKeybindingOverrides(
  overrides: KeybindingOverrideMap,
  storage?: PrefsStorageLike | null,
): KeybindingOverrideMap {
  const clean = cloneKeybindingOverrides(overrides);
  // Drop overrides that match catalog defaults so only genuine customizations are persisted
  const defaultsById = new Map<string, string>();
  for (const d of BUILTIN_SHORTCUT_CATALOG) {
    defaultsById.set(d.id, normalizeShortcutCombo(d.defaultShortcut));
  }
  const minimal: KeybindingOverrideMap = {};
  for (const [id, combo] of Object.entries(clean)) {
    if (defaultsById.get(id) === combo) continue;
    minimal[id] = combo;
  }
  const s = storage === undefined ? getDefaultStorage() : storage;
  try {
    if (Object.keys(minimal).length === 0) {
      if (s?.removeItem) s.removeItem(KEYBINDS_STORAGE_KEY);
      else s?.setItem(KEYBINDS_STORAGE_KEY, '{}');
    } else {
      s?.setItem(KEYBINDS_STORAGE_KEY, JSON.stringify(minimal));
    }
  } catch {
    /* ignore storage errors */
  }
  return minimal;
}

export function resetKeybindingOverride(
  actionId: string,
  storage?: PrefsStorageLike | null,
): KeybindingOverrideMap {
  const cur = loadKeybindingOverrides(storage);
  delete cur[actionId];
  return saveKeybindingOverrides(cur, storage);
}

export function resetAllKeybindings(storage?: PrefsStorageLike | null): void {
  const s = storage === undefined ? getDefaultStorage() : storage;
  try {
    if (s?.removeItem) s.removeItem(KEYBINDS_STORAGE_KEY);
    else s?.setItem(KEYBINDS_STORAGE_KEY, '{}');
  } catch {
    /* ignore storage errors */
  }
}
