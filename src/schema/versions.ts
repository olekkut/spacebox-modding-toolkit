// Declarative multi-version Spacebox schema registry (pure TypeScript: no DOM or Three.js).
// Adding a future version (e.g. '0.1.7') requires registering one new VersionProfile object here.

export type SpaceboxVersionId = '0.1.5.1' | '0.1.6';

export type SchemaEntityKind =
  | 'config'
  | 'block'
  | 'item'
  | 'projectile'
  | 'mob'
  | 'loot'
  | 'ships'
  | 'disassembly'
  | 'tutorial'
  | 'generator'
  | 'structure'
  | 'preset'
  | 'gamemode';

export interface FieldMeta {
  /** JSON property name (or dotted nested path such as 'Textures.Empty' or 'Door.AutoCloseMode'). */
  name: string;
  entity: SchemaEntityKind;
  type: 'string' | 'number' | 'boolean' | 'object' | 'array' | 'enum';
  introducedIn: SpaceboxVersionId;
  deprecatedIn?: SpaceboxVersionId;
  removedIn?: SpaceboxVersionId;
  replacedBy?: string;
  enumValues?: readonly string[];
  note?: string;
}

export interface ComponentSchema {
  id: string;
  introducedIn: SpaceboxVersionId;
  settingsSection?: string;
  requires?: readonly string[];
  note?: string;
}

export interface IdRenameEntry {
  oldId: string;
  /** null means removed in Default GameSet. */
  newId: string | null;
  kind: 'block' | 'item' | 'block+item';
  introducedIn: SpaceboxVersionId;
}

export interface ConfigTemplateOptions {
  modId: string;
  modName: string;
  author?: string;
  extendsMod?: string;
  description?: string;
}

export interface VersionProfile {
  id: SpaceboxVersionId;
  label: string;
  minGameVersion: string;
  /** Allowed Block JSON `Type` values (lowercase). */
  blockTypes: readonly string[];
  /** Allowed Item JSON `Type` values (lowercase). */
  itemTypes: readonly string[];
  /** Allowed Mob JSON `Behaviour` values (lowercase). */
  mobBehaviours: readonly string[];
  /** Allowed Block `Components` entries (lowercase). */
  components: readonly ComponentSchema[];
  /** Allowed Tutorial task `Type` values (lowercase). */
  tutorialTasks: readonly string[];
  /** Declarative field metadata across all supported Spacebox schema entities. */
  fields: readonly FieldMeta[];
  /** Default GameSet IDs renamed or removed as of this version. */
  defaultIdRenames: readonly IdRenameEntry[];
  /** Generates a version-appropriate `config.json` boilerplate for new mods. */
  defaultConfigTemplate: (opts: ConfigTemplateOptions) => Record<string, unknown>;
}

/**
 * Fallback for content that carries no version signal (old mods, legacy session tabs).
 * New mods default to {@link LATEST_VERSION_ID} instead.
 */
export const DEFAULT_VERSION_ID: SpaceboxVersionId = '0.1.5.1';

/** Compares numeric dot-separated version strings (leading `v` ignored). Returns <0, 0, or >0. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string): number[] =>
    String(v ?? '').trim().replace(/^v/i, '').split('.').map((part) => {
      const m = /^(\d+)/.exec(part.trim());
      return m ? Number(m[1]) : 0;
    });
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

// ---------- Shared 0.1.5.1 Baseline Enums & Schemas ----------

const BLOCK_TYPES_015: readonly string[] = [
  'block',
  'cube', // legacy / internal alias accepted alongside 'block'
  'mineral',
  'invisible',
  'storage',
  'craftingtable',
  'furnace',
  'crusher',
  'modular',
  'disassembler',
  'generator',
  'cable',
  'consumer',
  'analyzer',
  'radar',
  'oxygengenerator',
  'gravity',
  'dnareconstructor',
  'claim',
  'door',
  'sign',
  'frame',
  'pipe',
  'explosive',
  'thruster',
  'shipconsole',
  'cannon',
  'shipcamera',
  'interactive',
];

const BLOCK_TYPES_016_NEW: readonly string[] = [
  'gyroscope',
  'tank',
  'fuelport',
  'spotlight',
  'airlock',
  'vent',
  'sorter',
  'assembler',
  'repairbench',
  'charger',
  'neonsign',
  'waypointbeacon',
  'bait',
  'repellent',
];

const ITEM_TYPES_015: readonly string[] = [
  'item',
  'drill',
  'weapon',
  'consumable',
  'equipment',
  'repair_tool',
  'mob_spawner',
  'picture',
];

const ITEM_TYPES_016_NEW: readonly string[] = [
  'melee',
  'locator',
  'death_beacon',
];

const MOB_BEHAVIOURS_015: readonly string[] = ['parasite'];
const MOB_BEHAVIOURS_016_NEW: readonly string[] = ['guard', 'egg', 'homing'];

const TUTORIAL_TASKS_015: readonly string[] = [
  'all_of',
  'any_of',
  'bind_ship_part',
  'craft',
  'create_waypoint',
  'destroy_block',
  'enter_gravity',
  'equip',
  'have_item',
  'hold',
  'look',
  'move',
  'open_ui',
  'pickup',
  'pilot',
  'place_block',
  'press',
  'process',
  'select_hotbar',
  'ship_camera',
  'ship_travel',
  'stat',
  'toggle',
  'use_block',
  'use_item',
  'wait',
];

const TUTORIAL_TASKS_016_NEW: readonly string[] = ['pin_recipe', 'set_ship_key'];

const COMPONENTS_015: readonly ComponentSchema[] = [
  { id: 'processing', introducedIn: '0.1.5.1', settingsSection: 'Processing' },
  { id: 'storage', introducedIn: '0.1.5.1', settingsSection: 'StorageSize' },
  { id: 'generator', introducedIn: '0.1.5.1', settingsSection: 'Generator' },
  { id: 'consumer', introducedIn: '0.1.5.1', settingsSection: 'Consumer' },
  { id: 'light', introducedIn: '0.1.5.1', settingsSection: 'LightColor' },
];

const COMPONENTS_016_NEW: readonly ComponentSchema[] = [
  {
    id: 'dispenser',
    introducedIn: '0.1.6',
    settingsSection: 'Dispenser',
    requires: ['storage'],
    note: 'Ejects one random item from storage out of the front face on use.',
  },
  {
    id: 'assembler',
    introducedIn: '0.1.6',
    settingsSection: 'Assembler',
    note: 'Crafts crafting-table blueprints from input slots.',
  },
];

// ---------- Declarative Field Metadata (0.1.5.1 + 0.1.6 Delta) ----------

export const ALL_SCHEMA_FIELDS: readonly FieldMeta[] = [
  // config.json
  { name: 'ModId', entity: 'config', type: 'string', introducedIn: '0.1.5.1' },
  { name: 'ModName', entity: 'config', type: 'string', introducedIn: '0.1.5.1' },
  { name: 'Description', entity: 'config', type: 'string', introducedIn: '0.1.5.1' },
  { name: 'Author', entity: 'config', type: 'string', introducedIn: '0.1.5.1' },
  { name: 'Version', entity: 'config', type: 'string', introducedIn: '0.1.5.1' },
  { name: 'Extends', entity: 'config', type: 'string', introducedIn: '0.1.5.1' },
  { name: 'MinBaseVersion', entity: 'config', type: 'string', introducedIn: '0.1.5.1' },
  { name: 'MaxBaseVersion', entity: 'config', type: 'string', introducedIn: '0.1.5.1' },
  { name: 'Includes', entity: 'config', type: 'array', introducedIn: '0.1.5.1' },
  { name: 'OxygenConsumeInterval', entity: 'config', type: 'number', introducedIn: '0.1.5.1' },
  { name: 'ItemsOnStart', entity: 'config', type: 'array', introducedIn: '0.1.5.1' },
  {
    name: 'OptionalIncludes',
    entity: 'config',
    type: 'array',
    introducedIn: '0.1.6',
    note: 'Soft extension dependencies paired with conditional With/<id>/ folders.',
  },

  // Block JSON: 0.1.5.1 baseline + 0.1.6 additions/deprecations
  { name: 'ID', entity: 'block', type: 'string', introducedIn: '0.1.5.1' },
  { name: 'Name', entity: 'block', type: 'string', introducedIn: '0.1.5.1' },
  { name: 'Description', entity: 'block', type: 'string', introducedIn: '0.1.5.1' },
  { name: 'Type', entity: 'block', type: 'enum', introducedIn: '0.1.5.1' },
  { name: 'Category', entity: 'block', type: 'string', introducedIn: '0.1.5.1' },
  { name: 'Components', entity: 'block', type: 'array', introducedIn: '0.1.5.1' },
  { name: 'Consumer', entity: 'block', type: 'object', introducedIn: '0.1.5.1' },
  { name: 'Consumer.Power', entity: 'block', type: 'number', introducedIn: '0.1.5.1' },
  { name: 'Textures.Active', entity: 'block', type: 'object', introducedIn: '0.1.5.1' },
  { name: 'Textures.Inactive', entity: 'block', type: 'object', introducedIn: '0.1.5.1' },
  { name: 'Textures.Empty', entity: 'block', type: 'object', introducedIn: '0.1.6', note: 'Tank and oxygen generator empty-state texture.' },
  { name: 'Textures.Full', entity: 'block', type: 'object', introducedIn: '0.1.6', note: 'Tank full-state texture.' },
  { name: 'Textures.EmptyInactive', entity: 'block', type: 'object', introducedIn: '0.1.6', note: 'Oxygen generator empty & unpowered texture.' },
  { name: 'Rotatable', entity: 'block', type: 'boolean', introducedIn: '0.1.6', note: 'Allows free placement rotation.' },
  { name: 'Upright', entity: 'block', type: 'boolean', introducedIn: '0.1.6', note: 'Keeps block upright on placement.' },
  { name: 'FacesPlayer', entity: 'block', type: 'boolean', introducedIn: '0.1.6', note: 'Orients front face toward placing player.' },
  { name: 'Steps', entity: 'block', type: 'boolean', introducedIn: '0.1.6', note: 'Stair step-up collision behaviour.' },
  { name: 'Climbable', entity: 'block', type: 'boolean', introducedIn: '0.1.6', note: 'Ladder-style climbable surface.' },
  { name: 'Seat', entity: 'block', type: 'object', introducedIn: '0.1.6', note: 'Interactive seat placement height and offset.' },
  { name: 'Seat.Height', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Seat.Offset', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'SenseColor', entity: 'block', type: 'object', introducedIn: '0.1.6', note: 'Scanner / ore-sense RGB highlight color.' },
  { name: 'GlowsWhenDropped', entity: 'block', type: 'boolean', introducedIn: '0.1.6', note: 'Dropped block item emits glow.' },
  {
    name: 'Door.AutoClose',
    entity: 'block',
    type: 'boolean',
    introducedIn: '0.1.5.1',
    deprecatedIn: '0.1.6',
    replacedBy: 'Door.AutoCloseMode',
    note: 'In 0.1.6, AutoClose: false means powered-only; use AutoCloseMode: "never" to disable auto-close.',
  },
  {
    name: 'Door.AutoCloseMode',
    entity: 'block',
    type: 'enum',
    introducedIn: '0.1.6',
    enumValues: ['powered', 'never', 'always'],
    note: 'Explicit door auto-close policy (always, powered, or never).',
  },
  { name: 'Door.PowerUsage', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Door.SlideDirections', entity: 'block', type: 'array', introducedIn: '0.1.6' },
  { name: 'Door.OpenInPlace', entity: 'block', type: 'boolean', introducedIn: '0.1.6' },
  { name: 'Door.Key', entity: 'block', type: 'string', introducedIn: '0.1.6' },
  { name: 'Door.NeedsPower', entity: 'block', type: 'boolean', introducedIn: '0.1.6' },
  { name: 'Door.Split', entity: 'block', type: 'boolean', introducedIn: '0.1.6' },
  { name: 'OxygenGenerator.Volume', entity: 'block', type: 'number', introducedIn: '0.1.6', note: 'Air volume budget in cells.' },
  { name: 'OxygenGenerator.GaugeTop', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'OxygenGenerator.GaugeBottom', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Gravity.InsideOnly', entity: 'block', type: 'boolean', introducedIn: '0.1.6' },
  { name: 'Gravity.PlayerGravityScale', entity: 'block', type: 'number', introducedIn: '0.1.6', note: 'Player gravity multiplier (2.5 in vanilla 0.1.6).' },
  { name: 'Gravity.BlackHole', entity: 'block', type: 'object', introducedIn: '0.1.6', note: 'Overload collapse settings (Power, Delay, Explosion).' },
  { name: 'Gravity.BlackHole.Power', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Gravity.BlackHole.Delay', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Gravity.BlackHole.Explosion', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'Gravity.BlackHole.CollapseSound', entity: 'block', type: 'string', introducedIn: '0.1.6' },
  { name: 'Gravity.BlackHole.ImplodeSound', entity: 'block', type: 'string', introducedIn: '0.1.6' },
  { name: 'Gravity.FallDamage', entity: 'block', type: 'object', introducedIn: '0.1.5.1' },
  { name: 'Gravity.Presets', entity: 'block', type: 'array', introducedIn: '0.1.5.1' },
  { name: 'Explosive.OreDropChance', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Explosive.RockDropChance', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Pipe.FilterSlots', entity: 'block', type: 'number', introducedIn: '0.1.6', note: 'Multi-slot item filter capacity.' },
  { name: 'Thruster.MaxSpeed', entity: 'block', type: 'number', introducedIn: '0.1.6', note: 'Per-thruster ship speed cap.' },
  { name: 'Thruster.FuelEfficiency', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Thruster.Sound', entity: 'block', type: 'string', introducedIn: '0.1.6' },
  { name: 'Thruster.StartSound', entity: 'block', type: 'string', introducedIn: '0.1.6' },
  { name: 'Thruster.StopSound', entity: 'block', type: 'string', introducedIn: '0.1.6' },
  // Verified 0.1.6 block type sections & sub-fields
  { name: 'Gyroscope', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'Gyroscope.Torque', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Gyroscope.Power', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Tank', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'Tank.Capacity', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Tank.FuelItem', entity: 'block', type: 'string', introducedIn: '0.1.6' },
  { name: 'Tank.UnitsPerItem', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Tank.GaugeTop', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Tank.GaugeBottom', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'FuelPort', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'FuelPort.FuelItem', entity: 'block', type: 'string', introducedIn: '0.1.6' },
  { name: 'FuelPort.UnitsPerItem', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Spotlight', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'Spotlight.Power', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Spotlight.Range', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Spotlight.BeamLength', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Spotlight.Angle', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Spotlight.Intensity', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Spotlight.Color', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'Airlock', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'Airlock.Range', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Airlock.PullSeconds', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Airlock.PowerShare', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Vent', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'Sorter', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'Sorter.TransferInterval', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Sorter.Power', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Sorter.FilterSlots', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Sorter.InputSides', entity: 'block', type: 'array', introducedIn: '0.1.6' },
  { name: 'Assembler', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'Assembler.CraftTime', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Assembler.Power', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Assembler.InputSlots', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Assembler.OutputSlots', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'RepairBench', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'RepairBench.Power', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Charger', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'Charger.Resource', entity: 'block', type: 'enum', introducedIn: '0.1.6', enumValues: ['power', 'health', 'oxygen'] },
  { name: 'Charger.Capacity', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Charger.Rate', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Charger.StartSound', entity: 'block', type: 'string', introducedIn: '0.1.6' },
  { name: 'Charger.ChargeSound', entity: 'block', type: 'string', introducedIn: '0.1.6' },
  { name: 'Charger.EmptySound', entity: 'block', type: 'string', introducedIn: '0.1.6' },
  { name: 'Neon', entity: 'block', type: 'object', introducedIn: '0.1.6', note: 'Neon sign color settings (DefaultColor).' },
  { name: 'Neon.DefaultColor', entity: 'block', type: 'string', introducedIn: '0.1.6' },
  { name: 'NeonSign', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'WaypointBeacon', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'Repellent', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'Repellent.Radius', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Repellent.Mobs', entity: 'block', type: 'array', introducedIn: '0.1.6' },
  { name: 'Dispenser', entity: 'block', type: 'object', introducedIn: '0.1.6' },
  { name: 'Dispenser.Cooldown', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Dispenser.DropSpeed', entity: 'block', type: 'number', introducedIn: '0.1.6' },
  { name: 'Dispenser.Sound', entity: 'block', type: 'string', introducedIn: '0.1.6' },
  { name: 'Dispenser.EmptySound', entity: 'block', type: 'string', introducedIn: '0.1.6' },

  // Item JSON: 0.1.6 additions (top-level & nested item sub-sections)
  { name: 'Durability', entity: 'item', type: 'number', introducedIn: '0.1.6', note: 'Items with Durability wear out and stack to 1.' },
  { name: 'RepairMaterials', entity: 'item', type: 'array', introducedIn: '0.1.6' },
  { name: 'BindsToOwner', entity: 'item', type: 'boolean', introducedIn: '0.1.6' },
  { name: 'Charge', entity: 'item', type: 'object', introducedIn: '0.1.6' },
  { name: 'Homing', entity: 'item', type: 'object', introducedIn: '0.1.6' },
  { name: 'ClickToFire', entity: 'item', type: 'boolean', introducedIn: '0.1.6' },
  { name: 'ClickFireRateBonus', entity: 'item', type: 'number', introducedIn: '0.1.6' },
  { name: 'Silent', entity: 'item', type: 'boolean', introducedIn: '0.1.6' },
  { name: 'Boost', entity: 'item', type: 'object', introducedIn: '0.1.6' },
  { name: 'SoundVolume', entity: 'item', type: 'number', introducedIn: '0.1.6' },
  { name: 'ShotProtection', entity: 'item', type: 'number', introducedIn: '0.1.6' },
  { name: 'Weapon.Charge', entity: 'item', type: 'object', introducedIn: '0.1.6' },
  { name: 'Weapon.Homing', entity: 'item', type: 'object', introducedIn: '0.1.6' },
  { name: 'Weapon.ClickToFire', entity: 'item', type: 'boolean', introducedIn: '0.1.6' },
  { name: 'Weapon.ClickFireRateBonus', entity: 'item', type: 'number', introducedIn: '0.1.6' },
  { name: 'Weapon.Silent', entity: 'item', type: 'boolean', introducedIn: '0.1.6' },
  { name: 'Consumable.Boost', entity: 'item', type: 'object', introducedIn: '0.1.6' },
  { name: 'Consumable.SoundVolume', entity: 'item', type: 'number', introducedIn: '0.1.6' },
  { name: 'Equipment.ShotProtection', entity: 'item', type: 'number', introducedIn: '0.1.6' },

  // Projectile JSON: 0.1.6 additions
  { name: 'Look', entity: 'projectile', type: 'string', introducedIn: '0.1.6' },
  { name: 'LookScale', entity: 'projectile', type: 'number', introducedIn: '0.1.6' },
  { name: 'ImpactSound', entity: 'projectile', type: 'string', introducedIn: '0.1.6' },
  { name: 'BreaksOnly', entity: 'projectile', type: 'array', introducedIn: '0.1.6' },
  { name: 'AfterDestroyBlockDeviation', entity: 'projectile', type: 'number', introducedIn: '0.1.6' },
  { name: 'Emp', entity: 'projectile', type: 'object', introducedIn: '0.1.6' },
  { name: 'Emp.StunSeconds', entity: 'projectile', type: 'number', introducedIn: '0.1.6' },
  { name: 'Emp.NetworkMinSeconds', entity: 'projectile', type: 'number', introducedIn: '0.1.6' },
  { name: 'Emp.NetworkMaxSeconds', entity: 'projectile', type: 'number', introducedIn: '0.1.6' },
  { name: 'Emp.PlayerPowerDrain', entity: 'projectile', type: 'number', introducedIn: '0.1.6' },
  { name: 'Emp.PlayerJamSeconds', entity: 'projectile', type: 'number', introducedIn: '0.1.6' },

  // Mob JSON: 0.1.6 additions
  { name: 'Animation', entity: 'mob', type: 'string', introducedIn: '0.1.6' },
  { name: 'Anchored', entity: 'mob', type: 'boolean', introducedIn: '0.1.6' },
  { name: 'Solid', entity: 'mob', type: 'boolean', introducedIn: '0.1.6' },
  { name: 'BaitRadius', entity: 'mob', type: 'number', introducedIn: '0.1.6' },
  { name: 'AlertParticles', entity: 'mob', type: 'object', introducedIn: '0.1.6' },
  { name: 'StunParticles', entity: 'mob', type: 'object', introducedIn: '0.1.6' },
  { name: 'LaunchParticles', entity: 'mob', type: 'object', introducedIn: '0.1.6' },
  { name: 'Gun', entity: 'mob', type: 'object', introducedIn: '0.1.6' },
  { name: 'Combat', entity: 'mob', type: 'object', introducedIn: '0.1.6' },
  { name: 'Beam', entity: 'mob', type: 'object', introducedIn: '0.1.6' },
  { name: 'Glow', entity: 'mob', type: 'object', introducedIn: '0.1.6' },
  { name: 'Parts', entity: 'mob', type: 'array', introducedIn: '0.1.6' },
  { name: 'Variants', entity: 'mob', type: 'array', introducedIn: '0.1.6' },
  { name: 'Launcher', entity: 'mob', type: 'object', introducedIn: '0.1.6' },
  { name: 'Homing', entity: 'mob', type: 'object', introducedIn: '0.1.6' },
  { name: 'BaitBlocks', entity: 'mob', type: 'array', introducedIn: '0.1.6' },
  { name: 'HostileMobs', entity: 'mob', type: 'array', introducedIn: '0.1.6' },
  { name: 'Electronic', entity: 'mob', type: 'boolean', introducedIn: '0.1.6' },
  { name: 'IgnoresGravity', entity: 'mob', type: 'boolean', introducedIn: '0.1.6' },
  { name: 'SneakNoticeRange', entity: 'mob', type: 'number', introducedIn: '0.1.6' },
  { name: 'Spawn.Patrols', entity: 'mob', type: 'number', introducedIn: '0.1.6' },
  { name: 'Spawn.PatrolSpeed', entity: 'mob', type: 'number', introducedIn: '0.1.6' },
  { name: 'Spawn.Structures', entity: 'mob', type: 'array', introducedIn: '0.1.6' },
  { name: 'Spawn.StructureRange', entity: 'mob', type: 'number', introducedIn: '0.1.6' },
  { name: 'Spawn.MinPerStructure', entity: 'mob', type: 'number', introducedIn: '0.1.6' },
  { name: 'Spawn.MaxPerStructure', entity: 'mob', type: 'number', introducedIn: '0.1.6' },
  { name: 'Spawn.RequiresCave', entity: 'mob', type: 'boolean', introducedIn: '0.1.6' },
  { name: 'Spawn.CaveRadius', entity: 'mob', type: 'number', introducedIn: '0.1.6' },
  { name: 'Sounds.Recover', entity: 'mob', type: 'string', introducedIn: '0.1.6' },
  { name: 'Sounds.Shoot', entity: 'mob', type: 'string', introducedIn: '0.1.6' },
  { name: 'Sounds.Stunned', entity: 'mob', type: 'string', introducedIn: '0.1.6' },
  { name: 'Sounds.Wake', entity: 'mob', type: 'string', introducedIn: '0.1.6' },

  // ships.json / disassembly.json / loot / generator / gamemode 0.1.6 additions
  { name: 'FuelPerThrust', entity: 'ships', type: 'number', introducedIn: '0.1.6' },
  { name: 'FuelPerTorque', entity: 'ships', type: 'number', introducedIn: '0.1.6' },
  { name: 'AngularDrag', entity: 'ships', type: 'number', introducedIn: '0.1.6' },
  { name: 'UncraftableTimeMultiplier', entity: 'disassembly', type: 'number', introducedIn: '0.1.6' },
  { name: 'MaxPerStructure', entity: 'loot', type: 'number', introducedIn: '0.1.6' },
  { name: 'MinRolls', entity: 'loot', type: 'number', introducedIn: '0.1.6' },
  { name: 'MaxRolls', entity: 'loot', type: 'number', introducedIn: '0.1.6' },
  { name: 'Pick', entity: 'loot', type: 'array', introducedIn: '0.1.6' },
  { name: 'Weight', entity: 'loot', type: 'number', introducedIn: '0.1.6' },
  { name: 'Spacers', entity: 'generator', type: 'object', introducedIn: '0.1.6' },
  { name: 'Structures', entity: 'generator', type: 'array', introducedIn: '0.1.6' },
  { name: 'ToggleFlight', entity: 'gamemode', type: 'boolean', introducedIn: '0.1.6' },
];

export const DEFAULT_ID_RENAMES_016: readonly IdRenameEntry[] = [
  { oldId: 'safe', newId: 'armored_titanium_crate', kind: 'block', introducedIn: '0.1.6' },
  { oldId: 'cobalt_bomb', newId: 'thulium_bomb', kind: 'block+item', introducedIn: '0.1.6' },
  { oldId: 'cobalt_flashlight', newId: 'iron_flashlight', kind: 'item', introducedIn: '0.1.6' },
  { oldId: 'picture_mystic_eye', newId: 'picture_ringed_planet', kind: 'item', introducedIn: '0.1.6' },
  { oldId: 'picture_moon_ladder', newId: 'picture_retro_rocket', kind: 'item', introducedIn: '0.1.6' },
  { oldId: 'picture_snail_city', newId: 'picture_nebula_sea', kind: 'item', introducedIn: '0.1.6' },
  { oldId: 'picture_book_tree', newId: 'picture_spiral_galaxy', kind: 'item', introducedIn: '0.1.6' },
  { oldId: 'picture_cassette_tape', newId: null, kind: 'item', introducedIn: '0.1.6' },
  { oldId: 'picture_floppy_disk', newId: null, kind: 'item', introducedIn: '0.1.6' },
  { oldId: 'picture_lone_door', newId: null, kind: 'item', introducedIn: '0.1.6' },
  { oldId: 'picture_paper_boat', newId: null, kind: 'item', introducedIn: '0.1.6' },
  { oldId: 'picture_ship_flyby', newId: null, kind: 'item', introducedIn: '0.1.6' },
  { oldId: 'picture_synth_highway', newId: null, kind: 'item', introducedIn: '0.1.6' },
  { oldId: 'picture_synth_sun', newId: null, kind: 'item', introducedIn: '0.1.6' },
  { oldId: 'revolver', newId: null, kind: 'item', introducedIn: '0.1.6' },
];

// ---------- Registered Version Profiles ----------

const PROFILE_0151: VersionProfile = {
  id: '0.1.5.1',
  label: 'Spacebox 0.1.5.1',
  minGameVersion: '0.1.5',
  blockTypes: BLOCK_TYPES_015,
  itemTypes: ITEM_TYPES_015,
  mobBehaviours: MOB_BEHAVIOURS_015,
  components: COMPONENTS_015,
  tutorialTasks: TUTORIAL_TASKS_015,
  fields: ALL_SCHEMA_FIELDS.filter((f) => compareVersions(f.introducedIn, '0.1.5.1') <= 0),
  defaultIdRenames: [],
  defaultConfigTemplate: (opts) => ({
    ModId: opts.modId,
    ModName: opts.modName,
    Description: opts.description ?? 'Custom Spacebox extension mod.',
    Author: opts.author ?? 'olekkut',
    Version: '0.1.0',
    Extends: opts.extendsMod ?? 'default',
    MinBaseVersion: '0.1.5',
    Includes: [],
    ItemsOnStart: [],
  }),
};

const PROFILE_016: VersionProfile = {
  id: '0.1.6',
  label: 'Spacebox 0.1.6',
  minGameVersion: '0.1.6',
  blockTypes: [...BLOCK_TYPES_015, ...BLOCK_TYPES_016_NEW],
  itemTypes: [...ITEM_TYPES_015, ...ITEM_TYPES_016_NEW],
  mobBehaviours: [...MOB_BEHAVIOURS_015, ...MOB_BEHAVIOURS_016_NEW],
  components: [...COMPONENTS_015, ...COMPONENTS_016_NEW],
  tutorialTasks: [...TUTORIAL_TASKS_015, ...TUTORIAL_TASKS_016_NEW],
  fields: ALL_SCHEMA_FIELDS.filter((f) => compareVersions(f.introducedIn, '0.1.6') <= 0),
  defaultIdRenames: DEFAULT_ID_RENAMES_016,
  defaultConfigTemplate: (opts) => ({
    ModId: opts.modId,
    ModName: opts.modName,
    Description: opts.description ?? 'Custom Spacebox 0.1.6 extension mod.',
    Author: opts.author ?? 'olekkut',
    Version: '0.1.0',
    Extends: opts.extendsMod ?? 'default',
    MinBaseVersion: '0.1.6',
    Includes: [],
    OptionalIncludes: [],
    ItemsOnStart: [],
  }),
};

export const VERSION_PROFILES: Record<SpaceboxVersionId, VersionProfile> = {
  '0.1.5.1': PROFILE_0151,
  '0.1.6': PROFILE_016,
};

export const SUPPORTED_VERSIONS: readonly VersionProfile[] = [PROFILE_0151, PROFILE_016];

/** Newest supported game version: the default target for new mods and blocks. */
export const LATEST_VERSION_ID: SpaceboxVersionId = PROFILE_016.id;

export function isSupportedVersionId(v: string): v is SpaceboxVersionId {
  return v === '0.1.5.1' || v === '0.1.6';
}

export function getVersionProfile(id: SpaceboxVersionId): VersionProfile {
  return VERSION_PROFILES[id] ?? PROFILE_0151;
}

/** Returns true if a declared field is introduced at or before `versionId` and not removed in `versionId`. */
export function isFieldAvailableInVersion(
  fieldName: string,
  entity: SchemaEntityKind,
  versionId: SpaceboxVersionId,
): boolean {
  const lower = fieldName.toLowerCase();
  const meta = ALL_SCHEMA_FIELDS.find((f) => f.entity === entity && f.name.toLowerCase() === lower);
  if (!meta) return true;
  if (compareVersions(meta.introducedIn, versionId) > 0) return false;
  if (meta.removedIn && compareVersions(meta.removedIn, versionId) <= 0) return false;
  return true;
}

/** Looks up a field's metadata (case-insensitive) across all registered versions. */
export function getFieldMeta(fieldName: string, entity: SchemaEntityKind): FieldMeta | undefined {
  const lower = fieldName.toLowerCase();
  return ALL_SCHEMA_FIELDS.find((f) => f.entity === entity && f.name.toLowerCase() === lower);
}

export interface VersionDetectionResult {
  versionId: SpaceboxVersionId;
  detected: boolean;
  rawVersion?: string;
  reason: string;
}

function readCi(obj: Record<string, unknown>, key: string): unknown {
  const lk = key.toLowerCase();
  for (const [k, v] of Object.entries(obj)) {
    if (k.toLowerCase() === lk) return v;
  }
  return undefined;
}

function mapGameVersionString(raw: string): SpaceboxVersionId | null {
  const cleaned = raw.trim().replace(/^v/i, '');
  if (!/^\d+(\.\d+)+$/.test(cleaned)) return null;
  if (compareVersions(cleaned, '0.1.6') >= 0 && compareVersions(cleaned, '0.2.0') < 0) return '0.1.6';
  if (compareVersions(cleaned, '0.1.5') >= 0 && compareVersions(cleaned, '0.1.6') < 0) return '0.1.5.1';
  return null;
}

/**
 * Auto-detects the target Spacebox schema version from a mod's `config.json` (or `pack.json`).
 * Falls back to `'0.1.5.1'` with `detected: false` when no Spacebox version signal is present.
 */
export function detectTargetVersionFromConfig(
  config: Record<string, unknown> | null | undefined,
): VersionDetectionResult {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return {
      versionId: DEFAULT_VERSION_ID,
      detected: false,
      reason: 'No config.json found; defaulting to Spacebox 0.1.5.1.',
    };
  }

  // 1. Explicit MinBaseVersion (standard 0.1.5 / 0.1.6 extension version indicator)
  const minBase = readCi(config, 'MinBaseVersion');
  if (typeof minBase === 'string' && minBase.trim()) {
    const mapped = mapGameVersionString(minBase);
    if (mapped) {
      return {
        versionId: mapped,
        detected: true,
        rawVersion: minBase.trim(),
        reason: `Detected from config.json MinBaseVersion "${minBase.trim()}".`,
      };
    }
    return {
      versionId: DEFAULT_VERSION_ID,
      detected: false,
      rawVersion: minBase.trim(),
      reason: `Unrecognized MinBaseVersion "${minBase.trim()}"; defaulting to Spacebox 0.1.5.1.`,
    };
  }

  // 2. Presence of 0.1.6-only config fields (e.g. OptionalIncludes)
  if (readCi(config, 'OptionalIncludes') !== undefined) {
    return {
      versionId: '0.1.6',
      detected: true,
      rawVersion: '0.1.6',
      reason: 'Detected Spacebox 0.1.6 from config.json OptionalIncludes.',
    };
  }

  // 3. Base GameSet Version field (e.g. Default GameSet has Extends: "empty", Version: "0.1.6" or "0.1.5.1")
  const extRaw = readCi(config, 'Extends');
  const extStr = typeof extRaw === 'string' ? extRaw.trim().toLowerCase() : '';
  const isBaseGameSet = !extStr || extStr === 'empty';
  const ver = readCi(config, 'Version');
  if (typeof ver === 'string' && ver.trim()) {
    const mapped = mapGameVersionString(ver);
    if (mapped && (isBaseGameSet || /^0\.1\.[56]/.test(ver.trim().replace(/^v/i, '')))) {
      return {
        versionId: mapped,
        detected: true,
        rawVersion: ver.trim(),
        reason: `Detected from config.json Version "${ver.trim()}".`,
      };
    }
  }

  return {
    versionId: DEFAULT_VERSION_ID,
    detected: false,
    rawVersion: typeof ver === 'string' ? ver.trim() : undefined,
    reason: 'No target Spacebox version specified in config.json; defaulting to Spacebox 0.1.5.1.',
  };
}

export interface WorkspaceVersionDetectionInput {
  config?: Record<string, unknown> | null;
  filePaths?: Iterable<string>;
  blocks?: Iterable<Record<string, unknown>>;
  items?: Iterable<Record<string, unknown>>;
  mobs?: Iterable<Record<string, unknown>>;
  projectiles?: Iterable<Record<string, unknown>>;
  shipsJson?: Record<string, unknown> | null;
  disassemblyJson?: Record<string, unknown> | null;
  generatorJson?: Record<string, unknown> | null;
  fieldHelpKeys?: Iterable<string>;
}

const V016_ONLY_BLOCK_TYPES = new Set<string>([...BLOCK_TYPES_016_NEW, 'modular']);
const V016_ONLY_ITEM_TYPES = new Set<string>(ITEM_TYPES_016_NEW);
const V016_ONLY_MOB_BEHAVIOURS = new Set<string>(MOB_BEHAVIOURS_016_NEW);
const V016_ONLY_COMPONENTS = new Set<string>(COMPONENTS_016_NEW.map((c) => c.id));
const V016_ONLY_TOP_DIRS = new Set<string>(['structures', 'presets', 'languages', 'with']);
const V016_ONLY_BLOCK_KEYS = [
  'Gyroscope', 'Tank', 'FuelPort', 'Spotlight', 'Airlock', 'Vent', 'Sorter',
  'Assembler', 'RepairBench', 'Charger', 'Neon', 'NeonSign', 'WaypointBeacon',
  'Repellent', 'Dispenser', 'Rotatable', 'Upright', 'FacesPlayer', 'Steps',
  'Climbable', 'Seat', 'SenseColor', 'GlowsWhenDropped',
] as const;
const V016_ONLY_ITEM_KEYS = [
  'Durability', 'RepairMaterials', 'BindsToOwner', 'Binds', 'Charge', 'Homing',
  'ClickToFire', 'ClickFireRateBonus', 'Silent', 'Boost', 'SoundVolume', 'ShotProtection',
] as const;
const V016_ONLY_MOB_KEYS = [
  'Gun', 'Combat', 'Beam', 'Glow', 'Parts', 'Variants', 'Launcher', 'Homing',
  'BaitBlocks', 'HostileMobs', 'Electronic', 'IgnoresGravity', 'SneakNoticeRange',
] as const;
const V016_ONLY_PROJECTILE_KEYS = [
  'Look', 'LookScale', 'ImpactSound', 'BreaksOnly', 'AfterDestroyBlockDeviation', 'Emp',
] as const;
const V016_FIELD_HELP_MARKERS = new Set<string>([
  'airlocksettings', 'gyroscopesettings', 'assemblersettings', 'tanksettings',
  'spotlightsettings', 'sortersettings', 'chargersettings', 'repairbenchsettings',
  'waypointbeaconsettings', 'neonsettings', 'neonsignsettings',
]);
const V015_LEGACY_DEFAULT_IDS = new Set<string>(DEFAULT_ID_RENAMES_016.map((r) => r.oldId));

function isObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Auto-detects Spacebox target version (`0.1.5.1` vs `0.1.6`) from `config.json` plus
 * workspace folders, `ships.json`/`disassembly.json`/`generator.json`, `field-help.json`,
 * and block/item/mob/projectile definitions.
 */
export function detectTargetVersionFromWorkspace(
  input: WorkspaceVersionDetectionInput | null | undefined,
): VersionDetectionResult {
  if (!input || typeof input !== 'object') {
    return detectTargetVersionFromConfig(undefined);
  }

  // 1. Explicit config.json version signals always take precedence.
  const cfgRes = detectTargetVersionFromConfig(input.config);
  if (cfgRes.detected) return cfgRes;

  // 2. 0.1.6-only workspace directories (Structures/, Presets/, Languages/, With/).
  if (input.filePaths) {
    for (const rawPath of input.filePaths) {
      if (typeof rawPath !== 'string') continue;
      const norm = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
      const firstSeg = norm.split('/')[0]?.toLowerCase() ?? '';
      if (V016_ONLY_TOP_DIRS.has(firstSeg)) {
        return {
          versionId: '0.1.6',
          detected: true,
          rawVersion: '0.1.6',
          reason: `Detected Spacebox 0.1.6 from workspace folder "${norm.split('/')[0]}/".`,
        };
      }
    }
  }

  // 3. 0.1.6-only ships.json / disassembly.json / generator.json fields.
  if (isObj(input.shipsJson)) {
    for (const k of ['AngularDrag', 'FuelPerThrust', 'FuelPerTorque']) {
      if (readCi(input.shipsJson, k) !== undefined) {
        return {
          versionId: '0.1.6',
          detected: true,
          rawVersion: '0.1.6',
          reason: `Detected Spacebox 0.1.6 from ships.json "${k}".`,
        };
      }
    }
  }
  if (isObj(input.disassemblyJson) && readCi(input.disassemblyJson, 'UncraftableTimeMultiplier') !== undefined) {
    return {
      versionId: '0.1.6',
      detected: true,
      rawVersion: '0.1.6',
      reason: 'Detected Spacebox 0.1.6 from disassembly.json UncraftableTimeMultiplier.',
    };
  }
  if (isObj(input.generatorJson)) {
    for (const k of ['Spacers', 'Structures']) {
      if (readCi(input.generatorJson, k) !== undefined) {
        return {
          versionId: '0.1.6',
          detected: true,
          rawVersion: '0.1.6',
          reason: `Detected Spacebox 0.1.6 from generator.json "${k}".`,
        };
      }
    }
  }

  // 4. 0.1.6 field-help.json schema sections.
  if (input.fieldHelpKeys) {
    let keyCount = 0;
    for (const k of input.fieldHelpKeys) {
      if (typeof k !== 'string') continue;
      keyCount++;
      if (V016_FIELD_HELP_MARKERS.has(k.toLowerCase())) {
        return {
          versionId: '0.1.6',
          detected: true,
          rawVersion: '0.1.6',
          reason: `Detected Spacebox 0.1.6 from field-help.json schema "${k}".`,
        };
      }
    }
    if (keyCount >= 100) {
      return {
        versionId: '0.1.6',
        detected: true,
        rawVersion: '0.1.6',
        reason: `Detected Spacebox 0.1.6 from field-help.json (${keyCount} schema types).`,
      };
    }
  }

  // 5. 0.1.6-only Block types, Components, and fields.
  let sawLegacy015Signal = false;
  if (input.blocks) {
    for (const b of input.blocks) {
      if (!isObj(b)) continue;
      const bType = readCi(b, 'Type');
      if (typeof bType === 'string' && V016_ONLY_BLOCK_TYPES.has(bType.trim().toLowerCase())) {
        return {
          versionId: '0.1.6',
          detected: true,
          rawVersion: '0.1.6',
          reason: `Detected Spacebox 0.1.6 from block Type "${bType.trim()}".`,
        };
      }
      const comps = readCi(b, 'Components');
      if (Array.isArray(comps)) {
        for (const c of comps) {
          if (typeof c === 'string' && V016_ONLY_COMPONENTS.has(c.trim().toLowerCase())) {
            return {
              versionId: '0.1.6',
              detected: true,
              rawVersion: '0.1.6',
              reason: `Detected Spacebox 0.1.6 from block component "${c.trim()}".`,
            };
          }
        }
      }
      for (const k of V016_ONLY_BLOCK_KEYS) {
        if (readCi(b, k) !== undefined) {
          return {
            versionId: '0.1.6',
            detected: true,
            rawVersion: '0.1.6',
            reason: `Detected Spacebox 0.1.6 from block field "${k}".`,
          };
        }
      }
      const door = readCi(b, 'Door');
      if (isObj(door)) {
        if (readCi(door, 'AutoCloseMode') !== undefined) {
          return {
            versionId: '0.1.6',
            detected: true,
            rawVersion: '0.1.6',
            reason: 'Detected Spacebox 0.1.6 from Door.AutoCloseMode.',
          };
        }
        if (readCi(door, 'AutoClose') !== undefined) sawLegacy015Signal = true;
      }
      const tex = readCi(b, 'Textures');
      if (isObj(tex)) {
        for (const sub of ['Empty', 'Full', 'EmptyInactive']) {
          if (readCi(tex, sub) !== undefined) {
            return {
              versionId: '0.1.6',
              detected: true,
              rawVersion: '0.1.6',
              reason: `Detected Spacebox 0.1.6 from Textures.${sub}.`,
            };
          }
        }
      }
      const grav = readCi(b, 'Gravity');
      if (isObj(grav)) {
        for (const sub of ['InsideOnly', 'PlayerGravityScale', 'BlackHole']) {
          if (readCi(grav, sub) !== undefined) {
            return {
              versionId: '0.1.6',
              detected: true,
              rawVersion: '0.1.6',
              reason: `Detected Spacebox 0.1.6 from Gravity.${sub}.`,
            };
          }
        }
      }
      const bId = readCi(b, 'ID');
      if (typeof bId === 'string' && V015_LEGACY_DEFAULT_IDS.has(bId.trim())) {
        sawLegacy015Signal = true;
      }
    }
  }

  // 6. 0.1.6-only Item types and fields.
  if (input.items) {
    for (const it of input.items) {
      if (!isObj(it)) continue;
      const iType = readCi(it, 'Type');
      if (typeof iType === 'string' && V016_ONLY_ITEM_TYPES.has(iType.trim().toLowerCase())) {
        return {
          versionId: '0.1.6',
          detected: true,
          rawVersion: '0.1.6',
          reason: `Detected Spacebox 0.1.6 from item Type "${iType.trim()}".`,
        };
      }
      for (const k of V016_ONLY_ITEM_KEYS) {
        if (readCi(it, k) !== undefined) {
          return {
            versionId: '0.1.6',
            detected: true,
            rawVersion: '0.1.6',
            reason: `Detected Spacebox 0.1.6 from item field "${k}".`,
          };
        }
      }
      const weapon = readCi(it, 'Weapon');
      if (isObj(weapon) && (readCi(weapon, 'Charge') !== undefined || readCi(weapon, 'Homing') !== undefined || readCi(weapon, 'ClickToFire') !== undefined)) {
        return {
          versionId: '0.1.6',
          detected: true,
          rawVersion: '0.1.6',
          reason: 'Detected Spacebox 0.1.6 from Item Weapon 0.1.6 fields.',
        };
      }
      const cons = readCi(it, 'Consumable');
      if (isObj(cons) && readCi(cons, 'Boost') !== undefined) {
        return {
          versionId: '0.1.6',
          detected: true,
          rawVersion: '0.1.6',
          reason: 'Detected Spacebox 0.1.6 from Item Consumable.Boost.',
        };
      }
      const eq = readCi(it, 'Equipment');
      if (isObj(eq) && readCi(eq, 'ShotProtection') !== undefined) {
        return {
          versionId: '0.1.6',
          detected: true,
          rawVersion: '0.1.6',
          reason: 'Detected Spacebox 0.1.6 from Item Equipment.ShotProtection.',
        };
      }
      const iId = readCi(it, 'ID');
      if (typeof iId === 'string' && V015_LEGACY_DEFAULT_IDS.has(iId.trim())) {
        sawLegacy015Signal = true;
      }
    }
  }

  // 7. 0.1.6-only Mob behaviours and fields.
  if (input.mobs) {
    for (const m of input.mobs) {
      if (!isObj(m)) continue;
      const beh = readCi(m, 'Behaviour');
      if (typeof beh === 'string' && V016_ONLY_MOB_BEHAVIOURS.has(beh.trim().toLowerCase())) {
        return {
          versionId: '0.1.6',
          detected: true,
          rawVersion: '0.1.6',
          reason: `Detected Spacebox 0.1.6 from mob Behaviour "${beh.trim()}".`,
        };
      }
      for (const k of V016_ONLY_MOB_KEYS) {
        if (readCi(m, k) !== undefined) {
          return {
            versionId: '0.1.6',
            detected: true,
            rawVersion: '0.1.6',
            reason: `Detected Spacebox 0.1.6 from mob field "${k}".`,
          };
        }
      }
    }
  }

  // 8. 0.1.6-only Projectile fields.
  if (input.projectiles) {
    for (const pr of input.projectiles) {
      if (!isObj(pr)) continue;
      for (const k of V016_ONLY_PROJECTILE_KEYS) {
        if (readCi(pr, k) !== undefined) {
          return {
            versionId: '0.1.6',
            detected: true,
            rawVersion: '0.1.6',
            reason: `Detected Spacebox 0.1.6 from projectile field "${k}".`,
          };
        }
      }
    }
  }

  if (sawLegacy015Signal || (isObj(input.shipsJson) && readCi(input.shipsJson, 'MaxSpeed') !== undefined)) {
    return {
      versionId: '0.1.5.1',
      detected: true,
      rawVersion: '0.1.5.1',
      reason: 'Detected Spacebox 0.1.5.1 workspace content.',
    };
  }

  return cfgRes;
}
