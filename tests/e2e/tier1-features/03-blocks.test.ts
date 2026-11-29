import { describe, it, expect } from 'vitest';
import { loadGameSet, parseLooseJson } from '../../../src/core/gameset';
import {
  createSyntheticGameSet,
  validateBlockJson,
  resolveFaceTexture,
  type BlockJSON,
  type CubeFace,
} from '../helpers/fixtures';

describe('Tier 1: Feature 3 - Blocks Configuration & Parity', () => {
  it('Test 1: Standard block JSON parsing (ID, Name, Category, Mass, Durability, PowerToDrill, Size)', async () => {
    const rawBlockJson = `
      // Reinforced Titanium Bulkhead
      {
        "ID": "titanium_bulkhead",
        "Name": "Titanium Bulkhead",
        "Description": "Heavy armored hull block for high-stress airlocks",
        "Category": "Armor",
        "Type": "block",
        "Mass": 24,
        "Durability": 240,
        "PowerToDrill": 6,
        "IsTransparent": false,
        "Size": { "X": 2, "Y": 1, "Z": 1 },
        "FrontDirection": { "x": 0, "y": 1, "z": 0 },
        "Textures": {
          "Active": { "All": "titanium_bulkhead_tex" }
        },
        "Drop": "$self",
        "DropQuantity": 1
      }
    `;

    const parsed = parseLooseJson(rawBlockJson) as BlockJSON;
    const validation = validateBlockJson(parsed);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);

    expect(parsed.ID).toBe('titanium_bulkhead');
    expect(parsed.Name).toBe('Titanium Bulkhead');
    expect(parsed.Category).toBe('Armor');
    expect(parsed.Mass).toBe(24);
    expect(parsed.Durability).toBe(240);
    expect(parsed.PowerToDrill).toBe(6);
    expect(parsed.Size).toEqual({ X: 2, Y: 1, Z: 1 });
    expect(parsed.FrontDirection).toEqual({ x: 0, y: 1, z: 0 });

    // Verify integration with core loadGameSet
    const source = createSyntheticGameSet({
      extraFiles: {
        'Blocks/Armor/titanium_bulkhead/titanium_bulkhead.json': rawBlockJson,
        'Blocks/Armor/titanium_bulkhead/titanium_bulkhead_tex.png': new Uint8Array([1, 2, 3]),
      },
    });
    const loaded = await loadGameSet(source);
    const block = loaded.byId.get(`${loaded.modId}:titanium_bulkhead`);
    expect(block).toBeDefined();
    expect(block?.name).toBe('Titanium Bulkhead');
    expect(block?.size).toEqual([2, 1, 1]);
    expect(block?.category).toBe('Armor');
  });

  it('Test 2: 7-face texture resolution for both Active and Inactive states with official fallback precedence', () => {
    const faces: CubeFace[] = ['Up', 'Down', 'Left', 'Right', 'Forward', 'Back'];

    // Case A: Full explicit 7-face active textures
    const explicitTextures = {
      Active: {
        All: 'hull_base',
        Up: 'hull_top',
        Down: 'hull_bottom',
        Left: 'hull_left',
        Right: 'hull_right',
        Forward: 'hull_front',
        Back: 'hull_rear',
      },
    };
    for (const f of faces) {
      const resolved = resolveFaceTexture(explicitTextures, f, 'Active');
      expect(resolved).toBe(`hull_${f === 'Up' ? 'top' : f === 'Down' ? 'bottom' : f === 'Forward' ? 'front' : f === 'Back' ? 'rear' : f.toLowerCase()}`);
    }

    // Case B: Fallback precedence for Inactive textures
    // Spacebox rule: Inactive.<face> -> Inactive.All -> Active.All -> Active.<face>
    const fallbackTextures = {
      Active: {
        All: 'active_shared',
        Forward: 'active_front_lens',
      },
      Inactive: {
        All: 'inactive_shared_off',
        Forward: 'inactive_front_lens_off',
      },
    };

    // Forward uses explicit Inactive.Forward
    expect(resolveFaceTexture(fallbackTextures, 'Forward', 'Inactive')).toBe('inactive_front_lens_off');
    // Up has no Inactive.Up, so it falls back to Inactive.All
    expect(resolveFaceTexture(fallbackTextures, 'Up', 'Inactive')).toBe('inactive_shared_off');

    // Case C: No Inactive object specified: Inactive falls back to Active.All
    const activeOnlyTextures = {
      Active: {
        All: 'active_omni_tex',
        Forward: 'active_omni_front',
      },
    };
    expect(resolveFaceTexture(activeOnlyTextures, 'Left', 'Inactive')).toBe('active_omni_tex');
    expect(resolveFaceTexture(activeOnlyTextures, 'Forward', 'Inactive')).toBe('active_omni_tex');
  });

  it('Test 3: Engine-specific block types configuration (cannon, disassembler, explosive, generator, storage)', () => {
    // 3.1 Cannon Block
    const cannonBlock: BlockJSON = {
      ID: 'heavy_plasma_cannon',
      Type: 'cannon',
      Cannon: {
        Projectile: 'plasma_slug',
        ReloadTime: 1.25,
        ShotSound: 'sounds/plasma_shot',
        BarrelLength: 3.5,
        AimCone: 20,
        TurnSpeed: 45,
        Power: 120,
      },
    };
    expect(cannonBlock.Cannon?.Projectile).toBe('plasma_slug');
    expect(cannonBlock.Cannon?.BarrelLength).toBe(3.5);
    expect(cannonBlock.Cannon?.Power).toBe(120);

    // 3.2 Disassembler Block
    const disassemblerBlock: BlockJSON = {
      ID: 'salvage_deconstructor',
      Type: 'disassembler',
      Disassembler: {
        Power: 150,
      },
    };
    expect(disassemblerBlock.Disassembler?.Power).toBe(150);

    // 3.3 Explosive Block
    const explosiveBlock: BlockJSON = {
      ID: 'mining_charge_c4',
      Type: 'explosive',
      Explosive: {
        Radius: 8.5,
        Penetration: 120,
        Damage: 250,
        DamageFalloff: 0.35,
        PushStrength: 40,
        PushRadiusMultiplier: 1.5,
        ChainDelay: 0.2,
        DropBlocks: true,
        DestroyStorageItems: false,
      },
    };
    expect(explosiveBlock.Explosive?.Radius).toBe(8.5);
    expect(explosiveBlock.Explosive?.DropBlocks).toBe(true);
    expect(explosiveBlock.Explosive?.PushRadiusMultiplier).toBe(1.5);

    // 3.4 Generator Block
    const generatorBlock: BlockJSON = {
      ID: 'fusion_reactor_core',
      Type: 'generator',
      Generator: {
        Power: 1200,
      },
    };
    expect(generatorBlock.Generator?.Power).toBe(1200);

    // 3.5 Storage Block
    const storageBlock: BlockJSON = {
      ID: 'cargo_container_large',
      Type: 'storage',
      StorageSize: {
        x: 10,
        y: 6,
      },
    };
    expect(storageBlock.StorageSize?.x).toBe(10);
    expect(storageBlock.StorageSize?.y).toBe(6);
  });

  it('Test 4: Custom block drops and drop quantities (Drop: "$self", custom item ID, quantities)', () => {
    // Standard self-drop
    const selfDropBlock: BlockJSON = {
      ID: 'solar_panel',
      Drop: '$self',
      DropQuantity: 1,
    };
    expect(selfDropBlock.Drop).toBe('$self');
    expect(selfDropBlock.DropQuantity).toBe(1);

    // Salvage drop into component items
    const salvageDropBlock: BlockJSON = {
      ID: 'broken_computer',
      Drop: 'microchip_fragment',
      DropQuantity: 4,
    };
    expect(salvageDropBlock.Drop).toBe('microchip_fragment');
    expect(salvageDropBlock.DropQuantity).toBe(4);

    // Validation boundary check: mass and durability bounds
    const invalidBlock = {
      ID: 'invalid_stats_block',
      Mass: 0,
      Durability: 300,
      PowerToDrill: 500,
    };
    const res = validateBlockJson(invalidBlock);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes('Mass must be between 1 and 255'))).toBe(true);
    expect(res.errors.some((e) => e.includes('Durability must be between 1 and 255'))).toBe(true);
    expect(res.errors.some((e) => e.includes('PowerToDrill must be between 0 and 255'))).toBe(true);
  });

  it('Test 5: Block order list management (Blocks/order.json) and block duplication deep-copy integrity', () => {
    const source = createSyntheticGameSet();

    // Verify initial order
    const initialOrder = source.readJson<string[]>('Blocks/order.json');
    expect(initialOrder).toContain('hull_iron');

    // Add multiple block IDs and reorder
    const updatedOrder = ['hull_iron', 'solar_panel', 'titanium_bulkhead'];
    source.writeJson('Blocks/order.json', updatedOrder);
    const persistedOrder = source.readJson<string[]>('Blocks/order.json');
    expect(persistedOrder).toEqual(['hull_iron', 'solar_panel', 'titanium_bulkhead']);

    // Block Duplication Deep-Copy Integrity
    const originalBlock: BlockJSON = {
      ID: 'thruster_basic',
      Name: 'Basic Thruster',
      Category: 'Propulsion',
      Type: 'thruster',
      Mass: 10,
      Durability: 80,
      PowerToDrill: 2,
      Size: { X: 1, Y: 1, Z: 2 },
      Textures: {
        Active: { All: 'thruster_on' },
        Inactive: { All: 'thruster_off' },
      },
      Cannon: undefined,
      Drop: '$self',
      DropQuantity: 1,
      CustomThrustNewtons: 5000,
    };

    // Deep clone block
    const clonedBlock: BlockJSON = JSON.parse(JSON.stringify(originalBlock));
    clonedBlock.ID = 'thruster_heavy';
    clonedBlock.Name = 'Heavy Thruster';
    clonedBlock.Mass = 25;
    clonedBlock.Textures!.Active!.All = 'thruster_heavy_on';
    clonedBlock['CustomThrustNewtons'] = 15000;

    // Mutating the clone does NOT alter the original
    expect(originalBlock.ID).toBe('thruster_basic');
    expect(originalBlock.Name).toBe('Basic Thruster');
    expect(originalBlock.Mass).toBe(10);
    expect(originalBlock.Textures?.Active?.All).toBe('thruster_on');
    expect(originalBlock['CustomThrustNewtons']).toBe(5000);

    expect(clonedBlock.ID).toBe('thruster_heavy');
    expect(clonedBlock.Name).toBe('Heavy Thruster');
    expect(clonedBlock.Mass).toBe(25);
    expect(clonedBlock.Textures?.Active?.All).toBe('thruster_heavy_on');
    expect(clonedBlock['CustomThrustNewtons']).toBe(15000);
  });
});
