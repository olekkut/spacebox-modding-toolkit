import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { StudioStore } from '../src/ui/studio-store';
import { PlayerPanel } from '../src/ui/panels/player-panel';
import { ItemsPanel } from '../src/ui/panels/items-panel';
import { ProjectilesPanel } from '../src/ui/panels/projectiles-panel';
import { MobsPanel } from '../src/ui/panels/mobs-panel';
import { LootPanel } from '../src/ui/panels/loot-panel';
import { DisassemblyPanel } from '../src/ui/panels/disassembly-panel';
import { TutorialsPanel } from '../src/ui/panels/tutorials-panel';
import { BlocksPanel } from '../src/ui/panels/blocks-panel';
import { AllFilesPanel } from '../src/ui/panels/all-files-panel';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { installMockDom, MockElement } from './helpers/mock-dom';

const noopCallbacks: ModHubCallbacks = {
  onStatus: () => {},
  onError: () => {},
  onOpenInStudio: () => {},
  onOpenInShips: () => {},
};

function makeContainer(): HTMLElement {
  return document.createElement('div') as unknown as HTMLElement;
}

describe('Wave 2A Commit 1: Mod IDE Entity Undo/Redo, Baselines, and Live File Sync', () => {
  let cleanupDom: () => void;

  beforeEach(() => {
    cleanupDom = installMockDom();
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('1. PlayerPanel Game Mode first-edit undo reverts mode without overwriting entities.player or crashing Spawn tab', () => {
    const store = new StudioStore();
    store.loadBlankMod();
    const host = makeContainer();
    const panel = new PlayerPanel(host, store, noopCallbacks);
    panel.mount();

    const origHealth = store.entities.player?.SpawnSettings?.HealthOnSpawn;
    expect(origHealth).toBe(100);

    // Switch to Game Modes subtab and toggle TakeDamage on first edit
    (host as unknown as MockElement).querySelector('#pl-tab-modes')?.click();
    const origTakeDamage = Boolean(store.entities.gameModes[0]?.Rules.TakeDamage);
    const takeDmgChk = (host as unknown as MockElement).querySelector('input.pl-rule-chk[data-rule="TakeDamage"]');
    expect(takeDmgChk).not.toBeNull();
    takeDmgChk!.checked = !origTakeDamage;
    takeDmgChk!.dispatchEvent({ type: 'change' });

    expect(store.entities.gameModes[0]?.Rules.TakeDamage).toBe(!origTakeDamage);

    // Undo the very first Game Mode edit
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.gameModes[0]?.Rules.TakeDamage).toBe(origTakeDamage);
    expect(store.entities.player?.SpawnSettings?.HealthOnSpawn).toBe(100);

    // Switching back to Spawn tab and editing Health must not crash and must undo on first edit
    expect(() => {
      (host as unknown as MockElement).querySelector('#pl-tab-spawn')?.click();
    }).not.toThrow();

    const hpIn = (host as unknown as MockElement).querySelector('#pl-health-in');
    expect(hpIn).not.toBeNull();
    hpIn!.value = '75';
    hpIn!.dispatchEvent({ type: 'change' });
    expect(store.entities.player?.SpawnSettings?.HealthOnSpawn).toBe(75);

    expect(store.undo('mod')).toBe(true);
    expect(store.entities.player?.SpawnSettings?.HealthOnSpawn).toBe(100);

    panel.destroy();
  });

  it('2. ItemsPanel reorder undo restores itemOrder on first reorder and never injects a fake "order" item', () => {
    const store = new StudioStore();
    store.loadBlankMod();
    store.entities.items.set('alpha', { ID: 'alpha', Name: 'Alpha', Type: 'item', Category: 'Materials' });
    store.entities.items.set('beta', { ID: 'beta', Name: 'Beta', Type: 'item', Category: 'Materials' });
    store.entities.itemOrder = ['alpha', 'beta'];

    const host = makeContainer();
    const panel = new ItemsPanel(host, store, noopCallbacks);
    panel.mount();

    (host as unknown as MockElement).querySelector('.it-list-card[data-id="alpha"]')?.click();
    (host as unknown as MockElement).querySelector('#it-move-down-btn')?.click();
    expect(store.entities.itemOrder).toEqual(['beta', 'alpha']);

    expect(store.undo('mod')).toBe(true);
    expect(store.entities.items.has('order')).toBe(false);
    expect(store.entities.itemOrder).toEqual(['alpha', 'beta']);

    expect(store.redo('mod')).toBe(true);
    expect(store.entities.items.has('order')).toBe(false);
    expect(store.entities.itemOrder).toEqual(['beta', 'alpha']);

    panel.destroy();
  });

  it('3. replaceWorkspaceNow clears entityUndo and entityRedo across opened mods', () => {
    const store = new StudioStore();
    store.entities.items.set('legacy_item', { ID: 'legacy_item', Name: 'Legacy', Type: 'item' });
    store.pushEntityChange({
      kind: 'item',
      entityId: 'legacy_item',
      filePath: 'Items/legacy_item.json',
      description: 'Create legacy item',
      before: null,
      after: { ID: 'legacy_item', Name: 'Legacy', Type: 'item' },
    });
    expect(store.canUndo('mod')).toBe(true);

    store.loadBlankMod();
    expect(store.canUndo('mod')).toBe(false);
    expect(store.canRedo('mod')).toBe(false);
    expect(store.undo('mod')).toBe(false);
    expect(store.entities.items.has('legacy_item')).toBe(false);
  });

  it('4. LootPanel preserves deleted table entries on undo, undoes rename in one step, and resyncs baselines on global undo', () => {
    const store = new StudioStore();
    store.loadBlankMod();
    store.entities.lootTables.set('pirate_cache', [
      { ID: 'gold_bar', Probability: 90, MinCount: 2, MaxCount: 5 },
      { ID: 'plasma_cell', Probability: 45, MinCount: 1, MaxCount: 2 },
    ]);
    store.entities.lootTables.set('backup_box', [
      { ID: 'iron_scrap', Probability: 100, MinCount: 1, MaxCount: 3 },
    ]);

    const host = makeContainer();
    const panel = new LootPanel(host, store, noopCallbacks);
    panel.mount();

    // Delete pirate_cache and undo -> all 2 drop entries must survive
    const delBtn = (host as unknown as MockElement).querySelector('.lt-table-del-btn[data-id="pirate_cache"]');
    expect(delBtn).not.toBeNull();
    delBtn!.click();
    expect(store.entities.lootTables.has('pirate_cache')).toBe(false);

    expect(store.undo('mod')).toBe(true);
    expect(store.entities.lootTables.get('pirate_cache')).toEqual([
      { ID: 'gold_bar', Probability: 90, MinCount: 2, MaxCount: 5 },
      { ID: 'plasma_cell', Probability: 45, MinCount: 1, MaxCount: 2 },
    ]);

    // Rename pirate_cache -> pirate_vault and undo in a SINGLE step
    (host as unknown as MockElement).querySelector('.lt-table-card[data-id="pirate_cache"]')?.click();
    const idIn = (host as unknown as MockElement).querySelector('#lt-table-id-in');
    expect(idIn).not.toBeNull();
    idIn!.value = 'pirate_vault';
    (host as unknown as MockElement).querySelector('#lt-table-rename-btn')?.click();

    expect(store.entities.lootTables.has('pirate_vault')).toBe(true);
    expect(store.entities.lootTables.has('pirate_cache')).toBe(false);

    expect(store.undo('mod')).toBe(true);
    expect(store.entities.lootTables.has('pirate_cache')).toBe(true);
    expect(store.entities.lootTables.has('pirate_vault')).toBe(false);
    expect(store.entities.lootTables.get('pirate_cache')?.length).toBe(2);

    // Edit probability -> global store.undo('mod') -> edit probability again -> undo must return to 90 (lastSavedTable resynced)
    (host as unknown as MockElement).querySelector('.lt-table-card[data-id="pirate_cache"]')?.click();
    let probNum = (host as unknown as MockElement).querySelector('.lt-entry-prob-num');
    probNum!.value = '25';
    probNum!.dispatchEvent({ type: 'change' });
    expect(store.entities.lootTables.get('pirate_cache')![0]!.Probability).toBe(25);

    expect(store.undo('mod')).toBe(true);
    expect(store.entities.lootTables.get('pirate_cache')![0]!.Probability).toBe(90);

    probNum = (host as unknown as MockElement).querySelector('.lt-entry-prob-num');
    probNum!.value = '55';
    probNum!.dispatchEvent({ type: 'change' });
    expect(store.entities.lootTables.get('pirate_cache')![0]!.Probability).toBe(55);
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.lootTables.get('pirate_cache')![0]!.Probability).toBe(90);

    panel.destroy();

    // Also verify DisassemblyPanel and TutorialsPanel resync lastSaved* on global store.undo('mod')
    const disHost = makeContainer();
    const disPanel = new DisassemblyPanel(disHost, store, noopCallbacks);
    disPanel.mount();
    disPanel.setSubtab('defaults');
    let retIn = (disHost as unknown as MockElement).querySelector('#dis-default-return-in');
    retIn!.value = '80';
    retIn!.dispatchEvent({ type: 'change' });
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.disassemblyConfig?.DefaultReturnPercent).toBe(50);
    retIn = (disHost as unknown as MockElement).querySelector('#dis-default-return-in');
    retIn!.value = '30';
    retIn!.dispatchEvent({ type: 'change' });
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.disassemblyConfig?.DefaultReturnPercent).toBe(50);
    disPanel.destroy();

    const tutHost = makeContainer();
    const tutPanel = new TutorialsPanel(tutHost, store, noopCallbacks);
    tutPanel.mount();
    let stepTitleIn = (tutHost as unknown as MockElement).querySelector('#tut-step-title-in');
    const origStepTitle = store.entities.tutorials.get('basics')!.Chapters[0]!.Steps[0]!.Title;
    stepTitleIn!.value = 'Changed Once';
    stepTitleIn!.dispatchEvent({ type: 'change' });
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.tutorials.get('basics')!.Chapters[0]!.Steps[0]!.Title).toBe(origStepTitle);
    stepTitleIn = (tutHost as unknown as MockElement).querySelector('#tut-step-title-in');
    stepTitleIn!.value = 'Changed Twice';
    stepTitleIn!.dispatchEvent({ type: 'change' });
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.tutorials.get('basics')!.Chapters[0]!.Steps[0]!.Title).toBe(origStepTitle);
    tutPanel.destroy();
  });

  it('5. ItemsPanel, ProjectilesPanel, and MobsPanel Create, Duplicate, and Delete undo/redo cleanly', () => {
    const store = new StudioStore();
    store.loadBlankMod();

    // ItemsPanel on blank mod (seeded via ensureInitialData)
    const itHost = makeContainer();
    const itPanel = new ItemsPanel(itHost, store, noopCallbacks);
    itPanel.mount();
    expect(store.entities.items.has('iron_plate')).toBe(true);

    // Create new item -> undo removes it -> redo restores it
    (itHost as unknown as MockElement).querySelector('#it-new-item-btn')?.click();
    expect(store.entities.items.has('new_item')).toBe(true);
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.items.has('new_item')).toBe(false);
    expect(store.entities.itemOrder).not.toContain('new_item');
    expect(store.redo('mod')).toBe(true);
    expect(store.entities.items.has('new_item')).toBe(true);

    // Delete new_item -> undo restores new_item
    (itHost as unknown as MockElement).querySelector('.it-list-card[data-id="new_item"]')?.click();
    (itHost as unknown as MockElement).querySelector('#it-del-item-btn')?.click();
    expect(store.entities.items.has('new_item')).toBe(false);
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.items.has('new_item')).toBe(true);
    itPanel.destroy();

    // ProjectilesPanel Create + Delete undo
    const prHost = makeContainer();
    const prPanel = new ProjectilesPanel(prHost, store, noopCallbacks);
    prPanel.mount();
    (prHost as unknown as MockElement).querySelector('#pr-new-btn')?.click();
    expect(store.entities.projectiles.has('new_projectile')).toBe(true);
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.projectiles.has('new_projectile')).toBe(false);
    expect(store.redo('mod')).toBe(true);
    expect(store.entities.projectiles.has('new_projectile')).toBe(true);

    (prHost as unknown as MockElement).querySelector('.pr-list-card[data-id="new_projectile"]')?.click();
    (prHost as unknown as MockElement).querySelector('#pr-del-btn')?.click();
    expect(store.entities.projectiles.has('new_projectile')).toBe(false);
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.projectiles.has('new_projectile')).toBe(true);
    prPanel.destroy();

    // MobsPanel Create + Duplicate + Delete undo
    const moHost = makeContainer();
    const moPanel = new MobsPanel(moHost, store, noopCallbacks);
    moPanel.mount();
    (moHost as unknown as MockElement).querySelector('#mo-new-btn')?.click();
    expect(store.entities.mobs.has('new_mob')).toBe(true);
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.mobs.has('new_mob')).toBe(false);
    expect(store.redo('mod')).toBe(true);
    expect(store.entities.mobs.has('new_mob')).toBe(true);

    (moHost as unknown as MockElement).querySelector('.mo-list-card[data-id="new_mob"]')?.click();
    (moHost as unknown as MockElement).querySelector('#mo-dup-btn')?.click();
    expect(store.entities.mobs.has('new_mob_copy')).toBe(true);
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.mobs.has('new_mob_copy')).toBe(false);

    (moHost as unknown as MockElement).querySelector('.mo-list-card[data-id="new_mob"]')?.click();
    (moHost as unknown as MockElement).querySelector('#mo-del-btn')?.click();
    expect(store.entities.mobs.has('new_mob')).toBe(false);
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.mobs.has('new_mob')).toBe(true);
    moPanel.destroy();
  });

  it('6. Renaming blockId migrates per-block Studio undo stack and BlocksPanel v0.1.6 checkboxes write meta.rawBlockJson', () => {
    const store = new StudioStore();
    store.loadBlankMod('0.1.6');
    const proj = store.project;
    const initialPartCount = proj.elements.length;

    store.pushUndo();
    proj.elements.push({ ...proj.elements[0]!, id: 'extra_part', name: 'Extra' });
    expect(store.canUndo('studio')).toBe(true);

    const host = makeContainer();
    const panel = new BlocksPanel(host, store, noopCallbacks);
    panel.mount();

    const idIn = (host as unknown as MockElement).querySelector('#blk-id');
    expect(idIn).not.toBeNull();
    idIn!.value = 'renamed_thruster';
    idIn!.dispatchEvent({ type: 'input' });
    expect(proj.meta.blockId).toBe('renamed_thruster');

    // Undo stack must have migrated to renamed_thruster
    expect(store.canUndo('studio')).toBe(true);
    expect(store.undo('studio')).toBe(true);
    expect(proj.elements.length).toBe(initialPartCount);

    // 0.1.6 Rotatable checkbox must populate project.meta.rawBlockJson (not rawJson)
    const rotChk = (host as unknown as MockElement).querySelector('#blk-v016-rotatable');
    expect(rotChk).not.toBeNull();
    rotChk!.checked = true;
    rotChk!.dispatchEvent({ type: 'change' });
    expect(proj.meta.rawBlockJson?.Rotatable).toBe(true);

    panel.destroy();
  });

  it('7. getGeneratedFiles syncs live entity/pack edits and AllFilesPanel wires audio blob src with cleanup', () => {
    const store = new StudioStore();
    store.loadBlankMod();

    store.entities.items.set('quantum_core', {
      ID: 'quantum_core',
      Name: 'Quantum Core',
      Type: 'item',
      Category: 'Components',
      MaxStack: 8,
    });
    store.entities.itemOrder = ['quantum_core'];
    store.entities.itemSpriteByItem = { quantum_core: 'core_icon' };
    store.entities.packConfig = {
      Id: 'quantum_pack',
      Name: 'Quantum Pack',
      Description: 'Overrides',
      Author: 'Tester',
      Version: '1.0.0',
    };
    store.entities.packOverrides.set('Blocks/hull.png', new Uint8Array([137, 80, 78, 71]));
    store.markDirty('Items/Components/quantum_core/quantum_core.json', 'item');

    const generated = store.getGeneratedFiles();
    const itemFileKey = Object.keys(generated).find((k) => k.endsWith('quantum_core.json'));
    expect(itemFileKey).toBeDefined();
    expect(store.workspace.itemSpriteByItem?.quantum_core).toBe('core_icon');
    expect(generated['pack.json']).toBeDefined();
    expect(generated['Blocks/hull.png']).toBeDefined();

    // AllFilesPanel audio preview blob URL creation & revocation
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => {
      const u = `blob:mock-audio-${createdUrls.length + 1}`;
      createdUrls.push(u);
      return u;
    });
    URL.revokeObjectURL = vi.fn((u: string) => {
      revokedUrls.push(u);
    });

    try {
      store.entities.soundFiles.set('Sounds/UI/ping.ogg', new Uint8Array([0x4f, 0x67, 0x67, 0x53]));
      const host = makeContainer();
      const filesPanel = new AllFilesPanel(host, store, noopCallbacks);
      filesPanel.mount();

      const sndNode = (host as unknown as MockElement).querySelector('.fil-tree-file[data-path="Sounds/UI/ping.ogg"]');
      expect(sndNode).not.toBeNull();
      sndNode!.click();

      const audioEl = (host as unknown as MockElement).querySelector('audio');
      expect(audioEl).not.toBeNull();
      expect(audioEl?.attributes['src']).toMatch(/^blob:mock-audio-/);

      filesPanel.destroy();
      expect(revokedUrls).toContain(audioEl!.attributes['src']);
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
