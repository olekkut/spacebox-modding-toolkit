// Parts Outliner wiring (the window itself is panels/outliner-panel.ts) and part add/duplicate/delete/Auto-UV,
// 3D Element Transform Inspector, and 3-column Splitter setup for ModelStudioPanel.

import {
  activeTextureSlotId,
  allocateElementUv,
  autoUnwrapProject,
  bakeElementRotation,
  createBoxElement,
  createCylinderElement,
  duplicateElement,
  elementUvRects,
  getElementBounds,
  getElementWorldCenter,
  mirrorElementAxis,
  setElementPivot,
  setElementPosition,
  setElementSize,
  ROTATION_SNAP_DEG,
  gridStepLabel,
  snapBoundsToGrid,
  translateElementBy,
  referenceDensity,
  type AxisName,
  type StudioElement,
  type StudioTextureSlot,
  type V3,
} from '../../core/model-studio';
import { escapeHtml } from '../../core/syntax-highlight';
import type { PanelDef } from '../workspace/panel';
import { createOutlinerPanel, type OutlinerView } from './panels/outliner-panel';
import { loadGraphicsPrefs } from '../components/graphics-prefs';
import { Splitter, attachNumericScrubbing } from '../components/splitter';
import { renderCanvas2d, slotThumbUrl } from './canvas-2d-renderer';
import {
  emitStoreChange,
  pushStudioUndo,
  q,
  selectedElement,
  type StudioContext,
} from './studio-state-and-shell';
import { loadSizeAnchor, saveSizeAnchor, setElementSizeAnchored, type SizeAnchor } from './size-anchor';
import { isStickToSurface, setPendingPlacement } from './surface-placement';
import { texelDensityWarning } from './texel-density';
import { redetectCubeMapping, selectTextureSlot } from './uv-editor-2d';
import { allocateGpuTextures, rebuildMeshOnly, resizeViewport, syncTransformGizmo } from './viewport-3d';

export function deleteSelectedPart(ctx: StudioContext): void {
  const proj = ctx.store.project;
  const sel = selectedElement(ctx);
  if (!sel) return;
  if (sel.locked) {
    ctx.cb.onStatus(`"${sel.name}" is locked: unlock it in the outliner to delete it`);
    return;
  }
  if (proj.elements.length <= 1) {
    ctx.cb.onStatus('A block needs at least one part: add another part before deleting this one');
    return;
  }
  pushStudioUndo(ctx);
  proj.elements = proj.elements.filter((e) => e.id !== sel.id);
  ctx.store.selectedPartId = proj.elements[0]?.id ?? null;
  ctx.syncAll();
  ctx.cb.onStatus(`Deleted "${sel.name}" (Ctrl+Z to undo)`);
}

export function duplicateSelected(ctx: StudioContext): void {
  const sel = selectedElement(ctx);
  if (!sel) return;
  const proj = ctx.store.project;
  pushStudioUndo(ctx);
  const copy = duplicateElement(sel);
  proj.elements.push(copy);
  ctx.store.selectedPartId = copy.id;
  allocateElementUv(proj, copy);
  allocateGpuTextures(ctx);
  ctx.syncAll();
  ctx.cb.onStatus(`Duplicated "${sel.name}"`);
}

/** Redraws the Parts Outliner window (a module panel, see panels/outliner-panel.ts) when it is mounted. */
export function renderOutliner(ctx: StudioContext): void {
  ctx.outlinerPanel?.onShow?.();
}

/** What the Parts Outliner shows, read from the open block. */
export function outlinerView(ctx: StudioContext): OutlinerView {
  const p = ctx.store.project;
  const slots: StudioTextureSlot[] = p.textures?.length
    ? p.textures
    : [{ ...(p.texture as StudioTextureSlot), id: '', name: `${p.meta.texName || p.meta.blockId}.png` }];
  return {
    blockName: p.meta.name || p.meta.blockId,
    blockId: p.meta.blockId,
    slots: slots.map((sl) => ({ id: sl.id, name: sl.name, width: sl.width, height: sl.height, thumb: slotThumbUrl(ctx, sl) })),
    activeSlot: activeTextureSlotId(p),
    parts: p.elements.map((el) => ({ id: el.id, name: el.name, kind: el.kind, visible: el.visible !== false, locked: Boolean(el.locked) })),
    selectedPartId: ctx.store.selectedPartId,
    originOn: ctx.originHelpers[0]?.visible !== false,
  };
}

function partById(ctx: StudioContext, id: string): StudioElement | undefined {
  return ctx.store.project.elements.find((x) => x.id === id);
}

/** The Parts Outliner window bound to this studio. */
export function createStudioOutlinerPanel(ctx: StudioContext): PanelDef {
  return createOutlinerPanel({
    view: () => outlinerView(ctx),
    selectPart: (id) => {
      ctx.store.selectedPartId = id;
      renderElementProps(ctx);
      rebuildMeshOnly(ctx);
      syncTransformGizmo(ctx);
      renderCanvas2d(ctx);
    },
    selectSlot: (id) => selectTextureSlot(ctx, id),
    openBlockProps: () => ctx.root.querySelector<HTMLButtonElement>('#st-rtabs button[data-rtab="block"]')?.click(),
    toggleOrigin: () => {
      const on = !(ctx.originHelpers[0]?.visible !== false);
      for (const h of ctx.originHelpers) h.visible = on;
    },
    togglePartVisible: (id) => {
      const el = partById(ctx, id);
      if (!el) return;
      pushStudioUndo(ctx);
      el.visible = el.visible === false;
      ctx.syncAll();
    },
    togglePartLock: (id) => {
      const el = partById(ctx, id);
      if (!el) return;
      pushStudioUndo(ctx);
      el.locked = !el.locked;
      renderElementProps(ctx);
      syncTransformGizmo(ctx);
      ctx.cb.onStatus(`${el.name} ${el.locked ? 'locked' : 'unlocked'}`);
    },
    renamePart: (id, name) => {
      const el = partById(ctx, id);
      if (!el) return;
      pushStudioUndo(ctx);
      el.name = name;
      ctx.syncAll();
    },
    addBox: () => addBoxPart(ctx),
    addCylinder: () => addCylinderPart(ctx),
    duplicate: () => duplicateSelected(ctx),
    remove: () => deleteSelectedPart(ctx),
    autoUv: () => autoUvParts(ctx),
  });
}

/** Remembered across parts and sessions; centre keeps the old behaviour. */
let sizeAnchor: SizeAnchor = loadSizeAnchor();

export function renderElementProps(ctx: StudioContext): void {
  const host = q(ctx, '#st-el-props');
  const el = selectedElement(ctx);
  if (!el) {
    host.innerHTML = '<div class="muted">Click any part in the 3D view or Outliner.</div>';
    return;
  }

  const bounds = getElementBounds(el);
  const toUi = (v: number) => (ctx.unitMode === 'px' ? Number((v * 16).toFixed(2)) : Number(v.toFixed(4)));
  // Typed values are kept as typed; the spinner and label scrubbing step by the grid step while snap is on.
  const fromUi = (v: number) => Number((ctx.unitMode === 'px' ? v / 16 : v).toFixed(4));
  const stepBlocks = ctx.snapGrid ? 1 / ctx.gridSteps : 1 / 64;
  const step = String(ctx.unitMode === 'px' ? stepBlocks * 16 : stepBlocks);
  const rotStep = ctx.snapGrid ? String(ROTATION_SNAP_DEG) : '1';
  const gridName = `${gridStepLabel(ctx.gridSteps)} block`;

  const axisGroup = (group: string, vals: readonly [number, number, number], st: string, isDeg = false) => {
    const f = (n: number) => (isDeg ? Math.round(n * 10) / 10 : toUi(n));
    return `<div class="st-trow">
      <label class="st-axis ax"><span>X</span><input type="number" step="${st}" data-grp="${group}" data-a="0" value="${f(vals[0])}" /></label>
      <label class="st-axis ay"><span>Y</span><input type="number" step="${st}" data-grp="${group}" data-a="1" value="${f(vals[1])}" /></label>
      <label class="st-axis az"><span>Z</span><input type="number" step="${st}" data-grp="${group}" data-a="2" value="${f(vals[2])}" /></label>
    </div>`;
  };

  let extraHtml = '';
  if (el.kind === 'cylinder') {
    extraHtml = `
      <div class="st-tgroup">
        <div class="st-thead"><b>Cylinder Geometry</b></div>
        <div class="st-triple">
          <label>R Top <input type="number" step="${step}" min="0" data-scalar="radiusTop" value="${toUi(el.radiusTop)}" /></label>
          <label>R Bot <input type="number" step="${step}" min="0" data-scalar="radiusBottom" value="${toUi(el.radiusBottom)}" /></label>
          <label>Segs <input type="number" step="1" min="6" max="64" data-raw="segments" value="${el.segments}" /></label>
        </div>
        <div class="st-triple">
          <label>Axis <select id="st-cyl-axis">
            <option value="x" ${el.axis === 'x' ? 'selected' : ''}>X</option>
            <option value="y" ${el.axis === 'y' ? 'selected' : ''}>Y</option>
            <option value="z" ${el.axis === 'z' ? 'selected' : ''}>Z</option>
          </select></label>
        </div>
      </div>`;
  } else if (el.kind === 'mesh') {
    const islands = elementUvRects({ ...ctx.store.project, uvRegions: undefined, elements: [el] }).length;
    extraHtml = `<div class="muted" style="font-size:11px;margin-top:6px">Mesh assembly: ${Math.floor(el.indices.length / 3)} tris, ${islands} UV island${islands === 1 ? '' : 's'}</div>`;
  }

  const densityWarn = texelDensityWarning(el, referenceDensity(ctx.store.project.elements));
  if (densityWarn) {
    extraHtml += `<div class="st-density-warn" role="note" title="Faces whose pixels per block differ from the rest of the model look sharper or blurrier in game. Resize the UV rectangle or the part to match.">Texel density: ${escapeHtml(densityWarn)}</div>`;
  }

  host.innerHTML = `
    <label class="f">Part Name <input id="st-el-name" type="text" value="${escapeHtml(el.name)}" /></label>
    <div class="st-tgroup">
      <div class="st-thead"><b>Position</b>
        <span class="st-tacts">
          <button type="button" data-qact="center-xz" title="Center part horizontally on X=0, Z=0">Center XZ</button>
          <button type="button" data-qact="floor-y" title="Rest bottom of part cleanly on block floor (Y = -8px)">Floor</button>
        </span>
      </div>
      ${axisGroup('pos', bounds.center, step)}
    </div>
    <div class="st-tgroup">
      <div class="st-thead"><b>Size</b>
        <span class="st-tacts">
          <select id="st-size-anchor" title="Typed sizes grow from the centre, or keep the min or max edge fixed" aria-label="Size edits keep">
            ${(['center', 'min', 'max'] as const).map((a) => `<option value="${a}"${a === sizeAnchor ? ' selected' : ''}>${a === 'min' ? 'Min' : a === 'max' ? 'Max' : 'Centre'}</option>`).join('')}
          </select>
          <button type="button" data-qact="snap-px" title="Move every edge of the part onto the ${gridName} grid">To Grid</button>
        </span>
      </div>
      ${axisGroup('size', bounds.size, step)}
    </div>
    <div class="st-tgroup">
      <div class="st-thead"><b>Pivot Point</b>
        <span class="st-tacts">
          <button type="button" data-qact="piv-center" title="Move pivot to part center">Center</button>
          <button type="button" data-qact="piv-origin" title="Move pivot to block origin (0,0,0)">Origin</button>
        </span>
      </div>
      ${axisGroup('pivot', el.pivot, step)}
    </div>
    <div class="st-tgroup">
      <div class="st-thead"><b>Rotation (°)</b>
        <span class="st-tacts">
          <button type="button" data-qact="rot-90y" title="Rotate +90° around Y">+90°Y</button>
          <button type="button" data-qact="rot-zero" title="Reset rotation to 0°">Zero</button>
          <button type="button" data-qact="rot-bake" title="Bake rotation into coordinates and zero angle">Bake</button>
        </span>
      </div>
      ${axisGroup('rot', el.rotation, rotStep, true)}
    </div>
    <div class="st-qstrip">
      <button type="button" data-qact="mirror-x">Mirror X</button>
      <button type="button" data-qact="mirror-y">Mirror Y</button>
      <button type="button" data-qact="mirror-z">Mirror Z</button>
    </div>
    ${extraHtml}
  `;

  let pushedOnFocus = false;
  const ensureUndo = () => {
    if (!pushedOnFocus) {
      pushStudioUndo(ctx);
      pushedOnFocus = true;
    }
  };

  host.querySelector<HTMLSelectElement>('#st-size-anchor')?.addEventListener('change', (e) => {
    sizeAnchor = (e.target as HTMLSelectElement).value as SizeAnchor;
    saveSizeAnchor(sizeAnchor);
  });

  // Each visit to the name field is one undo step, like the number fields.
  host.querySelector('#st-el-name')?.addEventListener('focus', () => { pushedOnFocus = false; });
  host.querySelector('#st-el-name')?.addEventListener('input', (e) => {
    ensureUndo();
    el.name = (e.target as HTMLInputElement).value;
    renderOutliner(ctx);
  });

  host.querySelectorAll<HTMLInputElement>('input[data-grp]').forEach((inp) => {
    inp.addEventListener('focus', () => { pushedOnFocus = false; });
    inp.addEventListener('input', () => {
      ensureUndo();
      const grp = inp.dataset.grp!;
      const a = Number(inp.dataset.a!);
      const raw = Number(inp.value);
      if (!Number.isFinite(raw)) return;

      if (grp === 'pos') {
        const cur = getElementBounds(el).center;
        cur[a] = fromUi(raw);
        setElementPosition(el, cur);
      } else if (grp === 'size') {
        setElementSizeAnchored(el, a as 0 | 1 | 2, Math.max(1 / 64, Math.abs(fromUi(raw))), sizeAnchor);
        // An edge-anchored edit moves the centre; keep the Position field in step while typing.
        const posIn = host.querySelector<HTMLInputElement>(`input[data-grp="pos"][data-a="${a}"]`);
        if (posIn) posIn.value = String(toUi(getElementBounds(el).center[a]!));
      } else if (grp === 'pivot') {
        const piv: V3 = [...el.pivot] as V3;
        piv[a] = fromUi(raw);
        setElementPivot(el, piv, true);
      } else if (grp === 'rot') {
        el.rotation[a] = raw;
      }
      rebuildMeshOnly(ctx);
      syncTransformGizmo(ctx);
      renderCanvas2d(ctx);
    });
  });

  host.querySelectorAll<HTMLInputElement>('input[data-scalar]').forEach((inp) => {
    inp.addEventListener('focus', () => { pushedOnFocus = false; });
    inp.addEventListener('input', () => {
      if (el.kind !== 'cylinder') return;
      ensureUndo();
      const prop = inp.dataset.scalar as 'radiusTop' | 'radiusBottom';
      el[prop] = Math.max(0, fromUi(Number(inp.value) || 0));
      rebuildMeshOnly(ctx);
      // Update the Position and Size fields in place: re-rendering the inspector here would replace the field being
      // typed in and drop focus after the first keystroke.
      const b = getElementBounds(el);
      for (const [grp, vals] of [['pos', b.center], ['size', b.size]] as const) {
        host.querySelectorAll<HTMLInputElement>(`input[data-grp="${grp}"]`).forEach((f) => {
          f.value = String(toUi(vals[Number(f.dataset.a)]!));
        });
      }
      syncTransformGizmo(ctx);
      renderCanvas2d(ctx);
    });
  });
  host.querySelector<HTMLInputElement>('input[data-raw="segments"]')?.addEventListener('input', (e) => {
    if (el.kind !== 'cylinder') return;
    ensureUndo();
    el.segments = Math.max(6, Math.min(64, Math.round(Number((e.target as HTMLInputElement).value) || 12)));
    rebuildMeshOnly(ctx);
    renderCanvas2d(ctx);
  });
  host.querySelector('#st-cyl-axis')?.addEventListener('change', (e) => {
    if (el.kind !== 'cylinder') return;
    pushStudioUndo(ctx);
    el.axis = (e.target as HTMLSelectElement).value as AxisName;
    rebuildMeshOnly(ctx);
    syncTransformGizmo(ctx);
    renderElementProps(ctx);
  });

  host.querySelectorAll<HTMLButtonElement>('button[data-qact]').forEach((btn) => {
    btn.addEventListener('click', () => {
      pushStudioUndo(ctx);
      const act = btn.dataset.qact!;
      const b = getElementBounds(el);
      if (act === 'center-xz') setElementPosition(el, [0, b.center[1], 0]);
      else if (act === 'floor-y') translateElementBy(el, [0, -0.5 - b.min[1], 0]);
      else if (act === 'snap-px') {
        const g = snapBoundsToGrid(b.min, b.max, ctx.gridSteps);
        setElementSize(el, [g.max[0] - g.min[0], g.max[1] - g.min[1], g.max[2] - g.min[2]]);
        setElementPosition(el, [(g.min[0] + g.max[0]) / 2, (g.min[1] + g.max[1]) / 2, (g.min[2] + g.max[2]) / 2]);
      } else if (act === 'piv-center') setElementPivot(el, getElementWorldCenter(el), true);
      else if (act === 'piv-origin') setElementPivot(el, [0, 0, 0], true);
      else if (act === 'rot-90y') el.rotation[1] = (el.rotation[1] + 90) % 360;
      else if (act === 'rot-zero') el.rotation = [0, 0, 0];
      else if (act === 'rot-bake') bakeElementRotation(el);
      else if (act === 'mirror-x' || act === 'mirror-y' || act === 'mirror-z') {
        mirrorElementAxis(el, act.slice(-1) as AxisName);
      }
      ctx.syncAll();
      emitStoreChange(ctx, 'paint');
    });
  });

  attachNumericScrubbing(host);
  if (el.locked) {
    host.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('input, button, select').forEach((c) => {
      c.disabled = true;
    });
    host.insertAdjacentHTML('afterbegin', '<div class="muted ol-locked-note">Locked: unlock the part in the outliner to edit it.</div>');
  }
}

export function attachSplitters(ctx: StudioContext): void {
  const main = ctx.root.querySelector<HTMLElement>('.st-main');
  if (!main) return;
  const cols = main.querySelectorAll<HTMLElement>('.st-col');
  const col1 = cols[0];
  const col2 = cols[1];
  const col4 = cols[2];

  if (col1 && !col1.querySelector('.ui-splitter[data-splitter-id="studio-col1"]')) {
    new Splitter({
      id: 'studio-col1',
      container: main,
      targetPanel: col1,
      cssVar: '--st-col1-w',
      defaultPx: 200,
      minPx: 140,
      maxPx: 380,
      direction: 'left',
      onResize: () => resizeViewport(ctx),
    });
  }
  if (col2 && !col2.querySelector('.ui-splitter[data-splitter-id="studio-col2"]')) {
    new Splitter({
      id: 'studio-col2',
      container: main,
      targetPanel: col2,
      cssVar: '--st-col2-w',
      defaultPx: Math.max(260, Math.round(((main.clientWidth || 1600) - 200 - 304) / 2)),
      minPx: 180,
      maxPx: 1400,
      direction: 'left',
      onResize: () => resizeViewport(ctx),
    });
  }
  if (col4 && !col4.querySelector('.ui-splitter[data-splitter-id="studio-col4"]')) {
    new Splitter({
      id: 'studio-col4',
      container: main,
      targetPanel: col4,
      cssVar: '--st-col4-w',
      defaultPx: 304,
      minPx: 190,
      maxPx: 500,
      direction: 'right',
      onResize: () => resizeViewport(ctx),
    });
  }
}

/** With "Stick to surface" on in Edit mode, the new part waits for a click on another part's face. */
function armSurfacePlacement(ctx: StudioContext, el: StudioElement): void {
  const others = ctx.store.project.elements.some((x) => x.id !== el.id && x.visible !== false);
  if (!isStickToSurface() || ctx.editMode !== 'edit' || !others) return;
  setPendingPlacement(ctx, el.id);
  ctx.cb.onStatus(`Click a face to place "${el.name}" on it (Esc keeps it here)`);
}

export function addBoxPart(ctx: StudioContext): void {
  const proj = ctx.store.project;
  pushStudioUndo(ctx);
  const b = createBoxElement({ name: `Cube ${proj.elements.length + 1}` });
  proj.elements.push(b);
  ctx.store.selectedPartId = b.id;
  allocateElementUv(proj, b);
  allocateGpuTextures(ctx);
  ctx.syncAll();
  armSurfacePlacement(ctx, b);
}

export function addCylinderPart(ctx: StudioContext): void {
  const proj = ctx.store.project;
  pushStudioUndo(ctx);
  const c = createCylinderElement({
    name: `Cylinder ${proj.elements.length + 1}`,
    segments: loadGraphicsPrefs().cylinderSegments,
  });
  proj.elements.push(c);
  ctx.store.selectedPartId = c.id;
  allocateElementUv(proj, c);
  allocateGpuTextures(ctx);
  ctx.syncAll();
  armSurfacePlacement(ctx, c);
}

/** Gives every part its own UV island and keeps its current look. */
export function autoUvParts(ctx: StudioContext): void {
  pushStudioUndo(ctx);
  autoUnwrapProject(ctx.store.project, { preservePixels: true });
  redetectCubeMapping(ctx);
  allocateGpuTextures(ctx);
  ctx.syncAll();
  emitStoreChange(ctx, 'paint');
  ctx.cb.onStatus('Auto-unwrapped: each part has its own UV island, pixels preserved');
}

/** Pixels / block units switch on the Transform window. */
export function bindTransformUnits(ctx: StudioContext): void {
  q(ctx, '#st-units').addEventListener('change', (e) => {
    ctx.unitMode = (e.target as HTMLSelectElement).value as 'px' | 'block';
    renderElementProps(ctx);
  });
}
