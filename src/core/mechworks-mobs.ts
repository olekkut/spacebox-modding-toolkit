// Procedural Spacebox 0.1.6 mobs generator for olekkut's MechWorks (MW4).
// Generates 12 original industrial sci-fi and biomechanical mobs (10 articulated Parts each,
// 2 weighted body Variants, anti-z-fighting Glow meshes, 128x128 single-tile UV atlases,
// and verified 0.1.6 loot drop tables) in lossless Extension mod layout.
// Pure TypeScript: zero DOM / Three.js / browser storage dependencies.

import type { LootTable } from './loot';
import type { MobGlowJSON, MobJSON, MobPartJSON, MobVariantJSON } from './mobs';
import { CREATURE_MOB_BLUEPRINTS } from './mechworks-mobs-creatures';
import {
  lootIdOf,
  modelPath,
  texPath,
  type MechMobBlueprint,
} from './mechworks-mobs-defs';
import { GUARD_MOB_BLUEPRINTS } from './mechworks-mobs-guards';
import { buildMobTexturePng, MOB_TILES, type MobTexTheme } from './mechworks-mobs-tex';

export { MOB_TILES, type MechMobBlueprint, type MobTexTheme };

export interface MechMobSpec {
  id: string;
  name: string;
  lootId: string;
  modelFile: string;
  variantModelFile: string;
  textureFile: string;
  eyeModelFile?: string;
  thrusterModelFile?: string;
  partFiles: readonly string[];
  mobJson: MobJSON;
  lootTable: LootTable;
  blueprint: MechMobBlueprint;
}

const enc = new TextEncoder();
const toJsonBytes = (v: unknown): Uint8Array => enc.encode(JSON.stringify(v, null, 2) + '\n');
const toTextBytes = (s: string): Uint8Array => enc.encode(s);

const ALL_BLUEPRINTS: readonly MechMobBlueprint[] = [
  ...GUARD_MOB_BLUEPRINTS,
  ...CREATURE_MOB_BLUEPRINTS,
];

function assembleMobSpec(bp: MechMobBlueprint): MechMobSpec {
  const baseModel = modelPath(bp.id);
  const mk2Model = modelPath(bp.id, 'mk2');
  const texture = texPath(bp.id);
  const lootId = lootIdOf(bp.id);
  const eyeFile = bp.eyeGlowMesh ? modelPath(bp.id, 'eye') : undefined;
  const thrusterFile = bp.thrusterGlowMesh ? modelPath(bp.id, 'thrusters') : undefined;

  const partFiles: string[] = [];
  const partsJson: MobPartJSON[] = bp.parts.map((part) => {
    const pFile = modelPath(bp.id, part.slug);
    partFiles.push(pFile);
    return {
      Model: pFile,
      ...part.spec,
    };
  });

  const variantsJson: MobVariantJSON[] = [
    {
      Model: baseModel,
      Weight: bp.variantWeightBase ?? 2,
    },
    {
      Model: mk2Model,
      Weight: bp.variantWeightMk2 ?? 1,
    },
  ];

  let glowJson: MobGlowJSON | undefined;
  if (bp.mob.Glow || eyeFile || thrusterFile) {
    glowJson = {
      ...(eyeFile ? { EyeModel: eyeFile } : {}),
      ...(thrusterFile ? { ThrusterModel: thrusterFile } : {}),
      ...(bp.mob.Glow ?? {}),
    };
  }

  const { Glow: _rawGlow, ...restMob } = bp.mob;
  const mobJson: MobJSON = {
    Id: bp.id,
    Name: bp.name,
    ...restMob,
    Model: baseModel,
    Texture: texture,
    Loot: lootId,
    ...(glowJson ? { Glow: glowJson } : {}),
    Parts: partsJson,
    Variants: variantsJson,
  };

  const lootTable: LootTable = bp.loot.map((entry) => ({ ...entry }));

  return {
    id: bp.id,
    name: bp.name,
    lootId,
    modelFile: baseModel,
    variantModelFile: mk2Model,
    textureFile: texture,
    ...(eyeFile ? { eyeModelFile: eyeFile } : {}),
    ...(thrusterFile ? { thrusterModelFile: thrusterFile } : {}),
    partFiles,
    mobJson,
    lootTable,
    blueprint: bp,
  };
}

export const MECH_MOBS: readonly MechMobSpec[] = ALL_BLUEPRINTS.map(assembleMobSpec);

/**
 * Emits all MechWorks 0.1.6 mob files keyed by path relative to Extension root:
 * - Mobs/<id>.json
 * - Mobs/Models/mw_<id>*.obj (base body, mk2 variant body, 10 articulated parts, glow meshes)
 * - Mobs/Textures/mw_<id>.png (128x128 16-tile procedural UV atlas with 2 px gutters)
 * - Generation/Loot/mw_<id>.json (verified 0.1.6 Default item drop tables)
 */
export function buildMechWorksMobFiles(): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};

  for (const spec of MECH_MOBS) {
    const bp = spec.blueprint;
    files[`Mobs/${spec.id}.json`] = toJsonBytes(spec.mobJson);
    files[spec.textureFile] = buildMobTexturePng(bp.theme);
    files[spec.modelFile] = toTextBytes(bp.bodyMesh.toObj(`mw_${spec.id}`));
    files[spec.variantModelFile] = toTextBytes(bp.variantBodyMesh.toObj(`mw_${spec.id}_mk2`));

    if (spec.eyeModelFile && bp.eyeGlowMesh) {
      files[spec.eyeModelFile] = toTextBytes(bp.eyeGlowMesh.toObj(`mw_${spec.id}_eye`));
    }
    if (spec.thrusterModelFile && bp.thrusterGlowMesh) {
      files[spec.thrusterModelFile] = toTextBytes(bp.thrusterGlowMesh.toObj(`mw_${spec.id}_thrusters`));
    }

    for (let i = 0; i < bp.parts.length; i++) {
      const part = bp.parts[i]!;
      const pFile = spec.partFiles[i]!;
      files[pFile] = toTextBytes(part.mesh.toObj(`mw_${spec.id}_${part.slug}`));
    }

    files[`Generation/Loot/${spec.lootId}.json`] = toJsonBytes(spec.lootTable);
  }

  return files;
}
