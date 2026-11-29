import { describe, it, expect } from 'vitest';
import { parseLooseJson } from '../../../src/core/gameset';
import {
  createSyntheticGameSet,
  validateItemJson,
  type ItemJSON,
  type EquipmentSlot,
} from '../helpers/fixtures';

describe('Tier 1: Feature 4 - Items Catalog & All 8 Item Types', () => {
  it('Test 1: Plain material item schema (ID, Name, Category, MaxStack, ModelDepth, GlowColor)', () => {
    const rawItemJson = `
      // Advanced Composite Material
      {
        "ID": "carbon_nanotubes",
        "Name": "Carbon Nanotubes",
        "Description": "Super-strong carbon weave used in high-tier hull plating",
        "Category": "Materials",
        "Type": "item",
        "Sprite": "carbon_nanotubes",
        "MaxStack": 128,
        "ModelDepth": 0.75,
        "GlowColor": { "r": 0, "g": 220, "b": 180 }
      }
    `;

    const parsed = parseLooseJson(rawItemJson) as ItemJSON;
    const validation = validateItemJson(parsed);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);

    expect(parsed.ID).toBe('carbon_nanotubes');
    expect(parsed.Name).toBe('Carbon Nanotubes');
    expect(parsed.Type).toBe('item');
    expect(parsed.Category).toBe('Materials');
    expect(parsed.MaxStack).toBe(128);
    expect(parsed.ModelDepth).toBe(0.75);
    expect(parsed.GlowColor).toEqual({ r: 0, g: 220, b: 180 });

    // Boundary check: MaxStack must be between 1 and 255
    const invalidStack = {
      ID: 'bad_stack',
      Name: 'Bad Stack Item',
      Type: 'item',
      MaxStack: 500,
    };
    const vBad = validateItemJson(invalidStack);
    expect(vBad.valid).toBe(false);
    expect(vBad.errors.some((e) => e.includes('MaxStack must be between 1 and 255'))).toBe(true);
  });

  it('Test 2: Weapon item type (Projectile, ReloadTime, PowerUsage, Ammo, Spread, Recoil, ShotSound)', () => {
    const rawWeaponJson = `
      {
        "ID": "heavy_plasma_rifle",
        "Name": "Heavy Plasma Rifle",
        "Category": "Weapons",
        "Type": "weapon",
        "Projectile": "plasma_bolt_heavy",
        "ReloadTime": 0.35,
        "PowerUsage": 25,
        "Ammo": "plasma_cell",
        "Spread": 5,
        "Recoil": 14,
        "AnimationPushback": 8,
        "AnimationSpeed": 1.2,
        "ShotSound": "sounds/weapons/plasma_heavy"
      }
    `;

    const parsed = parseLooseJson(rawWeaponJson) as ItemJSON;
    const validation = validateItemJson(parsed);
    expect(validation.valid).toBe(true);
    expect(parsed.Type).toBe('weapon');
    expect(parsed.Projectile).toBe('plasma_bolt_heavy');
    expect(parsed.ReloadTime).toBe(0.35);
    expect(parsed.PowerUsage).toBe(25);
    expect(parsed.Ammo).toBe('plasma_cell');
    expect(parsed.Spread).toBe(5);
    expect(parsed.Recoil).toBe(14);
    expect(parsed.ShotSound).toBe('sounds/weapons/plasma_heavy');

    // Spacebox rule: Weapon ReloadTime cannot be less than 0.05s
    const invalidWeapon = {
      ID: 'hyper_laser',
      Name: 'Hyper Laser',
      Type: 'weapon',
      ReloadTime: 0.01,
    };
    const vWeapon = validateItemJson(invalidWeapon);
    expect(vWeapon.valid).toBe(false);
    expect(vWeapon.errors.some((e) => e.includes('Weapon ReloadTime must be >= 0.05'))).toBe(true);
  });

  it('Test 3: Drill item type (Tier, PowerUsage, Range, Damage, DrillColor, Sound)', () => {
    const rawDrillJson = `
      {
        "ID": "diamond_drill",
        "Name": "Diamond Tipped Rotary Drill",
        "Category": "Tools",
        "Type": "drill",
        "Tier": 4,
        "PowerUsage": 8,
        "Range": 7.5,
        "Damage": 3.0,
        "DrillColor": { "r": 120, "g": 240, "b": 255 },
        "Sound": "sounds/drills/diamond_spin"
      }
    `;

    const parsed = parseLooseJson(rawDrillJson) as ItemJSON;
    const validation = validateItemJson(parsed);
    expect(validation.valid).toBe(true);
    expect(parsed.Tier).toBe(4);
    expect(parsed.PowerUsage).toBe(8);
    expect(parsed.Range).toBe(7.5);
    expect(parsed.Damage).toBe(3.0);
    expect(parsed.DrillColor).toEqual({ r: 120, g: 240, b: 255 });
    expect(parsed.Sound).toBe('sounds/drills/diamond_spin');

    // Boundary check: Drill Tier out of range 0-255
    const invalidDrill = {
      ID: 'god_drill',
      Name: 'God Drill',
      Type: 'drill',
      Tier: 300,
    };
    const vDrill = validateItemJson(invalidDrill);
    expect(vDrill.valid).toBe(false);
    expect(vDrill.errors.some((e) => e.includes('Drill Tier must be between 0 and 255'))).toBe(true);
  });

  it('Test 4: Consumable item type (HealAmount, PowerAmount, OxygenAmount, UseCooldown, Sound)', () => {
    const rawConsumableJson = `
      // Emergency Multi-Stim Injector
      {
        "ID": "emergency_stim",
        "Name": "Emergency Multi-Stim",
        "Category": "Consumables",
        "Type": "consumable",
        "HealAmount": 45,
        "PowerAmount": 30,
        "OxygenAmount": 60,
        "UseCooldown": 3.0,
        "Sound": "sounds/consumables/stim_inject"
      }
    `;

    const parsed = parseLooseJson(rawConsumableJson) as ItemJSON;
    const validation = validateItemJson(parsed);
    expect(validation.valid).toBe(true);
    expect(parsed.HealAmount).toBe(45);
    expect(parsed.PowerAmount).toBe(30);
    expect(parsed.OxygenAmount).toBe(60);
    expect(parsed.UseCooldown).toBe(3.0);
    expect(parsed.Sound).toBe('sounds/consumables/stim_inject');
  });

  it('Test 5: Equipment, mob spawner, repair tool, and picture item types schema validation', () => {
    // 5.1 Equipment item (validating all valid slots and attachments)
    const validSlots: EquipmentSlot[] = [
      'Helmet', 'Shoulders', 'Chest', 'Arms', 'Legs', 'Boots', 'PowerGenerator', 'Flashlight', 'Scanner'
    ];
    for (const slot of validSlots) {
      const equipItem: ItemJSON = {
        ID: `suit_${slot.toLowerCase()}`,
        Name: `EVA ${slot}`,
        Type: 'equipment',
        Slot: slot,
        Health: 40,
        Power: 20,
        ExplosionProtection: 25,
        ArmorModel: 'models/suits/eva_suit.obj',
        ArmorTexture: 'textures/suits/eva_suit.png',
        Flashlight: slot === 'Helmet' ? { Intensity: 1.5, Range: 25, InnerAngle: 10, OuterAngle: 40 } : undefined,
        Radar: slot === 'Scanner' ? { Range: 300, ShowMass: true } : undefined,
      };
      const vEquip = validateItemJson(equipItem);
      expect(vEquip.valid).toBe(true);
    }

    // Invalid equipment slot rejected
    const badEquip = {
      ID: 'belt_slot',
      Name: 'Utility Belt',
      Type: 'equipment',
      Slot: 'WaistBelt',
    };
    const vBadEquip = validateItemJson(badEquip);
    expect(vBadEquip.valid).toBe(false);
    expect(vBadEquip.errors.some((e) => e.includes('Equipment Slot must be one of'))).toBe(true);

    // 5.2 Mob spawner item
    const mobSpawnerItem: ItemJSON = {
      ID: 'spawner_parasite',
      Name: 'Parasite Incubator',
      Type: 'mob_spawner',
      Mob: 'parasite_crawler',
      UseCooldown: 2.5,
    };
    expect(validateItemJson(mobSpawnerItem).valid).toBe(true);

    // 5.3 Repair tool item
    const repairToolItem: ItemJSON = {
      ID: 'welder_tool',
      Name: 'Plasma Welder',
      Type: 'repair_tool',
      RepairTime: 0.8,
      PowerPerSecond: 15,
      Range: 6,
    };
    expect(validateItemJson(repairToolItem).valid).toBe(true);

    // 5.4 Picture item with Width & Height dimensions (1-4)
    const pictureItem: ItemJSON = {
      ID: 'nebula_painting',
      Name: 'Orion Nebula Canvas',
      Type: 'picture',
      Picture: 'textures/pictures/orion.png',
      Width: 3,
      Height: 2,
    };
    expect(validateItemJson(pictureItem).valid).toBe(true);

    // Picture width > 4 rejected
    const badPicture = {
      ID: 'huge_billboard',
      Name: 'Huge Billboard',
      Type: 'picture',
      Width: 8,
      Height: 2,
    };
    const vPic = validateItemJson(badPicture);
    expect(vPic.valid).toBe(false);
    expect(vPic.errors.some((e) => e.includes('Picture Width must be between 1 and 4'))).toBe(true);
  });

  it('Test 6: Order list management (Items/order.json) and item duplication deep-copy integrity', () => {
    const source = createSyntheticGameSet();

    const order = source.readJson<string[]>('Items/order.json');
    expect(order).toContain('iron_plate');

    // Add and reorder item list
    const updatedOrder = ['iron_plate', 'carbon_nanotubes', 'diamond_drill'];
    source.writeJson('Items/order.json', updatedOrder);
    expect(source.readJson<string[]>('Items/order.json')).toEqual(updatedOrder);

    // Item Duplication Integrity
    const originalItem: ItemJSON = {
      ID: 'blaster_pistol',
      Name: 'Blaster Pistol',
      Type: 'weapon',
      Category: 'Weapons',
      Projectile: 'laser_bolt',
      ReloadTime: 0.2,
      PowerUsage: 5,
      CustomAffix: 'overcharged',
    };

    const duplicate: ItemJSON = JSON.parse(JSON.stringify(originalItem));
    duplicate.ID = 'blaster_carbine';
    duplicate.Name = 'Blaster Carbine';
    duplicate.ReloadTime = 0.15;
    duplicate['CustomAffix'] = 'rapid_fire';

    expect(originalItem.ID).toBe('blaster_pistol');
    expect(originalItem.ReloadTime).toBe(0.2);
    expect(originalItem['CustomAffix']).toBe('overcharged');

    expect(duplicate.ID).toBe('blaster_carbine');
    expect(duplicate.ReloadTime).toBe(0.15);
    expect(duplicate['CustomAffix']).toBe('rapid_fire');
  });
});
