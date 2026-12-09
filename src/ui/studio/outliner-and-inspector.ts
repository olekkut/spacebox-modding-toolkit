// Parts Outliner wiring (the window itself is panels/outliner-panel.ts) and part add/duplicate/delete/Auto-UV,
// Transform window wiring (panels/transform-panel.ts), and the 3-column splitter setup for ModelStudioPanel.

import {
  activeTextureSlotId,
  allocateElementUv,
  autoUnwrapProject,
  createBoxElement,
  createCylinderElement,
  duplicateElement,
  type StudioElement,
  type StudioTextureSlot,
} from '../../core/model-studio';
import type { PanelDef } from '../workspace/panel';
import { createOutlinerPanel, type OutlinerView } from './panels/outliner-panel';
import { createTransformPanel } from './panels/transform-panel';
import { applyPartAction, type PartAction } from './part-actions';
import { loadGraphicsPrefs } from '../components/graphics-prefs';
import { Splitter } from '../components/splitter';
import { slotThumbUrl } from './canvas-2d-renderer';
import {
  emitStoreChange,
  pushStudioUndo,
  selectedElement,
  type StudioContext,
} from './studio-state-and-shell';
import { isStickToSurface, setPendingPlacement } from './surface-placement';
import { redetectCubeMapping, selectTextureSlot } from './uv-editor-2d';

import { texCanvasOf } from './services/texture-canvas-service';
import { viewportOf } from './services/viewport-service';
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
  viewportOf(ctx).syncTextures(true);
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
      viewportOf(ctx).rebuildMesh();
      viewportOf(ctx).syncSelection();
      texCanvasOf(ctx).render();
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
      viewportOf(ctx).syncSelection();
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

/** Redraws the Transform window (a module panel, see panels/transform-panel.ts) when it is mounted. */
export function renderElementProps(ctx: StudioContext): void {
  ctx.transformPanel?.onShow?.();
}

/** The Transform window bound to this studio. */
export function createStudioTransformPanel(ctx: StudioContext): PanelDef {
  return createTransformPanel({
    part: () => selectedElement(ctx) ?? null,
    project: () => ctx.store.project,
    grid: () => ({ steps: ctx.gridSteps, snap: ctx.snapGrid }),
    undoPoint: () => pushStudioUndo(ctx),
    live: () => {
      viewportOf(ctx).rebuildMesh();
      viewportOf(ctx).syncSelection();
      texCanvasOf(ctx).render();
    },
    commit: () => {
      ctx.syncAll();
      emitStoreChange(ctx, 'paint');
    },
    renamed: () => renderOutliner(ctx),
  });
}

/** A Transform quick action on the selected part (ribbon commands use these too). */
export function runPartAction(ctx: StudioContext, act: PartAction): void {
  const el = selectedElement(ctx);
  if (!el || el.locked) return;
  pushStudioUndo(ctx);
  applyPartAction(el, act, ctx.gridSteps);
  ctx.syncAll();
  emitStoreChange(ctx, 'paint');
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
      onResize: () => viewportOf(ctx).resize(),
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
      onResize: () => viewportOf(ctx).resize(),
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
      onResize: () => viewportOf(ctx).resize(),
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
  viewportOf(ctx).syncTextures(true);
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
  viewportOf(ctx).syncTextures(true);
  ctx.syncAll();
  armSurfacePlacement(ctx, c);
}

/** Gives every part its own UV island and keeps its current look. */
export function autoUvParts(ctx: StudioContext): void {
  pushStudioUndo(ctx);
  autoUnwrapProject(ctx.store.project, { preservePixels: true });
  redetectCubeMapping(ctx);
  viewportOf(ctx).syncTextures(true);
  ctx.syncAll();
  emitStoreChange(ctx, 'paint');
  ctx.cb.onStatus('Auto-unwrapped: each part has its own UV island, pixels preserved');
}
