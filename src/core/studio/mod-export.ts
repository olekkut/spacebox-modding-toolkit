// Spacebox project validation, native cube & custom .obj Extension mod export, and GameSet block registration.
// Zero DOM / Three.js imports.
import { encode } from "fast-png";
import { zipSync } from "fflate";
import { averageColor, type GameSet, type RGB, type SpaceboxBlock } from "../gameset";
import { blockCellSize, isGlassBlock } from "../block-shapes";
import { CUBE_CROSS_LAYOUT, FACE_ORDER, STUDIO_BLOCK_TYPES, STUDIO_TEX_ROOT, clamp, studioTypeForRawType, type RegisteredStudioBlock, type StudioBlockMeta, type StudioBlockType, type StudioBox, type StudioFaceName, type StudioProject, type StudioTexture, type StudioValidationResult, type V3 } from "./types";
import { encodeLayerPng, findTextureSlot, flattenTextureSlots, layerHasPixels, readPixel } from "./texture-io";
import { compileProjectMeshData, compileProjectToObj } from "./mesh-compiler";
import { detectCubeMapping, faceTexelAt } from "./cube-mapping";

const ASCII_PRINTABLE = /^[\x20-\x7E]*$/;
const LOWER_ID = /^[a-z][a-z0-9_]*$/;

export function validateStudioProject(project: StudioProject): StudioValidationResult {
  const errors: string[] = [];
  const m = project.meta;

  const checkAscii = (field: string, val: string) => {
    if (!ASCII_PRINTABLE.test(val)) errors.push(`${field} must contain only printable 7-bit ASCII characters.`);
  };

  // A value read unchanged from a block file the game already loads is kept as it is, even where it breaks the
  // studio's authoring rules below (a Default block may have a longer name or a Durability above 255).
  const raw = isPlainObj(m.rawBlockJson) ? m.rawBlockJson : undefined;
  const fromFile = (key: string, value: unknown): boolean => raw !== undefined && raw[key] === value;

  checkAscii('ModId', m.modId);
  checkAscii('ModName', m.modName);
  checkAscii('Author', m.author);
  checkAscii('Block ID', m.blockId);
  if (!fromFile('Name', m.name)) checkAscii('Block Name', m.name);
  if (!fromFile('Description', m.description)) checkAscii('Description', m.description);

  if (!LOWER_ID.test(m.modId)) errors.push('ModId must match ^[a-z][a-z0-9_]*$.');
  if (!LOWER_ID.test(m.blockId)) errors.push('Block ID must match ^[a-z][a-z0-9_]*$.');
  if (!m.modName.trim()) errors.push('ModName must not be empty.');
  if (!m.name.trim()) errors.push('Block Name must not be empty.');
  if (m.name.length > 20 && !fromFile('Name', m.name)) errors.push(`Block Name must be <= 20 chars (got ${m.name.length}).`);
  if (!fromFile('Description', m.description)) {
    if (m.description.length > 72) errors.push(`Description must be <= 72 chars (got ${m.description.length}).`);
    if (/\d/.test(m.description)) errors.push('Description must not contain digits (Spacebox adds stats automatically).');
  }
  if (!fromFile('Mass', m.mass) && (!Number.isInteger(m.mass) || m.mass < 1 || m.mass > 255)) errors.push('Mass must be an integer in 1..255.');
  if (!fromFile('Durability', m.durability) && (!Number.isInteger(m.durability) || m.durability < 1 || m.durability > 255)) errors.push('Durability must be an integer in 1..255.');
  if (!fromFile('PowerToDrill', m.powerToDrill) && (!Number.isInteger(m.powerToDrill) || m.powerToDrill < 0 || m.powerToDrill > 255)) errors.push('PowerToDrill must be an integer in 0..255.');
  if (project.elements.length === 0) errors.push('Model must contain at least one 3D element.');

  return { valid: errors.length === 0, errors };
}

/** Renders a 128x128 Extension icon using a center crop/upscale of the block's Active layer + steel bevel frame. */
export function renderStudioModIcon(tex: StudioTexture): Uint8Array {
  const S = 128;
  const rgba = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const di = (y * S + x) * 4;
      const border = Math.min(x, y, S - 1 - x, S - 1 - y);
      if (border < 6) {
        const hi = x < 6 || y < 6;
        rgba[di] = hi ? 130 : 42;
        rgba[di + 1] = hi ? 142 : 48;
        rgba[di + 2] = hi ? 160 : 58;
        rgba[di + 3] = 255;
      } else if (border < 9) {
        rgba[di] = 232; rgba[di + 1] = 163; rgba[di + 2] = 33; rgba[di + 3] = 255;
      } else {
        const sx = Math.min(tex.width - 1, Math.floor(((x - 9) * tex.width) / (S - 18)));
        const sy = Math.min(tex.height - 1, Math.floor(((y - 9) * tex.height) / (S - 18)));
        const c = readPixel(tex, 'on', sx, sy);
        if (c[3] > 20) {
          rgba[di] = c[0]; rgba[di + 1] = c[1]; rgba[di + 2] = c[2]; rgba[di + 3] = 255;
        } else {
          rgba[di] = 20; rgba[di + 1] = 25; rgba[di + 2] = 35; rgba[di + 3] = 255;
        }
      }
    }
  }
  return encode({ width: S, height: S, data: rgba, channels: 4, depth: 8 });
}

const enc = new TextEncoder();
const jsonBytes = (v: unknown): Uint8Array => enc.encode(JSON.stringify(v, null, 2) + '\n');
const allFaces = (name: string) => ({ All: name, Up: name, Down: name, Left: name, Right: name, Forward: name, Back: name });

export function typeSectionFor(type: StudioBlockType): Record<string, unknown> {
  switch (type) {
    case 'generator': return { Generator: { Power: 60 } };
    case 'thruster': return { Thruster: { Force: 180, Power: 20, NozzleLength: 2 } };
    case 'door': return { Door: { MoveDirection: 'Up', Speed: 2.5, OpenTime: 3, AutoClose: true } };
    case 'storage': return { StorageSize: { x: 4, y: 3 } };
    case 'explosive': return { Explosive: { Radius: 6, Damage: 120 } };
    case 'cannon': return { Cannon: { Projectile: 'p_cannon_light', ReloadTime: 0.6, Power: 15 } };
    case 'shipconsole': return { Console: { Buttons: 8, Power: 15 } };
    case 'oxygengenerator': return { OxygenGenerator: { WaterItem: 'water', TankCapacity: 50, WaterConsumeInterval: 120, WaterFillInterval: 1 } };
    case 'furnace': return { Processing: { Power: 20, RecipeType: 'furnace' } };
    case 'crusher': return { Processing: { Power: 25, RecipeType: 'crusher' } };
    case 'gyroscope': return { Gyroscope: { Torque: 120, Power: 10 } };
    case 'tank': return { Tank: { Capacity: 500, FuelItem: 'fuel_canister', UnitsPerItem: 50 } };
    case 'fuelport': return { FuelPort: { FuelItem: 'fuel_canister', UnitsPerItem: 50 } };
    case 'spotlight': return { Spotlight: { Power: 5, Range: 48, BeamLength: 32, Angle: 35, Intensity: 2 } };
    case 'airlock': return { Airlock: { Range: 4, PullSeconds: 1.5, PowerShare: 0.5 } };
    case 'sorter': return { Sorter: { TransferInterval: 0.25, Power: 2, FilterSlots: 4 } };
    case 'assembler': return { Assembler: { CraftTime: 4, Power: 25, InputSlots: 4, OutputSlots: 2 } };
    case 'repairbench': return { RepairBench: { Power: 15 } };
    case 'charger': return { Charger: { Resource: 'power', Capacity: 200, Rate: 20 } };
    case 'neonsign': return { Neon: { DefaultColor: 'cyan' } };
    case 'repellent': return { Repellent: { Radius: 24, Mobs: [] } };
    case 'gravity': return { Gravity: { Radius: 12 } };
    case 'disassembler': return { Disassembler: { Power: 15 } };
    case 'sign': return { Sign: { Width: 1, Height: 1 } };
    case 'frame': return { Frame: { Width: 1, Height: 1 } };
    default: return {};
  }
}

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Builds the canonical Spacebox `BlockJSON` payload for a custom or imported block project, layering:
 * 1. `typeSectionFor(meta.type)` defaults (for Studio-authored blocks or when `meta.type` changed),
 * 2. `meta.rawBlockJson` (preserving all Spacebox 0.1.6 & unrecognized fields verbatim),
 * 3. core `StudioBlockMeta` fields,
 * 4. explicit typed section overrides (`door`, `cannon`, `storageSize`, `generator`, `explosive`, and all 22 `0.1.6` sections/fields).
 */
export function buildCustomBlockJsonPayload(
  meta: StudioBlockMeta,
  opts: {
    modelName: string;
    nativeCube: { texturesJson: Record<string, unknown> } | null;
    texName: string;
    texOffName: string;
    hasOff: boolean;
    preserveImportedAssets?: boolean;
  },
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  // Starter sections for a type are for new blocks and type changes, not for an opened block that keeps its type.
  const keepsFileType = isPlainObj(meta.rawBlockJson) && !!meta.rawType && studioTypeForRawType(meta.rawType) === meta.type;
  if (!keepsFileType) {
    for (const [k, v] of Object.entries(typeSectionFor(meta.type))) {
      out[k] = isPlainObj(v) ? { ...v } : v;
    }
  }
  if (isPlainObj(meta.rawBlockJson)) {
    for (const [k, v] of Object.entries(meta.rawBlockJson)) {
      if (isPlainObj(out[k]) && isPlainObj(v)) {
        out[k] = { ...(out[k] as Record<string, unknown>), ...v };
      } else {
        out[k] = isPlainObj(v) ? JSON.parse(JSON.stringify(v)) : Array.isArray(v) ? JSON.parse(JSON.stringify(v)) : v;
      }
    }
  }

  // The file's own Type text ("Generator", "gravity", ...) is kept while the studio type still matches it.
  const rawType = meta.rawType;
  const spaceboxType = rawType && studioTypeForRawType(rawType) === meta.type ? rawType : meta.type === 'cube' ? 'block' : meta.type;
  // Fields the opened file did not have are only written once they differ from the value import filled in.
  const defaults = meta.source?.id === meta.blockId ? meta.source.defaults : undefined;
  const put = (key: string, value: unknown): void => {
    if (defaults && key in defaults && JSON.stringify(defaults[key]) === JSON.stringify(value)) return;
    out[key] = value;
  };
  out.ID = meta.blockId;
  put('Name', meta.name);
  put('Description', meta.description);
  put('Category', meta.category || 'building');
  out.Type = spaceboxType;
  const imported = isPlainObj(meta.rawBlockJson) && (meta.rawBlockJson.ID !== undefined || meta.rawBlockJson.Id !== undefined);
  if (opts.preserveImportedAssets && imported) {
    // The block keeps the model its file names; its textures are left as they are on disk.
    if (typeof meta.rawBlockJson!.Model === 'string' && meta.rawBlockJson!.Model) out.Model = meta.rawBlockJson!.Model;
    else delete out.Model;
  } else if (opts.nativeCube) {
    delete out.Model;
  } else if (!(typeof out.Model === 'string' && out.Model.replace(/\\/g, '/').replace(/\.obj$/i, '').split('/').pop() === opts.modelName)) {
    out.Model = opts.modelName;
  }
  put('IsTransparent', meta.isTransparent);
  put('FrontDirection', meta.frontDirection);
  put('Mass', meta.mass);
  put('Durability', meta.durability);
  put('PowerToDrill', meta.powerToDrill);
  if (typeof meta.efficiency === 'number' && meta.efficiency !== 1) {
    out.Efficiency = meta.efficiency;
  } else if (meta.efficiency === 1 && out.Efficiency !== 1) {
    delete out.Efficiency;
  }
  if (opts.preserveImportedAssets && (isPlainObj(meta.textures) || (imported && isPlainObj(meta.rawBlockJson!.Textures)))) {
    const srcTex = isPlainObj(meta.textures) ? meta.textures : (meta.rawBlockJson!.Textures as Record<string, unknown>);
    out.Textures = JSON.parse(JSON.stringify(srcTex)) as Record<string, unknown>;
  } else {
    const baseTextures: Record<string, unknown> = opts.nativeCube
      ? { ...opts.nativeCube.texturesJson }
      : opts.hasOff
      ? { Active: allFaces(opts.texName), Inactive: allFaces(opts.texOffName) }
      : { Active: allFaces(opts.texName) };
    // The Empty texture slot is not edited in the studio; it is carried over from the file.
    const emptyTex = isPlainObj(meta.textures) && meta.textures.Empty !== undefined
      ? meta.textures.Empty
      : isPlainObj(meta.rawBlockJson) && isPlainObj(meta.rawBlockJson.Textures) ? meta.rawBlockJson.Textures.Empty : undefined;
    if (emptyTex !== undefined && baseTextures.Empty === undefined) baseTextures.Empty = JSON.parse(JSON.stringify(emptyTex));
    out.Textures = baseTextures;
  }
  const place = meta.sound || meta.sounds?.Place || 'placeMetal';
  if (defaults && 'Sounds' in defaults && defaults.Sounds === place && !isPlainObj(meta.sounds)) {
    // The file had no sounds and the place sound is still the default: write none.
  } else if (typeof out.Sound === 'string' && !isPlainObj(out.Sounds) && !isPlainObj(meta.sounds)) {
    // The file uses the single `Sound` key.
    out.Sound = place;
  } else {
    out.Sounds = {
      ...(isPlainObj(out.Sounds) ? out.Sounds : {}),
      ...(isPlainObj(meta.sounds) ? meta.sounds : {}),
      Place: place,
    };
  }

  const mergeSec = (key: string, sec: unknown): void => {
    if (!isPlainObj(sec)) return;
    out[key] = isPlainObj(out[key]) ? { ...(out[key] as Record<string, unknown>), ...sec } : { ...sec };
  };

  mergeSec('Size', meta.size);
  if (typeof meta.textureFit === 'boolean') out.TextureFit = meta.textureFit;
  if (typeof meta.cellPixels === 'number') out.CellPixels = meta.cellPixels;
  mergeSec('Frame', meta.frame);
  mergeSec('Sign', meta.sign);
  mergeSec('Door', meta.door);
  mergeSec('Cannon', meta.cannon);
  mergeSec('Explosive', meta.explosive);
  mergeSec('Generator', meta.generator);
  mergeSec('StorageSize', meta.storageSize);
  mergeSec('Disassembler', meta.disassembler);
  // Spacebox 0.1.6 block sections & scalar/array properties
  mergeSec('Airlock', meta.airlock);
  mergeSec('Assembler', meta.assembler);
  mergeSec('Charger', meta.charger);
  mergeSec('Consumer', meta.consumer);
  mergeSec('Dispenser', meta.dispenser);
  mergeSec('FuelPort', meta.fuelPort);
  mergeSec('Gravity', meta.gravity);
  mergeSec('Gyroscope', meta.gyroscope);
  mergeSec('Neon', meta.neon);
  mergeSec('RepairBench', meta.repairBench);
  mergeSec('Repellent', meta.repellent);
  mergeSec('Seat', meta.seat);
  mergeSec('Sorter', meta.sorter);
  mergeSec('Spotlight', meta.spotlight);
  mergeSec('Tank', meta.tank);
  if (Array.isArray(meta.components)) out.Components = [...meta.components];
  if (typeof meta.climbable === 'boolean') out.Climbable = meta.climbable;
  if (typeof meta.facesPlayer === 'boolean') out.FacesPlayer = meta.facesPlayer;
  if (typeof meta.glowsWhenDropped === 'boolean') out.GlowsWhenDropped = meta.glowsWhenDropped;
  if (typeof meta.rotatable === 'boolean') out.Rotatable = meta.rotatable;
  if (meta.senseColor !== undefined) out.SenseColor = meta.senseColor;
  if (typeof meta.steps === 'boolean') out.Steps = meta.steps;
  if (typeof meta.upright === 'boolean') out.Upright = meta.upright;
  if (isPlainObj(meta.customParams)) {
    for (const [ck, cv] of Object.entries(meta.customParams)) {
      out[ck] = cv;
    }
  }
  if (typeof meta.drop === 'string' && meta.drop) out.Drop = meta.drop;
  if (typeof meta.dropQuantity === 'number') out.DropQuantity = meta.dropQuantity;
  if (meta.lightColor !== undefined) out.LightColor = meta.lightColor;
  if (typeof meta.rotation === 'string' && meta.rotation) out.Rotation = meta.rotation;
  if (typeof meta.thrusterForce === 'number') out.ThrusterForce = meta.thrusterForce;
  mergeSec('Torques', meta.torques);

  return out;
}

const bytesEqual = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/**
 * True when the block can be written the way the game draws a plain block: a single unrotated box with no hidden face
 * that fills the block's cells exactly (1x1x1, or its Size for a block such as a 1x2x1 vending machine), showing one
 * texture on every face (1-Face) or a texture per face (6-Face). The mode is the one the cube-map bar shows, whether it
 * was picked or detected. Anything else (a slab, a panel, a rotated or multi-part model) needs an .obj model.
 */
export function shouldExportAsNativeCube(project: StudioProject): boolean {
  const m = project.meta;
  if (m.isPatch || m.modelObj) return false;
  if (project.elements.length !== 1) return false;
  const el = project.elements[0]!;
  if (el.kind !== 'box') return false;
  if (el.rotation[0] !== 0 || el.rotation[1] !== 0 || el.rotation[2] !== 0) return false;
  if (FACE_ORDER.some((f) => el.faces[f].hidden)) return false;
  const c = m.sizeBaked ? blockCellSize(m) : { x: 1, y: 1, z: 1 };
  const want = [c.x, c.y, c.z];
  const fills = [0, 1, 2].every((a) =>
    Math.abs(el.to[a]! - el.from[a]! - want[a]!) < 1e-6 && Math.abs(el.to[a]! + el.from[a]!) < 1e-6);
  if (!fills) return false;
  const mode = detectCubeMapping(project);
  return mode === 'single' || mode === 'six_face';
}

/**
 * Emits PNG texture files + Spacebox `Textures` JSON for a native cubic block (`1-Face` or `6-Face`),
 * deduplicating byte-identical face buffers automatically. Returns null if the block requires a `.obj` model.
 */
export function emitNativeCubeBlockFiles(
  projectIn: StudioProject,
  dir: string,
  files: Record<string, Uint8Array>,
): { texturesJson: Record<string, unknown>; iconTexture: StudioTexture } | null {
  if (!shouldExportAsNativeCube(projectIn)) return null;
  const id = projectIn.meta.blockId;
  const mode = detectCubeMapping(projectIn);
  if (mode === 'six_face') {
    const box = projectIn.elements[0] as StudioBox;
    const activeMap: Record<string, string> = {};
    const inactiveMap: Record<string, string> = {};
    const uniqueFaces: Array<{ tex: StudioTexture; name: string; offName: string; hasOff: boolean }> = [];

    const extractFaceTex = (sf: StudioFaceName): StudioTexture => {
      const slot = findTextureSlot(projectIn, box.faces[sf].textureId);
      const uv = box.faces[sf].uv;
      const rot = box.faces[sf].rotation ?? 0;
      if (rot === 0 && uv[0] === 0 && uv[1] === 0 && uv[2] === slot.width && uv[3] === slot.height) {
        return slot;
      }
      const w = clamp(Math.round(Math.abs(uv[2] - uv[0])) || slot.width, 16, 1024);
      const h = clamp(Math.round(Math.abs(uv[3] - uv[1])) || slot.height, 16, 1024);
      const out: StudioTexture = {
        width: w,
        height: h,
        on: new Uint8Array(w * h * 4),
        off: new Uint8Array(w * h * 4),
        em: new Uint8Array(w * h * 4),
      };
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const [ox, oy] = faceTexelAt(uv, rot, (x + 0.5) / w, (y + 0.5) / h);
          const sxp = clamp(Math.floor(ox), 0, slot.width - 1);
          const syp = clamp(Math.floor(oy), 0, slot.height - 1);
          const si = (syp * slot.width + sxp) * 4;
          const di = (y * w + x) * 4;
          for (const l of ['on', 'off', 'em'] as const) {
            out[l][di] = slot[l][si]!;
            out[l][di + 1] = slot[l][si + 1]!;
            out[l][di + 2] = slot[l][si + 2]!;
            out[l][di + 3] = slot[l][si + 3]!;
          }
        }
      }
      return out;
    };

    for (const cell of CUBE_CROSS_LAYOUT) {
      const ft = extractFaceTex(cell.studioFace);
      const existing = uniqueFaces.find(
        (u) =>
          u.tex.width === ft.width &&
          u.tex.height === ft.height &&
          bytesEqual(u.tex.on, ft.on) &&
          bytesEqual(u.tex.off, ft.off) &&
          bytesEqual(u.tex.em, ft.em),
      );
      if (existing) {
        activeMap[cell.spaceboxFace] = existing.name;
        inactiveMap[cell.spaceboxFace] = existing.hasOff ? existing.offName : existing.name;
      } else {
        // A face that shows a whole texture keeps that texture's file name (vendingMachineFront stays
        // vendingMachineFront); faces cut from part of a texture get a per-face name.
        const slot = findTextureSlot(projectIn, box.faces[cell.studioFace].textureId);
        const faceName = `${id}_${cell.spaceboxFace.toLowerCase()}`;
        const own = ft === slot && slot.name ? slot.name.replace(/\.png$/i, '').replace(/[^A-Za-z0-9_-]/g, '_') : '';
        let name = own && !uniqueFaces.some((u) => u.name === own) ? own : faceName;
        while (uniqueFaces.some((u) => u.name === name)) name += '_b';
        const offName = `${name}Off`;
        const hasOff = layerHasPixels(ft, 'off');
        const hasEm = layerHasPixels(ft, 'em');
        files[`${dir}/${name}.png`] = encodeLayerPng(ft, 'on');
        if (hasOff) files[`${dir}/${offName}.png`] = encodeLayerPng(ft, 'off');
        if (hasEm) files[`${dir}/Emissions/${name}.png`] = encodeLayerPng(ft, 'em');
        uniqueFaces.push({ tex: ft, name, offName, hasOff });
        activeMap[cell.spaceboxFace] = name;
        inactiveMap[cell.spaceboxFace] = hasOff ? offName : name;
      }
    }

    const anyOff = uniqueFaces.some((u) => u.hasOff);
    const iconTex = extractFaceTex('south');
    return {
      texturesJson: anyOff ? { Active: activeMap, Inactive: inactiveMap } : { Active: activeMap },
      iconTexture: iconTex,
    };
  }

  // 1-Face: every face shows the whole of one texture. Write that texture as it is: baking slots would also bake the
  // per-cell repeats of a multi-cell block, which the game then repeats a second time.
  const box = projectIn.elements[0] as StudioBox;
  const texture: StudioTexture = projectIn.textures?.length
    ? findTextureSlot(projectIn, box.faces.south.textureId)
    : flattenTextureSlots(projectIn).texture;
  const texName = projectIn.meta.texName || `${id}Tex`;
  const hasOff = layerHasPixels(texture, 'off');
  const hasEm = layerHasPixels(texture, 'em');
  const texOffName = texName.endsWith('_off') ? texName : `${texName}Off`;
  files[`${dir}/${texName}.png`] = encodeLayerPng(texture, 'on');
  if (hasOff) files[`${dir}/${texOffName}.png`] = encodeLayerPng(texture, 'off');
  if (hasEm) files[`${dir}/Emissions/${texName}.png`] = encodeLayerPng(texture, 'em');
  return {
    texturesJson: hasOff ? { Active: { All: texName }, Inactive: { All: texOffName } } : { Active: { All: texName } },
    iconTexture: texture,
  };
}

export function buildCustomBlockModFiles(projectIn: StudioProject): Record<string, Uint8Array> {
  const project = flattenTextureSlots(projectIn);
  const check = validateStudioProject(project);
  if (!check.valid) throw new Error(`Invalid Spacebox project:\n- ${check.errors.join('\n- ')}`);

  const { meta, texture } = project;
  const id = meta.blockId;
  const modelName = id;
  const texName = `${id}Tex`;
  const hasOff = layerHasPixels(texture, 'off');
  const hasEm = layerHasPixels(texture, 'em');
  const texOffName = `${texName}Off`;
  const blockDir = `Blocks/Custom/${id}`;

  const files: Record<string, Uint8Array> = {};
  files['config.json'] = jsonBytes({
    ModId: meta.modId,
    ModName: meta.modName,
    Description: meta.description || 'Custom block mod created with Spacebox Studio.',
    Author: meta.author || 'Spacebox Studio',
    Version: meta.version || '0.1.0',
    Extends: 'default',
    Includes: [],
    ItemsOnStart: [],
  });

  const nativeCube = emitNativeCubeBlockFiles(projectIn, blockDir, files);
  files['icon.png'] = renderStudioModIcon(nativeCube ? nativeCube.iconTexture : texture);
  if (!nativeCube) {
    files[`Models/Blocks/${modelName}.obj`] = enc.encode(compileProjectToObj(project));
    files[`${blockDir}/${texName}.png`] = encodeLayerPng(texture, 'on');
    if (hasOff) files[`${blockDir}/${texOffName}.png`] = encodeLayerPng(texture, 'off');
    if (hasEm) files[`${blockDir}/Emissions/${texName}.png`] = encodeLayerPng(texture, 'em');
  }

  const blockJson = buildCustomBlockJsonPayload(meta, {
    modelName,
    nativeCube,
    texName,
    texOffName,
    hasOff,
  });
  files[`${blockDir}/${id}.json`] = jsonBytes(blockJson);

  const ingredients = (meta.ingredients.length ? meta.ingredients : [{ item: 'iron_panels', qty: 2 }])
    .map((ing) => ({ Item: ing.item, Quantity: clamp(Math.round(ing.qty), 1, 255) }));
  files[`${blockDir}/blueprint.json`] = jsonBytes({
    Product: { Item: id, Quantity: clamp(Math.round(meta.makes), 1, 255) },
    Ingredients: ingredients,
  });
  files['Blocks/order.json'] = jsonBytes([id]);

  return files;
}

/**
 * The ".obj + .png" download: texture slots and repeated faces are baked into one atlas first,
 * so the UVs in the .obj point into the one .png that goes with it.
 */
export function buildObjPngExport(project: StudioProject): { obj: string; png: Uint8Array } {
  const flat = flattenTextureSlots(project);
  return {
    obj: compileProjectToObj(flat, { yOffset: project.meta.isPatch ? 0.5 : 0 }),
    png: encodeLayerPng(flat.texture, 'on'),
  };
}

export function buildCustomBlockModZip(project: StudioProject): Uint8Array {
  const raw = buildCustomBlockModFiles(project);
  const rawFolder = project.meta.modName.replace(/[\x00-\x1f\x7f\\/:*?"<>|]/g, '_').trim().replace(/^\.+|\.+$/g, '').trim();
  const folder = rawFolder && rawFolder !== '.' && rawFolder !== '..' ? rawFolder : (project.meta.modId || 'mod');
  const wrapped: Record<string, Uint8Array> = {};
  for (const [rel, bytes] of Object.entries(raw)) wrapped[`${folder}/${rel}`] = bytes;
  return zipSync(wrapped);
}


/**
 * Is this project a see-through pane (window, barrier, transparent plain cube)? Multi-part models and `.obj`
 * blocks are opaque geometry even when their JSON says `IsTransparent` (that flag only disables neighbour culling).
 */
export function isProjectGlass(project: StudioProject): boolean {
  const single = project.elements.length === 1 && project.elements[0]!.kind === 'box';
  return isGlassBlock({ ...project.meta, model: single ? undefined : 'elements' });
}

/** One box whose six faces each show the whole texture and no custom model: the game draws it as a normal block. */
export function isPlainCubeProject(project: StudioProject): boolean {
  if (project.meta.modelObj || project.elements.length !== 1) return false;
  const el = project.elements[0]!;
  if (el.kind !== 'box') return false;
  const W = project.texture.width, H = project.texture.height;
  return FACE_ORDER.every((f) => {
    const uv = el.faces[f].uv;
    return !el.faces[f].hidden && uv[0] === 0 && uv[1] === 0 && uv[2] === W && uv[3] === H;
  });
}

/** A copy whose box elements are divided by the block's Size, so a model registered with `size` is not scaled twice. */
export function withSizeUnbaked(project: StudioProject): StudioProject {
  if (!project.meta.sizeBaked) return project;
  const c = blockCellSize(project.meta);
  const div = (v: V3): V3 => [v[0] / c.x, v[1] / c.y, v[2] / c.z];
  return {
    ...project,
    elements: project.elements.map((e) => (e.kind === 'box' ? { ...e, from: div(e.from), to: div(e.to), pivot: div(e.pivot) } : e)),
  };
}

export function registerCustomBlockInGameSet(gs: GameSet, projectIn: StudioProject): RegisteredStudioBlock {
  const project = flattenTextureSlots(projectIn);
  const id = project.meta.blockId;
  const modId = project.meta.modId || 'studio_mod';
  const modelName = project.meta.modelName || id;
  const fullId = `${modId}:${id}`;
  const texturePng = encodeLayerPng(project.texture, 'on');
  let color: RGB | null = null;
  try { color = averageColor(texturePng); } catch { color = [160, 170, 185]; }
  const texturePath = `${STUDIO_TEX_ROOT}${modId}/${id}Tex.png`;

  const existingPatchTarget = project.meta.isPatch
    ? gs.blocks.find((b) => b.localId === id)
    : undefined;
  const cells = blockCellSize(project.meta);
  const glass = isProjectGlass(project);
  // Plain cubes keep the engine's own block rendering (full per-face textures); only real models get a custom mesh.
  const plain = isPlainCubeProject(project);

  const block: SpaceboxBlock = existingPatchTarget
    ? {
        ...existingPatchTarget,
        model: modelName,
        transparent: existingPatchTarget.transparent || glass,
        color: color ?? existingPatchTarget.color,
        textures: { All: texturePath },
      }
    : {
        id: fullId,
        localId: id,
        name: project.meta.name,
        category: 'CustomStudio',
        size: [cells.x, cells.y, cells.z],
        transparent: glass,
        ...(plain ? {} : { model: modelName }),
        type: project.meta.type === 'cube' ? 'block' : project.meta.type,
        color: color ?? [160, 170, 185],
        textures: { All: texturePath },
        file: '',
      };

  const blocks = existingPatchTarget
    ? gs.blocks.map((b) => (b.id === existingPatchTarget.id ? block : b))
    : [...gs.blocks.filter((b) => b.id !== fullId), block].sort(
        (a, b) => a.category.localeCompare(b.category) || a.localId.localeCompare(b.localId),
      );
  const nextGs: GameSet = {
    ...gs,
    blocks,
    byId: new Map(blocks.map((b) => [b.id, b])),
    categories: [...new Set(blocks.map((b) => b.category))],
  };
  return {
    gameSet: nextGs,
    block,
    texturePath,
    texturePng,
    meshData: compileProjectMeshData(withSizeUnbaked(project)),
  };
}
