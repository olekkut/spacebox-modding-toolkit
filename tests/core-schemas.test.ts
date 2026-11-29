import { describe, expect, it } from 'vitest';
import { parseLooseJson, serializeJson } from '../src/core/gameset';
import type { PlayerSpawnParameters, GameMode } from '../src/core/player';
import type { WeaponItemJSON, DrillItemJSON, EquipmentItemJSON } from '../src/core/items';
import type { ProjectileJSON } from '../src/core/projectiles';
import type { BlueprintJSON, MachineRecipeCatalog, CraftingCategories } from '../src/core/recipes';
import type { DisassemblyConfig } from '../src/core/disassembly';
import type { LootTable } from '../src/core/loot';
import type { MobJSON } from '../src/core/mobs';
import type { AsteroidConfig, BiomeConfig, GeneratorSettings } from '../src/core/generation';
import type { TutorialJSON } from '../src/core/tutorials';
import type { PackConfig } from '../src/core/texture-pack';

describe('Milestone 1 Core Schemas Round-Trip', () => {
  describe('1. player.ts', () => {
    it('round-trips PlayerSpawnParameters with inventory and spawn rules', () => {
      const original: PlayerSpawnParameters = {
        GiveItemsOnStart: [
          { ID: 'aluminium_drill', Count: 1, PutIn: 'hand', SlotId: 0 },
          { ID: 'furnace', Count: 1, PutIn: 'hotbar', SlotId: 1 },
          { ID: 'aluminium_flashlight', Count: 1, PutIn: 'equipment' },
        ],
        SpawnSettings: {
          PreferredSpawnBiome: 'asteroid_field',
          MinDistanceFromCenter: 0,
          MaxDistanceFromCenter: 5000,
          MinAsteroidRadius: 24,
          ExcludedAsteroids: ['asteroid_icy'],
          HealthOnSpawn: 100,
          PowerOnSpawn: 100,
          OxygenOnSpawn: 100,
        },
      };
      const json = serializeJson(original);
      const parsed = parseLooseJson<PlayerSpawnParameters>(json);
      expect(parsed).toEqual(original);
    });

    it('round-trips GameMode with 20 rule flags and hotbar parameters', () => {
      const mode: GameMode = {
        Id: 3,
        Key: 'explorer',
        Name: 'Explorer',
        Tag: 'E',
        TagColor: '#C08A2E',
        Base: 'survival',
        Rules: {
          BreakBlocks: false,
          PlaceBlocks: false,
          UseWeapons: true,
          TakeDamage: true,
          NeedOxygen: true,
          Collide: true,
          UseGravity: true,
          MobsAttack: false,
          ConsumeItems: true,
          DropItemsOnDeath: false,
          UseItems: true,
          CreativeInventory: false,
          InstantBreak: false,
          BreakUnbreakable: false,
          AreaTools: false,
          ShipLibrary: true,
          FreeFlashlight: true,
          FullRadar: false,
          CountStatistics: true,
          StartItems: true,
          HotbarSlots: 10,
          HotbarRows: 1,
        },
      };
      const json = serializeJson(mode);
      const parsed = parseLooseJson<GameMode>(json);
      expect(parsed).toEqual(mode);
    });
  });

  describe('2. items.ts (All 8 Item Types & order.json)', () => {
    it('round-trips weapon item with recoil, spread, ammo and projectile', () => {
      const weapon: WeaponItemJSON = {
        ID: 'assault_rifle',
        Name: 'Assault Rifle',
        Description: 'Automatic combat rifle',
        Type: 'weapon',
        Category: 'weapons',
        Sprite: 'weapon3',
        MaxStack: 1,
        ModelDepth: 2.0,
        GlowColor: { r: 255, g: 120, b: 0 },
        ReloadTime: 0.25,
        Spread: 30,
        AnimationPushback: 15,
        Recoil: 4,
        AnimationSpeed: 0.6,
        PowerUsage: 4,
        Projectile: 'p_assault',
        ShotSound: 'pistole2',
        Ammo: '',
      };
      const json = serializeJson(weapon);
      const parsed = parseLooseJson<WeaponItemJSON>(json);
      expect(parsed).toEqual(weapon);
    });

    it('round-trips drill item with tier, drill color, and mining stats', () => {
      const drill: DrillItemJSON = {
        ID: 'titanium_drill',
        Name: 'Titanium Drill',
        Description: 'Heavy-duty drill',
        Type: 'drill',
        Category: 'tools',
        Sprite: 'drillTitanium',
        MaxStack: 1,
        ModelDepth: 1.5,
        Tier: 3,
        PowerUsage: 12,
        Range: 8,
        Damage: 2.5,
        DrillColor: { r: 180, g: 200, b: 220 },
        Sound: 'drillSound',
      };
      const json = serializeJson(drill);
      const parsed = parseLooseJson<DrillItemJSON>(json);
      expect(parsed).toEqual(drill);
    });

    it('round-trips equipment item with armor, flashlight, and radar specs', () => {
      const equip: EquipmentItemJSON = {
        ID: 'advanced_helmet',
        Name: 'Advanced Helmet',
        Description: 'Equipped with scanner and bright light',
        Type: 'equipment',
        Category: 'equipment',
        Sprite: 'helmetAdv',
        MaxStack: 1,
        ModelDepth: 1.0,
        Slot: 'Helmet',
        Health: 50,
        Power: 200,
        ExplosionProtection: 25,
        EquipSound: 'equipArmor',
        Flashlight: { Intensity: 1.5, Range: 35, InnerAngle: 30, OuterAngle: 60 },
        Radar: { Range: 250, ShowMass: true },
      };
      const json = serializeJson(equip);
      const parsed = parseLooseJson<EquipmentItemJSON>(json);
      expect(parsed).toEqual(equip);
    });

    it('round-trips order.json sequence', () => {
      const order = ['basic_drill', 'iron_drill', 'titanium_drill', 'assault_rifle'];
      const json = serializeJson(order);
      const parsed = parseLooseJson<string[]>(json);
      expect(parsed).toEqual(order);
    });
  });

  describe('3. projectiles.ts', () => {
    it('round-trips ProjectileJSON with ricochet, penetration, and explosive sphere', () => {
      const proj: ProjectileJSON = {
        Speed: 22,
        MaxTravelDistance: 70,
        Length: 0.5,
        Thickness: 0.2,
        Color: { r: 178, g: 0, b: 255 },
        Damage: 80,
        DamageBlocks: 60,
        Penetration: 255,
        MaximumBlocksCanDestroy: 5,
        DropBlock: false,
        RicochetAngle: 70,
        PossibleRicochets: 5,
        ImpactSphere: true,
        ImpactExplosionRadius: 3.0,
      };
      const json = serializeJson(proj);
      const parsed = parseLooseJson<ProjectileJSON>(json);
      expect(parsed).toEqual(proj);
    });
  });

  describe('4. recipes.ts', () => {
    it('round-trips BlueprintJSON with virtual ingredients ($health, $power)', () => {
      const bp: BlueprintJSON = {
        Product: { Item: 'energy_shield_generator', Quantity: 1 },
        Ingredients: [
          { Item: 'titanium_panels', Quantity: 4 },
          { Item: 'microchip', Quantity: 2 },
          { Item: '$power', Quantity: 100 },
          { Item: '$health', Quantity: 25 },
        ],
      };
      const json = serializeJson(bp);
      const parsed = parseLooseJson<BlueprintJSON>(json);
      expect(parsed).toEqual(bp);
    });

    it('round-trips MachineRecipeCatalog for furnace and crusher', () => {
      const catalog: MachineRecipeCatalog = {
        Type: 'furnace',
        Recipes: [
          {
            DurationSec: 6.0,
            Ingredient: { Item: 'ice_shard', Quantity: 2 },
            Product: { Item: 'water', Quantity: 1 },
          },
          {
            DurationSec: 8.0,
            Ingredient: { Item: 'sand', Quantity: 1 },
            Product: { Item: 'glass', Quantity: 1 },
          },
        ],
      };
      const json = serializeJson(catalog);
      const parsed = parseLooseJson<MachineRecipeCatalog>(json);
      expect(parsed).toEqual(catalog);
    });

    it('round-trips CraftingCategories hierarchy', () => {
      const cats: CraftingCategories = {
        Categories: [
          { Id: 'building', Name: 'Building', Icon: 'iron_block_medium', Row: 1, Group: 'Blocks' },
          { Id: 'production', Name: 'Production', Icon: 'crusher', Row: 1, Group: 'Blocks' },
          { Id: 'weapons', Name: 'Weapons', Icon: 'assault_rifle', Row: 2, Group: 'Items' },
        ],
      };
      const json = serializeJson(cats);
      const parsed = parseLooseJson<CraftingCategories>(json);
      expect(parsed).toEqual(cats);
    });
  });

  describe('5. disassembly.ts', () => {
    it('round-trips DisassemblyConfig with overrides and disabled rules', () => {
      const dis: DisassemblyConfig = {
        DefaultReturnPercent: 50,
        DefaultDurationSec: 10,
        Items: [
          { Item: 'iron_block_light', ReturnPercent: 100 },
          { Item: 'big_window', ReturnPercent: 100, DurationSec: 20 },
          { Item: 'bomb', Disabled: true },
          { Item: 'basic_titanium_crate', Products: [{ Item: 'titanium_panels', Quantity: 3 }] },
        ],
      };
      const json = serializeJson(dis);
      const parsed = parseLooseJson<DisassemblyConfig>(json);
      expect(parsed).toEqual(dis);
    });
  });

  describe('6. loot.ts', () => {
    it('round-trips LootTable drop rate entries', () => {
      const loot: LootTable = [
        { ID: 'light_rock', Probability: 45, MinCount: 1, MaxCount: 3 },
        { ID: 'heavy_rock', Probability: 15, MinCount: 1, MaxCount: 1 },
        { ID: 'rare_crystal', Probability: 5, MinCount: 1, MaxCount: 2 },
      ];
      const json = serializeJson(loot);
      const parsed = parseLooseJson<LootTable>(json);
      expect(parsed).toEqual(loot);
    });
  });

  describe('7. mobs.ts', () => {
    it('round-trips MobJSON with senses, feeding, particles, and natural spawn rules', () => {
      const mob: MobJSON = {
        Id: 'mineral_parasite',
        Name: 'Mineral Parasite',
        Behaviour: 'parasite',
        Model: 'Resources/Models/Mobs/mineral_parasite.obj',
        Texture: 'Resources/Textures/Mobs/mineral_parasite.png',
        Scale: 1.0,
        Radius: 0.4,
        Health: 50,
        MinDamage: 10,
        MaxDamage: 30,
        AttackRange: 1.6,
        AttackCooldown: 1.2,
        Speed: 2.7,
        ChaseSpeed: 4.5,
        FleeSpeed: 5.5,
        TurnSpeed: 6.0,
        SightRange: 14,
        FieldOfView: 140,
        HearingRange: 4,
        ForgetTime: 4,
        FleeChance: 10,
        DarkSightRange: 3,
        WatchChance: 15,
        ReturnDistance: 6,
        EatTime: 10,
        FoodSearchRadius: 12,
        MealIntervalMin: 60,
        MealIntervalMax: 600,
        MealNearDistance: 24,
        MealFarDistance: 96,
        EdibleBlocks: ['iron_ore', 'cobaltite_rock'],
        Loot: 'mineral_parasite',
        Sounds: {
          Idle: 'parasiteIdle',
          Alert: 'parasiteAlert',
          Bite: 'parasiteBite',
          Hurt: 'parasiteHurt',
          Death: 'parasiteDeath',
          Eat: 'parasiteEat',
          IdleIntervalMin: 6,
          IdleIntervalMax: 16,
          Volume: 1.0,
        },
        DeathParticles: {
          Color: { r: 140, g: 70, b: 220 },
          Count: 45,
          Speed: 2.8,
          Size: 0.12,
          Life: 0.9,
          Radius: 0.3,
        },
        Spawn: {
          Enabled: true,
          MaxPerChunk: 1,
          MaxTotal: 24,
          MaxLightLevel: 0,
          RequiresNaturalBlocks: true,
          Interval: 4,
          Chance: 35,
          MinPlayerDistance: 16,
          MaxPlayerDistance: 48,
          DespawnDistance: 128,
        },
      };
      const json = serializeJson(mob);
      const parsed = parseLooseJson<MobJSON>(json);
      expect(parsed).toEqual(mob);
    });
  });

  describe('8. generation.ts', () => {
    it('round-trips AsteroidConfig with nested shape, worms, layers, and veins', () => {
      const ast: AsteroidConfig = {
        Id: 'light',
        Name: 'Small asteroid',
        MinRadius: 16,
        MaxRadius: 24,
        DensityThreshold: 33,
        NoiseOctaves: 2,
        NoiseScale: 1.0,
        HasCavities: false,
        HasOreDeposits: true,
        UsePerlinWorms: true,
        Shape: {
          Chance: 70,
          Stretch: 0.4,
          Warp: 0.213,
          Roughness: 0.3,
          Lobes: { Chance: 60, MinCount: 1, MaxCount: 2, MinSize: 0.3, MaxSize: 0.55 },
          Bite: { Chance: 8, MinSize: 0.3, MaxSize: 0.5 },
          Craters: { MinCount: 1, MaxCount: 5, MinSize: 0.12, MaxSize: 0.3 },
        },
        WormSettings: {
          MinCount: 1,
          MaxCount: 3,
          DiameterInBlocks: 4,
          MaxTunnelLength: 8,
          PathDeviation: 0.5,
          StepSize: 1.0,
        },
        Layers: [
          {
            Name: 'Stone',
            FillBlockID: 'light_rock',
            Ratio: 100,
            Veins: [
              {
                BlockId: 'cobaltite_rock',
                SpawnChance: 25000,
                MinVeinSize: 4,
                MaxVeinSize: 8,
                CanSpawnNearVoid: true,
              },
            ],
          },
        ],
      };
      const json = serializeJson(ast);
      const parsed = parseLooseJson<AsteroidConfig>(json);
      expect(parsed).toEqual(ast);
    });

    it('round-trips BiomeConfig and GeneratorSettings', () => {
      const biome: BiomeConfig = {
        Id: 'asteroid_field',
        Name: 'Asteroid Field',
        Description: 'Dense asteroid cluster with various ores',
        SpawnChance: 100,
        MinDistanceFromCenter: 0,
        MaxDistanceFromCenter: 10000,
        Density: 1.2,
        MinDistanceBetweenAsteroids: 128,
        RadiusMultiplier: 1.0,
        OreMultiplier: 1.0,
        DebugColor: '#3498DB',
        Asteroids: { light: 60, medium: 30, heavy: 10 },
      };
      const genSettings: GeneratorSettings = {
        MinAsteroidsInSector: 1250,
        MaxAsteroidsInSector: 2500,
        RejectionSamples: 5,
        MinDistanceBetweenAsteroids: 128,
        BiomesMapNoiseFrequency: 0.001,
        Biomes: ['asteroid_field', 'dense_cluster'],
        FallbackBiome: 'asteroid_field',
      };
      expect(parseLooseJson<BiomeConfig>(serializeJson(biome))).toEqual(biome);
      expect(parseLooseJson<GeneratorSettings>(serializeJson(genSettings))).toEqual(genSettings);
    });
  });

  describe('9. tutorials.ts', () => {
    it('round-trips TutorialJSON with chapters, steps, and multiple task types', () => {
      const tut: TutorialJSON = {
        Id: 'basics',
        Name: 'Spacebox basics',
        Description: 'From your first flight to your first spaceship.',
        GameModes: ['Survival'],
        Order: 0,
        Chapters: [
            {
            Id: 'first_steps',
            Title: 'First steps',
            Icon: 'aluminium_drill',
            Reward: [{ Item: 'med_kit', Count: 1 }],
            Steps: [
              {
                Id: 'fly',
                Title: 'Learn to fly',
                Text: 'Fly with {key:forward} {key:left} {key:backward} {key:right}.',
                Hint: 'Hold {key:sprint} to fly faster.',
                Tasks: [
                  { Type: 'press', Action: 'forward', Label: 'Fly forward' },
                  { Type: 'move', Distance: 20 },
                ],
              },
              {
                Id: 'light',
                Title: 'Flashlight',
                Text: 'Toggle flashlight',
                Tasks: [{ Type: 'toggle', What: 'flashlight', State: true }],
              },
            ],
          },
        ],
      };
      const json = serializeJson(tut);
      const parsed = parseLooseJson<TutorialJSON>(json);
      expect(parsed).toEqual(tut);
    });
  });

  describe('10. sounds.ts', () => {
    it('classifies sounds by category and normalizes audio keys', async () => {
      const { categorizeSoundPath, normalizeSoundKey } = await import('../src/core/sounds');
      expect(categorizeSoundPath('Sounds/Weapons/pistole2.ogg')).toBe('Weapons');
      expect(categorizeSoundPath('Sounds/Blocks/door_open.wav')).toBe('Blocks');
      expect(categorizeSoundPath('custom_sound.ogg')).toBe('General');

      expect(normalizeSoundKey('pistole2.ogg')).toBe('pistole2');
      expect(normalizeSoundKey('PARASITEALERT.WAV')).toBe('parasitealert');
    });
  });

  describe('11. texture-pack.ts', () => {
    it('round-trips PackConfig (pack.json)', () => {
      const pack: PackConfig = {
        Id: 'example_pack',
        Name: 'Example Texture Pack',
        Description: 'Reddish rocks and custom textures',
        Author: 'PasterLak',
        Version: '1.0',
      };
      const json = serializeJson(pack);
      const parsed = parseLooseJson<PackConfig>(json);
      expect(parsed).toEqual(pack);
    });
  });
});
