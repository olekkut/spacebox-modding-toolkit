// Intuitive Clean-Room Blockbench + Spacebox 3D Model & Texture Studio UI.
// Barrel & lifecycle coordinator over cohesive modules in src/ui/studio/*.

import { cubeCrossTexelAt, type TextureLayer } from '../core/model-studio';
import { isEditableTarget, resolveStudioKeyAction } from '../studio/keymap';
import { blockThumbCache } from './block-thumb-renderer';
import { attachCollapsibleBoxes, attachNumericScrubbing } from './components/splitter';
import { StudioStore } from './studio-store';
import { bindBlockExplorerAndIo, createStudioBlockPropsPanel, createStudioBlocksPanel, renderBlockList, renderMeta } from './studio/block-explorer-and-io';
import {
  captureCompareSnap, faceAtTexturePx, getCanvasTexDims, getCurrentPaletteRgba, syncCubeMapBar,
} from './studio/canvas-2d-renderer';
import {
  attachSplitters, createStudioOutlinerPanel, createStudioTransformPanel, deleteSelectedPart,
  duplicateSelected, renderElementProps, renderOutliner,
} from './studio/outliner-and-inspector';
import {
  setActiveLayer,
  setViewLayout,
} from './studio/pixel-painter';
import {
  createStudioContext, emitStoreChange, hasBlockingModalOpen, pushStudioUndo,
  q, refreshActiveBlockThumb, renderStudioShell, selectedElement,
  syncLayerButtons, updateUndoButtons, type StudioCallbacks, type StudioContext,
} from './studio/studio-state-and-shell';
import { createStudioTexturesPanel, renderTextureList, syncUvEditBar, uvPointerUp } from './studio/uv-editor-2d';
import { refreshDoorGizmo } from './studio/viewport-3d';
import { appCommands } from './commands/registry';
import { createStudioCommands } from './studio/studio-commands';
import { StudioLayoutController } from './studio/studio-layout';
import { bindStudioPlugins } from './studio/studio-plugins';
import { mountModeLine } from './studio/panels/mode-line';
import { createStudioTextureEditorPanel } from './studio/texture-editor';
import { createStudioViewportPanel } from './studio/viewport';
import { createTextureCanvasService } from './studio/services/texture-canvas-service';
import { createViewportService } from './studio/services/viewport-service';
import { gridStepLabel } from '../core/studio/grid-snap';
import type { PanelInstance } from './workspace/panel';
import { CompactColorPicker, PRESET_COLORS } from './components/color-picker';
import { mountPanel, type PanelDef } from './workspace/panel';
import { createPalettePanel } from './studio/panels/palette-panel';
import { createHistoryPanel } from './studio/panels/history-panel';
import { createBrushPanel } from './studio/panels/brush-panel';
import { setActiveColor, setBrushSize, setDrawTool } from './studio/pixel-painter';

import {
  applyModalDeltaToSelected, applyOrbitKeymap,
  cancelModalTransform, cancelPendingPlacement, confirmModalTransform, frameSelectedPart, frameWholeModel, setBlenderCameraView, setEditMode, setSnapInvert, startModalTransform,
  updateModalGuidesAndHud,
} from './studio/viewport-gizmos';

import { texCanvasOf } from './studio/services/texture-canvas-service';
import { viewportOf } from './studio/services/viewport-service';
export type { StudioCallbacks } from './studio/studio-state-and-shell';

/** Block last framed per studio, so opening another block frames it once (undo and edits never move the camera). */
const lastFramedBlock = new WeakMap<StudioContext, string>();

function syncStudioAll(ctx: StudioContext): void {
  renderBlockList(ctx);
  renderOutliner(ctx);
  renderElementProps(ctx);
  renderMeta(ctx);
  viewportOf(ctx).rebuildMesh();
  const blockKey = `${ctx.store.activeBlockIndex}:${ctx.store.project.meta.blockId}`;
  if (ctx.renderer && ctx.orbit && lastFramedBlock.get(ctx) !== blockKey) {
    lastFramedBlock.set(ctx, blockKey);
    frameWholeModel(ctx);
  }
  viewportOf(ctx).syncSelection();
  viewportOf(ctx).syncTextures();
  syncCubeMapBar(ctx);
  ctx.colorPicker?.setCurrentTexture(getCurrentPaletteRgba(ctx));
  texCanvasOf(ctx).render();
  texCanvasOf(ctx).renderMini();
  updateUndoButtons(ctx);
  refreshDoorGizmo(ctx);
  renderTextureList(ctx);
  syncUvEditBar(ctx);
}

export class ModelStudioPanel {
  private readonly ctx: StudioContext;
  /** Canvas background colour the 3D scene was last drawn with. */
  /** Removes this workspace's commands from `appCommands`. */
  private unregisterCommands: (() => void) | null = null;
  /** Centre split and folded side columns (studio-layout.ts). */
  private layout: StudioLayoutController | null = null;
  /** Disconnects the plugin bridge (studio-plugins.ts). */
  private unbindPlugins: (() => void) | null = null;
  /** Status line under the two canvases (studio/panels/mode-line.ts). */
  private modeLine: PanelInstance | null = null;
  /** Shared-state listeners added on mount; removed on destroy. */
  private stateOffs: Array<() => void> = [];

  constructor(root: HTMLElement, store: StudioStore, cb: StudioCallbacks) {
    this.ctx = createStudioContext(root, store, cb);
    this.ctx.syncAll = () => syncStudioAll(this.ctx);
    this.ctx.texCanvas = createTextureCanvasService(this.ctx);
    this.ctx.viewportSvc = createViewportService(this.ctx);
  }

  setActive(visible: boolean): void {
    const ctx = this.ctx;
    if (ctx.disposed) return;
    ctx.active = visible;
    if (!visible) {
      ctx.viewportSvc?.stop();
      ctx.viewportPanel?.onHide?.();
      if (ctx.modalTransform.active) cancelModalTransform(ctx);
      return;
    }
    if (!ctx.mounted) {
      renderStudioShell(ctx);
      this.bindAllEvents();
      attachSplitters(ctx);
      const main = ctx.root.querySelector<HTMLElement>('.st-main');
      if (main) {
        this.layout = new StudioLayoutController(main, () => {
          viewportOf(ctx).resize();
          viewportOf(ctx).requestRender();
          ctx.texCanvas?.resize();
        });

        // Mode-scoped controls: brush settings are hidden in Edit mode (index.html, .tp-paint-only).
        ctx.root.dataset.studioMode = ctx.editMode;
        // Linked highlight: the selected face is filled on the model whenever the selection or mode changes.
        this.stateOffs.push(
          ctx.state.selection.on(() => viewportOf(ctx).syncSelection()),
          ctx.state.tool.on((next, prev) => {
            if (next.editMode === prev.editMode) return;
            viewportOf(ctx).syncSelection();
            ctx.root.dataset.studioMode = next.editMode;
          }),
          // ... and the face under the pointer on the texture gets a dashed outline on the model.
          ctx.state.hover.on((next, prev) => {
            if (next.texel2d !== prev.texel2d) {
              viewportOf(ctx).setHoverFace(next.texel2d ? faceAtTexturePx(ctx, next.texel2d[0], next.texel2d[1]) : null);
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
        viewportOf(ctx).syncTextures(true);
        syncLayerButtons(ctx);
        ctx.syncAll();
      });
      ctx.mounted = true;
      this.unregisterCommands = appCommands.register(
        createStudioCommands(ctx, { undo: () => this.undo(), redo: () => this.redo(), layout: () => this.layout }),
      );
      // Plugins: env.studio, their 3D Design commands (command search, texture toolbar) and layout presets.
      if (ctx.cb.pluginHost) this.unbindPlugins = bindStudioPlugins(ctx, { host: ctx.cb.pluginHost, layout: () => this.layout });
      // The texture toolbar lists commands: draw it again now that they are registered.
      ctx.textureEditorPanel?.onShow?.();
      captureCompareSnap(ctx);
    }
    viewportOf(ctx).syncTextures(true);
    syncLayerButtons(ctx);
    viewportOf(ctx).resize();
    ctx.syncAll();
    ctx.viewportSvc?.renderNow();
    ctx.viewportSvc?.start();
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
        picker: (host) => {
          const picker = new CompactColorPicker({
            host,
            swatches: false,
            initialColor: ctx.colorHex,
            initialOpacity: ctx.brushOpacity,
            onChange: (hex, op) => setActiveColor(ctx, hex, op),
            onPickTool: () => setDrawTool(ctx, 'eyedropper'),
          });
          ctx.colorPicker = picker;
          const off = ctx.state.tool.on((next, prev) => {
            if (next.opacity !== prev.opacity) picker.setOpacity(next.opacity, true);
          });
          return () => {
            off();
            picker.destroy();
            if (ctx.colorPicker === picker) ctx.colorPicker = null;
          };
        },
      }),
      createBrushPanel({
        state: ctx.state,
        setSize: (px) => setBrushSize(ctx, px),
        setOpacity: (op) => setActiveColor(ctx, ctx.colorHex, op),
        options: () => ({
          strength: ctx.toolStrength,
          shadeDir: ctx.shadeDir,
          fillShapes: ctx.fillShapes,
          symmetry: ctx.symmetryMode,
          lockAlpha: ctx.lockAlpha,
          clipToFace: ctx.clipToFace,
        }),
        setOptions: (p) => {
          if (p.strength !== undefined) ctx.toolStrength = Math.max(0.05, Math.min(1, p.strength));
          if (p.shadeDir) ctx.shadeDir = p.shadeDir;
          if (p.fillShapes !== undefined) ctx.fillShapes = p.fillShapes;
          if (p.lockAlpha !== undefined) ctx.lockAlpha = p.lockAlpha;
          if (p.clipToFace !== undefined) ctx.clipToFace = p.clipToFace;
          if (p.symmetry) {
            ctx.symmetryMode = p.symmetry;
            ctx.texCanvas?.render();
          }
        },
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
    viewportOf(ctx).syncTextures(true);
    ctx.syncAll();
    refreshActiveBlockThumb(ctx);
    emitStoreChange(ctx, 'workspace');
  }

  private redo(): void {
    const ctx = this.ctx;
    if (!ctx.store.redo('studio')) return;
    blockThumbCache.invalidate();
    viewportOf(ctx).syncTextures(true);
    ctx.syncAll();
    refreshActiveBlockThumb(ctx);
    emitStoreChange(ctx, 'workspace');
  }

  private bindAllEvents(): void {
    const ctx = this.ctx;
    // 3D view: a module panel in the centre; it creates the renderer, so it goes first.
    const vpSlot = ctx.root.querySelector<HTMLElement>('#st-vp-wrap');
    if (vpSlot) {
      ctx.viewportPanel = mountPanel(
        createStudioViewportPanel(ctx),
        vpSlot,
        (msg) => ctx.cb.onStatus(msg),
      );
    }
    // Texture & UV Editor: a module panel that builds and wires itself in its column.
    const teSlot = ctx.root.querySelector<HTMLElement>('#st-col-uv');
    if (teSlot) ctx.textureEditorPanel = mountPanel(createStudioTextureEditorPanel(ctx), teSlot, (msg) => ctx.cb.onStatus(msg));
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

    q(ctx, '#st-undo').addEventListener('click', () => this.undo());
    q(ctx, '#st-redo').addEventListener('click', () => this.redo());
    ctx.root.addEventListener('click', (e) => {
      if ((e.target as HTMLElement | null)?.closest?.('[data-ol-origin]')) {
        viewportOf(ctx).requestRender();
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
        texCanvasOf(ctx).renderMini();
      }
      ctx.painting3d = false;
      ctx.painting2d = false;
      ctx.pendingPaintUndo = false;
      ctx.activeCrossSession = null;
      ctx.paintVisited = null;
      ctx.shapeStartPx = null;
      ctx.lastPaintPx = null;
      ctx.last3dPx = null;
      if (hadPaintStroke || hadUvDrag || hadPan) texCanvasOf(ctx).render();
      if (painted) emitStoreChange(ctx, 'paint');
    };
    window.addEventListener('pointerup', ctx.boundPointerUp);
  }

  public destroy(): void {
    const ctx = this.ctx;
    if (ctx.disposed) return;
    ctx.disposed = true;
    this.unbindPlugins?.();
    this.unbindPlugins = null;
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
    this.ctx.textureEditorPanel?.dispose();
    this.ctx.textureEditorPanel = null;
    this.modeLine?.dispose();
    this.modeLine = null;
    for (const off of this.stateOffs.splice(0)) off();
    this.layout?.dispose();
    this.layout = null;
    ctx.active = false;
    ctx.viewportSvc?.stop();
    ctx.unsubStore?.();
    ctx.unsubStore = null;
    ctx.unsubKeymap?.();
    ctx.unsubKeymap = null;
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
    // Last: the 3D view panel disposes the renderer.
    ctx.viewportPanel?.dispose();
    ctx.viewportPanel = null;
  }
}
