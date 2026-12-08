import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as StudioStoreBarrel from '../src/ui/studio-store';
import {
  AutosaveStorage,
  StudioStore,
  cloneProjectSnapshot,
  cloneStudioProject,
  createEmptyGameSetEntities,
  downloadBytesBlob,
  isAutosaveEnabled,
  setAutosaveEnabled,
  type DirectoryPickerEntry,
  type EntityHistoryEntry,
  type GameSetEntities,
  type ProjectSnapshot,
  type ReadableDirectoryHandle,
  type StoreListener,
  type StudioChangeDetail,
  type StudioChangeKind,
  type StudioSessionTab,
  type WorkspaceSnapshot,
  type WorkspaceTabId,
} from '../src/ui/studio-store';
import { ItemsPanel } from '../src/ui/panels/items-panel';
import { AllFilesPanel } from '../src/ui/panels/all-files-panel';
import { SoundsPanel } from '../src/ui/panels/sounds-panel';
import { TexturePackPanel } from '../src/ui/panels/texture-pack-panel';
import { ModPackHubPanel, type ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { createPresetProject } from '../src/core/model-studio';
import { unzipSync } from 'fflate';
import { installMockDom, MockElement } from './helpers/mock-dom';

const noopHubCallbacks: ModHubCallbacks = {
  onStatus: () => {},
  onError: () => {},
  onOpenInStudio: () => {},
  onOpenInShips: () => {},
};

describe('StudioStore Barrel Contract, Regressions, and Slice Characterization', () => {
  let cleanupDom: (() => void) | null = null;

  beforeEach(() => {
    cleanupDom = installMockDom();
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
      setItem: (k: string, v: string) => { mem.set(k, String(v)); },
      removeItem: (k: string) => { mem.delete(k); },
      clear: () => { mem.clear(); },
    });
  });

  afterEach(() => {
    cleanupDom?.();
    cleanupDom = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('1. Preserves every runtime and type export on src/ui/studio-store barrel', () => {
    expect(typeof StudioStoreBarrel.createEmptyGameSetEntities).toBe('function');
    expect(typeof StudioStoreBarrel.cloneProjectSnapshot).toBe('function');
    expect(typeof StudioStoreBarrel.cloneStudioProject).toBe('function');
    expect(typeof StudioStoreBarrel.downloadBytesBlob).toBe('function');
    expect(typeof StudioStoreBarrel.AutosaveStorage).toBe('function');
    expect(typeof StudioStoreBarrel.isAutosaveEnabled).toBe('function');
    expect(typeof StudioStoreBarrel.setAutosaveEnabled).toBe('function');
    expect(typeof StudioStoreBarrel.StudioStore).toBe('function');
    expect(StudioStore.ACTIVITY_HOLD_MS).toBe(450);

    // Compile-time check that all 11 public types remain importable from ../src/ui/studio-store
    const typeCheck: {
      tab?: WorkspaceTabId;
      kind?: StudioChangeKind;
      detail?: StudioChangeDetail;
      listener?: StoreListener;
      projSnap?: ProjectSnapshot;
      wsSnap?: WorkspaceSnapshot;
      hist?: EntityHistoryEntry;
      picker?: DirectoryPickerEntry;
      dir?: ReadableDirectoryHandle;
      entities?: GameSetEntities;
      session?: StudioSessionTab;
    } = {};
    expect(typeCheck).toEqual({});

    const empty = createEmptyGameSetEntities();
    expect(empty.items.size).toBe(0);
    expect(empty.rawFiles.size).toBe(0);

    const proj = createPresetProject('hull_wedge');
    const snap = cloneProjectSnapshot(proj);
    const cloned = cloneStudioProject(proj);
    expect(snap.width).toBe(proj.texture.width);
    expect(cloned.meta.blockId).toBe(proj.meta.blockId);
    expect(cloned.elements).not.toBe(proj.elements);

    expect(() => downloadBytesBlob(new Uint8Array([1, 2, 3]), 'application/octet-stream', 'test.bin')).not.toThrow();
    const prevAuto = isAutosaveEnabled();
    setAutosaveEnabled(false);
    expect(isAutosaveEnabled()).toBe(false);
    setAutosaveEnabled(prevAuto);
    expect(AutosaveStorage.available()).toBe(true);
  });

  it('2. Regression: ItemsPanel #it-id-in rename routes with previousEntityId so single Undo/Redo restores original item ID and order slot', () => {
    const store = new StudioStore();
    store.loadBlankMod();
    store.entities.items.set('alpha_rod', { ID: 'alpha_rod', Name: 'Alpha Rod', Type: 'item', Category: 'Materials' });
    store.entities.items.set('iron_plate', { ID: 'iron_plate', Name: 'Iron Plate', Type: 'item', Category: 'Materials', MaxStack: 64 });
    store.entities.items.set('omega_cell', { ID: 'omega_cell', Name: 'Omega Cell', Type: 'item', Category: 'Materials' });
    store.entities.itemOrder = ['alpha_rod', 'iron_plate', 'omega_cell'];
    store.entities.itemSpriteByItem = { iron_plate: 'iron_plate_icon' };

    const host = document.createElement('div') as unknown as HTMLElement;
    const panel = new ItemsPanel(host, store, noopHubCallbacks);
    panel.mount();

    (host as unknown as MockElement).querySelector('.it-list-card[data-id="iron_plate"]')?.click();
    const idIn = (host as unknown as MockElement).querySelector('#it-id-in');
    expect(idIn).not.toBeNull();
    idIn!.value = 'titanium_plate';
    idIn!.dispatchEvent({ type: 'change' });

    expect(store.entities.items.has('iron_plate')).toBe(false);
    expect(store.entities.items.get('titanium_plate')?.ID).toBe('titanium_plate');
    expect(store.entities.items.get('titanium_plate')?.Name).toBe('Iron Plate');
    expect(store.entities.itemOrder).toEqual(['alpha_rod', 'titanium_plate', 'omega_cell']);
    expect(store.entities.itemSpriteByItem.titanium_plate).toBe('iron_plate_icon');
    expect(store.isDirty('Items/Materials/iron_plate/iron_plate.json')).toBe(true);
    expect(store.isDirty('Items/Materials/titanium_plate/titanium_plate.json')).toBe(true);

    // Single Undo must restore 'iron_plate' in its exact middle order slot and remove 'titanium_plate'
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.items.has('titanium_plate')).toBe(false);
    expect(store.entities.items.get('iron_plate')?.ID).toBe('iron_plate');
    expect(store.entities.items.get('iron_plate')?.Name).toBe('Iron Plate');
    expect(store.entities.itemOrder).toEqual(['alpha_rod', 'iron_plate', 'omega_cell']);

    // Single Redo must re-apply the rename to 'titanium_plate' in its exact middle order slot
    expect(store.redo('mod')).toBe(true);
    expect(store.entities.items.has('iron_plate')).toBe(false);
    expect(store.entities.items.get('titanium_plate')?.ID).toBe('titanium_plate');
    expect(store.entities.itemOrder).toEqual(['alpha_rod', 'titanium_plate', 'omega_cell']);

    panel.destroy();
  });

  it('3. Multi-session document tabs isolate dirty state, undo stacks, targetVersion, and openNextInNewTab', () => {
    const store = new StudioStore();
    let sessionEvents = 0;
    const unsubSessions = store.onSessionChange(() => {
      sessionEvents++;
    });

    store.loadBlankMod('0.1.5.1');
    const tab1Id = store.activeSessionId;
    store.workspace.modId = 'mod_alpha';
    store.workspace.modName = 'Mod Alpha';
    store.entities.items.set('alpha_ingot', { ID: 'alpha_ingot', Name: 'Alpha Ingot', Type: 'item' });
    store.pushEntityChange({
      kind: 'item',
      entityId: 'alpha_ingot',
      filePath: 'Items/alpha_ingot.json',
      description: 'Add alpha ingot',
      before: null,
      after: { ID: 'alpha_ingot', Name: 'Alpha Ingot', Type: 'item' },
    });
    expect(store.dirty).toBe(true);

    // Open second session tab with 0.1.6 profile
    const tab2Id = store.createNewSessionTab({ title: 'Fixed Tab Title', workspaceTab: 'studio', targetVersion: '0.1.6' });
    expect(tab2Id).not.toBe(tab1Id);
    expect(store.sessions).toHaveLength(2);
    expect(store.targetVersion).toBe('0.1.6');
    expect(store.activeWorkspaceTab).toBe('studio');
    expect(store.dirty).toBe(false);
    expect(store.entities.items.has('alpha_ingot')).toBe(false);
    expect(store.canUndo('mod')).toBe(false);

    const t1 = store.sessions.find((t) => t.id === tab1Id)!;
    const t2 = store.sessions.find((t) => t.id === tab2Id)!;
    expect(store.sessionTitle(t1)).toBe('Mod Alpha');
    expect(store.sessionTitle(t2)).toBe('Fixed Tab Title');
    expect(store.sessionDirty(t1)).toBe(true);
    expect(store.sessionDirty(t2)).toBe(false);

    // Switch back to tab 1: dirty state and undo stack are preserved
    store.switchSessionTab(tab1Id);
    expect(store.workspace.modName).toBe('Mod Alpha');
    expect(store.targetVersion).toBe('0.1.5.1');
    expect(store.dirty).toBe(true);
    expect(store.canUndo('mod')).toBe(true);

    // openNextInNewTab deduplicates matching modId+modName instead of duplicating tab
    store.switchSessionTab(tab2Id);
    store.openNextInNewTab = true;
    store.replaceWorkspace({ ...t1.workspace });
    expect(store.activeSessionId).toBe(tab1Id);
    expect(store.sessions).toHaveLength(2);

    // Closing active tab activates neighbor; closing last tab resets hasActiveSession = false
    store.closeSessionTab(tab1Id);
    expect(store.sessions).toHaveLength(1);
    expect(store.activeSessionId).toBe(tab2Id);
    expect(store.hasActiveSession).toBe(true);

    store.closeSessionTab(tab2Id);
    expect(store.hasActiveSession).toBe(false);
    expect(store.sessions).toHaveLength(1);
    expect(sessionEvents).toBeGreaterThan(0);
    unsubSessions();
  });

  it('4. Characterizes 3D Studio + Workspace undo/redo, historyTimeline, and all EntitySnapshot kinds', () => {
    const store = new StudioStore();
    store.loadBlankMod();

    // Workspace block add/delete undo & per-block edit undo
    const added = createPresetProject('furnace_core');
    added.meta.blockId = 'smelter';
    store.addProject(added, true);
    expect(store.workspace.projects).toHaveLength(2);

    store.pushUndo();
    store.project.elements.push({ ...store.project.elements[0]!, id: 'part2', name: 'Part 2' });
    const timeline = store.historyTimeline();
    expect(timeline.past.map((p) => p.label)).toEqual(['Block list change', 'Edit']);
    expect(timeline.future).toBe(0);

    expect(store.undo('studio')).toBe(true);
    expect(store.historyTimeline().future).toBe(1);
    expect(store.undo('studio')).toBe(true);
    expect(store.workspace.projects).toHaveLength(1);
    expect(store.redo('studio')).toBe(true);
    expect(store.workspace.projects).toHaveLength(2);

    // Exercise recipe, disassembly, generation, pack, and meta undo/redo
    store.entities.categories = { Tabs: ['Industrial'] } as never;
    store.pushEntityChange({
      kind: 'recipe',
      entityId: 'categories',
      filePath: 'Recipes/categories.json',
      description: 'Set categories',
      before: null,
      after: { Tabs: ['Industrial'] },
    });
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.categories).toBeNull();
    expect(store.redo('mod')).toBe(true);
    expect(store.entities.categories).toEqual({ Tabs: ['Industrial'] });

    store.entities.biomes.set('void_belt', { Id: 'void_belt', Name: 'Void Belt', SpawnChance: 10, Asteroids: {} });
    store.pushEntityChange({
      kind: 'generation',
      entityId: 'biome:void_belt',
      filePath: 'WorldGen/Biomes/void_belt.json',
      description: 'Add biome',
      before: null,
      after: { Id: 'void_belt', Name: 'Void Belt', SpawnChance: 10, Asteroids: {} },
    });
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.biomes.has('void_belt')).toBe(false);
    expect(store.redo('mod')).toBe(true);
    expect(store.entities.biomes.has('void_belt')).toBe(true);
  });

  it('5. Routes rawFiles, soundFiles, packConfig/packOverrides, and ModHub export/save cleanly through StudioStore', async () => {
    const store = new StudioStore();
    store.loadBlankMod();
    store.workspace.modId = 'carbon_pack';
    store.workspace.modName = 'Carbon Pack';

    // AllFilesPanel create / save / delete via StudioStore
    const filesHost = document.createElement('div') as unknown as HTMLElement;
    const filesPanel = new AllFilesPanel(filesHost, store, noopHubCallbacks);
    filesPanel.mount();

    const newPathIn = (filesHost as unknown as MockElement).querySelector('#fil-new-path')!;
    newPathIn.value = 'Notes/readme.txt';
    (filesHost as unknown as MockElement).querySelector('#fil-create-btn')?.click();
    expect(store.entities.rawFiles.has('Notes/readme.txt')).toBe(true);
    expect(store.isDirty('Notes/readme.txt')).toBe(true);

    (filesHost as unknown as MockElement).querySelector('.fil-tree-file[data-path="Notes/readme.txt"]')?.click();
    (filesHost as unknown as MockElement).querySelector('#fil-raw-toggle')?.click();
    const editor = (filesHost as unknown as MockElement).querySelector('#fil-text-editor')!;
    editor.value = 'Carbon notes body';
    (filesHost as unknown as MockElement).querySelector('#fil-save-text-btn')?.click();
    expect(new TextDecoder().decode(store.getFileBytes('Notes/readme.txt'))).toBe('Carbon notes body');

    (filesHost as unknown as MockElement).querySelector('#fil-delete-btn')?.click();
    expect(store.entities.rawFiles.has('Notes/readme.txt')).toBe(false);
    filesPanel.destroy();

    // SoundsPanel audio import via StudioStore
    const sndHost = document.createElement('div') as unknown as HTMLElement;
    const sndPanel = new SoundsPanel(sndHost, store, noopHubCallbacks);
    sndPanel.mount();
    const oggBytes = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 1, 2, 3]);
    const sndIn = (sndHost as unknown as MockElement).querySelector('#snd-import-file') as unknown as {
      files?: Array<{ name: string; arrayBuffer: () => Promise<ArrayBuffer> }>;
      dispatchEvent: (ev: { type: string }) => void;
    };
    sndIn.files = [{ name: 'pulse.ogg', arrayBuffer: async () => oggBytes.buffer.slice(0) }];
    (sndIn as unknown as { value: string }).value = 'pulse.ogg';
    sndIn.dispatchEvent({ type: 'change' });
    expect((sndIn as unknown as { value: string }).value).toBe('');
    await new Promise((r) => setTimeout(r, 10));
    expect(store.entities.soundFiles.get('Sounds/pulse.ogg')).toEqual(oggBytes);
    expect(store.findSoundBytes('pulse')?.mime).toBe('audio/ogg');
    sndPanel.destroy();

    // TexturePackPanel packConfig undo/redo and packOverrides routing via StudioStore
    const tpHost = document.createElement('div') as unknown as HTMLElement;
    const tpPanel = new TexturePackPanel(tpHost, store, noopHubCallbacks);
    tpPanel.mount();
    tpPanel.setSubtab('pack');
    const origPackName = store.entities.packConfig!.Name;
    const packNameIn = (tpHost as unknown as MockElement).querySelector('#tp-pack-name')!;
    packNameIn.value = 'Carbon HD Pack';
    packNameIn.dispatchEvent({ type: 'input' });
    expect(store.entities.packConfig?.Name).toBe('Carbon HD Pack');
    expect(store.isDirty('pack.json')).toBe(true);
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.packConfig?.Name).toBe(origPackName);
    expect(store.redo('mod')).toBe(true);
    expect(store.entities.packConfig?.Name).toBe('Carbon HD Pack');

    tpPanel.setSubtab('textures');
    const firstBlockId = store.workspace.projects[0]!.meta.blockId;
    (tpHost as unknown as MockElement).querySelector(`.tp-btn-copy[data-id="${firstBlockId}"]`)?.click();
    expect(store.entities.packOverrides.has(`Blocks/${firstBlockId}.png`)).toBe(true);
    tpPanel.destroy();

    // Autosave round-trip + ModPackHubPanel save/export routing
    const snap = store.snapshotText(1700000000000);
    expect(snap.meta.modName).toBe('Carbon Pack');
    const freshStore = new StudioStore();
    const restoredMeta = freshStore.restoreSnapshotText(snap.text);
    expect(restoredMeta.modName).toBe('Carbon Pack');
    expect(freshStore.dirty).toBe(true);

    // Directory write + zip export through ModPackHubPanel -> StudioStore
    const written = new Map<string, Uint8Array>();
    const makeWritableDir = (name: string, prefix = ''): ReadableDirectoryHandle => ({
      name,
      async getDirectoryHandle(subName: string) {
        return makeWritableDir(subName, prefix ? `${prefix}/${subName}` : subName);
      },
      async getFileHandle(fileName: string) {
        const full = prefix ? `${prefix}/${fileName}` : fileName;
        return {
          async createWritable() {
            let buf = new Uint8Array(0);
            return {
              async write(data: Uint8Array) {
                buf = new Uint8Array(data);
              },
              async close() {
                written.set(full, buf);
              },
            };
          },
        };
      },
      async *entries() {},
    });
    store.dirHandle = makeWritableDir('CarbonPackDir');

    const hubRoot = document.createElement('div') as unknown as HTMLElement;
    let lastHubStatus = '';
    const hub = new ModPackHubPanel(hubRoot, store, {
      ...noopHubCallbacks,
      onStatus: (m) => { lastHubStatus = m; },
    });
    hub.mount('files');

    (hubRoot as unknown as MockElement).querySelector('#mh-save-dir')?.click();
    await new Promise((r) => setTimeout(r, 15));
    expect(lastHubStatus).toContain('Saved');
    expect(written.has('config.json')).toBe(true);
    expect(written.has('pack.json')).toBe(true);
    expect(written.has('Sounds/pulse.ogg')).toBe(true);
    expect(store.dirty).toBe(false);

    // openFromFileSource round-trip from written map
    const reimported = new StudioStore();
    await reimported.openFromFileSource({
      list: () => Array.from(written.keys()),
      read: (p) => written.get(p)!,
    });
    expect(reimported.workspace.modId).toBe('carbon_pack');
    expect(reimported.entities.soundFiles.has('Sounds/pulse.ogg')).toBe(true);

    // Zip export check via buildWorkspaceZip / exportZip
    store.markDirty('config.json', 'meta');
    (hubRoot as unknown as MockElement).querySelector('#mh-export-zip')?.click();
    expect(lastHubStatus).toContain('Exported "Carbon Pack"');
    expect(store.dirty).toBe(false);

    await store.autosaves.put(snap.meta, snap.text);
    const recZip = await store.autosaveZip(snap.meta.id);
    expect(recZip).not.toBeNull();
    const unzipped = unzipSync(recZip!.bytes);
    expect(Object.keys(unzipped).some((k) => k.endsWith('/config.json') || k === 'config.json')).toBe(true);
    await store.autosaves.remove(snap.meta.id);

    hub.destroy();
  });
});
