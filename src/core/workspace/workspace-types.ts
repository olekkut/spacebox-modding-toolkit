// Shared StudioWorkspace types, mesh component splitter, path/JSON guards, and archive index helpers.
// Zero DOM / Three.js imports.
import { parseLooseJson, type GameSet } from "../gameset";
import { TILES } from "../mechworks-tex";
import { studioTypeForRawType } from "../studio/types";
import { nextElementId, parseObjToStudioMesh, type CompiledMeshData, type StudioBlockType, type StudioMesh, type StudioProject, type StudioValidationResult, type TextureLayer, type UVRectPx, type V3 } from "../model-studio";
import type { PlayerSpawnParameters, GameMode } from "../player";
import type { ItemJSON } from "../items";
import type { ProjectileJSON } from "../projectiles";
import type { MobJSON } from "../mobs";
import type { BlueprintJSON, MachineRecipeCatalog, CraftingCategories } from "../recipes";
import type { DisassemblyConfig, DisassemblyItemJSON } from "../disassembly";
import type { LootTable } from "../loot";
import type { TutorialJSON } from "../tutorials";
import type { AsteroidConfig, BiomeConfig, GeneratorSettings } from "../generation";
import { parseFieldHelpFile, type FieldHelpDefinitions } from "../field-schema";
import type { SpaceboxVersionId } from "../../schema/versions";

export interface StudioWorkspace {
  modId: string;
  modName: string;
  description: string;
  author: string;
  version: string;
  extendsMod: string;
  /** Target Spacebox schema version profile (auto-detected from config.json / workspace content or chosen by user). */
  targetVersion?: SpaceboxVersionId;
  /** Optional version fallback notice when neither config.json nor content carried an explicit version tag. */
  versionNotice?: string | null;
  /** Set when this workspace was loaded directly from the online Spacebox Default GameSet mirror. */
  remoteDefaultVersion?: SpaceboxVersionId;
  iconPng: Uint8Array;
  projects: StudioProject[];
  config?: Record<string, unknown> | null;
  player?: PlayerSpawnParameters | null;
  gameModes?: GameMode[];
  items?: ItemJSON[] | Map<string, ItemJSON>;
  itemOrder?: string[];
  projectiles?: Record<string, ProjectileJSON> | Map<string, ProjectileJSON>;
  mobs?: Record<string, MobJSON> | Map<string, MobJSON>;
  itemSprites?: Map<string, Uint8Array> | Record<string, Uint8Array>;
  /** item ID -> stem of a sprite PNG found in the same folder as the item's JSON (when Sprite/ID do not match a file). */
  itemSpriteByItem?: Record<string, string>;
  mobAssets?: Map<string, Uint8Array> | Record<string, Uint8Array>;
  /** Field descriptions/defaults/ranges read from a field-help file shipped next to the GameSet, if present. */
  fieldHelp?: FieldHelpDefinitions;
  blueprints?: Map<string, BlueprintJSON>;
  machineRecipes?: Map<string, MachineRecipeCatalog>;
  categories?: CraftingCategories | null;
  craftingCategories?: CraftingCategories | null;
  disassemblyConfig?: DisassemblyConfig | null;
  disassemblyItems?: Map<string, DisassemblyItemJSON>;
  lootTables?: Map<string, LootTable>;
  tutorials?: Map<string, TutorialJSON>;
  asteroids?: Map<string, AsteroidConfig> | Record<string, AsteroidConfig>;
  biomes?: Map<string, BiomeConfig> | Record<string, BiomeConfig>;
  generatorSettings?: GeneratorSettings | null;
  /** Spacebox 0.1.6 procedural structures & pools keyed by relative path under `Structures/` (e.g. `abandoned_outpost/outpost_cap.json`). */
  structures?: Map<string, Record<string, unknown>> | Record<string, Record<string, unknown>>;
  /** Spacebox 0.1.6 root `ships.json` physics settings (`ShipPhysicsSettings`). */
  shipPhysics?: Record<string, unknown> | null;
  /** Spacebox 0.1.6 start presets keyed by preset ID (e.g. `classic` from `Presets/classic/classic.json`). */
  presets?: Map<string, Record<string, unknown>> | Record<string, Record<string, unknown>>;
  /** Spacebox 0.1.6 localization catalogs keyed by relative path under `Languages/` (e.g. `ru/blocks.json`). */
  languages?: Map<string, Record<string, unknown>> | Record<string, Record<string, unknown>>;
  /** Original relative JSON path for imported items (`item.ID -> Items/<SubDir>/<id>/<id>.json`). */
  itemPathByItem?: Record<string, string>;
  /** Original relative JSON path for imported blueprints (`id -> Blocks/.../blueprint.json` or `Items/.../blueprint.json`). */
  blueprintPathById?: Record<string, string>;
  /** Original relative PNG path for imported block textures (`stem -> Blocks/.../<stem>.png`). */
  blockTexturePathByStem?: Record<string, string>;
  /** Original relative PNG path for imported emission textures (`stem -> Blocks/.../Emissions/<stem>.png`). */
  emissionTexturePathByStem?: Record<string, string>;
  /** Original relative PNG path for imported item sprites (`stem -> Items/.../<stem>.png`). */
  itemSpritePathByStem?: Record<string, string>;
  /** Original `Blocks/order.json` entry list when imported from a GameSet/Mod. */
  blockOrder?: string[];
  soundFiles?: Map<string, Uint8Array> | Record<string, Uint8Array>;
  soundMappings?: Map<string, string[]> | Record<string, string[]>;
  blockTextures?: Map<string, Uint8Array>;
  emissionTextures?: Map<string, Uint8Array>;
  /** Read-only install Resources/ assets (Audio, Player, Skins, UI/Effects/Items, Mobs, Editor/field-help.json); never exported in user mods. */
  installResources?: Map<string, Uint8Array>;
  extraFiles?: Map<string, Uint8Array> | Record<string, Uint8Array>;
  rawFiles?: Map<string, Uint8Array> | Record<string, Uint8Array>;
  /**
   * The mod's files exactly as they were opened (paths relative to the mod folder). Save writes these bytes back for
   * anything left unchanged, so opening and saving a mod does not reformat or rewrite it. Not kept in autosaves.
   */
  sourceFiles?: Map<string, Uint8Array>;
  /** Where each imported entity was loaded from, keyed `<kind>:<id>` (see `sourcePathKey`). */
  sourcePaths?: Record<string, string>;
}

/** Kinds of entity whose file path is remembered on import. */
export type SourcePathKind = 'block' | 'blueprint' | 'item' | 'itemSprite' | 'tutorial' | 'asteroid' | 'biome' | 'recipe';

export const sourcePathKey = (kind: SourcePathKind, id: string): string => `${kind}:${id}`;

/** The key of `obj` that equals `key` ignoring case (Spacebox reads JSON keys case-insensitively), if any. */
export function findKeyCI(obj: Record<string, unknown>, key: string): string | undefined {
  if (Object.prototype.hasOwnProperty.call(obj, key)) return key;
  const low = key.toLowerCase();
  return Object.keys(obj).find((k) => k.toLowerCase() === low);
}

/** The value of `obj[key]` matched ignoring case. */
export function getCI(obj: Record<string, unknown>, key: string): unknown {
  const k = findKeyCI(obj, key);
  return k === undefined ? undefined : obj[k];
}

/** Normalizes a config.json ModId to the lowercase identifier the studio uses internally. */
export function normalizeModId(raw: unknown): string {
  return String(raw ?? 'imported_mod').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'imported_mod';
}

export interface TileLabel {
  label: string;
  uv: UVRectPx;
}

export const MECHWORKS_UV_TILES: readonly TileLabel[] = [
  { label: 'Frame', uv: [...TILES.FRAME] as UVRectPx },
  { label: 'Casing', uv: [...TILES.CASING] as UVRectPx },
  { label: 'Panel', uv: [...TILES.PANEL] as UVRectPx },
  { label: 'Dark', uv: [...TILES.DARK] as UVRectPx },
  { label: 'Vent', uv: [...TILES.VENT] as UVRectPx },
  { label: 'Pipe', uv: [...TILES.PIPE] as UVRectPx },
  { label: 'Hazard', uv: [...TILES.HAZARD] as UVRectPx },
  { label: 'Drum', uv: [...TILES.DRUM] as UVRectPx },
  { label: 'Display', uv: [...TILES.DISPLAY] as UVRectPx },
  { label: 'Glass', uv: [...TILES.GLASS] as UVRectPx },
  { label: 'Accent', uv: [...TILES.ACCENT] as UVRectPx },
  { label: 'Grate', uv: [...TILES.GRATE] as UVRectPx },
  { label: 'Bolted Plate', uv: [...TILES.BOLTED_PLATE] as UVRectPx },
  { label: 'Caution Stripe', uv: [...TILES.CAUTION_STRIPE] as UVRectPx },
  { label: 'Status LEDs', uv: [...TILES.STATUS_LEDS] as UVRectPx },
  { label: 'Conduit Ribs', uv: [...TILES.CONDUIT_RIBS] as UVRectPx },
];

export const clamp = (n: number, lo: number, hi: number) => (n < lo ? lo : n > hi ? hi : n);
export const enc = new TextEncoder();
export const dec = new TextDecoder();
export const jsonBytes = (v: unknown): Uint8Array => enc.encode(JSON.stringify(v, null, 2) + '\n');
export const allFaces = (name: string) => ({ All: name, Up: name, Down: name, Left: name, Right: name, Forward: name, Back: name });

function detectPartLabel(uvs: number[], indices: number[], tiles?: readonly TileLabel[]): string | null {
  if (!tiles?.length || indices.length < 3) return null;
  const counts = new Map<string, number>();
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const i0 = indices[i]!, i1 = indices[i + 1]!, i2 = indices[i + 2]!;
    const u = (((uvs[i0 * 2] ?? 0) + (uvs[i1 * 2] ?? 0) + (uvs[i2 * 2] ?? 0)) / 3) * 128;
    const v = (1 - (((uvs[i0 * 2 + 1] ?? 0) + (uvs[i1 * 2 + 1] ?? 0) + (uvs[i2 * 2 + 1] ?? 0)) / 3)) * 128;
    for (const t of tiles) {
      if (u >= t.uv[0] && u <= t.uv[2] && v >= t.uv[1] && v <= t.uv[3]) {
        counts.set(t.label, (counts.get(t.label) ?? 0) + 1);
        break;
      }
    }
  }
  let best: string | null = null, bestN = 0;
  for (const [lbl, n] of counts) {
    if (n > bestN) { best = lbl; bestN = n; }
  }
  return best;
}

/**
 * Splits a single raw StudioMesh into connected 3D components using shared quantized vertex positions,
 * setting each component's pivot to its bounding center so parts can be selected, toggled, moved, or rotated independently.
 */
export function splitMeshComponents(mesh: StudioMesh, tiles?: readonly TileLabel[], maxParts = 24): StudioMesh[] {
  const triCount = Math.floor(mesh.indices.length / 3);
  if (triCount <= 0) return [mesh];

  const posKey = (vi: number) => {
    const x = Math.round((mesh.positions[vi * 3] ?? 0) * 10000);
    const y = Math.round((mesh.positions[vi * 3 + 1] ?? 0) * 10000);
    const z = Math.round((mesh.positions[vi * 3 + 2] ?? 0) * 10000);
    return `${x},${y},${z}`;
  };

  const trisByVert = new Map<string, number[]>();
  const triKeys: [string, string, string][] = [];
  for (let t = 0; t < triCount; t++) {
    const k0 = posKey(mesh.indices[t * 3]!);
    const k1 = posKey(mesh.indices[t * 3 + 1]!);
    const k2 = posKey(mesh.indices[t * 3 + 2]!);
    triKeys.push([k0, k1, k2]);
    for (const k of [k0, k1, k2]) {
      let arr = trisByVert.get(k);
      if (!arr) { arr = []; trisByVert.set(k, arr); }
      arr.push(t);
    }
  }

  const visited = new Uint8Array(triCount);
  const rawGroups: number[][] = [];
  for (let t = 0; t < triCount; t++) {
    if (visited[t]) continue;
    const stack = [t];
    visited[t] = 1;
    const comp: number[] = [];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      comp.push(cur);
      for (const k of triKeys[cur]!) {
        for (const nb of trisByVert.get(k) ?? []) {
          if (!visited[nb]) { visited[nb] = 1; stack.push(nb); }
        }
      }
    }
    rawGroups.push(comp);
  }

  // Sort largest components first; collapse overflow tail into last group if exceeding maxParts
  rawGroups.sort((a, b) => b.length - a.length);
  if (rawGroups.length > maxParts) {
    const kept = rawGroups.slice(0, maxParts - 1);
    const merged = rawGroups.slice(maxParts - 1).flat();
    kept.push(merged);
    rawGroups.length = 0;
    rawGroups.push(...kept);
  }

  if (rawGroups.length === 1) {
    // Still ensure pivot sits at bounding center
    let loX = Infinity, loY = Infinity, loZ = Infinity, hiX = -Infinity, hiY = -Infinity, hiZ = -Infinity;
    for (let i = 0; i < mesh.positions.length; i += 3) {
      loX = Math.min(loX, mesh.positions[i]!); hiX = Math.max(hiX, mesh.positions[i]!);
      loY = Math.min(loY, mesh.positions[i + 1]!); hiY = Math.max(hiY, mesh.positions[i + 1]!);
      loZ = Math.min(loZ, mesh.positions[i + 2]!); hiZ = Math.max(hiZ, mesh.positions[i + 2]!);
    }
    mesh.pivot = [(loX + hiX) * 0.5, (loY + hiY) * 0.5, (loZ + hiZ) * 0.5];
    return [mesh];
  }

  const labelCounts = new Map<string, number>();
  return rawGroups.map((tris, idx) => {
    const positions: number[] = [];
    const uvs: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    let loX = Infinity, loY = Infinity, loZ = Infinity, hiX = -Infinity, hiY = -Infinity, hiZ = -Infinity;
    let outIdx = 0;

    for (const t of tris) {
      for (let k = 0; k < 3; k++) {
        const vi = mesh.indices[t * 3 + k]!;
        const x = mesh.positions[vi * 3]!, y = mesh.positions[vi * 3 + 1]!, z = mesh.positions[vi * 3 + 2]!;
        loX = Math.min(loX, x); hiX = Math.max(hiX, x);
        loY = Math.min(loY, y); hiY = Math.max(hiY, y);
        loZ = Math.min(loZ, z); hiZ = Math.max(hiZ, z);
        positions.push(x, y, z);
        uvs.push(mesh.uvs[vi * 2] ?? 0, mesh.uvs[vi * 2 + 1] ?? 0);
        normals.push(mesh.normals[vi * 3] ?? 0, mesh.normals[vi * 3 + 1] ?? 1, mesh.normals[vi * 3 + 2] ?? 0);
        indices.push(outIdx++);
      }
    }

    const baseLabel = detectPartLabel(uvs, indices, tiles) ?? `Part ${idx + 1}`;
    const count = (labelCounts.get(baseLabel) ?? 0) + 1;
    labelCounts.set(baseLabel, count);
    const name = count > 1 && !baseLabel.startsWith('Part ') ? `${baseLabel} #${count}` : baseLabel;

    return {
      id: nextElementId('part'),
      kind: 'mesh' as const,
      name,
      visible: true,
      pivot: [(loX + hiX) * 0.5, (loY + hiY) * 0.5, (loZ + hiZ) * 0.5] as V3,
      rotation: [0, 0, 0] as V3,
      positions,
      uvs,
      normals,
      indices,
    };
  });
}

export function titleFromId(id: string): string {
  const words = id.split('_').map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : ''));
  let joined = words.join(' ');
  if (joined.length <= 20) return joined;
  joined = joined
    .replace('Basic ', '')
    .replace('Aluminium', 'Alu')
    .replace('Reconstructor', 'Recon')
    .replace('Enhanced', 'Enh.')
    .replace('Generator', 'Gen')
    .replace('Straight', 'Str.');
  return joined.slice(0, 20).trim();
}

export function blockTypeForId(id: string, rawType?: unknown): StudioBlockType {
  // A block that states its Type keeps it; only blocks without one get a type guessed from their ID.
  if (typeof rawType === 'string' && rawType.trim()) return studioTypeForRawType(rawType);
  if (id.includes('furnace')) return 'furnace';
  if (id.includes('crusher')) return 'crusher';
  if (id.includes('crate') || id === 'safe') return 'storage';
  if (id.includes('bomb')) return 'explosive';
  if (id === 'cannon_console') return 'cannon';
  if (id === 'ship_console') return 'shipconsole';
  if (id === 'radar') return 'radar';
  if (id === 'oxygen_generator') return 'oxygengenerator';
  if (id === 'thruster_weak') return 'thruster';
  if (id.includes('generator')) return 'generator';
  return 'cube';
}

export function shiftObjYToCentered(mesh: StudioMesh, yShift: number): StudioMesh {
  if (!yShift) return mesh;
  for (let i = 1; i < mesh.positions.length; i += 3) {
    mesh.positions[i] = Math.round((mesh.positions[i]! + yShift) * 100000) / 100000;
  }
  mesh.pivot = [mesh.pivot[0], mesh.pivot[1] + yShift, mesh.pivot[2]];
  return mesh;
}

/**
 * Parses a Wavefront .obj into StudioMesh parts. When explicit `g <name>` face groups are present,
 * builds one StudioMesh per named group (consolidating repeated group names) with pivot at its
 * shifted bounding center; otherwise falls back to `parseObjToStudioMesh` + `splitMeshComponents`.
 */
export function importObjMeshElements(
  objText: string,
  fallbackName: string,
  yShift: number,
  tiles?: readonly TileLabel[],
): StudioMesh[] {
  const vs: V3[] = [];
  const vts: [number, number][] = [];
  const vns: V3[] = [];
  type GroupVert = { p: V3; t: [number, number]; n: V3 };
  const groupedTris = new Map<string, Array<readonly [GroupVert, GroupVert, GroupVert]>>();
  let currentGroup: string | null = null;
  let hasExplicitGroupFaces = false;

  const finiteNum = (s: string | undefined, fallback = 0): number => {
    const n = Number(s);
    return Number.isFinite(n) ? n : fallback;
  };
  const shiftY = (y: number): number =>
    yShift ? Math.round((y + yShift) * 100000) / 100000 : y;
  const fallbackNormal = (a: V3, b: V3, c: V3): V3 => {
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const len = Math.hypot(nx, ny, nz);
    return len > 1e-8 ? [nx / len, ny / len, nz / len] : [0, 1, 0];
  };

  for (const raw of objText.split(/\r?\n/)) {
    const hashIdx = raw.indexOf('#');
    const line = (hashIdx >= 0 ? raw.slice(0, hashIdx) : raw).trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    const head = parts[0];
    if (head === 'v' && parts.length >= 4) {
      vs.push([finiteNum(parts[1]), shiftY(finiteNum(parts[2])), finiteNum(parts[3])]);
    } else if (head === 'vt' && parts.length >= 3) {
      vts.push([finiteNum(parts[1]), finiteNum(parts[2])]);
    } else if (head === 'vn' && parts.length >= 4) {
      vns.push([finiteNum(parts[1]), finiteNum(parts[2]), finiteNum(parts[3])]);
    } else if (head === 'g') {
      const gName = line.slice(1).trim();
      if (gName && gName.toLowerCase() !== 'off') {
        currentGroup = gName;
      }
    } else if (head === 'f' && parts.length >= 4) {
      const refs: GroupVert[] = [];
      for (const tok of parts.slice(1)) {
        const [vi, ti, ni] = tok.split('/');
        const pIdx = Number(vi);
        if (!Number.isInteger(pIdx) || pIdx === 0) continue;
        const tIdx = ti ? Number(ti) : 0;
        const nIdx = ni ? Number(ni) : 0;
        const p = vs[pIdx < 0 ? vs.length + pIdx : pIdx - 1] ?? [0, 0, 0];
        const t: [number, number] =
          Number.isInteger(tIdx) && tIdx !== 0 ? (vts[tIdx < 0 ? vts.length + tIdx : tIdx - 1] ?? [0, 0]) : [0, 0];
        const n: V3 =
          Number.isInteger(nIdx) && nIdx !== 0 ? (vns[nIdx < 0 ? vns.length + nIdx : nIdx - 1] ?? [0, 0, 0]) : [0, 0, 0];
        refs.push({ p, t, n });
      }
      if (refs.length < 3) continue;
      const gKey = currentGroup ?? fallbackName;
      if (currentGroup !== null) hasExplicitGroupFaces = true;
      let list = groupedTris.get(gKey);
      if (!list) {
        list = [];
        groupedTris.set(gKey, list);
      }
      for (let i = 1; i + 1 < refs.length; i++) {
        const v0 = refs[0]!, v1 = refs[i]!, v2 = refs[i + 1]!;
        const fn = fallbackNormal(v0.p, v1.p, v2.p);
        const normOf = (v: GroupVert): V3 => (v.n[0] || v.n[1] || v.n[2] ? v.n : fn);
        list.push([
          { p: v0.p, t: v0.t, n: normOf(v0) },
          { p: v1.p, t: v1.t, n: normOf(v1) },
          { p: v2.p, t: v2.t, n: normOf(v2) },
        ]);
      }
    }
  }

  if (!hasExplicitGroupFaces) {
    const rawMesh = shiftObjYToCentered(parseObjToStudioMesh(objText, fallbackName, false), yShift);
    return splitMeshComponents(rawMesh, tiles);
  }

  const out: StudioMesh[] = [];
  for (const [groupName, tris] of groupedTris) {
    if (tris.length === 0) continue;
    const positions: number[] = [];
    const uvs: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    let loX = Infinity, loY = Infinity, loZ = Infinity;
    let hiX = -Infinity, hiY = -Infinity, hiZ = -Infinity;
    let outIdx = 0;

    for (const tri of tris) {
      for (const v of tri) {
        const [x, y, z] = v.p;
        loX = Math.min(loX, x); hiX = Math.max(hiX, x);
        loY = Math.min(loY, y); hiY = Math.max(hiY, y);
        loZ = Math.min(loZ, z); hiZ = Math.max(hiZ, z);
        positions.push(x, y, z);
        uvs.push(v.t[0], v.t[1]);
        normals.push(v.n[0], v.n[1], v.n[2]);
        indices.push(outIdx++);
      }
    }

    out.push({
      id: nextElementId('part'),
      kind: 'mesh',
      name: groupName,
      visible: true,
      pivot: [(loX + hiX) * 0.5, (loY + hiY) * 0.5, (loZ + hiZ) * 0.5],
      rotation: [0, 0, 0],
      positions,
      uvs,
      normals,
      indices,
    });
  }
  return out;
}

export const NOT_BLOCK_JSON = new Set(['blueprint.json', 'recipes.json', 'order.json', 'categories.json']);
export const SPACEBOX_TOP_DIRS = new Set([
  'Blocks', 'Items', 'Models', 'Resources', 'Player', 'Projectiles',
  'Mobs', 'Generation', 'Recipes', 'Crafting', 'Tutorials', 'Sounds', 'GameModes',
  'Structures', 'Presets', 'Languages', 'Pictures', 'With',
]);

export function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function toStringFaceMap(raw: unknown): Record<string, string> {
  if (typeof raw === 'string') return { All: raw };
  if (!isPlainRecord(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

export function sanitizeWorkspacePath(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const norm = raw.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm || norm.endsWith('/') || /[\x00-\x1f\x7f:]/.test(norm)) return null;
  const segs = norm.split('/');
  if (segs.some((s) => !s || s === '.' || s === '..')) return null;
  return norm;
}

export function sanitizeWorkspaceSegment(raw: string, fallback: string): string {
  const cleaned = String(raw ?? '')
    .replace(/[\x00-\x1f\x7f\\/:*?"<>|]/g, '_')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned;
}

export function isExternalResourcePath(raw: string): boolean {
  const norm = String(raw ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
  // Mod-internal entity category folders (`Blocks/Resources/<id>/...`, `Items/Resources/<id>/...`) are part of the GameSet/Mod,
  // unless someone nested an install subtree (`Editor/`, `Audio/`, `Sounds/`, `Models/`, `Textures/`, `Shaders/`, etc.) inside them.
  if (
    /^(?:blocks|items)\/resources(?:\/|$)/i.test(norm) &&
    !/^(?:blocks|items)\/resources\/(?:editor|audio|sounds|models|textures|shaders|dashboard|fonts|(?:settings|default_input|theme)\.json)(?:\/|$)/i.test(norm)
  ) {
    return false;
  }
  return /(?:^|\/)resources(?:\/|$)/i.test(norm);
}

const REJECTED_RESOURCE_SUBPATH_RE = /^(?:shaders|dashboard|fonts)(?:\/|$)|^(?:settings\.json|default_input\.json|theme\.json)$/i;

/**
 * Normalizes an install `Resources/...` path into canonical casing, returning `null`
 * for non-resource paths or engine-internal files (`Shaders/`, `Settings.json`, etc.).
 */
export function canonicalizeWorkspaceResourcePath(raw: string): string | null {
  const norm = String(raw ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
  const m = norm.match(/(?:^|\/)resources\/(.+)$/i);
  if (!m || !m[1]) return null;
  const sub = m[1];
  if (REJECTED_RESOURCE_SUBPATH_RE.test(sub)) return null;

  let mSub: RegExpMatchArray | null;
  if (/^editor\/field-help\.json$/i.test(sub)) return 'Resources/Editor/field-help.json';
  if ((mSub = sub.match(/^editor\/(.+)$/i))) return `Resources/Editor/${mSub[1]}`;
  if ((mSub = sub.match(/^audio\/(.+\.(?:ogg|wav|mp3))$/i))) return `Resources/Audio/${mSub[1]}`;
  if ((mSub = sub.match(/^sounds\/(.+\.(?:ogg|wav|mp3))$/i))) return `Resources/Sounds/${mSub[1]}`;
  if ((mSub = sub.match(/^models\/mobs\/(.+\.obj)$/i))) return `Resources/Models/Mobs/${mSub[1]}`;
  if ((mSub = sub.match(/^textures\/mobs\/(.+\.png)$/i))) return `Resources/Textures/Mobs/${mSub[1]}`;
  if ((mSub = sub.match(/^models\/player\/(.+\.obj)$/i))) return `Resources/Models/Player/${mSub[1]}`;
  if ((mSub = sub.match(/^textures\/skins\/(.+\.(?:png|jpg|jpeg))$/i))) return `Resources/Textures/Skins/${mSub[1]}`;
  if ((mSub = sub.match(/^textures\/ui\/(.+\.png)$/i))) return `Resources/Textures/UI/${mSub[1]}`;
  if ((mSub = sub.match(/^textures\/effects\/(.+\.png)$/i))) return `Resources/Textures/Effects/${mSub[1]}`;
  if ((mSub = sub.match(/^textures\/items\/(.+\.png)$/i))) return `Resources/Textures/Items/${mSub[1]}`;
  if ((mSub = sub.match(/^textures\/blocks\/(.+\.png)$/i))) return `Resources/Textures/Blocks/${mSub[1]}`;
  if ((mSub = sub.match(/^textures\/emissions\/(.+\.png)$/i))) return `Resources/Textures/Emissions/${mSub[1]}`;
  if ((mSub = sub.match(/^models\/blocks\/(.+\.obj)$/i))) return `Resources/Models/Blocks/${mSub[1]}`;
  return null;
}


export interface PreparedWorkspaceImport {
  byRel: Record<string, Uint8Array>;
  cfg: Record<string, unknown>;
  modId: string;
  modName: string;
  description: string;
  author: string;
  version: string;
  extendsMod: string;
  pngByBase: Map<string, Uint8Array>;
  emByBase: Map<string, Uint8Array>;
  blockTexturePathByStem: Record<string, string>;
  emissionTexturePathByStem: Record<string, string>;
  objByBase: Map<string, string>;
  asteroids: Map<string, AsteroidConfig>;
  biomes: Map<string, BiomeConfig>;
  generatorSettings: GeneratorSettings | null;
  structures: Map<string, Record<string, unknown>>;
  shipPhysics: Record<string, unknown> | null;
  presets: Map<string, Record<string, unknown>>;
  languages: Map<string, Record<string, unknown>>;
  soundFiles: Map<string, Uint8Array>;
  installResources: Map<string, Uint8Array>;
  extraFiles: Map<string, Uint8Array>;
  fieldHelp: FieldHelpDefinitions;
  /** Paths of asteroid and biome files, keyed by `sourcePathKey`. */
  sourcePaths: Record<string, string>;
}

/**
 * The folder prefix (ending in "/") of the mod inside a picked folder, or "" when the picked folder is the mod itself.
 * A user may pick a wrapper folder (an unzipped `MyMod-main/`), the Extensions folder or the game's install root.
 */
export function findWorkspaceRootPrefix(files: Record<string, Uint8Array>): string {
  if (files['config.json'] || files['pack.json']) return '';
  const cfgCandidates = Object.keys(files)
    .filter((k) => k.endsWith('/config.json') || k.endsWith('/pack.json'))
    .sort((a, b) => a.split('/').length - b.split('/').length);
  if (cfgCandidates.length > 0) {
    const cfg = cfgCandidates[0]!;
    return cfg.slice(0, cfg.lastIndexOf('/') + 1);
  }
  const allKeys = Object.keys(files);
  if (allKeys.length > 0) {
    const firstSlash = allKeys[0]!.indexOf('/');
    if (firstSlash > 0) {
      const candidatePrefix = allKeys[0]!.slice(0, firstSlash + 1);
      const firstSeg = candidatePrefix.slice(0, -1);
      if (!SPACEBOX_TOP_DIRS.has(firstSeg) && allKeys.every((k) => k.startsWith(candidatePrefix))) {
        return candidatePrefix;
      }
    }
  }
  return '';
}

export function prepareWorkspaceImportIndex(rawFiles: Record<string, Uint8Array>): PreparedWorkspaceImport {
  const files: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(rawFiles)) {
    const cleanKey = sanitizeWorkspacePath(k);
    if (cleanKey) files[cleanKey] = v;
  }

  // The user may have picked a parent folder holding the mod (see findWorkspaceRootPrefix).
  const rootPrefix = findWorkspaceRootPrefix(files);
  const byRel: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(files)) {
    if (k.startsWith(rootPrefix)) {
      const rel = k.slice(rootPrefix.length);
      if (isExternalResourcePath(rel)) {
        const canonical = canonicalizeWorkspaceResourcePath(rel);
        if (canonical) byRel[canonical] = v;
      } else {
        byRel[rel] = v;
      }
      continue;
    }
    // If the user opened the Spacebox install root (containing both Mods/GameSets/Default and sibling Resources/),
    // preserve allowed sibling Resources/ runtime assets cleanly in canonical form.
    const canonical = canonicalizeWorkspaceResourcePath(k);
    if (canonical && !byRel[canonical]) {
      byRel[canonical] = v;
    }
  }

  let cfg: Record<string, unknown> = {};
  if (byRel['config.json']) {
    try {
      const parsed = parseLooseJson(dec.decode(byRel['config.json']));
      if (isPlainRecord(parsed)) cfg = parsed;
    } catch { cfg = {}; }
  }
  // Spacebox reads config keys case-insensitively, so "ModID" and "modid" mean ModId too.
  const modId = normalizeModId(getCI(cfg, 'ModId') ?? getCI(cfg, 'Id'));
  const modName = String(getCI(cfg, 'ModName') ?? getCI(cfg, 'Name') ?? modId);
  const description = String(getCI(cfg, 'Description') ?? 'Imported Spacebox Extension workspace.');
  const author = String(getCI(cfg, 'Author') ?? 'Community');
  const version = String(getCI(cfg, 'Version') ?? '0.1.0');
  const extendsMod = String(getCI(cfg, 'Extends') ?? 'default');

  // Index block PNGs, Models/Blocks/*.obj, and read-only installResources
  const pngByBase = new Map<string, Uint8Array>();
  const emByBase = new Map<string, Uint8Array>();
  const blockTexturePathByStem: Record<string, string> = {};
  const emissionTexturePathByStem: Record<string, string> = {};
  const objByBase = new Map<string, string>();
  const installResources = new Map<string, Uint8Array>();

  for (const [path, bytes] of Object.entries(byRel)) {
    const lower = path.toLowerCase();
    if (isExternalResourcePath(path)) {
      if (/^resources\/models\/blocks\/.+\.obj$/i.test(path)) {
        const objStr = dec.decode(bytes);
        const fileStem = path.slice(path.lastIndexOf('/') + 1).replace(/\.obj$/i, '');
        objByBase.set(fileStem, objStr);
        objByBase.set(path.slice('Resources/Models/Blocks/'.length).replace(/\.obj$/i, ''), objStr);
        objByBase.set(path.replace(/\.obj$/i, ''), objStr);
      } else if (/^resources\/textures\/blocks\/.+\.png$/i.test(path)) {
        const base = path.slice(path.lastIndexOf('/') + 1).replace(/\.png$/i, '');
        if (lower.includes('/emissions/')) {
          emByBase.set(base, bytes);
        } else {
          pngByBase.set(base, bytes);
        }
      } else if (/^resources\/textures\/emissions\/.+\.png$/i.test(path)) {
        const base = path.slice(path.lastIndexOf('/') + 1).replace(/\.png$/i, '');
        emByBase.set(base, bytes);
      } else {
        installResources.set(path, bytes);
      }
      continue;
    }

    if (path.split('/').some((seg) => seg.startsWith('_'))) continue;

    if (
      (path.startsWith('Models/Blocks/') || path.startsWith('Models/')) &&
      !lower.includes('/mobs/') &&
      !lower.includes('/player/') &&
      /\.obj$/i.test(path)
    ) {
      const objStr = dec.decode(bytes);
      const fileStem = path.slice(path.lastIndexOf('/') + 1).replace(/\.obj$/i, '');
      objByBase.set(fileStem, objStr);
      if (path.startsWith('Models/Blocks/')) {
        objByBase.set(path.slice('Models/Blocks/'.length).replace(/\.obj$/i, ''), objStr);
      }
      objByBase.set(path.replace(/\.obj$/i, ''), objStr);
    } else if (
      (path.startsWith('Blocks/') || path.startsWith('Emissions/')) &&
      /\.png$/i.test(path)
    ) {
      const base = path.slice(path.lastIndexOf('/') + 1).replace(/\.png$/i, '');
      if (lower.includes('/emissions/') || lower.startsWith('emissions/')) {
        emByBase.set(base, bytes);
        if (!emissionTexturePathByStem[base]) emissionTexturePathByStem[base] = path;
      } else {
        pngByBase.set(base, bytes);
        if (!blockTexturePathByStem[base]) blockTexturePathByStem[base] = path;
      }
    }
  }

  // Deserialization: Generation (Asteroids, Biomes, generator.json)
  const asteroids = new Map<string, AsteroidConfig>();
  const biomes = new Map<string, BiomeConfig>();
  let generatorSettings: GeneratorSettings | null = null;
  const sourcePaths: Record<string, string> = {};
  for (const [path, bytes] of Object.entries(byRel)) {
    if (path.startsWith('Generation/Asteroids/') && path.endsWith('.json')) {
      const id = path.slice('Generation/Asteroids/'.length).replace(/\.json$/i, '');
      try {
        const rawAst = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(rawAst)) {
          const ast = rawAst as unknown as AsteroidConfig;
          const key = typeof ast.Id === 'string' && ast.Id ? ast.Id : id;
          asteroids.set(key, ast);
          sourcePaths[sourcePathKey('asteroid', key)] = path;
        }
      } catch {}
    } else if (path.startsWith('Generation/Biomes/') && path.endsWith('.json')) {
      const id = path.slice('Generation/Biomes/'.length).replace(/\.json$/i, '');
      try {
        const rawBiome = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(rawBiome)) {
          const b = rawBiome as unknown as BiomeConfig;
          const key = typeof b.Id === 'string' && b.Id ? b.Id : id;
          biomes.set(key, b);
          sourcePaths[sourcePathKey('biome', key)] = path;
        }
      } catch {}
    } else if (path.toLowerCase() === 'generation/generator.json') {
      try {
        const rawGen = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(rawGen)) generatorSettings = rawGen as unknown as GeneratorSettings;
      } catch {}
    }
  }

  // Deserialization: Mod-local Sounds (Sounds/**/*.{ogg,wav,mp3} only; Resources/Audio/** stays in installResources)
  const soundFiles = new Map<string, Uint8Array>();
  for (const [path, bytes] of Object.entries(byRel)) {
    if (!isExternalResourcePath(path) && path.startsWith('Sounds/') && /\.(ogg|wav|mp3)$/i.test(path)) {
      soundFiles.set(path, bytes);
    }
  }

  // Deserialization: Spacebox 0.1.6 Structures, ships.json, Presets, and Languages
  const structures = new Map<string, Record<string, unknown>>();
  const parsedStructurePaths = new Set<string>();
  const presets = new Map<string, Record<string, unknown>>();
  const parsedPresetPaths = new Set<string>();
  const languages = new Map<string, Record<string, unknown>>();
  const parsedLanguagePaths = new Set<string>();
  let shipPhysics: Record<string, unknown> | null = null;
  let parsedShipsJson = false;

  if (byRel['ships.json']) {
    try {
      const rawShips = parseLooseJson(dec.decode(byRel['ships.json']));
      if (isPlainRecord(rawShips)) {
        shipPhysics = rawShips;
        parsedShipsJson = true;
      }
    } catch {}
  }

  for (const path of Object.keys(byRel).sort()) {
    const bytes = byRel[path]!;
    const segs = path.split('/');
    if (segs.some((s) => s.startsWith('_'))) continue;
    if (path.startsWith('Structures/') && /\.json$/i.test(path)) {
      const rel = path.slice('Structures/'.length);
      try {
        const parsed = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(parsed)) {
          structures.set(rel, parsed);
          parsedStructurePaths.add(path);
        }
      } catch {}
    } else if (path.startsWith('Presets/') && /\.json$/i.test(path)) {
      try {
        const parsed = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(parsed)) {
          const stem = segs[segs.length - 1]!.replace(/\.json$/i, '');
          const folder = segs.length >= 3 ? segs[segs.length - 2]! : stem;
          const id =
            typeof parsed.Id === 'string' && parsed.Id.trim()
              ? parsed.Id.trim()
              : stem.toLowerCase() !== 'preset'
              ? stem
              : folder;
          if (id) {
            presets.set(id, parsed);
            parsedPresetPaths.add(path);
          }
        }
      } catch {}
    } else if (path.startsWith('Languages/') && /\.json$/i.test(path)) {
      const rel = path.slice('Languages/'.length);
      try {
        const parsed = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(parsed)) {
          languages.set(rel, parsed);
          parsedLanguagePaths.add(path);
        }
      } catch {}
    }
  }

  // Deserialization: Extra Files (anything else preserved for All Files browser and roundtrip)
  const extraFiles = new Map<string, Uint8Array>();
  for (const [path, bytes] of Object.entries(byRel)) {
    const segs = path.split('/');
    if (segs.some((s) => s.startsWith('_'))) continue;
    if (
      !path.startsWith('Blocks/') &&
      !(path.startsWith('Items/') && /\.(json|png)$/i.test(path)) &&
      !path.startsWith('Projectiles/') &&
      !path.startsWith('Mobs/') &&
      !path.startsWith('Crafting/') &&
      !path.startsWith('Recipes/') &&
      !path.startsWith('Tutorials/') &&
      !path.startsWith('Generation/') &&
      !path.startsWith('Sounds/') &&
      !path.startsWith('Models/Blocks/') &&
      !parsedStructurePaths.has(path) &&
      !parsedPresetPaths.has(path) &&
      !parsedLanguagePaths.has(path) &&
      !(parsedShipsJson && path === 'ships.json') &&
      // Install-level resources (mob models, help file, sounds) are read for preview/help but are not part of the GameSet.
      !isExternalResourcePath(path) &&
      path !== 'config.json' &&
      path !== 'icon.png' &&
      path !== 'disassembly.json' &&
      path !== 'categories.json'
    ) {
      extraFiles.set(path, bytes);
    }
  }

  const helpBytes = byRel['Resources/Editor/field-help.json'] ?? byRel['Editor/field-help.json'] ?? byRel['field-help.json'];
  const fieldHelp = helpBytes ? parseFieldHelpFile(dec.decode(helpBytes)) : {};

  return {
    byRel, cfg, modId, modName, description, author, version, extendsMod,
    pngByBase, emByBase, blockTexturePathByStem, emissionTexturePathByStem,
    objByBase, asteroids, biomes, generatorSettings,
    structures, shipPhysics, presets, languages,
    soundFiles, installResources, extraFiles, fieldHelp, sourcePaths,
  };
}

export interface AtlasTileEntry {
  blockIndex: number;
  blockId: string;
  name: string;
  texKey: string;
  layer: TextureLayer;
  srcSize: number;
  x: number;
  y: number;
  cellSize: number;
}

export interface WorkspaceAtlas {
  width: number;
  height: number;
  cellSize: number;
  cols: number;
  rows: number;
  rgba: Uint8Array;
  tiles: AtlasTileEntry[];
}

export interface WorkspaceSummary {
  blockCount: number;
  patchCount: number;
  customCount: number;
  activeTexCount: number;
  offTexCount: number;
  emTexCount: number;
  modelCount: number;
  recipeCount: number;
  issueCount: number;
  blockResults: Map<string, StudioValidationResult>;
}

export interface WorkspaceFileEntry {
  path: string;
  kind: 'json' | 'obj' | 'png';
  bytes: Uint8Array;
}

export interface WorkspaceRegistrationResult {
  gameSet: GameSet;
  textures: { path: string; png: Uint8Array }[];
  models: { modelName: string; meshData: CompiledMeshData }[];
}

export interface DirectoryWritable {
  name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryWritable>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<{
    createWritable(): Promise<{ write(data: Uint8Array): Promise<void>; close(): Promise<void> }>;
  }>;
}
