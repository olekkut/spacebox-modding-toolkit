// Workspace starter templates, mod pack texture atlas compiler, summary validator, and GameSet block registration.
// Zero DOM / Three.js imports.
import { encode } from "fast-png";
import type { GameSet } from "../gameset";
import { MECHWORKS_FOLDER_NAME, MECHWORKS_MOD_ID, MECH_SPECS, type MechBlockSpec } from "../mechworks";
import { buildBlockTexturesRgba, mechworksIconPng } from "../mechworks-tex";
import {
  createPresetProject,
  createStudioTexture,
  flattenTextureSlots,
  layerHasPixels,
  parseObjToStudioMesh,
  registerCustomBlockInGameSet,
  renderStudioModIcon,
  validateStudioProject,
  type CompiledMeshData,
  type StudioProject,
  type StudioUvRegion,
  type StudioValidationResult,
  type TextureLayer,
} from "../model-studio";
import { getVersionProfile, type SpaceboxVersionId } from "../../schema/versions";
import {
  MECHWORKS_UV_TILES,
  blockTypeForId,
  shiftObjYToCentered,
  splitMeshComponents,
  titleFromId,
  type AtlasTileEntry,
  type StudioWorkspace,
  type WorkspaceAtlas,
  type WorkspaceRegistrationResult,
  type WorkspaceSummary,
} from "./workspace-types";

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
