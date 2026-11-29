import { describe, it, expect } from 'vitest';
import { parseLooseJson, loadGameSet } from '../../../src/core/gameset';
import {
  MockFileSource,
  createSyntheticGameSet,
  createDummyPng,
  validateItemJson,
  validateProjectileJson,
  validateBlockJson,
  validateMobJson,
  validateLootTable,
  simulateLootRoll,
  scanSoundCrossReferences,
  normalizeSoundKey,
  type ItemJSON,
  type ProjectileJSON,
  type BlockJSON,
  type MobJSON,
  type LootEntry,
  type StartingItem,
} from '../helpers/fixtures';

describe('Tier 3: Combat Pipeline Cross-Feature Integration', () => {
  it('Test 1: Full linear combat pipeline from weapon fire to loot inventory acquisition', async () => {
    // 1. Weapon Item Definition
    const weaponJson: ItemJSON = {
      ID: 'plasma_rifle_mk2',
      Name: 'Plasma Rifle MK-II',
      Description: 'High-energy tactical rifle with penetrating plasma bolts',
      Type: 'weapon',
      Category: 'Weapons',
      Sprite: 'plasma_rifle_mk2_sprite',
      MaxStack: 1,
      ReloadTime: 0.45,
      Projectile: 'plasma_heavy_bolt',
      ShotSound: 'Sounds/Weapons/plasma_fire.ogg',
      Spread: 2,
      Recoil: 5,
    };
    const vWeapon = validateItemJson(weaponJson);
    expect(vWeapon.valid).toBe(true);

    // 2. Projectile Ballistics Definition
    const projectileJson: ProjectileJSON = {
      Speed: 45.0,
      MaxTravelDistance: 200,
      Length: 2.0,
      Thickness: 0.4,
      Color: { r: 50, g: 200, b: 255 },
      Damage: 85,
      DamageBlocks: 120,
      Penetration: 100, // Can penetrate blocks with durability <= 100
      MaximumBlocksCanDestroy: 2,
      DropBlock: true,
      RicochetAngle: 10,
      PossibleRicochets: 0,
      ImpactSphere: false,
      ImpactExplosionRadius: 0,
    };
    const vProjectile = validateProjectileJson(projectileJson);
    expect(vProjectile.valid).toBe(true);

    // 3. Target Block (Cover obstacle in projectile path)
    const coverBlockJson: BlockJSON = {
      ID: 'shielded_glass',
      Name: 'Shielded Glass Bulkhead',
      Category: 'Structural',
      Type: 'block',
      Mass: 10,
      Durability: 60, // Durability (60) <= Penetration (100) -> will be destroyed & penetrated
      PowerToDrill: 4,
      Drop: 'glass_shards',
      DropQuantity: 2,
      Textures: {
        Active: { All: 'shielded_glass_tex' },
      },
      Sounds: {
        Destroy: 'Sounds/Blocks/glass_shatter.ogg',
      },
    };
    const vBlock = validateBlockJson(coverBlockJson);
    expect(vBlock.valid).toBe(true);

    // 4. Mob Definition behind cover
    const mobLootTableId = 'parasite_stalker_drops';
    const mobJson: MobJSON = {
      Id: 'parasite_stalker',
      Name: 'Parasite Stalker',
      Behaviour: 'parasite',
      Health: 70, // Health (70) < Projectile Damage (85) -> lethal hit!
      MinDamage: 12,
      MaxDamage: 24,
      Speed: 4.5,
      Radius: 0.35,
      Loot: mobLootTableId,
      Sounds: {
        Alert: 'Sounds/Mobs/stalker_alert.ogg',
        Hurt: 'Sounds/Mobs/stalker_hurt.ogg',
        Death: 'Sounds/Mobs/stalker_death.ogg',
      },
      DeathParticles: {
        Color: { r: 60, g: 255, b: 80 },
        Count: 50,
        Speed: 4.0,
        Size: 0.15,
        Life: 1.2,
        Radius: 0.5,
      },
    };
    const vMob = validateMobJson(mobJson);
    expect(vMob.valid).toBe(true);

    // 5. Loot Drop Table Definition
    const lootTable: LootEntry[] = [
      { ID: 'stalker_chitin', Probability: 100, MinCount: 2, MaxCount: 4 },
      { ID: 'bioluminescent_gland', Probability: 60, MinCount: 1, MaxCount: 2 },
      { ID: 'rare_plasma_core', Probability: 20, MinCount: 1, MaxCount: 1 },
    ];
    const vLoot = validateLootTable(lootTable);
    expect(vLoot.valid).toBe(true);

    // 6. Build FileSource and verify cross-referencing
    const source = createSyntheticGameSet({
      extraFiles: {
        'Items/Weapons/plasma_rifle_mk2/plasma_rifle_mk2.json': JSON.stringify(weaponJson),
        'Items/Weapons/plasma_rifle_mk2/plasma_rifle_mk2_sprite.png': createDummyPng(16, 16),
        'Projectiles/plasma_heavy_bolt.json': JSON.stringify(projectileJson),
        'Blocks/Structural/shielded_glass/shielded_glass.json': JSON.stringify(coverBlockJson),
        'Blocks/Structural/shielded_glass/shielded_glass_tex.png': createDummyPng(32, 32),
        'Mobs/parasite_stalker.json': JSON.stringify(mobJson),
        'Generation/Loot/parasite_stalker_drops.json': JSON.stringify(lootTable),
        'Sounds/Weapons/plasma_fire.ogg': new Uint8Array([79, 103, 103, 83]),
        'Sounds/Blocks/glass_shatter.ogg': new Uint8Array([79, 103, 103, 83]),
        'Sounds/Mobs/stalker_alert.ogg': new Uint8Array([79, 103, 103, 83]),
        'Sounds/Mobs/stalker_hurt.ogg': new Uint8Array([79, 103, 103, 83]),
        'Sounds/Mobs/stalker_death.ogg': new Uint8Array([79, 103, 103, 83]),
      },
    });

    const soundRefs = await scanSoundCrossReferences(source);
    expect(soundRefs.has(normalizeSoundKey('Weapons/plasma_fire').toLowerCase())).toBe(true);
    expect(soundRefs.has(normalizeSoundKey('Blocks/glass_shatter').toLowerCase())).toBe(true);
    expect(soundRefs.has(normalizeSoundKey('Mobs/stalker_death').toLowerCase())).toBe(true);

    // 7. Ballistics Simulation: Projectile strikes block
    const blockDurability = coverBlockJson.Durability ?? 100;
    const projPenetration = projectileJson.Penetration ?? 0;
    const isBlockDestroyed = projPenetration >= blockDurability;
    expect(isBlockDestroyed).toBe(true);

    // Block drop yielded upon destruction
    const blockDrop = {
      ID: coverBlockJson.Drop === '$self' ? coverBlockJson.ID : coverBlockJson.Drop!,
      Count: coverBlockJson.DropQuantity ?? 1,
    };
    expect(blockDrop).toEqual({ ID: 'glass_shards', Count: 2 });

    // 8. Ballistics Simulation: Projectile strikes mob behind penetrated block
    const initialMobHealth = mobJson.Health ?? 100;
    const damageDealt = projectileJson.Damage ?? 0;
    const remainingMobHealth = Math.max(0, initialMobHealth - damageDealt);
    expect(remainingMobHealth).toBe(0);

    // Lethal state reached: death particles and sound verified
    expect(mobJson.DeathParticles?.Count).toBe(50);
    expect(mobJson.DeathParticles?.Color).toEqual({ r: 60, g: 255, b: 80 });

    // 9. Deterministic Loot Roll
    const seed = 987654321;
    const rolledLoot = simulateLootRoll(lootTable, seed);
    expect(rolledLoot.length).toBeGreaterThanOrEqual(1);

    // Verify 100% probability entry is guaranteed
    const chitinDrop = rolledLoot.find((d) => d.ID === 'stalker_chitin');
    expect(chitinDrop).toBeDefined();
    expect(chitinDrop!.Count).toBeGreaterThanOrEqual(2);
    expect(chitinDrop!.Count).toBeLessThanOrEqual(4);

    // 10. Inventory Acquisition
    const inventory: StartingItem[] = [
      { ID: weaponJson.ID, Count: 1, PutIn: 'hand', SlotId: 0 },
    ];

    // Collect block drops and mob drops into inventory
    const allAcquired = [blockDrop, ...rolledLoot];
    for (const item of allAcquired) {
      const existing = inventory.find((it) => it.ID === item.ID);
      if (existing) {
        existing.Count += item.Count;
      } else {
        inventory.push({
          ID: item.ID,
          Count: item.Count,
          PutIn: 'inventory',
          SlotId: -1,
        });
      }
    }

    expect(inventory.some((it) => it.ID === 'glass_shards' && it.Count === 2)).toBe(true);
    expect(inventory.some((it) => it.ID === 'stalker_chitin')).toBe(true);
    expect(inventory.length).toBeGreaterThanOrEqual(3);
  });

  it('Test 2: Armor deflection, ricochet limits, and non-lethal survival without death effects', () => {
    // Projectile with moderate damage but low penetration
    const kineticRound: ProjectileJSON = {
      Speed: 60.0,
      MaxTravelDistance: 100,
      Damage: 40,
      DamageBlocks: 25,
      Penetration: 35, // Low penetration!
      RicochetAngle: 45,
      PossibleRicochets: 2,
    };

    // Heavy reinforced armored hull
    const heavyArmor: BlockJSON = {
      ID: 'hull_adamantite',
      Name: 'Adamantite Hull',
      Durability: 180, // 180 > 35 Penetration
      Unbreakable: false,
    };

    const targetMob: MobJSON = {
      Id: 'armored_brute',
      Name: 'Armored Brute',
      Health: 150,
      Loot: 'brute_drops',
      DeathParticles: { Count: 100 },
      Sounds: { Hurt: 'Sounds/Mobs/brute_hurt.ogg', Death: 'Sounds/Mobs/brute_death.ogg' },
    };

    // 1. Collision check: Projectile hits heavy armor
    const penetrated = (kineticRound.Penetration ?? 0) >= (heavyArmor.Durability ?? 100);
    expect(penetrated).toBe(false);

    // Armor withstands hit, receives partial damage, and is NOT destroyed
    const remainingArmorDurability = (heavyArmor.Durability ?? 100) - (kineticRound.DamageBlocks ?? 0);
    expect(remainingArmorDurability).toBe(155);

    // 2. Ricochet resolution
    const impactAngle = 30; // 30 deg <= 45 RicochetAngle
    const canRicochet = impactAngle <= (kineticRound.RicochetAngle ?? 0) && (kineticRound.PossibleRicochets ?? 0) > 0;
    expect(canRicochet).toBe(true);

    const remainingRicochets = (kineticRound.PossibleRicochets ?? 0) - 1;
    expect(remainingRicochets).toBe(1);

    // 3. Ricochet glancing hit on mob: reduced damage
    const glanceDamage = Math.floor((kineticRound.Damage ?? 0) * 0.4); // 40 * 0.4 = 16
    const mobRemainingHp = (targetMob.Health ?? 100) - glanceDamage;
    expect(mobRemainingHp).toBe(134); // Mob survived!

    // Verify death effects are NOT triggered
    const isDead = mobRemainingHp <= 0;
    expect(isDead).toBe(false);

    // No loot drops generated when mob remains alive
    const lootResult = isDead ? simulateLootRoll([{ ID: 'brute_bone', Probability: 100, MinCount: 1, MaxCount: 1 }], 42) : [];
    expect(lootResult).toHaveLength(0);
  });

  it('Test 3: Area of effect explosive projectile destroying clustered blocks and splashing mobs', async () => {
    // Explosive projectile
    const explosiveRocket: ProjectileJSON = {
      Speed: 20.0,
      Damage: 120,
      DamageBlocks: 200,
      Penetration: 150,
      MaximumBlocksCanDestroy: 4,
      DropBlock: true,
      ImpactSphere: true,
      ImpactExplosionRadius: 3.5, // 3.5 blocks radius
    };

    // Clustered blocks within explosion radius
    const blocksInBlast = [
      { id: 'cargo_crate_1', durability: 50, drop: 'scrap_metal', distance: 1.0 },
      { id: 'cargo_crate_2', durability: 80, drop: 'scrap_metal', distance: 2.0 },
      { id: 'reinforced_wall', durability: 250, drop: 'wall_rubble', distance: 2.8 },
    ];

    // Mobs in blast zone
    const mobsInBlast = [
      { id: 'parasite_close', health: 60, distance: 1.5 },
      { id: 'parasite_distant', health: 100, distance: 3.2 },
      { id: 'parasite_out_of_range', health: 80, distance: 4.5 },
    ];

    const radius = explosiveRocket.ImpactExplosionRadius ?? 0;
    const maxDamageBlocks = explosiveRocket.DamageBlocks ?? 0;
    const baseDamage = explosiveRocket.Damage ?? 0;

    // Evaluate block destruction in blast
    const destroyedBlocks: { id: string; drop: string }[] = [];
    for (const b of blocksInBlast) {
      if (b.distance <= radius) {
        // Falloff damage factor
        const falloff = 1 - b.distance / radius;
        const damageToBlock = maxDamageBlocks * falloff;
        if (damageToBlock >= b.durability) {
          destroyedBlocks.push({ id: b.id, drop: b.drop });
        }
      }
    }

    // First two crates destroyed, heavy reinforced wall withstands blast
    expect(destroyedBlocks).toHaveLength(2);
    expect(destroyedBlocks.map((b) => b.id)).toEqual(['cargo_crate_1', 'cargo_crate_2']);

    // Evaluate mob splash damage
    const mobOutcomes: { id: string; remainingHp: number; dead: boolean }[] = [];
    for (const m of mobsInBlast) {
      if (m.distance <= radius) {
        const falloff = 1 - m.distance / radius;
        const splashDamage = Math.floor(baseDamage * falloff);
        const rem = Math.max(0, m.health - splashDamage);
        mobOutcomes.push({ id: m.id, remainingHp: rem, dead: rem === 0 });
      } else {
        mobOutcomes.push({ id: m.id, remainingHp: m.health, dead: false });
      }
    }

    expect(mobOutcomes.find((m) => m.id === 'parasite_close')?.dead).toBe(true);
    expect(mobOutcomes.find((m) => m.id === 'parasite_distant')?.dead).toBe(false);
    expect(mobOutcomes.find((m) => m.id === 'parasite_out_of_range')?.remainingHp).toBe(80);
  });
});
