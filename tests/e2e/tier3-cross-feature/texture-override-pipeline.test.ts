import { describe, it, expect } from 'vitest';
import { decode as decodePng } from 'fast-png';
import {
  MockFileSource,
  createDummyPng,
  compareTextureOverrides,
  copyTextureIntoPack,
  removeTextureFromPack,
  generateCompositeAtlas,
  validatePackConfig,
  type PackConfig,
} from '../helpers/fixtures';

describe('Tier 3: Texture Pack Override Pipeline Cross-Feature Integration', () => {
  it('Test 1: Full texture override lifecycle: initial diff, copy into pack, override resolution, and removal rollback', async () => {
    // 1. Base GameSet with Blocks and Items textures
    const gameSet = new MockFileSource();
    gameSet.write('config.json', JSON.stringify({ ModId: 'base_game', ModName: 'Base Game' }));
    gameSet.write('Blocks/Metal/hull_plating.png', createDummyPng(16, 16, [100, 100, 110, 255]));
    gameSet.write('Blocks/Power/solar_cell.png', createDummyPng(16, 16, [20, 40, 180, 255]));
    gameSet.write('Blocks/Glass/cockpit_glass.png', createDummyPng(16, 16, [150, 200, 255, 200]));
    gameSet.write('Items/Tools/multitool.png', createDummyPng(16, 16, [220, 180, 50, 255]));
    gameSet.write('Items/Sensors/scanner.png', createDummyPng(16, 16, [50, 220, 120, 255]));

    // 2. Texture Pack with pack.json and single override for hull_plating
    const pack = new MockFileSource();
    const packConfig: PackConfig = {
      Id: 'hd_sci_fi_pack',
      Name: 'HD Sci-Fi Overhaul',
      Description: 'High resolution 64x64 textures for Spacebox',
      Author: 'PixelArtist',
      Version: '1.0.0',
    };
    expect(validatePackConfig(packConfig).valid).toBe(true);
    pack.write('pack.json', JSON.stringify(packConfig));
    pack.write('Blocks/hull_plating.png', createDummyPng(64, 64, [140, 140, 160, 255]));

    // 3. Initial Side-by-Side Override Diff
    let diff = await compareTextureOverrides(gameSet, pack);
    expect(diff.length).toBe(5);

    const hullDiff = diff.find((d) => d.id === 'hull_plating');
    expect(hullDiff).toBeDefined();
    expect(hullDiff?.isOverridden).toBe(true);
    expect(hullDiff?.overridePath).toBe('Blocks/hull_plating.png');

    const solarDiff = diff.find((d) => d.id === 'solar_cell');
    expect(solarDiff).toBeDefined();
    expect(solarDiff?.isOverridden).toBe(false);
    expect(solarDiff?.overridePath).toBeNull();

    const scannerDiff = diff.find((d) => d.id === 'scanner');
    expect(scannerDiff).toBeDefined();
    expect(scannerDiff?.isOverridden).toBe(false);

    // 4. Action: "Copy into pack" for solar_cell
    await copyTextureIntoPack(gameSet, pack, 'Blocks/Power/solar_cell.png');
    expect(pack.exists('Blocks/solar_cell.png')).toBe(true);

    // Re-check diff after copying into pack
    diff = await compareTextureOverrides(gameSet, pack);
    const updatedSolar = diff.find((d) => d.id === 'solar_cell');
    expect(updatedSolar?.isOverridden).toBe(true);
    expect(updatedSolar?.overridePath).toBe('Blocks/solar_cell.png');

    // 5. Action: "Remove from pack" for solar_cell
    const removed = await removeTextureFromPack(pack, 'Blocks/solar_cell.png');
    expect(removed).toBe(true);
    expect(pack.exists('Blocks/solar_cell.png')).toBe(false);

    // Re-check diff after removal: reverts cleanly to base
    diff = await compareTextureOverrides(gameSet, pack);
    const revertedSolar = diff.find((d) => d.id === 'solar_cell');
    expect(revertedSolar?.isOverridden).toBe(false);
    expect(revertedSolar?.overridePath).toBeNull();
  });

  it('Test 2: Composite atlas compilation with hybrid sources correctly routes pack vs base textures', async () => {
    const gameSet = new MockFileSource();
    gameSet.write('Blocks/Armor/plate_a.png', createDummyPng(32, 32, [10, 10, 10, 255]));
    gameSet.write('Blocks/Armor/plate_b.png', createDummyPng(32, 32, [20, 20, 20, 255]));
    gameSet.write('Blocks/Armor/plate_c.png', createDummyPng(32, 32, [30, 30, 30, 255]));
    gameSet.write('Blocks/Armor/plate_d.png', createDummyPng(32, 32, [40, 40, 40, 255]));

    const pack = new MockFileSource();
    pack.write('pack.json', JSON.stringify({ Id: 'armor_pack', Name: 'Armor Pack' }));
    // Overriding plate_a and plate_c with 64x64 HD textures
    pack.write('Blocks/plate_a.png', createDummyPng(64, 64, [100, 100, 100, 255]));
    pack.write('Blocks/plate_c.png', createDummyPng(64, 64, [200, 200, 200, 255]));

    const composite = await generateCompositeAtlas(gameSet, pack, 'Blocks');
    expect(composite.tiles).toHaveLength(4);

    const tileA = composite.tiles.find((t) => t.id === 'plate_a');
    expect(tileA).toBeDefined();
    expect(tileA?.source).toBe('pack');
    const imgA = decodePng(tileA!.data);
    expect(imgA.width).toBe(64);
    expect(imgA.height).toBe(64);

    const tileB = composite.tiles.find((t) => t.id === 'plate_b');
    expect(tileB).toBeDefined();
    expect(tileB?.source).toBe('gameset');
    const imgB = decodePng(tileB!.data);
    expect(imgB.width).toBe(32);
    expect(imgB.height).toBe(32);

    const tileC = composite.tiles.find((t) => t.id === 'plate_c');
    expect(tileC?.source).toBe('pack');
    expect(decodePng(tileC!.data).width).toBe(64);

    const tileD = composite.tiles.find((t) => t.id === 'plate_d');
    expect(tileD?.source).toBe('gameset');
    expect(decodePng(tileD!.data).width).toBe(32);
  });

  it('Test 3: Emission / glow map override pipeline and pack metadata validation', async () => {
    // 1. Pack config validation (happy path and error cases)
    const validConfig: PackConfig = {
      Id: 'neon_emissions_pack',
      Name: 'Neon Cyberpunk Glows',
      Description: 'Ultra-bright glow maps for engines and consoles',
      Author: 'GlowMaster',
      Version: '2.1.0',
    };
    const vValid = validatePackConfig(validConfig);
    expect(vValid.valid).toBe(true);

    const invalidConfig = {
      Id: '', // Invalid empty Id
      Name: 'Missing Id Pack',
    };
    const vInvalid = validatePackConfig(invalidConfig);
    expect(vInvalid.valid).toBe(false);
    expect(vInvalid.errors.some((e) => e.includes('Id is required'))).toBe(true);

    // 2. GameSet with active and emission textures
    const gameSet = new MockFileSource();
    gameSet.write('Blocks/Tech/fusion_core.png', createDummyPng(32, 32, [50, 50, 60, 255]));
    gameSet.write('Emissions/fusion_core.png', createDummyPng(32, 32, [0, 100, 255, 255])); // Subtle blue glow

    // 3. Pack with custom emission override
    const pack = new MockFileSource();
    pack.write('pack.json', JSON.stringify(validConfig));
    pack.write('Emissions/fusion_core.png', createDummyPng(64, 64, [0, 255, 180, 255])); // High-res neon cyan glow

    // 4. Verify diff detects emission override
    const diff = await compareTextureOverrides(gameSet, pack);
    const emDiff = diff.find((d) => d.id === 'fusion_core' && d.category === 'Emissions');
    expect(emDiff).toBeDefined();
    expect(emDiff?.isOverridden).toBe(true);
    expect(emDiff?.overridePath).toBe('Emissions/fusion_core.png');

    // 5. Verify byte content matches pack's neon glow
    const packData = pack.read('Emissions/fusion_core.png');
    expect(packData.length).toBeGreaterThan(0);
    const decoded = decodePng(packData);
    expect(decoded.width).toBe(64);
    expect(decoded.height).toBe(64);
  });
});
