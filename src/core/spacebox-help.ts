// Clean-room Spacebox v0.1.5.1 field help, type descriptions, and common mod presets for Spacebox Studio UI.
import type { StudioBlockType } from './model-studio';

export type ExtendedSpaceboxType =
  | StudioBlockType
  | 'disassembler'
  | 'analyzer'
  | 'gravity'
  | 'dnareconstructor'
  | 'pipe'
  | 'shipcamera'
  | 'claim';

export const BLOCK_TYPE_HELP: Record<ExtendedSpaceboxType, string> = {
  cube: 'Plain building block with no machine behavior — hull plates, trim, frames, or decoration.',
  furnace: 'Smelting machine processing furnace recipes when powered on a ship or base grid.',
  crusher: 'Ore crushing machine running crusher recipes when powered.',
  disassembler: 'Recycles crafted items and blocks back into raw ingredients using power and Efficiency.',
  analyzer: 'Research analyzer block for scanning items to unlock blueprints.',
  generator: 'Power generator producing electricity (EU) for connected ship or station blocks.',
  thruster: 'Ship propulsion engine pushing along -FrontDirection. Keep NozzleLength clear.',
  door: 'Sliding airlock or blast door moving along MoveDirection when activated.',
  storage: 'Container block providing StorageSize inventory slots.',
  explosive: 'Combat or mining bomb with BlastRadius, Penetration, and Damage.',
  cannon: 'Turret or fixed ship weapon firing a GameSet Projectile when bound to a console.',
  shipconsole: 'Pilot seat / weapons console with key groups to steer ships and fire cannons.',
  radar: 'Space radar sensor detecting nearby ships, asteroids, and players when powered.',
  oxygengenerator: 'Life-support unit converting water items into breathable air.',
  gravity: 'Artificial gravity field generator allowing walking inside Radius when powered.',
  dnareconstructor: 'Medical respawn unit reviving players using DNA items.',
  pipe: 'Item logistics duct transferring items between neighboring inventories and machines.',
  shipcamera: 'External camera that pilots can view from a powered Ship Console.',
  claim: 'Ownership claim beacon protecting the connected structure area.',
};

export const BLOCK_FIELD_HELP = {
  ID: 'Unique lowercase block id inside this Mod (no spaces). Existing worlds save this id.',
  Name: 'Display name in tooltips and crafting menus (max 20 printable ASCII chars).',
  Description: 'Short tooltip description (max 72 ASCII chars, no digits — Spacebox appends numeric stats).',
  Type: 'Spacebox block behavior and automatically generated config section.',
  Category: 'Crafting tab name where this block appears (machines, devices, ships, building, power).',
  Mass: 'Block weight (1..255). Heavier ships accelerate and turn slower.',
  Durability: 'Health against drills, projectiles, and explosions (1..255).',
  PowerToDrill: 'Minimum drill tier needed to mine this block (0..255).',
  Efficiency: 'Machine speed multiplier (1 = normal). Used by furnaces, crushers, and disassemblers.',
  IsTransparent: 'Keep neighboring block faces visible (recommended for non-cube 3D .obj models).',
  IsPatch: 'Patch an existing Default block (Blocks/Patches/) vs add a new block (Blocks/Custom/).',
  FrontDirection: 'Forward unit vector (default 0, 0, 1 = +Z). Controls placement rotation and thruster direction.',
  Sound: 'Placement sound cue (placeMetal, blockPlaceDefault, blockPlaceHeavy, blockPlaceLight).',
  Recipe: 'Crafting ingredients in item_id:qty format + output count.',
} as const;

export const CONFIG_FIELD_HELP = {
  ModId: 'Unique lowercase mod identifier (e.g. mechworks). Prefixes custom block IDs in saves.',
  ModName: 'Human-readable mod title shown in Spacebox Extensions / Mods menu.',
  Description: 'Short mod summary shown in Spacebox Mod Browser (printable ASCII).',
  Author: 'Creator name shown in Spacebox mod list.',
  Version: 'Semantic version string shown next to ModName (e.g. 1.0.0).',
  Extends: 'Base GameSet id ("default"), "*" for any GameSet, or "empty" for a standalone GameSet.',
} as const;

export const SOUND_PRESETS: readonly string[] = [
  'placeMetal',
  'blockPlaceDefault',
  'blockPlaceHeavy',
  'blockPlaceLight',
];

export const CATEGORY_PRESETS: readonly string[] = [
  'machines',
  'devices',
  'power',
  'ships',
  'weapons',
  'storage',
  'building',
];

import { FieldSchemaRegistry, type FieldHelpDefinitions } from './field-schema';

/** Built-in fallback definitions; a field-help file found next to a loaded GameSet overrides them field by field. */
export const BUILTIN_FIELD_HELP: FieldHelpDefinitions = {
  BlockJSON: { ...BLOCK_FIELD_HELP },
  ModConfig: {
    ...CONFIG_FIELD_HELP,
    OxygenConsumeInterval: 'Seconds between oxygen losses while the player is outside breathable air. 0 = never. Default: 10.',
  },
};

export function createFieldSchemaRegistry(extra?: FieldHelpDefinitions): FieldSchemaRegistry {
  const reg = new FieldSchemaRegistry(BUILTIN_FIELD_HELP);
  if (extra) reg.load(extra);
  return reg;
}
