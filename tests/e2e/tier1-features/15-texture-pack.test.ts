import { describe, it, expect } from 'vitest';
import { parseLooseJson } from '../../../src/core/gameset';
import {
  MockFileSource,
  createDummyPng,
  createSyntheticGameSet,
  createSyntheticTexturePack,
  validatePackConfig,
  compareTextureOverrides,
  copyTextureIntoPack,
  removeTextureFromPack,
  generateCompositeAtlas,
  type PackConfig,
} from '../helpers/fixtures';

describe('Tier 1: Feature 15 - Texture Pack Editor & Override Engine', () => {
  it('Test 1: Texture pack metadata schema (pack.json: Id, Name, Description, Author, Version)', () => {
    const rawPackJson = `
      // Spacebox High-Definition Texture Pack
      {
        "Id": "cyberpunk_hd",
        "Name": "Cyberpunk 2048x HD",
        "Description": "Futuristic neon and worn metallic textures for Spacebox.",
        "Author": "NeonArtisan",
        "Version": "2.1.0",
        "CustomEngineTarget": "spacebox_v0.1.5",
        /* Trailing comma */
      }
    `;

    const parsed = parseLooseJson(rawPackJson) as PackConfig;
    const validation = validatePackConfig(parsed);

    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);
    expect(parsed.Id).toBe('cyberpunk_hd');
    expect(parsed.Name).toBe('Cyberpunk 2048x HD');
    expect(parsed.Description).toContain('Futuristic neon');
    expect(parsed.Author).toBe('NeonArtisan');
    expect(parsed.Version).toBe('2.1.0');
    expect(parsed.CustomEngineTarget).toBe('spacebox_v0.1.5');

    // Rejection on missing Id or Name
    const missingId = { Name: 'Missing ID Pack' };
    const vId = validatePackConfig(missingId);
    expect(vId.valid).toBe(false);
    expect(vId.errors.some((e) => e.includes('Id is required'))).toBe(true);

    const missingName = { Id: 'no_name_pack' };
    const vName = validatePackConfig(missingName);
    expect(vName.valid).toBe(false);
    expect(vName.errors.some((e) => e.includes('Name is required'))).toBe(true);
  });

  it('Test 2: Side-by-side override comparison logic: detects when a pack overrides a GameSet texture and tracks isOverridden', async () => {
    const gameSet = new MockFileSource();
    gameSet.write('config.json', JSON.stringify({ ModId: 'base', ModName: 'Base Mod' }));
    // Base GameSet textures
    gameSet.write('Blocks/Building/hull_iron/hull_iron_tex.png', createDummyPng(32, 32, [100, 100, 100, 255]));
    gameSet.write('Blocks/Glass/window/window_tex.png', createDummyPng(32, 32, [50, 150, 250, 128]));
    gameSet.write('Items/Tools/drill/drill_sprite.png', createDummyPng(16, 16, [200, 180, 0, 255]));

    const pack = new MockFileSource();
    pack.write('pack.json', JSON.stringify({ Id: 'override_pack', Name: 'Override Pack' }));
    // Pack only overrides hull_iron_tex
    pack.write('Blocks/hull_iron_tex.png', createDummyPng(64, 64, [255, 200, 50, 255]));

    const overrides = await compareTextureOverrides(gameSet, pack);

    expect(overrides).toHaveLength(3);

    const hullOverride = overrides.find((o) => o.id === 'hull_iron_tex');
    expect(hullOverride).toBeDefined();
    expect(hullOverride?.isOverridden).toBe(true);
    expect(hullOverride?.basePath).toBe('Blocks/Building/hull_iron/hull_iron_tex.png');
    expect(hullOverride?.overridePath).toBe('Blocks/hull_iron_tex.png');

    const windowOverride = overrides.find((o) => o.id === 'window_tex');
    expect(windowOverride).toBeDefined();
    expect(windowOverride?.isOverridden).toBe(false);
    expect(windowOverride?.basePath).toBe('Blocks/Glass/window/window_tex.png');
    expect(windowOverride?.overridePath).toBeNull();

    const drillOverride = overrides.find((o) => o.id === 'drill_sprite');
    expect(drillOverride).toBeDefined();
    expect(drillOverride?.isOverridden).toBe(false);
    expect(drillOverride?.category).toBe('Items');
  });

  it('Test 3: "Copy into pack" action creates override file with correct relative path', async () => {
    const gameSet = new MockFileSource();
    gameSet.write('config.json', JSON.stringify({ ModId: 'base', ModName: 'Base Mod' }));
    const baseWindowPng = createDummyPng(32, 32, [70, 170, 250, 200]);
    gameSet.write('Blocks/Glass/window/window_tex.png', baseWindowPng);

    const pack = new MockFileSource();
    pack.write('pack.json', JSON.stringify({ Id: 'pack1', Name: 'Pack 1' }));

    // Before copy: pack does not have window_tex
    expect(pack.exists('Blocks/window_tex.png')).toBe(false);

    // Perform "Copy into pack"
    await copyTextureIntoPack(gameSet, pack, 'Blocks/Glass/window/window_tex.png');

    // After copy: pack now has the override file with exact binary content
    expect(pack.exists('Blocks/window_tex.png')).toBe(true);
    const copiedBytes = pack.read('Blocks/window_tex.png');
    expect(copiedBytes).toEqual(baseWindowPng);

    // Verify side-by-side diff now flags window_tex as overridden
    const overrides = await compareTextureOverrides(gameSet, pack);
    const windowOverride = overrides.find((o) => o.id === 'window_tex');
    expect(windowOverride?.isOverridden).toBe(true);
    expect(windowOverride?.overridePath).toBe('Blocks/window_tex.png');
  });

  it('Test 4: "Remove from pack" action deletes override file and restores base GameSet texture', async () => {
    const gameSet = new MockFileSource();
    gameSet.write('config.json', JSON.stringify({ ModId: 'base', ModName: 'Base Mod' }));
    gameSet.write('Blocks/Building/hull/hull_tex.png', createDummyPng(32, 32, [120, 120, 120, 255]));

    const pack = new MockFileSource();
    pack.write('pack.json', JSON.stringify({ Id: 'pack1', Name: 'Pack 1' }));
    pack.write('Blocks/hull_tex.png', createDummyPng(64, 64, [255, 0, 0, 255]));

    // Before remove: pack overrides hull_tex
    let overrides = await compareTextureOverrides(gameSet, pack);
    expect(overrides.find((o) => o.id === 'hull_tex')?.isOverridden).toBe(true);

    // Perform "Remove from pack"
    const removed = await removeTextureFromPack(pack, 'Blocks/hull_tex.png');
    expect(removed).toBe(true);
    expect(pack.exists('Blocks/hull_tex.png')).toBe(false);

    // After remove: diff reports isOverridden: false, restoring fallback to base GameSet texture
    overrides = await compareTextureOverrides(gameSet, pack);
    const restored = overrides.find((o) => o.id === 'hull_tex');
    expect(restored?.isOverridden).toBe(false);
    expect(restored?.overridePath).toBeNull();
    expect(restored?.basePath).toBe('Blocks/Building/hull/hull_tex.png');
  });

  it('Test 5: Composite atlas generation: replaces base textures with pack override textures while keeping un-overridden base textures', async () => {
    const gameSet = new MockFileSource();
    gameSet.write('config.json', JSON.stringify({ ModId: 'base', ModName: 'Base Mod' }));

    const baseIronBytes = createDummyPng(32, 32, [100, 100, 100, 255]);
    const baseCopperBytes = createDummyPng(32, 32, [180, 80, 40, 255]);
    gameSet.write('Blocks/Metal/hull_iron/hull_iron_tex.png', baseIronBytes);
    gameSet.write('Blocks/Metal/hull_copper/hull_copper_tex.png', baseCopperBytes);

    const pack = new MockFileSource();
    pack.write('pack.json', JSON.stringify({ Id: 'custom_pack', Name: 'Custom HD Pack' }));

    // Pack only overrides hull_iron_tex with custom neon bytes
    const packIronBytes = createDummyPng(64, 64, [0, 255, 200, 255]);
    pack.write('Blocks/hull_iron_tex.png', packIronBytes);

    // Generate composite atlas for Blocks category
    const composite = await generateCompositeAtlas(gameSet, pack, 'Blocks');

    expect(composite.tiles).toHaveLength(2);

    const ironTile = composite.tiles.find((t) => t.id === 'hull_iron_tex');
    expect(ironTile).toBeDefined();
    expect(ironTile?.source).toBe('pack');
    expect(ironTile?.data).toEqual(packIronBytes); // uses pack texture

    const copperTile = composite.tiles.find((t) => t.id === 'hull_copper_tex');
    expect(copperTile).toBeDefined();
    expect(copperTile?.source).toBe('gameset');
    expect(copperTile?.data).toEqual(baseCopperBytes); // retains un-overridden base texture
  });
});
