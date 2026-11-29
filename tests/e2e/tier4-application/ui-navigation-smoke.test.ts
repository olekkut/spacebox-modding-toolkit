import { describe, it, expect } from 'vitest';
import { StudioStore, type WorkspaceTabId, type StudioChangeKind } from '../../../src/ui/studio-store';

/**
 * Canonical 15 GameSet & Texture Pack panel route definitions according to Spacebox Studio specifications.
 */
export interface PanelDescriptor {
  route: string;
  title: string;
  subtabs?: string[];
  entityKey?: string;
}

export const CANONICAL_15_PANELS: readonly PanelDescriptor[] = [
  { route: 'overview', title: 'Mod Overview & Config', entityKey: 'config' },
  { route: 'player', title: 'Player & Game Modes', subtabs: ['spawn', 'game_modes'], entityKey: 'player' },
  { route: 'blocks', title: 'Blocks Editor', entityKey: 'blocks' },
  { route: 'items', title: 'Items Editor', entityKey: 'items' },
  { route: 'projectiles', title: 'Projectiles Editor', entityKey: 'projectiles' },
  { route: 'recipes', title: 'Recipes & Blueprints', subtabs: ['crafting', 'processing', 'categories'], entityKey: 'recipes' },
  { route: 'disassembly', title: 'Disassembly Rules', subtabs: ['items', 'defaults'], entityKey: 'disassembly' },
  { route: 'loot', title: 'Loot Drop Tables', entityKey: 'loot' },
  { route: 'mobs', title: 'Mobs Editor', entityKey: 'mobs' },
  { route: 'generation', title: 'World Generation', subtabs: ['asteroids', 'biomes', 'generator_settings'], entityKey: 'generation' },
  { route: 'tutorials', title: 'Tutorials Editor', entityKey: 'tutorials' },
  { route: 'sounds', title: 'Sounds Browser & AST Search', entityKey: 'sounds' },
  { route: 'atlases', title: 'Texture Atlases Inspector', subtabs: ['blocks', 'blocks_em', 'items', 'items_em'] },
  { route: 'files', title: 'All Files Browser', entityKey: 'rawFiles' },
  { route: 'pack', title: 'Texture Pack Editor', subtabs: ['textures', 'pack', 'atlases'], entityKey: 'packConfig' },
];

/**
 * Headless Navigation Controller (R3-compliant: strictly 0 DOM and 0 Three.js).
 * Mediates route transitions, subtabs, dirty-state guards, and workspace tab switching.
 */
export class HeadlessNavigationController {
  private store: StudioStore;
  private currentSubtabs = new Map<string, string>();
  private navigationHistory: string[] = [];
  private dirtyWarningTriggered = false;

  constructor(store: StudioStore) {
    this.store = store;
    // Set default subtabs
    for (const p of CANONICAL_15_PANELS) {
      if (p.subtabs && p.subtabs.length > 0) {
        this.currentSubtabs.set(p.route, p.subtabs[0]!);
      }
    }
  }

  get activeRoute(): string {
    return this.store.activeSection;
  }

  get activeWorkspaceTab(): WorkspaceTabId {
    return this.store.activeWorkspaceTab;
  }

  get activeSubtab(): string | undefined {
    return this.currentSubtabs.get(this.store.activeSection);
  }

  get wasDirtyWarningTriggered(): boolean {
    return this.dirtyWarningTriggered;
  }

  navigateToSection(route: string, force = false): boolean {
    const descriptor = CANONICAL_15_PANELS.find((p) => p.route === route);
    if (!descriptor) {
      // Invalid route: fallback safely to overview without crashing
      this.store.activeSection = 'overview';
      return false;
    }

    if (this.store.dirty && !force) {
      this.dirtyWarningTriggered = true;
    }

    this.store.activeSection = route;
    this.navigationHistory.push(route);
    return true;
  }

  setSubtab(subtab: string): boolean {
    const descriptor = CANONICAL_15_PANELS.find((p) => p.route === this.store.activeSection);
    if (!descriptor || !descriptor.subtabs || !descriptor.subtabs.includes(subtab)) {
      return false;
    }
    this.currentSubtabs.set(this.store.activeSection, subtab);
    return true;
  }

  switchWorkspaceTab(tab: WorkspaceTabId): void {
    this.store.activeWorkspaceTab = tab;
  }

  getHistory(): string[] {
    return [...this.navigationHistory];
  }
}

describe('Tier 4: Headless UI Navigation Smoke Audit Across All 15 Panels', () => {
  it('Test 1: Seamless state transitions and subtab routing across all 15 canonical GameSet panels with 0 DOM/logic crashes', () => {
    const store = new StudioStore();
    const router = new HeadlessNavigationController(store);

    expect(CANONICAL_15_PANELS).toHaveLength(15);
    expect(router.activeRoute).toBe('overview');

    // Audit each of the 15 canonical panels
    for (const panel of CANONICAL_15_PANELS) {
      const success = router.navigateToSection(panel.route);
      expect(success).toBe(true);
      expect(router.activeRoute).toBe(panel.route);
      expect(store.activeSection).toBe(panel.route);

      // Verify subtab switching if panel has subtabs
      if (panel.subtabs) {
        for (const subtab of panel.subtabs) {
          const tabSuccess = router.setSubtab(subtab);
          expect(tabSuccess).toBe(true);
          expect(router.activeSubtab).toBe(subtab);
        }
      }
    }

    // Verify full transition trail
    const history = router.getHistory();
    expect(history).toHaveLength(15);
    expect(history).toEqual(CANONICAL_15_PANELS.map((p) => p.route));

    // Verify entity collections in store remain uncorrupted
    expect(store.entities.items).toBeDefined();
    expect(store.entities.projectiles).toBeDefined();
    expect(store.entities.mobs).toBeDefined();
    expect(store.entities.asteroids).toBeDefined();
  });

  it('Test 2: Navigation guards, invalid route fallback, and top-level workspace tab switching', () => {
    const store = new StudioStore();
    const router = new HeadlessNavigationController(store);

    // 1. Invalid route fallback handling
    const invalidSuccess = router.navigateToSection('non_existent_engine_subsystem');
    expect(invalidSuccess).toBe(false);
    expect(router.activeRoute).toBe('overview'); // Safe fallback

    // 2. Subtab rejection on invalid subtab
    router.navigateToSection('disassembly');
    const badSubtab = router.setSubtab('invalid_subtab_key');
    expect(badSubtab).toBe(false);
    expect(router.activeSubtab).toBe('items'); // Remained on default valid subtab

    // 3. Dirty state warning check
    store.markDirty('config.json', 'meta');
    expect(store.dirty).toBe(true);
    expect(router.wasDirtyWarningTriggered).toBe(false);

    router.navigateToSection('loot');
    expect(router.wasDirtyWarningTriggered).toBe(true);
    expect(router.activeRoute).toBe('loot');

    // 4. Workspace tab switching (mod -> studio -> ships -> mod)
    expect(router.activeWorkspaceTab).toBe('mod');

    router.switchWorkspaceTab('studio');
    expect(router.activeWorkspaceTab).toBe('studio');

    router.switchWorkspaceTab('ships');
    expect(router.activeWorkspaceTab).toBe('ships');

    // Return to mod hub: verifies activeSection ('loot') was preserved
    router.switchWorkspaceTab('mod');
    expect(router.activeWorkspaceTab).toBe('mod');
    expect(router.activeRoute).toBe('loot');
  });
});
