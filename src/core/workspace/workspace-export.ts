// Spacebox Extension workspace serializer, ZIP archive builder, file-entry lister, and directory writer.
// Zero DOM / Three.js imports.
import { encode } from "fast-png";
import { zipSync } from "fflate";
import { yieldToUi, type ProgressReporter } from "../async-progress";
import { buildCustomBlockJsonPayload, compileProjectToObj, emitNativeCubeBlockFiles, encodeLayerPng, flattenTextureSlots, layerHasPixels, validateStudioProject, type StudioProject } from "../model-studio";
import { withSizeUnbaked } from "../studio/mod-export";
import type { ItemJSON } from "../items";
import { parseLooseJson } from "../gameset";
import { allFaces, clamp, dec, enc, findKeyCI, getCI, isExternalResourcePath, isPlainRecord, jsonBytes, normalizeModId, sanitizeWorkspacePath, sanitizeWorkspaceSegment, sourcePathKey, type DirectoryWritable, type SourcePathKind, type StudioWorkspace, type WorkspaceFileEntry } from "./workspace-types";
import { fingerprintProject, recipeKey } from "./workspace-fingerprint";

/** Config fields the studio edits: their config.json keys (first is canonical) and the value import uses when absent. */
const CONFIG_FIELDS: ReadonlyArray<{ keys: string[]; get: (ws: StudioWorkspace) => string; absentDefault: (ws: StudioWorkspace) => string }> = [
  { keys: ['ModName', 'Name'], get: (ws) => ws.modName, absentDefault: (ws) => ws.modId },
  { keys: ['Description'], get: (ws) => ws.description, absentDefault: () => 'Imported Spacebox Extension workspace.' },
  { keys: ['Author'], get: (ws) => ws.author, absentDefault: () => 'Community' },
  { keys: ['Version'], get: (ws) => ws.version, absentDefault: () => '0.1.0' },
];

/**
 * config.json for the workspace. An opened mod keeps its own keys, key spelling and values; only fields changed in the
 * studio are written, onto the key the file already uses.
 */
export function buildConfigPayload(ws: StudioWorkspace): Record<string, unknown> {
  const original = isPlainRecord(ws.config) ? ws.config : null;
  if (!original) {
    return {
      ModId: ws.modId,
      ModName: ws.modName,
      Description: ws.description,
      Author: ws.author,
      Version: ws.version,
      Extends: ws.extendsMod || 'default',
      Includes: [],
      ItemsOnStart: [],
    };
  }
  const out: Record<string, unknown> = { ...original };
  const keyFor = (keys: string[]): string => keys.map((k) => findKeyCI(out, k)).find((k) => k !== undefined) ?? keys[0]!;
  const rawOf = (keys: string[]): unknown => keys.map((k) => getCI(original, k)).find((v) => v !== undefined);

  // ModId: the studio holds a lowercase identifier; the file's spelling ("MyMod") is kept while it still matches.
  const rawModId = rawOf(['ModId', 'Id']);
  out[keyFor(['ModId', 'Id'])] = rawModId !== undefined && normalizeModId(rawModId) === ws.modId ? rawModId : ws.modId;

  for (const f of CONFIG_FIELDS) {
    const raw = rawOf(f.keys);
    const value = f.get(ws);
    if (raw === undefined && value === f.absentDefault(ws)) continue;
    out[keyFor(f.keys)] = raw !== undefined && String(raw) === value ? raw : value;
  }

  // Extends may be a list of mods; the studio edits it as text, so a list is kept while that text is unchanged.
  const rawExtends = getCI(original, 'Extends');
  const ext = ws.extendsMod || 'default';
  if (!(rawExtends === undefined && ext === 'default')) {
    out[keyFor(['Extends'])] = rawExtends !== undefined && String(rawExtends) === ext ? rawExtends : ext;
  }
  return out;
}

const bytesEqual = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** Deep equality of parsed JSON values; object key order does not matter. */
function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => jsonEqual(v, b[i]));
  if (isPlainRecord(a) && isPlainRecord(b)) {
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && jsonEqual(a[k], b[k]));
  }
  return false;
}

/** Folder that holds a block's own files, given the path of its JSON, or null when the JSON sits in a shared folder. */
function ownBlockFolder(jsonPath: string, id: string): string | null {
  const parts = jsonPath.split('/');
  const file = parts[parts.length - 1]!;
  const folder = parts[parts.length - 2];
  if (parts.length < 3 || !folder) return null;
  return file === `${folder}.json` || file.toLowerCase() === 'block.json' || folder === id ? parts.slice(0, -1).join('/') : null;
}

const mapEntries = <V>(m: Map<string, V> | Record<string, V> | undefined | null): Array<[string, V]> =>
  !m ? [] : m instanceof Map ? Array.from(m.entries()) : Object.entries(m);

function writeWorkspaceHeader(ws: StudioWorkspace, files: Record<string, Uint8Array>): void {
  files['config.json'] = jsonBytes(buildConfigPayload(ws));
  files['icon.png'] = ws.iconPng.length ? ws.iconPng : encode({ width: 32, height: 32, data: new Uint8Array(32 * 32 * 4), channels: 4, depth: 8 });
}

/** What the block pass hands to the rest of the export. */
interface BlockExportState {
  customIds: string[];
  emittedBlueprintIds: Set<string>;
  /** Source block JSON paths claimed by a block that still has the ID it was opened with. */
  ownedSources: Set<string>;
  blueprintMap: Map<string, unknown>;
  projectIds: Set<string>;
  /** IDs of the blocks the mod was opened with; filled in when non-block entities are written. */
  importedBlockIds: Set<string>;
}

/**
 * Writes config.json and icon.png, and starts the block files from the files the mod was opened from: a block left
 * untouched is written back exactly as it was (JSON, recipe, textures and model), and only edited or new blocks are
 * generated over it.
 */
function beginWorkspaceFiles(ws: StudioWorkspace, files: Record<string, Uint8Array>): BlockExportState {
  writeWorkspaceHeader(ws, files);
  if (ws.sourceFiles) {
    for (const [p, bytes] of ws.sourceFiles) {
      if (p.startsWith('Blocks/') || p.startsWith('Models/Blocks/')) files[p] = bytes;
    }
  }
  return {
    customIds: [],
    emittedBlueprintIds: new Set(),
    ownedSources: new Set(),
    blueprintMap: new Map(mapEntries(ws.blueprints)),
    projectIds: new Set(ws.projects.map((p) => p.meta.blockId)),
    importedBlockIds: new Set(),
  };
}

function compileProjectIntoFiles(
  projSrc: StudioProject,
  files: Record<string, Uint8Array>,
  state: BlockExportState,
  ws: StudioWorkspace,
): void {
  const putSafeFile = (rawPath: string, data: Uint8Array): void => {
    if (isExternalResourcePath(rawPath)) return;
    const clean = sanitizeWorkspacePath(rawPath);
    if (clean && !isExternalResourcePath(clean)) files[clean] = data;
  };
  const id = projSrc.meta.blockId;
  const src = projSrc.meta.source;
  // A block owns the file it was loaded from while it keeps the same ID (a renamed block or a copy is a new block).
  const owned = src && src.id === id && !state.ownedSources.has(src.path) ? src : undefined;
  if (owned) state.ownedSources.add(owned.path);
  if (!projSrc.meta.isPatch) state.customIds.push(id);
  const untouched = !!owned && !!ws.sourceFiles?.has(owned.path) && fingerprintProject(projSrc) === owned.fingerprint;
  const ownFolder = owned ? ownBlockFolder(owned.path, id) : null;
  const defaultDir = projSrc.meta.isPatch ? `Blocks/Patches/${id}` : `Blocks/Custom/${id}`;

  if (!untouched) {
    // Multi-texture custom models are exported as one baked atlas texture; native 1-Face / 6-Face cubes export cleanly without .obj.
    const proj = flattenTextureSlots(projSrc);
    const check = validateStudioProject(proj);
    if (!check.valid) throw new Error(`Block "${proj.meta.blockId}": ${check.errors[0]}`);

    const modelName = proj.meta.modelName || id;
    const texName = proj.meta.texName || `${id}Tex`;
    const hasOff = layerHasPixels(proj.texture, 'off');
    const hasEm = layerHasPixels(proj.texture, 'em');
    const texOffName = texName.endsWith('_off') ? texName : proj.meta.isPatch ? `${texName}_off` : `${texName}Off`;

    const dir = owned ? (ownFolder ?? owned.path.slice(0, owned.path.lastIndexOf('/'))) : defaultDir;
    const jsonPath = owned ? owned.path : `${dir}/${id}.json`;
    const nativeCube = emitNativeCubeBlockFiles(projSrc, dir, files);
    if (!nativeCube) {
      // Spacebox Extension .obj models sit on y in [0, 1] by default (DEFAULT_OBJ_SPEC); shift +0.5 for patches.
      // The game stretches a model over the block's Size, so a size baked into the parts is divided back out.
      files[`Models/Blocks/${modelName}.obj`] = enc.encode(compileProjectToObj(withSizeUnbaked(proj), { yOffset: proj.meta.isPatch ? 0.5 : 0 }));
      files[`${dir}/${texName}.png`] = encodeLayerPng(proj.texture, 'on');
      if (hasOff) files[`${dir}/${texOffName}.png`] = encodeLayerPng(proj.texture, 'off');
      if (hasEm) files[`${dir}/Emissions/${texName}.png`] = encodeLayerPng(proj.texture, 'em');
    }

    if (proj.meta.isPatch) {
      files[jsonPath] = jsonBytes({
        ...(isPlainRecord(proj.meta.rawBlockJson) ? proj.meta.rawBlockJson : {}),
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
      files[jsonPath] = jsonBytes(
        buildCustomBlockJsonPayload(proj.meta, {
          modelName,
          nativeCube,
          texName,
          texOffName,
          hasOff,
        }),
      );
    }
  }

  if (!projSrc.meta.isPatch) {
    // The recipe is written from the 3D Studio's fields when they were edited there (or for a new block), and from
    // the Recipes panel's blueprint otherwise. An opened block that had no blueprint gets none.
    const bp = state.blueprintMap.get(id);
    state.emittedBlueprintIds.add(id);
    const recipeEdited = !owned || recipeKey(projSrc) !== owned.recipe;
    // An opened block's recipe stays where it was; a block in a shared category folder has no folder of its own for
    // a new blueprint, so that goes to Crafting/.
    const bpPath = owned?.blueprintPath
      ?? (ownFolder ? `${ownFolder}/blueprint.json` : owned ? `Crafting/${id}.json` : `${defaultDir}/blueprint.json`);
    if (recipeEdited) {
      const m = projSrc.meta;
      const base: Record<string, unknown> = isPlainRecord(bp) ? bp : {};
      putSafeFile(bpPath, jsonBytes({
        ...base,
        Product: { ...(isPlainRecord(base.Product) ? base.Product : {}), Item: id, Quantity: clamp(Math.round(m.makes), 1, 255) },
        Ingredients: (m.ingredients.length ? m.ingredients : [{ item: 'iron_panels', qty: 2 }])
          .map((ing) => ({ Item: ing.item, Quantity: clamp(Math.round(ing.qty), 1, 255) })),
      }));
    } else if (bp) {
      putSafeFile(bpPath, jsonBytes(bp));
    }
  }
}

function serializeNonBlockEntities(
  ws: StudioWorkspace,
  files: Record<string, Uint8Array>,
  state: BlockExportState,
): void {
  const { customIds, emittedBlueprintIds, ownedSources, projectIds, importedBlockIds } = state;
  const source = ws.sourceFiles;
  const paths = ws.sourcePaths ?? {};
  const pathOf = (kind: SourcePathKind, id: string, fallback: string): string => paths[sourcePathKey(kind, id)] ?? fallback;
  // Explicitly never touch ws.installResources and drop any external Resources/ path.
  const putSafeFile = (rawPath: string, data: Uint8Array): void => {
    if (isExternalResourcePath(rawPath)) return;
    const clean = sanitizeWorkspacePath(rawPath);
    if (clean && !isExternalResourcePath(clean)) files[clean] = data;
  };

  // Blocks deleted or renamed since the mod was opened: their old JSON and blueprint are not written again (unless a
  // block generated above now uses the same path).
  const dropIfOriginal = (p: string | undefined): void => {
    if (p && source && files[p] === source.get(p)) delete files[p];
  };
  for (const [key, p] of Object.entries(paths)) {
    if (!key.startsWith('block:')) continue;
    const oldId = key.slice('block:'.length);
    importedBlockIds.add(oldId);
    if (!ownedSources.has(p)) dropIfOriginal(p);
    const oldBp = paths[sourcePathKey('blueprint', oldId)];
    if (!projectIds.has(oldId) && oldBp?.startsWith('Blocks/')) dropIfOriginal(oldBp);
  }

  if (customIds.length > 0) {
    let order = customIds;
    if (ws.blockOrder) {
      // The mod's own order is kept: removed blocks drop out, new ones go at the end, unknown entries stay.
      const kept = ws.blockOrder.filter((oid) => projectIds.has(oid) || !importedBlockIds.has(oid));
      const keptSet = new Set(kept);
      order = [...kept, ...customIds.filter((cid) => !keptSet.has(cid))];
    }
    files['Blocks/order.json'] = jsonBytes(order);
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
  // An opened mod that had no Items/order.json only gets one once its set of items changes.
  const importedItemIds = Object.keys(paths).filter((k) => k.startsWith('item:')).map((k) => k.slice('item:'.length));
  const itemSetChanged = !source
    || importedItemIds.length !== itemList.length
    || itemList.some((i) => !paths[sourcePathKey('item', i.ID)]);
  if (ws.itemOrder && ws.itemOrder.length > 0) {
    files['Items/order.json'] = jsonBytes(ws.itemOrder);
  } else if (itemList.length > 0 && itemSetChanged) {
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
        putSafeFile(pathOf('recipe', type, `Recipes/${type}.json`), jsonBytes(catalog));
      }
    }
  }

  // Serialize Crafting Categories (Crafting/categories.json)
  const cats = ws.craftingCategories ?? ws.categories;
  if (cats) {
    // A mod may keep categories.json at its root instead of under Crafting/.
    const catPath = source?.has('categories.json') && !source.has('Crafting/categories.json') ? 'categories.json' : 'Crafting/categories.json';
    files[catPath] = jsonBytes(cats);
  }

  // Serialize Blueprints
  if (ws.blueprints) {
    const bpEntries = ws.blueprints instanceof Map
      ? Array.from(ws.blueprints.entries())
      : Object.entries(ws.blueprints);
    for (const [id, bp] of bpEntries) {
      if (id && bp && !emittedBlueprintIds.has(id)) {
        const origBpPath = ws.blueprintPathById?.[id] ?? paths[sourcePathKey('blueprint', id)];
        // The recipe of a deleted block, kept in its block folder, goes with the block.
        if (origBpPath && importedBlockIds.has(id) && !projectIds.has(id) && origBpPath.startsWith('Blocks/')) continue;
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
        putSafeFile(pathOf('tutorial', id, `Tutorials/${id}.json`), jsonBytes(tut));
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
        putSafeFile(pathOf('asteroid', id, `Generation/Asteroids/${id}.json`), jsonBytes(ast));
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
        putSafeFile(pathOf('biome', id, `Generation/Biomes/${id}.json`), jsonBytes(biome));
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

  // A JSON file whose content is the same as when it was opened keeps its original bytes: formatting, key order and
  // comments are not rewritten.
  if (source) {
    for (const [p, bytes] of Object.entries(files)) {
      if (!p.toLowerCase().endsWith('.json')) continue;
      const orig = source.get(p);
      if (!orig || orig === bytes || bytesEqual(orig, bytes)) continue;
      try {
        if (jsonEqual(parseLooseJson(dec.decode(orig)), JSON.parse(dec.decode(bytes)))) files[p] = orig;
      } catch { /* unreadable original: keep the generated file */ }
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
  const state = beginWorkspaceFiles(ws, files);
  for (const projSrc of ws.projects) {
    compileProjectIntoFiles(projSrc, files, state, ws);
  }
  serializeNonBlockEntities(ws, files, state);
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
  const state = beginWorkspaceFiles(ws, files);

  const totalBlocks = ws.projects.length;
  for (let i = 0; i < totalBlocks; i++) {
    if (reporter?.isCancelled()) {
      throw new Error('Workspace export cancelled');
    }
    compileProjectIntoFiles(ws.projects[i]!, files, state, ws);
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
  serializeNonBlockEntities(ws, files, state);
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
