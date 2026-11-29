import { describe, it, expect } from 'vitest';
import { loadGameSet, parseLooseJson } from '../../../src/core/gameset';
import {
  MockFileSource,
  createSyntheticGameSet,
  calculateGameSetCounts,
  validateModConfig,
  type ModConfig,
} from '../helpers/fixtures';

describe('Tier 1: Feature 1 - Overview Dashboard & Mod Configuration', () => {
  it('Test 1: Parses valid config.json with required fields and loose JSON features (comments, trailing commas)', async () => {
    const rawJsonWithComments = `
      // Spacebox GameSet Configuration
      {
        "ModId": "deep_space_mining",
        "ModName": "Deep Space Mining Mod",
        "Author": "AstroEngineer",
        "Version": "1.2.0",
        "Description": "Heavy mining gear and high-yield drills for asteroids.",
        /* Trailing comma follows */
      }
    `;

    const parsed = parseLooseJson(rawJsonWithComments) as ModConfig;
    const validation = validateModConfig(parsed);

    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);
    expect(parsed.ModId).toBe('deep_space_mining');
    expect(parsed.ModName).toBe('Deep Space Mining Mod');
    expect(parsed.Author).toBe('AstroEngineer');
    expect(parsed.Version).toBe('1.2.0');
    expect(parsed.Description).toContain('Heavy mining gear');

    // Verify integration with core loadGameSet loader
    const source = createSyntheticGameSet({
      config: {
        ModId: 'deep_space_mining',
        ModName: 'Deep Space Mining Mod',
        Version: '1.2.0',
      },
    });
    const loaded = await loadGameSet(source);
    expect(loaded.modId).toBe('deep_space_mining');
    expect(loaded.modName).toBe('Deep Space Mining Mod');
    expect(loaded.version).toBe('1.2.0');
  });

  it('Test 2: Handles Extends field as base string ("empty"), extension array, or wildcard ("*")', () => {
    // Case A: Base GameSet ("empty")
    const baseConfig = parseLooseJson(`{
      "ModId": "base_mod",
      "ModName": "Base Mod",
      "Extends": "empty",
      "Version": "1.0"
    }`);
    const vBase = validateModConfig(baseConfig);
    expect(vBase.valid).toBe(true);
    expect((baseConfig as ModConfig).Extends).toBe('empty');

    // Case B: Modular extension targeting multiple mods
    const arrayConfig = parseLooseJson(`{
      "ModId": "expansion_pack",
      "ModName": "Expansion Pack",
      "Extends": ["default", "mechworks_pack"],
      "Version": "2.0.1",
    }`);
    const vArray = validateModConfig(arrayConfig);
    expect(vArray.valid).toBe(true);
    expect((arrayConfig as ModConfig).Extends).toEqual(['default', 'mechworks_pack']);

    // Case C: Universal wildcard extension ("*")
    const wildcardConfig = parseLooseJson(`{
      "ModId": "universal_hud",
      "ModName": "Universal HUD Extension",
      "Extends": "*",
      "Version": "0.9"
    }`);
    const vWildcard = validateModConfig(wildcardConfig);
    expect(vWildcard.valid).toBe(true);
    expect((wildcardConfig as ModConfig).Extends).toBe('*');

    // Rejection case: Extends is not a string or array (e.g. number)
    const invalidConfig = {
      ModId: 'invalid_mod',
      ModName: 'Invalid Mod',
      Extends: 12345,
    };
    const vInvalid = validateModConfig(invalidConfig);
    expect(vInvalid.valid).toBe(false);
    expect(vInvalid.errors.some((e) => e.includes('Extends must be a string or string[]'))).toBe(true);
  });

  it('Test 3: Preserves and reads dynamic custom parameters and OxygenConsumeInterval', () => {
    const customConfigJson = `
      {
        "ModId": "survival_hardcore",
        "ModName": "Hardcore Space Survival",
        "OxygenConsumeInterval": 4.5,
        "CustomDifficultyMultiplier": 2.5,
        "ThermalRadiatorRequired": true,
        "AllowedFactions": ["mining_guild", "free_miners"]
      }
    `;

    const parsed = parseLooseJson(customConfigJson) as ModConfig;
    const validation = validateModConfig(parsed);
    expect(validation.valid).toBe(true);

    // Verify OxygenConsumeInterval handling
    expect(parsed.OxygenConsumeInterval).toBe(4.5);

    // Verify dynamic arbitrary fields survive parsing
    expect(parsed.CustomDifficultyMultiplier).toBe(2.5);
    expect(parsed.ThermalRadiatorRequired).toBe(true);
    expect(parsed.AllowedFactions).toEqual(['mining_guild', 'free_miners']);

    // Test round-trip preservation of dynamic keys
    const mutated = {
      ...parsed,
      NewDynamicSetting: 'orbital_station_beta',
    };
    const serialized = JSON.stringify(mutated, null, 2);
    const roundTripped = parseLooseJson(serialized) as Record<string, unknown>;
    expect(roundTripped.NewDynamicSetting).toBe('orbital_station_beta');
    expect(roundTripped.ThermalRadiatorRequired).toBe(true);
    expect(roundTripped.OxygenConsumeInterval).toBe(4.5);
  });

  it('Test 4: Rejects or reports missing config.json or invalid JSON syntax when loading a GameSet', async () => {
    // 4.1 Missing config.json
    const emptySource = new MockFileSource();
    emptySource.write('some_other_file.txt', 'hello');
    await expect(loadGameSet(emptySource)).rejects.toThrowError(/config\.json not found/i);

    // 4.2 Malformed JSON syntax (broken braces / unclosed strings)
    const brokenSource = new MockFileSource();
    brokenSource.write('config.json', '{ "ModId": "broken_mod", "ModName": unquoted_value');
    await expect(loadGameSet(brokenSource)).rejects.toThrow();

    // 4.3 Validation error on missing required ModId / ModName
    const missingKeysConfig = {
      Description: 'Missing ModId and ModName',
      Version: '1.0',
    };
    const res = validateModConfig(missingKeysConfig);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes('ModId is required'))).toBe(true);
    expect(res.errors.some((e) => e.includes('ModName is required'))).toBe(true);
  });

  it('Test 5: Accurately calculates asset and entity counts across all GameSet categories', async () => {
    const source = createSyntheticGameSet();

    // Baseline synthetic set counts:
    // 1 block (hull_iron), 1 item (iron_plate), 1 projectile (plasma_bolt),
    // 1 mob (crawler), 1 sound (laser_shot.ogg), 1 recipe (furnace.json),
    // 1 blueprint (hull_iron/blueprint.json), 2 block textures (hull_iron_tex, hull_iron_off),
    // 1 item sprite (iron_plate_sprite)
    const initialCounts = await calculateGameSetCounts(source);
    expect(initialCounts.blocks).toBe(1);
    expect(initialCounts.items).toBe(1);
    expect(initialCounts.projectiles).toBe(1);
    expect(initialCounts.mobs).toBe(1);
    expect(initialCounts.sounds).toBe(1);
    expect(initialCounts.recipes).toBe(1);
    expect(initialCounts.blueprints).toBe(1);
    expect(initialCounts.blockTextures).toBe(2);
    expect(initialCounts.itemSprites).toBe(1);

    // Add extra items and blocks dynamically
    source.writeJson('Blocks/Machines/drill_rig/drill_rig.json', {
      ID: 'drill_rig',
      Name: 'Automated Drill Rig',
      Type: 'generator',
    });
    source.write('Blocks/Machines/drill_rig/drill_rig_tex.png', new Uint8Array([1, 2, 3]));
    source.writeJson('Items/Tools/heavy_drill/heavy_drill.json', {
      ID: 'heavy_drill',
      Name: 'Heavy Rotary Drill',
      Type: 'drill',
    });
    source.write('Items/Tools/heavy_drill/heavy_drill_sprite.png', new Uint8Array([4, 5, 6]));
    source.writeJson('Projectiles/plasma_cannon_slug.json', {
      Speed: 40.0,
      Damage: 120,
    });
    source.write('Sounds/Drills/drill_loop.wav', new Uint8Array([82, 73, 70, 70]));

    const updatedCounts = await calculateGameSetCounts(source);
    expect(updatedCounts.blocks).toBe(2);
    expect(updatedCounts.items).toBe(2);
    expect(updatedCounts.projectiles).toBe(2);
    expect(updatedCounts.sounds).toBe(2);
    expect(updatedCounts.blockTextures).toBe(3);
    expect(updatedCounts.itemSprites).toBe(2);
  });
});
