import { describe, it, expect } from 'vitest';
import { parseLooseJson } from '../../../src/core/gameset';
import {
  MockFileSource,
  buildFileTree,
  classifyFileType,
  validateFilePath,
  isProtectedGameSetFile,
  type FileTreeNode,
  type ModConfig,
} from '../helpers/fixtures';

describe('Tier 1: Feature 14 - All Files Browser & Safe Path Management', () => {
  it('Test 1: GameSet file system tree indexing and hierarchical path listing', () => {
    const flatPaths = [
      'config.json',
      'icon.png',
      'Blocks/Armor/bulkhead/bulkhead.json',
      'Blocks/Armor/bulkhead/bulkhead_tex.png',
      'Blocks/order.json',
      'Items/Weapons/blaster/blaster.json',
      'Generation/Loot/caves.json',
    ];

    const tree = buildFileTree(flatPaths);
    expect(tree.type).toBe('directory');
    expect(tree.children).toBeDefined();

    // Directory children must be sorted with directories first, then files
    const topLevelNames = tree.children!.map((c) => c.name);
    expect(topLevelNames).toEqual(['Blocks', 'Generation', 'Items', 'config.json', 'icon.png']);

    // Check nested Blocks directory
    const blocksNode = tree.children!.find((c) => c.name === 'Blocks');
    expect(blocksNode?.type).toBe('directory');
    expect(blocksNode?.path).toBe('Blocks');
    expect(blocksNode?.children!.map((c) => c.name)).toEqual(['Armor', 'order.json']);

    // Check leaf node properties
    const armorNode = blocksNode?.children!.find((c) => c.name === 'Armor');
    const bulkheadDir = armorNode?.children!.find((c) => c.name === 'bulkhead');
    const bulkheadJson = bulkheadDir?.children!.find((c) => c.name === 'bulkhead.json');
    expect(bulkheadJson?.type).toBe('file');
    expect(bulkheadJson?.path).toBe('Blocks/Armor/bulkhead/bulkhead.json');
    expect(bulkheadJson?.isBinary).toBe(false);

    const bulkheadTex = bulkheadDir?.children!.find((c) => c.name === 'bulkhead_tex.png');
    expect(bulkheadTex?.type).toBe('file');
    expect(bulkheadTex?.path).toBe('Blocks/Armor/bulkhead/bulkhead_tex.png');
    expect(bulkheadTex?.isBinary).toBe(true);
  });

  it('Test 2: New file and nested directory creation path validation (folder/new_file.json)', () => {
    // 2.1 Valid creation paths
    expect(validateFilePath('Blocks/Machinery/crusher/crusher.json').valid).toBe(true);
    expect(validateFilePath('Recipes/custom_crafting.json').valid).toBe(true);
    expect(validateFilePath('Sounds/Mobs/shriek.ogg').valid).toBe(true);
    expect(validateFilePath('notes.txt').valid).toBe(true);

    // 2.2 Rejection cases
    expect(validateFilePath('').valid).toBe(false);
    expect(validateFilePath('   ').valid).toBe(false);
    expect(validateFilePath('/leading_slash.json').valid).toBe(false);
    expect(validateFilePath('trailing_slash/').valid).toBe(false);
    expect(validateFilePath('nested//double_slash.json').valid).toBe(false);
    expect(validateFilePath('invalid*char.json').valid).toBe(false);
    expect(validateFilePath('folder/pipe|name.json').valid).toBe(false);
    expect(validateFilePath('bad<name>.json').valid).toBe(false);
    expect(validateFilePath('../secret.json').valid).toBe(false);
    expect(validateFilePath('folder/../../cmd.exe').valid).toBe(false);
    expect(validateFilePath('folder/..\\cmd.exe').valid).toBe(false);
    expect(validateFilePath('..').valid).toBe(false);
    expect(validateFilePath('.hidden').valid).toBe(false);

    // 2.3 Creation in FileSource
    const source = new MockFileSource();
    const newPath = 'Generation/Asteroids/crystal_hollow.json';
    const validation = validateFilePath(newPath);
    expect(validation.valid).toBe(true);

    source.writeJson(newPath, { Id: 'crystal_hollow', MinRadius: 30, MaxRadius: 90 });
    expect(source.exists(newPath)).toBe(true);
    expect(source.readJson<Record<string, unknown>>(newPath).Id).toBe('crystal_hollow');
  });

  it('Test 3: Binary vs text file classification (.png, .obj, .ogg vs .json)', () => {
    // Text formats
    const jsonInfo = classifyFileType('Blocks/hull.json');
    expect(jsonInfo.isText).toBe(true);
    expect(jsonInfo.isBinary).toBe(false);
    expect(jsonInfo.extension).toBe('json');

    const txtInfo = classifyFileType('README.txt');
    expect(txtInfo.isText).toBe(true);
    expect(txtInfo.isBinary).toBe(false);

    const mdInfo = classifyFileType('docs/info.md');
    expect(mdInfo.isText).toBe(true);
    expect(mdInfo.isBinary).toBe(false);

    // Binary formats
    const pngInfo = classifyFileType('Blocks/hull_tex.png');
    expect(pngInfo.isBinary).toBe(true);
    expect(pngInfo.isText).toBe(false);
    expect(pngInfo.extension).toBe('png');

    const objInfo = classifyFileType('Models/turret.obj');
    expect(objInfo.isBinary).toBe(true);
    expect(objInfo.isText).toBe(false);

    const oggInfo = classifyFileType('Sounds/Weapons/shot.ogg');
    expect(oggInfo.isBinary).toBe(true);
    expect(oggInfo.isText).toBe(false);

    const wavInfo = classifyFileType('Sounds/ambient.wav');
    expect(wavInfo.isBinary).toBe(true);

    const sbsInfo = classifyFileType('Ships/fighter.sbs');
    expect(sbsInfo.isBinary).toBe(true);
  });

  it('Test 4: Structured vs raw JSON edit mode round-trip synchronization', () => {
    // Initial structured state
    const structuredModel: ModConfig = {
      ModId: 'warp_drive_mod',
      ModName: 'Warp Drive Expansion',
      Author: 'CosmicDev',
      Version: '1.0.0',
      OxygenConsumeInterval: 8,
      CustomMaxSpeed: 120,
    };

    // Step A: Convert structured to raw JSON string (structured -> raw)
    const rawString = JSON.stringify(structuredModel, null, 2);
    expect(rawString).toContain('"ModId": "warp_drive_mod"');

    // Step B: User edits raw JSON in text editor (adding comments, trailing comma, editing field)
    const editedRaw = `
      // Mod configuration with custom warp parameters
      {
        "ModId": "warp_drive_mod",
        "ModName": "Warp Drive Ultra Expansion",
        "Author": "CosmicDev",
        "Version": "1.1.0",
        "OxygenConsumeInterval": 8,
        "CustomMaxSpeed": 180,
        "WarpCooldownSeconds": 15,
        /* Trailing comma */
      }
    `;

    // Step C: Convert raw back to structured (raw -> structured)
    const updatedStructured = parseLooseJson(editedRaw) as ModConfig;
    expect(updatedStructured.ModName).toBe('Warp Drive Ultra Expansion');
    expect(updatedStructured.Version).toBe('1.1.0');
    expect(updatedStructured.CustomMaxSpeed).toBe(180);
    expect(updatedStructured.WarpCooldownSeconds).toBe(15);

    // Step D: Raw JSON error handling: unclosed string reports syntax error and does not corrupt structured state
    const corruptRaw = '{ "ModId": "warp_drive_mod", "Version": "1.2.0 ';
    expect(() => parseLooseJson(corruptRaw)).toThrow();
  });

  it('Test 5: Safe file deletion and rename preventing deletion of mandatory root files (config.json)', () => {
    const source = new MockFileSource();
    source.writeJson('config.json', { ModId: 'safe_test', ModName: 'Safe Test' });
    source.writeJson('Mobs/temp_mob.json', { Id: 'temp_mob' });
    source.write('icon.png', new Uint8Array([1, 2, 3]));

    // 5.1 Protection check
    expect(isProtectedGameSetFile('config.json')).toBe(true);
    expect(isProtectedGameSetFile('CONFIG.JSON')).toBe(true);
    expect(isProtectedGameSetFile('Mobs/temp_mob.json')).toBe(false);
    expect(isProtectedGameSetFile('icon.png')).toBe(false);

    // Helper for safe delete
    function safeDeleteFile(src: MockFileSource, path: string): boolean {
      if (isProtectedGameSetFile(path)) {
        throw new Error(`Cannot delete mandatory protected GameSet file: ${path}`);
      }
      return src.delete(path);
    }

    // Helper for safe rename
    function safeRenameFile(src: MockFileSource, oldPath: string, newPath: string): void {
      if (isProtectedGameSetFile(oldPath)) {
        throw new Error(`Cannot rename mandatory protected GameSet file: ${oldPath}`);
      }
      const val = validateFilePath(newPath);
      if (!val.valid) {
        throw new Error(`Invalid target path for rename: ${val.error}`);
      }
      const data = src.read(oldPath);
      src.write(newPath, data);
      src.delete(oldPath);
    }

    // 5.2 Attempting to delete config.json throws error
    expect(() => safeDeleteFile(source, 'config.json')).toThrow(/Cannot delete mandatory protected GameSet file/);
    expect(source.exists('config.json')).toBe(true);

    // 5.3 Attempting to rename config.json throws error
    expect(() => safeRenameFile(source, 'config.json', 'renamed_config.json')).toThrow(
      /Cannot rename mandatory protected GameSet file/
    );
    expect(source.exists('config.json')).toBe(true);

    // 5.4 Deleting unprotected file succeeds
    expect(safeDeleteFile(source, 'Mobs/temp_mob.json')).toBe(true);
    expect(source.exists('Mobs/temp_mob.json')).toBe(false);

    // 5.5 Renaming unprotected file succeeds
    safeRenameFile(source, 'icon.png', 'pack_icon.png');
    expect(source.exists('icon.png')).toBe(false);
    expect(source.exists('pack_icon.png')).toBe(true);
  });
});
