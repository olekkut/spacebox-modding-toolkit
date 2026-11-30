// Blockbench .bbmodel serializer and importer with multi-texture slot and outliner group preservation.
// Zero DOM / Three.js imports.
import { decode } from "fast-png";
import { FACE_ORDER, base64ToBytes, bbToBlock, blockToBb, bytesToBase64, clamp, nearestStudioTexSize, nextElementId, type AxisName, type StudioBlockMeta, type StudioBox, type StudioElement, type StudioFaceName, type StudioFaceUv, type StudioGroup, type StudioProject, type StudioTexture, type StudioTextureSlot, type TextureLayer, type UVRectPx, type V3 } from "./types";
import { createStudioTexture, createTextureSlot, decodePngToRgba, encodeLayerPng, findTextureSlot, layerHasPixels } from "./texture-io";
import { cross, mapCylAxis, normalize, sub } from "./mesh-compiler";
import { applyBoxUv } from "./cube-mapping";

export function exportBbmodel(project: StudioProject): string {
  const slots = project.textures?.length ? project.textures : null;
  const primary = slots ? slots[0]! : project.texture;
  const { width, height } = primary;
  const texIndex = (id?: string): number => (slots ? Math.max(0, slots.indexOf(findTextureSlot(project, id))) : 0);
  const texDims = (id?: string): StudioTexture => (slots ? findTextureSlot(project, id) : project.texture);
  const elements: Record<string, unknown>[] = [];

  for (const el of project.elements) {
    if (el.kind === 'box') {
      const faces: Record<string, unknown> = {};
      for (const f of FACE_ORDER) {
        if (el.faces[f].hidden) continue;
        const fc = el.faces[f];
        faces[f] = {
          uv: [...fc.uv],
          texture: texIndex(fc.textureId),
          ...(fc.rotation ? { rotation: fc.rotation } : {}),
          ...(fc.repeat ? { spacebox_repeat: [...fc.repeat] } : {}),
        };
      }
      elements.push({
        uuid: el.id,
        name: el.name,
        type: 'cube',
        visibility: el.visible !== false,
        from: blockToBb(el.from),
        to: blockToBb(el.to),
        origin: blockToBb(el.pivot),
        rotation: [...el.rotation],
        ...(el.uvMode === 'box' ? { box_uv: true, uv_offset: [...(el.boxUvOffset ?? [0, 0])] } : { box_uv: false }),
        faces,
      });
    } else if (el.kind === 'cylinder') {
      // Export cylinders as valid Blockbench 'mesh' elements + lossless studio cylinder spec for exact round-trip.
      const seg = clamp(Math.round(el.segments), 6, 64);
      const hh = el.height * 0.5;
      const vertices: Record<string, V3> = {};
      const faces: Record<string, unknown> = {};
      const sideU0 = el.uv.side[0], sideU1 = el.uv.side[2];
      const sideV0 = el.uv.side[1], sideV1 = el.uv.side[3];
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        const ptT = mapCylAxis(c * el.radiusTop, hh, s * el.radiusTop, el.axis);
        const ptB = mapCylAxis(c * el.radiusBottom, -hh, s * el.radiusBottom, el.axis);
        vertices[`t${i}`] = blockToBb([el.center[0] + ptT[0], el.center[1] + ptT[1], el.center[2] + ptT[2]]);
        vertices[`b${i}`] = blockToBb([el.center[0] + ptB[0], el.center[1] + ptB[1], el.center[2] + ptB[2]]);
      }
      for (let i = 0; i < seg; i++) {
        const j = (i + 1) % seg;
        const uA = sideU0 + (sideU1 - sideU0) * (i / seg);
        const uB = sideU0 + (sideU1 - sideU0) * ((i + 1) / seg);
        faces[`s${i}`] = {
          vertices: [`b${i}`, `b${j}`, `t${j}`, `t${i}`],
          uv: { [`b${i}`]: [uA, sideV1], [`b${j}`]: [uB, sideV1], [`t${j}`]: [uB, sideV0], [`t${i}`]: [uA, sideV0] },
          texture: texIndex(el.textureId),
        };
      }
      elements.push({
        uuid: el.id,
        name: el.name,
        type: 'mesh',
        visibility: el.visible !== false,
        origin: blockToBb(el.pivot),
        rotation: [...el.rotation],
        vertices,
        faces,
        spacebox_cylinder: {
          center: [...el.center],
          radiusTop: el.radiusTop,
          radiusBottom: el.radiusBottom,
          height: el.height,
          segments: el.segments,
          axis: el.axis,
          uv: {
            side: [...el.uv.side],
            top: [...el.uv.top],
            bottom: [...el.uv.bottom],
          },
        },
      });
    } else {
      // Raw StudioMesh -> Blockbench mesh
      const { width: mw, height: mh } = texDims(el.textureId);
      const vertices: Record<string, V3> = {};
      const faces: Record<string, unknown> = {};
      const vCount = Math.floor(el.positions.length / 3);
      for (let i = 0; i < vCount; i++) {
        vertices[`v${i}`] = blockToBb([el.positions[i * 3]!, el.positions[i * 3 + 1]!, el.positions[i * 3 + 2]!]);
      }
      for (let i = 0; i + 2 < el.indices.length; i += 3) {
        const a = el.indices[i]!, b = el.indices[i + 1]!, c = el.indices[i + 2]!;
        const keys = [`v${a}`, `v${b}`, `v${c}`] as const;
        faces[`f${i / 3}`] = {
          vertices: [...keys],
          uv: {
            [keys[0]]: [(el.uvs[a * 2] ?? 0) * mw, (1 - (el.uvs[a * 2 + 1] ?? 0)) * mh],
            [keys[1]]: [(el.uvs[b * 2] ?? 0) * mw, (1 - (el.uvs[b * 2 + 1] ?? 0)) * mh],
            [keys[2]]: [(el.uvs[c * 2] ?? 0) * mw, (1 - (el.uvs[c * 2 + 1] ?? 0)) * mh],
          },
          texture: texIndex(el.textureId),
        };
      }
      elements.push({
        uuid: el.id,
        name: el.name,
        type: 'mesh',
        visibility: el.visible !== false,
        origin: blockToBb(el.pivot),
        rotation: [...el.rotation],
        vertices,
        faces,
      });
    }
  }

  const pngEntry = (id: number, name: string, t: StudioTexture, layer: TextureLayer, visible: boolean) => ({
    id: String(id), name, mode: 'bitmap', visible, width: t.width, height: t.height, uv_width: t.width, uv_height: t.height,
    source: `data:image/png;base64,${bytesToBase64(encodeLayerPng(t, layer))}`,
  });
  const textures: Record<string, unknown>[] = slots
    // One texture per slot (face `texture` = slot index); Inactive/Emission layers follow as `<name>_inactive/_emissions`.
    ? slots.map((t, i) => pngEntry(i, t.name, t, 'on', true))
    : [];
  if (slots) {
    for (const t of slots) {
      const base = t.name.replace(/\.png$/i, '');
      if (layerHasPixels(t, 'off')) textures.push(pngEntry(textures.length, `${base}_inactive.png`, t, 'off', false));
      if (layerHasPixels(t, 'em')) textures.push(pngEntry(textures.length, `${base}_emissions.png`, t, 'em', false));
    }
  }
  if (!slots) textures.push(
    {
      id: '0',
      name: `${project.meta.blockId}_active`,
      mode: 'bitmap',
      visible: true,
      width,
      height,
      uv_width: width,
      uv_height: height,
      source: `data:image/png;base64,${bytesToBase64(encodeLayerPng(project.texture, 'on'))}`,
    },
  );
  if (!slots && layerHasPixels(project.texture, 'off')) {
    textures.push({
      id: '1',
      name: `${project.meta.blockId}_inactive`,
      mode: 'bitmap',
      visible: false,
      width,
      height,
      uv_width: width,
      uv_height: height,
      source: `data:image/png;base64,${bytesToBase64(encodeLayerPng(project.texture, 'off'))}`,
    });
  }
  if (!slots && layerHasPixels(project.texture, 'em')) {
    textures.push({
      id: '2',
      name: `${project.meta.blockId}_emissions`,
      mode: 'bitmap',
      visible: false,
      width,
      height,
      uv_width: width,
      uv_height: height,
      source: `data:image/png;base64,${bytesToBase64(encodeLayerPng(project.texture, 'em'))}`,
    });
  }

  return JSON.stringify(
    {
      meta: { format_version: '4.10', model_format: 'free', box_uv: false },
      name: project.meta.blockId,
      resolution: { width, height },
      elements,
      outliner: buildBbOutliner(project),
      textures,
      spacebox_meta: project.meta,
    },
    null,
    2,
  );
}

export function importBbmodel(jsonText: string): StudioProject {
  const raw = JSON.parse(jsonText) as Record<string, unknown>;
  const res = (raw.resolution as { width?: number; height?: number } | undefined) ?? {};
  const texSize = nearestStudioTexSize(Number(res.width ?? 64) || 64, Number(res.height ?? 64) || 64);
  const texture = createStudioTexture(texSize);

  const rawTexs = Array.isArray(raw.textures) ? (raw.textures as Record<string, unknown>[]) : [];
  const layerOfName = (n: string): TextureLayer | null => {
    const name = n.toLowerCase().replace(/\.png$/i, '');
    return name.includes('emission') || name.endsWith('_em') ? 'em' : name.includes('inactive') || name.endsWith('_off') ? 'off' : null;
  };
  // Two or more ordinary textures = a multi-texture model: every one becomes a slot at its own size.
  const onTexIdx = rawTexs.map((t, i) => (layerOfName(String(t.name ?? '')) ? -1 : i)).filter((i) => i >= 0);
  const slotByTexIdx = new Map<number, StudioTextureSlot>();
  const uvScaleByTexIdx = new Map<number, [number, number]>();
  if (onTexIdx.length >= 2) {
    const decodeAny = (src: string): { w: number; h: number; rgba: Uint8Array } | null => {
      if (!src.includes('base64,')) return null;
      try {
        const bytes = base64ToBytes(src);
        const info = decode(bytes);
        return { w: info.width, h: info.height, rgba: decodePngToRgba(bytes, info.width, info.height) };
      } catch { return null; }
    };
    for (const i of onTexIdx) {
      const t = rawTexs[i]!;
      const img = decodeAny(String(t.source ?? ''));
      const w = img?.w ?? (Number(t.width ?? res.width ?? 16) || 16);
      const h = img?.h ?? (Number(t.height ?? res.height ?? 16) || 16);
      const slot = createTextureSlot(String(t.name ?? `texture_${i}.png`), w, h);
      if (img) slot.on = img.rgba;
      slotByTexIdx.set(i, slot);
      const uvW = Number(t.uv_width ?? res.width ?? w) || w;
      const uvH = Number(t.uv_height ?? res.height ?? h) || h;
      uvScaleByTexIdx.set(i, [w / uvW, h / uvH]);
    }
    for (let i = 0; i < rawTexs.length; i++) {
      const t = rawTexs[i]!;
      const layer = layerOfName(String(t.name ?? ''));
      if (!layer) continue;
      const base = String(t.name ?? '').toLowerCase().replace(/\.png$/i, '').replace(/_(inactive|off|emissions?|em)$/, '');
      const target = [...slotByTexIdx.values()].find((sl) => sl.name.toLowerCase().replace(/\.png$/i, '') === base) ?? [...slotByTexIdx.values()][0]!;
      const src = String(t.source ?? '');
      if (!src.includes('base64,')) continue;
      try { target[layer] = decodePngToRgba(base64ToBytes(src), target.width, target.height); } catch { /* skip */ }
    }
  }
  const multiSlots = slotByTexIdx.size >= 2 ? [...slotByTexIdx.values()] : null;
  const slotIdOf = (texIdx: unknown): string | undefined => {
    if (!multiSlots) return undefined;
    const n = Number(texIdx);
    return (Number.isInteger(n) ? slotByTexIdx.get(n) : undefined)?.id ?? multiSlots[0]!.id;
  };
  const uvScaleOf = (texIdx: unknown): [number, number] => (multiSlots ? uvScaleByTexIdx.get(Number(texIdx)) ?? [1, 1] : [1, 1]);
  for (let i = 0; i < rawTexs.length && !multiSlots; i++) {
    const t = rawTexs[i]!;
    const src = typeof t.source === 'string' ? t.source : '';
    if (!src.includes('base64,')) continue;
    const pngBytes = base64ToBytes(src);
    const name = String(t.name ?? '').toLowerCase();
    const target: TextureLayer =
      name.includes('emissions') || name.endsWith('_em') ? 'em'
        : name.includes('inactive') || name.endsWith('_off') ? 'off'
          : i === 1 && rawTexs.length >= 2 ? 'off'
            : i === 2 && rawTexs.length >= 3 ? 'em'
              : 'on';
    try {
      texture[target] = decodePngToRgba(pngBytes, texSize, texSize);
    } catch { /* skip corrupt texture */ }
  }

  const rawEls = Array.isArray(raw.elements) ? (raw.elements as Record<string, unknown>[]) : [];
  // Detect whether X or Z was authored in Minecraft [0..16] instead of Blockbench centered [-8..8].
  let maxAbsX = 0, minX = Infinity, maxAbsZ = 0, minZ = Infinity;
  for (const e of rawEls) {
    const f = Array.isArray(e.from) ? (e.from as number[]) : null;
    const t = Array.isArray(e.to) ? (e.to as number[]) : null;
    if (f && t) {
      minX = Math.min(minX, f[0] ?? 0, t[0] ?? 0); maxAbsX = Math.max(maxAbsX, f[0] ?? 0, t[0] ?? 0);
      minZ = Math.min(minZ, f[2] ?? 0, t[2] ?? 0); maxAbsZ = Math.max(maxAbsZ, f[2] ?? 0, t[2] ?? 0);
    }
  }
  const shiftX = minX >= -0.001 && maxAbsX > 8.001 ? -8 : 0;
  const shiftZ = minZ >= -0.001 && maxAbsZ > 8.001 ? -8 : 0;
  const convPoint = (p: readonly number[] | undefined): V3 => {
    const a = p ?? [0, 8, 0];
    return bbToBlock([(a[0] ?? 0) + shiftX, a[1] ?? 8, (a[2] ?? 0) + shiftZ]);
  };

  const elements: StudioElement[] = [];
  for (const e of rawEls) {
    const id = typeof e.uuid === 'string' && e.uuid ? e.uuid : nextElementId('el');
    const name = typeof e.name === 'string' && e.name ? e.name : 'Element';
    const visible = e.visibility !== false;
    const pivot = convPoint(e.origin as number[] | undefined);
    const rotRaw = Array.isArray(e.rotation) ? (e.rotation as number[]) : [0, 0, 0];
    const rotation: V3 = [rotRaw[0] ?? 0, rotRaw[1] ?? 0, rotRaw[2] ?? 0];

    if (e.spacebox_cylinder && typeof e.spacebox_cylinder === 'object') {
      const sc = e.spacebox_cylinder as Record<string, unknown>;
      const scUv = (sc.uv as Record<string, UVRectPx>) ?? {};
      const cylFaces = e.faces && typeof e.faces === 'object'
        ? (e.faces as Record<string, { texture?: unknown }>)
        : {};
      const firstCylTex = Object.values(cylFaces)[0]?.texture;
      const cylTexId = slotIdOf(firstCylTex);
      elements.push({
        id,
        kind: 'cylinder',
        name,
        visible,
        center: (Array.isArray(sc.center) ? sc.center : [0, 0, 0]) as V3,
        radiusTop: Number(sc.radiusTop ?? 0.2),
        radiusBottom: Number(sc.radiusBottom ?? 0.2),
        height: Number(sc.height ?? 0.5),
        segments: Number(sc.segments ?? 12),
        axis: (sc.axis as AxisName) ?? 'y',
        pivot,
        rotation,
        ...(cylTexId ? { textureId: cylTexId } : {}),
        uv: {
          side: [...(scUv.side ?? [0, 0, 16, 8])] as UVRectPx,
          top: [...(scUv.top ?? [16, 0, 24, 8])] as UVRectPx,
          bottom: [...(scUv.bottom ?? [24, 0, 32, 8])] as UVRectPx,
        },
      });
      continue;
    }

    if (e.type === 'mesh' && e.vertices && e.faces) {
      const verts = e.vertices as Record<string, number[]>;
      const bbFaces = e.faces as Record<string, { vertices?: string[]; uv?: Record<string, number[]>; texture?: unknown }>;
      const positions: number[] = [], uvs: number[] = [], normals: number[] = [], indices: number[] = [];
      const firstTex = Object.values(bbFaces)[0]?.texture;
      const meshTexId = slotIdOf(firstTex);
      const meshSlot = meshTexId ? multiSlots!.find((t) => t.id === meshTexId)! : null;
      const [msx, msy] = uvScaleOf(firstTex);
      const uvW = meshSlot ? meshSlot.width / msx : texSize, uvH = meshSlot ? meshSlot.height / msy : texSize;
      for (const f of Object.values(bbFaces)) {
        const vk = f.vertices ?? [];
        if (vk.length < 3) continue;
        for (let i = 1; i + 1 < vk.length; i++) {
          const triKeys = [vk[0]!, vk[i]!, vk[i + 1]!] as const;
          const pts = triKeys.map((k) => convPoint(verts[k]));
          const n = normalize(cross(sub(pts[1]!, pts[0]!), sub(pts[2]!, pts[0]!)));
          for (let k = 0; k < 3; k++) {
            const idx = positions.length / 3;
            const pt = pts[k]!;
            const pxUv = f.uv?.[triKeys[k]!] ?? [0, 0];
            positions.push(pt[0], pt[1], pt[2]);
            uvs.push((pxUv[0] ?? 0) / uvW, 1 - (pxUv[1] ?? 0) / uvH);
            normals.push(n[0], n[1], n[2]);
            indices.push(idx);
          }
        }
      }
      elements.push({ id, kind: 'mesh', name, visible, pivot, rotation, positions, uvs, normals, indices, ...(meshTexId ? { textureId: meshTexId } : {}) });
      continue;
    }

    const from = convPoint(e.from as number[] | undefined);
    const to = convPoint(e.to as number[] | undefined);
    const rawFaces = (e.faces as Record<string, Record<string, unknown>> | undefined) ?? {};
    const faces = {} as Record<StudioFaceName, StudioFaceUv>;
    for (const fName of FACE_ORDER) {
      const rf = rawFaces[fName];
      if (!rf) {
        faces[fName] = { uv: [0, 0, Math.min(16, texSize), Math.min(16, texSize)], rotation: 0, hidden: Object.keys(rawFaces).length > 0 };
      } else {
        const u = Array.isArray(rf.uv) ? (rf.uv as number[]) : [0, 0, 16, 16];
        const r = Number(rf.rotation ?? 0);
        const rot = (r === 90 || r === 180 || r === 270 ? r : 0) as 0 | 90 | 180 | 270;
        const [sx, sy] = uvScaleOf(rf.texture);
        const texId = slotIdOf(rf.texture);
        const rep = Array.isArray(rf.spacebox_repeat) ? (rf.spacebox_repeat as number[]) : null;
        faces[fName] = {
          uv: [(u[0] ?? 0) * sx, (u[1] ?? 0) * sy, (u[2] ?? 16) * sx, (u[3] ?? 16) * sy],
          rotation: rot,
          ...(texId ? { textureId: texId } : {}),
          ...(rep ? { repeat: [Number(rep[0]) || 1, Number(rep[1]) || 1] as [number, number] } : {}),
        };
      }
    }
    const box: StudioBox = { id, kind: 'box', name, visible, from, to, pivot, rotation, faces };
    const boxUv = e.box_uv === true || (e.box_uv === undefined && (raw.meta as { box_uv?: boolean } | undefined)?.box_uv === true);
    if (boxUv) {
      const off = Array.isArray(e.uv_offset) ? (e.uv_offset as number[]) : [0, 0];
      box.uvMode = 'box';
      box.boxUvOffset = [Number(off[0]) || 0, Number(off[1]) || 0];
      if (!e.faces) applyBoxUv(box);
    }
    elements.push(box);
  }

  const savedMeta = (raw.spacebox_meta && typeof raw.spacebox_meta === 'object' && !Array.isArray(raw.spacebox_meta))
    ? (raw.spacebox_meta as Partial<StudioBlockMeta>)
    : undefined;
  const rawName = String(raw.name ?? 'custom_block');
  const cleanId = rawName.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '') || 'custom_block';
  const meta: StudioBlockMeta = {
    ...(savedMeta ?? {}),
    modId: savedMeta?.modId ?? 'studio_mod',
    modName: savedMeta?.modName ?? 'Studio Custom Pack',
    author: savedMeta?.author ?? 'Spacebox Studio',
    version: savedMeta?.version ?? '0.1.0',
    blockId: savedMeta?.blockId ?? cleanId,
    name: (savedMeta?.name ?? rawName).slice(0, 20) || 'Custom Block',
    description: (savedMeta?.description ?? 'Custom sculpted block exported from Spacebox Studio.').replace(/\d+/g, '').slice(0, 72),
    category: savedMeta?.category ?? 'building',
    type: savedMeta?.type ?? 'cube',
    mass: clamp(Number(savedMeta?.mass ?? 4), 1, 255),
    durability: clamp(Number(savedMeta?.durability ?? 50), 1, 255),
    powerToDrill: clamp(Number(savedMeta?.powerToDrill ?? 2), 0, 255),
    isTransparent: savedMeta?.isTransparent ?? true,
    frontDirection: savedMeta?.frontDirection ?? { x: 0, y: 0, z: 1 },
    sound: savedMeta?.sound ?? 'placeMetal',
    makes: clamp(Number(savedMeta?.makes ?? 1), 1, 255),
    ingredients: savedMeta?.ingredients?.length ? savedMeta.ingredients : [{ item: 'iron_panels', qty: 2 }],
  };

  const groups = parseBbOutliner(raw.outliner);
  if (multiSlots) return { meta, elements, texture: multiSlots[0]!, textures: multiSlots, ...(groups ? { groups } : {}) };
  return { meta, elements, texture, ...(groups ? { groups } : {}) };
}

/** Blockbench outliner from `project.groups` (elements not in any group are listed at the top level). */
function buildBbOutliner(project: StudioProject): Array<string | Record<string, unknown>> {
  const ids = new Set(project.elements.map((e) => e.id));
  const used = new Set<string>();
  const conv = (g: StudioGroup): Record<string, unknown> => ({
    name: g.name,
    uuid: g.id,
    origin: blockToBb(g.origin ?? [0, 0, 0]),
    children: g.children
      .map((c) => (typeof c === 'string' ? (ids.has(c) ? (used.add(c), c) : null) : conv(c)))
      .filter((c): c is string | Record<string, unknown> => c !== null),
  });
  const out: Array<string | Record<string, unknown>> = (project.groups ?? []).map(conv);
  for (const e of project.elements) if (!used.has(e.id)) out.push(e.id);
  return out;
}

/** Groups from a Blockbench outliner, or undefined when it is a flat list. */
function parseBbOutliner(raw: unknown): StudioGroup[] | undefined {
  if (!Array.isArray(raw) || !raw.some((c) => c && typeof c === 'object')) return undefined;
  const conv = (g: Record<string, unknown>): StudioGroup => ({
    id: typeof g.uuid === 'string' ? g.uuid : nextElementId('group'),
    name: String(g.name ?? 'group'),
    ...(Array.isArray(g.origin) ? { origin: bbToBlock(g.origin as [number, number, number]) } : {}),
    children: (Array.isArray(g.children) ? g.children : [])
      .map((c: unknown) => (typeof c === 'string' ? c : c && typeof c === 'object' ? conv(c as Record<string, unknown>) : null))
      .filter((c): c is string | StudioGroup => c !== null),
  });
  return (raw as unknown[]).filter((c) => c && typeof c === 'object').map((c) => conv(c as Record<string, unknown>));
}

