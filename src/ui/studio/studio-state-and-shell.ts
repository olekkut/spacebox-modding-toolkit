// Shared state context, types, palette/color helpers, leaf DOM/store queries, and HTML shell
// template for the 3D Model & Texture Studio panel. Pure leaf within src/ui/studio/*.

import type { ToolkitPluginHost } from '../plugins/plugin-host';
import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import {
  DEFAULT_GRID_STEPS, ROTATION_SNAP_DEG, STUDIO_BLOCK_TYPES, STUDIO_PRESETS,
  detectCubeMapping, gridStepLabel, isGridSteps, isUnitCubicBox,
  type CubeCrossLayout, type GridStepsPerBlock, type RGBA, type StudioBox, type StudioCylinder, type StudioElement, type StudioFaceName,
  type StudioMesh, type StudioProject, type StudioTexture, type TextureLayer, type UVRectPx, type V3,
} from '../../core/model-studio';
import { getVersionProfile, type SpaceboxVersionId } from '../../schema/versions';
import {
  type CylinderSurface, type UvHandle,
} from '../../core/uv-edit';
import type { SymmetryMode } from '../../core/pixel-paint';
import { escapeHtml } from '../../core/syntax-highlight';
import { BlenderModalTransform, loadStudioKeymap, type StudioKeymapPreset } from '../../studio/keymap';
import type { CompactColorPicker } from '../components/color-picker';
import type { ModHubSection } from '../mod-hub-panel';
import type { StudioStore } from '../studio-store';
import type { PanelInstance } from '../workspace/panel';
import { blockThumbCache } from '../block-thumb-renderer';
import { setPressed } from './pressed';
import type { TextureCanvasService } from './services/texture-canvas-service';
import type { ViewportService } from './services/viewport-service';
import { bridgeStudioState, createStudioState, type StudioState } from './studio-state';

export interface StudioCallbacks {
  onOpenModPack: (section?: ModHubSection) => void;
  onAddToPalette: (project: StudioProject) => void;
  onStatus: (msg: string) => void;
  onError: (msg: string) => void;
  onClose: () => void;
  /** Plugin host: while 3D Design is open, plugins get `env.studio` and their 3D Design commands and layouts. */
  pluginHost?: ToolkitPluginHost;
}

export type ViewportTool = 'translate' | 'scale' | 'rotate' | 'pivot' | 'paint3d';
export type DrawTool = 'pencil' | 'glow' | 'eraser' | 'fill' | 'line' | 'rect' | 'circle' | 'shade' | 'noise' | 'eyedropper' | 'shift';
export type ViewLayoutMode = '2d' | 'split' | '3d';
export type InspectorTab = 'parts' | 'block';

export type UvDragState =
  | { kind: 'box'; face: StudioFaceName; handle: UvHandle; start: [number, number]; startEl: StudioBox }
  | { kind: 'cylinder'; surface: CylinderSurface; handle: UvHandle; start: [number, number]; startEl: StudioCylinder }
  | { kind: 'mesh'; handle: UvHandle; start: [number, number]; startEl: StudioMesh }
  | null;

export interface SlotGpuEntry {
  mat: THREE.MeshStandardMaterial;
  on: THREE.DataTexture;
  off: THREE.DataTexture;
  em: THREE.DataTexture;
}

export const QUICK_PALETTE: readonly string[] = [
  '#525a66', '#8692a6', '#c6d0de', '#232730',
  '#e8a321', '#d95b2b', '#ff8c24', '#ffd83d',
  '#30e0ff', '#5ec27a', '#68f848', '#e04850',
];

export const ZOOM_STEPS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32] as const;

export function hexToRgba(hex: string): RGBA {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [232, 163, 33, 255];
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
}

export function rgbaToHex(c: RGBA): string {
  return '#' + [c[0], c[1], c[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
}

export function cloneElement(el: StudioElement): StudioElement {
  return JSON.parse(JSON.stringify(el)) as StudioElement;
}

export function hasTranslucentAlpha(buf: Uint8Array): boolean {
  for (let i = 3; i < buf.length; i += 4) {
    const a = buf[i]!;
    if (a > 0 && a < 250) return true;
  }
  return false;
}

export function hasBlockingModalOpen(): boolean {
  const backstage = document.querySelector<HTMLElement>('#backstage');
  if (backstage && !backstage.hidden && backstage.style.display !== 'none') return true;
  const prefs = document.querySelector<HTMLElement>('#prefs-root');
  if (prefs && !prefs.hidden && prefs.style.display !== 'none') return true;
  return Boolean(
    document.querySelector(
      '#app-wiki-modal, #app-info-modal, .tp-modal-backdrop, .welcome-backdrop, .st-modal.show, #gen-modal.on, .cmd-results.open',
    ),
  );
}

export interface StudioContext {
  root: HTMLElement;
  store: StudioStore;
  cb: StudioCallbacks;
  syncAll: () => void;
  inspectorTab: InspectorTab;
  /** Spacebox Block window, mounted into its slot in the right column. */
  blockPropsPanel: PanelInstance | null;
  /** Project Blocks window, mounted into its slot in the left column. */
  blocksPanel: PanelInstance | null;
  /** Textures window, mounted into its slot in the left column. */
  texturesPanel: PanelInstance | null;
  /** Texture & UV Editor window (panels/texture-editor-panel.ts), built in `#st-col-uv`. */
  textureEditorPanel: PanelInstance | null;
  /** 3D view (panels/viewport-panel.ts), built in `#st-vp-wrap`. */
  viewportPanel: PanelInstance | null;
  /** The texture editor's 2D renderer (services/texture-canvas-service.ts). */
  texCanvas: TextureCanvasService | null;
  /** The 3D view's renderer (services/viewport-service.ts). */
  viewportSvc: ViewportService | null;
  /** Transform window, mounted into its slot in the right column. */
  transformPanel: PanelInstance | null;
  vpTool: ViewportTool;
  gizmoSpace: 'world' | 'local';
  snapGrid: boolean;
  /** Grid step for snapping, in steps per block (16 = one texel). */
  gridSteps: GridStepsPerBlock;
  /** True while Ctrl is held: snapping is temporarily inverted. */
  snapInvert: boolean;
  previewInactive: boolean;
  autoRotate: boolean;
  showCellBounds: boolean;
  showMeshWire: boolean;
  /** Pixel grid on the model while the Paint 3D tool is active (paint-grid-3d.ts). */
  showPaintGrid3d: boolean;
  paintGridMesh: THREE.Mesh | null;
  drawTool: DrawTool;
  viewLayout: ViewLayoutMode;
  showUvOverlay: boolean;
  showTileGuides: boolean;
  showPixelGrid: boolean;
  brushSize: number;
  brushOpacity: number;
  toolStrength: number;
  shadeDir: 'lighten' | 'darken';
  fillShapes: boolean;
  lockAlpha: boolean;
  symmetryMode: SymmetryMode;
  clipToFace: boolean;
  compareHeld: boolean;
  compareSnap: { blockIdx: number; slotId: string; tex: StudioTexture } | null;
  compareCrossTex: StudioTexture | null;
  colorHex: string;
  canvasZoom: number | 'fit';
  colorPicker: CompactColorPicker | null;
  editMode: 'edit' | 'paint';
  selectedFace: StudioFaceName | null;
  selectedCylSurface: CylinderSurface;
  showAllUvs: boolean;
  uvDrag: UvDragState;
  slotGpu: Map<string, SlotGpuEntry>;
  triFaceNames: string[];
  cursor3dMesh: THREE.LineLoop | null;
  /** Texel under the pointer on the model, with the part and face it belongs to. */
  hover3dTexel: { slotId: string; px: number; py: number; face: string; elementId?: string } | null;
  hover2dPx: [number, number] | null;
  paintVisited: Set<number> | null;
  activeCrossSession: { layout: CubeCrossLayout; tex: StudioTexture; base: StudioTexture; clipRect?: UVRectPx } | null;
  panning2d: { startX: number; startY: number; scrollLeft: number; scrollTop: number } | null;
  spaceHeld: boolean;
  tempOrbitLmb: boolean;
  floorGrid: THREE.Object3D | null;
  originHelpers: THREE.Object3D[];
  /** Parts Outliner window, mounted into its slot in the right column. */
  outlinerPanel: PanelInstance | null;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  orbit: OrbitControls;
  transform: TransformControls;
  transformProxy: THREE.Object3D;
  boundsGroup: THREE.Group;
  meshGroup: THREE.Group;
  mainMesh: THREE.Mesh | null;
  modelWire: THREE.LineSegments | null;
  selWire: THREE.LineSegments | null;
  /** Accent fill on the selected face of the selected part (Edit mode), linked to the texture's face outline. */
  selFaceMesh: THREE.Mesh | null;
  /** Dashed outline on the model of the face under the pointer on the texture, and which face it is ('part:face'). */
  hoverFaceLines: THREE.LineSegments | null;
  hoverFaceKey: string;
  pivotMarker: THREE.Mesh;
  triElementIds: string[];
  triTextureIds: string[];
  raycaster: THREE.Raycaster;
  texOn: THREE.DataTexture;
  texOff: THREE.DataTexture;
  texEm: THREE.DataTexture;
  mat: THREE.MeshStandardMaterial;
  raf: number;
  resizeObs: ResizeObserver | null;
  doorGizmo: THREE.Group | null;
  doorVec: THREE.Vector3 | null;
  doorTravelBlocks: number;
  doorProgress: number;
  doorTarget: number;
  doorSpeed: number;
  doorLast: number;
  pxBufferCanvas: HTMLCanvasElement;
  thumbBufferCanvas: HTMLCanvasElement;
  vpDownAt: [number, number] | null;
  dragStartPos: THREE.Vector3;
  dragStartSize: V3;
  dragBaseElement: StudioElement | null;
  dragPivotSnapshot: boolean;
  pendingPaintUndo: boolean;
  painting3d: boolean;
  painting2d: boolean;
  shapeStartPx: [number, number] | null;
  lastPaintPx: [number, number] | null;
  last3dPx: [number, number] | null;
  mounted: boolean;
  active: boolean;
  selfNotifying: boolean;
  keymapPreset: StudioKeymapPreset;
  modalTransform: BlenderModalTransform;
  axisGuideGroup: THREE.Group | null;
  lastClientPointer: { x: number; y: number };
  suppressNextContextMenu: boolean;
  unsubKeymap: (() => void) | null;
  unsubStore: (() => void) | null;
  disposed: boolean;
  boundKeyDown: ((e: KeyboardEvent) => void) | null;
  boundKeyUp: ((e: KeyboardEvent) => void) | null;
  boundPointerUp: (() => void) | null;
  boundPointerMove: ((e: PointerEvent) => void) | null;
  /** Shared state windows listen to; some fields above are bridged to it (studio-state.ts). */
  state: StudioState;
}

const SNAP_PREFS_KEY = 'sbx.studio.snap.v1';

/** Snap toggle and grid step, kept in localStorage between sessions. */
export function loadSnapPrefs(): { on: boolean; steps: GridStepsPerBlock } {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(SNAP_PREFS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as { on?: unknown; steps?: unknown };
      return { on: p.on !== false, steps: isGridSteps(p.steps) ? p.steps : DEFAULT_GRID_STEPS };
    }
  } catch { /* storage unavailable or bad JSON */ }
  return { on: true, steps: DEFAULT_GRID_STEPS };
}

export function saveSnapPrefs(on: boolean, steps: GridStepsPerBlock): void {
  try { localStorage.setItem(SNAP_PREFS_KEY, JSON.stringify({ on, steps })); } catch { /* storage unavailable */ }
}

/** Tooltip for the Snap toggle, naming the step and the Ctrl modifier. */
export function snapButtonTitle(on: boolean, steps: number): string {
  const px = 16 / steps;
  const stepText = `${gridStepLabel(steps)} block (${px} px)`;
  return on
    ? `Snap is on: parts move and resize on the ${stepText} grid, rotation in ${ROTATION_SNAP_DEG}° steps. Hold Ctrl while dragging to move freely.`
    : `Snap is off: parts move freely. Hold Ctrl while dragging to snap to the ${stepText} grid.`;
}

export function createStudioContext(root: HTMLElement, store: StudioStore, cb: StudioCallbacks): StudioContext {
  const snapPrefs = loadSnapPrefs();
  const ctx: StudioContext = {
    state: createStudioState(store.activeLayer as TextureLayer),
    root, store, cb, syncAll: () => {},
    inspectorTab: 'parts', blockPropsPanel: null, blocksPanel: null, transformPanel: null, texturesPanel: null, textureEditorPanel: null, viewportPanel: null, texCanvas: null, viewportSvc: null,
    vpTool: 'translate', gizmoSpace: 'world', snapGrid: snapPrefs.on, gridSteps: snapPrefs.steps, snapInvert: false,
    previewInactive: false,
    autoRotate: false, showCellBounds: true, showMeshWire: false, showPaintGrid3d: true, paintGridMesh: null,
    drawTool: 'pencil', viewLayout: 'split', showUvOverlay: true, showTileGuides: true, showPixelGrid: true,
    brushSize: 1, brushOpacity: 1, toolStrength: 0.25, shadeDir: 'lighten',
    fillShapes: false, lockAlpha: false, symmetryMode: 'off', clipToFace: false,
    compareHeld: false, compareSnap: null, compareCrossTex: null,
    colorHex: '#e8a321', canvasZoom: 'fit', colorPicker: null,
    editMode: 'edit', selectedFace: null, selectedCylSurface: 'side', showAllUvs: false, uvDrag: null,
    slotGpu: new Map(), triFaceNames: [], cursor3dMesh: null, hover3dTexel: null, hover2dPx: null,
    paintVisited: null, activeCrossSession: null, panning2d: null, spaceHeld: false, tempOrbitLmb: false,
    floorGrid: null, originHelpers: [], outlinerPanel: null,
    renderer: null as unknown as THREE.WebGLRenderer,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(45, 1, 0.05, 50),
    orbit: null as unknown as OrbitControls,
    transform: null as unknown as TransformControls,
    transformProxy: new THREE.Object3D(),
    boundsGroup: new THREE.Group(),
    meshGroup: new THREE.Group(),
    mainMesh: null, modelWire: null, selWire: null, selFaceMesh: null, hoverFaceLines: null, hoverFaceKey: '',
    pivotMarker: null as unknown as THREE.Mesh,
    triElementIds: [], triTextureIds: [],
    raycaster: new THREE.Raycaster(),
    texOn: null as unknown as THREE.DataTexture,
    texOff: null as unknown as THREE.DataTexture,
    texEm: null as unknown as THREE.DataTexture,
    mat: null as unknown as THREE.MeshStandardMaterial,
    raf: 0, resizeObs: null,
    doorGizmo: null, doorVec: null, doorTravelBlocks: 1, doorProgress: 0, doorTarget: 0, doorSpeed: 1.5, doorLast: 0,
    pxBufferCanvas: document.createElement('canvas'),
    thumbBufferCanvas: document.createElement('canvas'),
    vpDownAt: null, dragStartPos: new THREE.Vector3(), dragStartSize: [0, 0, 0],
    dragBaseElement: null, dragPivotSnapshot: false,
    pendingPaintUndo: false, painting3d: false, painting2d: false,
    shapeStartPx: null, lastPaintPx: null, last3dPx: null,
    mounted: false, active: false, selfNotifying: false,
    keymapPreset: loadStudioKeymap(),
    modalTransform: new BlenderModalTransform(),
    axisGuideGroup: null, lastClientPointer: { x: 0, y: 0 }, suppressNextContextMenu: false,
    unsubKeymap: null, unsubStore: null, disposed: false,
    boundKeyDown: null, boundKeyUp: null, boundPointerUp: null, boundPointerMove: null,
  };
  bridgeStudioState(ctx, ctx.state);
  return ctx;
}

export function q<T extends HTMLElement>(ctx: StudioContext, sel: string): T {
  return ctx.root.querySelector(sel) as T;
}

/** Like `q`, but only inside one window's host: a panel's bindings never reach into another panel. */
export function qIn<T extends HTMLElement>(host: ParentNode, sel: string): T {
  return host.querySelector(sel) as T;
}

export function emitStoreChange(ctx: StudioContext, kind: 'workspace' | 'block' | 'meta' | 'paint'): void {
  ctx.selfNotifying = true;
  try { ctx.store.notify(kind); } finally { ctx.selfNotifying = false; }
}

export function syncLayerButtons(ctx: StudioContext): void {
  const active = ctx.store.activeLayer as TextureLayer;
  for (const sel of ['#st-layers button', '#st-uv-layer-pills button']) {
    ctx.root.querySelectorAll(sel).forEach((b) =>
      setPressed(b, (b as HTMLButtonElement).dataset.layer === active),
    );
  }
}

export function updateUndoButtons(ctx: StudioContext): void {
  const undo = ctx.root.querySelector<HTMLButtonElement>('#st-undo');
  if (undo) undo.disabled = !ctx.store.canUndo('studio');
  const redo = ctx.root.querySelector<HTMLButtonElement>('#st-redo');
  if (redo) redo.disabled = !ctx.store.canRedo('studio');
}

export function pushStudioUndo(ctx: StudioContext): void {
  ctx.store.pushUndo();
  ctx.store.dirty = true;
  updateUndoButtons(ctx);
}

export function selectedElement(ctx: StudioContext): StudioElement | null {
  return ctx.store.project.elements.find((e) => e.id === ctx.store.selectedPartId) ?? null;
}

export function selectedBox(ctx: StudioContext): StudioBox | null {
  const el = selectedElement(ctx);
  return el && el.kind === 'box' ? el : null;
}

export function isCrossMode(ctx: StudioContext): boolean {
  return isUnitCubicBox(ctx.store.project) && detectCubeMapping(ctx.store.project) === 'six_face';
}

export function thumbSrcFor(ctx: StudioContext, p: StudioProject): string {
  const iso = blockThumbCache.renderProjectThumb(p);
  if (iso) return iso;
  const { width, height, on } = p.texture;
  ctx.thumbBufferCanvas.width = width;
  ctx.thumbBufferCanvas.height = height;
  const tctx = ctx.thumbBufferCanvas.getContext('2d')!;
  const img = tctx.createImageData(width, height);
  img.data.set(on);
  tctx.putImageData(img, 0, 0);
  return ctx.thumbBufferCanvas.toDataURL();
}

export function refreshActiveBlockThumb(ctx: StudioContext): void {
  const proj = ctx.store.project;
  blockThumbCache.invalidate(proj.meta.blockId);
  const img = ctx.root.querySelector<HTMLImageElement>(`.st-brow[data-bidx="${ctx.store.activeBlockIndex}"] img.st-thumb`);
  if (img) img.src = thumbSrcFor(ctx, proj);
}

export function effectiveStudioBlockType(
  meta: StudioProject['meta'],
  targetVersion: SpaceboxVersionId,
): string {
  const raw = meta.rawType?.trim();
  if (raw && raw !== 'block') return raw;
  if (raw === 'block' && targetVersion === '0.1.6') return 'block';
  if (String(meta.type) === 'cube' && targetVersion === '0.1.6' && raw === 'block') return 'block';
  return String(meta.type || 'cube');
}

export function getStudioAvailableBlockTypes(ctx: StudioContext): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (t: string): void => {
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  };
  const targetVer = ctx.store.targetVersion;
  const activeProj = ctx.store.workspace.projects[ctx.store.activeBlockIndex] ?? ctx.store.workspace.projects[0];
  const curType = activeProj ? effectiveStudioBlockType(activeProj.meta, targetVer) : 'cube';

  if (targetVer === '0.1.5.1' || curType === 'cube') {
    push('cube');
  }
  for (const t of getVersionProfile(targetVer).blockTypes) {
    if (targetVer === '0.1.5.1' && t === 'block' && curType !== 'block') continue;
    push(t);
  }
  if (curType) push(curType);
  return out;
}

export function renderStudioShell(ctx: StudioContext): void {
  const typeOpts = getStudioAvailableBlockTypes(ctx)
    .map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`)
    .join('');
  const starterCards = STUDIO_PRESETS.map((p) => `<button type="button" class="st-tplcard" data-tpl="${p.key}"><b>${escapeHtml(p.label)}</b><small>${escapeHtml(p.summary)}</small></button>`).join('')
    + `<button type="button" class="st-tplcard" data-tpl="__blank"><b>Blank 1x1 Cube</b><small>Clean cube ready for sculpting from scratch</small></button>`;

  ctx.root.innerHTML = `
    <div class="st-header">
      <button id="st-new-block" type="button" class="primary" title="Create a new 3D block from starter presets">+ New Block</button>
      <button id="st-import" type="button" title="Import .bbmodel, .obj, or .png into current block">Import</button>
      <input id="st-in-import" type="file" accept=".bbmodel,.json,.obj,.png" hidden />
      <span class="st-sep"></span>
      <button id="st-undo" type="button" title="Undo (Ctrl+Z)" disabled>Undo</button>
      <button id="st-redo" type="button" title="Redo (Ctrl+Y)" disabled>Redo</button>
      <span class="sp"></span>
      <button id="st-btn-packzip" type="button" class="primary" title="Export full Mod Pack as a Spacebox Extension .zip">Export Mod (.zip)</button>
      <button id="st-btn-zip" type="button" title="Export only active block as Spacebox Extension .zip">Block (.zip)</button>
      <button id="st-btn-obj" type="button" title="Download Wavefront .obj + its texture as one .png">.obj+.png</button>
      <button id="st-btn-bb" type="button" title="Download Blockbench .bbmodel">.bbmodel</button>
    </div>
    <div class="st-main">
      <aside class="st-col">
        <!-- Project Blocks: a module panel (panels/blocks-panel.ts) builds itself in this slot. -->
        <div class="box module-panel" data-module-panel="st-blocks" id="st-blocks-box"></div>
        <!-- Textures: a module panel (panels/textures-panel.ts) builds itself in this slot. -->
        <div class="box module-panel" data-module-panel="st-textures" id="st-tex-box"></div>
      </aside>
      <aside class="st-col" id="st-col-uv"></aside>
      <!-- 3D view: a module panel (panels/viewport-panel.ts) builds itself in this slot. -->
      <div class="st-center" id="st-vp-wrap"></div>
      <aside class="st-col">
        <div class="st-rtabs rb-hook" id="st-rtabs">
          <button type="button" data-rtab="parts" class="on">Parts &amp; Transform</button>
          <button type="button" data-rtab="block">Spacebox Block</button>
        </div>
        <div id="st-pane-parts">
          <!-- Parts Outliner: a module panel (panels/outliner-panel.ts) builds itself in this slot. -->
          <div class="box module-panel" data-module-panel="st-outliner" id="st-outliner-box"></div>
          <!-- Transform: a module panel (panels/transform-panel.ts) builds itself in this slot. -->
          <div class="box module-panel" data-module-panel="st-transform" id="st-transform-box"></div>
        </div>
        <div id="st-pane-block">
          <!-- Spacebox Block: a module panel (panels/block-props-panel.ts) builds itself in this slot. -->
          <div class="box module-panel" data-module-panel="st-blockdef" id="st-blockdef-box"></div>
        </div>
      </aside>
    </div>
    <div id="st-starter-modal" class="st-modal" role="dialog" aria-modal="true" aria-label="New Block Template">
      <div class="st-cardbox">
        <h2>Create a New 3D Block</h2>
        <div class="muted" style="font-size:12px">Pick a starter preset or begin with a blank 1x1 cube.</div>
        <div class="st-cards" id="st-tpl-cards">${starterCards}</div>
        <label style="font-size:12px;display:inline-flex;gap:6px;align-items:center"><input id="st-tpl-append" type="checkbox" checked /> Add into <span id="st-tpl-mod">mechworks</span></label>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px"><button id="st-tpl-cancel" type="button">Cancel</button></div>
      </div>
    </div>
  `;
  // Toggle and segment buttons start with their state in aria-pressed too; setPressed keeps both in step afterwards.
  ctx.root.querySelectorAll<HTMLElement>(STUDIO_TOGGLE_BUTTONS).forEach((b) => {
    b.setAttribute('aria-pressed', String(b.classList.contains('on')));
  });
}

/** Buttons that show an on/off or one-of-several state with the `.on` class. */
const STUDIO_TOGGLE_BUTTONS = [
  '#st-mode button', '#st-vp-tools button', '#st-draw-tools button', '#st-view-layout button',
  '#st-layers button', '#st-uv-layer-pills button', '#st-rtabs button', '#st-cubemap-seg button',
  '#st-3d-quickbar button[data-qop]', '#st-3d-quickbar button[data-qsize]',
  '#st-wire-vis', '#st-grid-vis', '#st-cell-vis', '#st-auto-rot', '#st-prev-state',
].join(', ');
