import { describe, expect, it } from 'vitest';
import { parseLooseJson } from '../src/core/gameset';
import { importWorkspaceFromFiles } from '../src/core/studio-workspace';
import { dirSource } from '../src/node/fs-source';
import { applyMigration, canMigrate, previewMigration } from '../src/schema/migrator';
import {
  validateBlockForVersion,
  validateConfigForVersion,
  validateDisassemblyForVersion,
  validateGameModeForVersion,
  validateGeneratorForVersion,
  validateItemForVersion,
  validateLootTableForVersion,
  validateMobForVersion,
  validateProjectileForVersion,
  validateShipsForVersion,
  validateTutorialForVersion,
  validateWorkspaceForVersion,
} from '../src/schema/validator';
import { StudioStore } from '../src/ui/studio-store';
import { local } from './local-paths';

async function readDirectoryBytes(rootDir: string): Promise<Record<string, Uint8Array>> {
  const src = dirSource(rootDir);
  const paths = await src.list();
  const out: Record<string, Uint8Array> = {};
  for (const rel of paths) {
    const norm = rel.replace(/\\/g, '/');
    const raw = await src.read(rel);
    out[norm] = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  }
  return out;
}

describe('Milestone 2 — Spacebox 0.1.6 Real Schema Verification & Migration', () => {
  it('validates all 16 Spacebox 0.1.6 block types and 22 BlockJSON sections/fields cleanly', () => {
    const newOnlyBlockTypes016 = [
      'airlock',
      'assembler',
      'bait',
      'charger',
      'fuelport',
      'gyroscope',
      'neonsign',
      'repairbench',
      'repellent',
      'sorter',
      'spotlight',
      'tank',
      'vent',
      'waypointbeacon',
    ] as const;

    for (const bt of newOnlyBlockTypes016) {
      const blk = { ID: `test_${bt}`, Name: `Test ${bt}`, Type: bt };
      const d015 = validateBlockForVersion(blk, '0.1.5.1', blk.ID);
      expect(d015.some((d) => d.severity === 'error' && d.code === 'BLOCK_TYPE_REQUIRES_NEWER_VERSION')).toBe(true);
      const d016 = validateBlockForVersion(blk, '0.1.6', blk.ID);
      expect(d016.filter((d) => d.severity === 'error')).toEqual([]);
    }

    for (const sharedBt of ['block', 'modular'] as const) {
      const blk = { ID: `test_${sharedBt}`, Name: `Test ${sharedBt}`, Type: sharedBt };
      expect(validateBlockForVersion(blk, '0.1.5.1', blk.ID).filter((d) => d.severity === 'error')).toEqual([]);
      expect(validateBlockForVersion(blk, '0.1.6', blk.ID).filter((d) => d.severity === 'error')).toEqual([]);
    }

    const richBlock016: Record<string, unknown> = {
      ID: 'omni_station_core',
      Name: 'Omni Station Core',
      Type: 'assembler',
      Climbable: true,
      FacesPlayer: true,
      GlowsWhenDropped: true,
      Rotatable: true,
      SenseColor: { r: 64, g: 180, b: 255 },
      Steps: true,
      Upright: true,
      Components: ['storage', 'dispenser'],
      Consumer: { Fluid: 'hydrogen', Rate: 0.25 },
      Airlock: { DrainRate: 0.5, FillRate: 0.5, MaxVolume: 64, VentSound: 'airlock_vent' },
      Assembler: { Categories: ['Blocks', 'Tools'], Speed: 1.5, PowerUsage: 4 },
      Charger: { ChargeRate: 10, PowerUsage: 5 },
      Dispenser: { Cooldown: 0.4, Speed: 12 },
      FuelPort: { TransferRate: 25 },
      Gyroscope: { Torque: 180, PowerUsage: 2 },
      Neon: { DefaultColor: 'pink' },
      RepairBench: { RepairPercentPerMaterial: 25 },
      Repellent: { Radius: 32, PowerUsage: 3 },
      Seat: { Offset: { x: 0, y: 0.2, z: 0 }, ExitOffset: { x: 0, y: 0, z: 1 }, ThirdPersonDistance: 6 },
      Sorter: { MaxFilters: 6, TransferCooldown: 0.25 },
      Spotlight: { Range: 48, ConeAngle: 35, Intensity: 2.0, PowerUsage: 1, Color: { r: 255, g: 245, b: 220 } },
      Tank: { Fluid: 'hydrogen', Capacity: 1000 },
      Textures: {
        Active: { All: 'omni_active' },
        Inactive: { All: 'omni_off' },
        Empty: { All: 'omni_empty' },
      },
    };

    const rich015 = validateBlockForVersion(richBlock016, '0.1.5.1', 'omni_station_core');
    expect(rich015.filter((d) => d.severity === 'error').length).toBeGreaterThanOrEqual(20);

    const rich016 = validateBlockForVersion(richBlock016, '0.1.6', 'omni_station_core');
    expect(rich016.filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('validates Gravity.BlackHole as GravityBlackHoleJSON object and suppresses false Door.AutoClose warnings on 0.1.6 doors', () => {
    const validGravity016 = {
      ID: 'gravity_generator',
      Name: 'Gravity Generator',
      Type: 'gravity',
      Gravity: {
        MinPower: -2,
        MaxPower: 2,
        Step: 0.25,
        Radius: 16,
        FallDamage: { MinSpeed: 12, MaxSpeed: 30, MaxDamage: 100 },
        PlayerGravityScale: 1,
        InsideOnly: true,
        Presets: [-1, 0, 1],
        BlackHole: {
          Power: 9999,
          Delay: 6,
          CollapseSound: 'bh_collapse',
          ImplodeSound: 'bh_implode',
          Explosion: { Radius: 12, Damage: 500 },
        },
      },
    };
    expect(validateBlockForVersion(validGravity016, '0.1.6', 'gravity_generator').filter((d) => d.severity === 'error')).toEqual([]);

    const invalidBoolBlackHole = {
      ID: 'bad_grav',
      Type: 'gravity',
      Gravity: { BlackHole: true },
    };
    const bhDiags = validateBlockForVersion(invalidBoolBlackHole, '0.1.6', 'bad_grav');
    expect(bhDiags.some((d) => d.severity === 'error' && d.field === 'Gravity.BlackHole' && d.code === 'INVALID_FIELD_TYPE')).toBe(true);

    // Official 0.1.6 doors use AutoClose: false alongside PowerUsage / SlideDirections / NeedsPower / Key
    const native016SecurityDoor = {
      ID: 'security_door',
      Name: 'Security Door',
      Type: 'door',
      Door: {
        AutoClose: false,
        NeedsPower: true,
        Key: 'security_keycard',
        SlideDirections: ['left', 'right'],
        Split: true,
      },
    };
    const secDoorDiags = validateBlockForVersion(native016SecurityDoor, '0.1.6', 'security_door');
    expect(secDoorDiags).toEqual([]);

    const native016PowerDoor = {
      ID: 'power_door',
      Name: 'Power Door',
      Type: 'door',
      Door: {
        AutoClose: false,
        PowerUsage: 1,
        OpenInPlace: false,
      },
    };
    expect(validateBlockForVersion(native016PowerDoor, '0.1.6', 'power_door')).toEqual([]);

    // Legacy 0.1.5.1 door without 0.1.6 Door semantics still warns so modders migrate to AutoCloseMode: "never"
    const legacy015Door = {
      ID: 'old_airlock_door',
      Name: 'Old Door',
      Type: 'door',
      Door: { AutoClose: false },
    };
    const legacyDiags = validateBlockForVersion(legacy015Door, '0.1.6', 'old_airlock_door');
    expect(legacyDiags.some((d) => d.severity === 'deprecated' && d.field === 'Door.AutoClose')).toBe(true);
  });

  it('validates 0.1.6 items, mobs, projectiles, config, generator, ships, loot, gamemodes, and tutorial tasks', () => {
    for (const itemType of ['locator', 'death_beacon', 'melee'] as const) {
      const item = {
        ID: `item_${itemType}`,
        Name: `Item ${itemType}`,
        Type: itemType,
        Durability: 120,
        BindsToOwner: true,
        RepairMaterials: [{ Item: 'titanium_bar', Quantity: 2 }],
        Weapon: {
          Damage: 25,
          ClickToFire: true,
          Silent: false,
          Charge: { ChargeSeconds: 1.2, MinCharge: 0.25 },
          Homing: { TurnSpeed: 90, LockAngle: 20, Range: 80 },
        },
        Consumable: { Boost: { SpeedMultiplier: 1.25, DurationSeconds: 15 } },
        Equipment: { Slot: 'suit', ShotProtection: 0.35 },
      };
      expect(validateItemForVersion(item, '0.1.5.1', item.ID).some((d) => d.severity === 'error')).toBe(true);
      expect(validateItemForVersion(item, '0.1.6', item.ID).filter((d) => d.severity === 'error')).toEqual([]);
    }

    for (const beh of ['guard', 'egg', 'homing'] as const) {
      const mob = {
        ID: `mob_${beh}`,
        Name: `Mob ${beh}`,
        Behaviour: beh,
        Animation: 'biped',
        Parts: [{ Name: 'arm_r', Model: 'guard_arm', Pivot: { x: 0.3, y: 1.1, z: 0 } }],
        Variants: [{ Model: 'guard_alt', Weight: 1 }],
        Electronic: true,
        Anchored: false,
        Solid: true,
        Spawn: {
          Patrols: 1,
          PatrolSpeed: 2.2,
          Structures: ['derelict_station'],
          MinPerStructure: 1,
          MaxPerStructure: 3,
          RequiresCave: false,
          CaveRadius: 12,
        },
      };
      expect(validateMobForVersion(mob, '0.1.5.1', mob.ID).some((d) => d.severity === 'error')).toBe(true);
      expect(validateMobForVersion(mob, '0.1.6', mob.ID).filter((d) => d.severity === 'error')).toEqual([]);
    }

    const empProj = {
      ID: 'emp_bolt',
      Speed: 42,
      Damage: 10,
      Look: 'emp_orb',
      LookScale: 1.25,
      ImpactSound: 'emp_hit',
      BreaksOnly: ['window', 'reinforced_window'],
      Emp: { Radius: 8, DisableSeconds: 6 },
    };
    expect(validateProjectileForVersion(empProj, '0.1.5.1', 'emp_bolt').some((d) => d.severity === 'error')).toBe(true);
    expect(validateProjectileForVersion(empProj, '0.1.6', 'emp_bolt')).toEqual([]);

    const cfg = { ModId: 'ext', Extends: 'default', MinBaseVersion: '0.1.6', OptionalIncludes: ['addon_pack'] };
    expect(validateConfigForVersion(cfg, '0.1.5.1').some((d) => d.field === 'OptionalIncludes')).toBe(true);
    expect(validateConfigForVersion(cfg, '0.1.6')).toEqual([]);

    const gen = {
      MinAsteroidsInSector: 1000,
      MaxAsteroidsInSector: 2000,
      Spacers: { MinPerSector: 4, MaxPerSector: 10, Loot: 'spacer' },
      Structures: [{ Structure: 'derelict_station', Placement: 'Space', Chance: 100 }],
    };
    expect(validateGeneratorForVersion(gen, '0.1.5.1').some((d) => d.severity === 'error')).toBe(true);
    expect(validateGeneratorForVersion(gen, '0.1.6')).toEqual([]);

    const ships = { MaxSpeed: 40, AngularDrag: 0.3, FuelPerThrust: 0.0058, FuelPerTorque: 0.0003 };
    expect(validateShipsForVersion(ships, '0.1.5.1').some((d) => d.severity === 'error')).toBe(true);
    expect(validateShipsForVersion(ships, '0.1.6')).toEqual([]);

    const dis = { DefaultReturnPercent: 50, DefaultDurationSec: 10, UncraftableTimeMultiplier: 1.35, Items: [] };
    expect(validateDisassemblyForVersion(dis, '0.1.5.1').some((d) => d.severity === 'error')).toBe(true);
    expect(validateDisassemblyForVersion(dis, '0.1.6')).toEqual([]);

    const loot = [
      {
        MinRolls: 1,
        MaxRolls: 3,
        Pick: [{ ID: 'titanium_bar', Weight: 10, MinCount: 1, MaxCount: 4, MaxPerStructure: 8 }],
      },
    ];
    expect(validateLootTableForVersion(loot, '0.1.5.1', 'station_crate').some((d) => d.severity === 'error')).toBe(true);
    expect(validateLootTableForVersion(loot, '0.1.6', 'station_crate')).toEqual([]);

    const gm = { Key: 'creative_plus', Name: 'Creative Plus', ToggleFlight: true };
    expect(validateGameModeForVersion(gm, '0.1.5.1', 'creative_plus').some((d) => d.severity === 'error')).toBe(true);
    expect(validateGameModeForVersion(gm, '0.1.6', 'creative_plus')).toEqual([]);

    const tut = {
      Id: 'ship_basics',
      Chapters: [
        {
          Id: 'c1',
          Steps: [
            { Id: 's1', Task: { Type: 'pin_recipe', Target: 'gyroscope' } },
            { Id: 's2', Tasks: [{ Type: 'set_ship_key' }] },
          ],
        },
      ],
    };
    const tut015 = validateTutorialForVersion(tut, '0.1.5.1', 'ship_basics');
    expect(tut015.filter((d) => d.code === 'TUTORIAL_TASK_REQUIRES_NEWER_VERSION')).toHaveLength(2);
    expect(validateTutorialForVersion(tut, '0.1.6', 'ship_basics')).toEqual([]);
  });

  it('applies pure, non-mutating, idempotent 0.1.5.1 -> 0.1.6 migration while preserving custom fields', () => {
    expect(canMigrate('0.1.5.1', '0.1.6')).toBe(true);
    expect(canMigrate('0.1.6', '0.1.6')).toBe(false);

    const sourceMod = {
      targetVersion: '0.1.5.1' as const,
      config: {
        ModId: 'deep_space_mod',
        ModName: 'Deep Space Mod',
        Extends: 'default',
        MinBaseVersion: '0.1.5',
        MaxBaseVersion: '0.1.5.1',
        ItemsOnStart: ['cobalt_flashlight', { Item: 'picture_snail_city', Quantity: 1 }, 'picture_synth_highway'],
        AuthorNotes: { repo: 'custom-meta', revision: 7 },
      },
      blocks: [
        {
          id: 'safe',
          raw: {
            ID: 'safe',
            Name: 'Reinforced Vault',
            Type: 'storage',
            Drop: 'safe',
            CustomTag: 'keep-me',
          },
        },
        {
          id: 'airlock_hatch',
          raw: {
            ID: 'airlock_hatch',
            Name: 'Airlock Hatch',
            Type: 'door',
            Door: { AutoClose: false },
            CustomSpeed: 2.5,
          },
        },
        {
          id: 'core_singularity',
          raw: {
            ID: 'core_singularity',
            Name: 'Core Singularity',
            Type: 'gravity',
            Gravity: { Radius: 12, BlackHole: true },
          },
        },
      ],
      items: [
        {
          id: 'cobalt_bomb',
          raw: {
            ID: 'cobalt_bomb',
            Name: 'Heavy Charge',
            Type: 'item',
            CustomTier: 3,
          },
        },
      ],
      blueprints: [
        {
          id: 'cobalt_bomb',
          raw: {
            Product: { Item: 'cobalt_bomb', Quantity: 1 },
            Ingredients: [{ Item: 'safe', Quantity: 1 }],
          },
        },
      ],
      lootTables: [
        {
          id: 'vault_loot',
          entries: [
            {
              ID: 'cobalt_flashlight',
              Pick: [{ ID: 'cobalt_bomb', Weight: 5 }],
            },
          ],
        },
      ],
      disassembly: {
        DefaultReturnPercent: 50,
        DefaultDurationSec: 10,
        Items: [{ Item: 'safe', Products: [{ Item: 'cobalt_bomb', Quantity: 1 }] }],
      },
    };

    const originalSnapshot = JSON.stringify(sourceMod);
    const preview = previewMigration(sourceMod, '0.1.5.1', '0.1.6');
    const migrated = applyMigration(sourceMod, '0.1.5.1', '0.1.6');

    // Non-mutating & preview matches applyMigration diff summary
    expect(JSON.stringify(sourceMod)).toBe(originalSnapshot);
    expect(migrated.supported).toBe(true);
    expect(migrated.applied).toBe(true);
    expect(migrated.changes).toEqual(preview.changes);
    expect(migrated.warnings).toEqual(preview.warnings);

    // Upgraded fields & IDs
    expect(migrated.workspace.targetVersion).toBe('0.1.6');
    expect(migrated.workspace.config?.MinBaseVersion).toBe('0.1.6');
    expect(migrated.workspace.config?.MaxBaseVersion).toBe('0.1.6');
    expect(migrated.workspace.config?.ItemsOnStart).toEqual([
      'iron_flashlight',
      { Item: 'picture_nebula_sea', Quantity: 1 },
      'picture_synth_highway',
    ]);
    expect(migrated.warnings.some((w) => w.includes('picture_synth_highway'))).toBe(true);
    expect(migrated.workspace.config?.AuthorNotes).toEqual({ repo: 'custom-meta', revision: 7 });

    expect(migrated.workspace.blocks?.[0]?.id).toBe('armored_titanium_crate');
    expect(migrated.workspace.blocks?.[0]?.raw.ID).toBe('armored_titanium_crate');
    expect(migrated.workspace.blocks?.[0]?.raw.Drop).toBe('armored_titanium_crate');
    expect(migrated.workspace.blocks?.[0]?.raw.CustomTag).toBe('keep-me');

    expect(migrated.workspace.blocks?.[1]?.raw.Door).toEqual({ AutoCloseMode: 'never' });
    expect(migrated.workspace.blocks?.[1]?.raw.CustomSpeed).toBe(2.5);

    expect(migrated.workspace.blocks?.[2]?.raw.Gravity).toEqual({
      Radius: 12,
      BlackHole: { Power: 9999, Delay: 6 },
    });

    expect(migrated.workspace.items?.[0]?.id).toBe('thulium_bomb');
    expect(migrated.workspace.items?.[0]?.raw.ID).toBe('thulium_bomb');
    expect(migrated.workspace.items?.[0]?.raw.CustomTier).toBe(3);

    expect(migrated.workspace.blueprints?.[0]?.id).toBe('thulium_bomb');
    expect(migrated.workspace.blueprints?.[0]?.raw).toEqual({
      Product: { Item: 'thulium_bomb', Quantity: 1 },
      Ingredients: [{ Item: 'armored_titanium_crate', Quantity: 1 }],
    });

    expect(migrated.workspace.lootTables?.[0]?.entries).toEqual([
      {
        ID: 'iron_flashlight',
        Pick: [{ ID: 'thulium_bomb', Weight: 5 }],
      },
    ]);

    expect(migrated.workspace.disassembly?.Items).toEqual([
      { Item: 'armored_titanium_crate', Products: [{ Item: 'thulium_bomb', Quantity: 1 }] },
    ]);

    // Migrated workspace passes 0.1.6 validation with 0 errors
    const val016 = validateWorkspaceForVersion(migrated.workspace, '0.1.6');
    expect(val016.counts.error).toBe(0);

    // Strict idempotency: running applyMigration a second time is a pure no-op
    const secondRun = applyMigration(migrated.workspace, '0.1.5.1', '0.1.6');
    expect(secondRun.applied).toBe(false);
    expect(secondRun.changes).toEqual([]);
    expect(secondRun.workspace).toEqual(migrated.workspace);
  });

  it('wires StudioStore.previewActiveMigration, applyActiveMigration, and single-step Undo/Redo cleanly', () => {
    const store = new StudioStore();
    store.loadBlankMod('0.1.5.1');

    // Configure a realistic 0.1.5.1 extension session with custom fields, legacy door, and renamed IDs
    store.workspace.config = {
      ModId: 'station_pack',
      ModName: 'Station Pack',
      Extends: 'default',
      MinBaseVersion: '0.1.5',
      CustomAuthorField: 'preserved_value',
    };
    const proj = store.project;
    store.renameProjectBlockId(proj, 'safe');
    proj.meta.type = 'door';
    proj.meta.rawType = 'door';
    proj.meta.door = { AutoClose: false };
    proj.meta.ingredients = [{ item: 'cobalt_bomb', qty: 2 }];
    proj.meta.rawBlockJson = {
      ID: 'safe',
      Name: 'Vault Door',
      Type: 'door',
      Door: { AutoClose: false },
      CustomBlockProp: 99,
    };
    store.entities.items.set('cobalt_bomb', {
      ID: 'cobalt_bomb',
      Name: 'Cobalt Charge',
      Category: 'Weapons',
      Type: 'item',
      CustomItemProp: 'alpha',
    });
    store.entities.itemOrder = ['cobalt_bomb'];
    store.entities.itemSpriteByItem = { cobalt_bomb: 'cobalt_bomb_icon' };
    store.captureEntityBaselines();
    store.dirty = false;

    expect(store.targetVersion).toBe('0.1.5.1');
    expect(store.dirty).toBe(false);

    // Preview does not mutate or dirty the store
    const preview = store.previewActiveMigration('0.1.6');
    expect(preview.supported).toBe(true);
    expect(preview.changes.length).toBeGreaterThanOrEqual(4);
    expect(store.targetVersion).toBe('0.1.5.1');
    expect(store.dirty).toBe(false);

    // Apply migration atomically
    const applied = store.applyActiveMigration('0.1.6');
    expect(applied.applied).toBe(true);
    expect(applied.changes).toEqual(preview.changes);
    expect(store.targetVersion).toBe('0.1.6');
    expect(store.workspace.targetVersion).toBe('0.1.6');
    expect(store.workspace.config?.MinBaseVersion).toBe('0.1.6');
    expect(store.workspace.config?.CustomAuthorField).toBe('preserved_value');
    expect(store.project.meta.blockId).toBe('armored_titanium_crate');
    expect(store.project.meta.door).toEqual({ AutoCloseMode: 'never' });
    expect(store.project.meta.rawBlockJson?.CustomBlockProp).toBe(99);
    expect(store.project.meta.ingredients).toEqual([{ item: 'thulium_bomb', qty: 2 }]);
    expect(store.entities.items.has('cobalt_bomb')).toBe(false);
    expect(store.entities.items.get('thulium_bomb')?.CustomItemProp).toBe('alpha');
    expect(store.entities.itemOrder).toEqual(['thulium_bomb']);
    expect(store.entities.itemSpriteByItem).toEqual({ thulium_bomb: 'cobalt_bomb_icon' });
    expect(store.dirty).toBe(true);
    expect(store.validateActiveWorkspace().counts.error).toBe(0);

    // Calling applyActiveMigration again when already on 0.1.6 is a safe no-op
    const repeat = store.applyActiveMigration('0.1.6');
    expect(repeat.applied).toBe(false);

    // Single store.undo() restores the entire pre-migration 0.1.5.1 state!
    expect(store.canUndo()).toBe(true);
    expect(store.undo()).toBe(true);
    expect(store.targetVersion).toBe('0.1.5.1');
    expect(store.workspace.targetVersion).toBe('0.1.5.1');
    expect(store.workspace.config?.MinBaseVersion).toBe('0.1.5');
    expect(store.workspace.config?.CustomAuthorField).toBe('preserved_value');
    expect(store.project.meta.blockId).toBe('safe');
    expect(store.project.meta.door).toEqual({ AutoClose: false });
    expect(store.project.meta.ingredients).toEqual([{ item: 'cobalt_bomb', qty: 2 }]);
    expect(store.entities.items.has('thulium_bomb')).toBe(false);
    expect(store.entities.items.get('cobalt_bomb')?.CustomItemProp).toBe('alpha');
    expect(store.entities.itemOrder).toEqual(['cobalt_bomb']);
    expect(store.entities.itemSpriteByItem).toEqual({ cobalt_bomb: 'cobalt_bomb_icon' });
    expect(store.dirty).toBe(false);

    // Single store.redo() re-applies the 0.1.6 migration!
    expect(store.canRedo()).toBe(true);
    expect(store.redo()).toBe(true);
    expect(store.targetVersion).toBe('0.1.6');
    expect(store.project.meta.blockId).toBe('armored_titanium_crate');
    expect(store.project.meta.door).toEqual({ AutoCloseMode: 'never' });
    expect(store.entities.items.has('thulium_bomb')).toBe(true);
    expect(store.dirty).toBe(true);
    expect(store.validateActiveWorkspace().counts.error).toBe(0);
  });
});

describe.runIf(Boolean(local.gameSet016))('Official Vanilla Spacebox 0.1.6 Default GameSet Schema Gate', () => {
  it('validates the ENTIRE official 0.1.6 Default GameSet with 0 schema errors and 0 Door.AutoClose warnings', async () => {
    const files = await readDirectoryBytes(local.gameSet016!);
    const ws = importWorkspaceFromFiles(files);
    const store = new StudioStore();
    store.replaceWorkspace(ws);

    expect(store.targetVersion).toBe('0.1.6');
    expect(store.workspace.projects.length).toBe(207);
    expect(store.entities.items.size).toBe(173);
    expect(store.entities.projectiles.size).toBe(15);
    expect(store.entities.mobs.size).toBe(4);

    const result = store.validateActiveWorkspace();
    const errors = result.diagnostics.filter((d) => d.severity === 'error');
    expect(errors).toEqual([]);
    expect(result.counts.error).toBe(0);

    // Zero false-positive Door.AutoClose deprecated warnings on official vanilla 0.1.6 doors
    const doorAutoCloseWarnings = result.diagnostics.filter((d) => d.field === 'Door.AutoClose');
    expect(doorAutoCloseWarnings).toEqual([]);

    // Also validate rawships, generator, disassembly, loot tables, and tutorials directly from disk
    const dec = new TextDecoder();
    const shipsRaw = parseLooseJson(dec.decode(files['ships.json']!)) as Record<string, unknown>;
    expect(validateShipsForVersion(shipsRaw, '0.1.6')).toEqual([]);

    const genRaw = parseLooseJson(dec.decode(files['Generation/generator.json']!)) as Record<string, unknown>;
    expect(validateGeneratorForVersion(genRaw, '0.1.6')).toEqual([]);

    const disRaw = parseLooseJson(dec.decode(files['disassembly.json']!)) as Record<string, unknown>;
    expect(validateDisassemblyForVersion(disRaw, '0.1.6')).toEqual([]);
  }, 30_000);
});

describe.runIf(Boolean(local.gameSet))('Official Vanilla Spacebox 0.1.5.1 Default GameSet Schema Gate', () => {
  it('validates the ENTIRE official 0.1.5.1 Default GameSet with 0 schema errors', async () => {
    const files = await readDirectoryBytes(local.gameSet!);
    const ws = importWorkspaceFromFiles(files);
    const store = new StudioStore();
    store.replaceWorkspace(ws);

    expect(store.targetVersion).toBe('0.1.5.1');
    const result = store.validateActiveWorkspace();
    const errors = result.diagnostics.filter((d) => d.severity === 'error');
    expect(errors).toEqual([]);
    expect(result.counts.error).toBe(0);
  }, 30_000);
});
