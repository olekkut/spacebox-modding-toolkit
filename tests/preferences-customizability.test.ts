import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMockDom } from './helpers/mock-dom';
import {
  BUILTIN_SHORTCUT_CATALOG,
  DEFAULT_APPEARANCE_PREFS,
  DEFAULT_WM_PREFS,
  DEFAULT_WORKSPACE_DEFAULTS,
  KEYBINDS_STORAGE_KEY,
  buildCatalogScopeMap,
  detectKeybindingConflicts,
  loadAppearancePrefs,
  cloneAppearancePrefs,
  canvasBackgroundColor,
  loadKeybindingOverrides,
  loadWindowManagerPrefs,
  loadWorkspaceDefaultsPrefs,
  normalizeShortcutCombo,
  resetAllKeybindings,
  resetKeybindingOverride,
  resolveEffectiveKeybindings,
  saveAppearancePrefs,
  saveKeybindingOverrides,
  saveWindowManagerPrefs,
  saveWorkspaceDefaultsPrefs,
} from '../src/core/preferences';
import { PluginRegistry } from '../src/core/plugins';
import { DEFAULT_WIKI_ADDON_PREFS, cloneWikiAddonPrefs } from '../src/core/wiki-prefs';
import { listLayoutPresets } from '../src/core/window-layout';
import { resolveStudioKeyAction, resolveStudioKeybinding } from '../src/studio/keymap';
import { DEFAULT_GRAPHICS_PREFS } from '../src/ui/components/graphics-prefs';
import { DEFAULT_NAV_PREFS } from '../src/ui/components/nav-bar';
import {
  PreferencesDialog,
  applyAppearanceToDocument,
  type PrefsValues,
} from '../src/ui/components/preferences-dialog';
import { DEFAULT_RIBBON_PREFS } from '../src/ui/components/ribbon';
import { ensureBuiltinPluginsRegistered } from '../src/ui/plugins';

function basePrefs(): PrefsValues {
  return {
    ribbon: { ...DEFAULT_RIBBON_PREFS, hiddenGroups: [], hiddenButtons: [], hiddenTabs: [] },
    nav: { ...DEFAULT_NAV_PREFS, slots: DEFAULT_NAV_PREFS.slots.slice() },
    graphics: { ...DEFAULT_GRAPHICS_PREFS },
    uiScale: 1,
    autosave: true,
    showStart: true,
    startupScreen: 'hub',
    sync: true,
    studioKeymap: 'default',
    wikiAddon: cloneWikiAddonPrefs(DEFAULT_WIKI_ADDON_PREFS),
    wm: { ...DEFAULT_WM_PREFS },
    appearance: { ...DEFAULT_APPEARANCE_PREFS },
    keybinds: {},
    workspaceDefaults: { ...DEFAULT_WORKSPACE_DEFAULTS },
  };
}

describe('Milestone 4A: Pure Preferences, Customizability UI, Layout Presets & Keybinding Overrides', () => {
  let cleanupDom: () => void;
  let storageMap: Map<string, string>;

  beforeEach(() => {
    cleanupDom = installMockDom();
    storageMap = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (storageMap.has(k) ? storageMap.get(k)! : null),
      setItem: (k: string, v: string) => {
        storageMap.set(k, String(v));
      },
      removeItem: (k: string) => {
        storageMap.delete(k);
      },
      clear: () => {
        storageMap.clear();
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    cleanupDom();
  });

  it('1. Normalizes shortcut strings & events, detects scoped/unscoped conflicts, and persists all 4 preference stores safely', () => {
    expect(normalizeShortcutCombo('shift+ctrl+s')).toBe('Ctrl+Shift+S');
    expect(normalizeShortcutCombo('alt + left')).toBe('Alt+ArrowLeft');
    expect(normalizeShortcutCombo('none')).toBe('');
    expect(normalizeShortcutCombo({ key: 'Control', ctrlKey: true })).toBe('');
    expect(
      normalizeShortcutCombo({ key: '{', code: 'BracketLeft', altKey: true, shiftKey: true }),
    ).toBe('Alt+Shift+[');
    expect(
      normalizeShortcutCombo({ key: 'k', code: 'KeyK', altKey: true }),
    ).toBe('Alt+K');

    // Default catalog has zero conflicts across overlapping scopes
    const defaultEffective = resolveEffectiveKeybindings(BUILTIN_SHORTCUT_CATALOG, {});
    expect(
      detectKeybindingConflicts(defaultEffective, buildCatalogScopeMap(BUILTIN_SHORTCUT_CATALOG)),
    ).toEqual([]);

    // Binding wm:toggle-monocle to Alt+F collides with wm:toggle-float
    const colliding = resolveEffectiveKeybindings(BUILTIN_SHORTCUT_CATALOG, {
      'wm:toggle-monocle': 'alt+f',
    });
    const conflicts = detectKeybindingConflicts(
      colliding,
      buildCatalogScopeMap(BUILTIN_SHORTCUT_CATALOG),
    );
    expect(conflicts).toEqual([
      { shortcut: 'Alt+F', actionIds: ['wm:toggle-float', 'wm:toggle-monocle'] },
    ]);

    // Storage clamping & round-trips
    saveAppearancePrefs({
      density: 'comfortable',
      activeBorderStyle: 'subtle',
      accentIntensity: 180,
      animationsEnabled: false,
      canvasBackground: 'dark',
    });
    expect(loadAppearancePrefs()).toEqual({
      density: 'comfortable',
      activeBorderStyle: 'subtle',
      accentIntensity: 100,
      animationsEnabled: false,
      canvasBackground: 'dark',
    });
    expect(loadAppearancePrefs().canvasBackground).toBe('dark');
    expect(cloneAppearancePrefs({ canvasBackground: 'neon' as never }).canvasBackground).toBe('grey');
    expect(canvasBackgroundColor('grey')).toBe('#3a3a40');

    expect(DEFAULT_WM_PREFS.showSnapGuides).toBe(false);
    expect(DEFAULT_WM_PREFS.innerGap).toBe(6);
    expect(DEFAULT_WM_PREFS.outerGap).toBe(6);

    saveWindowManagerPrefs({
      defaultMode: 'tiling',
      innerGap: 25,
      outerGap: -5,
      magneticSnap: false,
      snapThreshold: 2,
      snapAnimations: false,
      activePresetId: 'wide-3d',
    });
    expect(loadWindowManagerPrefs()).toEqual({
      defaultMode: 'tiling',
      innerGap: 16,
      outerGap: 0,
      magneticSnap: false,
      showSnapGuides: false,
      snapThreshold: 4,
      snapAnimations: false,
      activePresetId: 'wide-3d',
    });

    saveWindowManagerPrefs({ ...DEFAULT_WM_PREFS, showSnapGuides: true });
    expect(loadWindowManagerPrefs().showSnapGuides).toBe(true);

    saveWorkspaceDefaultsPrefs({
      defaultTargetVersion: '0.1.5.1',
      defaultAuthor: 'olekkut',
      defaultExtends: 'empty',
      autoSyncModToShips: false,
    });
    expect(loadWorkspaceDefaultsPrefs()).toEqual({
      defaultTargetVersion: '0.1.5.1',
      defaultAuthor: 'olekkut',
      defaultExtends: 'empty',
      autoSyncModToShips: false,
    });

    // Keybinding overrides + studio keymap resolution
    saveKeybindingOverrides({ 'studio:grab': 'Alt+G', 'wm:toggle-monocle': 'Alt+K' });
    expect(loadKeybindingOverrides()).toEqual({
      'studio:grab': 'Alt+G',
      'wm:toggle-monocle': 'Alt+K',
    });
    expect(resolveStudioKeybinding('studio:grab')).toBe('Alt+G');
    expect(
      resolveStudioKeyAction({ key: 'g', code: 'KeyG', altKey: true }, 'blender', false),
    ).toEqual({ kind: 'start-modal', mode: 'grab' });

    resetKeybindingOverride('studio:grab');
    expect(loadKeybindingOverrides()).toEqual({ 'wm:toggle-monocle': 'Alt+K' });
    resetAllKeybindings();
    expect(loadKeybindingOverrides()).toEqual({});
    expect(localStorage.getItem(KEYBINDS_STORAGE_KEY)).toBeNull();
  });

  it('2. PreferencesDialog Appearance & General pages apply density, focus border, and workspace defaults only on Apply/OK', () => {
    const registry = ensureBuiltinPluginsRegistered(new PluginRegistry());
    const root = document.createElement('div');
    document.body.appendChild(root);

    let current = basePrefs();
    const applied: PrefsValues[] = [];
    const dlg = new PreferencesDialog(root, {
      get: () => current,
      apply: (v) => {
        current = v;
        applied.push(v);
        applyAppearanceToDocument(v.appearance!);
      },
      shortcuts: () => [],
      onResetLayout: () => {},
      registry,
    });

    dlg.open('appearance');
    const comfBtn = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[data-pf-seg="appearance.density"]'),
    ).find((b) => b.dataset.v === 'comfortable')!;
    comfBtn.click();

    const subtleBtn = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[data-pf-seg="appearance.activeBorderStyle"]'),
    ).find((b) => b.dataset.v === 'subtle')!;
    subtleBtn.click();

    const animChk = root.querySelector<HTMLInputElement>(
      '[data-pf-check="appearance.animationsEnabled"]',
    )!;
    animChk.checked = false;
    animChk.dispatchEvent({ type: 'change', bubbles: true } as unknown as Event);

    // Draft isolation: documentElement not modified before Apply!
    expect(document.documentElement.classList.contains('ui-density-comfortable')).toBe(false);
    expect(applied.length).toBe(0);

    // Cancel discards draft
    (root.querySelector('[data-pf="cancel"]') as HTMLButtonElement).click();
    expect(applied.length).toBe(0);
    expect(document.documentElement.classList.contains('ui-density-comfortable')).toBe(false);

    // Re-open, configure General workspace defaults + Appearance, and click Apply
    dlg.open('general');
    const authorInput = root.querySelector<HTMLInputElement>('#pf-ws-author')!;
    authorInput.value = 'studio_team';
    authorInput.dispatchEvent({ type: 'input', bubbles: true } as unknown as Event);

    const extInput = root.querySelector<HTMLInputElement>('#pf-ws-extends')!;
    extInput.value = 'empty';
    extInput.dispatchEvent({ type: 'input', bubbles: true } as unknown as Event);

    (root.querySelector('[data-pf-page="appearance"]') as HTMLButtonElement).click();
    Array.from(
      root.querySelectorAll<HTMLButtonElement>('[data-pf-seg="appearance.density"]'),
    )
      .find((b) => b.dataset.v === 'comfortable')!
      .click();
    Array.from(
      root.querySelectorAll<HTMLButtonElement>('[data-pf-seg="appearance.activeBorderStyle"]'),
    )
      .find((b) => b.dataset.v === 'none')!
      .click();

    (root.querySelector('[data-pf="apply"]') as HTMLButtonElement).click();
    expect(applied.length).toBe(1);
    expect(applied[0]!.workspaceDefaults?.defaultAuthor).toBe('studio_team');
    expect(applied[0]!.workspaceDefaults?.defaultExtends).toBe('empty');
    expect(document.documentElement.classList.contains('ui-density-comfortable')).toBe(true);
    expect(document.documentElement.dataset.focusBorder).toBe('none');

    dlg.destroy();
  });

  it('3. PreferencesDialog Layout page manages Window Manager gaps & Layout Preset CRUD + JSON import/export', () => {
    const registry = ensureBuiltinPluginsRegistered(new PluginRegistry());
    const root = document.createElement('div');
    document.body.appendChild(root);

    const appliedPresets: string[] = [];
    const appliedValues: PrefsValues[] = [];
    const dlg = new PreferencesDialog(root, {
      get: basePrefs,
      apply: (v) => appliedValues.push(v),
      shortcuts: () => [],
      onResetLayout: () => {},
      onApplyLayoutPreset: (id) => appliedPresets.push(id),
      registry,
    });

    dlg.open('layout');
    const guidesCheckbox = root.querySelector<HTMLInputElement>('[data-pf-check="wm.showSnapGuides"]')!;
    expect(guidesCheckbox).not.toBeNull();
    expect(guidesCheckbox.checked).toBe(false);
    guidesCheckbox.checked = true;
    guidesCheckbox.dispatchEvent({ type: 'change', bubbles: true } as unknown as Event);

    const innerGapInput = root.querySelector<HTMLInputElement>('#pf-wm-inner-gap')!;
    innerGapInput.value = '10';
    innerGapInput.dispatchEvent({ type: 'input', bubbles: true } as unknown as Event);

    const outerGapInput = root.querySelector<HTMLInputElement>('#pf-wm-outer-gap')!;
    outerGapInput.value = '12';
    outerGapInput.dispatchEvent({ type: 'input', bubbles: true } as unknown as Event);

    // Save custom layout preset, rename it, export JSON, delete it, then re-import JSON
    const nameInput = root.querySelector<HTMLInputElement>('#pf-wm-preset-name')!;
    nameInput.value = 'Quad Viewport';
    nameInput.dispatchEvent({ type: 'input', bubbles: true } as unknown as Event);
    (root.querySelector('[data-pf="wm-preset-save"]') as HTMLButtonElement).click();
    expect(listLayoutPresets().some((p) => p.name === 'Quad Viewport')).toBe(true);

    const renameInput = root.querySelector<HTMLInputElement>('#pf-wm-preset-name')!;
    renameInput.value = 'Quad Viewport Pro';
    renameInput.dispatchEvent({ type: 'input', bubbles: true } as unknown as Event);
    (root.querySelector('[data-pf="wm-preset-rename"]') as HTMLButtonElement).click();
    expect(listLayoutPresets().some((p) => p.name === 'Quad Viewport Pro')).toBe(true);

    (root.querySelector('[data-pf="wm-preset-export"]') as HTMLButtonElement).click();
    const exportedJson = root.querySelector<HTMLTextAreaElement>('#pf-wm-preset-json')!.value;
    expect(exportedJson).toContain('Quad Viewport Pro');

    (root.querySelector('[data-pf="wm-preset-delete"]') as HTMLButtonElement).click();
    expect(listLayoutPresets().some((p) => p.name === 'Quad Viewport Pro')).toBe(false);

    const jsonBox = root.querySelector<HTMLTextAreaElement>('#pf-wm-preset-json')!;
    jsonBox.value = exportedJson;
    jsonBox.dispatchEvent({ type: 'input', bubbles: true } as unknown as Event);
    (root.querySelector('[data-pf="wm-preset-import"]') as HTMLButtonElement).click();
    expect(listLayoutPresets().some((p) => p.name === 'Quad Viewport Pro')).toBe(true);

    // Queue preset apply and click OK
    (root.querySelector('[data-pf="wm-preset-apply"]') as HTMLButtonElement).click();
    (root.querySelector('[data-pf="ok"]') as HTMLButtonElement).click();
    expect(appliedPresets.length).toBe(1);
    expect(appliedValues[0]!.wm?.innerGap).toBe(10);
    expect(appliedValues[0]!.wm?.outerGap).toBe(12);
    expect(appliedValues[0]!.wm?.showSnapGuides).toBe(true);
    expect(dlg.isOpen).toBe(false);
  });

  it('4. PreferencesDialog Shortcuts page captures keybindings, shows live conflict warnings, cancels capture on Esc, and resets per-row or all', () => {
    const keyListeners = new Set<(e: KeyboardEvent) => void>();
    vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: unknown) => {
      if (type === 'keydown') keyListeners.add(fn as (e: KeyboardEvent) => void);
    });
    vi.spyOn(window, 'removeEventListener').mockImplementation((type: string, fn: unknown) => {
      if (type === 'keydown') keyListeners.delete(fn as (e: KeyboardEvent) => void);
    });

    const registry = ensureBuiltinPluginsRegistered(new PluginRegistry());
    const root = document.createElement('div');
    document.body.appendChild(root);

    const applied: PrefsValues[] = [];
    const dlg = new PreferencesDialog(root, {
      get: basePrefs,
      apply: (v) => applied.push(v),
      shortcuts: () => [['Ctrl+S', 'Save']],
      onResetLayout: () => {},
      registry,
    });

    dlg.open('shortcuts');
    const sendKey = (init: Partial<KeyboardEvent>) => {
      const ev = {
        key: '',
        code: '',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
        ...init,
      } as unknown as KeyboardEvent;
      for (const fn of keyListeners) fn(ev);
    };

    // Start rebind on wm:toggle-monocle and press Esc -> cancels capture without closing dialog!
    (root.querySelector('[data-pf-rebind="wm:toggle-monocle"]') as HTMLButtonElement).click();
    expect(root.querySelector('[data-pf-rebind="wm:toggle-monocle"]')?.textContent).toContain('Press keys');
    sendKey({ key: 'Escape', code: 'Escape' });
    expect(dlg.isOpen).toBe(true);
    expect(root.querySelector('[data-pf-rebind="wm:toggle-monocle"]')?.textContent).toBe('Rebind');

    // Bind wm:toggle-monocle to Alt+F -> collides with wm:toggle-float!
    (root.querySelector('[data-pf-rebind="wm:toggle-monocle"]') as HTMLButtonElement).click();
    sendKey({ key: 'f', code: 'KeyF', altKey: true });
    expect(root.querySelector('#pf-key-conflict-banner')).not.toBeNull();
    expect(root.querySelector('[data-keybind-conflict="wm:toggle-monocle"]')).not.toBeNull();
    expect(root.querySelector('[data-keybind-conflict="wm:toggle-float"]')).not.toBeNull();

    // Per-row Reset resolves conflict immediately
    (root.querySelector('[data-pf-key-reset="wm:toggle-monocle"]') as HTMLButtonElement).click();
    expect(root.querySelector('#pf-key-conflict-banner')).toBeNull();
    expect(root.querySelector('[data-keybind-kbd="wm:toggle-monocle"]')?.textContent).toBe('Alt+M');

    // Rebind wm:toggle-monocle to Alt+K and Apply
    (root.querySelector('[data-pf-rebind="wm:toggle-monocle"]') as HTMLButtonElement).click();
    sendKey({ key: 'k', code: 'KeyK', altKey: true });
    expect(root.querySelector('[data-keybind-kbd="wm:toggle-monocle"]')?.textContent).toBe('Alt+K');

    (root.querySelector('[data-pf="apply"]') as HTMLButtonElement).click();
    expect(applied[0]!.keybinds).toEqual({ 'wm:toggle-monocle': 'Alt+K' });

    // Reset All Shortcuts clears all overrides
    (root.querySelector('#pf-key-reset-all') as HTMLButtonElement).click();
    expect(root.querySelector('[data-keybind-kbd="wm:toggle-monocle"]')?.textContent).toBe('Alt+M');

    dlg.destroy();
  });
});
