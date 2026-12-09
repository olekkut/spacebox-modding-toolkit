// Multi-texture slot management, face/surface UV selection, interactive 2D UV handle hit-testing
// & dragging (box, cylinder, mesh), and UV bar / slot toolbar bindings for ModelStudioPanel.

import { decode as decodePng } from 'fast-png';
import {
  activeTextureSlotId,
  addTextureSlot,
  applyBoxNetUnwrap,
  cubeCrossCellAt,
  decodePngToRgba,
  findTextureSlot,
  removeTextureSlot,
  renameTextureSlot,
  setActiveTextureSlot,
  textureSlotUses,
  type StudioBox,
  type StudioCylinder,
  type StudioElement,
  type StudioFaceName,
  type StudioMesh,
  type StudioTextureSlot,
  type UVRectPx,
} from '../../core/model-studio';
import { escapeHtml } from '../../core/syntax-highlight';
import {
  CYLINDER_SURFACES,
  SPACEBOX_FACE_LABEL,
  SPACEBOX_FACE_SHORT,
  UV_FACES,
  applyCylinderUvDrag,
  applyMeshUvDrag,
  applyUvDrag,
  flipFaceUv,
  getMeshUvBoundsPx,
  hitTestCylinderUv,
  hitTestMeshUv,
  hitTestUv,
  normalizeUv,
  remapMeshUvToRect,
  rotateFaceUv,
  setBoxUvMode,
  type CylinderSurface,
  type UvHandle,
} from '../../core/uv-edit';
import { blockThumbCache } from '../block-thumb-renderer';
import { renderMeta } from './block-explorer-and-io';
import {
  captureCompareSnap,
  effectiveZoom,
  ensureCompareSnap,
  facesOnActiveSlot,
  getCanvasTexDims,
  getCurrentPaletteRgba,
  renderCanvas2d,
  renderMini3dCanvas,
  slotThumbUrl,
  syncCubeMapBar,
} from './canvas-2d-renderer';
import {
  cloneElement,
  emitStoreChange,
  pushStudioUndo,
  q, qIn,
  selectedBox,
  selectedElement,
  type StudioContext,
} from './studio-state-and-shell';
import type { PanelDef } from '../workspace/panel';
import { createTexturesPanel, type TexturesView } from './panels/textures-panel';

import { viewportOf } from './services/viewport-service';
/** Redraws the Textures window (a module panel, see panels/textures-panel.ts) when it is mounted. */
export function renderTextureList(ctx: StudioContext): void {
  ctx.texturesPanel?.onShow?.();
}

/** What the Textures window shows, read from the open block. */
export function texturesView(ctx: StudioContext): TexturesView {
  const proj = ctx.store.project;
  const slots: StudioTextureSlot[] = proj.textures?.length
    ? proj.textures
    : [{ ...(proj.texture as StudioTextureSlot), id: '', name: `${proj.meta.texName || proj.meta.blockId}.png` }];
  const slotted = Boolean(proj.textures?.length);
  const el = selectedElement(ctx);
  return {
    rows: slots.map((s) => ({
      id: s.id, name: s.name, width: s.width, height: s.height,
      thumb: slotThumbUrl(ctx, s),
      usedBy: slotted ? describeSlotUses(ctx, s.id) : '',
    })),
    active: activeTextureSlotId(proj),
    slotted,
    canAssign: slotted && Boolean(el) && !(el!.kind === 'box' && !ctx.selectedFace),
    canAssignAll: slotted && Boolean(el),
  };
}

/** The Textures window bound to this studio. */
export function createStudioTexturesPanel(ctx: StudioContext): PanelDef {
  return createTexturesPanel({
    view: () => texturesView(ctx),
    select: (id) => selectTextureSlot(ctx, id),
    remove: (id) => deleteTextureSlot(ctx, id),
    rename: (id, name) => renameSlot(ctx, id, name),
    add: () => addEmptySlot(ctx),
    importPng: (f) => void importPngSlot(ctx, f),
    assign: () => assignSlotToFace(ctx),
    assignAll: () => assignSlotToPart(ctx),
  });
}

export function syncUvEditBar(ctx: StudioContext): void {
  syncCubeMapBar(ctx);
  const bar = ctx.root.querySelector<HTMLElement>('#st-uv-edit-bar');
  if (!bar) return;
  bar.style.display = ctx.editMode === 'edit' ? '' : 'none';
  // Colours only matter while painting: Edit mode gives the picker's space to the UV canvas.
  const picker = ctx.root.querySelector<HTMLElement>('#st-color-picker-host');
  if (picker) picker.style.display = ctx.editMode === 'edit' ? 'none' : '';
  const drawTools = ctx.root.querySelector<HTMLElement>('#st-draw-tools');
  if (drawTools) drawTools.style.opacity = ctx.editMode === 'paint' ? '1' : '0.45';

  const proj = ctx.store.project;
  const el = selectedElement(ctx);
  const box = el && el.kind === 'box' ? el : null;
  if (box && (!ctx.selectedFace || box.faces[ctx.selectedFace].hidden)) {
    ctx.selectedFace = facesOnActiveSlot(ctx, box)[0] ?? UV_FACES.find((f) => !box.faces[f].hidden) ?? null;
  }
  if (!box) ctx.selectedFace = null;

  const surfHost = bar.querySelector<HTMLElement>('#st-uv-surfaces');
  if (surfHost) {
    if (box) {
      surfHost.innerHTML = UV_FACES.map(
        (f) =>
          `<button type="button" data-uvface="${f}" class="${f === ctx.selectedFace ? 'on' : ''}" title="${SPACEBOX_FACE_LABEL[f]} (${f})"${box.faces[f].hidden ? ' disabled' : ''}>${SPACEBOX_FACE_SHORT[f]}</button>`,
      ).join('');
    } else if (el?.kind === 'cylinder') {
      surfHost.innerHTML = CYLINDER_SURFACES.map(
        (s) =>
          `<button type="button" data-cylsurf="${s}" class="${s === ctx.selectedCylSurface ? 'on' : ''}">${s[0]!.toUpperCase()}${s.slice(1)}</button>`,
      ).join('');
    } else if (el?.kind === 'mesh') {
      surfHost.innerHTML = `<button type="button" data-meshsurf="island" class="on">UV Island</button>`;
    } else {
      surfHost.innerHTML = `<span class="muted" style="font-size:10px;">Select a part</span>`;
    }
  }

  bar.querySelectorAll<HTMLButtonElement>('button[data-uvact]').forEach((b) => {
    const act = b.dataset.uvact!;
    if (act === 'full') b.disabled = !el;
    else b.disabled = !box || !ctx.selectedFace;
  });
  const modeSel = bar.querySelector<HTMLSelectElement>('#st-uv-mode');
  if (modeSel) {
    modeSel.value = box?.uvMode === 'box' ? 'box' : 'face';
    modeSel.disabled = !box;
  }

  const xIn = bar.querySelector<HTMLInputElement>('#st-uv-x');
  const yIn = bar.querySelector<HTMLInputElement>('#st-uv-y');
  const wIn = bar.querySelector<HTMLInputElement>('#st-uv-w');
  const hIn = bar.querySelector<HTMLInputElement>('#st-uv-h');
  let curRect: UVRectPx | null = null;
  let extraText = '';
  if (box && ctx.selectedFace) {
    const f = box.faces[ctx.selectedFace];
    curRect = normalizeUv(f.uv).rect;
    const slot = findTextureSlot(proj, f.textureId);
    extraText = `${SPACEBOX_FACE_LABEL[ctx.selectedFace]}${f.rotation ? ` rot ${f.rotation}°` : ''}${f.repeat ? ` x${f.repeat[0]}x${f.repeat[1]}` : ''}${proj.textures?.length ? ` · ${slot.name}` : ''}`;
  } else if (el?.kind === 'cylinder') {
    curRect = el.uv[ctx.selectedCylSurface];
    const slot = findTextureSlot(proj, el.textureId);
    extraText = `Cylinder ${ctx.selectedCylSurface}${proj.textures?.length ? ` · ${slot.name}` : ''}`;
  } else if (el?.kind === 'mesh') {
    const slot = findTextureSlot(proj, el.textureId);
    curRect = getMeshUvBoundsPx(el, slot.width, slot.height);
    extraText = `Mesh UV bounds${proj.textures?.length ? ` · ${slot.name}` : ''}`;
  }

  for (const inp of [xIn, yIn, wIn, hIn]) {
    if (inp) inp.disabled = !curRect;
  }
  if (curRect && xIn && yIn && wIn && hIn) {
    const x0 = Math.min(curRect[0], curRect[2]), y0 = Math.min(curRect[1], curRect[3]);
    const rw = Math.abs(curRect[2] - curRect[0]), rh = Math.abs(curRect[3] - curRect[1]);
    xIn.value = String(Math.round(x0 * 100) / 100);
    yIn.value = String(Math.round(y0 * 100) / 100);
    wIn.value = String(Math.round(rw * 100) / 100);
    hIn.value = String(Math.round(rh * 100) / 100);
  }

  const info = bar.querySelector<HTMLElement>('#st-uv-face-info');
  if (info) info.textContent = extraText || 'Select a part';
}

export function selectTextureSlot(ctx: StudioContext, id: string): void {
  const proj = ctx.store.project;
  if (!setActiveTextureSlot(proj, id)) return;
  ctx.compareSnap = null;
  ctx.compareCrossTex = null;
  captureCompareSnap(ctx, true);
  viewportOf(ctx).syncTextures(true);
  viewportOf(ctx).rebuildMesh();
  renderMeta(ctx);
  ctx.colorPicker?.setCurrentTexture(getCurrentPaletteRgba(ctx));
  renderCanvas2d(ctx);
  renderMini3dCanvas(ctx);
  renderTextureList(ctx);
  syncUvEditBar(ctx);
}

export function selectFace(ctx: StudioContext, face: StudioFaceName): void {
  ctx.selectedFace = face;
  const proj = ctx.store.project;
  const box = selectedBox(ctx);
  if (box && proj.textures?.length) {
    const id = findTextureSlot(proj, box.faces[face].textureId).id;
    if (id !== activeTextureSlotId(proj)) {
      selectTextureSlot(ctx, id);
      return;
    }
  }
  syncUvEditBar(ctx);
  renderCanvas2d(ctx);
}

export function texPxAt(ctx: StudioContext, ev: { clientX: number; clientY: number }): [number, number] {
  const c2d = q<HTMLCanvasElement>(ctx, '#st-canvas');
  const dims = getCanvasTexDims(ctx);
  const r = c2d.getBoundingClientRect();
  return [
    ((ev.clientX - r.left) / Math.max(1, r.width)) * dims.width,
    ((ev.clientY - r.top) / Math.max(1, r.height)) * dims.height,
  ];
}

export function uvPointerDown(ctx: StudioContext, e: PointerEvent): void {
  const [px, py] = texPxAt(ctx, e);
  const cross = getCanvasTexDims(ctx).cross;
  if (cross) {
    // 6-Face Cross: every face fills its own texture, so a click just picks the face (no rectangles to drag).
    const cell = cubeCrossCellAt(px, py, cross);
    if (cell) selectFace(ctx, cell.studioFace);
    return;
  }
  const grab = Math.max(0.75, 6 / effectiveZoom(ctx));
  const proj = ctx.store.project;
  const sel = selectedElement(ctx);
  const activeSlotId = activeTextureSlotId(proj);

  const tryElement = (
    el: StudioElement,
  ): { kind: 'box' | 'cylinder' | 'mesh'; face?: StudioFaceName; surface?: CylinderSurface; handle: UvHandle } | null => {
    if (el.kind === 'box') {
      const faces = facesOnActiveSlot(ctx, el);
      const order = ctx.selectedFace && faces.includes(ctx.selectedFace)
        ? [ctx.selectedFace, ...faces.filter((f) => f !== ctx.selectedFace)]
        : faces;
      const h = hitTestUv(el, order, px, py, grab);
      return h ? { kind: 'box', face: h.face, handle: h.handle } : null;
    }
    if (el.kind === 'cylinder') {
      if (proj.textures?.length && findTextureSlot(proj, el.textureId).id !== activeSlotId) return null;
      const order: CylinderSurface[] = [
        ctx.selectedCylSurface,
        ...(['side', 'top', 'bottom'] as const).filter((s) => s !== ctx.selectedCylSurface),
      ];
      const h = hitTestCylinderUv(el, order, px, py, grab);
      return h ? { kind: 'cylinder', surface: h.surface, handle: h.handle } : null;
    }
    if (proj.textures?.length && findTextureSlot(proj, el.textureId).id !== activeSlotId) return null;
    const h = hitTestMeshUv(el, px, py, proj.texture.width, proj.texture.height, grab);
    return h ? { kind: 'mesh', handle: h } : null;
  };

  let targetEl = sel;
  let hit = sel && sel.visible !== false ? tryElement(sel) : null;
  if (!hit && ctx.showAllUvs) {
    for (const el of proj.elements) {
      if (el === sel || el.visible === false) continue;
      const h = tryElement(el);
      if (h) {
        ctx.store.selectedPartId = el.id;
        targetEl = el;
        ctx.syncAll();
        hit = h;
        break;
      }
    }
  }
  if (!hit || !targetEl) return;
  ensureCompareSnap(ctx);
  pushStudioUndo(ctx);
  if (hit.kind === 'box' && targetEl.kind === 'box' && hit.face) {
    ctx.selectedFace = hit.face;
    ctx.uvDrag = { kind: 'box', face: hit.face, handle: hit.handle, start: [px, py], startEl: cloneElement(targetEl) as StudioBox };
  } else if (hit.kind === 'cylinder' && targetEl.kind === 'cylinder' && hit.surface) {
    ctx.selectedCylSurface = hit.surface;
    ctx.uvDrag = { kind: 'cylinder', surface: hit.surface, handle: hit.handle, start: [px, py], startEl: cloneElement(targetEl) as StudioCylinder };
  } else if (hit.kind === 'mesh' && targetEl.kind === 'mesh') {
    ctx.uvDrag = { kind: 'mesh', handle: hit.handle, start: [px, py], startEl: cloneElement(targetEl) as StudioMesh };
  }
  (e.target as Element).setPointerCapture?.(e.pointerId);
  syncUvEditBar(ctx);
  renderCanvas2d(ctx);
}

export function uvPointerMove(ctx: StudioContext, e: PointerEvent): void {
  const d = ctx.uvDrag;
  const el = selectedElement(ctx);
  if (!d || !el) return;
  const [px, py] = texPxAt(ctx, e);
  const dx = px - d.start[0], dy = py - d.start[1];
  const w = ctx.store.project.texture.width, h = ctx.store.project.texture.height;
  if (d.kind === 'box' && el.kind === 'box') {
    applyUvDrag(el, d.startEl, d.face, d.handle, dx, dy, w, h);
  } else if (d.kind === 'cylinder' && el.kind === 'cylinder') {
    applyCylinderUvDrag(el, d.startEl, d.surface, d.handle, dx, dy, w, h);
  } else if (d.kind === 'mesh' && el.kind === 'mesh') {
    applyMeshUvDrag(el, d.startEl, d.handle, dx, dy, w, h);
  }
  viewportOf(ctx).rebuildMesh();
  renderCanvas2d(ctx);
  syncUvEditBar(ctx);
}

export function uvPointerUp(ctx: StudioContext): void {
  if (!ctx.uvDrag) return;
  ctx.uvDrag = null;
  emitStoreChange(ctx, 'paint');
}

export function uvHoverCursor(ctx: StudioContext, e: PointerEvent): string {
  const el = selectedElement(ctx);
  if (!el) return 'default';
  const [px, py] = texPxAt(ctx, e);
  const cross = getCanvasTexDims(ctx).cross;
  if (cross) return cubeCrossCellAt(px, py, cross) ? 'pointer' : 'default';
  const grab = Math.max(0.75, 6 / effectiveZoom(ctx));
  let handle: UvHandle | null = null;
  if (el.kind === 'box') {
    handle = hitTestUv(el, facesOnActiveSlot(ctx, el), px, py, grab)?.handle ?? null;
  } else if (el.kind === 'cylinder') {
    handle = hitTestCylinderUv(el, ['side', 'top', 'bottom'], px, py, grab)?.handle ?? null;
  } else {
    handle = hitTestMeshUv(el, px, py, ctx.store.project.texture.width, ctx.store.project.texture.height, grab);
  }
  if (!handle) return 'default';
  if (handle === 'move') return 'move';
  return (
    ({
      n: 'ns-resize',
      s: 'ns-resize',
      e: 'ew-resize',
      w: 'ew-resize',
      ne: 'nesw-resize',
      sw: 'nesw-resize',
      nw: 'nwse-resize',
      se: 'nwse-resize',
    } as Record<string, string>)[handle] ?? 'default'
  );
}

/**
 * After a face gets another texture, a 1-Face / 6-Face block follows what its faces now use (one texture on all six
 * reads as 1-Face, several as 6-Face) instead of keeping a stale mode. Custom UV stays as chosen.
 */
/** "Up, Down" on a lone cube, "Body (Up), Pipe" on a model with several parts; long lists end in "+N more". */
function describeSlotUses(ctx: StudioContext, slotId: string): string {
  const proj = ctx.store.project;
  const lone = proj.elements.length === 1;
  const names = textureSlotUses(proj, slotId).map((u) =>
    u.face ? (lone ? SPACEBOX_FACE_LABEL[u.face] : `${u.elementName} (${SPACEBOX_FACE_LABEL[u.face]})`) : u.elementName,
  );
  return names.length > 6 ? `${names.slice(0, 6).join(', ')} +${names.length - 6} more` : names.join(', ');
}

function deleteTextureSlot(ctx: StudioContext, id: string): void {
  const proj = ctx.store.project;
  const slot = proj.textures?.find((t) => t.id === id);
  if (!slot) return;
  const used = describeSlotUses(ctx, id);
  if (used || proj.textures!.length < 2) {
    ctx.cb.onStatus(used ? `${slot.name} is used by ${used}; give those faces another texture first` : 'A model needs at least one texture');
    return;
  }
  pushStudioUndo(ctx);
  removeTextureSlot(proj, id);
  selectTextureSlot(ctx, activeTextureSlotId(proj));
  emitStoreChange(ctx, 'paint');
  ctx.cb.onStatus(`Deleted ${slot.name}`);
}

function renameSlot(ctx: StudioContext, id: string, name: string): void {
  const proj = ctx.store.project;
  const slot = proj.textures?.find((t) => t.id === id);
  if (!slot || !name.trim() || name.trim() === slot.name) return;
  const before = slot.name;
  const next = renameTextureSlot(proj, id, name);
  if (next && next !== before) {
    // Undo needs the snapshot from before the rename.
    slot.name = before;
    pushStudioUndo(ctx);
    slot.name = next;
    emitStoreChange(ctx, 'paint');
    ctx.cb.onStatus(`Renamed ${before} to ${next}`);
  } else if (!next) {
    ctx.cb.onStatus('A texture needs a name');
  }
}

/** Drops a stored 1-Face / 6-Face mode after an edit that may have changed the layout, so the bar shows what the UVs are now. */
export function redetectCubeMapping(ctx: StudioContext): void {
  const meta = ctx.store.project.meta;
  if (meta.cubeMapping === 'single' || meta.cubeMapping === 'six_face') delete meta.cubeMapping;
  ctx.activeCrossSession = null;
  syncCubeMapBar(ctx);
}

export function bindUvAndTextureSlotEvents(ctx: StudioContext, host: ParentNode): void {
  qIn(host, '#st-uv-edit-bar').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b || b.disabled) return;
    if (b.dataset.uvface) {
      selectFace(ctx, b.dataset.uvface as StudioFaceName);
      return;
    }
    if (b.dataset.cylsurf) {
      ctx.selectedCylSurface = b.dataset.cylsurf as CylinderSurface;
      syncUvEditBar(ctx);
      renderCanvas2d(ctx);
      return;
    }
    const el = selectedElement(ctx);
    if (!el) return;
    const act = b.dataset.uvact;
    if (!act) return;
    const proj = ctx.store.project;
    pushStudioUndo(ctx);
    if (act === 'full') {
      if (el.kind === 'box' && ctx.selectedFace) {
        const slot = findTextureSlot(proj, el.faces[ctx.selectedFace].textureId);
        el.faces[ctx.selectedFace].uv = [0, 0, slot.width, slot.height];
      } else if (el.kind === 'cylinder') {
        const slot = findTextureSlot(proj, el.textureId);
        el.uv[ctx.selectedCylSurface] = [0, 0, slot.width, slot.height];
      } else if (el.kind === 'mesh') {
        const slot = findTextureSlot(proj, el.textureId);
        remapMeshUvToRect(el, cloneElement(el) as StudioMesh, [0, 0, slot.width, slot.height], slot.width, slot.height);
      }
    } else if (el.kind === 'box' && ctx.selectedFace) {
      if (act === 'rot') rotateFaceUv(el, ctx.selectedFace);
      else if (act === 'flipu') flipFaceUv(el, ctx.selectedFace, 'u');
      else if (act === 'flipv') flipFaceUv(el, ctx.selectedFace, 'v');
    }
    viewportOf(ctx).rebuildMesh();
    renderCanvas2d(ctx);
    syncUvEditBar(ctx);
    emitStoreChange(ctx, 'paint');
  });

  for (const id of ['#st-uv-x', '#st-uv-y', '#st-uv-w', '#st-uv-h']) {
    qIn<HTMLInputElement>(host, id).addEventListener('change', () => {
      const el = selectedElement(ctx);
      if (!el) return;
      const x = Number(qIn<HTMLInputElement>(host, '#st-uv-x').value) || 0;
      const y = Number(qIn<HTMLInputElement>(host, '#st-uv-y').value) || 0;
      const w = Math.max(1, Number(qIn<HTMLInputElement>(host, '#st-uv-w').value) || 1);
      const h = Math.max(1, Number(qIn<HTMLInputElement>(host, '#st-uv-h').value) || 1);
      pushStudioUndo(ctx);
      if (el.kind === 'box' && ctx.selectedFace) {
        el.faces[ctx.selectedFace].uv = [x, y, x + w, y + h];
      } else if (el.kind === 'cylinder') {
        el.uv[ctx.selectedCylSurface] = [x, y, x + w, y + h];
      } else if (el.kind === 'mesh') {
        const slot = findTextureSlot(ctx.store.project, el.textureId);
        remapMeshUvToRect(el, cloneElement(el) as StudioMesh, [x, y, x + w, y + h], slot.width, slot.height);
      }
      viewportOf(ctx).rebuildMesh();
      renderCanvas2d(ctx);
      syncUvEditBar(ctx);
      emitStoreChange(ctx, 'paint');
    });
  }

  qIn<HTMLSelectElement>(host, '#st-uv-mode').addEventListener('change', (e) => {
    const box = selectedBox(ctx);
    if (!box) return;
    const toBox = (e.target as HTMLSelectElement).value === 'box';
    if (toBox === (box.uvMode === 'box')) return;
    const proj = ctx.store.project;
    pushStudioUndo(ctx);
    if (toBox) {
      const w = proj.texture.width, h = proj.texture.height;
      applyBoxNetUnwrap(proj, box.id);
      if (w !== proj.texture.width || h !== proj.texture.height) viewportOf(ctx).syncTextures(true);
      blockThumbCache.invalidate(proj.meta.blockId);
      ctx.syncAll();
    } else {
      setBoxUvMode(box, 'face');
    }
    // A Box UV net is a custom layout: the 1-Face / 6-Face label must not stay on.
    redetectCubeMapping(ctx);
    viewportOf(ctx).rebuildMesh();
    renderCanvas2d(ctx);
    syncUvEditBar(ctx);
    emitStoreChange(ctx, 'paint');
  });

  qIn<HTMLInputElement>(host, '#st-uv-all').addEventListener('change', (e) => {
    ctx.showAllUvs = (e.target as HTMLInputElement).checked;
    renderCanvas2d(ctx);
  });
}

function addEmptySlot(ctx: StudioContext): void {
  const proj = ctx.store.project;
  pushStudioUndo(ctx);
  const n = (proj.textures?.length ?? 1) + 1;
  const size = proj.texture.width;
  const added = addTextureSlot(proj, `texture_${n}.png`, size, proj.texture.height);
  selectTextureSlot(ctx, activeTextureSlotId(proj));
  emitStoreChange(ctx, 'paint');
  ctx.cb.onStatus(`Added ${added.name} (${added.width}x${added.height}); use "Use for face" to assign it`);
}

async function importPngSlot(ctx: StudioContext, f: File): Promise<void> {
  try {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const info = decodePng(bytes);
    const proj = ctx.store.project;
    pushStudioUndo(ctx);
    const added = addTextureSlot(proj, f.name, info.width, info.height, decodePngToRgba(bytes, info.width, info.height));
    selectTextureSlot(ctx, activeTextureSlotId(proj));
    emitStoreChange(ctx, 'paint');
    ctx.cb.onStatus(`Imported ${f.name} (${info.width}x${info.height}) as ${added.name === f.name ? 'a texture' : added.name}`);
  } catch (err) {
    ctx.cb.onError(err instanceof Error ? err.message : String(err));
  }
}

/** The active texture onto the selected face (or cylinder surface, or mesh). */
function assignSlotToFace(ctx: StudioContext): void {
  const proj = ctx.store.project;
  const el = selectedElement(ctx);
  if (!el || !proj.textures?.length) return;
  if (el.kind === 'box' && !ctx.selectedFace) {
    ctx.cb.onStatus('Pick a face first (the face buttons, or click a face on the cross)');
    return;
  }
  const slot = proj.texture as StudioTextureSlot;
  pushStudioUndo(ctx);
  if (el.kind === 'box' && ctx.selectedFace) {
    const face = el.faces[ctx.selectedFace];
    face.textureId = slot.id;
    face.uv = [0, 0, slot.width, slot.height];
    delete face.repeat;
    ctx.cb.onStatus(`${SPACEBOX_FACE_SHORT[ctx.selectedFace]} face now uses ${slot.name}`);
    redetectCubeMapping(ctx);
  } else if (el.kind === 'cylinder') {
    el.textureId = slot.id;
    el.uv[ctx.selectedCylSurface] = [0, 0, slot.width, slot.height];
    ctx.cb.onStatus(`Cylinder ${ctx.selectedCylSurface} now uses ${slot.name}`);
  } else if (el.kind === 'mesh') {
    el.textureId = slot.id;
    ctx.cb.onStatus(`Mesh "${el.name}" now uses ${slot.name}`);
  }
  viewportOf(ctx).rebuildMesh();
  renderCanvas2d(ctx);
  syncUvEditBar(ctx);
  emitStoreChange(ctx, 'paint');
}

/** The active texture onto every surface of the selected part. */
function assignSlotToPart(ctx: StudioContext): void {
  const proj = ctx.store.project;
  const el = selectedElement(ctx);
  if (!el || !proj.textures?.length) return;
  const slot = proj.texture as StudioTextureSlot;
  pushStudioUndo(ctx);
  if (el.kind === 'box') {
    for (const f of UV_FACES) {
      el.faces[f].textureId = slot.id;
      el.faces[f].uv = [0, 0, slot.width, slot.height];
      delete el.faces[f].repeat;
    }
  } else if (el.kind === 'cylinder') {
    el.textureId = slot.id;
    el.uv.side = [0, 0, slot.width, slot.height];
    el.uv.top = [0, 0, slot.width, slot.height];
    el.uv.bottom = [0, 0, slot.width, slot.height];
  } else {
    el.textureId = slot.id;
  }
  if (el.kind === 'box') redetectCubeMapping(ctx);
  viewportOf(ctx).rebuildMesh();
  renderCanvas2d(ctx);
  syncUvEditBar(ctx);
  emitStoreChange(ctx, 'paint');
  ctx.cb.onStatus(`All surfaces of "${el.name}" now use ${slot.name}`);
}
