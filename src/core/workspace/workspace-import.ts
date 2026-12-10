// Spacebox Extension & GameSet unpacked folder/archive workspace importer.
// Zero DOM / Three.js imports.
import { decode } from "fast-png";
import { detectObjSpec } from "../aeroshapes";
import { parseLooseJson } from "../gameset";
import { MECHWORKS_MOD_ID } from "../mechworks";
import { STUDIO_TEX_SIZES, boxFaceDims, createBoxElement, createStudioTexture, decodePngToRgba, parseObjToStudioMesh, renderStudioModIcon, type StudioElement, type StudioFaceName, type StudioProject, type StudioTexSize, type StudioTexture, type StudioTextureSlot, type StudioUvRegion, type UVRectPx, type V3 } from "../model-studio";
import type { PlayerSpawnParameters, GameMode } from "../player";
import type { ItemJSON } from "../items";
import type { ProjectileJSON } from "../projectiles";
import type { MobJSON } from "../mobs";
import type { BlueprintJSON, MachineRecipeCatalog, CraftingCategories } from "../recipes";
import type { DisassemblyConfig, DisassemblyItemJSON } from "../disassembly";
import type { LootTable } from "../loot";
import type { TutorialJSON } from "../tutorials";
import { blockCellSize, flatPanelSize, objSingleBox } from "../block-shapes";
import { detectTargetVersionFromWorkspace } from "../../schema/versions";
import { MECHWORKS_UV_TILES, NOT_BLOCK_JSON, blockTypeForId, dec, isExternalResourcePath, isPlainRecord, prepareWorkspaceImportIndex, shiftObjYToCentered, sourcePathKey, splitMeshComponents, titleFromId, toStringFaceMap, type StudioWorkspace } from "./workspace-types";
import { fingerprintProject, recipeKey } from "./workspace-fingerprint";

/** Imports an unpacked Spacebox Extension/GameSet folder (for example Mods/Extensions/olekkut's MechWorks or Mods/GameSets/Default). */
export function importWorkspaceFromFiles(rawFiles: Record<string, Uint8Array>): StudioWorkspace {
  const {
    byRel, cfg, modId, modName, description, author, version, extendsMod,
    pngByBase, emByBase, blockTexturePathByStem, emissionTexturePathByStem,
    objByBase, asteroids, biomes, generatorSettings,
    structures, shipPhysics, presets, languages,
    soundFiles, installResources, extraFiles, fieldHelp, sourcePaths,
  } = prepareWorkspaceImportIndex(rawFiles);

  const resolveTexName = (raw: unknown): string => {
    if (typeof raw !== 'string' || !raw) return '';
    const norm = raw.replace(/\\/g, '/');
    const stem = (norm.includes('/') ? norm.slice(norm.lastIndexOf('/') + 1) : norm).replace(/\.png$/i, '');
    return stem;
  };

  const projects: StudioProject[] = [];
  const byRelLower = new Set(Object.keys(byRel).map((k) => k.toLowerCase()));
  const blockPaths = Object.keys(byRel).filter((p) => p.startsWith('Blocks/') && p.endsWith('.json')).sort();
  for (const p of blockPaths) {
    const parts = p.split('/');
    if (parts.some((seg) => seg.startsWith('_'))) continue;
    const file = parts[parts.length - 1]!;
    const fileLower = file.toLowerCase();
    const folder = parts[parts.length - 2]!;
    if (NOT_BLOCK_JSON.has(fileLower)) continue;
    // Support Blocks/<Cat>/.../<id>/<id>.json, .../block.json, and direct category JSONs Blocks/<Cat>/.../<id>.json
    const isStandardSubfolderBlock = fileLower === `${folder.toLowerCase()}.json` || fileLower === 'block.json';
    const parentDirLower = parts.slice(0, -1).join('/').toLowerCase();
    const parentHasOwnBlockJson =
      parts.length >= 3 &&
      (byRelLower.has(`${parentDirLower}/${folder.toLowerCase()}.json`) || byRelLower.has(`${parentDirLower}/block.json`));
    if (!isStandardSubfolderBlock && parentHasOwnBlockJson) continue;

    let j: Record<string, unknown>;
    try { j = parseLooseJson(dec.decode(byRel[p]!)) as Record<string, unknown>; } catch { continue; }
    if (!j || typeof j !== 'object' || Array.isArray(j)) continue;
    if ((j.Product !== undefined || j.Ingredients !== undefined) && j.ID === undefined && j.Id === undefined) continue;

    const fileStem = file.replace(/\.json$/i, '');
    const defaultId = fileStem.toLowerCase() === 'block' ? folder : fileStem;
    const rawIdVal = j.ID ?? j.Id;
    const blockId = String(typeof rawIdVal === 'string' && rawIdVal.trim() ? rawIdVal.trim() : defaultId);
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
    // A model that is one box (a bed, a wall torch) is textured like a block: each face shows the texture named for
    // its direction, through the model's UVs, and the box is stretched over the block's Size.
    const objBox = objText ? objSingleBox(objText) : null;
    const boxLike = !objText || objBox !== null;

    // ---- textures and box UVs -------------------------------------------------------------------------------
    // Plain cubes: one texture maps in full to every face; distinct per-face textures are packed into a flat UV net.
    const FACE_TO_STUDIO: Record<string, StudioFaceName> = { Forward: 'south', Back: 'north', Left: 'west', Right: 'east', Up: 'up', Down: 'down' };
    const faceNames = Object.keys(FACE_TO_STUDIO);
    const activeFace = (f: string) => resolveTexName(activeMap[f] ?? activeMap.All ?? '');
    const inactiveFace = (f: string) => resolveTexName(inactiveMap[f] ?? inactiveMap.All ?? '');
    const distinct: string[] = [];
    if (boxLike) {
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
      modelName: modelRaw,
    });
    let boxFrom: V3 = [-cells.x / 2, -cells.y / 2, -cells.z / 2];
    let boxTo: V3 = [cells.x / 2, cells.y / 2, cells.z / 2];
    if (objBox) {
      // Models resting on the floor (y from 0) move down half a block, like every other imported .obj.
      const yShift = Math.abs(objBox.min[1]) < 1e-4 ? -0.5 : 0;
      boxFrom = [objBox.min[0] * cells.x, (objBox.min[1] + yShift) * cells.y, objBox.min[2] * cells.z];
      boxTo = [objBox.max[0] * cells.x, (objBox.max[1] + yShift) * cells.y, objBox.max[2] * cells.z];
    }
    // Several texture files, multi-cell blocks and wall frames/signs keep every PNG as its own texture slot at its
    // native size; each face samples the whole slot. Without TextureFit a texture smaller than the face repeats once
    // per cell (a 32 px texture shows twice across a 2x1 face), like the game draws it.
    let textureSlots: StudioTextureSlot[] | undefined;
    const faceTex: Partial<Record<StudioFaceName, { id: string; repeat?: [number, number] }>> = {};
    if (boxLike && (objBox || flat || distinct.length > 1 || cells.x * cells.y * cells.z > 1)) {
      const boxSize: V3 = flat ? [flat.width, flat.height, flat.depth] : [cells.x, cells.y, cells.z];
      if (flat) {
        // Resting on the floor, centred on the cell's depth axis.
        boxFrom = [-flat.width / 2, -0.5, -flat.depth / 2];
        boxTo = [flat.width / 2, -0.5 + flat.height, flat.depth / 2];
      }
      const cellPx = typeof j.CellPixels === 'number' && j.CellPixels > 0 ? j.CellPixels : 32;
      // A box model samples its textures through its own UVs, so they never repeat per cell.
      const fit = j.TextureFit === true || objBox !== null;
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
        sf === 'south' ? resolveTexName(m.Up ?? m.Forward ?? m.All ?? '')
          // The wall side shows Down (a charger's back plate), the edges show All.
          : sf === 'north' ? resolveTexName(m.Down ?? m.All ?? '') : resolveTexName(m.All ?? m.Down ?? '');
      for (const [gameFace, sf] of Object.entries(FACE_TO_STUDIO) as Array<[string, StudioFaceName]>) {
        const onName = flat ? flatName(activeMap, sf) : activeFace(gameFace);
        const offName = flat ? (Object.keys(inactiveMap).length ? flatName(inactiveMap, sf) : '') : inactiveFace(gameFace);
        const slot = slotFor(onName, offName);
        if (!slot) continue;
        const r = objBox?.uv[sf];
        faceUv[sf] = r
          ? [r[0] * slot.width, (1 - r[3]) * slot.height, r[2] * slot.width, (1 - r[1]) * slot.height]
          : [0, 0, slot.width, slot.height];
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
    if (boxLike) {
      // A 2x2x1 door or 4x3x1 gate keeps its real proportions instead of being squashed into a 1x1x1 cube.
      const box = createBoxElement({ name: objBox ? titleFromId(modelRaw || blockId) : 'Block Cube', from: boxFrom, to: boxTo });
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
    const inferredCategory =
      parts.length >= 3 && parts[1] !== 'Patches' && parts[1] !== 'Custom'
        ? parts[1]!.toLowerCase()
        : 'machines';
    const soundsObj = isPlainRecord(j.Sounds) ? j.Sounds : undefined;
    const blockDir = parts.slice(0, -1).join('/');
    const hasBlueprint = Boolean(byRel[`${blockDir}/blueprint.json`]);
    // Values come from the file unchanged. Where the file has no value, the filled-in default is recorded so an edited
    // block is not saved with fields its file never had.
    const defaults: Record<string, unknown> = {};
    const fill = <T>(key: string, value: T): T => { defaults[key] = value; return value; };
    const textOr = (key: string, fallback: string): string => (j[key] !== undefined ? String(j[key]) : fill(key, fallback));
    const numberOr = (key: string, fallback: number): number => {
      if (j[key] === undefined) return fill(key, fallback);
      const n = Number(j[key]);
      return Number.isFinite(n) ? n : fallback;
    };
    const sound = typeof j.Sound === 'string' ? j.Sound : (typeof soundsObj?.Place === 'string' ? soundsObj.Place : 'placeMetal');
    if (j.Sound === undefined && j.Sounds === undefined) defaults.Sounds = sound;
    projects.push({
      meta: {
        modId,
        modName,
        author,
        version,
        blockId,
        name: textOr('Name', titleFromId(blockId)),
        description: textOr('Description', 'Custom volumetric Spacebox block.'),
        category: textOr('Category', inferredCategory),
        type: blockTypeForId(blockId, j.Type),
        mass: numberOr('Mass', 5),
        durability: numberOr('Durability', 50),
        powerToDrill: numberOr('PowerToDrill', 2),
        efficiency: typeof j.Efficiency === 'number' && j.Efficiency > 0 ? j.Efficiency : 1,
        isTransparent: j.IsTransparent === undefined ? fill('IsTransparent', !!objText) : j.IsTransparent === true,
        frontDirection: fd
          ? { x: finiteOr(fd.x, 0), y: finiteOr(fd.y, 0), z: finiteOr(fd.z, 1) }
          : fill('FrontDirection', { x: 0, y: 0, z: 1 }),
        sound,
        // The block's real recipe is filled in from its blueprint once all blueprints are read (below).
        makes: 1,
        ingredients: [],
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
        // Spacebox 0.1.6 sections & properties
        ...(isPlainRecord(j.Airlock) ? { airlock: j.Airlock } : {}),
        ...(isPlainRecord(j.Assembler) ? { assembler: j.Assembler } : {}),
        ...(isPlainRecord(j.Charger) ? { charger: j.Charger } : {}),
        ...(isPlainRecord(j.Dispenser) ? { dispenser: j.Dispenser } : {}),
        ...(isPlainRecord(j.FuelPort) ? { fuelPort: j.FuelPort } : {}),
        ...(isPlainRecord(j.Gravity) ? { gravity: j.Gravity } : {}),
        ...(isPlainRecord(j.Gyroscope) ? { gyroscope: j.Gyroscope } : {}),
        ...(isPlainRecord(j.Neon) ? { neon: j.Neon } : {}),
        ...(isPlainRecord(j.RepairBench) ? { repairBench: j.RepairBench } : {}),
        ...(isPlainRecord(j.Repellent) ? { repellent: j.Repellent } : {}),
        ...(isPlainRecord(j.Seat) ? { seat: j.Seat } : {}),
        ...(isPlainRecord(j.Sorter) ? { sorter: j.Sorter } : {}),
        ...(isPlainRecord(j.Spotlight) ? { spotlight: j.Spotlight } : {}),
        ...(isPlainRecord(j.Tank) ? { tank: j.Tank } : {}),
        ...(Array.isArray(j.Components) ? { components: j.Components.filter((c): c is string => typeof c === 'string') } : {}),
        ...(isPlainRecord(j.Consumer) ? { consumer: j.Consumer } : {}),
        ...(typeof j.Climbable === 'boolean' ? { climbable: j.Climbable } : {}),
        ...(typeof j.FacesPlayer === 'boolean' ? { facesPlayer: j.FacesPlayer } : {}),
        ...(typeof j.GlowsWhenDropped === 'boolean' ? { glowsWhenDropped: j.GlowsWhenDropped } : {}),
        ...(typeof j.Rotatable === 'boolean' ? { rotatable: j.Rotatable } : {}),
        ...(j.SenseColor !== undefined ? { senseColor: j.SenseColor } : {}),
        ...(typeof j.Steps === 'boolean' ? { steps: j.Steps } : {}),
        ...(typeof j.Upright === 'boolean' ? { upright: j.Upright } : {}),
        sourceRelPath: p,
        hasBlueprint,
        source: { path: p, id: blockId, fingerprint: '', recipe: '', defaults },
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
  const seenItemIds = new Set<string>();
  const itemPathByItem: Record<string, string> = {};
  const itemSprites = new Map<string, Uint8Array>();
  const itemSpriteByItem: Record<string, string> = {};
  const itemSpritePathByStem: Record<string, string> = {};
  const pngStemsByFolder = new Map<string, string[]>();
  for (const path of Object.keys(byRel).sort()) {
    const bytes = byRel[path]!;
    if (path.startsWith('Items/') && path.endsWith('.json')) {
      const parts = path.split('/');
      if (parts.some((seg) => seg.startsWith('_'))) continue;
      const file = parts[parts.length - 1]!;
      const fileLower = file.toLowerCase();
      if (NOT_BLOCK_JSON.has(fileLower)) continue;
      const folder = parts[parts.length - 2]!;
      const isStandardSubfolderItem = fileLower === `${folder.toLowerCase()}.json` || fileLower === 'item.json';
      const parentDirLower = parts.slice(0, -1).join('/').toLowerCase();
      const parentHasOwnItemJson =
        parts.length >= 3 &&
        (byRelLower.has(`${parentDirLower}/${folder.toLowerCase()}.json`) || byRelLower.has(`${parentDirLower}/item.json`));
      if (!isStandardSubfolderItem && parentHasOwnItemJson) continue;
      try {
        const it = parseLooseJson(dec.decode(bytes));
        if (!isPlainRecord(it)) continue;
        if ((it.Product !== undefined || it.Ingredients !== undefined) && it.ID === undefined && it.Id === undefined) continue;
        const fileStem = file.replace(/\.json$/i, '');
        const fallbackId = fileStem.toLowerCase() === 'item' ? folder : fileStem;
        const rawId =
          typeof it.ID === 'string' && it.ID.trim()
            ? it.ID.trim()
            : typeof it.Id === 'string' && it.Id.trim()
            ? it.Id.trim()
            : isStandardSubfolderItem && (typeof it.Name === 'string' || typeof it.Type === 'string' || typeof it.Sprite === 'string')
            ? fallbackId
            : '';
        if (rawId && !seenItemIds.has(rawId)) {
          seenItemIds.add(rawId);
          itemPathByItem[rawId] = path;
          sourcePaths[sourcePathKey('item', rawId)] ??= path;
          items.push({ ...it, ID: rawId } as unknown as ItemJSON);
        }
      } catch {}
    } else if (!isExternalResourcePath(path) && path.startsWith('Items/') && /\.png$/i.test(path)) {
      if (path.split('/').some((seg) => seg.startsWith('_'))) continue;
      const filename = path.split('/').pop()?.replace(/\.png$/i, '');
      // Emissions/ images are glow maps: they never replace the base sprite of the same name.
      if (/(^|\/)emissions\//i.test(path)) {
        if (filename && !emByBase.has(filename)) {
          emByBase.set(filename, bytes);
          emissionTexturePathByStem[filename] = path;
        }
        continue;
      }
      if (filename) {
        itemSprites.set(filename, bytes);
        if (!itemSpritePathByStem[filename]) itemSpritePathByStem[filename] = path;
        if (path.startsWith('Items/')) sourcePaths[sourcePathKey('itemSprite', filename)] = path;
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
      if (filename && !itemSprites.has(`Pictures/${filename}`)) {
        itemSprites.set(`Pictures/${filename}`, bytes);
        sourcePaths[sourcePathKey('itemSprite', `Pictures/${filename}`)] = path;
      }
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
  const blueprintPathById: Record<string, string> = {};

  for (const [path, bytes] of Object.entries(byRel)) {
    if (path.split('/').some((seg) => seg.startsWith('_'))) continue;
    const lower = path.toLowerCase();
    if (path.startsWith('Recipes/') && path.endsWith('.json')) {
      const filename = path.slice('Recipes/'.length).replace(/\.json$/i, '');
      try {
        const parsed = parseLooseJson(dec.decode(bytes));
        if (isPlainRecord(parsed) && Array.isArray(parsed.Recipes)) {
          const type = String(parsed.Type || filename);
          machineRecipes.set(type, parsed as unknown as MachineRecipeCatalog);
          sourcePaths[sourcePathKey('recipe', type)] = path;
        } else if (isPlainRecord(parsed) && (parsed.Product || parsed.Ingredients)) {
          blueprints.set(filename, parsed as unknown as BlueprintJSON);
          blueprintPathById[filename] = path;
          sourcePaths[sourcePathKey('blueprint', filename)] = path;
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
          if (id) {
            blueprints.set(id, bp);
            blueprintPathById[id] = path;
            sourcePaths[sourcePathKey('blueprint', id)] = path;
          }
        }
      } catch {}
    }
  }

  let blockOrder: string[] | undefined;
  if (byRel['Blocks/order.json']) {
    try {
      const parsedOrder = parseLooseJson(dec.decode(byRel['Blocks/order.json']));
      if (Array.isArray(parsedOrder)) {
        blockOrder = parsedOrder.filter((x): x is string => typeof x === 'string');
      }
    } catch {}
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
          const key = typeof tut.Id === 'string' && tut.Id ? tut.Id : id;
          tutorials.set(key, tut);
          sourcePaths[sourcePathKey('tutorial', key)] = path;
        }
      } catch {}
    }
  }

  const shipsJson = shipPhysics;

  const detectedVer = detectTargetVersionFromWorkspace({
    config: Object.keys(cfg).length > 0 ? cfg : null,
    filePaths: Object.keys(byRel),
    blocks: projects.map((p) => (isPlainRecord(p.meta.rawBlockJson) ? p.meta.rawBlockJson : { ID: p.meta.blockId, Type: p.meta.rawType ?? p.meta.type })),
    items: items as unknown as Iterable<Record<string, unknown>>,
    mobs: Object.values(mobs) as unknown as Iterable<Record<string, unknown>>,
    projectiles: Object.values(projectiles) as unknown as Iterable<Record<string, unknown>>,
    shipsJson,
    disassemblyJson: isPlainRecord(disassemblyConfig) ? disassemblyConfig : null,
    generatorJson: isPlainRecord(generatorSettings) ? generatorSettings : null,
    fieldHelpKeys: Object.keys(fieldHelp),
  });
  // Blocks get their real crafting recipe, then a fingerprint of their imported state.
  for (const project of projects) {
    const m = project.meta;
    const src = m.source!;
    sourcePaths[sourcePathKey('block', m.blockId)] = src.path;
    const bp = blueprints.get(m.blockId);
    if (bp && !m.isPatch) {
      const product = isPlainRecord(bp.Product) ? bp.Product : undefined;
      const makes = Number(product?.Quantity);
      m.makes = Number.isFinite(makes) && makes > 0 ? makes : 1;
      m.ingredients = (Array.isArray(bp.Ingredients) ? bp.Ingredients : [])
        .filter((ing) => isPlainRecord(ing) && typeof ing.Item === 'string')
        .map((ing) => ({ item: ing.Item, qty: Number.isFinite(Number(ing.Quantity)) ? Number(ing.Quantity) : 1 }));
      const bpPath = sourcePaths[sourcePathKey('blueprint', m.blockId)];
      if (bpPath) src.blueprintPath = bpPath;
    }
    src.recipe = recipeKey(project);
    src.fingerprint = fingerprintProject(project);
  }

  // Everything opened, by path, so Save can write untouched files back byte for byte. Install-level Resources/ files
  // are not part of the mod and are never written.
  const sourceFiles = new Map<string, Uint8Array>();
  for (const [path, bytes] of Object.entries(byRel)) {
    if (!isExternalResourcePath(path)) sourceFiles.set(path, bytes);
  }

  return {
    modId,
    modName,
    description,
    author,
    version,
    extendsMod,
    targetVersion: detectedVer.versionId,
    versionNotice: detectedVer.detected ? null : detectedVer.reason,
    config: cfg,
    iconPng: byRel['icon.png'] ?? renderStudioModIcon((projects[0]?.texture ?? createStudioTexture(32))),
    projects,
    ...(player ? { player } : {}),
    ...(gameModes?.length ? { gameModes } : {}),
    ...(items.length ? { items } : {}),
    ...(Object.keys(itemPathByItem).length ? { itemPathByItem } : {}),
    ...(itemOrder?.length ? { itemOrder } : {}),
    ...(blockOrder?.length ? { blockOrder } : {}),
    ...(Object.keys(projectiles).length ? { projectiles } : {}),
    ...(Object.keys(mobs).length ? { mobs } : {}),
    ...(itemSprites.size ? { itemSprites } : {}),
    ...(Object.keys(itemSpriteByItem).length ? { itemSpriteByItem } : {}),
    ...(Object.keys(itemSpritePathByStem).length ? { itemSpritePathByStem } : {}),
    ...(mobAssets.size ? { mobAssets } : {}),
    ...(blueprints.size ? { blueprints } : {}),
    ...(Object.keys(blueprintPathById).length ? { blueprintPathById } : {}),
    ...(machineRecipes.size ? { machineRecipes } : {}),
    ...(categories ? { categories, craftingCategories: categories } : {}),
    ...(disassemblyConfig ? { disassemblyConfig } : {}),
    ...(disassemblyItems.size ? { disassemblyItems } : {}),
    ...(lootTables.size ? { lootTables } : {}),
    ...(tutorials.size ? { tutorials } : {}),
    ...(asteroids.size ? { asteroids } : {}),
    ...(biomes.size ? { biomes } : {}),
    ...(generatorSettings ? { generatorSettings } : {}),
    ...(structures.size ? { structures } : {}),
    ...(shipPhysics ? { shipPhysics } : {}),
    ...(presets.size ? { presets } : {}),
    ...(languages.size ? { languages } : {}),
    ...(soundFiles.size ? { soundFiles } : {}),
    ...(pngByBase.size ? { blockTextures: pngByBase } : {}),
    ...(Object.keys(blockTexturePathByStem).length ? { blockTexturePathByStem } : {}),
    ...(emByBase.size ? { emissionTextures: emByBase } : {}),
    ...(Object.keys(emissionTexturePathByStem).length ? { emissionTexturePathByStem } : {}),
    installResources,
    ...(extraFiles.size ? { extraFiles, rawFiles: extraFiles } : {}),
    ...(Object.keys(fieldHelp).length ? { fieldHelp } : {}),
    sourceFiles,
    sourcePaths,
  };
}

