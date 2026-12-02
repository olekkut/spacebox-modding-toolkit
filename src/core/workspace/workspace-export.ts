// Spacebox Extension workspace serializer, ZIP archive builder, file-entry lister, and directory writer.
// Zero DOM / Three.js imports.
import { encode } from "fast-png";
import { zipSync } from "fflate";
import { yieldToUi, type ProgressReporter } from "../async-progress";
import { buildCustomBlockJsonPayload, compileProjectToObj, emitNativeCubeBlockFiles, encodeLayerPng, flattenTextureSlots, layerHasPixels, validateStudioProject, type StudioProject } from "../model-studio";
import type { ItemJSON } from "../items";
import { allFaces, clamp, enc, isExternalResourcePath, isPlainRecord, jsonBytes, sanitizeWorkspacePath, sanitizeWorkspaceSegment, type DirectoryWritable, type StudioWorkspace, type WorkspaceFileEntry } from "./workspace-types";

function writeWorkspaceHeader(ws: StudioWorkspace, files: Record<string, Uint8Array>): void {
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
}

function compileProjectIntoFiles(
  projSrc: StudioProject,
  files: Record<string, Uint8Array>,
  customIds: string[],
  emittedBlueprintIds: Set<string>,
  ws: StudioWorkspace,
): void {
  const srcRel = projSrc.meta.sourceRelPath;
  const isGameSetCategoryBlock = Boolean(
    srcRel && !srcRel.startsWith('Blocks/Custom/') && !srcRel.startsWith('Blocks/Patches/'),
  );

  if (isGameSetCategoryBlock) {
    const id = projSrc.meta.blockId;
    const origDir = srcRel!.slice(0, srcRel!.lastIndexOf('/'));
    const origSegs = origDir.split('/');
    const origFileStem = srcRel!.slice(srcRel!.lastIndexOf('/') + 1).replace(/\.json$/i, '');
    const dir =
      origSegs.length >= 2 && origSegs[origSegs.length - 1] === origFileStem && origFileStem !== id
        ? [...origSegs.slice(0, -1), id].join('/')
        : origDir;
    const modelName = projSrc.meta.modelName || id;
    const texName = projSrc.meta.texName || `${id}Tex`;
    const hasOff = layerHasPixels(projSrc.texture, 'off');
    const texOffName = texName.endsWith('_off') ? texName : `${texName}Off`;

    files[`${dir}/${id}.json`] = jsonBytes(
      buildCustomBlockJsonPayload(projSrc.meta, {
        modelName,
        nativeCube: null,
        texName,
        texOffName,
        hasOff,
        preserveImportedAssets: true,
      }),
    );
    if (projSrc.meta.modelObj) {
      files[`Models/Blocks/${modelName}.obj`] = enc.encode(projSrc.meta.modelObj);
    }
    if (projSrc.meta.hasBlueprint !== false) {
      const existingBp = ws.blueprints instanceof Map ? ws.blueprints.get(id) : undefined;
      if (existingBp) {
        files[`${dir}/blueprint.json`] = jsonBytes(existingBp);
      } else {
        files[`${dir}/blueprint.json`] = jsonBytes({
          Product: { Item: id, Quantity: clamp(Math.round(projSrc.meta.makes), 1, 255) },
          Ingredients: (projSrc.meta.ingredients.length ? projSrc.meta.ingredients : [{ item: 'iron_panels', qty: 2 }])
            .map((ing) => ({ Item: ing.item, Quantity: clamp(Math.round(ing.qty), 1, 255) })),
        });
      }
      emittedBlueprintIds.add(id);
    }
    customIds.push(id);
    return;
  }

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
    files[`${dir}/${id}.json`] = jsonBytes(
      buildCustomBlockJsonPayload(proj.meta, {
        modelName,
        nativeCube,
        texName,
        texOffName,
        hasOff,
      }),
    );
    files[`${dir}/blueprint.json`] = jsonBytes({
      Product: { Item: id, Quantity: clamp(Math.round(proj.meta.makes), 1, 255) },
      Ingredients: (proj.meta.ingredients.length ? proj.meta.ingredients : [{ item: 'iron_panels', qty: 2 }])
        .map((ing) => ({ Item: ing.item, Quantity: clamp(Math.round(ing.qty), 1, 255) })),
    });
    emittedBlueprintIds.add(id);
    customIds.push(id);
  }
}

function serializeNonBlockEntities(
  ws: StudioWorkspace,
  files: Record<string, Uint8Array>,
  customIds: readonly string[],
  emittedBlueprintIds: ReadonlySet<string>,
): void {
  // Explicitly never touch ws.installResources and drop any external Resources/ path.
  const putSafeFile = (rawPath: string, data: Uint8Array): void => {
    if (isExternalResourcePath(rawPath)) return;
    const clean = sanitizeWorkspacePath(rawPath);
    if (clean && !isExternalResourcePath(clean)) files[clean] = data;
  };

  if (ws.blockOrder && ws.blockOrder.length > 0) {
    const existingSet = new Set(ws.blockOrder);
    const mergedOrder = [...ws.blockOrder, ...customIds.filter((cid) => !existingSet.has(cid))];
    files['Blocks/order.json'] = jsonBytes(mergedOrder);
  } else if (customIds.length > 0) {
    files['Blocks/order.json'] = jsonBytes(customIds);
  }

  // Emit original imported block & emission PNGs when not superseded by custom Studio compilation
  if (ws.blockTextures instanceof Map && ws.blockTexturePathByStem) {
    for (const [stem, bytes] of ws.blockTextures.entries()) {
      const knownPath = ws.blockTexturePathByStem[stem];
      if (knownPath && bytes && bytes.length > 0 && !files[knownPath]) {
        putSafeFile(knownPath, bytes);
      }
    }
  }
  if (ws.emissionTextures instanceof Map && ws.emissionTexturePathByStem) {
    for (const [stem, bytes] of ws.emissionTexturePathByStem ? ws.emissionTextures.entries() : []) {
      const knownPath = ws.emissionTexturePathByStem[stem];
      if (knownPath && bytes && bytes.length > 0 && !files[knownPath]) {
        putSafeFile(knownPath, bytes);
      }
    }
  }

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
      const origPath = ws.itemPathByItem?.[item.ID];
      if (origPath) {
        putSafeFile(origPath, jsonBytes(item));
      } else {
        const cat = item.Category || 'Materials';
        putSafeFile(`Items/${cat}/${item.ID}/${item.ID}.json`, jsonBytes(item));
      }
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
        if (id.startsWith('Pictures/')) {
          putSafeFile(`${id}.png`, bytes);
        } else if (ws.itemSpritePathByStem?.[id]) {
          putSafeFile(ws.itemSpritePathByStem[id]!, bytes);
        } else {
          const matched = itemList.find((it) => it.ID === id);
          const cat = matched?.Category || 'Materials';
          putSafeFile(`Items/${cat}/${id}/${id}.png`, bytes);
        }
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
      if (id && bp && !emittedBlueprintIds.has(id)) {
        const origBpPath = ws.blueprintPathById?.[id];
        if (origBpPath) {
          putSafeFile(origBpPath, jsonBytes(bp));
        } else {
          const item = itemList.find((it) => it.ID === id);
          if (item) {
            const origItemPath = ws.itemPathByItem?.[id];
            if (origItemPath && origItemPath.includes('/')) {
              const itemDir = origItemPath.slice(0, origItemPath.lastIndexOf('/'));
              putSafeFile(`${itemDir}/blueprint.json`, jsonBytes(bp));
            } else {
              const cat = item.Category || 'Materials';
              putSafeFile(`Items/${cat}/${id}/blueprint.json`, jsonBytes(bp));
            }
          } else {
            putSafeFile(`Crafting/${id}.json`, jsonBytes(bp));
          }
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

  // Serialize Spacebox 0.1.6 Structures (Structures/**/*.json)
  if (ws.structures) {
    const structEntries = ws.structures instanceof Map
      ? Array.from(ws.structures.entries())
      : Object.entries(ws.structures);
    for (const [relPath, data] of structEntries) {
      if (relPath && isPlainRecord(data)) {
        const sub = relPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^Structures\//i, '');
        if (sub) putSafeFile(`Structures/${sub.endsWith('.json') ? sub : `${sub}.json`}`, jsonBytes(data));
      }
    }
  }

  // Serialize Spacebox 0.1.6 Ship Physics (ships.json)
  if (ws.shipPhysics && isPlainRecord(ws.shipPhysics)) {
    files['ships.json'] = jsonBytes(ws.shipPhysics);
  }

  // Serialize Spacebox 0.1.6 Start Presets (Presets/<id>/<id>.json)
  if (ws.presets) {
    const presetEntries = ws.presets instanceof Map
      ? Array.from(ws.presets.entries())
      : Object.entries(ws.presets);
    for (const [id, data] of presetEntries) {
      if (id && isPlainRecord(data)) {
        const cleanId = sanitizeWorkspaceSegment(id, 'preset');
        putSafeFile(`Presets/${cleanId}/${cleanId}.json`, jsonBytes(data));
      }
    }
  }

  // Serialize Spacebox 0.1.6 Localization Files (Languages/<locale>/*.json)
  if (ws.languages) {
    const langEntries = ws.languages instanceof Map
      ? Array.from(ws.languages.entries())
      : Object.entries(ws.languages);
    for (const [relPath, data] of langEntries) {
      if (relPath && isPlainRecord(data)) {
        const sub = relPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^Languages\//i, '');
        if (sub) putSafeFile(`Languages/${sub.endsWith('.json') ? sub : `${sub}.json`}`, jsonBytes(data));
      }
    }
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
        if (clean && !isExternalResourcePath(clean) && !files[clean]) files[clean] = bytes;
      }
    }
  }

  // Final defense-in-depth sweep: never emit any path matching Resources/
  for (const key of Object.keys(files)) {
    if (isExternalResourcePath(key)) {
      delete files[key];
    }
  }
}

export function buildWorkspaceFiles(ws: StudioWorkspace): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  writeWorkspaceHeader(ws, files);
  const customIds: string[] = [];
  const emittedBlueprintIds = new Set<string>();
  for (const projSrc of ws.projects) {
    compileProjectIntoFiles(projSrc, files, customIds, emittedBlueprintIds, ws);
  }
  serializeNonBlockEntities(ws, files, customIds, emittedBlueprintIds);
  return files;
}

function wrapAndZipWorkspaceFiles(ws: StudioWorkspace, raw: Record<string, Uint8Array>): Uint8Array {
  const safeId = sanitizeWorkspaceSegment(ws.modId, 'mod');
  const folder = sanitizeWorkspaceSegment(ws.modName, safeId);
  const wrapped: Record<string, Uint8Array> = {};
  for (const [rel, bytes] of Object.entries(raw)) {
    if (isExternalResourcePath(rel)) continue;
    const cleanRel = sanitizeWorkspacePath(rel);
    if (cleanRel && !isExternalResourcePath(cleanRel)) wrapped[`${folder}/${cleanRel}`] = bytes;
  }
  return zipSync(wrapped);
}

export function buildWorkspaceZip(ws: StudioWorkspace): Uint8Array {
  const raw = buildWorkspaceFiles(ws);
  return wrapAndZipWorkspaceFiles(ws, raw);
}

export async function buildWorkspaceZipAsync(
  ws: StudioWorkspace,
  opts?: {
    reporter?: ProgressReporter;
    scheduler?: (cb: () => void) => void;
  },
): Promise<Uint8Array> {
  const reporter = opts?.reporter;
  reporter?.update(0, 'Preparing mod archive...');
  const files: Record<string, Uint8Array> = {};
  writeWorkspaceHeader(ws, files);

  const customIds: string[] = [];
  const emittedBlueprintIds = new Set<string>();
  const totalBlocks = ws.projects.length;
  for (let i = 0; i < totalBlocks; i++) {
    if (reporter?.isCancelled()) {
      throw new Error('Workspace export cancelled');
    }
    compileProjectIntoFiles(ws.projects[i]!, files, customIds, emittedBlueprintIds, ws);
    const done = i + 1;
    if (done % 4 === 0 || done === totalBlocks) {
      const pct = Math.round((done / Math.max(1, totalBlocks)) * 75);
      reporter?.update(pct, `Compiling blocks (${done}/${totalBlocks})...`);
      if (done < totalBlocks) {
        await yieldToUi(0, opts?.scheduler);
      }
    }
  }

  if (reporter?.isCancelled()) {
    throw new Error('Workspace export cancelled');
  }
  reporter?.update(82, 'Serializing GameSet files...');
  serializeNonBlockEntities(ws, files, customIds, emittedBlueprintIds);
  await yieldToUi(0, opts?.scheduler);

  if (reporter?.isCancelled()) {
    throw new Error('Workspace export cancelled');
  }
  reporter?.update(92, 'Compressing ZIP archive...');
  const zipped = wrapAndZipWorkspaceFiles(ws, files);
  reporter?.update(100, 'Export complete');
  return zipped;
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
