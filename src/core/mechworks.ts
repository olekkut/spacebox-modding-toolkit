// olekkut's MechWorks: an original Spacebox 0.1.6 Extension replacing 70 functional Default
// blocks (machines, devices, logistics conduits, storage crates, lockers, explosives, ship
// consoles, gyroscopes, fuel tanks, spotlights, furniture, chargers, terminals, and bio-jars)
// with bespoke volumetric .obj meshes, tailored 128x128 industrial textures, and 12 articulated mobs.
import type { ObjBoundsSpec } from './aeroshapes';
import { DEFAULT_OBJ_SPEC } from './aeroshapes';
import type { RGB } from './gameset';
import type { MeshBuilder } from './mechworks-mesh';
import { MECH_MOBS, buildMechWorksMobFiles } from './mechworks-mobs';
import {
  buildAnalyzer, buildBasicMachine, buildClaimBeacon, buildCraftingTable,
  buildCrusher, buildDisassembler, buildDnaReconstructor, buildEnhancedCrusher,
  buildEnhancedFurnace, buildFurnace, buildGravityGenerator, buildOxygenGenerator,
  buildRadar,
} from './mechworks-models-a';
import {
  buildAluminiumCrate, buildCannonConsole, buildCobaltBomb,
  buildIronCrate, buildItemPipe, buildItemPipeMerger, buildItemPipeStraight,
  buildSafe, buildShipCamera, buildShipConsole, buildThrusterWeak,
  buildTitaniumCrate, buildUraniumBomb,
} from './mechworks-models-b';
import {
  buildArmoredAluminiumCrate, buildArmoredIronCrate, buildArmoredTitaniumCrate,
  buildAssembler, buildCobaltMiningBomb, buildEnhancedAssembler, buildItemSorter,
  buildParasiteRepellent, buildPersonnelLocker, buildRepairBench, buildThuliumBomb,
  buildWaypointBeacon,
} from './mechworks-models-c';
import {
  buildCannonConsoleLarge, buildFuelPort, buildFuelTankLarge, buildFuelTankMedium,
  buildFuelTankSmall, buildGyroscopeHeavy, buildGyroscopeLight, buildGyroscopeStandard,
  buildShipConsoleLarge, buildSpotlightLarge, buildSpotlightSmall, buildWideControlConsole,
} from './mechworks-models-d';
import {
  buildAluminiumTable, buildBed, buildCactusJar, buildChair, buildDeadPlant,
  buildFlowerJar, buildFlowerJarVariant, buildFlowerJarYellow, buildHealthCharger,
  buildIronChair, buildIronTable, buildOxygenCharger, buildPowerCharger,
  buildStationControlConsole, buildTargetingDisplay, buildTeleporterPad,
  buildTitaniumChair, buildTitaniumTable, buildVendingMachine, buildWeaponsStationPanel,
} from './mechworks-models-e';
import { buildBlockTextures, mechworksIconPng, type TexTheme } from './mechworks-tex';

export { MECH_MOBS, buildMechWorksMobFiles };
export const MECHWORKS_MOD_ID = 'mechworks';
export const MECHWORKS_FOLDER_NAME = "olekkut's MechWorks";
const AUTHOR = 'olekkut';

export interface MechBlockSpec {
  id: string;
  modelName: string;
  texName: string;
  /** World cell footprint [sx, sy, sz] (defaults to [1, 1, 1]). */
  size?: readonly [number, number, number];
  /** Optional explicit FrontDirection override (+Z for upright consoles/vaults, +Y for hull/wall ports). */
  frontDirection?: { x: number; y: number; z: number };
  /** Optional multi-state texture schema matching Default 0.1.6 block states. */
  texStates?: 'standard' | 'oxygen_generator' | 'fuel_tank';
  buildMesh: () => MeshBuilder;
  theme: TexTheme;
}

const BLK: RGB = [28, 30, 34];
const YEL: RGB = [235, 184, 34];
const ORG: RGB = [232, 114, 30];
const WHT: RGB = [220, 224, 228];

/** Baseline 26 single-cell functional blocks present in Spacebox 0.1.5.1 and retained in 0.1.6. */
export const MECH_SPECS_015: readonly MechBlockSpec[] = [
  // ---------- Machines (8) ----------
  {
    id: 'crafting_table',
    modelName: 'mw_crafting_table',
    texName: 'mwCraftingTable',
    buildMesh: buildCraftingTable,
    theme: {
      seed: 101,
      frame: [78, 86, 98], casing: [118, 126, 136], dark: [40, 44, 50],
      pipe: [184, 152, 86], drum: [96, 108, 124], accent: [152, 104, 64],
      hazard: [YEL, BLK], glow: [70, 220, 255],
      drumStyle: 'tank', displayStyle: 'crt', glassStyle: 'holo',
      hasInactive: false, hasEmission: true,
    },
  },
  {
    id: 'basic_machine',
    modelName: 'mw_basic_machine',
    texName: 'mwBasicMachine',
    buildMesh: buildBasicMachine,
    theme: {
      seed: 102,
      frame: [84, 92, 102], casing: [112, 118, 126], dark: [44, 48, 54],
      pipe: [148, 154, 162], drum: [98, 104, 114], accent: [188, 138, 48],
      hazard: [YEL, BLK], glow: [120, 200, 220],
      drumStyle: 'corrugated', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'furnace',
    modelName: 'mw_furnace',
    texName: 'mwFurnace',
    buildMesh: buildFurnace,
    theme: {
      seed: 103,
      frame: [72, 74, 80], casing: [114, 102, 96], dark: [36, 32, 34],
      pipe: [164, 112, 74], drum: [90, 86, 88], accent: [204, 106, 42],
      hazard: [ORG, BLK], glow: [255, 136, 36],
      drumStyle: 'tank', displayStyle: 'furnace', glassStyle: 'ember',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'enhanced_furnace',
    modelName: 'mw_enhanced_furnace',
    texName: 'mwEnhancedFurnace',
    buildMesh: buildEnhancedFurnace,
    theme: {
      seed: 104,
      frame: [64, 70, 82], casing: [122, 128, 138], dark: [34, 36, 42],
      pipe: [198, 132, 72], drum: [206, 118, 58], accent: [242, 154, 46],
      hazard: [ORG, BLK], glow: [255, 178, 56],
      drumStyle: 'coil', displayStyle: 'crt', glassStyle: 'ember',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'crusher',
    modelName: 'mw_crusher',
    texName: 'mwCrusher',
    buildMesh: buildCrusher,
    theme: {
      seed: 105,
      frame: [76, 82, 90], casing: [124, 128, 134], dark: [38, 40, 44],
      pipe: [152, 158, 166], drum: [148, 154, 164], accent: [216, 158, 36],
      hazard: [YEL, BLK], glow: [255, 198, 52],
      drumStyle: 'teeth', displayStyle: 'crt', glassStyle: 'viewport',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'enhanced_crusher',
    modelName: 'mw_enhanced_crusher',
    texName: 'mwEnhancedCrusher',
    buildMesh: buildEnhancedCrusher,
    theme: {
      seed: 106,
      frame: [68, 76, 88], casing: [110, 122, 138], dark: [32, 36, 44],
      pipe: [188, 148, 62], drum: [158, 164, 176], accent: [236, 128, 38],
      hazard: [ORG, BLK], glow: [255, 152, 48],
      drumStyle: 'teeth', displayStyle: 'crt', glassStyle: 'viewport',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'disassembler',
    modelName: 'mw_disassembler',
    texName: 'mwDisassembler',
    buildMesh: buildDisassembler,
    theme: {
      seed: 107,
      frame: [70, 78, 86], casing: [108, 114, 122], dark: [34, 38, 42],
      pipe: [176, 144, 68], drum: [94, 102, 112], accent: [208, 84, 52],
      hazard: [YEL, BLK], glow: [110, 245, 130],
      drumStyle: 'lattice', displayStyle: 'visor', glassStyle: 'viewport',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'analyzer',
    modelName: 'mw_analyzer',
    texName: 'mwAnalyzer',
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildAnalyzer,
    theme: {
      seed: 108,
      frame: [82, 92, 104], casing: [148, 156, 168], dark: [36, 42, 48],
      pipe: [164, 174, 184], drum: [112, 124, 136], accent: [74, 176, 132],
      hazard: [YEL, BLK], glow: [78, 244, 156],
      drumStyle: 'tank', displayStyle: 'crt', glassStyle: 'cryo',
      hasInactive: true, hasEmission: true,
    },
  },

  // ---------- Devices (5) ----------
  {
    id: 'oxygen_generator',
    modelName: 'mw_oxygen_generator',
    texName: 'mwOxygenGen',
    frontDirection: { x: 0, y: 0, z: 1 },
    texStates: 'oxygen_generator',
    buildMesh: buildOxygenGenerator,
    theme: {
      seed: 201,
      frame: [78, 92, 106], casing: [152, 166, 180], dark: [32, 40, 48],
      pipe: [110, 178, 206], drum: [174, 186, 198], accent: [48, 172, 214],
      hazard: [[52, 186, 224], WHT], glow: [72, 232, 255],
      drumStyle: 'tank', displayStyle: 'spinner', glassStyle: 'cryo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'gravity_generator',
    modelName: 'mw_gravity_generator',
    texName: 'mwGravityGen',
    buildMesh: buildGravityGenerator,
    theme: {
      seed: 202,
      frame: [66, 74, 96], casing: [108, 118, 148], dark: [28, 32, 46],
      pipe: [116, 134, 198], drum: [92, 108, 164], accent: [98, 138, 242],
      hazard: [[88, 148, 255], BLK], glow: [112, 186, 255],
      drumStyle: 'coil', displayStyle: 'graviton', glassStyle: 'holo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'dna_reconstructor',
    modelName: 'mw_dna_reconstructor',
    texName: 'mwDnaRecon',
    buildMesh: buildDnaReconstructor,
    theme: {
      seed: 203,
      frame: [84, 94, 102], casing: [168, 178, 184], dark: [30, 42, 40],
      pipe: [94, 184, 152], drum: [120, 160, 148], accent: [64, 204, 138],
      hazard: [[68, 212, 132], WHT], glow: [74, 252, 154],
      drumStyle: 'tank', displayStyle: 'crt', glassStyle: 'cryo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'radar',
    modelName: 'mw_radar',
    texName: 'mwRadar',
    buildMesh: buildRadar,
    theme: {
      seed: 204,
      frame: [74, 84, 78], casing: [118, 128, 122], dark: [32, 38, 34],
      pipe: [152, 162, 156], drum: [176, 184, 180], accent: [86, 188, 118],
      hazard: [YEL, BLK], glow: [82, 248, 128],
      drumStyle: 'tank', displayStyle: 'radar', glassStyle: 'lens',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'claim_beacon',
    modelName: 'mw_claim_beacon',
    texName: 'mwClaimBeacon',
    buildMesh: buildClaimBeacon,
    theme: {
      seed: 205,
      frame: [82, 88, 98], casing: [132, 142, 156], dark: [36, 40, 48],
      pipe: [176, 184, 196], drum: [116, 126, 142], accent: [238, 178, 48],
      hazard: [YEL, BLK], glow: [255, 214, 78],
      drumStyle: 'nozzle', displayStyle: 'graviton', glassStyle: 'holo',
      hasInactive: false, hasEmission: true,
    },
  },

  // ---------- Logistics (3) ----------
  {
    id: 'item_pipe',
    modelName: 'mw_item_pipe',
    texName: 'mwItemPipe',
    buildMesh: buildItemPipe,
    theme: {
      seed: 301,
      frame: [74, 82, 92], casing: [116, 126, 138], dark: [36, 40, 46],
      pipe: [172, 142, 82], drum: [128, 136, 146], accent: [224, 148, 42],
      hazard: [ORG, BLK], glow: [88, 224, 156],
      drumStyle: 'tank', displayStyle: 'chevron', glassStyle: 'viewport',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'item_pipe_straight',
    modelName: 'mw_item_pipe_straight',
    texName: 'mwItemPipeStraight',
    buildMesh: buildItemPipeStraight,
    theme: {
      seed: 302,
      frame: [74, 82, 92], casing: [118, 128, 140], dark: [36, 40, 46],
      pipe: [164, 144, 92], drum: [132, 140, 152], accent: [212, 154, 46],
      hazard: [ORG, BLK], glow: [88, 224, 156],
      drumStyle: 'tank', displayStyle: 'chevron', glassStyle: 'cryo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'item_pipe_merger',
    modelName: 'mw_item_pipe_merger',
    texName: 'mwItemPipeMerger',
    buildMesh: buildItemPipeMerger,
    theme: {
      seed: 303,
      frame: [74, 82, 92], casing: [112, 124, 138], dark: [34, 38, 44],
      pipe: [182, 138, 72], drum: [126, 134, 146], accent: [232, 136, 38],
      hazard: [ORG, BLK], glow: [88, 224, 156],
      drumStyle: 'tank', displayStyle: 'chevron', glassStyle: 'viewport',
      hasInactive: true, hasEmission: true,
    },
  },

  // ---------- Crates (4) ----------
  {
    id: 'basic_aluminium_crate',
    modelName: 'mw_alu_crate',
    texName: 'mwAluCrate',
    buildMesh: buildAluminiumCrate,
    theme: {
      seed: 401,
      frame: [148, 156, 166], casing: [186, 194, 204], dark: [76, 82, 90],
      pipe: [168, 174, 184], drum: [176, 184, 194], accent: [96, 124, 156],
      hazard: [YEL, BLK], glow: [180, 220, 240],
      drumStyle: 'corrugated', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'basic_iron_crate',
    modelName: 'mw_iron_crate',
    texName: 'mwIronCrate',
    buildMesh: buildIronCrate,
    theme: {
      seed: 402,
      frame: [92, 96, 102], casing: [132, 128, 124], dark: [48, 48, 52],
      pipe: [146, 142, 136], drum: [118, 114, 110], accent: [178, 134, 62],
      hazard: [YEL, BLK], glow: [220, 180, 80],
      drumStyle: 'corrugated', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'basic_titanium_crate',
    modelName: 'mw_titanium_crate',
    texName: 'mwTitaniumCrate',
    buildMesh: buildTitaniumCrate,
    theme: {
      seed: 403,
      frame: [84, 96, 118], casing: [118, 132, 158], dark: [42, 48, 60],
      pipe: [142, 156, 182], drum: [108, 122, 148], accent: [88, 174, 224],
      hazard: [YEL, BLK], glow: [84, 212, 255],
      drumStyle: 'corrugated', displayStyle: 'visor', glassStyle: 'viewport',
      hasInactive: false, hasEmission: true,
    },
  },
  {
    id: 'safe',
    modelName: 'mw_safe',
    texName: 'mwSafe',
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildSafe,
    theme: {
      seed: 404,
      frame: [68, 74, 82], casing: [94, 102, 112], dark: [36, 40, 46],
      pipe: [146, 154, 164], drum: [86, 94, 104], accent: [198, 166, 78],
      hazard: [YEL, BLK], glow: [96, 240, 144],
      drumStyle: 'vault', displayStyle: 'keypad', glassStyle: 'viewport',
      hasInactive: false, hasEmission: true,
    },
  },

  // ---------- Explosives (2) ----------
  {
    id: 'cobalt_bomb',
    modelName: 'mw_cobalt_bomb',
    texName: 'mwCobaltBomb',
    buildMesh: buildCobaltBomb,
    theme: {
      seed: 501,
      frame: [66, 74, 86], casing: [96, 114, 138], dark: [34, 40, 48],
      pipe: [120, 142, 168], drum: [64, 114, 182], accent: [52, 156, 232],
      hazard: [YEL, BLK], glow: [255, 76, 62],
      drumStyle: 'warhead', displayStyle: 'visor', glassStyle: 'viewport',
      hasInactive: false, hasEmission: true,
    },
  },
  {
    id: 'uranium_bomb',
    modelName: 'mw_uranium_bomb',
    texName: 'mwUraniumBomb',
    buildMesh: buildUraniumBomb,
    theme: {
      seed: 502,
      frame: [70, 74, 72], casing: [108, 114, 102], dark: [34, 38, 34],
      pipe: [148, 156, 138], drum: [124, 134, 108], accent: [228, 198, 34],
      hazard: [YEL, BLK], glow: [118, 255, 76],
      drumStyle: 'warhead', displayStyle: 'visor', glassStyle: 'cryo',
      hasInactive: false, hasEmission: true,
    },
  },

  // ---------- Ships: Control, Thruster, Camera (4) ----------
  {
    id: 'ship_console',
    modelName: 'mw_ship_console',
    texName: 'mwShipConsole',
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildShipConsole,
    theme: {
      seed: 601,
      frame: [66, 74, 88], casing: [98, 108, 126], dark: [32, 36, 44],
      pipe: [148, 158, 174], drum: [84, 94, 110], accent: [68, 162, 224],
      hazard: [YEL, BLK], glow: [74, 218, 255],
      drumStyle: 'corrugated', displayStyle: 'crt', glassStyle: 'holo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'cannon_console',
    modelName: 'mw_cannon_console',
    texName: 'mwCannonConsole',
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildCannonConsole,
    theme: {
      seed: 602,
      frame: [72, 74, 78], casing: [104, 102, 100], dark: [36, 34, 36],
      pipe: [158, 148, 138], drum: [90, 88, 86], accent: [224, 96, 48],
      hazard: [ORG, BLK], glow: [255, 138, 48],
      drumStyle: 'corrugated', displayStyle: 'radar', glassStyle: 'holo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'ship_camera',
    modelName: 'mw_ship_camera',
    texName: 'mwShipCamera',
    buildMesh: buildShipCamera,
    theme: {
      seed: 603,
      frame: [76, 84, 94], casing: [132, 140, 152], dark: [32, 36, 42],
      pipe: [162, 170, 182], drum: [86, 94, 106], accent: [218, 156, 46],
      hazard: [YEL, BLK], glow: [72, 226, 255],
      drumStyle: 'nozzle', displayStyle: 'visor', glassStyle: 'lens',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'thruster_weak',
    modelName: 'mw_thruster_weak',
    texName: 'mwThrusterWeak',
    buildMesh: buildThrusterWeak,
    theme: {
      seed: 604,
      frame: [74, 78, 86], casing: [118, 122, 132], dark: [34, 36, 42],
      pipe: [196, 138, 76], drum: [94, 98, 108], accent: [226, 138, 44],
      hazard: [ORG, BLK], glow: [96, 208, 255],
      drumStyle: 'nozzle', displayStyle: 'thruster', glassStyle: 'ember',
      hasInactive: true, hasEmission: true,
    },
  },
];

/** 44 new functional, ship, station, furniture, and hydroponic blocks added in Spacebox 0.1.6. */
export const MECH_SPECS_016_NEW: readonly MechBlockSpec[] = [
  // ---------- 0.1.6 Machines (4) ----------
  {
    id: 'assembler',
    modelName: 'mw_assembler',
    texName: 'mwAssembler',
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildAssembler,
    theme: {
      seed: 109,
      frame: [72, 82, 96], casing: [118, 130, 144], dark: [36, 40, 48],
      pipe: [164, 174, 186], drum: [98, 110, 126], accent: [64, 158, 224],
      hazard: [YEL, BLK], glow: [74, 218, 255],
      drumStyle: 'tank', displayStyle: 'crt', glassStyle: 'viewport',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'enhanced_assembler',
    modelName: 'mw_enhanced_assembler',
    texName: 'mwEnhancedAssembler',
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildEnhancedAssembler,
    theme: {
      seed: 110,
      frame: [64, 74, 92], casing: [138, 148, 164], dark: [30, 34, 44],
      pipe: [198, 162, 86], drum: [112, 126, 148], accent: [236, 174, 54],
      hazard: [ORG, BLK], glow: [96, 242, 228],
      drumStyle: 'coil', displayStyle: 'spinner', glassStyle: 'holo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'repair_bench',
    modelName: 'mw_repair_bench',
    texName: 'mwRepairBench',
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildRepairBench,
    theme: {
      seed: 111,
      frame: [76, 80, 78], casing: [114, 120, 112], dark: [38, 40, 38],
      pipe: [168, 138, 84], drum: [134, 138, 144], accent: [214, 138, 46],
      hazard: [YEL, BLK], glow: [180, 210, 140],
      drumStyle: 'teeth', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'parasite_repellent',
    modelName: 'mw_parasite_repellent',
    texName: 'mwParasiteRepellent',
    buildMesh: buildParasiteRepellent,
    theme: {
      seed: 112,
      frame: [68, 82, 76], casing: [112, 132, 120], dark: [30, 38, 34],
      pipe: [152, 176, 158], drum: [88, 116, 102], accent: [168, 224, 68],
      hazard: [[164, 232, 62], BLK], glow: [156, 255, 84],
      drumStyle: 'coil', displayStyle: 'radar', glassStyle: 'cryo',
      hasInactive: false, hasEmission: true,
    },
  },

  // ---------- 0.1.6 Devices (1) ----------
  {
    id: 'waypoint_beacon',
    modelName: 'mw_waypoint_beacon',
    texName: 'mwWaypointBeacon',
    buildMesh: buildWaypointBeacon,
    theme: {
      seed: 206,
      frame: [76, 86, 100], casing: [142, 154, 168], dark: [34, 40, 48],
      pipe: [176, 186, 198], drum: [108, 124, 144], accent: [242, 128, 44],
      hazard: [ORG, WHT], glow: [76, 236, 255],
      drumStyle: 'tank', displayStyle: 'radar', glassStyle: 'lens',
      hasInactive: false, hasEmission: true,
    },
  },

  // ---------- 0.1.6 Logistics (1) ----------
  {
    id: 'item_sorter',
    modelName: 'mw_item_sorter',
    texName: 'mwItemSorter',
    buildMesh: buildItemSorter,
    theme: {
      seed: 304,
      frame: [72, 78, 94], casing: [116, 124, 142], dark: [34, 38, 48],
      pipe: [178, 148, 84], drum: [124, 132, 152], accent: [176, 116, 238],
      hazard: [YEL, BLK], glow: [198, 132, 255],
      drumStyle: 'lattice', displayStyle: 'chevron', glassStyle: 'holo',
      hasInactive: true, hasEmission: true,
    },
  },

  // ---------- 0.1.6 Armored Crates & Lockers (4) ----------
  {
    id: 'armored_aluminium_crate',
    modelName: 'mw_armored_alu_crate',
    texName: 'mwArmoredAluCrate',
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildArmoredAluminiumCrate,
    theme: {
      seed: 405,
      frame: [122, 132, 144], casing: [168, 178, 190], dark: [62, 68, 76],
      pipe: [152, 162, 174], drum: [146, 156, 168], accent: [78, 138, 184],
      hazard: [YEL, BLK], glow: [170, 214, 240],
      drumStyle: 'vault', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'armored_iron_crate',
    modelName: 'mw_armored_iron_crate',
    texName: 'mwArmoredIronCrate',
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildArmoredIronCrate,
    theme: {
      seed: 406,
      frame: [74, 78, 84], casing: [112, 108, 104], dark: [38, 38, 42],
      pipe: [138, 132, 126], drum: [96, 94, 92], accent: [194, 128, 52],
      hazard: [ORG, BLK], glow: [220, 164, 72],
      drumStyle: 'vault', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'armored_titanium_crate',
    modelName: 'mw_armored_titanium_crate',
    texName: 'mwArmoredTitaniumCrate',
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildArmoredTitaniumCrate,
    theme: {
      seed: 407,
      frame: [68, 82, 106], casing: [104, 120, 148], dark: [34, 40, 54],
      pipe: [136, 152, 180], drum: [92, 108, 136], accent: [72, 178, 232],
      hazard: [YEL, BLK], glow: [84, 216, 255],
      drumStyle: 'vault', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'personnel_locker',
    modelName: 'mw_personnel_locker',
    texName: 'mwPersonnelLocker',
    size: [1, 2, 1],
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildPersonnelLocker,
    theme: {
      seed: 408,
      frame: [74, 84, 94], casing: [116, 128, 138], dark: [38, 44, 50],
      pipe: [162, 170, 178], drum: [98, 110, 120], accent: [76, 152, 168],
      hazard: [YEL, BLK], glow: [140, 210, 220],
      drumStyle: 'corrugated', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },

  // ---------- 0.1.6 Explosives (2) ----------
  {
    id: 'cobalt_mining_bomb',
    modelName: 'mw_cobalt_mining_bomb',
    texName: 'mwCobaltMiningBomb',
    buildMesh: buildCobaltMiningBomb,
    theme: {
      seed: 503,
      frame: [72, 78, 88], casing: [112, 126, 146], dark: [36, 40, 48],
      pipe: [146, 158, 174], drum: [58, 108, 176], accent: [236, 176, 38],
      hazard: [YEL, BLK], glow: [245, 186, 52],
      drumStyle: 'warhead', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'thulium_bomb',
    modelName: 'mw_thulium_bomb',
    texName: 'mwThuliumBomb',
    buildMesh: buildThuliumBomb,
    theme: {
      seed: 504,
      frame: [68, 66, 76], casing: [106, 98, 114], dark: [34, 32, 40],
      pipe: [154, 148, 162], drum: [138, 68, 104], accent: [224, 92, 136],
      hazard: [ORG, BLK], glow: [255, 102, 154],
      drumStyle: 'warhead', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },

  // ---------- 0.1.6 Ships: Wide Consoles, Gyroscopes, Fuel, Spotlights (12) ----------
  {
    id: 'ship_console_large',
    modelName: 'mw_ship_console_large',
    texName: 'mwShipConsoleLarge',
    size: [2, 1, 1],
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildShipConsoleLarge,
    theme: {
      seed: 605,
      frame: [62, 72, 88], casing: [96, 110, 130], dark: [30, 34, 44],
      pipe: [146, 158, 176], drum: [82, 94, 114], accent: [58, 168, 232],
      hazard: [YEL, BLK], glow: [68, 224, 255],
      drumStyle: 'corrugated', displayStyle: 'crt', glassStyle: 'holo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'cannon_console_large',
    modelName: 'mw_cannon_console_large',
    texName: 'mwCannonConsoleLarge',
    size: [2, 1, 1],
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildCannonConsoleLarge,
    theme: {
      seed: 606,
      frame: [68, 70, 74], casing: [102, 98, 96], dark: [34, 32, 34],
      pipe: [154, 144, 134], drum: [88, 84, 82], accent: [232, 88, 44],
      hazard: [ORG, BLK], glow: [255, 124, 44],
      drumStyle: 'vault', displayStyle: 'radar', glassStyle: 'holo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'wide_control_console',
    modelName: 'mw_wide_control_console',
    texName: 'mwWideControlConsole',
    size: [3, 1, 1],
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildWideControlConsole,
    theme: {
      seed: 607,
      frame: [64, 76, 94], casing: [114, 126, 146], dark: [28, 34, 44],
      pipe: [162, 174, 190], drum: [92, 106, 128], accent: [64, 196, 218],
      hazard: [[64, 204, 228], BLK], glow: [78, 246, 238],
      drumStyle: 'tank', displayStyle: 'radar', glassStyle: 'holo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'gyroscope_light',
    modelName: 'mw_gyroscope_light',
    texName: 'mwGyroscopeLight',
    buildMesh: buildGyroscopeLight,
    theme: {
      seed: 608,
      frame: [112, 120, 132], casing: [152, 162, 174], dark: [46, 52, 60],
      pipe: [172, 180, 190], drum: [128, 138, 152], accent: [74, 168, 228],
      hazard: [YEL, BLK], glow: [88, 218, 255],
      drumStyle: 'coil', displayStyle: 'spinner', glassStyle: 'viewport',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'gyroscope_standard',
    modelName: 'mw_gyroscope_standard',
    texName: 'mwGyroscopeStandard',
    buildMesh: buildGyroscopeStandard,
    theme: {
      seed: 609,
      frame: [74, 82, 94], casing: [116, 126, 140], dark: [36, 40, 48],
      pipe: [182, 152, 86], drum: [96, 110, 132], accent: [218, 162, 52],
      hazard: [YEL, BLK], glow: [96, 204, 255],
      drumStyle: 'coil', displayStyle: 'graviton', glassStyle: 'holo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'gyroscope_heavy',
    modelName: 'mw_gyroscope_heavy',
    texName: 'mwGyroscopeHeavy',
    buildMesh: buildGyroscopeHeavy,
    theme: {
      seed: 610,
      frame: [62, 68, 84], casing: [98, 108, 132], dark: [28, 32, 42],
      pipe: [144, 156, 184], drum: [82, 92, 118], accent: [112, 136, 244],
      hazard: [ORG, BLK], glow: [124, 176, 255],
      drumStyle: 'coil', displayStyle: 'graviton', glassStyle: 'holo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'fuel_port',
    modelName: 'mw_fuel_port',
    texName: 'mwFuelPort',
    frontDirection: { x: 0, y: 1, z: 0 },
    buildMesh: buildFuelPort,
    theme: {
      seed: 611,
      frame: [76, 84, 94], casing: [124, 134, 146], dark: [34, 38, 46],
      pipe: [176, 186, 198], drum: [104, 116, 130], accent: [232, 132, 44],
      hazard: [ORG, BLK], glow: [76, 232, 255],
      drumStyle: 'nozzle', displayStyle: 'chevron', glassStyle: 'cryo',
      hasInactive: false, hasEmission: true,
    },
  },
  {
    id: 'fuel_tank_small',
    modelName: 'mw_fuel_tank_small',
    texName: 'mwFuelTankSmall',
    texStates: 'fuel_tank',
    buildMesh: buildFuelTankSmall,
    theme: {
      seed: 612,
      frame: [82, 90, 100], casing: [138, 148, 160], dark: [38, 42, 50],
      pipe: [168, 178, 190], drum: [192, 198, 206], accent: [234, 134, 42],
      hazard: [ORG, WHT], glow: [78, 224, 255],
      drumStyle: 'tank', displayStyle: 'visor', glassStyle: 'cryo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'fuel_tank_medium',
    modelName: 'mw_fuel_tank_medium',
    texName: 'mwFuelTankMedium',
    size: [1, 2, 1],
    texStates: 'fuel_tank',
    buildMesh: buildFuelTankMedium,
    theme: {
      seed: 613,
      frame: [76, 84, 96], casing: [130, 140, 154], dark: [34, 38, 46],
      pipe: [164, 174, 188], drum: [178, 186, 196], accent: [238, 148, 46],
      hazard: [ORG, BLK], glow: [72, 232, 255],
      drumStyle: 'tank', displayStyle: 'visor', glassStyle: 'cryo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'fuel_tank_large',
    modelName: 'mw_fuel_tank_large',
    texName: 'mwFuelTankLarge',
    size: [2, 2, 2],
    texStates: 'fuel_tank',
    buildMesh: buildFuelTankLarge,
    theme: {
      seed: 614,
      frame: [70, 78, 90], casing: [120, 130, 144], dark: [32, 36, 44],
      pipe: [158, 170, 184], drum: [204, 126, 62], accent: [72, 176, 224],
      hazard: [YEL, BLK], glow: [84, 238, 255],
      drumStyle: 'tank', displayStyle: 'visor', glassStyle: 'cryo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'spotlight_small',
    modelName: 'mw_spotlight_small',
    texName: 'mwSpotlightSmall',
    frontDirection: { x: 0, y: 1, z: 0 },
    buildMesh: buildSpotlightSmall,
    theme: {
      seed: 615,
      frame: [72, 78, 88], casing: [114, 122, 134], dark: [32, 36, 42],
      pipe: [158, 166, 178], drum: [92, 98, 110], accent: [226, 176, 56],
      hazard: [YEL, BLK], glow: [248, 244, 212],
      drumStyle: 'nozzle', displayStyle: 'visor', glassStyle: 'lens',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'spotlight_large',
    modelName: 'mw_spotlight_large',
    texName: 'mwSpotlightLarge',
    size: [2, 1, 2],
    frontDirection: { x: 0, y: 1, z: 0 },
    buildMesh: buildSpotlightLarge,
    theme: {
      seed: 616,
      frame: [66, 74, 88], casing: [108, 118, 136], dark: [30, 34, 42],
      pipe: [152, 164, 180], drum: [88, 98, 114], accent: [234, 164, 48],
      hazard: [ORG, BLK], glow: [224, 244, 255],
      drumStyle: 'nozzle', displayStyle: 'visor', glassStyle: 'lens',
      hasInactive: true, hasEmission: true,
    },
  },

  // ---------- 0.1.6 Decor, Furniture, Wall Chargers, Terminals, Vending & Bio-Jars (20) ----------
  {
    id: 'aluminium_table',
    modelName: 'mw_aluminium_table',
    texName: 'mwAluminiumTable',
    buildMesh: buildAluminiumTable,
    theme: {
      seed: 701,
      frame: [146, 154, 164], casing: [184, 192, 202], dark: [74, 80, 88],
      pipe: [168, 176, 186], drum: [172, 180, 190], accent: [98, 134, 168],
      hazard: [YEL, BLK], glow: [180, 220, 240],
      drumStyle: 'tank', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'iron_table',
    modelName: 'mw_iron_table',
    texName: 'mwIronTable',
    buildMesh: buildIronTable,
    theme: {
      seed: 702,
      frame: [86, 88, 94], casing: [126, 122, 118], dark: [44, 44, 48],
      pipe: [144, 138, 132], drum: [112, 108, 104], accent: [176, 128, 62],
      hazard: [YEL, BLK], glow: [210, 170, 80],
      drumStyle: 'corrugated', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'titanium_table',
    modelName: 'mw_titanium_table',
    texName: 'mwTitaniumTable',
    buildMesh: buildTitaniumTable,
    theme: {
      seed: 703,
      frame: [82, 94, 116], casing: [124, 138, 164], dark: [40, 46, 58],
      pipe: [148, 162, 186], drum: [108, 122, 148], accent: [76, 172, 224],
      hazard: [YEL, BLK], glow: [96, 212, 255],
      drumStyle: 'tank', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'chair',
    modelName: 'mw_chair',
    texName: 'mwChair',
    buildMesh: buildChair,
    theme: {
      seed: 704,
      frame: [142, 150, 160], casing: [176, 184, 194], dark: [68, 74, 82],
      pipe: [164, 172, 182], drum: [152, 160, 170], accent: [68, 132, 156],
      hazard: [YEL, BLK], glow: [160, 210, 230],
      drumStyle: 'tank', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'iron_chair',
    modelName: 'mw_iron_chair',
    texName: 'mwIronChair',
    buildMesh: buildIronChair,
    theme: {
      seed: 705,
      frame: [82, 84, 90], casing: [120, 116, 112], dark: [42, 42, 46],
      pipe: [138, 134, 128], drum: [106, 102, 98], accent: [168, 104, 58],
      hazard: [ORG, BLK], glow: [210, 150, 74],
      drumStyle: 'corrugated', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'titanium_chair',
    modelName: 'mw_titanium_chair',
    texName: 'mwTitaniumChair',
    buildMesh: buildTitaniumChair,
    theme: {
      seed: 706,
      frame: [78, 90, 112], casing: [118, 132, 158], dark: [38, 44, 56],
      pipe: [144, 158, 182], drum: [102, 116, 142], accent: [64, 148, 212],
      hazard: [YEL, BLK], glow: [92, 208, 255],
      drumStyle: 'tank', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'bed',
    modelName: 'mw_bed',
    texName: 'mwBed',
    size: [1, 1, 2],
    buildMesh: buildBed,
    theme: {
      seed: 707,
      frame: [84, 92, 104], casing: [176, 182, 190], dark: [42, 48, 56],
      pipe: [152, 160, 170], drum: [132, 140, 150], accent: [62, 114, 168],
      hazard: [YEL, BLK], glow: [140, 190, 230],
      drumStyle: 'corrugated', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'health_charger',
    modelName: 'mw_health_charger',
    texName: 'mwHealthCharger',
    frontDirection: { x: 0, y: 1, z: 0 },
    buildMesh: buildHealthCharger,
    theme: {
      seed: 708,
      frame: [92, 102, 106], casing: [182, 190, 192], dark: [38, 46, 46],
      pipe: [148, 166, 162], drum: [132, 176, 154], accent: [56, 198, 124],
      hazard: [[58, 206, 128], WHT], glow: [72, 252, 146],
      drumStyle: 'tank', displayStyle: 'crt', glassStyle: 'cryo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'oxygen_charger',
    modelName: 'mw_oxygen_charger',
    texName: 'mwOxygenCharger',
    frontDirection: { x: 0, y: 1, z: 0 },
    buildMesh: buildOxygenCharger,
    theme: {
      seed: 709,
      frame: [82, 96, 110], casing: [158, 172, 186], dark: [34, 42, 50],
      pipe: [118, 182, 212], drum: [174, 190, 204], accent: [52, 178, 226],
      hazard: [[56, 188, 232], WHT], glow: [74, 234, 255],
      drumStyle: 'tank', displayStyle: 'spinner', glassStyle: 'cryo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'power_charger',
    modelName: 'mw_power_charger',
    texName: 'mwPowerCharger',
    frontDirection: { x: 0, y: 1, z: 0 },
    buildMesh: buildPowerCharger,
    theme: {
      seed: 710,
      frame: [70, 74, 82], casing: [112, 118, 128], dark: [34, 36, 42],
      pipe: [194, 142, 74], drum: [184, 122, 58], accent: [242, 182, 42],
      hazard: [YEL, BLK], glow: [255, 212, 64],
      drumStyle: 'coil', displayStyle: 'visor', glassStyle: 'holo',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'station_control_console',
    modelName: 'mw_station_control_console',
    texName: 'mwStationControlConsole',
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildStationControlConsole,
    theme: {
      seed: 711,
      frame: [74, 84, 94], casing: [122, 132, 144], dark: [34, 40, 46],
      pipe: [156, 166, 178], drum: [98, 110, 122], accent: [64, 182, 158],
      hazard: [YEL, BLK], glow: [76, 242, 198],
      drumStyle: 'corrugated', displayStyle: 'crt', glassStyle: 'holo',
      hasInactive: false, hasEmission: true,
    },
  },
  {
    id: 'targeting_display',
    modelName: 'mw_targeting_display',
    texName: 'mwTargetingDisplay',
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildTargetingDisplay,
    theme: {
      seed: 712,
      frame: [68, 72, 78], casing: [104, 108, 116], dark: [32, 34, 38],
      pipe: [148, 152, 160], drum: [86, 90, 98], accent: [228, 82, 58],
      hazard: [ORG, BLK], glow: [255, 96, 68],
      drumStyle: 'lattice', displayStyle: 'radar', glassStyle: 'holo',
      hasInactive: false, hasEmission: true,
    },
  },
  {
    id: 'weapons_station_panel',
    modelName: 'mw_weapons_station_panel',
    texName: 'mwWeaponsStationPanel',
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildWeaponsStationPanel,
    theme: {
      seed: 713,
      frame: [72, 76, 70], casing: [108, 114, 102], dark: [34, 36, 32],
      pipe: [156, 150, 132], drum: [92, 96, 86], accent: [224, 112, 46],
      hazard: [YEL, BLK], glow: [255, 84, 56],
      drumStyle: 'vault', displayStyle: 'keypad', glassStyle: 'viewport',
      hasInactive: false, hasEmission: true,
    },
  },
  {
    id: 'teleporter_pad',
    modelName: 'mw_teleporter_pad',
    texName: 'mwTeleporterPad',
    buildMesh: buildTeleporterPad,
    theme: {
      seed: 714,
      frame: [60, 68, 88], casing: [98, 110, 138], dark: [26, 30, 42],
      pipe: [138, 156, 198], drum: [82, 96, 134], accent: [116, 112, 242],
      hazard: [[96, 196, 255], BLK], glow: [112, 232, 255],
      drumStyle: 'coil', displayStyle: 'graviton', glassStyle: 'holo',
      hasInactive: false, hasEmission: true,
    },
  },
  {
    id: 'vending_machine',
    modelName: 'mw_vending_machine',
    texName: 'mwVendingMachine',
    size: [1, 2, 1],
    frontDirection: { x: 0, y: 0, z: 1 },
    buildMesh: buildVendingMachine,
    theme: {
      seed: 715,
      frame: [78, 82, 90], casing: [178, 72, 64], dark: [36, 38, 44],
      pipe: [196, 200, 206], drum: [148, 58, 52], accent: [238, 184, 62],
      hazard: [YEL, WHT], glow: [104, 236, 255],
      drumStyle: 'tank', displayStyle: 'keypad', glassStyle: 'viewport',
      hasInactive: true, hasEmission: true,
    },
  },
  {
    id: 'cactus_jar',
    modelName: 'mw_cactus_jar',
    texName: 'mwCactusJar',
    buildMesh: buildCactusJar,
    theme: {
      seed: 716,
      frame: [92, 100, 108], casing: [146, 154, 162], dark: [68, 52, 38],
      pipe: [94, 146, 78], drum: [218, 96, 84], accent: [76, 158, 72],
      hazard: [YEL, BLK], glow: [120, 220, 120],
      drumStyle: 'corrugated', displayStyle: 'none', glassStyle: 'cryo',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'flower_jar',
    modelName: 'mw_flower_jar',
    texName: 'mwFlowerJar',
    buildMesh: buildFlowerJar,
    theme: {
      seed: 717,
      frame: [94, 102, 110], casing: [150, 158, 166], dark: [66, 50, 36],
      pipe: [74, 148, 72], drum: [236, 192, 54], accent: [214, 58, 68],
      hazard: [YEL, BLK], glow: [240, 110, 120],
      drumStyle: 'tank', displayStyle: 'none', glassStyle: 'cryo',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'flower_jar_variant',
    modelName: 'mw_flower_jar_variant',
    texName: 'mwFlowerJarVariant',
    buildMesh: buildFlowerJarVariant,
    theme: {
      seed: 718,
      frame: [90, 98, 108], casing: [144, 152, 162], dark: [64, 48, 36],
      pipe: [68, 142, 76], drum: [238, 198, 64], accent: [158, 86, 214],
      hazard: [YEL, BLK], glow: [188, 128, 245],
      drumStyle: 'tank', displayStyle: 'none', glassStyle: 'cryo',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'flower_jar_yellow',
    modelName: 'mw_flower_jar_yellow',
    texName: 'mwFlowerJarYellow',
    buildMesh: buildFlowerJarYellow,
    theme: {
      seed: 719,
      frame: [92, 100, 108], casing: [148, 156, 164], dark: [66, 50, 38],
      pipe: [76, 152, 68], drum: [168, 98, 36], accent: [242, 202, 48],
      hazard: [YEL, BLK], glow: [250, 220, 84],
      drumStyle: 'tank', displayStyle: 'none', glassStyle: 'cryo',
      hasInactive: false, hasEmission: false,
    },
  },
  {
    id: 'dead_plant',
    modelName: 'mw_dead_plant',
    texName: 'mwDeadPlant',
    buildMesh: buildDeadPlant,
    theme: {
      seed: 720,
      frame: [84, 82, 80], casing: [138, 96, 74], dark: [82, 68, 52],
      pipe: [132, 112, 86], drum: [112, 94, 72], accent: [148, 124, 94],
      hazard: [YEL, BLK], glow: [160, 140, 110],
      drumStyle: 'corrugated', displayStyle: 'none', glassStyle: 'viewport',
      hasInactive: false, hasEmission: false,
    },
  },
];

/** Complete 70-block MechWorks 0.1.6 block catalog (26 baseline + 44 new 0.1.6 blocks). */
export const MECH_SPECS: readonly MechBlockSpec[] = [...MECH_SPECS_015, ...MECH_SPECS_016_NEW];

const REASON_METAL_CUBE =
  'Structural hull building cube better served by ChromaHull and AeroShapes; non-opaque OBJ patches break greedy hull face culling.';
const REASON_ROCK_CUBE =
  'Masonry rock building cube; non-opaque OBJ patches break greedy terrain and wall face culling.';
const REASON_CONCRETE_CUBE =
  'Structural station building cube or flush wall grate; non-opaque OBJ patches break seamless wall tiling.';
const REASON_TRAVERSAL =
  'Traversal block already backed by a dedicated Default step or rung mesh and collision hull.';
const REASON_DOOR =
  'Animated sliding door handled by the Blast Doors companion mod and Default multi-part door rigs.';
const REASON_AIRLOCK =
  'Animated multi-cell docking airlock using Default synced hatch door leaves.';
const REASON_LIGHT =
  'Small fixture or modular ceiling light outside the MechWorks industrial machinery scope.';
const REASON_SIGN =
  'Dynamic text-rendering sign surface requiring flat UV text projection.';
const REASON_BAIT =
  'Organic consumable creature lure rather than mechanical equipment.';

/** Explicit scope accounting for every Default 0.1.6-added block excluded from MechWorks (80 blocks). */
export const MECHWORKS_016_EXCLUDED_BLOCKS: Readonly<Record<string, string>> = {
  // MetalBlocks (18)
  aluminium_block_heavy_braced: REASON_METAL_CUBE,
  aluminium_block_light_striped: REASON_METAL_CUBE,
  aluminium_block_medium_framed: REASON_METAL_CUBE,
  aluminium_block_medium_quartered: REASON_METAL_CUBE,
  aluminium_block_medium_riveted: REASON_METAL_CUBE,
  aluminium_block_medium_tiled: REASON_METAL_CUBE,
  iron_block_heavy_braced: REASON_METAL_CUBE,
  iron_block_light_striped: REASON_METAL_CUBE,
  iron_block_medium_framed: REASON_METAL_CUBE,
  iron_block_medium_quartered: REASON_METAL_CUBE,
  iron_block_medium_riveted: REASON_METAL_CUBE,
  iron_block_medium_tiled: REASON_METAL_CUBE,
  titanium_block_heavy_braced: REASON_METAL_CUBE,
  titanium_block_light_striped: REASON_METAL_CUBE,
  titanium_block_medium_framed: REASON_METAL_CUBE,
  titanium_block_medium_quartered: REASON_METAL_CUBE,
  titanium_block_medium_riveted: REASON_METAL_CUBE,
  titanium_block_medium_tiled: REASON_METAL_CUBE,

  // RockBlocks (30)
  cobaltite_rock_bricks: REASON_ROCK_CUBE,
  cobaltite_rock_chiseled: REASON_ROCK_CUBE,
  cobaltite_rock_pillar: REASON_ROCK_CUBE,
  cobaltite_rock_polished: REASON_ROCK_CUBE,
  cobaltite_rock_tiles: REASON_ROCK_CUBE,
  dense_ice_rock_bricks: REASON_ROCK_CUBE,
  dense_ice_rock_chiseled: REASON_ROCK_CUBE,
  dense_ice_rock_pillar: REASON_ROCK_CUBE,
  dense_ice_rock_polished: REASON_ROCK_CUBE,
  dense_ice_rock_tiles: REASON_ROCK_CUBE,
  heavy_rock_bricks: REASON_ROCK_CUBE,
  heavy_rock_chiseled: REASON_ROCK_CUBE,
  heavy_rock_pillar: REASON_ROCK_CUBE,
  heavy_rock_polished: REASON_ROCK_CUBE,
  heavy_rock_tiles: REASON_ROCK_CUBE,
  ice_rock_bricks: REASON_ROCK_CUBE,
  ice_rock_chiseled: REASON_ROCK_CUBE,
  ice_rock_pillar: REASON_ROCK_CUBE,
  ice_rock_polished: REASON_ROCK_CUBE,
  ice_rock_tiles: REASON_ROCK_CUBE,
  light_rock_bricks: REASON_ROCK_CUBE,
  light_rock_chiseled: REASON_ROCK_CUBE,
  light_rock_pillar: REASON_ROCK_CUBE,
  light_rock_polished: REASON_ROCK_CUBE,
  light_rock_tiles: REASON_ROCK_CUBE,
  medium_rock_bricks: REASON_ROCK_CUBE,
  medium_rock_chiseled: REASON_ROCK_CUBE,
  medium_rock_pillar: REASON_ROCK_CUBE,
  medium_rock_polished: REASON_ROCK_CUBE,
  medium_rock_tiles: REASON_ROCK_CUBE,

  // Concrete & Traversal (10)
  checkered_floor: REASON_CONCRETE_CUBE,
  concrete: REASON_CONCRETE_CUBE,
  concrete_dark: REASON_CONCRETE_CUBE,
  concrete_panel: REASON_CONCRETE_CUBE,
  concrete_ribbed: REASON_CONCRETE_CUBE,
  pipe_panel: REASON_CONCRETE_CUBE,
  vent_grate: REASON_CONCRETE_CUBE,
  concrete_stairs: REASON_TRAVERSAL,
  iron_stairs: REASON_TRAVERSAL,
  ladder: REASON_TRAVERSAL,

  // Doors & Airlocks (15)
  aluminium_double_door: REASON_DOOR,
  iron_double_door: REASON_DOOR,
  titanium_double_door: REASON_DOOR,
  blast_door: REASON_DOOR,
  power_door: REASON_DOOR,
  security_door: REASON_DOOR,
  slim_aluminium_door: REASON_DOOR,
  slim_iron_door: REASON_DOOR,
  slim_titanium_door: REASON_DOOR,
  small_aluminium_door: REASON_DOOR,
  small_iron_door: REASON_DOOR,
  small_titanium_door: REASON_DOOR,
  docking_airlock: REASON_AIRLOCK,
  large_docking_airlock: REASON_AIRLOCK,
  huge_docking_airlock: REASON_AIRLOCK,

  // Lights (4)
  bio_lamp: REASON_LIGHT,
  ceiling_lamp: REASON_LIGHT,
  glow_stick: REASON_LIGHT,
  light_broken: REASON_LIGHT,

  // Signs (2)
  neon_sign: REASON_SIGN,
  sign_panel: REASON_SIGN,

  // Biological Lure (1)
  ore_bait: REASON_BAIT,
};

const enc = new TextEncoder();
const toJsonBytes = (v: unknown): Uint8Array => enc.encode(JSON.stringify(v, null, 2) + '\n');
const toTextBytes = (s: string): Uint8Array => enc.encode(s);

/** Sets every directional face override so Spacebox never leaks Default's partial face textures. */
const allFaces = (name: string) => ({
  All: name,
  Up: name,
  Down: name,
  Left: name,
  Right: name,
  Forward: name,
  Back: name,
});

/** Builds every file of the olekkut's MechWorks Extension, keyed by path relative to Extension root. */
export function buildMechWorksFiles(spec: ObjBoundsSpec = DEFAULT_OBJ_SPEC): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  files['config.json'] = toJsonBytes({
    ModId: MECHWORKS_MOD_ID,
    ModName: MECHWORKS_FOLDER_NAME,
    Description: 'Volumetric industrial models and textures for functional blocks.',
    Author: AUTHOR,
    Version: '0.1.6',
    MinBaseVersion: '0.1.6',
    Extends: 'default',
    Includes: [],
    ItemsOnStart: [],
  });
  files['icon.png'] = mechworksIconPng();

  for (const s of MECH_SPECS) {
    const mesh = s.buildMesh();
    files[`Models/Blocks/${s.modelName}.obj`] = toTextBytes(mesh.toObj(s.modelName));

    const tex = buildBlockTextures(s.theme);
    const patchDir = `Blocks/Patches/${s.id}`;
    files[`${patchDir}/${s.texName}.png`] = tex.active;
    if (tex.inactive) files[`${patchDir}/${s.texName}_off.png`] = tex.inactive;
    if (tex.emission) files[`${patchDir}/Emissions/${s.texName}.png`] = tex.emission;

    let texturesMap: Record<string, unknown>;
    if (s.texStates === 'oxygen_generator') {
      const emptyTex = buildBlockTextures({
        ...s.theme,
        seed: s.theme.seed + 1000,
        accent: [232, 146, 44],
        glow: [255, 168, 48],
        glassStyle: 'ember',
        hasInactive: false,
        hasEmission: true,
      });
      files[`${patchDir}/${s.texName}_empty.png`] = emptyTex.active;
      if (emptyTex.emission) files[`${patchDir}/Emissions/${s.texName}_empty.png`] = emptyTex.emission;
      texturesMap = {
        Active: allFaces(s.texName),
        Inactive: allFaces(`${s.texName}_off`),
        Empty: allFaces(`${s.texName}_empty`),
        EmptyInactive: allFaces(`${s.texName}_off`),
      };
    } else if (s.texStates === 'fuel_tank') {
      const fullTex = buildBlockTextures({
        ...s.theme,
        seed: s.theme.seed + 1000,
        accent: [64, 214, 142],
        glow: [82, 252, 164],
        hasInactive: false,
        hasEmission: true,
      });
      files[`${patchDir}/${s.texName}_full.png`] = fullTex.active;
      if (fullTex.emission) files[`${patchDir}/Emissions/${s.texName}_full.png`] = fullTex.emission;
      texturesMap = {
        Active: allFaces(s.texName),
        Empty: allFaces(`${s.texName}_off`),
        Full: allFaces(`${s.texName}_full`),
      };
    } else {
      texturesMap = tex.inactive
        ? { Active: allFaces(s.texName), Inactive: allFaces(`${s.texName}_off`) }
        : { Active: allFaces(s.texName) };
    }

    const patchJson: Record<string, unknown> = {
      ID: s.id,
      Model: `${s.modelName}${spec.modelSuffix}`,
      IsTransparent: true,
      Textures: texturesMap,
    };
    if (s.size && (s.size[0] !== 1 || s.size[1] !== 1 || s.size[2] !== 1)) {
      patchJson.Size = { x: s.size[0], y: s.size[1], z: s.size[2] };
    }
    if (s.frontDirection) patchJson.FrontDirection = s.frontDirection;
    files[`${patchDir}/${s.id}.json`] = toJsonBytes(patchJson);
  }

  Object.assign(files, buildMechWorksMobFiles());
  return files;
}
