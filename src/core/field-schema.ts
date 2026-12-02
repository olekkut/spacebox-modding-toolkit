// Schema registry built from a field-help definition file (type -> field -> help text).
// Turns prose into structured hints: description, default value, numeric range, and optionality,
// and resolves nested 0.1.6 section paths (e.g. BlockJSON -> Gravity.BlackHole.Power).
// Pure logic: zero DOM, zero Three.js.

export type FieldHelpDefinitions = Record<string, Record<string, string>>;

export interface FieldSchema {
  type: string;
  field: string;
  description: string;
  default?: string | number | boolean;
  min?: number;
  max?: number;
  /** True when the field may be left out of the JSON (it has a default, or the help says it is optional). */
  optional: boolean;
}

const NUM = '-?\\d+(?:\\.\\d+)?';
const QUOTED_DEFAULT_RE = /\bDefault:?\s*"([^"\r\n]+)"/i;
const SCALAR_DEFAULT_RE = new RegExp(
  `\\bDefault:?\\s*(true|false|${NUM})(?![\\d]|[x×]\\d|\\.\\d|\\s*(?:-|\\.\\.)\\s*\\d)`,
  'i',
);
const STRIP_DEFAULT_RE = new RegExp(
  `\\bDefault:?\\s*(?:"[^"\\r\\n]*"|true|false|\\d+[x×]\\d+(?:[x×]\\d+)?|${NUM}(?:\\s*(?:-|\\.\\.)\\s*${NUM})?)`,
  'gi',
);
const RANGE_RE = new RegExp(
  `(?<![A-Za-z0-9_.])(?:range\\s*)?(${NUM})\\s*(?:-|\\.\\.|to)\\s*(${NUM})(?![A-Za-z0-9_]|[x×]\\d|\\.\\d)`,
  'i',
);

/**
 * Canonical nested section map linking parent JSON schema types and their object/array property names
 * to the child schema type in Spacebox 0.1.5.1 and 0.1.6.
 */
export const NESTED_SCHEMA_SECTIONS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  ModConfig: {
    Lighting: 'Modlighting',
    Modlighting: 'Modlighting',
    Ships: 'ShipPhysicsSettings',
    ShipPhysics: 'ShipPhysicsSettings',
    ItemsOnStart: 'DefaultItem',
  },
  BlockJSON: {
    Textures: 'TextureGroup',
    Sounds: 'SoundGroup',
    Seat: 'SeatJSON',
    OxygenGenerator: 'OxygenGeneratorJSON',
    Door: 'DoorJSON',
    Airlock: 'AirlockJSON',
    Sign: 'SignJSON',
    Neon: 'NeonSignJSON',
    NeonSign: 'NeonSignJSON',
    Frame: 'PictureFrameJSON',
    PictureFrame: 'PictureFrameJSON',
    Charger: 'ChargerJSON',
    Cable: 'CableJSON',
    Generator: 'PowerGeneratorJSON',
    PowerGenerator: 'PowerGeneratorJSON',
    Gravity: 'GravityGeneratorJSON',
    GravityGenerator: 'GravityGeneratorJSON',
    DnaReconstructor: 'DnaReconstructorJSON',
    Explosive: 'ExplosiveJSON',
    Pipe: 'PipeJSON',
    Sorter: 'SorterJSON',
    Disassembler: 'DisassemblerJSON',
    RepairBench: 'RepairBenchJSON',
    Processing: 'ProcessingJSON',
    Consumer: 'ConsumerJSON',
    Dispenser: 'DispenserJSON',
    Assembler: 'AssemblerJSON',
    Thruster: 'ThrusterJSON',
    Console: 'ShipConsoleJSON',
    ShipConsole: 'ShipConsoleJSON',
    Cannon: 'CannonJSON',
    ShipCamera: 'ShipCameraJSON',
    Gyroscope: 'GyroscopeJSON',
    Spotlight: 'SpotlightJSON',
    Tank: 'TankJSON',
    FuelPort: 'FuelPortJSON',
    Repellent: 'RepellentJSON',
    Components: 'BlockComponents',
  },
  TextureGroup: {
    Active: 'FaceTextures',
    Inactive: 'FaceTextures',
    Empty: 'FaceTextures',
    Full: 'FaceTextures',
    EmptyInactive: 'FaceTextures',
  },
  DnaReconstructorJSON: {
    Sounds: 'DnaReconstructorSoundsJSON',
  },
  GravityGeneratorJSON: {
    FallDamage: 'FallDamageJSON',
    Presets: 'GravityPresetJSON',
    BlackHole: 'GravityBlackHoleJSON',
  },
  GravityPresetJSON: {
    FallDamage: 'FallDamageJSON',
  },
  GravityBlackHoleJSON: {
    Explosion: 'ExplosiveJSON',
  },
  ItemJSON: {
    Weapon: 'WeaponItemJSON',
    Drill: 'DrillItemJSON',
    Consumable: 'ConsumableItemJSON',
    Equipment: 'EquipmentJSON',
    MobSpawner: 'MobSpawnerItemJSON',
    RepairTool: 'RepairToolItemJSON',
    Picture: 'PictureItemJSON',
    Locator: 'LocatorItemJSON',
    Melee: 'MeleeItemJSON',
    RepairMaterials: 'RepairMaterialJSON',
    Flashlight: 'FlashlightSettings',
    Radar: 'RadarSettings',
    Boost: 'BoostJSON',
    Charge: 'WeaponChargeJSON',
    Homing: 'WeaponHomingJSON',
  },
  WeaponItemJSON: {
    Charge: 'WeaponChargeJSON',
    Homing: 'WeaponHomingJSON',
  },
  WeaponChargeJSON: {
    Power: 'ChargeRangeJSON',
    Damage: 'ChargeRangeJSON',
    BlockDamage: 'ChargeRangeJSON',
    Speed: 'ChargeRangeJSON',
    Recoil: 'ChargeRangeJSON',
    Pitch: 'ChargeRangeJSON',
  },
  ConsumableItemJSON: {
    Boost: 'BoostJSON',
  },
  EquipmentJSON: {
    Flashlight: 'FlashlightSettings',
    Radar: 'RadarSettings',
  },
  ProjectileJSON: {
    Emp: 'ProjectileEmpJSON',
  },
  MobJSON: {
    Variants: 'MobVariantJSON',
    Beam: 'MobBeamJSON',
    Spawn: 'MobSpawnJSON',
    Sounds: 'MobSoundsJSON',
    DeathParticles: 'MobDeathParticlesJSON',
    StunParticles: 'MobDeathParticlesJSON',
    AlertParticles: 'MobDeathParticlesJSON',
    LaunchParticles: 'MobDeathParticlesJSON',
    Gun: 'MobGunJSON',
    Combat: 'MobCombatJSON',
    Glow: 'MobGlowJSON',
    Parts: 'MobPartJSON',
    Launcher: 'MobLauncherJSON',
    Homing: 'MobHomingJSON',
  },
  MobVariantJSON: {
    Parts: 'MobPartJSON',
  },
  MobPartJSON: {
    Pivot: 'MobVectorJSON',
    FoldedOffset: 'MobVectorJSON',
    FoldedRotation: 'MobVectorJSON',
    Rotation: 'MobVectorJSON',
    OpenRotation: 'MobVectorJSON',
    ClosedRotation: 'MobVectorJSON',
  },
  MobGunJSON: {
    MuzzleOffset: 'MobVectorJSON',
  },
  MobLauncherJSON: {
    Offset: 'MobVectorJSON',
  },
  SpawnParametersJSON: {
    GiveItemsOnStart: 'DefaultItem',
    SpawnSettings: 'PlayerSpawnJSON',
  },
  GameModeJSON: {
    Rules: 'GameModeRulesJSON',
  },
  GameModeRulesJSON: {
    StartItems: 'DefaultItem',
  },
  StartPresetJSON: {
    StartItems: 'DefaultItem',
    WorldSettings: 'WorldRulesData',
  },
  WorldRulesData: {
    Gameplay: 'ServerRules',
  },
  AsteroidJSON: {
    WormSettings: 'WormSettingsJSON',
    Cavities: 'AsteroidCavitiesJSON',
    Shape: 'AsteroidShapeJSON',
    Layers: 'AsteroidLayerJSON',
    Mobs: 'AsteroidMobJSON',
  },
  AsteroidShapeJSON: {
    Lobes: 'AsteroidLobesJSON',
    Double: 'AsteroidDoubleJSON',
    Torus: 'AsteroidTorusJSON',
    Bite: 'AsteroidBiteJSON',
    Craters: 'AsteroidCratersJSON',
  },
  AsteroidLayerJSON: {
    Veins: 'AsteroidVeinJSON',
  },
  BiomeJSON: {
    WormSettings: 'WormSettingsJSON',
  },
  GeneratorJSON: {
    PlayerSpawn: 'PlayerSpawnJSON',
    Spacers: 'SpacerSpawnJSON',
    Structures: 'StructureRuleJSON',
  },
  StructureRuleJSON: {
    Fog: 'StructureFogJSON',
  },
  StructureJSON: {
    Palette: 'StructurePaletteJSON',
    Slots: 'StructureSlotJSON',
  },
  StructureSlotJSON: {
    Pool: 'StructurePoolJSON',
  },
  StructurePoolJSON: {
    Pieces: 'StructurePoolPieceJSON',
  },
  RecipesJSON: {
    RecipeCatalog: 'RecipejSONType',
  },
  RecipejSONType: {
    Recipes: 'RecipeJSON',
  },
  RecipeJSON: {
    Ingredient: 'ingredient',
    Product: 'product',
  },
  BlueprintJSON: {
    Ingredients: 'ingredient',
    Product: 'product',
  },
  CraftingJSON: {
    Categories: 'CraftingCategory',
    Blueprints: 'BlueprintJSON',
  },
  DisassemblyJSON: {
    Items: 'DisassemblyItemJSON',
  },
  DisassemblyItemJSON: {
    Products: 'DisassemblyProductJSON',
  },
  TutorialJSON: {
    Chapters: 'TutorialChapterJSON',
  },
  TutorialChapterJSON: {
    Reward: 'TutorialRewardJSON',
    Steps: 'TutorialStepJSON',
  },
  TutorialStepJSON: {
    Reward: 'TutorialRewardJSON',
    Tasks: 'TutorialTaskJSON',
  },
  TutorialTaskJSON: {
    Tasks: 'TutorialTaskJSON',
  },
};

function findChildSectionType(parentType: string, segment: string): string | undefined {
  const directMap = NESTED_SCHEMA_SECTIONS[parentType];
  if (!directMap) return undefined;
  if (directMap[segment]) return directMap[segment];
  const lower = segment.toLowerCase();
  for (const [k, target] of Object.entries(directMap)) {
    if (k.toLowerCase() === lower) return target;
  }
  return undefined;
}

/**
 * Walks a dot-separated schema section path (such as `BlockJSON.Gravity.BlackHole` or
 * `Gravity.BlackHole` starting from `BlockJSON`) and returns the resolved schema type name.
 */
export function resolveNestedSchemaType(
  rootType: string,
  sectionSegments: readonly string[],
  knownTypes?: ReadonlySet<string>,
): string {
  let current = rootType.trim();
  for (const rawSeg of sectionSegments) {
    const seg = rawSeg.replace(/\[\d*\]/g, '').trim();
    if (!seg) continue;
    if (!current) {
      if (knownTypes?.has(seg) || NESTED_SCHEMA_SECTIONS[seg]) {
        current = seg;
        continue;
      }
      const asJson = `${seg}JSON`;
      if (knownTypes?.has(asJson) || NESTED_SCHEMA_SECTIONS[asJson]) {
        current = asJson;
        continue;
      }
      current = seg;
      continue;
    }
    const mapped = findChildSectionType(current, seg);
    if (mapped) {
      current = mapped;
      continue;
    }
    if (knownTypes?.has(seg)) {
      current = seg;
      continue;
    }
    const asJson = `${seg}JSON`;
    if (knownTypes?.has(asJson)) {
      current = asJson;
      continue;
    }
  }
  return current;
}

/** Extracts structured hints from one help sentence. */
export function parseFieldHelp(type: string, field: string, text: string): FieldSchema {
  const schema: FieldSchema = { type, field, description: text, optional: /\boptional\b/i.test(text) };
  const qd = QUOTED_DEFAULT_RE.exec(text);
  if (qd && qd[1] !== undefined) {
    schema.default = qd[1];
    schema.optional = true;
  } else {
    const d = SCALAR_DEFAULT_RE.exec(text);
    if (d) {
      const raw = d[1]!.toLowerCase();
      schema.default = raw === 'true' ? true : raw === 'false' ? false : Number(raw);
      schema.optional = true;
    }
  }
  // Ignore "Default 33-45." or "Default 1x1x1" tokens when they describe a default, not a numeric bound.
  const withoutDefault = text.replace(STRIP_DEFAULT_RE, ' ');
  const r = RANGE_RE.exec(withoutDefault);
  if (r) {
    const a = Number(r[1]);
    const b = Number(r[2]);
    if (Number.isFinite(a) && Number.isFinite(b) && a < b) {
      schema.min = a;
      schema.max = b;
    }
  }
  return schema;
}

export class FieldSchemaRegistry {
  private readonly byType = new Map<string, Map<string, FieldSchema>>();

  constructor(defs: FieldHelpDefinitions = {}) {
    this.load(defs);
  }

  /** Adds or replaces definitions; later loads win, so a newer game version's help file overrides built-ins. */
  load(defs: FieldHelpDefinitions): void {
    for (const [type, fields] of Object.entries(defs)) {
      if (!fields || typeof fields !== 'object') continue;
      let m = this.byType.get(type);
      if (!m) {
        m = new Map();
        this.byType.set(type, m);
      }
      for (const [field, text] of Object.entries(fields)) {
        if (typeof text === 'string') m.set(field, parseFieldHelp(type, field, text));
      }
    }
  }

  hasType(type: string): boolean {
    return this.byType.has(type);
  }

  get(type: string, field: string): FieldSchema | undefined {
    const direct = this.byType.get(type)?.get(field);
    if (direct) return direct;
    if (type.includes('.') || field.includes('.')) {
      return this.resolvePath(type, field);
    }
    return undefined;
  }

  /**
   * Resolves a potentially dot-qualified type and/or field path (such as
   * `resolvePath('BlockJSON', 'Gravity.BlackHole.Power')` or `resolvePath('', 'DoorJSON.AutoCloseMode')`).
   */
  resolvePath(rootType: string, rawPath: string): FieldSchema | undefined {
    const cleanRootParts = rootType
      .split('.')
      .map((s) => s.replace(/\[\d*\]/g, '').trim())
      .filter(Boolean);
    const cleanFieldParts = rawPath
      .split('.')
      .map((s) => s.replace(/\[\d*\]/g, '').trim())
      .filter(Boolean);
    if (cleanFieldParts.length === 0) return undefined;

    const known = new Set(this.byType.keys());
    const leafField = cleanFieldParts[cleanFieldParts.length - 1]!;
    const sectionChain = [
      ...(cleanRootParts.length > 1 ? cleanRootParts.slice(1) : []),
      ...cleanFieldParts.slice(0, -1),
    ];
    const startType = cleanRootParts[0] ?? '';
    const resolvedType = resolveNestedSchemaType(startType, sectionChain, known);

    const exact = this.byType.get(resolvedType)?.get(leafField);
    if (exact) return exact;

    const typeMap = this.byType.get(resolvedType);
    if (typeMap) {
      const lowerLeaf = leafField.toLowerCase();
      for (const [k, val] of typeMap.entries()) {
        if (k.toLowerCase() === lowerLeaf) return val;
      }
    }
    return undefined;
  }

  describe(type: string, field: string): string {
    return this.get(type, field)?.description ?? '';
  }

  defaultValue(type: string, field: string): string | number | boolean | undefined {
    return this.get(type, field)?.default;
  }

  isOptional(type: string, field: string): boolean {
    return this.get(type, field)?.optional ?? false;
  }

  /** Clamps a number to the documented range, if one is known. */
  clamp(type: string, field: string, value: number): number {
    const s = this.get(type, field);
    if (!s) return value;
    let v = value;
    if (s.min !== undefined) v = Math.max(s.min, v);
    if (s.max !== undefined) v = Math.min(s.max, v);
    return v;
  }

  types(): string[] {
    return Array.from(this.byType.keys());
  }

  fields(type: string): string[] {
    return Array.from(this.byType.get(type)?.keys() ?? []);
  }
}

/** Parses the text of a field-help file; returns {} when it is not the expected shape. */
export function parseFieldHelpFile(text: string): FieldHelpDefinitions {
  try {
    const raw = JSON.parse(text.replace(/^\uFEFF/, '')) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: FieldHelpDefinitions = {};
    for (const [type, fields] of Object.entries(raw as Record<string, unknown>)) {
      if (fields && typeof fields === 'object' && !Array.isArray(fields)) {
        const m: Record<string, string> = {};
        for (const [k, v] of Object.entries(fields as Record<string, unknown>)) {
          if (typeof v === 'string') m[k] = v;
        }
        out[type] = m;
      }
    }
    return out;
  } catch {
    return {};
  }
}
