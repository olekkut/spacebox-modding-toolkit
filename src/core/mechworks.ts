// olekkut's MechWorks: an original Spacebox v0.1.5 Extension replacing 26 of Default's 1x1x1 functional
// blocks (machines, devices, logistics conduits, storage crates, explosives, ship consoles, camera
// and thruster) with bespoke volumetric .obj meshes and tailored 128x128 industrial textures.
import type { ObjBoundsSpec } from './aeroshapes';
import { DEFAULT_OBJ_SPEC } from './aeroshapes';
import type { MeshBuilder } from './mechworks-mesh';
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
import { buildBlockTextures, mechworksIconPng, type TexTheme } from './mechworks-tex';

export const MECHWORKS_MOD_ID = 'mechworks';
export const MECHWORKS_FOLDER_NAME = "olekkut's MechWorks";
const AUTHOR = 'olekkut';

export interface MechBlockSpec {
  id: string;
  modelName: string;
  texName: string;
  /** Optional explicit FrontDirection override (+Z for upright front-facing consoles/vaults). */
  frontDirection?: { x: number; y: number; z: number };
  buildMesh: () => MeshBuilder;
  theme: TexTheme;
}

import type { RGB } from './gameset';

const BLK: RGB = [28, 30, 34];
const YEL: RGB = [235, 184, 34];
const ORG: RGB = [232, 114, 30];
const WHT: RGB = [220, 224, 228];

export const MECH_SPECS: readonly MechBlockSpec[] = [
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
    Version: '0.1.0',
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

    const patchJson: Record<string, unknown> = {
      ID: s.id,
      Model: `${s.modelName}${spec.modelSuffix}`,
      IsTransparent: true,
      Textures: tex.inactive
        ? { Active: allFaces(s.texName), Inactive: allFaces(`${s.texName}_off`) }
        : { Active: allFaces(s.texName) },
    };
    if (s.frontDirection) patchJson.FrontDirection = s.frontDirection;
    files[`${patchDir}/${s.id}.json`] = toJsonBytes(patchJson);
  }

  return files;
}
