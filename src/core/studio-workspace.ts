// Multi-block Spacebox Extension Workspace & Demo Project loader (olekkut's MechWorks 26-block demo + folder import/export).
import { decode, encode } from 'fast-png';
import { zipSync } from 'fflate';
import { detectObjSpec } from './aeroshapes';
import { parseLooseJson, type GameSet } from './gameset';
import { MECHWORKS_FOLDER_NAME, MECHWORKS_MOD_ID, MECH_SPECS, type MechBlockSpec } from './mechworks';
import { TILES, buildBlockTexturesRgba, mechworksIconPng } from './mechworks-tex';
import {
  STUDIO_TEX_SIZES,
  compileProjectMeshData,
  compileProjectToObj,
  boxFaceDims,
  createBoxElement,
  emitNativeCubeBlockFiles,
  flattenTextureSlots,
  createPresetProject,
  createStudioTexture,
  decodePngToRgba,
  encodeLayerPng,
  layerHasPixels,
  nextElementId,
  parseObjToStudioMesh,
  registerCustomBlockInGameSet,
  renderStudioModIcon,
  typeSectionFor,
  validateStudioProject,
  type CompiledMeshData,
  type StudioBlockType,
  type StudioElement,
  type StudioFaceName,
  type StudioTexture,
  type StudioTextureSlot,
  type StudioMesh,
  type StudioProject,
  type StudioTexSize,
  type StudioUvRegion,
  type StudioValidationResult,
  type TextureLayer,
  type UVRectPx,
  type V3,
} from './model-studio';
import type { PlayerSpawnParameters, GameMode } from './player';
import type { ItemJSON } from './items';
import type { ProjectileJSON } from './projectiles';
import type { MobJSON } from './mobs';
import type { BlueprintJSON, MachineRecipeCatalog, CraftingCategories } from './recipes';
import type { DisassemblyConfig, DisassemblyItemJSON } from './disassembly';
import type { LootTable } from './loot';
import type { TutorialJSON } from './tutorials';
import type { AsteroidConfig, BiomeConfig, GeneratorSettings } from './generation';
import { blockCellSize, flatPanelSize } from './block-shapes';
import { parseFieldHelpFile, type FieldHelpDefinitions } from './field-schema';
import { getVersionProfile, type SpaceboxVersionId } from '../schema/versions';

export interface StudioWorkspace {
  modId: string;
  modName: string;
  description: string;
  author: string;
  version: string;
  extendsMod: string;
  /** Target Spacebox schema version profile (auto-detected from config.json or chosen by user). */
  targetVersion?: SpaceboxVersionId;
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
  soundFiles?: Map<string, Uint8Array> | Record<string, Uint8Array>;
  soundMappings?: Map<string, string[]> | Record<string, string[]>;
  blockTextures?: Map<string, Uint8Array>;
  emissionTextures?: Map<string, Uint8Array>;
  extraFiles?: Map<string, Uint8Array> | Record<string, Uint8Array>;
  rawFiles?: Map<string, Uint8Array> | Record<string, Uint8Array>;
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

const clamp = (n: number, lo: number, hi: number) => (n < lo ? lo : n > hi ? hi : n);
const enc = new TextEncoder();
const dec = new TextDecoder();
const jsonBytes = (v: unknown): Uint8Array => enc.encode(JSON.stringify(v, null, 2) + '\n');
const allFaces = (name: string) => ({ All: name, Up: name, Down: name, Left: name, Right: name, Forward: name, Back: name });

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

function titleFromId(id: string): string {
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

function blockTypeForId(id: string, rawType?: unknown): StudioBlockType {
  if (typeof rawType === 'string') {
    const low = rawType.toLowerCase();
    if (low === 'block' || low === 'cube') return 'cube';
    if (low === 'furnace' || low === 'crusher' || low === 'storage' || low === 'explosive' || low === 'cannon' ||
      low === 'shipconsole' || low === 'radar' || low === 'oxygengenerator' || low === 'thruster' || low === 'door' || low === 'generator') {
      return low;
    }
  }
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

function shiftObjYToCentered(mesh: StudioMesh, yShift: number): StudioMesh {
  if (!yShift) return mesh;
  for (let i = 1; i < mesh.positions.length; i += 3) {
    mesh.positions[i] = Math.round((mesh.positions[i]! + yShift) * 100000) / 100000;
  }
  mesh.pivot = [mesh.pivot[0], mesh.pivot[1] + yShift, mesh.pivot[2]];
  return mesh;
}

function mechSpecToProject(spec: MechBlockSpec): StudioProject {
  const objText = spec.buildMesh().toObj(spec.modelName);
  const rawMesh = shiftObjYToCentered(parseObjToStudioMesh(objText, spec.modelName, false), -0.5);
  const elements = splitMeshComponents(rawMesh, MECHWORKS_UV_TILES);
  const rawTex = buildBlockTexturesRgba(spec.theme);
  const texture = createStudioTexture(128);
  texture.on = rawTex.active;
  if (rawTex.inactive) texture.off = rawTex.inactive;
  if (rawTex.emission) texture.em = rawTex.emission;

  const uvRegions: StudioUvRegion[] = MECHWORKS_UV_TILES.map((t, i) => ({
    elementId: `atlas_${i}`,
    label: t.label,
    uv: t.uv,
  }));

  return {
    meta: {
      modId: MECHWORKS_MOD_ID,
      modName: MECHWORKS_FOLDER_NAME,
      author: 'olekkut',
      version: '0.1.0',
      blockId: spec.id,
      name: titleFromId(spec.id),
      description: 'Volumetric industrial block model from MechWorks.',
      category: 'machines',
      type: blockTypeForId(spec.id),
      mass: 6,
      durability: 60,
      powerToDrill: 2,
      isTransparent: true,
      frontDirection: spec.frontDirection ?? { x: 0, y: 0, z: 1 },
      sound: 'placeMetal',
      makes: 1,
      ingredients: [{ item: 'iron_panels', qty: 4 }, { item: 'electronic_circuit', qty: 1 }],
      isPatch: true,
      modelName: spec.modelName,
      texName: spec.texName,
    },
    elements,
    texture,
    uvRegions,
  };
}

/** Creates the pre-loaded 26-block olekkut's MechWorks demo Extension workspace right inside 3D Studio. */
export function createMechWorksDemoWorkspace(): StudioWorkspace {
  return {
    modId: MECHWORKS_MOD_ID,
    modName: MECHWORKS_FOLDER_NAME,
    description: 'Volumetric industrial models and textures for functional blocks.',
    author: 'olekkut',
    version: '0.1.0',
    extendsMod: 'default',
    iconPng: mechworksIconPng(),
    projects: MECH_SPECS.map(mechSpecToProject),
  };
}

const NOT_BLOCK_JSON = new Set(['blueprint.json', 'recipes.json', 'order.json', 'categories.json']);
const SPACEBOX_TOP_DIRS = new Set([
  'Blocks', 'Items', 'Models', 'Resources', 'Player', 'Projectiles',
  'Mobs', 'Generation', 'Recipes', 'Crafting', 'Tutorials', 'Sounds', 'GameModes',
]);

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function toStringFaceMap(raw: unknown): Record<string, string> {
  if (typeof raw === 'string') return { All: raw };
  if (!isPlainRecord(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

function sanitizeWorkspacePath(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const norm = raw.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm || norm.endsWith('/') || /[\x00-\x1f\x7f:]/.test(norm)) return null;
  const segs = norm.split('/');
  if (segs.some((s) => !s || s === '.' || s === '..')) return null;
  return norm;
}

function sanitizeWorkspaceSegment(raw: string, fallback: string): string {
  const cleaned = String(raw ?? '')
    .replace(/[\x00-\x1f\x7f\\/:*?"<>|]/g, '_')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned;
}

function isExternalResourcePath(raw: string): boolean {
  const norm = raw.replace(/\\/g, '/').replace(/^\/+/, '');
  return /^resources(\/|$)/i.test(norm);
}

/** Imports an unpacked Spacebox Extension/GameSet folder (for example Mods/Extensions/olekkut's MechWorks or Mods/GameSets/Default). */
export function importWorkspaceFromFiles(rawFiles: Record<string, Uint8Array>): StudioWorkspace {
  const files: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(rawFiles)) {
    const cleanKey = sanitizeWorkspacePath(k);
    if (cleanKey) files[cleanKey] = v;
  }

  // Find root prefix if user picked a parent folder containing config.json or common top-level directory
  let rootPrefix = '';
  if (!files['config.json'] && !files['pack.json']) {
    const cfgCandidates = Object.keys(files)
      .filter((k) => k.endsWith('/config.json') || k.endsWith('/pack.json'))
      .sort((a, b) => a.split('/').length - b.split('/').length);
    if (cfgCandidates.length > 0) {
      const cfg = cfgCandidates[0]!;
      rootPrefix = cfg.slice(0, cfg.lastIndexOf('/') + 1);
    } else {
      const allKeys = Object.keys(files);
      if (allKeys.length > 0) {
        const firstSlash = allKeys[0]!.indexOf('/');
        if (firstSlash > 0) {
          const candidatePrefix = allKeys[0]!.slice(0, firstSlash + 1);
          const firstSeg = candidatePrefix.slice(0, -1);
          if (!SPACEBOX_TOP_DIRS.has(firstSeg) && allKeys.every((k) => k.startsWith(candidatePrefix))) {
            rootPrefix = candidatePrefix;
          }
        }
      }
    }
  }
  const byRel: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(files)) {
    if (k.startsWith(rootPrefix)) {
      byRel[k.slice(rootPrefix.length)] = v;
      continue;
    }
    // If the user opened the Spacebox install root (containing both Mods/GameSets/Default and sibling Resources/),
    // preserve sibling Resources/ mob models, mob textures, and Editor/field-help.json so real in-game models render.
    const resMatch = k.match(/(?:^|\/)(Resources\/(?:Models\/Mobs|Textures\/Mobs|Editor)\/.+)$/i);
    if (resMatch && resMatch[1]) {
      const normalized = resMatch[1].replace(/^resources\//i, 'Resources/');
      if (!byRel[normalized]) byRel[normalized] = v;
    }
  }

  let cfg: Record<string, unknown> = {};
  if (byRel['config.json']) {
    try {
      const parsed = parseLooseJson(dec.decode(byRel['config.json']));
      if (isPlainRecord(parsed)) cfg = parsed;
    } catch { cfg = {}; }
  }
  const modId = String(cfg.ModId ?? cfg.Id ?? 'imported_mod').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'imported_mod';
  const modName = String(cfg.ModName ?? cfg.Name ?? modId);
  const description = String(cfg.Description ?? 'Imported Spacebox Extension workspace.');
  const author = String(cfg.Author ?? 'Community');
  const version = String(cfg.Version ?? '0.1.0');
  const extendsMod = String(cfg.Extends ?? 'default');

  // Index block PNGs and Models/Blocks/*.obj (supporting both Extension and full GameSet folder structures)
  const pngByBase = new Map<string, Uint8Array>();
  const emByBase = new Map<string, Uint8Array>();
  const objByBase = new Map<string, string>();
  for (const [path, bytes] of Object.entries(byRel)) {
    const lower = path.toLowerCase();
    if (
      (path.startsWith('Models/Blocks/') || path.startsWith('Resources/Models/Blocks/') || path.startsWith('Models/')) &&
      !lower.includes('/mobs/') &&
      /\.obj$/i.test(path)
    ) {
      const objStr = dec.decode(bytes);
      const fileStem = path.slice(path.lastIndexOf('/') + 1).replace(/\.obj$/i, '');
      objByBase.set(fileStem, objStr);
      if (path.startsWith('Models/Blocks/')) {
        objByBase.set(path.slice('Models/Blocks/'.length).replace(/\.obj$/i, ''), objStr);
      } else if (path.startsWith('Resources/Models/Blocks/')) {
        objByBase.set(path.slice('Resources/Models/Blocks/'.length).replace(/\.obj$/i, ''), objStr);
      }
      objByBase.set(path.replace(/\.obj$/i, ''), objStr);
    } else if (
      (path.startsWith('Blocks/') ||
        path.startsWith('Resources/Textures/Blocks/') ||
        path.startsWith('Resources/Textures/Emissions/') ||
        path.startsWith('Emissions/') ||
        (path.startsWith('Resources/Textures/') && !lower.includes('/items/') && !lower.includes('/mobs/'))) &&
      /\.png$/i.test(path)
    ) {
      const base = path.slice(path.lastIndexOf('/') + 1).replace(/\.png$/i, '');
      if (lower.includes('/emissions/') || lower.startsWith('emissions/')) {
        emByBase.set(base, bytes);
      } else {
        pngByBase.set(base, bytes);
      }
    }
  }

  const resolveTexName = (raw: unknown): string => {
    if (typeof raw !== 'string' || !raw) return '';
    const norm = raw.replace(/\\/g, '/');
    const stem = (norm.includes('/') ? norm.slice(norm.lastIndexOf('/') + 1) : norm).replace(/\.png$/i, '');
    return stem;
  };

  const projects: StudioProject[] = [];
  const blockPaths = Object.keys(byRel).filter((p) => p.startsWith('Blocks/') && p.endsWith('.json')).sort();
  for (const p of blockPaths) {
    const parts = p.split('/');
    const file = parts[parts.length - 1]!;
    const folder = parts[parts.length - 2]!;
    if (NOT_BLOCK_JSON.has(file.toLowerCase())) continue;
    // Support Blocks/<Cat>/<id>/<id>.json, Blocks/<Cat>/<id>/block.json, Blocks/<Cat>/<id>.json, Blocks/<id>.json
    const isStandardSubfolderBlock = file === `${folder}.json` || file.toLowerCase() === 'block.json';
    const isDirectCategoryBlock = parts.length <= 3;
    if (!isStandardSubfolderBlock && !isDirectCategoryBlock) continue;

    let j: Record<string, unknown>;
    try { j = parseLooseJson(dec.decode(byRel[p]!)) as Record<string, unknown>; } catch { continue; }
    if (!j || typeof j !== 'object' || Array.isArray(j)) continue;
    if (j.Product !== undefined && j.Ingredients !== undefined && j.ID === undefined) continue;

    const fileStem = file.replace(/\.json$/i, '');
    const defaultId = fileStem.toLowerCase() === 'block' ? folder : fileStem;
    const blockId = String(j.ID ?? defaultId);
    const rawModelStr = typeof j.Model === 'string' ? j.Model.replace(/\\/g, '/').replace(/\.obj$/i, '') : '';
    const modelRaw = rawModelStr.includes('/') ? rawModelStr.slice(rawModelStr.lastIndexOf('/') + 1) : rawModelStr;
    const isPatch = p.startsWith('Blocks/Patches/');

    const texturesObj = isPlainRecord(j.Textures) ? j.Textures : {};
    const activeRaw = texturesObj.Active;
    const inactiveRaw = texturesObj.Inactive;
    const activeParsed = toStringFaceMap(activeRaw);
    const activeMap: Record<string, string> =
      Object.keys(activeParsed).length > 0
        ? activeParsed
        : (typeof j.Texture === 'string' ? { All: j.Texture } : {});
    const inactiveMap: Record<string, string> = toStringFaceMap(inactiveRaw);

    const texActiveName = resolveTexName(activeMap.All ?? activeMap.Forward ?? activeMap.Up ?? Object.values(activeMap)[0] ?? '');
    const objText = objByBase.get(rawModelStr) ?? objByBase.get(modelRaw);

    // ---- textures and box UVs -------------------------------------------------------------------------------
    // Plain cubes: one texture maps in full to every face; distinct per-face textures are packed into a flat UV net.
    const FACE_TO_STUDIO: Record<string, StudioFaceName> = { Forward: 'south', Back: 'north', Left: 'west', Right: 'east', Up: 'up', Down: 'down' };
    const faceNames = Object.keys(FACE_TO_STUDIO);
    const activeFace = (f: string) => resolveTexName(activeMap[f] ?? activeMap.All ?? '');
    const inactiveFace = (f: string) => resolveTexName(inactiveMap[f] ?? inactiveMap.All ?? '');
    const distinct: string[] = [];
    if (!objText) {
      for (const f of faceNames) {
        const n = activeFace(f);
        if (n && pngByBase.has(n) && !distinct.includes(n)) distinct.push(n);
      }
    }

    let texSize: StudioTexSize = 64;
    const firstName = distinct[0] ?? texActiveName;
    const firstPng = pngByBase.get(firstName);
    if (firstPng) {
      try {
        const info = decode(firstPng);
        const maxDim = Math.max(info.width, info.height);
        texSize = STUDIO_TEX_SIZES.find((s) => s >= maxDim) ?? 1024;
      } catch { texSize = 64; }
    }
    const faceUv: Partial<Record<StudioFaceName, UVRectPx>> = {};
    let texture: StudioTexture;
    if (distinct.length > 1) {
      texSize = 128;
      texture = createStudioTexture(texSize);
      const g = Math.ceil(Math.sqrt(distinct.length));
      const cell = Math.floor(texSize / g);
      const rectOf = new Map<string, UVRectPx>();
      const blit = (dst: Uint8Array, src: Uint8Array, x0: number, y0: number) => {
        for (let y = 0; y < cell; y++) {
          const si = y * cell * 4;
          dst.set(src.subarray(si, si + cell * 4), ((y0 + y) * texSize + x0) * 4);
        }
      };
      distinct.forEach((name, i) => {
        const x0 = (i % g) * cell, y0 = Math.floor(i / g) * cell;
        rectOf.set(name, [x0, y0, x0 + cell, y0 + cell]);
        const onPng = pngByBase.get(name)!;
        blit(texture.on, decodePngToRgba(onPng, cell, cell), x0, y0);
        const firstFace = faceNames.find((f) => activeFace(f) === name)!;
        const offPng = pngByBase.get(inactiveFace(firstFace)) ?? onPng;
        blit(texture.off, decodePngToRgba(offPng, cell, cell), x0, y0);
        const emPng2 = emByBase.get(name);
        if (emPng2) blit(texture.em, decodePngToRgba(emPng2, cell, cell), x0, y0);
      });
      for (const f of faceNames) {
        const r = rectOf.get(activeFace(f));
        if (r) faceUv[FACE_TO_STUDIO[f]!] = [...r] as UVRectPx;
      }
    } else {
      texture = createStudioTexture(texSize);
      const activePng = pngByBase.get(distinct[0] ?? texActiveName);
      const offPng = pngByBase.get(resolveTexName(inactiveMap.All ?? inactiveMap.Forward ?? inactiveMap.Up ?? Object.values(inactiveMap)[0] ?? ''));
      const emPng = emByBase.get(distinct[0] ?? texActiveName);
      if (activePng) texture.on = decodePngToRgba(activePng, texSize, texSize);
      if (offPng) texture.off = decodePngToRgba(offPng, texSize, texSize);
      if (emPng) texture.em = decodePngToRgba(emPng, texSize, texSize);
      // The whole texture, never the 16x16 corner that createBoxElement starts from.
      for (const sf of Object.values(FACE_TO_STUDIO)) faceUv[sf] = [0, 0, texSize, texSize];
    }

    const cells = blockCellSize({ size: j.Size as { x?: number; y?: number; z?: number } | undefined });
    // Multi-cell blocks and wall frames/signs get a pixel-aligned net: each face is (cells * CellPixels) pixels and,
    // without TextureFit, a smaller face texture repeats once per cell instead of stretching across the face.
    const flat = objText ? null : flatPanelSize({
      blockId, rawType: typeof j.Type === 'string' ? j.Type : undefined,
      size: j.Size as { x?: number; y?: number; z?: number } | undefined,
      frame: j.Frame as { Width?: number; Height?: number } | undefined,
      sign: j.Sign as { Width?: number; Height?: number } | undefined,
    });
    let boxFrom: V3 = [-cells.x / 2, -cells.y / 2, -cells.z / 2];
    let boxTo: V3 = [cells.x / 2, cells.y / 2, cells.z / 2];
    // Several texture files, multi-cell blocks and wall frames/signs keep every PNG as its own texture slot at its
    // native size; each face samples the whole slot. Without TextureFit a texture smaller than the face repeats once
    // per cell (a 32 px texture shows twice across a 2x1 face), like the game draws it.
    let textureSlots: StudioTextureSlot[] | undefined;
    const faceTex: Partial<Record<StudioFaceName, { id: string; repeat?: [number, number] }>> = {};
    if (!objText && (flat || distinct.length > 1 || cells.x * cells.y * cells.z > 1)) {
      const boxSize: V3 = flat ? [flat.width, flat.height, flat.depth] : [cells.x, cells.y, cells.z];
      if (flat) {
        // Resting on the floor, centred on the cell's depth axis.
        boxFrom = [-flat.width / 2, -0.5, -flat.depth / 2];
        boxTo = [flat.width / 2, -0.5 + flat.height, flat.depth / 2];
      }
      const cellPx = typeof j.CellPixels === 'number' && j.CellPixels > 0 ? j.CellPixels : 32;
      const fit = j.TextureFit === true;
      const faceDims = boxFaceDims(boxSize);
      const native = (bytes: Uint8Array | undefined, w?: number, h?: number) => {
        if (!bytes) return null;
        try {
          const info = decode(bytes);
          const W = w ?? info.width, H = h ?? info.height;
          return { w: W, h: H, rgba: decodePngToRgba(bytes, W, H) };
        } catch { return null; }
      };
      const slots = new Map<string, StudioTextureSlot>();
      const slotFor = (onName: string, offName: string): StudioTextureSlot | null => {
        if (!onName) return null;
        const hit = slots.get(onName);
        if (hit) return hit;
        const on = native(pngByBase.get(onName));
        if (!on) return null;
        const off = offName && offName !== onName ? native(pngByBase.get(offName), on.w, on.h) : null;
        const em = native(emByBase.get(onName), on.w, on.h);
        const len = on.w * on.h * 4;
        const slot: StudioTextureSlot = {
          id: `tex_${slots.size + 1}`,
          name: `${onName}.png`,
          width: on.w,
          height: on.h,
          on: on.rgba,
          off: off?.rgba ?? new Uint8Array(len),
          em: em?.rgba ?? new Uint8Array(len),
        };
        slots.set(onName, slot);
        return slot;
      };
      const flatName = (m: Record<string, string>, sf: StudioFaceName) =>
        sf === 'south' ? resolveTexName(m.Up ?? m.Forward ?? m.All ?? '') : resolveTexName(m.All ?? m.Down ?? '');
      for (const [gameFace, sf] of Object.entries(FACE_TO_STUDIO) as Array<[string, StudioFaceName]>) {
        const onName = flat ? flatName(activeMap, sf) : activeFace(gameFace);
        const offName = flat ? (Object.keys(inactiveMap).length ? flatName(inactiveMap, sf) : '') : inactiveFace(gameFace);
        const slot = slotFor(onName, offName);
        if (!slot) continue;
        faceUv[sf] = [0, 0, slot.width, slot.height];
        const [bw, bh] = faceDims[sf];
        const nx = fit ? 1 : Math.max(1, Math.round((bw * cellPx) / slot.width));
        const ny = fit ? 1 : Math.max(1, Math.round((bh * cellPx) / slot.height));
        faceTex[sf] = { id: slot.id, ...(nx > 1 || ny > 1 ? { repeat: [nx, ny] as [number, number] } : {}) };
      }
      if (slots.size > 0) {
        textureSlots = [...slots.values()];
        texture = textureSlots[0]!;
      }
    }
    let sizeBaked = false;
    let elements: StudioElement[] = [];
    let uvRegions: StudioUvRegion[] | undefined;
    if (!objText) {
      // A 2x2x1 door or 4x3x1 gate keeps its real proportions instead of being squashed into a 1x1x1 cube.
      const box = createBoxElement({ name: 'Block Cube', from: boxFrom, to: boxTo });
      for (const [sf, uv] of Object.entries(faceUv)) box.faces[sf as StudioFaceName].uv = uv as UVRectPx;
      for (const [sf, t] of Object.entries(faceTex)) {
        const face = box.faces[sf as StudioFaceName];
        face.textureId = t!.id;
        if (t!.repeat) face.repeat = t!.repeat;
      }
      elements = [box];
      sizeBaked = true;
    } else {
      const spec = detectObjSpec(objText, dec.decode(byRel[p]!));
      const yShift = spec.min[1] === 0 ? -0.5 : 0;
      const rawMesh = shiftObjYToCentered(parseObjToStudioMesh(objText, modelRaw, false), yShift);
      const isMech = modId === MECHWORKS_MOD_ID || modelRaw.startsWith('mw_');
      elements = splitMeshComponents(rawMesh, isMech ? MECHWORKS_UV_TILES : undefined);
      if (isMech) uvRegions = MECHWORKS_UV_TILES.map((t, i) => ({ elementId: `atlas_${i}`, label: t.label, uv: t.uv }));
    }

    const fd = isPlainRecord(j.FrontDirection) ? j.FrontDirection : undefined;
    const finiteOr = (v: unknown, fallback: number): number => {
      const n = Number(v);
      return Number.isFinite(n) ? n : fallback;
    };
    const rawDesc = String(j.Description ?? 'Imported block from Spacebox Extension.').replace(/\d+/g, '').slice(0, 72);
    const inferredCategory =
      parts.length >= 3 && parts[1] !== 'Patches' && parts[1] !== 'Custom'
        ? parts[1]!.toLowerCase()
        : 'machines';
    const soundsObj = isPlainRecord(j.Sounds) ? j.Sounds : undefined;
    projects.push({
      meta: {
        modId,
        modName,
        author,
        version,
        blockId,
        name: String(j.Name ?? titleFromId(blockId)).slice(0, 20),
        description: rawDesc || 'Custom volumetric Spacebox block.',
        category: String(j.Category ?? inferredCategory),
        type: blockTypeForId(blockId, j.Type),
        mass: clamp(Number(j.Mass ?? 5) || 5, 1, 255),
        durability: clamp(Number(j.Durability ?? 50) || 50, 1, 255),
        powerToDrill: clamp(Number(j.PowerToDrill ?? 2) || 0, 0, 255),
        efficiency: typeof j.Efficiency === 'number' && j.Efficiency > 0 ? j.Efficiency : 1,
        isTransparent: j.IsTransparent === true || !!objText,
        frontDirection: { x: finiteOr(fd?.x, 0), y: finiteOr(fd?.y, 0), z: finiteOr(fd?.z, 1) },
        sound: typeof j.Sound === 'string' ? j.Sound : (typeof soundsObj?.Place === 'string' ? soundsObj.Place : 'placeMetal'),
        makes: 1,
        ingredients: [{ item: 'iron_panels', qty: 4 }],
        isPatch,
        ...(!objText && !flat && cells.x === 1 && cells.y === 1 && cells.z === 1 ? { cubeMapping: distinct.length > 1 ? 'six_face' as const : 'single' as const } : {}),
        modelName: modelRaw || blockId,
        ...(objText ? { modelObj: objText } : {}),
        texName: texActiveName || `${blockId}Tex`,
        ...(isPlainRecord(j.Textures) ? { textures: j.Textures } : {}),
        ...(isPlainRecord(j.Size) ? { size: j.Size as { x: number; y: number; z: number } } : {}),
        ...(typeof j.Rotation === 'string' ? { rotation: j.Rotation } : {}),
        ...(typeof j.ThrusterForce === 'number' ? { thrusterForce: j.ThrusterForce } : {}),
        ...(isPlainRecord(j.Torques) ? { torques: j.Torques as { x: number; y: number; z: number } } : {}),
        ...(isPlainRecord(j.Cannon) ? { cannon: j.Cannon } : {}),
        ...(isPlainRecord(j.Explosive) ? { explosive: j.Explosive } : {}),
        ...(isPlainRecord(j.Generator) ? { generator: j.Generator } : {}),
        ...(sizeBaked ? { sizeBaked: true } : {}),
        ...(typeof j.Type === 'string' ? { rawType: j.Type } : {}),
        ...(typeof j.TextureFit === 'boolean' ? { textureFit: j.TextureFit } : {}),
        ...(typeof j.CellPixels === 'number' ? { cellPixels: j.CellPixels } : {}),
        ...(isPlainRecord(j.Frame) ? { frame: j.Frame } : {}),
        ...(isPlainRecord(j.Sign) ? { sign: j.Sign } : {}),
        ...(isPlainRecord(j.Door) ? { door: j.Door } : {}),
        ...(j.LightColor !== undefined ? { lightColor: j.LightColor } : {}),
        ...(soundsObj ? { sounds: soundsObj } : {}),
        rawBlockJson: j,
        ...(isPlainRecord(j.StorageSize) ? { storageSize: j.StorageSize as { x: number; y: number } } : {}),
        ...(isPlainRecord(j.Disassembler) ? { disassembler: j.Disassembler } : {}),
        ...(typeof j.Drop === 'string' ? { drop: j.Drop } : {}),
        ...(typeof j.DropQuantity === 'number' ? { dropQuantity: j.DropQuantity } : {}),
      },
      elements,
      texture,
      ...(textureSlots ? { textures: textureSlots } : {}),
      uvRegions,
    });
  }

  // A GameSet or pack without blocks (for example Empty or a texture pack) is valid: it simply has no block projects.

  let player: PlayerSpawnParameters | undefined;
  if (byRel['Player/spawn_parameters.json']) {
    try {
      const parsed = parseLooseJson(dec.decode(byRel['Player/spawn_parameters.json']));
      if (isPlainRecord(parsed)) player = parsed as unknown as PlayerSpawnParameters;
    } catch {}
  }

  let gameModes: GameMode[] | undefined;
  if (byRel['GameModes/game_modes.json']) {
    try {
      const parsed = parseLooseJson(dec.decode(byRel['GameModes/game_modes.json']));
      if (Array.isArray(parsed)) {
        gameModes = parsed.filter((m): m is GameMode => isPlainRecord(m) as boolean);
      }
    } catch {}
  }

  const items: ItemJSON[] = [];
  const itemSprites = new Map<string, Uint8Array>();
  const itemSpriteByItem: Record<string, string> = {};
  const pngStemsByFolder = new Map<string, string[]>();
  for (const [path, bytes] of Object.entries(byRel)) {
    if (path.startsWith('Items/') && path.endsWith('.json') && !path.endsWith('order.json')) {
      try {
        const it = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(it) && typeof it.ID === 'string' && it.ID.trim()) {
          items.push(it as unknown as ItemJSON);
        }
      } catch {}
    } else if ((path.startsWith('Items/') || path.startsWith('Resources/Textures/Items/')) && /\.png$/i.test(path)) {
      const filename = path.split('/').pop()?.replace(/\.png$/i, '');
      // Emissions/ images are glow maps: they never replace the base sprite of the same name.
      if (/(^|\/)emissions\//i.test(path)) {
        if (filename && !emByBase.has(filename)) emByBase.set(filename, bytes);
        continue;
      }
      if (filename) {
        itemSprites.set(filename, bytes);
        const folder = path.slice(0, path.lastIndexOf('/'));
        const list = pngStemsByFolder.get(folder) ?? [];
        list.push(filename);
        pngStemsByFolder.set(folder, list);
      }
    }
  }

  // An item whose Sprite/ID name matches no file may still have a PNG sitting beside its JSON.
  for (const [path] of Object.entries(byRel)) {
    if (!path.startsWith('Items/') || !path.endsWith('.json') || path.endsWith('order.json') || path.endsWith('blueprint.json')) continue;
    const folder = path.slice(0, path.lastIndexOf('/'));
    const stems = pngStemsByFolder.get(folder);
    if (!stems?.length) continue;
    const it = items.find((x) => x.ID === path.slice(path.lastIndexOf('/') + 1).replace(/\.json$/i, '')) ?? items.find((x) => stems.includes(String(x.Sprite ?? '')));
    if (it) itemSpriteByItem[it.ID] = (typeof it.Sprite === 'string' && stems.includes(it.Sprite)) ? it.Sprite : stems[0]!;
  }

  for (const [path, bytes] of Object.entries(byRel)) {
    if (path.startsWith('Pictures/') && /\.png$/i.test(path)) {
      const filename = path.split('/').pop()?.replace(/\.png$/i, '');
      if (filename && !itemSprites.has(`Pictures/${filename}`)) itemSprites.set(`Pictures/${filename}`, bytes);
    }
  }

  let itemOrder: string[] | undefined;
  if (byRel['Items/order.json']) {
    try {
      const parsed = parseLooseJson(dec.decode(byRel['Items/order.json']));
      if (Array.isArray(parsed)) {
        itemOrder = parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {}
  }

  const projectiles: Record<string, ProjectileJSON> = {};
  for (const [path, bytes] of Object.entries(byRel)) {
    if (path.startsWith('Projectiles/') && path.endsWith('.json')) {
      const id = path.slice('Projectiles/'.length).replace(/\.json$/i, '');
      try {
        const pr = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(pr)) projectiles[id] = pr as unknown as ProjectileJSON;
      } catch {}
    }
  }

  const mobs: Record<string, MobJSON> = {};
  const mobAssets = new Map<string, Uint8Array>();
  for (const [path, bytes] of Object.entries(byRel)) {
    if (path.startsWith('Mobs/') && path.endsWith('.json')) {
      const id = path.slice('Mobs/'.length).replace(/\.json$/i, '');
      try {
        const mb = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(mb)) mobs[id] = mb as unknown as MobJSON;
      } catch {}
    } else if (
      (path.startsWith('Mobs/') || /^resources\/(models|textures)\/mobs\//i.test(path)) &&
      !path.endsWith('.json')
    ) {
      mobAssets.set(path, bytes);
    }
  }

  // Deserialization: Disassembly (disassembly.json)
  let disassemblyConfig: DisassemblyConfig | null = null;
  const disassemblyItems = new Map<string, DisassemblyItemJSON>();
  if (byRel['disassembly.json']) {
    try {
      const parsed = parseLooseJson(dec.decode(byRel['disassembly.json']));
      if (isPlainRecord(parsed)) {
        disassemblyConfig = parsed as unknown as DisassemblyConfig;
        if (Array.isArray(disassemblyConfig.Items)) {
          for (const it of disassemblyConfig.Items) {
            if (isPlainRecord(it) && typeof it.Item === 'string' && it.Item) {
              disassemblyItems.set(it.Item, it as unknown as DisassemblyItemJSON);
            }
          }
        }
      }
    } catch {}
  }

  // Deserialization: Machine Recipes (Recipes/*.json) & Blueprints
  const machineRecipes = new Map<string, MachineRecipeCatalog>();
  const blueprints = new Map<string, BlueprintJSON>();

  for (const [path, bytes] of Object.entries(byRel)) {
    const lower = path.toLowerCase();
    if (path.startsWith('Recipes/') && path.endsWith('.json')) {
      const filename = path.slice('Recipes/'.length).replace(/\.json$/i, '');
      try {
        const parsed = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(parsed) && Array.isArray(parsed.Recipes)) {
          const type = String(parsed.Type || filename);
          machineRecipes.set(type, parsed as unknown as MachineRecipeCatalog);
        } else if (isPlainRecord(parsed) && (parsed.Product || parsed.Ingredients)) {
          blueprints.set(filename, parsed as unknown as BlueprintJSON);
        }
      } catch {}
    } else if (
      lower.endsWith('/blueprint.json') ||
      lower === 'blueprint.json' ||
      (path.startsWith('Crafting/') && lower.endsWith('.json') && !lower.endsWith('categories.json'))
    ) {
      try {
        const rawBp = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(rawBp) && (rawBp.Product || rawBp.Ingredients)) {
          const bp = rawBp as unknown as BlueprintJSON;
          const folderParts = path.split('/');
          const parentFolder = folderParts[folderParts.length - 2];
          const fileBase = folderParts[folderParts.length - 1]!.replace(/\.json$/i, '');
          const id = (isPlainRecord(rawBp.Product) && typeof rawBp.Product.Item === 'string' ? rawBp.Product.Item : '') || (fileBase !== 'blueprint' ? fileBase : parentFolder) || 'blueprint';
          if (id) blueprints.set(id, bp);
        }
      } catch {}
    }
  }

  // Deserialization: Crafting Categories (Crafting/categories.json or categories.json)
  let categories: CraftingCategories | null = null;
  const catBytes = byRel['Crafting/categories.json'] ?? byRel['categories.json'];
  if (catBytes) {
    try {
      const parsed = parseLooseJson(dec.decode(catBytes));
      if (isPlainRecord(parsed) || Array.isArray(parsed)) {
        categories = parsed as unknown as CraftingCategories;
      }
    } catch {}
  }

  // Deserialization: Loot Drop Tables (Generation/Loot/*.json)
  const lootTables = new Map<string, LootTable>();
  for (const [path, bytes] of Object.entries(byRel)) {
    if (path.startsWith('Generation/Loot/') && path.endsWith('.json')) {
      const id = path.slice('Generation/Loot/'.length).replace(/\.json$/i, '');
      try {
        const lt = parseLooseJson(dec.decode(bytes)) as LootTable;
        if (Array.isArray(lt)) lootTables.set(id, lt);
      } catch {}
    }
  }

  // Deserialization: Tutorials (Tutorials/*.json)
  const tutorials = new Map<string, TutorialJSON>();
  for (const [path, bytes] of Object.entries(byRel)) {
    if (path.startsWith('Tutorials/') && path.endsWith('.json')) {
      const id = path.slice('Tutorials/'.length).replace(/\.json$/i, '');
      try {
        const rawTut = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(rawTut)) {
          const tut = rawTut as unknown as TutorialJSON;
          tutorials.set(typeof tut.Id === 'string' && tut.Id ? tut.Id : id, tut);
        }
      } catch {}
    }
  }

  // Deserialization: Generation (Asteroids, Biomes, generator.json)
  const asteroids = new Map<string, AsteroidConfig>();
  const biomes = new Map<string, BiomeConfig>();
  let generatorSettings: GeneratorSettings | null = null;
  for (const [path, bytes] of Object.entries(byRel)) {
    if (path.startsWith('Generation/Asteroids/') && path.endsWith('.json')) {
      const id = path.slice('Generation/Asteroids/'.length).replace(/\.json$/i, '');
      try {
        const rawAst = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(rawAst)) {
          const ast = rawAst as unknown as AsteroidConfig;
          asteroids.set(typeof ast.Id === 'string' && ast.Id ? ast.Id : id, ast);
        }
      } catch {}
    } else if (path.startsWith('Generation/Biomes/') && path.endsWith('.json')) {
      const id = path.slice('Generation/Biomes/'.length).replace(/\.json$/i, '');
      try {
        const rawBiome = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(rawBiome)) {
          const b = rawBiome as unknown as BiomeConfig;
          biomes.set(typeof b.Id === 'string' && b.Id ? b.Id : id, b);
        }
      } catch {}
    } else if (path.toLowerCase() === 'generation/generator.json') {
      try {
        const rawGen = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(rawGen)) generatorSettings = rawGen as unknown as GeneratorSettings;
      } catch {}
    }
  }

  // Deserialization: Sounds (Sounds/**/*.{ogg,wav,mp3} or Resources/Sounds/**/*.{ogg,wav,mp3})
  const soundFiles = new Map<string, Uint8Array>();
  for (const [path, bytes] of Object.entries(byRel)) {
    if ((path.startsWith('Sounds/') || /^resources\/sounds\//i.test(path)) && /\.(ogg|wav|mp3)$/i.test(path)) {
      soundFiles.set(path, bytes);
    }
  }

  // Deserialization: Extra Files (anything else preserved for All Files browser and roundtrip)
  const extraFiles = new Map<string, Uint8Array>();
  for (const [path, bytes] of Object.entries(byRel)) {
    if (
      !path.startsWith('Blocks/') &&
      !path.startsWith('Items/') &&
      !path.startsWith('Projectiles/') &&
      !path.startsWith('Mobs/') &&
      !path.startsWith('Crafting/') &&
      !path.startsWith('Recipes/') &&
      !path.startsWith('Tutorials/') &&
      !path.startsWith('Generation/') &&
      !path.startsWith('Sounds/') &&
      !path.startsWith('Models/Blocks/') &&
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
    modId,
    modName,
    description,
    author,
    version,
    extendsMod,
    config: cfg,
    iconPng: byRel['icon.png'] ?? renderStudioModIcon((projects[0]?.texture ?? createStudioTexture(32))),
    projects,
    ...(player ? { player } : {}),
    ...(gameModes?.length ? { gameModes } : {}),
    ...(items.length ? { items } : {}),
    ...(itemOrder?.length ? { itemOrder } : {}),
    ...(Object.keys(projectiles).length ? { projectiles } : {}),
    ...(Object.keys(mobs).length ? { mobs } : {}),
    ...(itemSprites.size ? { itemSprites } : {}),
    ...(Object.keys(itemSpriteByItem).length ? { itemSpriteByItem } : {}),
    ...(mobAssets.size ? { mobAssets } : {}),
    ...(blueprints.size ? { blueprints } : {}),
    ...(machineRecipes.size ? { machineRecipes } : {}),
    ...(categories ? { categories, craftingCategories: categories } : {}),
    ...(disassemblyConfig ? { disassemblyConfig } : {}),
    ...(disassemblyItems.size ? { disassemblyItems } : {}),
    ...(lootTables.size ? { lootTables } : {}),
    ...(tutorials.size ? { tutorials } : {}),
    ...(asteroids.size ? { asteroids } : {}),
    ...(biomes.size ? { biomes } : {}),
    ...(generatorSettings ? { generatorSettings } : {}),
    ...(soundFiles.size ? { soundFiles } : {}),
    ...(pngByBase.size ? { blockTextures: pngByBase } : {}),
    ...(emByBase.size ? { emissionTextures: emByBase } : {}),
    ...(extraFiles.size ? { extraFiles, rawFiles: extraFiles } : {}),
    ...(Object.keys(fieldHelp).length ? { fieldHelp } : {}),
  };
}

/** Compiles an entire multi-block Workspace (patches and/or custom blocks) into Spacebox Extension files. */
export function buildWorkspaceFiles(ws: StudioWorkspace): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const putSafeFile = (rawPath: string, data: Uint8Array): void => {
    if (isExternalResourcePath(rawPath)) return;
    const clean = sanitizeWorkspacePath(rawPath);
    if (clean) files[clean] = data;
  };
  const cfgPayload: Record<string, unknown> = {
    ModId: ws.modId,
    ModName: ws.modName,
    Description: ws.description,
    Author: ws.author,
    Version: ws.version,
    Extends: ws.extendsMod || 'default',
    Includes: [],
    ItemsOnStart: [],
    ...(isPlainRecord(ws.config) ? ws.config : {}),
  };
  cfgPayload.ModId = ws.modId;
  cfgPayload.ModName = ws.modName;
  cfgPayload.Description = ws.description;
  cfgPayload.Author = ws.author;
  cfgPayload.Version = ws.version;
  cfgPayload.Extends = ws.extendsMod || 'default';
  files['config.json'] = jsonBytes(cfgPayload);
  files['icon.png'] = ws.iconPng.length ? ws.iconPng : encode({ width: 32, height: 32, data: new Uint8Array(32 * 32 * 4), channels: 4, depth: 8 });

  const customIds: string[] = [];
  for (const projSrc of ws.projects) {
    // Multi-texture custom models are exported as one baked atlas texture; native 1-Face / 6-Face cubes export cleanly without .obj.
    const proj = flattenTextureSlots(projSrc);
    const check = validateStudioProject(proj);
    if (!check.valid) throw new Error(`Block "${proj.meta.blockId}": ${check.errors[0]}`);

    const id = proj.meta.blockId;
    const modelName = proj.meta.modelName || id;
    const texName = proj.meta.texName || `${id}Tex`;
    const hasOff = layerHasPixels(proj.texture, 'off');
    const hasEm = layerHasPixels(proj.texture, 'em');
    const texOffName = texName.endsWith('_off') ? texName : proj.meta.isPatch ? `${texName}_off` : `${texName}Off`;

    const dir = proj.meta.isPatch ? `Blocks/Patches/${id}` : `Blocks/Custom/${id}`;
    const nativeCube = emitNativeCubeBlockFiles(projSrc, dir, files);
    if (!nativeCube) {
      // Spacebox Extension .obj models sit on y in [0, 1] by default (DEFAULT_OBJ_SPEC); shift +0.5 for patches.
      files[`Models/Blocks/${modelName}.obj`] = enc.encode(compileProjectToObj(proj, { yOffset: proj.meta.isPatch ? 0.5 : 0 }));
      files[`${dir}/${texName}.png`] = encodeLayerPng(proj.texture, 'on');
      if (hasOff) files[`${dir}/${texOffName}.png`] = encodeLayerPng(proj.texture, 'off');
      if (hasEm) files[`${dir}/Emissions/${texName}.png`] = encodeLayerPng(proj.texture, 'em');
    }

    if (proj.meta.isPatch) {
      files[`${dir}/${id}.json`] = jsonBytes({
        ID: id,
        Model: modelName,
        IsTransparent: proj.meta.isTransparent,
        FrontDirection: proj.meta.frontDirection,
        ...(typeof proj.meta.efficiency === 'number' && proj.meta.efficiency !== 1 ? { Efficiency: proj.meta.efficiency } : {}),
        Textures: hasOff
          ? { Active: allFaces(texName), Inactive: allFaces(texOffName) }
          : { Active: allFaces(texName) },
      });
    } else {
      const spaceboxType = proj.meta.type === 'cube' ? 'block' : proj.meta.type;
      files[`${dir}/${id}.json`] = jsonBytes({
        ID: id,
        Name: proj.meta.name,
        Description: proj.meta.description,
        Category: proj.meta.category || 'building',
        Type: spaceboxType,
        ...(!nativeCube ? { Model: modelName } : {}),
        IsTransparent: proj.meta.isTransparent,
        FrontDirection: proj.meta.frontDirection,
        Mass: proj.meta.mass,
        Durability: proj.meta.durability,
        PowerToDrill: proj.meta.powerToDrill,
        ...(typeof proj.meta.efficiency === 'number' && proj.meta.efficiency !== 1 ? { Efficiency: proj.meta.efficiency } : {}),
        Textures: nativeCube
          ? nativeCube.texturesJson
          : hasOff
          ? { Active: allFaces(texName), Inactive: allFaces(texOffName) }
          : { Active: allFaces(texName) },
        Sounds: { Place: proj.meta.sound || 'placeMetal', ...(proj.meta.sounds ?? {}) },
        ...(proj.meta.size ? { Size: proj.meta.size } : {}),
        ...(typeof proj.meta.textureFit === 'boolean' ? { TextureFit: proj.meta.textureFit } : {}),
        ...(typeof proj.meta.cellPixels === 'number' ? { CellPixels: proj.meta.cellPixels } : {}),
        ...(proj.meta.frame ? { Frame: proj.meta.frame } : {}),
        ...(proj.meta.sign ? { Sign: proj.meta.sign } : {}),
        ...(proj.meta.door ? { Door: proj.meta.door } : {}),
        ...typeSectionFor(proj.meta.type),
      });
      files[`${dir}/blueprint.json`] = jsonBytes({
        Product: { Item: id, Quantity: clamp(Math.round(proj.meta.makes), 1, 255) },
        Ingredients: (proj.meta.ingredients.length ? proj.meta.ingredients : [{ item: 'iron_panels', qty: 2 }])
          .map((ing) => ({ Item: ing.item, Quantity: clamp(Math.round(ing.qty), 1, 255) })),
      });
      customIds.push(id);
    }
  }

  if (customIds.length > 0) files['Blocks/order.json'] = jsonBytes(customIds);

  // Serialize Player spawn parameters
  if (ws.player) {
    files['Player/spawn_parameters.json'] = jsonBytes(ws.player);
  }

  // Serialize Game Modes
  if (ws.gameModes && ws.gameModes.length > 0) {
    files['GameModes/game_modes.json'] = jsonBytes(ws.gameModes);
  }

  // Serialize Items
  const itemList: ItemJSON[] = ws.items instanceof Map
    ? Array.from(ws.items.values())
    : Array.isArray(ws.items)
    ? ws.items
    : [];
  for (const item of itemList) {
    if (item && item.ID) {
      const cat = item.Category || 'Materials';
      putSafeFile(`Items/${cat}/${item.ID}/${item.ID}.json`, jsonBytes(item));
    }
  }
  if (ws.itemOrder && ws.itemOrder.length > 0) {
    files['Items/order.json'] = jsonBytes(ws.itemOrder);
  } else if (itemList.length > 0) {
    files['Items/order.json'] = jsonBytes(itemList.map((i) => i.ID));
  }
  if (ws.itemSprites) {
    const spriteEntries = ws.itemSprites instanceof Map
      ? Array.from(ws.itemSprites.entries())
      : Object.entries(ws.itemSprites);
    for (const [id, bytes] of spriteEntries) {
      if (bytes && bytes.length > 0) {
        const matched = itemList.find((it) => it.ID === id);
        const cat = matched?.Category || 'Materials';
        putSafeFile(`Items/${cat}/${id}/${id}.png`, bytes);
      }
    }
  }

  // Serialize Projectiles
  const projEntries = ws.projectiles instanceof Map
    ? Array.from(ws.projectiles.entries())
    : ws.projectiles
    ? Object.entries(ws.projectiles)
    : [];
  for (const [id, proj] of projEntries) {
    if (id && proj) {
      putSafeFile(`Projectiles/${id}.json`, jsonBytes(proj));
    }
  }

  // Serialize Mobs
  const mobEntries = ws.mobs instanceof Map
    ? Array.from(ws.mobs.entries())
    : ws.mobs
    ? Object.entries(ws.mobs)
    : [];
  for (const [id, mob] of mobEntries) {
    if (id && mob) {
      putSafeFile(`Mobs/${id}.json`, jsonBytes(mob));
    }
  }
  if (ws.mobAssets) {
    const mobAssetEntries = ws.mobAssets instanceof Map
      ? Array.from(ws.mobAssets.entries())
      : Object.entries(ws.mobAssets);
    for (const [relPath, bytes] of mobAssetEntries) {
      if (bytes && bytes.length > 0 && !isExternalResourcePath(relPath)) {
        const clean = sanitizeWorkspacePath(relPath);
        if (clean) putSafeFile(clean.startsWith('Mobs/') ? clean : `Mobs/${clean}`, bytes);
      }
    }
  }

  // Serialize Disassembly (disassembly.json)
  if (ws.disassemblyConfig || (ws.disassemblyItems && ws.disassemblyItems.size > 0)) {
    const items = ws.disassemblyItems instanceof Map
      ? Array.from(ws.disassemblyItems.values())
      : ws.disassemblyConfig?.Items ?? [];
    files['disassembly.json'] = jsonBytes({
      DefaultReturnPercent: ws.disassemblyConfig?.DefaultReturnPercent ?? 50,
      DefaultDurationSec: ws.disassemblyConfig?.DefaultDurationSec ?? 10,
      ...(isPlainRecord(ws.disassemblyConfig) ? ws.disassemblyConfig : {}),
      Items: items,
    });
  }

  // Serialize Machine Recipes (Recipes/*.json)
  if (ws.machineRecipes) {
    const mrEntries = ws.machineRecipes instanceof Map
      ? Array.from(ws.machineRecipes.entries())
      : Object.entries(ws.machineRecipes);
    for (const [type, catalog] of mrEntries) {
      if (type && catalog) {
        putSafeFile(`Recipes/${type}.json`, jsonBytes(catalog));
      }
    }
  }

  // Serialize Crafting Categories (Crafting/categories.json)
  const cats = ws.craftingCategories ?? ws.categories;
  if (cats) {
    files['Crafting/categories.json'] = jsonBytes(cats);
  }

  // Serialize Blueprints
  if (ws.blueprints) {
    const bpEntries = ws.blueprints instanceof Map
      ? Array.from(ws.blueprints.entries())
      : Object.entries(ws.blueprints);
    for (const [id, bp] of bpEntries) {
      if (id && bp && !customIds.includes(id)) {
        const item = itemList.find((it) => it.ID === id);
        if (item) {
          const cat = item.Category || 'Materials';
          putSafeFile(`Items/${cat}/${id}/blueprint.json`, jsonBytes(bp));
        } else {
          putSafeFile(`Crafting/${id}.json`, jsonBytes(bp));
        }
      }
    }
  }

  // Serialize Loot Drop Tables (Generation/Loot/*.json)
  if (ws.lootTables) {
    const ltEntries = ws.lootTables instanceof Map
      ? Array.from(ws.lootTables.entries())
      : Object.entries(ws.lootTables);
    for (const [id, table] of ltEntries) {
      if (id && table) {
        putSafeFile(`Generation/Loot/${id}.json`, jsonBytes(table));
      }
    }
  }

  // Serialize Tutorials (Tutorials/*.json)
  if (ws.tutorials) {
    const tutEntries = ws.tutorials instanceof Map
      ? Array.from(ws.tutorials.entries())
      : Object.entries(ws.tutorials);
    for (const [id, tut] of tutEntries) {
      if (id && tut) {
        putSafeFile(`Tutorials/${id}.json`, jsonBytes(tut));
      }
    }
  }

  // Serialize Asteroids (Generation/Asteroids/*.json)
  if (ws.asteroids) {
    const astEntries = ws.asteroids instanceof Map
      ? Array.from(ws.asteroids.entries())
      : Object.entries(ws.asteroids);
    for (const [id, ast] of astEntries) {
      if (id && ast) {
        putSafeFile(`Generation/Asteroids/${id}.json`, jsonBytes(ast));
      }
    }
  }

  // Serialize Biomes (Generation/Biomes/*.json)
  if (ws.biomes) {
    const biomeEntries = ws.biomes instanceof Map
      ? Array.from(ws.biomes.entries())
      : Object.entries(ws.biomes);
    for (const [id, biome] of biomeEntries) {
      if (id && biome) {
        putSafeFile(`Generation/Biomes/${id}.json`, jsonBytes(biome));
      }
    }
  }

  // Serialize Generator Settings (Generation/generator.json)
  if (ws.generatorSettings) {
    files['Generation/generator.json'] = jsonBytes(ws.generatorSettings);
  }

  // Serialize Sounds (Sounds/**/*)
  if (ws.soundFiles) {
    const soundEntries = ws.soundFiles instanceof Map
      ? Array.from(ws.soundFiles.entries())
      : Object.entries(ws.soundFiles);
    for (const [path, bytes] of soundEntries) {
      if (bytes && bytes.length > 0 && !isExternalResourcePath(path)) {
        const clean = sanitizeWorkspacePath(path);
        if (clean) putSafeFile(clean.startsWith('Sounds/') ? clean : `Sounds/${clean}`, bytes);
      }
    }
  }

  // Serialize Extra / Raw Files
  const extra = ws.extraFiles ?? ws.rawFiles;
  if (extra) {
    const extraEntries = extra instanceof Map
      ? Array.from(extra.entries())
      : Object.entries(extra);
    for (const [path, bytes] of extraEntries) {
      if (bytes && bytes.length > 0 && !isExternalResourcePath(path)) {
        const clean = sanitizeWorkspacePath(path);
        if (clean && !files[clean]) files[clean] = bytes;
      }
    }
  }

  return files;
}

export function buildWorkspaceZip(ws: StudioWorkspace): Uint8Array {
  const raw = buildWorkspaceFiles(ws);
  const safeId = sanitizeWorkspaceSegment(ws.modId, 'mod');
  const folder = sanitizeWorkspaceSegment(ws.modName, safeId);
  const wrapped: Record<string, Uint8Array> = {};
  for (const [rel, bytes] of Object.entries(raw)) {
    const cleanRel = sanitizeWorkspacePath(rel);
    if (cleanRel) wrapped[`${folder}/${cleanRel}`] = bytes;
  }
  return zipSync(wrapped);
}

// ---------- Mod Pack Texture Atlas Compiler ----------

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

export function buildWorkspaceAtlas(
  ws: StudioWorkspace,
  mode: TextureLayer | 'all' = 'all',
): WorkspaceAtlas {
  const items: { blockIndex: number; proj: StudioProject; layer: TextureLayer; texKey: string }[] = [];
  for (let i = 0; i < ws.projects.length; i++) {
    const proj = flattenTextureSlots(ws.projects[i]!);
    const baseTex = proj.meta.texName || `${proj.meta.blockId}Tex`;
    const offTex = baseTex.endsWith('_off') ? baseTex : proj.meta.isPatch ? `${baseTex}_off` : `${baseTex}Off`;
    if (mode === 'all' || mode === 'on') {
      items.push({ blockIndex: i, proj, layer: 'on', texKey: baseTex });
    }
    if ((mode === 'all' || mode === 'off') && layerHasPixels(proj.texture, 'off')) {
      items.push({ blockIndex: i, proj, layer: 'off', texKey: offTex });
    }
    if ((mode === 'all' || mode === 'em') && layerHasPixels(proj.texture, 'em')) {
      items.push({ blockIndex: i, proj, layer: 'em', texKey: `${baseTex}_em` });
    }
  }

  let cellSize = 64;
  for (const { proj } of items) {
    if (proj.texture.width > cellSize) cellSize = proj.texture.width;
  }
  const alignedMode = mode !== 'all';
  const count = Math.max(1, alignedMode ? ws.projects.length : items.length);
  const cols = Math.max(1, Math.min(8, Math.ceil(Math.sqrt(count))));
  const rows = Math.max(1, Math.ceil(count / cols));
  const width = cols * cellSize;
  const height = rows * cellSize;
  const rgba = new Uint8Array(width * height * 4);

  const tiles: AtlasTileEntry[] = [];
  items.forEach((it, idx) => {
    const slot = alignedMode ? it.blockIndex : idx;
    const gx = (slot % cols) * cellSize;
    const gy = Math.floor(slot / cols) * cellSize;
    const { width: srcW, height: srcH } = it.proj.texture;
    const src = it.proj.texture[it.layer];

    for (let dy = 0; dy < cellSize; dy++) {
      const sy = Math.min(srcH - 1, Math.floor((dy * srcH) / cellSize));
      for (let dx = 0; dx < cellSize; dx++) {
        const sx = Math.min(srcW - 1, Math.floor((dx * srcW) / cellSize));
        const si = (sy * srcW + sx) * 4;
        const di = ((gy + dy) * width + (gx + dx)) * 4;
        rgba[di] = src[si]!;
        rgba[di + 1] = src[si + 1]!;
        rgba[di + 2] = src[si + 2]!;
        rgba[di + 3] = src[si + 3]!;
      }
    }

    tiles.push({
      blockIndex: it.blockIndex,
      blockId: it.proj.meta.blockId,
      name: it.proj.meta.name,
      texKey: it.texKey,
      layer: it.layer,
      srcSize: srcW,
      x: gx,
      y: gy,
      cellSize,
    });
  });

  return { width, height, cellSize, cols, rows, rgba, tiles };
}

export function encodeWorkspaceAtlasPng(atlas: WorkspaceAtlas): Uint8Array {
  return encode({ width: atlas.width, height: atlas.height, data: atlas.rgba, channels: 4, depth: 8 });
}

// ---------- Workspace Helpers (Blank Mod, Summary, File Tree, GameSet Sync, Folder Write) ----------

export function createBlankWorkspace(
  modName = 'My Spacebox Mod',
  targetVersion: SpaceboxVersionId = '0.1.5.1',
): StudioWorkspace {
  const starter = createPresetProject('furnace_core');
  starter.meta.modId = 'my_spacebox_mod';
  starter.meta.modName = modName;
  starter.meta.author = 'Spacebox Modder';
  starter.meta.version = '1.0.0';
  const profile = getVersionProfile(targetVersion);
  const config = profile.defaultConfigTemplate({
    modId: 'my_spacebox_mod',
    modName,
    author: 'Spacebox Modder',
    extendsMod: 'default',
    description: 'Custom volumetric blocks built with Spacebox Studio.',
  });
  config.Version = '1.0.0';
  return {
    modId: 'my_spacebox_mod',
    modName,
    description: 'Custom volumetric blocks built with Spacebox Studio.',
    author: 'Spacebox Modder',
    version: '1.0.0',
    extendsMod: 'default',
    targetVersion,
    config,
    iconPng: renderStudioModIcon(starter.texture),
    projects: [starter],
  };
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

export function summarizeWorkspace(ws: StudioWorkspace): WorkspaceSummary {
  let patchCount = 0;
  let customCount = 0;
  let activeTexCount = 0;
  let offTexCount = 0;
  let emTexCount = 0;
  let recipeCount = 0;
  let issueCount = 0;
  const models = new Set<string>();
  const blockResults = new Map<string, StudioValidationResult>();

  if (!/^[\x20-\x7E]{1,40}$/.test(ws.modId)) issueCount++;
  if (!/^[\x20-\x7E]{1,60}$/.test(ws.modName)) issueCount++;

  for (const p of ws.projects) {
    if (p.meta.isPatch) patchCount++;
    else {
      customCount++;
      recipeCount++;
    }
    if (layerHasPixels(p.texture, 'on')) activeTexCount++;
    if (layerHasPixels(p.texture, 'off')) offTexCount++;
    if (layerHasPixels(p.texture, 'em')) emTexCount++;
    models.add(p.meta.modelName || p.meta.blockId);
    const res = validateStudioProject(p);
    blockResults.set(p.meta.blockId, res);
    if (!res.valid) issueCount += res.errors.length;
  }

  return {
    blockCount: ws.projects.length,
    patchCount,
    customCount,
    activeTexCount,
    offTexCount,
    emTexCount,
    modelCount: models.size,
    recipeCount,
    issueCount,
    blockResults,
  };
}

export interface WorkspaceFileEntry {
  path: string;
  kind: 'json' | 'obj' | 'png';
  bytes: Uint8Array;
}

export function buildWorkspaceFileEntries(ws: StudioWorkspace): WorkspaceFileEntry[] {
  const files = buildWorkspaceFiles(ws);
  return Object.keys(files)
    .sort((a, b) => a.localeCompare(b))
    .map((path) => {
      const lower = path.toLowerCase();
      const kind: 'json' | 'obj' | 'png' = lower.endsWith('.obj') ? 'obj' : lower.endsWith('.png') ? 'png' : 'json';
      return { path, kind, bytes: files[path]! };
    });
}

export interface WorkspaceRegistrationResult {
  gameSet: GameSet;
  textures: { path: string; png: Uint8Array }[];
  models: { modelName: string; meshData: CompiledMeshData }[];
}

/** Registers every block in a StudioWorkspace into an active Blockport GameSet + 3D model map. */
export function registerWorkspaceInGameSet(base: GameSet, ws: StudioWorkspace): WorkspaceRegistrationResult {
  let gs = base;
  const textures: { path: string; png: Uint8Array }[] = [];
  const models: { modelName: string; meshData: CompiledMeshData }[] = [];
  const seenModels = new Set<string>();

  for (const projSrc of ws.projects) {
    const proj = flattenTextureSlots(projSrc);
    // A block imported from a GameSet folder that the base GameSet already provides keeps the engine's own block
    // (real per-face textures, size, transparency, model); overriding it would crop its UVs and lose windows.
    const fullId = `${proj.meta.modId}:${proj.meta.blockId}`;
    if (proj.meta.rawBlockJson && (gs.byId.has(fullId) || gs.blocks.some((b) => b.localId === proj.meta.blockId))) continue;
    const reg = registerCustomBlockInGameSet(gs, proj);
    gs = reg.gameSet;
    textures.push({ path: reg.texturePath, png: reg.texturePng });
    if (!reg.block.model) continue; // plain cubes need no custom mesh
    const modelName = reg.block.model;
    if (!seenModels.has(modelName)) {
      seenModels.add(modelName);
      models.push({ modelName, meshData: reg.meshData });
    }
  }
  return { gameSet: gs, textures, models };
}

export interface DirectoryWritable {
  name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryWritable>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<{
    createWritable(): Promise<{ write(data: Uint8Array): Promise<void>; close(): Promise<void> }>;
  }>;
}

export async function writeWorkspaceFilesToDirectory(
  rootDir: DirectoryWritable,
  files: Record<string, Uint8Array>,
): Promise<number> {
  const entries = Object.entries(files);
  const dirCache = new Map<string, DirectoryWritable>([['', rootDir]]);
  const ensureDir = async (dirPath: string): Promise<DirectoryWritable> => {
    const existing = dirCache.get(dirPath);
    if (existing) return existing;
    const parts = dirPath.split('/').filter(Boolean);
    let cur = rootDir;
    let built = '';
    for (const part of parts) {
      built = built ? `${built}/${part}` : part;
      let next = dirCache.get(built);
      if (!next) {
        next = await cur.getDirectoryHandle(part, { create: true });
        dirCache.set(built, next);
      }
      cur = next;
    }
    return cur;
  };

  for (const [relPath, bytes] of entries) {
    const cleanRel = sanitizeWorkspacePath(relPath);
    if (!cleanRel) {
      throw new Error(`Refusing to write unsafe or traversal workspace path: ${relPath}`);
    }
    const slash = cleanRel.lastIndexOf('/');
    const dirPath = slash >= 0 ? cleanRel.slice(0, slash) : '';
    const fileName = slash >= 0 ? cleanRel.slice(slash + 1) : cleanRel;
    const dir = await ensureDir(dirPath);
    const fileHandle = await dir.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(bytes);
    await writable.close();
  }
  return entries.length;
}
