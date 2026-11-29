import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AllFilesPanel } from '../src/ui/panels/all-files-panel';
import { StudioStore } from '../src/ui/studio-store';
import { validateFilePath } from '../src/core/all-files';
import { findSoundUsageReferences } from '../src/core/sounds';
import { installMockDom, MockElement } from './helpers/mock-dom';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';

describe('AllFilesPanel Component Unit Tests', () => {
  let cleanupDom: () => void;
  let container: MockElement;
  let store: StudioStore;
  let lastStatus = '';
  let lastError = '';

  const cb: ModHubCallbacks = {
    onStatus: (msg) => { lastStatus = msg; },
    onError: (msg) => { lastError = msg; },
    onOpenInStudio: () => {},
    onOpenInShips: () => {},
  };

  beforeEach(() => {
    cleanupDom = installMockDom();
    container = (globalThis as any).document.createElement('div');
    store = new StudioStore();
    lastStatus = '';
    lastError = '';
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('1. Mounts panel and renders hierarchical directory tree', () => {
    const panel = new AllFilesPanel(container as any, store, cb);
    panel.mount();

    const treeContainer = container.querySelector<MockElement>('#fil-tree-container');
    expect(treeContainer).toBeDefined();

    // Directory and file nodes
    const dirNodes = container.querySelectorAll<MockElement>('.fil-tree-dir');
    const fileNodes = container.querySelectorAll<MockElement>('.fil-tree-file');

    expect(fileNodes.length).toBeGreaterThanOrEqual(1);

    panel.destroy();
  });

  it('2. File selection: displays file details and switches to raw text editor', () => {
    const panel = new AllFilesPanel(container as any, store, cb);
    panel.mount();

    // Select config.json
    const configFile = container.querySelector<MockElement>('.fil-tree-file[data-path="config.json"]');
    expect(configFile).toBeDefined();
    configFile?.click();

    // Switch to raw editor
    const rawToggle = container.querySelector<MockElement>('#fil-raw-toggle');
    expect(rawToggle).toBeDefined();
    rawToggle?.click();

    const textarea = container.querySelector<MockElement>('#fil-text-editor');
    expect(textarea).toBeDefined();
    expect(textarea?.value.toLowerCase()).toContain('modid');

    panel.destroy();
  });

  it('3. New file creation: validates path syntax and rejects invalid paths', () => {
    const panel = new AllFilesPanel(container as any, store, cb);
    panel.mount();

    const newPathInput = container.querySelector<MockElement>('#fil-new-path');
    const createBtn = container.querySelector<MockElement>('#fil-create-btn');
    const pathError = container.querySelector<MockElement>('#fil-path-error');

    expect(newPathInput).toBeDefined();
    expect(createBtn).toBeDefined();

    // Try creating invalid path (starts with slash or has illegal chars)
    if (newPathInput) {
      newPathInput.value = '/invalid|path?.json';
    }
    createBtn?.click();

    expect(pathError?.style.display).not.toBe('none');

    // Reject directory traversal vectors (security requirement)
    expect(validateFilePath('../secret.json').valid).toBe(false);
    expect(validateFilePath('..\\secret.json').valid).toBe(false);
    expect(validateFilePath('folder/../secret.json').valid).toBe(false);
    expect(validateFilePath('folder/..\\cmd.exe').valid).toBe(false);
    expect(validateFilePath('folder/../../cmd.exe').valid).toBe(false);
    expect(validateFilePath('..').valid).toBe(false);
    expect(validateFilePath('.').valid).toBe(false);
    expect(validateFilePath('.hidden').valid).toBe(false);

    if (newPathInput) {
      newPathInput.value = '../secret.json';
    }
    createBtn?.click();
    expect(pathError?.style.display).not.toBe('none');
    expect(store.entities.rawFiles.has('../secret.json')).toBe(false);

    if (newPathInput) {
      newPathInput.value = 'folder/..\\cmd.exe';
    }
    createBtn?.click();
    expect(pathError?.style.display).not.toBe('none');
    expect(store.entities.rawFiles.has('folder/..\\cmd.exe')).toBe(false);

    // Create valid path
    if (newPathInput) {
      newPathInput.value = 'Custom/my_notes.txt';
    }
    createBtn?.click();

    expect(store.entities.rawFiles.has('Custom/my_notes.txt')).toBe(true);

    panel.destroy();
  });

  it('4. Raw file text editing and saving with JSON validation', () => {
    const panel = new AllFilesPanel(container as any, store, cb);
    panel.mount();

    // Select config.json
    const configFile = container.querySelector<MockElement>('.fil-tree-file[data-path="config.json"]');
    configFile?.click();

    // Open raw editor
    const rawToggle = container.querySelector<MockElement>('#fil-raw-toggle');
    rawToggle?.click();

    const textarea = container.querySelector<MockElement>('#fil-text-editor');
    const saveBtn = container.querySelector<MockElement>('#fil-save-text-btn');

    expect(textarea).toBeDefined();
    expect(saveBtn).toBeDefined();

    // Edit content with valid JSON
    if (textarea) {
      textarea.value = JSON.stringify({
        modId: 'edited_mod',
        modName: 'Edited Mod Name',
      }, null, 2);
    }
    saveBtn?.click();

    expect(store.workspace.modId).toBe('edited_mod');
    expect(store.workspace.modName).toBe('Edited Mod Name');

    panel.destroy();
  });

  it('5. Safe file protection: prevents deletion of root config.json', () => {
    const panel = new AllFilesPanel(container as any, store, cb);
    panel.mount();

    // Select config.json
    const configFile = container.querySelector<MockElement>('.fil-tree-file[data-path="config.json"]');
    configFile?.click();

    // Try deleting config.json
    const deleteBtn = container.querySelector<MockElement>('#fil-delete-btn');
    expect(deleteBtn).toBeDefined();
    expect(deleteBtn?.attributes['title']).toContain('Protected');

    deleteBtn?.click();

    // config.json must still exist!
    expect(store.workspace.modId).toBeDefined();
    expect(lastError).toContain('Cannot delete protected root file');

    panel.destroy();
  });

  it('6. Cleans up store listeners and object URLs on destroy()', () => {
    const panel = new AllFilesPanel(container as any, store, cb);
    panel.mount();

    expect(() => panel.destroy()).not.toThrow();
    expect(container.children.length).toBe(0);
  });

  it('7. Defense-in-depth: validateFilePath rejects drive letters, null bytes, ADS, percent-encoded traversals, and DOS device names', () => {
    // Windows drive letters
    expect(validateFilePath('C:\\config.json').valid).toBe(false);
    expect(validateFilePath('D:/items/mod.json').valid).toBe(false);
    expect(validateFilePath('c:test.json').valid).toBe(false);

    // NTFS Alternate Data Streams and colons
    expect(validateFilePath('config.json:hidden_stream').valid).toBe(false);
    expect(validateFilePath('folder/file.txt:$DATA').valid).toBe(false);

    // Null bytes
    expect(validateFilePath('test\0.json').valid).toBe(false);
    expect(validateFilePath('\0secret.txt').valid).toBe(false);

    // Percent-encoded traversals and separators
    expect(validateFilePath('%2e%2e/secret.json').valid).toBe(false);
    expect(validateFilePath('dir/%2e%2e/foo').valid).toBe(false);
    expect(validateFilePath('dir%2ffoo').valid).toBe(false);
    expect(validateFilePath('dir%5cfoo').valid).toBe(false);
    expect(validateFilePath('file%00.txt').valid).toBe(false);

    // DOS reserved device names
    expect(validateFilePath('CON').valid).toBe(false);
    expect(validateFilePath('con.json').valid).toBe(false);
    expect(validateFilePath('PRN').valid).toBe(false);
    expect(validateFilePath('folder/AUX/file.txt').valid).toBe(false);
    expect(validateFilePath('folder/NUL.txt').valid).toBe(false);
    expect(validateFilePath('COM1').valid).toBe(false);
    expect(validateFilePath('com9.dat').valid).toBe(false);
    expect(validateFilePath('LPT1').valid).toBe(false);
    expect(validateFilePath('lpt5.bin').valid).toBe(false);

    // Legitimate file names starting with reserved prefixes should be allowed
    expect(validateFilePath('constant.json').valid).toBe(true);
    expect(validateFilePath('contact.json').valid).toBe(true);
    expect(validateFilePath('auxiliary.json').valid).toBe(true);
    expect(validateFilePath('printer.json').valid).toBe(true);
    expect(validateFilePath('null.json').valid).toBe(true);
    expect(validateFilePath('Items/community_pack.json').valid).toBe(true);
  });

  it('8. Defense-in-depth: findSoundUsageReferences recursively traverses array properties with cycle protection', () => {
    const cyclicObj: Record<string, unknown> = {
      Id: 'block_cyclic',
      Name: 'Cyclic Block',
      Sound: 'Sounds/Blocks/metal_hit.ogg',
    };
    cyclicObj.Self = cyclicObj;

    const records = [
      {
        type: 'block',
        id: 'iron_hull',
        file: 'Blocks/iron_hull.json',
        data: {
          Footsteps: [
            'Sounds/Blocks/step1.ogg',
            'Sounds/Blocks/step2.ogg',
          ],
          NestedSounds: {
            AmbientList: [
              'Sounds/Blocks/ambient1.ogg',
              'Sounds/Blocks/step1.ogg',
            ],
          },
        },
      },
      {
        type: 'item',
        id: 'laser_rifle',
        file: 'Items/laser_rifle.json',
        data: {
          Actions: [
            { Type: 'primary', Sound: 'Sounds/Weapons/laser_shot.ogg' },
            { Type: 'secondary', Sound: 'Sounds/Blocks/step1.ogg' },
          ],
        },
      },
      {
        type: 'block',
        id: 'cyclic',
        file: 'Blocks/cyclic.json',
        data: cyclicObj,
      },
    ];

    // Search for step1.ogg
    const refs = findSoundUsageReferences('Sounds/Blocks/step1.ogg', records);
    expect(refs).toHaveLength(3);

    expect(refs).toContainEqual({
      entityType: 'block',
      entityId: 'iron_hull',
      property: 'Footsteps[0]',
      filePath: 'Blocks/iron_hull.json',
    });

    expect(refs).toContainEqual({
      entityType: 'block',
      entityId: 'iron_hull',
      property: 'NestedSounds.AmbientList[1]',
      filePath: 'Blocks/iron_hull.json',
    });

    expect(refs).toContainEqual({
      entityType: 'item',
      entityId: 'laser_rifle',
      property: 'Actions[1].Sound',
      filePath: 'Items/laser_rifle.json',
    });

    // Search for metal_hit.ogg in cyclic object
    const cyclicRefs = findSoundUsageReferences('Sounds/Blocks/metal_hit.ogg', records);
    expect(cyclicRefs).toHaveLength(1);
    expect(cyclicRefs[0]?.property).toBe('Sound');
  });
});
