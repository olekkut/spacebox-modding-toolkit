// Intuitive Clean-Room Blockbench + Spacebox 3D Model & Texture Studio UI.
// Barrel & lifecycle coordinator over cohesive modules in src/ui/studio/*.

import * as THREE from 'three';
import { cubeCrossTexelAt, getElementBounds, type TextureLayer } from '../core/model-studio';
import { isEditableTarget, resolveStudioKeyAction } from '../studio/keymap';
import { blockThumbCache } from './block-thumb-renderer';
import { attachCollapsibleBoxes, attachNumericScrubbing } from './components/splitter';
import { StudioStore } from './studio-store';
import { bindBlockExplorerAndIo, createStudioBlockPropsPanel, createStudioBlocksPanel, renderBlockList, renderMeta } from './studio/block-explorer-and-io';
import {
  captureCompareSnap, ensureCompareSnap, faceAtTexturePx, getCanvasTexDims, getCurrentPaletteRgba,
  renderCanvas2d, renderMini3dCanvas, syncCubeMapBar,
} from './studio/canvas-2d-renderer';
import {
  attachSplitters, createStudioOutlinerPanel, createStudioTransformPanel, deleteSelectedPart,
  duplicateSelected, renderElementProps, renderOutliner,
} from './studio/outliner-and-inspector';
import {
  bindPixelPainterAndCanvasEvents, paintAt3dEvent, setActiveLayer,
  setViewLayout,
} from './studio/pixel-painter';
import {
  createStudioContext, emitStoreChange, hasBlockingModalOpen, pushStudioUndo,
  q, refreshActiveBlockThumb, renderStudioShell, selectedElement,
  syncLayerButtons, updateUndoButtons, type StudioCallbacks, type StudioContext,
} from './studio/studio-state-and-shell';
import { bindUvAndTextureSlotEvents, createStudioTexturesPanel, renderTextureList, syncUvEditBar, uvPointerUp } from './studio/uv-editor-2d';
import {
  allocateGpuTextures, clearStudioRenderFlag, disposeThreeViewport, initThreeViewport, raycastFloor, raycastMain,
  rebuildMeshOnly, refreshDoorGizmo, requestStudioRender, resizeViewport, shouldStudioRenderFrame,
  syncGpuTextures, syncHoverFaceOverlay, syncSelectedFaceOverlay, syncTransformGizmo, update3dHoverCursor, updateDoorTest,
} from './studio/viewport-3d';
import { formatTexelPoint } from './studio/texel-readout';
import { canvasBackgroundColor } from '../core/preferences';
import { appCommands } from './commands/registry';
import { createStudioCommands } from './studio/studio-commands';
import { StudioLayoutController } from './studio/studio-layout';
import { mountModeLine } from './studio/panels/mode-line';
import { mountCommandToolbar, type CommandToolbar } from './commands/command-toolbar';
import { createTextureCanvasService } from './studio/services/texture-canvas-service';
import { createViewportService } from './studio/services/viewport-service';
import { textureToolbarFor } from './studio/studio-toolbars';
import { iconSvg, type StudioIconName } from './components/icons';
import { gridStepLabel } from '../core/studio/grid-snap';
import type { PanelInstance } from './workspace/panel';
import { PRESET_COLORS } from './components/color-picker';
import { mountPanel, type PanelDef } from './workspace/panel';
import { createPalettePanel } from './studio/panels/palette-panel';
import { createHistoryPanel } from './studio/panels/history-panel';
import { setActiveColor } from './studio/pixel-painter';

/** The canvas background set by Preferences > Appearance (`--canvas-bg` on the root element), grey by default. */
function canvasBgFromDocument(): string {
  const v = typeof document !== 'undefined' ? document.documentElement?.style?.getPropertyValue?.('--canvas-bg') : '';
  return (v && v.trim()) || canvasBackgroundColor('grey');
}
import {
  applyModalDeltaToSelected, applyOrbitKeymap, bindViewportToolbarAndGizmos,
  cancelModalTransform, cancelPendingPlacement, confirmModalTransform, frameSelectedPart, frameWholeModel, pickAt3dEvent, placePendingAt3dEvent,
  setBlenderCameraView, setEditMode, setSnapInvert, startModalTransform,
  updateModalGuidesAndHud,
} from './studio/viewport-gizmos';

export type { StudioCallbacks } from './studio/studio-state-and-shell';

/** Block last framed per studio, so opening another block frames it once (undo and edits never move the camera). */
const lastFramedBlock = new WeakMap<StudioContext, string>();

function syncStudioAll(ctx: StudioContext): void {
  renderBlockList(ctx);
  renderOutliner(ctx);
  renderElementProps(ctx);
  renderMeta(ctx);
  rebuildMeshOnly(ctx);
  const blockKey = `${ctx.store.activeBlockIndex}:${ctx.store.project.meta.blockId}`;
  if (ctx.renderer && ctx.orbit && lastFramedBlock.get(ctx) !== blockKey) {
    lastFramedBlock.set(ctx, blockKey);
    frameWholeModel(ctx);
  }
  syncTransformGizmo(ctx);
  syncGpuTextures(ctx);
  syncCubeMapBar(ctx);
  ctx.colorPicker?.setCurrentTexture(getCurrentPaletteRgba(ctx));
  renderCanvas2d(ctx);
  renderMini3dCanvas(ctx);
  updateUndoButtons(ctx);
  refreshDoorGizmo(ctx);
  renderTextureList(ctx);
  syncUvEditBar(ctx);
}

export class ModelStudioPanel {
  private readonly ctx: StudioContext;
  private hoverRafId = 0;
  /** Canvas background colour the 3D scene was last drawn with. */
  private shownBg = '';
  /** Removes this workspace's commands from `appCommands`. */
  private unregisterCommands: (() => void) | null = null;
  /** Centre split and folded side columns (studio-layout.ts). */
  private layout: StudioLayoutController | null = null;
  /** Status line under the two canvases (studio/panels/mode-line.ts). */
  private modeLine: PanelInstance | null = null;
  private texToolbar: CommandToolbar | null = null;
  private detachTexCanvas: (() => void) | null = null;
  /** Shared-state listeners added on mount; removed on destroy. */
  private stateOffs: Array<() => void> = [];
  private hoverRafQueued = false;
  private pendingHoverEvent: PointerEvent | null = null;

  constructor(root: HTMLElement, store: StudioStore, cb: StudioCallbacks) {
    this.ctx = createStudioContext(root, store, cb);
    this.ctx.syncAll = () => syncStudioAll(this.ctx);
    this.ctx.texCanvas = createTextureCanvasService(this.ctx);
    this.ctx.viewportSvc = createViewportService(this.ctx);
  }

  private cancelHoverRaf(): void {
    if (this.hoverRafId) {
      cancelAnimationFrame(this.hoverRafId);
      this.hoverRafId = 0;
    }
    this.hoverRafQueued = false;
    this.pendingHoverEvent = null;
  }

  /** Applies the canvas background setting to the 3D scene; `redraw` asks for a frame when it changed. */
  private syncCanvasBg(redraw: boolean): void {
    const bg = canvasBgFromDocument();
    if (bg === this.shownBg) return;
    this.shownBg = bg;
    (this.ctx.scene.background as THREE.Color | null)?.set?.(bg);
    if (redraw) requestStudioRender(this.ctx);
  }

  private startRenderLoop(): void {
    const ctx = this.ctx;
    if (ctx.raf || !ctx.active || ctx.disposed || !ctx.mounted) return;
    const tick = () => {
      ctx.raf = 0;
      if (!ctx.active || ctx.disposed) return;
      // Follow the canvas background setting (Preferences > Appearance) without a reload.
      this.syncCanvasBg(true);
      const doorMovingBefore = Boolean(ctx.doorVec) && Math.abs(ctx.doorProgress - ctx.doorTarget) > 1e-4;
      updateDoorTest(ctx);
      if (ctx.autoRotate) ctx.orbit.update();
      if (shouldStudioRenderFrame(ctx) || doorMovingBefore) {
        ctx.renderer.render(ctx.scene, ctx.camera);
        clearStudioRenderFlag(ctx);
      }
      if (ctx.active && !ctx.disposed) {
        ctx.raf = requestAnimationFrame(tick);
      }
    };
    ctx.raf = requestAnimationFrame(tick);
  }

  setActive(visible: boolean): void {
    const ctx = this.ctx;
    if (ctx.disposed) return;
    ctx.active = visible;
    if (!visible) {
      if (ctx.raf) {
        cancelAnimationFrame(ctx.raf);
        ctx.raf = 0;
      }
      this.cancelHoverRaf();
      if (ctx.modalTransform.active) cancelModalTransform(ctx);
      return;
    }
    if (!ctx.mounted) {
      renderStudioShell(ctx);
      initThreeViewport(ctx);
      this.bindAllEvents();
      attachSplitters(ctx);
      const main = ctx.root.querySelector<HTMLElement>('.st-main');
      if (main) {
        this.layout = new StudioLayoutController(main, () => {
          resizeViewport(ctx);
          requestStudioRender(ctx);
          ctx.texCanvas?.resize();
        });
        const canvasWrap = ctx.root.querySelector<HTMLElement>('#st-canvas-wrap');
        if (canvasWrap && ctx.texCanvas) this.detachTexCanvas = ctx.texCanvas.attach(canvasWrap);
        // Mode-scoped controls: brush settings are hidden in Edit mode (index.html, .tp-paint-only).
        ctx.root.dataset.studioMode = ctx.editMode;
        // Linked highlight: the selected face is filled on the model whenever the selection or mode changes.
        this.stateOffs.push(
          ctx.state.selection.on(() => syncSelectedFaceOverlay(ctx)),
          ctx.state.tool.on((next, prev) => {
            if (next.editMode === prev.editMode) return;
            syncSelectedFaceOverlay(ctx);
            ctx.root.dataset.studioMode = next.editMode;
          }),
          // ... and the face under the pointer on the texture gets a dashed outline on the model.
          ctx.state.hover.on((next, prev) => {
            if (next.texel2d !== prev.texel2d) {
              syncHoverFaceOverlay(ctx, next.texel2d ? faceAtTexturePx(ctx, next.texel2d[0], next.texel2d[1]) : null);
            }
            // ... and the texel under the pointer on the model shows on the texture: the mini view follows every texel,
            // the texture editor outlines the face and redraws only when that face changes.
            const a = prev.texel3d, b = next.texel3d;
            if (a === b) return;
            ctx.texCanvas?.renderMini();
            if (ctx.editMode === 'edit' && (a?.face !== b?.face || a?.elementId !== b?.elementId)) ctx.texCanvas?.render();
          }),
        );
        this.modeLine = mountModeLine(main, {
          state: ctx.state,
          read: () => {
            const proj = ctx.store.project;
            const tex = proj.texture as typeof proj.texture & { name?: string };
            return {
              partName: selectedElement(ctx)?.name ?? null,
              texture: tex ? { name: tex.name || `${proj.meta.texName || proj.meta.blockId}.png`, width: tex.width, height: tex.height } : null,
              grid: gridStepLabel(ctx.gridSteps),
              snap: ctx.snapGrid,
            };
          },
          texelAt: (px, py) => {
            // In the 6-face cross the canvas holds six faces: report the face and its own texel.
            const cross = getCanvasTexDims(ctx).cross;
            if (!cross) return { px, py };
            const hit = cubeCrossTexelAt(ctx.store.project, cross, px, py);
            return hit ? { px: hit.x, py: hit.y, face: hit.spaceboxFace } : null;
          },
          changes: [
            (fn) => ctx.store.subscribe(fn),
            (fn) => appCommands.onRun(fn),
            // Snap and grid controls on the viewport bar are not commands yet.
            (fn) => {
              ctx.root.addEventListener('change', fn);
              ctx.root.addEventListener('click', fn);
              return () => {
                ctx.root.removeEventListener('change', fn);
                ctx.root.removeEventListener('click', fn);
              };
            },
          ],
        });
      }
      attachCollapsibleBoxes(ctx.root);
      attachNumericScrubbing(ctx.root);
      ctx.unsubStore = ctx.store.subscribe((kind) => {
        if (ctx.selfNotifying || !ctx.active || !ctx.mounted || ctx.disposed || kind === 'saved') return;
        // The store switches layers itself (block or tab change); keep the shared state in step.
        ctx.state.tool.set({ layer: ctx.store.activeLayer as TextureLayer });
        if (kind === 'workspace') blockThumbCache.invalidate();
        else if (kind === 'meta' || kind === 'paint') blockThumbCache.invalidate(ctx.store.project.meta.blockId);
        allocateGpuTextures(ctx);
        syncLayerButtons(ctx);
        ctx.syncAll();
      });
      ctx.mounted = true;
      this.unregisterCommands = appCommands.register(
        createStudioCommands(ctx, { undo: () => this.undo(), redo: () => this.redo(), layout: () => this.layout }),
      );
      const tbHost = ctx.root.querySelector<HTMLElement>('#st-tex-toolbar');
      if (tbHost) {
        this.texToolbar = mountCommandToolbar(tbHost, {
          registry: appCommands,
          label: 'Texture tools',
          items: () => textureToolbarFor(ctx.editMode),
          icon: (name) => iconSvg(name as StudioIconName, 13),
          changes: [(fn) => ctx.store.subscribe(fn), (fn) => ctx.state.selection.on(fn)],
        });
        // The rail and layer pills it replaces stay in the page (hidden) for the code that still reads them.
        q(ctx, '#st-pane-uv').classList.add('has-cmd-toolbar');
        this.stateOffs.push(ctx.state.tool.on((next, prev) => {
          if (next.editMode !== prev.editMode || next.drawTool !== prev.drawTool || next.layer !== prev.layer) {
            this.texToolbar?.refresh();
          }
        }));
      }
      captureCompareSnap(ctx);
    }
    allocateGpuTextures(ctx);
    syncLayerButtons(ctx);
    resizeViewport(ctx);
    ctx.syncAll();
    this.syncCanvasBg(false);
    ctx.renderer.render(ctx.scene, ctx.camera);
    clearStudioRenderFlag(ctx);
    this.startRenderLoop();
  }

  /** Switches the studio straight into texture painting mode (used by Mod IDE "Paint Texture"). */
  /** 3D Design windows built as modules (docs/architecture/ui-modules.md); the shell docks them. */
  modulePanels(): PanelDef[] {
    const ctx = this.ctx;
    return [
      createPalettePanel({
        state: ctx.state,
        store: ctx.store,
        textureRgba: () => getCurrentPaletteRgba(ctx),
        setColor: (hex) => setActiveColor(ctx, hex),
        presets: PRESET_COLORS,
      }),
      createHistoryPanel({
        timeline: () => ctx.store.historyTimeline(),
        projectName: () => ctx.store.project.meta.name || ctx.store.project.meta.blockId,
        undo: () => ctx.store.undo('studio'),
        redo: () => ctx.store.redo('studio'),
        changes: [(fn) => ctx.store.subscribe(fn), (fn) => ctx.store.onWorkChange(fn)],
        status: (msg) => ctx.cb.onStatus(msg),
      }),
    ];
  }

  public enterPaintMode(layer?: TextureLayer): void {
    if (layer) setActiveLayer(this.ctx, layer);
    setEditMode(this.ctx, 'paint');
    if (this.ctx.viewLayout === '3d') setViewLayout(this.ctx, 'split');
  }

  open(): void {
    this.setActive(true);
  }

  close(): void {
    this.setActive(false);
    this.ctx.cb.onClose();
  }

  private undo(): void {
    const ctx = this.ctx;
    if (!ctx.store.undo('studio')) return;
    blockThumbCache.invalidate();
    allocateGpuTextures(ctx);
    ctx.syncAll();
    refreshActiveBlockThumb(ctx);
    emitStoreChange(ctx, 'workspace');
  }

  private redo(): void {
    const ctx = this.ctx;
    if (!ctx.store.redo('studio')) return;
    blockThumbCache.invalidate();
    allocateGpuTextures(ctx);
    ctx.syncAll();
    refreshActiveBlockThumb(ctx);
    emitStoreChange(ctx, 'workspace');
  }

  private bindViewportCanvasPointer(): void {
    const ctx = this.ctx;
    const glCanvas = ctx.renderer.domElement;
    glCanvas.addEventListener('contextmenu', (e) => {
      if (ctx.suppressNextContextMenu || ctx.modalTransform.active) {
        e.preventDefault();
        ctx.suppressNextContextMenu = false;
      }
    });
    glCanvas.addEventListener(
      'pointerdown',
      (e) => {
        if (ctx.modalTransform.active) {
          if (e.button === 0) {
            e.preventDefault();
            e.stopPropagation();
            confirmModalTransform(ctx);
          } else if (e.button === 2) {
            e.preventDefault();
            e.stopPropagation();
            ctx.suppressNextContextMenu = true;
            cancelModalTransform(ctx);
          }
          return;
        }
        if (ctx.keymapPreset === 'blender' && e.button === 1) {
          e.preventDefault();
          applyOrbitKeymap(ctx, e.shiftKey);
          return;
        }
        if (e.button !== 0) return;
        // A press on a gizmo handle belongs to the gizmo: without this, Ctrl/Shift+drag (snap invert) would also
        // start an orbit pan that follows the cursor, so the handle never moves.
        if (ctx.transform?.axis && ctx.vpTool !== 'paint3d') ctx.orbit.enabled = false;
        if (ctx.vpTool === 'paint3d') {
          const hit = raycastMain(ctx, e);
          if (!hit) {
            if (ctx.keymapPreset === 'default') {
              ctx.tempOrbitLmb = true;
              ctx.orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
            }
            return;
          }
          ctx.tempOrbitLmb = false;
          applyOrbitKeymap(ctx, e.shiftKey);
          if (ctx.drawTool !== 'eyedropper') {
            ensureCompareSnap(ctx);
            pushStudioUndo(ctx);
            ctx.pendingPaintUndo = true;
          }
          ctx.painting3d = true;
          ctx.paintVisited = new Set();
          ctx.last3dPx = null;
          paintAt3dEvent(ctx, e, hit);
          return;
        }
        ctx.vpDownAt = [e.clientX, e.clientY];
      },
      { capture: true },
    );

    const flushHoverRaycast = () => {
      this.hoverRafId = 0;
      this.hoverRafQueued = false;
      const ev = this.pendingHoverEvent;
      this.pendingHoverEvent = null;
      if (!ev || !ctx.active || ctx.disposed || ctx.modalTransform.active || ctx.tempOrbitLmb || ctx.transform.dragging) {
        return;
      }
      const hit = raycastMain(ctx, ev);
      // The brush outline only for Paint 3D; the other tools still track the face for the linked highlight.
      update3dHoverCursor(ctx, hit, ctx.vpTool === 'paint3d');
      const ro = q(ctx, '#st-vp-readout');
      if (!hit || hit.faceIndex == null) {
        // Over empty space: show where the cursor meets the floor grid, in texels.
        const floor = raycastFloor(ctx, ev);
        if (floor && Math.abs(floor.x) <= 8 && Math.abs(floor.z) <= 8) {
          ro.textContent = `Floor at ${formatTexelPoint(floor.x, null, floor.z)} px`;
          ro.style.display = '';
        } else {
          ro.style.display = 'none';
        }
        return;
      }
      const elId = ctx.triElementIds[hit.faceIndex];
      const el = ctx.store.project.elements.find((x) => x.id === elId);
      if (el) {
        const b = getElementBounds(el);
        const p = hit.point;
        ro.textContent = `${el.name}, ${(b.size[0] * 16).toFixed(1)}×${(b.size[1] * 16).toFixed(1)}×${(b.size[2] * 16).toFixed(1)} px · at ${formatTexelPoint(p.x, p.y, p.z)}`;
        ro.style.display = '';
      } else {
        ro.style.display = 'none';
      }
    };

    glCanvas.addEventListener('pointermove', (e) => {
      if (ctx.modalTransform.active || ctx.tempOrbitLmb) return;
      if (ctx.painting3d && ctx.vpTool === 'paint3d') {
        const hit = raycastMain(ctx, e);
        update3dHoverCursor(ctx, hit);
        if (hit) paintAt3dEvent(ctx, e, hit);
        return;
      }
      if (ctx.transform.dragging || e.buttons !== 0) return;
      this.pendingHoverEvent = e;
      if (!this.hoverRafQueued) {
        this.hoverRafQueued = true;
        this.hoverRafId = requestAnimationFrame(flushHoverRaycast);
      }
    });
    glCanvas.addEventListener('pointerleave', () => {
      this.cancelHoverRaf();
      if (!ctx.modalTransform.active) q(ctx, '#st-vp-readout').style.display = 'none';
      update3dHoverCursor(ctx, null);
    });
    glCanvas.addEventListener('pointerup', (e) => {
      if (ctx.vpTool !== 'paint3d' && e.button === 0 && ctx.vpDownAt && !ctx.transform.dragging) {
        const moved = Math.hypot(e.clientX - ctx.vpDownAt[0], e.clientY - ctx.vpDownAt[1]);
        if (moved < 5 && !ctx.transform.axis && !placePendingAt3dEvent(ctx, e)) pickAt3dEvent(ctx, e);
      }
      ctx.vpDownAt = null;
    });
  }

  private bindAllEvents(): void {
    const ctx = this.ctx;
    bindUvAndTextureSlotEvents(ctx);
    // Parts Outliner is a module panel; it builds itself in its slot so the dock finds it where it always was.
    const blSlot = ctx.root.querySelector<HTMLElement>('#st-blocks-box');
    if (blSlot) ctx.blocksPanel = mountPanel(createStudioBlocksPanel(ctx), blSlot, (msg) => ctx.cb.onStatus(msg));
    const olSlot = ctx.root.querySelector<HTMLElement>('#st-outliner-box');
    if (olSlot) ctx.outlinerPanel = mountPanel(createStudioOutlinerPanel(ctx), olSlot, (msg) => ctx.cb.onStatus(msg));
    const txSlot = ctx.root.querySelector<HTMLElement>('#st-tex-box');
    if (txSlot) ctx.texturesPanel = mountPanel(createStudioTexturesPanel(ctx), txSlot, (msg) => ctx.cb.onStatus(msg));
    const trSlot = ctx.root.querySelector<HTMLElement>('#st-transform-box');
    if (trSlot) ctx.transformPanel = mountPanel(createStudioTransformPanel(ctx), trSlot, (msg) => ctx.cb.onStatus(msg));
    const bpSlot = ctx.root.querySelector<HTMLElement>('#st-blockdef-box');
    if (bpSlot) ctx.blockPropsPanel = mountPanel(createStudioBlockPropsPanel(ctx), bpSlot, (msg) => ctx.cb.onStatus(msg));
    bindBlockExplorerAndIo(ctx);
    bindViewportToolbarAndGizmos(ctx);
    bindPixelPainterAndCanvasEvents(ctx);
    this.bindViewportCanvasPointer();

    q(ctx, '#st-undo').addEventListener('click', () => this.undo());
    q(ctx, '#st-redo').addEventListener('click', () => this.redo());
    ctx.root.addEventListener('click', (e) => {
      if ((e.target as HTMLElement | null)?.closest?.('[data-ol-origin]')) {
        requestStudioRender(ctx);
      }
    });

    const updateSpaceCursor = () => {
      const wrap = ctx.root.querySelector<HTMLElement>('#st-canvas-wrap');
      if (wrap) wrap.style.cursor = ctx.spaceHeld ? 'grab' : '';
    };

    ctx.boundKeyDown = (e: KeyboardEvent) => {
      if (!ctx.active || ctx.disposed || hasBlockingModalOpen()) return;
      if (e.key === 'Control') setSnapInvert(ctx, true);
      if (e.key === 'Shift' && ctx.keymapPreset === 'blender' && !ctx.modalTransform.active) {
        applyOrbitKeymap(ctx, true);
      }
      if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return;
      if (e.code === 'Space') {
        ctx.spaceHeld = true;
        updateSpaceCursor();
        e.preventDefault();
        return;
      }
      if (e.key === 'Escape' && !ctx.modalTransform.active && cancelPendingPlacement(ctx)) {
        e.preventDefault();
        return;
      }
      const blenderAction = resolveStudioKeyAction(e, ctx.keymapPreset, ctx.modalTransform.active);
      if (blenderAction) {
        e.preventDefault();
        switch (blenderAction.kind) {
          case 'start-modal':
            startModalTransform(ctx, blenderAction.mode);
            return;
          case 'modal-axis':
            ctx.modalTransform.toggleAxis(blenderAction.axis, blenderAction.planar);
            if (ctx.modalTransform.snapshot && ctx.modalTransform.mode !== 'idle') {
              applyModalDeltaToSelected(ctx, ctx.modalTransform.snapshot, ctx.modalTransform.delta, ctx.modalTransform.mode);
            }
            updateModalGuidesAndHud(ctx);
            return;
          case 'modal-confirm':
            confirmModalTransform(ctx);
            return;
          case 'modal-cancel':
            cancelModalTransform(ctx);
            return;
          case 'duplicate':
            duplicateSelected(ctx);
            return;
          case 'delete':
            deleteSelectedPart(ctx);
            return;
          case 'hide-selected': {
            const sel = selectedElement(ctx);
            if (sel) {
              pushStudioUndo(ctx);
              sel.visible = false;
              ctx.syncAll();
              ctx.cb.onStatus(`Hidden "${sel.name}" (Alt+H to unhide all)`);
            }
            return;
          }
          case 'unhide-all': {
            const elems = ctx.store.project.elements;
            if (elems.some((x) => x.visible === false)) {
              pushStudioUndo(ctx);
              for (const x of elems) x.visible = true;
              ctx.syncAll();
              ctx.cb.onStatus('Unhid all parts');
            }
            return;
          }
          case 'camera-view':
            setBlenderCameraView(ctx, blenderAction.view);
            return;
          case 'frame-selected':
            frameSelectedPart(ctx);
            return;
        }
      }
      if (ctx.modalTransform.active) return;
      // Every other shortcut is a 3D Design command (studio-commands.ts).
      const cmd = appCommands.findByShortcut(e, 'studio.');
      if (cmd) {
        if (e.ctrlKey || e.metaKey) e.preventDefault();
        appCommands.runCommand(cmd);
      }
    };
    window.addEventListener('keydown', ctx.boundKeyDown);

    ctx.boundKeyUp = (e: KeyboardEvent) => {
      if (ctx.disposed) return;
      if (e.key === 'Control') setSnapInvert(ctx, false);
      if (e.key === 'Shift' && ctx.keymapPreset === 'blender' && !ctx.modalTransform.active) {
        applyOrbitKeymap(ctx, false);
      }
      if (e.code === 'Space' && ctx.spaceHeld) {
        ctx.spaceHeld = false;
        updateSpaceCursor();
      }
    };
    window.addEventListener('keyup', ctx.boundKeyUp);

    const c2dWrap = q<HTMLElement>(ctx, '#st-canvas-wrap');
    ctx.boundPointerMove = (e: PointerEvent) => {
      if (!ctx.active || ctx.disposed) return;
      ctx.lastClientPointer = { x: e.clientX, y: e.clientY };
      // Catches a Ctrl press or release the key events missed (e.g. while another window had focus).
      if (Boolean(e.ctrlKey) !== ctx.snapInvert) setSnapInvert(ctx, Boolean(e.ctrlKey));
      if (ctx.modalTransform.active && ctx.modalTransform.snapshot && ctx.modalTransform.mode !== 'idle') {
        const delta = ctx.modalTransform.updatePointer(ctx.lastClientPointer, e.shiftKey);
        applyModalDeltaToSelected(ctx, ctx.modalTransform.snapshot, delta, ctx.modalTransform.mode);
        updateModalGuidesAndHud(ctx);
        return;
      }
      if (!ctx.panning2d) return;
      c2dWrap.scrollLeft = ctx.panning2d.scrollLeft - (e.clientX - ctx.panning2d.startX);
      c2dWrap.scrollTop = ctx.panning2d.scrollTop - (e.clientY - ctx.panning2d.startY);
    };
    window.addEventListener('pointermove', ctx.boundPointerMove);

    ctx.boundPointerUp = () => {
      if (ctx.disposed) return;
      const hadUvDrag = Boolean(ctx.uvDrag);
      if (ctx.uvDrag) uvPointerUp(ctx);
      const hadPan = Boolean(ctx.panning2d);
      if (ctx.panning2d) {
        ctx.panning2d = null;
        updateSpaceCursor();
      }
      if (ctx.tempOrbitLmb) {
        ctx.tempOrbitLmb = false;
        applyOrbitKeymap(ctx, false);
      }
      const painted = ctx.painting3d || ctx.pendingPaintUndo;
      const hadPaintStroke = painted || ctx.painting2d || Boolean(ctx.shapeStartPx);
      if (!ctx.active && !hadUvDrag && !hadPan && !hadPaintStroke) return;
      if (painted) {
        if (ctx.drawTool !== 'eraser' && ctx.drawTool !== 'eyedropper' && ctx.drawTool !== 'shift') {
          ctx.colorPicker?.recordRecent(ctx.colorHex);
        }
        ctx.colorPicker?.setCurrentTexture(getCurrentPaletteRgba(ctx));
        blockThumbCache.invalidate(ctx.store.project.meta.blockId);
        refreshActiveBlockThumb(ctx);
        renderTextureList(ctx);
        renderMini3dCanvas(ctx);
      }
      ctx.painting3d = false;
      ctx.painting2d = false;
      ctx.pendingPaintUndo = false;
      ctx.activeCrossSession = null;
      ctx.paintVisited = null;
      ctx.shapeStartPx = null;
      ctx.lastPaintPx = null;
      ctx.last3dPx = null;
      if (hadPaintStroke || hadUvDrag || hadPan) renderCanvas2d(ctx);
      if (painted) emitStoreChange(ctx, 'paint');
    };
    window.addEventListener('pointerup', ctx.boundPointerUp);
  }

  public destroy(): void {
    const ctx = this.ctx;
    if (ctx.disposed) return;
    ctx.disposed = true;
    this.unregisterCommands?.();
    this.unregisterCommands = null;
    this.ctx.outlinerPanel?.dispose();
    this.ctx.outlinerPanel = null;
    this.ctx.blocksPanel?.dispose();
    this.ctx.blocksPanel = null;
    this.ctx.blockPropsPanel?.dispose();
    this.ctx.blockPropsPanel = null;
    this.ctx.transformPanel?.dispose();
    this.ctx.transformPanel = null;
    this.ctx.texturesPanel?.dispose();
    this.ctx.texturesPanel = null;
    this.texToolbar?.dispose();
    this.texToolbar = null;
    this.detachTexCanvas?.();
    this.detachTexCanvas = null;
    this.modeLine?.dispose();
    this.modeLine = null;
    for (const off of this.stateOffs.splice(0)) off();
    this.layout?.dispose();
    this.layout = null;
    ctx.active = false;
    if (ctx.raf) {
      cancelAnimationFrame(ctx.raf);
      ctx.raf = 0;
    }
    this.cancelHoverRaf();
    ctx.unsubStore?.();
    ctx.unsubStore = null;
    ctx.unsubKeymap?.();
    ctx.unsubKeymap = null;
    ctx.resizeObs?.disconnect();
    ctx.resizeObs = null;
    if (ctx.boundKeyDown) {
      window.removeEventListener('keydown', ctx.boundKeyDown);
      ctx.boundKeyDown = null;
    }
    if (ctx.boundKeyUp) {
      window.removeEventListener('keyup', ctx.boundKeyUp);
      ctx.boundKeyUp = null;
    }
    if (ctx.boundPointerUp) {
      window.removeEventListener('pointerup', ctx.boundPointerUp);
      ctx.boundPointerUp = null;
    }
    if (ctx.boundPointerMove) {
      window.removeEventListener('pointermove', ctx.boundPointerMove);
      ctx.boundPointerMove = null;
    }
    disposeThreeViewport(ctx);
  }
}
