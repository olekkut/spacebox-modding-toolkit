import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decode } from 'fast-png';
import { describe, expect, it } from 'vitest';
import { rollLootTable } from '../src/core/loot';
import { MECH_SPECS, buildMechWorksFiles } from '../src/core/mechworks';
import {
  MECHWORKS_ATLAS_PX,
  MECHWORKS_TEXEL_DENSITY,
  MECHWORKS_TILE_GUTTER,
  MECHWORKS_TILE_PX,
  MECHWORKS_TILE_SPAN,
} from '../src/core/mechworks-mesh';
import { buildMechWorksMobFiles, MECH_MOBS, MOB_TILES } from '../src/core/mechworks-mobs';
import { resolveMobAsset, SPACEBOX_MOB_BEHAVIOURS, type MobVectorJSON } from '../src/core/mobs';
import { buildMemoryFileSourceFromZip } from '../src/core/remote-gamesets';
import {
  buildWorkspaceFiles,
  buildWorkspaceZip,
  importWorkspaceFromFiles,
} from '../src/core/studio-workspace';
import {
  validateLootTableForVersion,
  validateMobForVersion,
  validateWorkspaceForVersion,
} from '../src/schema/validator';
import { local } from './local-paths';

const dec = new TextDecoder();

const VERIFIED_016_ITEM_IDS = new Set([
  'scrap_alloy',
  'broken_servo',
  'burnt_wiring_bundle',
  'damaged_circuit_board',
  'coolant_canister',
  'cracked_power_cell',
  'sensor_module',
  'old_data_drive',
  'emergency_beacon_core',
  'bent_hull_plate',
  'iron_panels',
  'aluminium_panels',
  'titanium_panels',
  'microchip',
  'energy_cell',
  'thulium_energy_cell',
  'iron_lens',
  'cobalt_lens',
  'thulium_lens',
  'polymer_fiber',
  'polymer_pellets',
  'plastic',
  'glass',
  'uranium_rods',
  'ice_shard',
  'methane_ice_shard',
  'compressed_methane',
  'liquid_hydrogen',
  'parasite_claw',
  'glowing_gland',
  'digestive_sac',
  'swarm_shell_fragment',
  'swarm_gland',
  'swarm_needle_spine',
  'light_rock',
  'medium_rock',
  'heavy_rock',
  'cobaltite_rock',
  'ice_rock',
  'ore_bait',
]);

interface ParsedObj {
  verts: Array<[number, number, number]>;
  uvs: Array<[number, number]>;
  norms: Array<[number, number, number]>;
  groups: Map<string, Array<[[number, number, number], [number, number, number], [number, number, number]]>>;
}

function parseMobObj(text: string): ParsedObj {
  const verts: Array<[number, number, number]> = [];
  const uvs: Array<[number, number]> = [];
  const norms: Array<[number, number, number]> = [];
  const groups = new Map<
    string,
    Array<[[number, number, number], [number, number, number], [number, number, number]]>
  >();
  let curGroup = 'default';

  for (const rawLine of text.split('\n')) {
    if (rawLine.includes('\t')) throw new Error('OBJ line contains tab character');
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('o ')) continue;
    const toks = line.split(' ');
    if (toks.some((t) => t.length === 0)) throw new Error(`Repeated spaces in OBJ line: "${line}"`);
    const head = toks[0];
    if (head === 'v') {
      if (toks.length !== 4) throw new Error(`Malformed v line: "${line}"`);
      verts.push([Number(toks[1]), Number(toks[2]), Number(toks[3])]);
    } else if (head === 'vt') {
      if (toks.length !== 3) throw new Error(`Malformed vt line: "${line}"`);
      uvs.push([Number(toks[1]), Number(toks[2])]);
    } else if (head === 'vn') {
      if (toks.length !== 4) throw new Error(`Malformed vn line: "${line}"`);
      norms.push([Number(toks[1]), Number(toks[2]), Number(toks[3])]);
    } else if (head === 'g') {
      if (toks.length !== 2) throw new Error(`Malformed g line: "${line}"`);
      curGroup = toks[1]!;
      if (!groups.has(curGroup)) groups.set(curGroup, []);
    } else if (head === 'f') {
      if (toks.length !== 4) throw new Error(`Non-triangle f line: "${line}"`);
      const tri = toks.slice(1).map((corner) => {
        const idx = corner.split('/').map(Number);
        if (idx.length !== 3 || !idx.every((n) => Number.isInteger(n) && n >= 1)) {
          throw new Error(`Malformed face corner "${corner}"`);
        }
        return [idx[0]!, idx[1]!, idx[2]!] as [number, number, number];
      }) as [[number, number, number], [number, number, number], [number, number, number]];
      if (!groups.has(curGroup)) groups.set(curGroup, []);
      groups.get(curGroup)!.push(tri);
    } else {
      throw new Error(`Unexpected OBJ directive "${head}"`);
    }
  }
  return { verts, uvs, norms, groups };
}

function readVec(v: MobVectorJSON | undefined): [number, number, number] {
  if (!v) return [0, 0, 0];
  return [v.X ?? v.x ?? 0, v.Y ?? v.y ?? 0, v.Z ?? v.z ?? 0];
}

function vecMag(v: [number, number, number]): number {
  return Math.hypot(v[0], v[1], v[2]);
}

describe('MechWorks 0.1.6 procedural mobs (MW4)', () => {
  const mobFiles = buildMechWorksMobFiles();

  it('defines 12 original mobs covering all 0.1.6 behaviours, animations, and triggers', () => {
    expect(MECH_MOBS).toHaveLength(12);
    const ids = new Set(MECH_MOBS.map((m) => m.id));
    expect(ids.size).toBe(12);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z][a-z0-9_]*$/);
    }

    const behaviours = new Set(MECH_MOBS.map((m) => m.mobJson.Behaviour));
    expect(behaviours).toEqual(new Set(SPACEBOX_MOB_BEHAVIOURS));

    const animations = new Set(MECH_MOBS.map((m) => m.mobJson.Animation));
    expect(animations).toEqual(new Set(['mechanical', 'organic', 'pulse']));

    const triggers = new Set<string>();
    for (const m of MECH_MOBS) {
      for (const p of m.mobJson.Parts ?? []) {
        triggers.add((p.Trigger ?? 'unfold').toLowerCase());
      }
    }
    expect(triggers).toEqual(new Set(['unfold', 'hang', 'grip']));

    const broodPod = MECH_MOBS.find((m) => m.id === 'flux_brood_pod')!;
    const podGroups = new Set(broodPod.blueprint.bodyMesh.groupNames());
    expect(podGroups.has('arc_capacitor_node')).toBe(true);
    expect(podGroups.has('aperture_wall_n')).toBe(true);
    const outerPetalGroups = new Set(broodPod.blueprint.parts[0]!.mesh.groupNames());
    expect(outerPetalGroups.has('petal_armor_shell')).toBe(true);
    expect(outerPetalGroups.has('petal_busbar_rib')).toBe(true);
  });

  it('validates every MobJSON and LootTable cleanly under Spacebox 0.1.6 schema rules', () => {
    for (const spec of MECH_MOBS) {
      const mobDiags = validateMobForVersion(spec.mobJson as unknown as Record<string, unknown>, '0.1.6', spec.id);
      expect(mobDiags, `mob diagnostics for ${spec.id}`).toEqual([]);

      const lootDiags = validateLootTableForVersion(spec.lootTable, '0.1.6', spec.lootId);
      expect(lootDiags, `loot diagnostics for ${spec.lootId}`).toEqual([]);

      expect(spec.lootTable.length).toBeGreaterThanOrEqual(3);
      for (const entry of spec.lootTable) {
        expect(VERIFIED_016_ITEM_IDS.has(entry.ID), `drop item ${entry.ID} in ${spec.lootId}`).toBe(true);
        expect(entry.Probability).toBeGreaterThan(0);
        expect(entry.Probability).toBeLessThanOrEqual(100);
        expect(entry.MinCount).toBeGreaterThanOrEqual(1);
        expect(entry.MaxCount).toBeGreaterThanOrEqual(entry.MinCount);
      }

      if (spec.mobJson.Launcher?.UnfiredDrop) {
        expect(VERIFIED_016_ITEM_IDS.has(spec.mobJson.Launcher.UnfiredDrop)).toBe(true);
      }
      for (const bait of spec.mobJson.BaitBlocks ?? []) {
        expect(VERIFIED_016_ITEM_IDS.has(bait)).toBe(true);
      }

      // Deterministic PRNG roll check
      const rolledA = rollLootTable(spec.lootTable, 42);
      const rolledB = rollLootTable(spec.lootTable, 42);
      expect(rolledA).toEqual(rolledB);
    }
  });

  it('enforces 0.1.6 runtime spec rules: >=10 parts, pivots inside reach, poses, variants, and glow', () => {
    const mobIds = new Set(MECH_MOBS.map((m) => m.id));

    for (const spec of MECH_MOBS) {
      const m = spec.mobJson;
      expect(m.Id).toBe(spec.id);
      expect(m.Id.includes(':')).toBe(false);
      expect(m.Scale ?? 1).toBeGreaterThanOrEqual(0.05);
      expect(m.Radius ?? 0.4).toBeGreaterThanOrEqual(0.1);
      expect(m.Radius ?? 0.4).toBeLessThanOrEqual(0.49);
      expect(m.Health).toBeGreaterThanOrEqual(1);

      expect(mobFiles[`Mobs/${spec.id}.json`]).toBeDefined();
      expect(mobFiles[m.Model]).toBeDefined();
      expect(mobFiles[m.Texture]).toBeDefined();
      expect(mobFiles[`Generation/Loot/${m.Loot}.json`]).toBeDefined();

      // Body bounds for pivot reach verification
      const bodyBounds = spec.blueprint.bodyMesh.bounds();
      const parts = m.Parts ?? [];
      expect(parts.length, `${spec.id} part count`).toBeGreaterThanOrEqual(10);

      const seenPartModels = new Set<string>();
      for (const p of parts) {
        expect(typeof p.Model === 'string' && p.Model.startsWith('Mobs/Models/')).toBe(true);
        expect(mobFiles[p.Model!], `missing part file ${p.Model}`).toBeDefined();
        expect(seenPartModels.has(p.Model!)).toBe(false);
        seenPartModels.add(p.Model!);
        expect((p as Record<string, unknown>).Texture).toBeUndefined();

        const piv = readVec(p.Pivot);
        const fOff = readVec(p.FoldedOffset);
        const baseRot = readVec(p.Rotation);
        const fRot = readVec(p.FoldedRotation);
        const oRot = readVec(p.OpenRotation);
        const cRot = readVec(p.ClosedRotation);
        const sway = p.Sway ?? 0;

        expect(sway).toBeGreaterThanOrEqual(0);
        expect(sway).toBeLessThanOrEqual(45);

        // Single-axis or zero base Rotation ensures exact Three.js MobPreview ('ZYX') & 0.1.6 ('XYZ') parity
        const nonZeroRotAxes = baseRot.filter((ang) => Math.abs(ang) > 1e-6).length;
        expect(nonZeroRotAxes).toBeLessThanOrEqual(1);

        const trigger = (p.Trigger ?? 'unfold').toLowerCase();
        if (m.Animation === 'pulse') {
          // PulseMobAnimator does not pose Parts in-game, so Pivot and Rotation must stay (0,0,0)
          expect(piv).toEqual([0, 0, 0]);
          expect(baseRot).toEqual([0, 0, 0]);
          expect(vecMag(oRot)).toBeGreaterThan(0);
          expect(vecMag(cRot)).toBeGreaterThan(0);
        } else {
          // Pivot sits on or inside body bounds (within 0.06 m socket margin)
          expect(piv[0]).toBeGreaterThanOrEqual(bodyBounds.min[0] - 0.06);
          expect(piv[0]).toBeLessThanOrEqual(bodyBounds.max[0] + 0.06);
          expect(piv[1]).toBeGreaterThanOrEqual(bodyBounds.min[1] - 0.06);
          expect(piv[1]).toBeLessThanOrEqual(bodyBounds.max[1] + 0.06);
          expect(piv[2]).toBeGreaterThanOrEqual(bodyBounds.min[2] - 0.06);
          expect(piv[2]).toBeLessThanOrEqual(bodyBounds.max[2] + 0.06);
          expect(vecMag(piv) + vecMag(fOff)).toBeLessThanOrEqual(0.85);

          if (trigger === 'grip') {
            expect(m.Animation).toBe('organic');
            expect(vecMag(oRot)).toBeGreaterThan(0);
            expect(vecMag(cRot)).toBeGreaterThan(0);
          } else {
            expect(m.Animation).toBe('mechanical');
            if (trigger === 'hang') {
              expect(m.IgnoresGravity).toBe(true);
            }
            expect(vecMag(fRot) + vecMag(fOff)).toBeGreaterThan(0);
          }
        }
      }

      // Variants: 2 distinct chassis models, weight > 0, no Texture override, no Variant.Parts replacement trap
      const variants = m.Variants ?? [];
      expect(variants.length).toBeGreaterThanOrEqual(2);
      const varModels = new Set<string>();
      for (const v of variants) {
        expect(v.Weight ?? 0).toBeGreaterThan(0);
        expect(typeof v.Model === 'string' && mobFiles[v.Model!] !== undefined).toBe(true);
        expect(v.Texture).toBeUndefined();
        expect(v.Parts).toBeUndefined();
        varModels.add(v.Model!);
      }
      expect(varModels.size).toBe(variants.length);

      // Glow eye & optional thrusters exist and have valid non-empty geometry
      expect(m.Glow?.EyeModel).toBeTruthy();
      expect(mobFiles[m.Glow!.EyeModel!]).toBeDefined();
      if (m.Glow?.ThrusterModel) {
        expect(mobFiles[m.Glow.ThrusterModel]).toBeDefined();
      }

      if (m.Launcher?.Mob) {
        expect(mobIds.has(m.Launcher.Mob) || m.Launcher.Mob === 'swarm_needle').toBe(true);
      }
    }
  });

  it('verifies every 128x128 mob PNG has 2 px clamped tile gutters and every .obj obeys MW1 single-tile UV and unit-normal rules', () => {
    const objPaths = Object.keys(mobFiles).filter((p) => p.endsWith('.obj'));
    const pngPaths = Object.keys(mobFiles).filter((p) => p.endsWith('.png'));
    expect(pngPaths).toHaveLength(12);
    expect(objPaths.length).toBeGreaterThanOrEqual(12 * 13);

    // 1. Check all 12 PNG textures (128x128 RGBA8 + 2 px gutter clamping on all 16 tiles)
    for (const pngPath of pngPaths) {
      const decPng = decode(mobFiles[pngPath]!);
      expect(decPng.width).toBe(MECHWORKS_ATLAS_PX);
      expect(decPng.height).toBe(MECHWORKS_ATLAS_PX);
      const data = decPng.data as Uint8Array;
      const samePx = (xA: number, yA: number, xB: number, yB: number): boolean => {
        const i = (yA * MECHWORKS_ATLAS_PX + xA) * 4;
        const j = (yB * MECHWORKS_ATLAS_PX + xB) * 4;
        return (
          data[i] === data[j] &&
          data[i + 1] === data[j + 1] &&
          data[i + 2] === data[j + 2] &&
          data[i + 3] === data[j + 3]
        );
      };
      let gutterMismatches = 0;
      for (const tile of Object.values(MOB_TILES)) {
        const [x0, y0, x1, y1] = tile;
        for (let y = y0 + 2; y < y1 - 2; y++) {
          if (!samePx(x0, y, x0 + 2, y)) gutterMismatches++;
          if (!samePx(x0 + 1, y, x0 + 2, y)) gutterMismatches++;
          if (!samePx(x1 - 1, y, x1 - 3, y)) gutterMismatches++;
          if (!samePx(x1 - 2, y, x1 - 3, y)) gutterMismatches++;
        }
        for (let x = x0; x < x1; x++) {
          if (!samePx(x, y0, x, y0 + 2)) gutterMismatches++;
          if (!samePx(x, y0 + 1, x, y0 + 2)) gutterMismatches++;
          if (!samePx(x, y1 - 1, x, y1 - 3)) gutterMismatches++;
          if (!samePx(x, y1 - 2, x, y1 - 3)) gutterMismatches++;
        }
      }
      expect(gutterMismatches, `${pngPath} 2 px tile gutter clamping`).toBe(0);
    }

    // 2. Check all mob .obj meshes (unit normals, snake_case groups, integer texels, single-tile 2 px gutter, texel density)
    for (const objPath of objPaths) {
      const text = dec.decode(mobFiles[objPath]!);
      const parsed = parseMobObj(text);
      expect(parsed.verts.length).toBeGreaterThanOrEqual(8);
      expect(parsed.groups.size).toBeGreaterThanOrEqual(1);

      // Every vertex normal must be unit length (MobsLoader does not normalize vn)
      for (const [nx, ny, nz] of parsed.norms) {
        const len = Math.hypot(nx, ny, nz);
        expect(Math.abs(len - 1)).toBeLessThan(1e-4);
      }

      // Every vt must snap to exact integer texels on the 128x128 grid
      for (const [u, v] of parsed.uvs) {
        expect(u).toBeGreaterThanOrEqual(0);
        expect(u).toBeLessThanOrEqual(1);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
        const upx = u * MECHWORKS_ATLAS_PX;
        const vpx = (1 - v) * MECHWORKS_ATLAS_PX;
        expect(Math.abs(upx - Math.round(upx))).toBeLessThan(1e-4);
        expect(Math.abs(vpx - Math.round(vpx))).toBeLessThan(1e-4);
      }

      // Every named group must have a clean snake_case name and stay strictly inside ONE 32x32 tile with >= 2 px gutter
      for (const [gName, tris] of parsed.groups.entries()) {
        expect(gName).toMatch(/^[a-z][a-z0-9_]*$/);
        expect(gName).not.toMatch(/^(part|group|mesh|element)_\d+$/);
        expect(tris.length).toBeGreaterThan(0);

        let minU = Infinity;
        let maxU = -Infinity;
        let minV = Infinity;
        let maxV = -Infinity;

        for (const tri of tris) {
          for (const [vi, ti, ni] of tri) {
            expect(vi).toBeLessThanOrEqual(parsed.verts.length);
            expect(ti).toBeLessThanOrEqual(parsed.uvs.length);
            expect(ni).toBeLessThanOrEqual(parsed.norms.length);
            const [u, v] = parsed.uvs[ti - 1]!;
            const px = Math.round(u * MECHWORKS_ATLAS_PX);
            const py = Math.round((1 - v) * MECHWORKS_ATLAS_PX);
            if (px < minU) minU = px;
            if (px > maxU) maxU = px;
            if (py < minV) minV = py;
            if (py > maxV) maxV = py;
          }

          // Positive CCW UV signed area in OpenGL UV space and 24 px/blk area texel density on non-tiny faces
          const pA = parsed.verts[tri[0][0] - 1]!;
          const pB = parsed.verts[tri[1][0] - 1]!;
          const pC = parsed.verts[tri[2][0] - 1]!;
          const uA = parsed.uvs[tri[0][1] - 1]!;
          const uB = parsed.uvs[tri[1][1] - 1]!;
          const uC = parsed.uvs[tri[2][1] - 1]!;

          const uvSigned2 = (uB[0] - uA[0]) * (uC[1] - uA[1]) - (uC[0] - uA[0]) * (uB[1] - uA[1]);
          expect(uvSigned2, `${objPath}:${gName} positive CCW UV area`).toBeGreaterThan(0);
          const uvAreaPx2 = 0.5 * uvSigned2 * MECHWORKS_ATLAS_PX * MECHWORKS_ATLAS_PX;

          const ab = [pB[0] - pA[0], pB[1] - pA[1], pB[2] - pA[2]] as const;
          const ac = [pC[0] - pA[0], pC[1] - pA[1], pC[2] - pA[2]] as const;
          const bc = [pC[0] - pB[0], pC[1] - pB[1], pC[2] - pB[2]] as const;
          const area3D =
            0.5 *
            Math.hypot(
              ab[1] * ac[2] - ab[2] * ac[1],
              ab[2] * ac[0] - ab[0] * ac[2],
              ab[0] * ac[1] - ab[1] * ac[0],
            );
          const minEdge = Math.min(
            Math.hypot(ab[0], ab[1], ab[2]),
            Math.hypot(ac[0], ac[1], ac[2]),
            Math.hypot(bc[0], bc[1], bc[2]),
          );
          if (minEdge >= 0.125 && area3D > 1e-6) {
            const density = Math.sqrt(uvAreaPx2 / area3D);
            expect(density, `${objPath}:${gName} tri texel density`).toBeGreaterThanOrEqual(
              MECHWORKS_TEXEL_DENSITY * 0.625,
            );
            expect(density, `${objPath}:${gName} tri texel density`).toBeLessThanOrEqual(
              MECHWORKS_TEXEL_DENSITY * 1.42,
            );
          }
        }

        const tileCol0 = Math.floor(minU / MECHWORKS_TILE_PX);
        const tileCol1 = Math.floor((maxU - 1) / MECHWORKS_TILE_PX);
        const tileRow0 = Math.floor(minV / MECHWORKS_TILE_PX);
        const tileRow1 = Math.floor((maxV - 1) / MECHWORKS_TILE_PX);
        expect(tileCol0, `${objPath}:${gName} tile col`).toBe(tileCol1);
        expect(tileRow0, `${objPath}:${gName} tile row`).toBe(tileRow1);

        const tx0 = tileCol0 * MECHWORKS_TILE_PX;
        const ty0 = tileRow0 * MECHWORKS_TILE_PX;
        expect(minU).toBeGreaterThanOrEqual(tx0 + MECHWORKS_TILE_GUTTER);
        expect(maxU).toBeLessThanOrEqual(tx0 + MECHWORKS_TILE_PX - MECHWORKS_TILE_GUTTER);
        expect(minV).toBeGreaterThanOrEqual(ty0 + MECHWORKS_TILE_GUTTER);
        expect(maxV).toBeLessThanOrEqual(ty0 + MECHWORKS_TILE_PX - MECHWORKS_TILE_GUTTER);
        expect(maxU - minU).toBeLessThanOrEqual(MECHWORKS_TILE_SPAN);
        expect(maxV - minV).toBeLessThanOrEqual(MECHWORKS_TILE_SPAN);
      }
    }
  });

  it('bundles all 70 blocks, 12 mobs, and 12 loot tables in buildMechWorksFiles() and round-trips losslessly through Export Mod .zip', () => {
    const fullFiles = buildMechWorksFiles();
    expect(MECH_SPECS).toHaveLength(70);
    expect(Object.keys(fullFiles).length).toBeGreaterThanOrEqual(500);
    for (const [relPath, origBytes] of Object.entries(mobFiles)) {
      expect(fullFiles[relPath], `bundled mob file ${relPath}`).toEqual(origBytes);
    }

    const ws = importWorkspaceFromFiles(fullFiles);
    expect(ws.targetVersion).toBe('0.1.6');
    expect(ws.projects).toHaveLength(70);
    expect(Object.keys(ws.mobs ?? {})).toHaveLength(12);
    expect(ws.lootTables?.size).toBe(12);

    const assets = ws.mobAssets instanceof Map ? ws.mobAssets : new Map(Object.entries(ws.mobAssets ?? {}));
    for (const spec of MECH_MOBS) {
      expect(resolveMobAsset(assets, spec.mobJson.Model)).toBeDefined();
      expect(resolveMobAsset(assets, spec.mobJson.Texture)).toBeDefined();
      for (const p of spec.mobJson.Parts ?? []) {
        expect(resolveMobAsset(assets, p.Model)).toBeDefined();
      }
      for (const v of spec.mobJson.Variants ?? []) {
        expect(resolveMobAsset(assets, v.Model)).toBeDefined();
      }
    }

    const exported = buildWorkspaceFiles(ws);
    for (const [relPath, origBytes] of Object.entries(mobFiles)) {
      expect(exported[relPath], `round-trip file ${relPath}`).toEqual(origBytes);
    }

    const zipBytes = buildWorkspaceZip(ws);
    const unpacked = buildMemoryFileSourceFromZip(zipBytes);
    const reimported = importWorkspaceFromFiles(unpacked.files);
    expect(reimported.targetVersion).toBe('0.1.6');
    expect(reimported.projects).toHaveLength(70);
    expect(Object.keys(reimported.mobs ?? {})).toHaveLength(12);
    expect(reimported.lootTables?.size).toBe(12);

    const blockPatches = Object.entries(unpacked.files)
      .filter(([p]) => /^Blocks\/Patches\/[^/]+\/[^/]+\.json$/i.test(p))
      .map(([p, b]) => {
        const raw = JSON.parse(dec.decode(b)) as Record<string, unknown>;
        const id = String(raw.ID ?? p.split('/').pop()?.replace(/\.json$/i, '') ?? 'block');
        return { id, raw };
      });

    const valInput = {
      config: reimported.config,
      blocks: blockPatches,
      mobs: Object.entries(reimported.mobs ?? {}).map(([id, raw]) => ({
        id,
        raw: raw as unknown as Record<string, unknown>,
      })),
      lootTables: Array.from(reimported.lootTables?.entries() ?? []).map(([id, entries]) => ({
        id,
        entries,
      })),
    };
    const valRes = validateWorkspaceForVersion(valInput, '0.1.6');
    expect(valRes.counts.error).toBe(0);
    expect(valRes.counts.warning).toBe(0);
  });

  it.skipIf(!local.gameSet016)('cross-checks all drop, projectile, sound, and structure IDs against live 0.1.6 Default GameSet', () => {
    const gs = local.gameSet016!;
    const collectJsonIds = (rootDir: string): Set<string> => {
      const found = new Set<string>();
      const walk = (dir: string) => {
        if (!existsSync(dir)) return;
        for (const ent of readdirSync(dir, { withFileTypes: true })) {
          if (ent.name.startsWith('_')) continue;
          const full = join(dir, ent.name);
          if (ent.isDirectory()) walk(full);
          else if (ent.name.endsWith('.json') && !['blueprint.json', 'recipes.json', 'order.json'].includes(ent.name.toLowerCase())) {
            const parsed = JSON.parse(readFileSync(full, 'utf8')) as Record<string, unknown>;
            const id = (parsed.ID ?? parsed.Id) as string | undefined;
            if (id) found.add(id);
          }
        }
      };
      walk(rootDir);
      return found;
    };

    const itemAndBlockIds = new Set([
      ...collectJsonIds(join(gs, 'Items')),
      ...collectJsonIds(join(gs, 'Blocks')),
    ]);
    const projectileIds = new Set(
      readdirSync(join(gs, 'Projectiles'))
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.replace(/\.json$/i, '')),
    );
    const mobSoundIds = new Set(
      readdirSync(join(gs, 'Sounds', 'Mobs'))
        .filter((f) => /\.(wav|ogg|mp3)$/i.test(f))
        .map((f) => f.replace(/\.(wav|ogg|mp3)$/i, '')),
    );
    const structureIds = new Set(
      readdirSync(join(gs, 'Structures'), { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name !== 'Pools')
        .map((e) => e.name),
    );

    for (const spec of MECH_MOBS) {
      for (const entry of spec.lootTable) {
        expect(itemAndBlockIds.has(entry.ID), `0.1.6 item ${entry.ID}`).toBe(true);
      }
      if (spec.mobJson.Gun?.Projectile) {
        expect(projectileIds.has(spec.mobJson.Gun.Projectile), `0.1.6 projectile ${spec.mobJson.Gun.Projectile}`).toBe(true);
      }
      for (const st of spec.mobJson.Spawn?.Structures ?? []) {
        expect(structureIds.has(st), `0.1.6 structure ${st}`).toBe(true);
      }
      for (const [k, v] of Object.entries(spec.mobJson.Sounds ?? {})) {
        if (typeof v === 'string' && v) {
          expect(mobSoundIds.has(v), `0.1.6 sound ${k}=${v}`).toBe(true);
        }
      }
    }
  });
});
