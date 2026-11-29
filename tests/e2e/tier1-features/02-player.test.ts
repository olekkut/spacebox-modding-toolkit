import { describe, it, expect } from 'vitest';
import { parseLooseJson } from '../../../src/core/gameset';
import {
  createSyntheticGameSet,
  validatePlayerSpawnParams,
  validateGameMode,
  type PlayerSpawnParameters,
  type GameMode,
  type PutInSlot,
} from '../helpers/fixtures';

describe('Tier 1: Feature 2 - Player & Game Modes Configuration', () => {
  it('Test 1: Parses Player/spawn_parameters.json and verifies starting inventory items (GiveItemsOnStart)', () => {
    const rawJson = `
      // Starting player configuration for survival
      {
        "GiveItemsOnStart": [
          { "ID": "survival_drill", "Count": 1, "PutIn": "hand", "SlotId": 0 },
          { "ID": "oxygen_canister", "Count": 3, "PutIn": "inventory", "SlotId": -1 },
          { "ID": "energy_cell", "Count": 5, "PutIn": "hotbar", "SlotId": 2 },
          { "ID": "spacesuit_helmet", "Count": 1, "PutIn": "equipment" },
        ],
        "SpawnSettings": {
          "HealthOnSpawn": 100,
          "PowerOnSpawn": 90,
          "OxygenOnSpawn": 100
        }
      }
    `;

    const parsed = parseLooseJson(rawJson) as PlayerSpawnParameters;
    const validation = validatePlayerSpawnParams(parsed);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);

    expect(parsed.GiveItemsOnStart).toHaveLength(4);
    expect(parsed.GiveItemsOnStart[0]).toEqual({
      ID: 'survival_drill',
      Count: 1,
      PutIn: 'hand',
      SlotId: 0,
    });
    expect(parsed.GiveItemsOnStart[1]!.Count).toBe(3);
    expect(parsed.GiveItemsOnStart[2]!.PutIn).toBe('hotbar');
    expect(parsed.GiveItemsOnStart[3]!.PutIn).toBe('equipment');
  });

  it('Test 2: Validates slot placement rules (PutIn: auto, hand, hotbar, inventory, equipment) and SlotId', () => {
    const validPutInSlots: PutInSlot[] = ['auto', 'hand', 'hotbar', 'inventory', 'equipment'];

    for (const slot of validPutInSlots) {
      const data: PlayerSpawnParameters = {
        GiveItemsOnStart: [
          { ID: 'test_item', Count: 10, PutIn: slot, SlotId: slot === 'hotbar' ? 4 : -1 },
        ],
        SpawnSettings: { HealthOnSpawn: 100 },
      };
      const result = validatePlayerSpawnParams(data);
      expect(result.valid).toBe(true);
    }

    // Invalid PutIn target rejected
    const invalidSlotData = {
      GiveItemsOnStart: [
        { ID: 'test_item', Count: 1, PutIn: 'backpack_pocket' },
      ],
      SpawnSettings: {},
    };
    const resInvalidSlot = validatePlayerSpawnParams(invalidSlotData);
    expect(resInvalidSlot.valid).toBe(false);
    expect(resInvalidSlot.errors.some((e) => e.includes('PutIn must be one of'))).toBe(true);

    // Invalid item count rejected (Count = 0 or Count > 255)
    const invalidCountData = {
      GiveItemsOnStart: [
        { ID: 'test_item', Count: 0, PutIn: 'inventory' },
        { ID: 'overflow_item', Count: 300, PutIn: 'inventory' },
      ],
      SpawnSettings: {},
    };
    const resInvalidCount = validatePlayerSpawnParams(invalidCountData);
    expect(resInvalidCount.valid).toBe(false);
    expect(resInvalidCount.errors.filter((e) => e.includes('Count must be an integer between 1 and 255'))).toHaveLength(2);
  });

  it('Test 3: Verifies SpawnSettings properties (Health, Power, Oxygen, Biome, Min/Max distance)', () => {
    const rawSpawn = `
      {
        "GiveItemsOnStart": [],
        "SpawnSettings": {
          "PreferredSpawnBiome": "deep_core_asteroids",
          "MinDistanceFromCenter": 250,
          "MaxDistanceFromCenter": 15000,
          "MinAsteroidRadius": 45,
          "ExcludedAsteroids": ["radioactive_debris", "toxic_slug"],
          "HealthOnSpawn": 85,
          "PowerOnSpawn": 50,
          "OxygenOnSpawn": 75
        }
      }
    `;

    const parsed = parseLooseJson(rawSpawn) as PlayerSpawnParameters;
    const validation = validatePlayerSpawnParams(parsed);
    expect(validation.valid).toBe(true);

    const s = parsed.SpawnSettings;
    expect(s.PreferredSpawnBiome).toBe('deep_core_asteroids');
    expect(s.MinDistanceFromCenter).toBe(250);
    expect(s.MaxDistanceFromCenter).toBe(15000);
    expect(s.MinAsteroidRadius).toBe(45);
    expect(s.ExcludedAsteroids).toEqual(['radioactive_debris', 'toxic_slug']);
    expect(s.HealthOnSpawn).toBe(85);
    expect(s.PowerOnSpawn).toBe(50);
    expect(s.OxygenOnSpawn).toBe(75);

    // Boundary violation: HealthOnSpawn > 100 or Power < 0
    const outOfBounds = {
      GiveItemsOnStart: [],
      SpawnSettings: {
        HealthOnSpawn: 150,
        PowerOnSpawn: -10,
        OxygenOnSpawn: 120,
      },
    };
    const resOutOfBounds = validatePlayerSpawnParams(outOfBounds);
    expect(resOutOfBounds.valid).toBe(false);
    expect(resOutOfBounds.errors.some((e) => e.includes('HealthOnSpawn must be an integer between 1 and 100'))).toBe(true);
    expect(resOutOfBounds.errors.some((e) => e.includes('PowerOnSpawn must be an integer between 0 and 100'))).toBe(true);
    expect(resOutOfBounds.errors.some((e) => e.includes('OxygenOnSpawn must be an integer between 0 and 100'))).toBe(true);
  });

  it('Test 4: Parses game mode definitions (GameModes/*.json) and verifies rule flags and hotbar parameters', () => {
    // Survival Mode
    const survivalJson = `
      {
        "Id": 0,
        "Key": "survival",
        "Name": "Survival",
        "Tag": "S",
        "TagColor": "#4E9A4A",
        "Rules": {
          "BreakBlocks": true,
          "PlaceBlocks": true,
          "UseWeapons": true,
          "TakeDamage": true,
          "NeedOxygen": true,
          "Collide": true,
          "UseGravity": true,
          "MobsAttack": true,
          "ConsumeItems": true,
          "DropItemsOnDeath": true,
          "UseItems": true,
          "CreativeInventory": false,
          "InstantBreak": false,
          "BreakUnbreakable": false,
          "HotbarSlots": 10,
          "HotbarRows": 1
        }
      }
    `;
    const survival = parseLooseJson(survivalJson) as GameMode;
    const vSurv = validateGameMode(survival);
    expect(vSurv.valid).toBe(true);
    expect(survival.Rules.NeedOxygen).toBe(true);
    expect(survival.Rules.CreativeInventory).toBe(false);
    expect(survival.Rules.HotbarSlots).toBe(10);

    // Creative Mode
    const creativeJson = `
      {
        "Id": 1,
        "Key": "creative",
        "Name": "Creative",
        "Tag": "C",
        "TagColor": "#3F7CC4",
        "Rules": {
          "BreakBlocks": true,
          "PlaceBlocks": true,
          "UseWeapons": true,
          "TakeDamage": false,
          "NeedOxygen": false,
          "Collide": true,
          "UseGravity": false,
          "MobsAttack": false,
          "CreativeInventory": true,
          "InstantBreak": true,
          "BreakUnbreakable": true,
          "HotbarSlots": 12,
          "HotbarRows": 2
        }
      }
    `;
    const creative = parseLooseJson(creativeJson) as GameMode;
    const vCreat = validateGameMode(creative);
    expect(vCreat.valid).toBe(true);
    expect(creative.Rules.TakeDamage).toBe(false);
    expect(creative.Rules.CreativeInventory).toBe(true);
    expect(creative.Rules.HotbarSlots).toBe(12);
    expect(creative.Rules.HotbarRows).toBe(2);

    // Custom Explorer Mode (ID 3-31)
    const explorerJson = `
      {
        "Id": 3,
        "Key": "explorer",
        "Name": "Explorer Mode",
        "Base": "survival",
        "Tag": "EXP",
        "TagColor": "#FFB830",
        "Rules": {
          "FreeFlashlight": true,
          "FullRadar": true,
          "MobsAttack": false,
          "HotbarSlots": 15,
          "HotbarRows": 1
        }
      }
    `;
    const explorer = parseLooseJson(explorerJson) as GameMode;
    const vExp = validateGameMode(explorer);
    expect(vExp.valid).toBe(true);
    expect(explorer.Tag).toBe('EXP');
    expect(explorer.TagColor).toBe('#FFB830');
    expect(explorer.Rules.FreeFlashlight).toBe(true);
    expect(explorer.Rules.FullRadar).toBe(true);

    // Invalid Game Mode (Id out of range 0-31 or invalid color hex)
    const invalidMode = {
      Id: 35,
      Key: 'invalid',
      Name: 'Invalid Mode',
      Tag: 'TOOLONG',
      TagColor: 'red',
      Rules: { HotbarSlots: 25 },
    };
    const vInv = validateGameMode(invalidMode);
    expect(vInv.valid).toBe(false);
    expect(vInv.errors.some((e) => e.includes('Id must be an integer between 0 and 31'))).toBe(true);
    expect(vInv.errors.some((e) => e.includes('Tag must be a string up to 3 characters'))).toBe(true);
    expect(vInv.errors.some((e) => e.includes('TagColor must be a 6-digit hex color string'))).toBe(true);
    expect(vInv.errors.some((e) => e.includes('Rules.HotbarSlots must be an integer between 1 and 20'))).toBe(true);
  });

  it('Test 5: Round-trip serialization preserves custom fields and starting inventory entries', () => {
    const source = createSyntheticGameSet();
    const originalParams = source.readJson<PlayerSpawnParameters>('Player/spawn_parameters.json');

    // Enrich with modder custom parameters
    const customizedParams: PlayerSpawnParameters = {
      ...originalParams,
      GiveItemsOnStart: [
        ...originalParams.GiveItemsOnStart,
        {
          ID: 'laser_rifle_prototype',
          Count: 1,
          PutIn: 'hand',
          SlotId: 1,
          CustomSkin: 'carbon_fiber',
          CustomBatteryLevel: 100,
        },
      ],
      SpawnSettings: {
        ...originalParams.SpawnSettings,
        CustomRespawnDelaySeconds: 5,
        CustomSpawnPodModel: 'models/pod_heavy.obj',
      },
      ModMetaNotice: 'Created by Spacebox Studio Test Suite',
    };

    // Serialize and write to virtual file system
    source.writeJson('Player/spawn_parameters.json', customizedParams);

    // Re-read and verify complete data fidelity
    const reloaded = source.readJson<PlayerSpawnParameters>('Player/spawn_parameters.json');
    expect(reloaded.GiveItemsOnStart).toHaveLength(3);
    expect(reloaded.GiveItemsOnStart[2]!.ID).toBe('laser_rifle_prototype');
    expect(reloaded.GiveItemsOnStart[2]!['CustomSkin']).toBe('carbon_fiber');
    expect(reloaded.GiveItemsOnStart[2]!['CustomBatteryLevel']).toBe(100);
    expect(reloaded.SpawnSettings['CustomRespawnDelaySeconds']).toBe(5);
    expect(reloaded.SpawnSettings['CustomSpawnPodModel']).toBe('models/pod_heavy.obj');
    expect(reloaded['ModMetaNotice']).toBe('Created by Spacebox Studio Test Suite');

    // Schema validation still passes on the preserved structure
    const check = validatePlayerSpawnParams(reloaded);
    expect(check.valid).toBe(true);
  });
});
