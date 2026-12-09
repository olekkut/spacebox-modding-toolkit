// Shared state context, types, palette/color helpers, leaf DOM/store queries, and HTML shell
// template for the 3D Model & Texture Studio panel. Pure leaf within src/ui/studio/*.

import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import {
  DEFAULT_GRID_STEPS, GRID_STEP_OPTIONS, ROTATION_SNAP_DEG, STUDIO_BLOCK_TYPES, STUDIO_PRESETS, STUDIO_TEX_SIZES,
  detectCubeMapping, gridStepLabel, isGridSteps, isUnitCubicBox,
  type CubeCrossLayout, type GridStepsPerBlock, type RGBA, type StudioBox, type StudioCylinder, type StudioElement, type StudioFaceName,
  type StudioMesh, type StudioProject, type StudioTexture, type TextureLayer, type UVRectPx, type V3,
} from '../../core/model-studio';
import { BLOCK_FIELD_HELP } from '../../core/spacebox-help';
import { getVersionProfile, type SpaceboxVersionId } from '../../schema/versions';
import {
  SPACEBOX_FACE_LABEL, SPACEBOX_FACE_SHORT, UV_FACES, type CylinderSurface, type UvHandle,
} from '../../core/uv-edit';
import type { SymmetryMode } from '../../core/pixel-paint';
import { escapeHtml } from '../../core/syntax-highlight';
import { BlenderModalTransform, loadStudioKeymap, type StudioKeymapPreset } from '../../studio/keymap';
import type { CompactColorPicker } from '../components/color-picker';
import { iconSvg, ribbonIconSvg } from '../components/icons';
import type { ModHubSection } from '../mod-hub-panel';
import type { StudioStore } from '../studio-store';
import { blockThumbCache } from '../block-thumb-renderer';
import { isStickToSurface } from './surface-placement';
import { setPressed } from './pressed';
import { bridgeStudioState, createStudioState, type StudioState } from './studio-state';

export interface StudioCallbacks {
  onOpenModPack: (section?: ModHubSection) => void;
  onAddToPalette: (project: StudioProject) => void;
  onStatus: (msg: string) => void;
  onError: (msg: string) => void;
  onClose: () => void;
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
  showRawJson: boolean;
  blockFilter: string;
  unitMode: 'px' | 'block';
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
  olClosed: Set<string>;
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
    inspectorTab: 'parts', showRawJson: false, blockFilter: '', unitMode: 'px',
    vpTool: 'translate', gizmoSpace: 'world', snapGrid: snapPrefs.on, gridSteps: snapPrefs.steps, snapInvert: false,
    previewInactive: false,
    autoRotate: false, showCellBounds: true, showMeshWire: false,
    drawTool: 'pencil', viewLayout: 'split', showUvOverlay: true, showTileGuides: true, showPixelGrid: true,
    brushSize: 1, brushOpacity: 1, toolStrength: 0.25, shadeDir: 'lighten',
    fillShapes: false, lockAlpha: false, symmetryMode: 'off', clipToFace: false,
    compareHeld: false, compareSnap: null, compareCrossTex: null,
    colorHex: '#e8a321', canvasZoom: 'fit', colorPicker: null,
    editMode: 'edit', selectedFace: null, selectedCylSurface: 'side', showAllUvs: false, uvDrag: null,
    slotGpu: new Map(), triFaceNames: [], cursor3dMesh: null, hover3dTexel: null, hover2dPx: null,
    paintVisited: null, activeCrossSession: null, panning2d: null, spaceHeld: false, tempOrbitLmb: false,
    floorGrid: null, originHelpers: [], olClosed: new Set(),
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
  q<HTMLButtonElement>(ctx, '#st-undo').disabled = !ctx.store.canUndo('studio');
  q<HTMLButtonElement>(ctx, '#st-redo').disabled = !ctx.store.canRedo('studio');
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
  const sizeOpts = STUDIO_TEX_SIZES.map((s) => `<option value="${s}">${s}x${s}</option>`).join('');
  const swatches = QUICK_PALETTE.map((c) => `<button type="button" class="st-swatch" data-col="${c}" style="background:${c}" title="${c}"></button>`).join('');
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
        <div class="box">
          <div class="st-rowhead"><h2>Project Blocks</h2><small id="st-pack-badge" class="muted">26</small></div>
          <div class="chips rb-hook" style="margin-bottom:5px;">
            <button type="button" data-proxy-click="st-new-block" title="Create a new 3D block from starter presets">+ New</button>
            <button type="button" data-proxy-click="st-import" title="Import .bbmodel, .obj, or .png">Import</button>
            <button type="button" data-proxy-click="st-btn-obj" title="Download Wavefront .obj + its texture as one .png">.obj</button>
            <button type="button" data-proxy-click="st-btn-bb" title="Download Blockbench .bbmodel">.bbmodel</button>
          </div>
          <div class="st-bsearch"><input id="st-block-filter" type="text" placeholder="Search blocks..." /></div>
        </div>
        <div id="st-blocks" class="st-blocks"></div>
        <div class="box" id="st-tex-box">
          <div class="st-rowhead">
            <h2>Textures</h2>
            <span>
              <button id="st-tex-add" type="button" style="padding:2px 6px;font-size:10px" title="Add an empty texture file to this model">+ Add Texture</button>
              <button id="st-tex-import" type="button" style="padding:2px 6px;font-size:10px" title="Add a PNG as a new texture at its own size">Import PNG</button>
            </span>
            <input id="st-tex-in" type="file" accept=".png" hidden />
          </div>
          <div id="st-tex-list" class="dcc-outliner"></div>
          <div class="chips" style="margin-top:4px;">
            <button id="st-tex-assign" type="button" title="Map the selected texture onto the selected surface">Use for face</button>
            <button id="st-tex-assign-all" type="button" title="Map the selected texture onto every surface of the selected part">Use for all</button>
          </div>
        </div>
      </aside>
      <aside class="st-col" id="st-col-uv">
        <div id="st-pane-uv" style="display:flex;flex-direction:column;flex:1;min-height:0">
          <div class="box" style="padding:4px 6px;">
            <div class="st-rowhead" style="margin-bottom:3px;">
              <h2>Texture &amp; UV</h2>
              <div class="seg" id="st-view-layout" title="Switch layout focus: 2D Canvas | Split 2D+3D | 3D Paint">
                <button type="button" data-view="2d">${iconSvg('view2d', 11)} 2D</button>
                <button type="button" data-view="split" class="on">${iconSvg('splitView', 11)} Split</button>
                <button type="button" data-view="3d">${iconSvg('view3d', 11)} 3D</button>
              </div>
              <select id="st-tex-size" title="Texture resolution">${sizeOpts}</select>
            </div>
            <div class="seg st-layers rb-hook" id="st-layers">
              <button type="button" data-layer="on" class="on" title="Daylight Active texture">Active</button>
              <button type="button" data-layer="off" title="Unpowered Inactive texture">Inactive</button>
              <button type="button" data-layer="em" title="Self-illuminated Glow mask">Emissions</button>
            </div>
            <div class="seg st-layers" id="st-uv-layer-pills">
              <button type="button" data-layer="on" class="on" title="Daylight Active layer">Active</button>
              <button type="button" data-layer="off" title="Unpowered Inactive layer">Inactive</button>
              <button type="button" data-layer="em" title="Self-illuminated Glow mask">Emissions</button>
            </div>
          </div>
          <div class="tp-cubebar" id="st-cube-map-bar">
            <span style="font-size:10px;color:var(--dim);font-weight:600;">CUBE MAP</span>
            <div class="seg" id="st-cubemap-seg">
              <button type="button" data-cubemap="single" title="One texture on all six faces. Switching here keeps the Forward face's art (asks first if other faces differ).">1-Face (All)</button>
              <button type="button" data-cubemap="six_face" title="Each face has its own texture, shown on an unfolded cross in the block's real proportions. Switching here copies every face 1:1, nothing is resized.">6-Face Cross</button>
              <button type="button" data-cubemap="custom" title="Free UV rectangles: place each face anywhere on the texture (Box Net, atlases). Switching here keeps the current UVs.">Custom UV</button>
            </div>
          </div>
          <div class="box" id="st-uv-edit-bar" style="padding:5px 6px;">
            <div class="chips" id="st-uv-surfaces" style="margin-bottom:4px;">
              ${UV_FACES.map((f) => `<button type="button" data-uvface="${f}" title="${SPACEBOX_FACE_LABEL[f]} (${f})">${SPACEBOX_FACE_SHORT[f]}</button>`).join('')}
            </div>
            <div class="chips" style="margin-bottom:4px;">
              <button type="button" data-uvact="rot" title="Rotate the face UV by 90 degrees">Rot 90</button>
              <button type="button" data-uvact="flipu" title="Mirror the face UV horizontally">Flip U</button>
              <button type="button" data-uvact="flipv" title="Mirror the face UV vertically">Flip V</button>
              <button type="button" data-uvact="full" title="Map the whole texture onto this surface">Fill</button>
              <select id="st-uv-mode" title="Per-face UV: every face has its own rectangle. Box UV: one unfolded net, dragging moves all faces.">
                <option value="face">Per-face UV</option><option value="box">Box UV</option>
              </select>
            </div>
            <div class="tp-uv-numrow" id="st-uv-numrow">
              <label title="Left pixel X"><span>X</span><input id="st-uv-x" type="number" step="1" /></label>
              <label title="Top pixel Y"><span>Y</span><input id="st-uv-y" type="number" step="1" /></label>
              <label title="Rect width in px"><span>W</span><input id="st-uv-w" type="number" step="1" min="1" /></label>
              <label title="Rect height in px"><span>H</span><input id="st-uv-h" type="number" step="1" min="1" /></label>
            </div>
            <div class="st-uvbar">
              <label><input id="st-uv-all" type="checkbox" /> Show All UVs</label>
              <span id="st-uv-face-info" class="muted mono" style="font-size:10px;"></span>
            </div>
          </div>
          <div class="tp-opts" id="st-paint-opts">
            <label class="tp-paint-only">Px
              <select id="st-brush" style="display:none"><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="5">5</option><option value="8">8</option></select>
              <input id="st-brush-px" type="number" min="1" max="16" value="1" style="width:36px;" title="Brush size (1..16 px)" />
            </label>
            <label class="tp-paint-only">Op <input id="st-opacity" type="range" min="5" max="100" step="5" value="100" /><span id="st-opacity-val" class="mono">100%</span></label>
            <label id="st-strength-wrap" class="tp-paint-only" style="display:none">Str <input id="st-strength" type="range" min="5" max="100" step="5" value="25" /></label>
            <button type="button" id="st-shade-dir" class="tp-paint-only" style="display:none" title="Toggle Lighten / Darken">Lighten</button>
            <label id="st-shape-fill-wrap" class="tp-paint-only" style="display:none"><input id="st-shape-fill" type="checkbox" /> Fill</label>
            <label class="tp-paint-only">Sym <select id="st-sym-mode" title="Mirror symmetry axis"><option value="off">Off</option><option value="h">H</option><option value="v">V</option><option value="quad">Quad</option></select></label>
            <label class="tp-paint-only" title="Preserve transparent pixels"><input id="st-lock-alpha" type="checkbox" /> Lock α</label>
            <label id="st-clip-face-wrap" class="tp-paint-only" title="Restrict brush strokes inside clicked face/UV rect"><input id="st-clip-face" type="checkbox" /> Clip Face</label>
            <label title="Show the parts' UV outlines on the texture"><input id="st-uv-vis" type="checkbox" checked /> UV</label>
            <label title="Show atlas tile guides on the texture"><input id="st-tiles-vis" type="checkbox" checked /> Tiles</label>
            <label><input id="st-grid2d-toggle" type="checkbox" checked /> Grid</label>
            <button type="button" id="st-compare-btn" title="Hold to compare against pre-edit texture">${iconSvg('compare', 11)} Compare</button>
            <label style="margin-left:auto;">Zoom <select id="st-zoom"><option value="fit" selected>Fit</option><option value="1">1x</option><option value="2">2x</option><option value="3">3x</option><option value="4">4x</option><option value="6">6x</option><option value="8">8x</option><option value="12">12x</option><option value="16">16x</option><option value="24">24x</option><option value="32">32x</option></select></label>
          </div>
          <div class="tp-split">
            <div class="tp-rail" id="st-draw-tools">
              <button type="button" data-dtool="pencil" class="on" title="Brush [B]">${iconSvg('brush', 13)}</button>
              <button type="button" data-dtool="glow" title="Glow Pen: Active + Emissions + dimmed Inactive [G]">${iconSvg('glow', 13)}</button>
              <button type="button" data-dtool="eraser" title="Eraser [E]">${iconSvg('eraser', 13)}</button>
              <button type="button" data-dtool="fill" title="Bucket Fill [F]">${iconSvg('fill', 13)}</button>
              <button type="button" data-dtool="line" title="Line [L]">${iconSvg('lineTool', 13)}</button>
              <button type="button" data-dtool="rect" title="Rectangle [R]">${iconSvg('rectTool', 13)}</button>
              <button type="button" data-dtool="circle" title="Circle / Ellipse [O]">${iconSvg('circleTool', 13)}</button>
              <button type="button" data-dtool="shade" title="Lighten / Darken Shading Brush [S]">${iconSvg('shade', 13)}</button>
              <button type="button" data-dtool="noise" title="Noise / Texturize Brush [N]">${iconSvg('noise', 13)}</button>
              <button type="button" data-dtool="eyedropper" title="Eyedropper [I]">${iconSvg('eyedropper', 13)}</button>
              <button type="button" data-dtool="shift" title="Drag to shift/wrap texture pixels">${iconSvg('shift', 13)}</button>
            </div>
            <div class="tp-stage-col">
              <div class="st-canvas-wrap" id="st-canvas-wrap">
                <canvas id="st-canvas"></canvas>
                <div id="st-px-readout" class="muted mono" style="font-size:11px;margin-top:5px;text-align:center;min-height:15px"></div>
              </div>
            </div>
          </div>
          <input id="st-color" type="color" value="${ctx.colorHex}" style="display:none" />
          <div id="st-color-picker-host"></div>
          <div class="box rb-hook" id="st-quickfill-box">
            <div class="st-rowhead">
              <h2>Quick Fill</h2>
              <button id="st-auto-off" type="button" style="padding:2px 6px;font-size:10px" title="Generate dimmed Inactive map from Active layer">Gen Inactive</button>
            </div>
            <div class="chips">
              <button id="st-stamp-bevel" type="button">Bevel</button>
              <button id="st-stamp-rivets" type="button">Rivets</button>
              <button id="st-stamp-hazard" type="button">Hazard</button>
            </div>
          </div>
        </div>
      </aside>
      <div class="st-center" id="st-vp-wrap">
        <div id="st-vp-bar" class="st-vp-bar rb-hook">
          <div class="seg" id="st-mode" title="Edit: parts, faces and UV rectangles. Paint: brushes on the texture and the model.">
            <button type="button" data-mode="edit" class="on">Edit</button>
            <button type="button" data-mode="paint">Paint</button>
          </div>
          <div class="seg" id="st-vp-tools">
            <button type="button" data-vptool="translate" class="on" title="Move selected part [1]">Move</button>
            <button type="button" data-vptool="scale" title="Resize / scale selected part [2]">Resize</button>
            <button type="button" data-vptool="rotate" title="Rotate around Pivot Point [3]">Rotate</button>
            <button type="button" data-vptool="pivot" title="Move Pivot Point without shifting mesh [4]">Pivot</button>
            <button type="button" data-vptool="paint3d" title="Paint directly on 3D surface [5], RMB orbits">Paint 3D</button>
          </div>
        </div>
        <div class="st-vp-cams" id="st-cam-btns">
          <span class="st-snap-ctl" role="group" aria-label="Grid snap">
            <button type="button" id="st-snap-grid" class="${ctx.snapGrid ? 'on' : ''}" aria-pressed="${ctx.snapGrid}" title="${escapeHtml(snapButtonTitle(ctx.snapGrid, ctx.gridSteps))}">Snap</button>
            <select id="st-snap-step" title="Grid step in blocks (1/16 = one texel)" aria-label="Grid step">${GRID_STEP_OPTIONS.map((n) => `<option value="${n}"${n === ctx.gridSteps ? ' selected' : ''}>${gridStepLabel(n)}</option>`).join('')}</select>
          </span>
          <button type="button" id="st-stick" class="${isStickToSurface() ? 'on' : ''}" aria-pressed="${isStickToSurface()}" title="Stick to surface: + Cube and + Cyl wait for a click on a face and place the new part flush on it">Stick</button>
          <button type="button" id="st-gizmo-space" aria-pressed="false" title="Gizmo axes: World. Click or press X for Local">World</button>
          <span class="st-vp-sep"></span>
          <button type="button" data-cam="fit" title="Frame the selected part (Fit)" aria-label="Fit">${ribbonIconSvg('fit', 14)}</button>
          <button type="button" data-cam="front">Front</button>
          <button type="button" data-cam="top">Top</button>
          <button type="button" data-cam="side">Side</button>
          <button type="button" data-cam="iso">Iso</button>
        </div>
        <div class="st-3d-mini" id="st-3d-mini">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:10px;color:var(--dim);">
            <span>Texture</span>
            <button type="button" id="st-3d-back-split" style="padding:0 5px;min-height:16px;font-size:9.5px;">Split</button>
          </div>
          <canvas id="st-mini-canvas" width="96" height="96"></canvas>
        </div>
        <div class="st-3d-quickbar" id="st-3d-quickbar">
          <span>Size</span>
          <button type="button" data-qsize="1" class="on">1</button><button type="button" data-qsize="2">2</button><button type="button" data-qsize="3">3</button><button type="button" data-qsize="5">5</button>
          <span class="st-sep"></span>
          <span>Opacity</span>
          <button type="button" data-qop="1" class="on">100%</button><button type="button" data-qop="0.75">75%</button><button type="button" data-qop="0.5">50%</button>
          <span class="st-sep"></span>
          <div class="st-swatches" style="margin:0;">${swatches}</div>
        </div>
        <div class="st-vp-dock rb-hook" id="st-vp-dock" role="toolbar" aria-label="Viewport display">
          <button type="button" id="st-wire-vis" title="Toggle 3D wireframe overlay">${ribbonIconSvg('wireframe', 14)}Wireframe</button>
          <button type="button" id="st-grid-vis" class="on" title="Floor grid">${ribbonIconSvg('grid', 14)}Grid</button>
          <button type="button" id="st-cell-vis" class="on" title="1x1x1 Spacebox boundary box">${ribbonIconSvg('cellBounds', 14)}Cell Bounds</button>
          <button type="button" id="st-auto-rot" title="Turntable spin">${ribbonIconSvg('turntable', 14)}Turntable</button>
          <button type="button" id="st-prev-state" title="Toggle powered Active vs Inactive texture [T]">State: Active</button>
          <button type="button" id="st-door-test" title="Slide the door open and closed along its MoveDirection" style="display:none">${ribbonIconSvg('door', 14)}Test Open / Close</button>
        </div>
        <div id="st-vp-readout" class="st-vp-readout" style="display:none"></div>
      </div>
      <aside class="st-col">
        <div class="st-rtabs rb-hook" id="st-rtabs">
          <button type="button" data-rtab="parts" class="on">Parts &amp; Transform</button>
          <button type="button" data-rtab="block">Spacebox Block</button>
        </div>
        <div id="st-pane-parts">
          <div class="box">
            <div class="st-rowhead"><h2>Parts Outliner</h2><button id="st-unwrap" type="button" class="rb-hook" style="padding:2px 7px;font-size:11px" title="Give every part its own UV island and keep its current look">Auto-UV</button></div>
            <div class="chips rb-hook">
              <button id="st-add-box" type="button">+ Cube</button><button id="st-add-cyl" type="button">+ Cyl</button>
              <button id="st-dup-el" type="button" title="Duplicate part [Ctrl+D]">Dup</button><button id="st-del-el" type="button" title="Delete part">Del</button>
            </div>
            <div id="st-outliner" class="st-outliner"></div>
          </div>
          <div class="box">
            <div class="st-rowhead"><h2>Transform</h2><select id="st-units"><option value="px">Pixels (16/blk)</option><option value="block">Block Units</option></select></div>
            <div id="st-el-props"></div>
          </div>
        </div>
        <div id="st-pane-block">
          <div class="box">
            <div class="st-rowhead">
              <h2>Block Definition</h2>
              <label style="font-size:11px;display:inline-flex;gap:4px;align-items:center"><input id="st-raw-toggle" type="checkbox" /> Raw JSON</label>
            </div>
            <div id="st-form-fields">
              <label class="f" title="${escapeHtml(BLOCK_FIELD_HELP.ID)}">Block ID <input id="st-blockid" type="text" /></label>
              <label class="f" title="${escapeHtml(BLOCK_FIELD_HELP.Name)}">Name <span class="st-namewrap"><input id="st-name" type="text" maxlength="24" /><small id="st-name-cnt"></small></span></label>
              <label class="f" title="${escapeHtml(BLOCK_FIELD_HELP.Description)}">Description <input id="st-desc" type="text" /></label>
              <label class="f" title="${escapeHtml(BLOCK_FIELD_HELP.Type)}">Type <select id="st-type">${typeOpts}</select></label>
              <div id="st-type-help" class="mh-typehelp" style="margin:2px 0 6px"></div>
              <div class="st-triple" style="grid-template-columns:1fr 1fr">
                <label title="${escapeHtml(BLOCK_FIELD_HELP.Mass)}">Mass <input id="st-mass" type="number" min="1" max="255" /></label>
                <label title="${escapeHtml(BLOCK_FIELD_HELP.Durability)}">Durability <input id="st-dur" type="number" min="1" max="255" /></label>
                <label title="${escapeHtml(BLOCK_FIELD_HELP.PowerToDrill)}">Drill Tier <input id="st-drill" type="number" min="0" max="255" /></label>
                <label title="${escapeHtml(BLOCK_FIELD_HELP.Efficiency)}">Efficiency <input id="st-eff" type="number" min="0.1" max="20" step="0.1" /></label>
              </div>
              <label class="f" title="${escapeHtml(BLOCK_FIELD_HELP.IsTransparent)}"><span>IsTransparent</span><input id="st-transp" type="checkbox" /></label>
              <label class="f" title="${escapeHtml(BLOCK_FIELD_HELP.IsPatch)}"><span>Patch Block</span><input id="st-ispatch" type="checkbox" title="Patch existing Default block vs add Custom block" /></label>
              <label class="f" title="${escapeHtml(BLOCK_FIELD_HELP.Recipe)}"><span>Recipe</span><input id="st-recipe" type="text" placeholder="iron_panels:4, plastic:1" /></label>
            </div>
            <pre id="st-raw-json" class="st-rawjson mono" style="display:none;margin:0;padding:8px;overflow:auto;background:#0a0d13;color:#d6deeb;white-space:pre;"></pre>
            <div id="st-valid" class="st-valid" style="display:none"></div>
          </div>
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
