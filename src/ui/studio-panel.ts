// Intuitive Clean-Room Blockbench + Spacebox 3D Model & Texture Studio UI.
import { createFadingBlockGrid } from './preview/preview-utils';
import { blockCellSize, doorMoveVector, doorTravel } from '../core/block-shapes';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import {
  STUDIO_BLOCK_TYPES,
  STUDIO_PRESETS,
  STUDIO_TEX_SIZES,
  CUBE_CROSS_LAYOUT,
  activeTextureSlotId,
  addTextureSlot,
  allocateElementUv,
  applyBoxNetUnwrap,
  applyCrossBufferToSlots,
  autoUnwrapProject,
  composeCubeCross,
  cubeCrossCellAt,
  detectCubeMapping,
  isUnitCubicBox,
  resizeProjectTexture,
  bakeElementRotation,
  findTextureSlot,
  setActiveTextureSlot,
  switchCubeMapping,
  type StudioBox,
  type StudioCylinder,
  type StudioFaceName,
  type StudioMesh,
  type StudioTexture,
  type StudioTextureSlot,
  buildCustomBlockModZip,
  compileProjectMeshData,
  compileProjectToObj,
  computeElementUvSegments,
  createBoxElement,
  createCylinderElement,
  createPresetProject,
  createStudioTexture,
  decodePngToRgba,
  dimGlowColor,
  duplicateElement,
  elementUvRects,
  encodeLayerPng,
  exportBbmodel,
  getElementBounds,
  getElementWorldCenter,
  importBbmodel,
  layerHasPixels,
  mirrorElementAxis,
  parseObjToStudioMesh,
  readPixel,
  setElementPivot,
  setElementPosition,
  setElementSize,
  snapBlock,
  stampBevel,
  stampHazardStripes,
  stampRivets,
  translateElementBy,
  validateStudioProject,
  type AxisName,
  type CubeMappingMode,
  type RGBA,
  type StudioBlockType,
  type StudioElement,
  type StudioIngredient,
  type StudioPresetKey,
  type StudioProject,
  type StudioTexSize,
  type TextureLayer,
  type UVRectPx,
  type V3,
} from '../core/model-studio';
import { BLOCK_FIELD_HELP, BLOCK_TYPE_HELP } from '../core/spacebox-help';
import {
  CYLINDER_SURFACES,
  SPACEBOX_FACE_LABEL,
  SPACEBOX_FACE_SHORT,
  UV_FACES,
  UV_FACE_LETTER,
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
} from '../core/uv-edit';
import {
  applyShapeTool,
  bucketFill,
  previewShapePixels,
  shiftTexturePixels,
  stampBrushDab,
  strokeBrushLine,
  type PixelPaintOpts,
  type PixelTool,
  type SymmetryMode,
} from '../core/pixel-paint';
import { CompactColorPicker } from './components/color-picker';
import { decode as decodePng } from 'fast-png';
import { iconSvg, ribbonIconSvg, treeIconSvg } from './components/icons';
import {
  buildWorkspaceZip,
  splitMeshComponents,
  type StudioWorkspace,
} from '../core/studio-workspace';
import type { ModHubSection } from './mod-hub-panel';
import { StudioStore } from './studio-store';
import { blockThumbCache } from './block-thumb-renderer';
import { Splitter, attachCollapsibleBoxes, attachNumericScrubbing } from './components/splitter';
import { graphicsAntialias, loadGraphicsPrefs, trackRenderer } from './components/graphics-prefs';
import { highlightJsonHtml } from '../core/syntax-highlight';
import {
  BlenderModalTransform,
  isEditableTarget,
  loadStudioKeymap,
  onStudioKeymapChange,
  resolveStudioKeyAction,
  type BlenderCameraView,
  type ElementTransformSnapshot,
  type ModalTransformDelta,
  type StudioKeymapPreset,
} from '../studio/keymap';

export interface StudioCallbacks {
  onOpenModPack: (section?: ModHubSection) => void;
  onAddToPalette: (project: StudioProject) => void;
  onStatus: (msg: string) => void;
  onError: (msg: string) => void;
  onClose: () => void;
}

type ViewportTool = 'translate' | 'scale' | 'rotate' | 'pivot' | 'paint3d';
type DrawTool = 'pencil' | 'glow' | 'eraser' | 'fill' | 'line' | 'rect' | 'circle' | 'shade' | 'noise' | 'eyedropper' | 'shift';
type ViewLayoutMode = '2d' | 'split' | '3d';
type InspectorTab = 'parts' | 'block';

const QUICK_PALETTE: readonly string[] = [
  '#525a66', '#8692a6', '#c6d0de', '#232730',
  '#e8a321', '#d95b2b', '#ff8c24', '#ffd83d',
  '#30e0ff', '#5ec27a', '#68f848', '#e04850',
];

const ZOOM_STEPS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32] as const;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const hexToRgba = (hex: string): RGBA => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [232, 163, 33, 255];
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
};
const rgbaToHex = (c: RGBA): string =>
  '#' + [c[0], c[1], c[2]].map((v) => v.toString(16).padStart(2, '0')).join('');

function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function cloneElement(el: StudioElement): StudioElement {
  return JSON.parse(JSON.stringify(el)) as StudioElement;
}

function hasTranslucentAlpha(buf: Uint8Array): boolean {
  for (let i = 3; i < buf.length; i += 4) {
    const a = buf[i]!;
    if (a > 0 && a < 250) return true;
  }
  return false;
}

export class ModelStudioPanel {
  private get workspace(): StudioWorkspace { return this.store.workspace; }
  private get activeBlockIndex(): number { return this.store.activeBlockIndex; }
  private set activeBlockIndex(v: number) { this.store.activeBlockIndex = v; }
  private get selectedId(): string | null { return this.store.selectedPartId; }
  private set selectedId(v: string | null) { this.store.selectedPartId = v; }
  private get activeLayer(): TextureLayer { return this.store.activeLayer; }
  private set activeLayer(v: TextureLayer) { this.store.activeLayer = v; }
  private get undoMap() { return this.store.undoMap; }

  private inspectorTab: InspectorTab = 'parts';
  private showRawJson = false;
  private blockFilter = '';
  private unitMode: 'px' | 'block' = 'px';

  private vpTool: ViewportTool = 'translate';
  private gizmoSpace: 'world' | 'local' = 'world';
  private snapGrid = true;
  private previewInactive = false;
  private autoRotate = false;
  private showCellBounds = true;
  private showMeshWire = false;

  private drawTool: DrawTool = 'pencil';
  private viewLayout: ViewLayoutMode = 'split';
  private showUvOverlay = true;
  private showTileGuides = true;
  private showPixelGrid = true;
  private brushSize = 1;
  private brushOpacity = 1;
  private toolStrength = 0.25;
  private shadeDir: 'lighten' | 'darken' = 'lighten';
  private fillShapes = false;
  private lockAlpha = false;
  private symmetryMode: SymmetryMode = 'off';
  private clipToFace = false;
  private compareHeld = false;
  private compareSnap: { blockIdx: number; slotId: string; tex: StudioTexture } | null = null;
  private compareCrossTex: StudioTexture | null = null;
  private colorHex = '#e8a321';
  private canvasZoom: number | 'fit' = 'fit';
  private colorPicker: CompactColorPicker | null = null;

  // Edit / Paint mode, surface selection (box / cylinder / mesh) and UV dragging
  private editMode: 'edit' | 'paint' = 'edit';
  private selectedFace: StudioFaceName | null = null;
  private selectedCylSurface: CylinderSurface = 'side';
  private showAllUvs = false;
  private uvDrag:
    | { kind: 'box'; face: StudioFaceName; handle: UvHandle; start: [number, number]; startEl: StudioBox }
    | { kind: 'cylinder'; surface: CylinderSurface; handle: UvHandle; start: [number, number]; startEl: StudioCylinder }
    | { kind: 'mesh'; handle: UvHandle; start: [number, number]; startEl: StudioMesh }
    | null = null;
  private slotGpu = new Map<string, { mat: THREE.MeshStandardMaterial; on: THREE.DataTexture; off: THREE.DataTexture; em: THREE.DataTexture }>();
  private triFaceNames: string[] = [];
  private cursor3dMesh: THREE.LineLoop | null = null;
  private hover3dTexel: { slotId: string; px: number; py: number; face: string } | null = null;
  private hover2dPx: [number, number] | null = null;
  private paintVisited: Set<number> | null = null;
  private activeCrossSession: { faceSize: number; tex: StudioTexture; clipRect?: UVRectPx } | null = null;
  private panning2d: { startX: number; startY: number; scrollLeft: number; scrollTop: number } | null = null;
  private spaceHeld = false;
  private tempOrbitLmb = false;
  private floorGrid: THREE.Object3D | null = null;
  /** Origin axes + front arrow (toggled from the outliner's Origin row). */
  private originHelpers: THREE.Object3D[] = [];
  /** Collapsed outliner nodes ('root', 'tex', 'geo'). */
  private olClosed = new Set<string>();

  // Three.js viewport state
  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(45, 1, 0.05, 50);
  private orbit!: OrbitControls;
  private transform!: TransformControls;
  private transformProxy = new THREE.Object3D();
  private boundsGroup = new THREE.Group();
  private meshGroup = new THREE.Group();
  private mainMesh: THREE.Mesh | null = null;
  private modelWire: THREE.LineSegments | null = null;
  private selWire: THREE.LineSegments | null = null;
  private pivotMarker!: THREE.Mesh;
  private triElementIds: string[] = [];
  private triTextureIds: string[] = [];
  private raycaster = new THREE.Raycaster();
  private texOn!: THREE.DataTexture;
  private texOff!: THREE.DataTexture;
  private texEm!: THREE.DataTexture;
  private mat!: THREE.MeshStandardMaterial;
  private raf = 0;
  private resizeObs: ResizeObserver | null = null;

  // Offscreen reusable canvases for crisp instant compositing
  private pxBufferCanvas = document.createElement('canvas');
  private thumbBufferCanvas = document.createElement('canvas');

  // Drag / pointer baselines
  private vpDownAt: [number, number] | null = null;
  private dragStartPos = new THREE.Vector3();
  private dragStartSize: V3 = [0, 0, 0];
  private dragBaseElement: StudioElement | null = null;
  private dragPivotSnapshot = false;
  private pendingPaintUndo = false;
  private painting3d = false;
  private painting2d = false;
  private shapeStartPx: [number, number] | null = null;
  private lastPaintPx: [number, number] | null = null;
  private last3dPx: [number, number] | null = null;
  private mounted = false;
  private active = false;
  private selfNotifying = false;

  // Centralized 3D Studio keymap & Blender modal transform state
  private keymapPreset: StudioKeymapPreset = loadStudioKeymap();
  private modalTransform = new BlenderModalTransform();
  private axisGuideGroup: THREE.Group | null = null;
  private lastClientPointer = { x: 0, y: 0 };
  private suppressNextContextMenu = false;
  private unsubKeymap: (() => void) | null = null;
  private unsubStore: (() => void) | null = null;
  private disposed = false;
  private boundKeyDown: ((e: KeyboardEvent) => void) | null = null;
  private boundKeyUp: ((e: KeyboardEvent) => void) | null = null;
  private boundPointerUp: (() => void) | null = null;
  private boundPointerMove: ((e: PointerEvent) => void) | null = null;

  constructor(private root: HTMLElement, private store: StudioStore, private cb: StudioCallbacks) {}

  private get project(): StudioProject {
    return this.store.project;
  }

  private hasBlockingModalOpen(): boolean {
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

  private startRenderLoop(): void {
    if (this.raf || !this.active || this.disposed || !this.mounted) return;
    const tick = () => {
      this.raf = 0;
      if (!this.active || this.disposed) return;
      this.updateDoorTest();
      if (this.autoRotate) this.orbit.update();
      this.renderer.render(this.scene, this.camera);
      if (this.active && !this.disposed) {
        this.raf = requestAnimationFrame(tick);
      }
    };
    this.raf = requestAnimationFrame(tick);
  }

  setActive(visible: boolean) {
    if (this.disposed) return;
    this.active = visible;
    if (!visible) {
      if (this.raf) {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      }
      if (this.modalTransform.active) this.cancelModalTransform();
      return;
    }
    if (!this.mounted) {
      this.renderShell();
      this.initThree();
      this.bindEvents();
      this.attachSplitters();
      attachCollapsibleBoxes(this.root);
      attachNumericScrubbing(this.root);
      this.unsubStore = this.store.subscribe((kind) => {
        if (this.selfNotifying || !this.active || !this.mounted || this.disposed || kind === 'saved') return;
        if (kind === 'workspace') blockThumbCache.invalidate();
        else if (kind === 'meta' || kind === 'paint') blockThumbCache.invalidate(this.project.meta.blockId);
        this.allocateGpuTextures();
        this.syncLayerButtons();
        this.syncAll();
      });
      this.mounted = true;
      this.captureCompareSnap();
    }
    this.allocateGpuTextures();
    this.syncLayerButtons();
    this.resizeViewport();
    this.syncAll();
    this.renderer.render(this.scene, this.camera);
    this.startRenderLoop();
  }

  /** Switches the studio straight into texture painting mode (used by Mod IDE "Paint Texture"). */
  public enterPaintMode(layer?: TextureLayer): void {
    if (layer) this.setActiveLayer(layer);
    this.setEditMode('paint');
    if (this.viewLayout === '3d') this.setViewLayout('split');
  }

  open() {
    this.setActive(true);
  }

  close() {
    this.setActive(false);
    this.cb.onClose();
  }

  private syncLayerButtons() {
    for (const sel of ['#st-layers button', '#st-uv-layer-pills button']) {
      this.root.querySelectorAll(sel).forEach((b) =>
        b.classList.toggle('on', (b as HTMLButtonElement).dataset.layer === this.activeLayer),
      );
    }
  }

  private emitStoreChange(kind: 'workspace' | 'block' | 'meta' | 'paint') {
    this.selfNotifying = true;
    try { this.store.notify(kind); } finally { this.selfNotifying = false; }
  }

  private q<T extends HTMLElement>(sel: string): T {
    return this.root.querySelector(sel) as T;
  }

  private renderShell() {
    const typeOpts = STUDIO_BLOCK_TYPES.map((t) => `<option value="${t}">${t}</option>`).join('');
    const sizeOpts = STUDIO_TEX_SIZES.map((s) => `<option value="${s}">${s}x${s}</option>`).join('');
    const swatches = QUICK_PALETTE.map((c) =>
      `<button type="button" class="st-swatch" data-col="${c}" style="background:${c}" title="${c}"></button>`,
    ).join('');
    const starterCards = STUDIO_PRESETS.map((p) =>
      `<button type="button" class="st-tplcard" data-tpl="${p.key}"><b>${esc(p.label)}</b><small>${esc(p.summary)}</small></button>`,
    ).join('') +
      `<button type="button" class="st-tplcard" data-tpl="__blank"><b>Blank 1x1 Cube</b><small>Clean cube ready for sculpting from scratch</small></button>`;

    this.root.innerHTML = `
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
        <button id="st-btn-obj" type="button" title="Download Wavefront .obj + active .png">.obj+.png</button>
        <button id="st-btn-bb" type="button" title="Download Blockbench .bbmodel">.bbmodel</button>
      </div>
      <div class="st-main">
        <!-- Col 1: Mod Pack Explorer -->
        <aside class="st-col">
          <div class="box">
            <div class="st-rowhead">
              <h2>Project Blocks</h2>
              <small id="st-pack-badge" class="muted">26</small>
            </div>
            <div class="chips rb-hook" style="margin-bottom:5px;">
              <button type="button" data-proxy-click="st-new-block" title="Create a new 3D block from starter presets">+ New</button>
              <button type="button" data-proxy-click="st-import" title="Import .bbmodel, .obj, or .png">Import</button>
              <button type="button" data-proxy-click="st-btn-obj" title="Download Wavefront .obj + active .png">.obj</button>
              <button type="button" data-proxy-click="st-btn-bb" title="Download Blockbench .bbmodel">.bbmodel</button>
            </div>
            <div class="st-bsearch">
              <input id="st-block-filter" type="text" placeholder="Search blocks..." />
            </div>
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

        <!-- Col 2: 2D/Unfolded UV & Pixel Texture Painter (hidden in 3D focus mode / ribbon UV Pane) -->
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

            <!-- Cubic Block Mapping Selector (shown for single cubic blocks) -->
            <div class="tp-cubebar" id="st-cube-map-bar">
              <span style="font-size:10px;color:var(--dim);font-weight:600;">CUBE MAP</span>
              <div class="seg" id="st-cubemap-seg">
                <button type="button" data-cubemap="single" title="One texture applied to all 6 faces (All)">1-Face (All)</button>
                <button type="button" data-cubemap="six_face" title="Unfolded 4x3 cross: paint Up, Down, Left, Right, Forward, Back">6-Face Cross</button>
                <button type="button" data-cubemap="custom" title="Custom Box Net / per-face UVs">Custom UV</button>
              </div>
            </div>

            <!-- Edit Mode UV Surface / Island Bar -->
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
                  <option value="face">Per-face UV</option>
                  <option value="box">Box UV</option>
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

            <!-- Contextual Brush & View Options Strip -->
            <div class="tp-opts" id="st-paint-opts">
              <label>Px
                <select id="st-brush" style="display:none"><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="5">5</option><option value="8">8</option></select>
                <input id="st-brush-px" type="number" min="1" max="16" value="1" style="width:36px;" title="Brush size (1..16 px)" />
              </label>
              <label>Op <input id="st-opacity" type="range" min="5" max="100" step="5" value="100" /><span id="st-opacity-val" class="mono">100%</span></label>
              <label id="st-strength-wrap" style="display:none">Str <input id="st-strength" type="range" min="5" max="100" step="5" value="25" /></label>
              <button type="button" id="st-shade-dir" style="display:none" title="Toggle Lighten / Darken">Lighten</button>
              <label id="st-shape-fill-wrap" style="display:none"><input id="st-shape-fill" type="checkbox" /> Fill</label>
              <label>Sym
                <select id="st-sym-mode" title="Mirror symmetry axis">
                  <option value="off">Off</option>
                  <option value="h">H</option>
                  <option value="v">V</option>
                  <option value="quad">Quad</option>
                </select>
              </label>
              <label title="Preserve transparent pixels"><input id="st-lock-alpha" type="checkbox" /> Lock α</label>
              <label id="st-clip-face-wrap" title="Restrict brush strokes inside clicked face/UV rect"><input id="st-clip-face" type="checkbox" /> Clip Face</label>
              <label><input id="st-uv-vis" type="checkbox" checked /> UV</label>
              <label><input id="st-tiles-vis" type="checkbox" checked /> Tiles</label>
              <label><input id="st-grid2d-toggle" type="checkbox" checked /> Grid</label>
              <button type="button" id="st-compare-btn" title="Hold to compare against pre-edit texture">${iconSvg('compare', 11)} Compare</button>
              <label style="margin-left:auto;">Zoom
                <select id="st-zoom"><option value="fit" selected>Fit</option><option value="1">1x</option><option value="2">2x</option><option value="3">3x</option><option value="4">4x</option><option value="6">6x</option><option value="8">8x</option><option value="12">12x</option><option value="16">16x</option><option value="24">24x</option><option value="32">32x</option></select>
              </label>
            </div>

            <!-- Split layout: Left Vertical Tool Rail + Center Interactive 2D/Cross Canvas -->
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

            <!-- Docked HSV Color Picker + Swatches -->
            <input id="st-color" type="color" value="${this.colorHex}" style="display:none" />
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

        <!-- Col 3: Hero Interactive 3D Viewport -->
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
            <div class="seg">
              <button type="button" id="st-gizmo-space" title="Toggle World / Local gizmo axes [X]">World</button>
              <button type="button" id="st-snap-grid" class="on" title="Snap transforms to 1/32 block increments">Snap</button>
            </div>
          </div>
          <div class="st-vp-cams" id="st-cam-btns" title="Camera">
            <button type="button" data-cam="iso" title="Home (isometric)">${ribbonIconSvg('home', 14)}</button>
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
            <button type="button" data-qsize="1" class="on">1</button>
            <button type="button" data-qsize="2">2</button>
            <button type="button" data-qsize="3">3</button>
            <button type="button" data-qsize="5">5</button>
            <span class="st-sep"></span>
            <span>Opacity</span>
            <button type="button" data-qop="1" class="on">100%</button>
            <button type="button" data-qop="0.75">75%</button>
            <button type="button" data-qop="0.5">50%</button>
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

        <!-- Col 4: Parts Outliner + Full Blockbench Transform + Spacebox Definition -->
        <aside class="st-col">
          <div class="st-rtabs rb-hook" id="st-rtabs">
            <button type="button" data-rtab="parts" class="on">Parts &amp; Transform</button>
            <button type="button" data-rtab="block">Spacebox Block</button>
          </div>

          <div id="st-pane-parts">
            <div class="box">
              <div class="st-rowhead">
                <h2>Parts Outliner</h2>
                <button id="st-unwrap" type="button" class="rb-hook" style="padding:2px 7px;font-size:11px" title="Give every part its own UV island and keep its current look">Auto-UV</button>
              </div>
              <div class="chips rb-hook">
                <button id="st-add-box" type="button">+ Cube</button>
                <button id="st-add-cyl" type="button">+ Cyl</button>
                <button id="st-dup-el" type="button" title="Duplicate part [Ctrl+D]">Dup</button>
                <button id="st-del-el" type="button" title="Delete part">Del</button>
              </div>
              <div id="st-outliner" class="st-outliner"></div>
            </div>
            <div class="box">
              <div class="st-rowhead">
                <h2>Transform</h2>
                <select id="st-units"><option value="px">Pixels (16/blk)</option><option value="block">Block Units</option></select>
              </div>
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
                <label class="f" title="${esc(BLOCK_FIELD_HELP.ID)}">Block ID <input id="st-blockid" type="text" /></label>
                <label class="f" title="${esc(BLOCK_FIELD_HELP.Name)}">Name <span class="st-namewrap"><input id="st-name" type="text" maxlength="24" /><small id="st-name-cnt"></small></span></label>
                <label class="f" title="${esc(BLOCK_FIELD_HELP.Description)}">Description <input id="st-desc" type="text" /></label>
                <label class="f" title="${esc(BLOCK_FIELD_HELP.Type)}">Type <select id="st-type">${typeOpts}</select></label>
                <div id="st-type-help" class="mh-typehelp" style="margin:2px 0 6px"></div>
                <div class="st-triple" style="grid-template-columns:1fr 1fr">
                  <label title="${esc(BLOCK_FIELD_HELP.Mass)}">Mass <input id="st-mass" type="number" min="1" max="255" /></label>
                  <label title="${esc(BLOCK_FIELD_HELP.Durability)}">Durability <input id="st-dur" type="number" min="1" max="255" /></label>
                  <label title="${esc(BLOCK_FIELD_HELP.PowerToDrill)}">Drill Tier <input id="st-drill" type="number" min="0" max="255" /></label>
                  <label title="${esc(BLOCK_FIELD_HELP.Efficiency)}">Efficiency <input id="st-eff" type="number" min="0.1" max="20" step="0.1" /></label>
                </div>
                <label class="f" title="${esc(BLOCK_FIELD_HELP.IsTransparent)}"><span>IsTransparent</span><input id="st-transp" type="checkbox" /></label>
                <label class="f" title="${esc(BLOCK_FIELD_HELP.IsPatch)}"><span>Patch Block</span><input id="st-ispatch" type="checkbox" title="Patch existing Default block vs add Custom block" /></label>
                <label class="f" title="${esc(BLOCK_FIELD_HELP.Recipe)}"><span>Recipe</span><input id="st-recipe" type="text" placeholder="iron_panels:4, plastic:1" /></label>
              </div>
              <pre id="st-raw-json" class="st-rawjson mono" style="display:none;margin:0;padding:8px;overflow:auto;background:#0a0d13;color:#d6deeb;white-space:pre;"></pre>
              <div id="st-valid" class="st-valid" style="display:none"></div>
            </div>
          </div>
        </aside>
      </div>

      <!-- Starter Template Modal -->
      <div id="st-starter-modal" class="st-modal" role="dialog" aria-modal="true" aria-label="New Block Template">
        <div class="st-cardbox">
          <h2>Create a New 3D Block</h2>
          <div class="muted" style="font-size:12px">Pick a starter preset or begin with a blank 1x1 cube.</div>
          <div class="st-cards" id="st-tpl-cards">${starterCards}</div>
          <label style="font-size:12px;display:inline-flex;gap:6px;align-items:center">
            <input id="st-tpl-append" type="checkbox" checked /> Add into <span id="st-tpl-mod">mechworks</span>
          </label>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px">
            <button id="st-tpl-cancel" type="button">Cancel</button>
          </div>
        </div>
      </div>
    `;
  }

  private initThree() {
    const wrap = this.q<HTMLElement>('#st-vp-wrap');
    this.renderer = new THREE.WebGLRenderer({ antialias: graphicsAntialias(), preserveDrawingBuffer: true });
    trackRenderer(this.renderer);
    wrap.insertBefore(this.renderer.domElement, wrap.firstChild);

    this.scene.background = new THREE.Color(0x141416);
    this.camera.position.set(1.3, 1.05, 1.55);

    this.scene.add(new THREE.AmbientLight(0xffffff, 1.45));
    const key = new THREE.DirectionalLight(0xffffff, 1.85);
    key.position.set(2, 3, 2);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xc8c8d4, 0.75);
    fill.position.set(-2, -1, -2);
    this.scene.add(fill);

    // 1x1x1 Spacebox boundary wireframe + floor grid + +Z front arrow
    const bounds = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
      new THREE.LineBasicMaterial({ color: 0x484854, transparent: true, opacity: 0.85 }),
    );
    // Fading 1:1 grid: one cell is one block, 1/16 pixel subdivisions inside the block footprint, flush with the floor.
    const fading = createFadingBlockGrid({ radius: 5, pixelSubdivisions: true });
    const grid = fading.mesh;
    grid.position.y = -0.5005;
    this.floorGrid = grid;
    const axes = new THREE.AxesHelper(0.55);
    axes.position.set(-0.5, -0.5, -0.5);
    const frontArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -0.5, 0.52), 0.35, 0xe8a321, 0.11, 0.07);
    this.boundsGroup.add(bounds, grid, axes, frontArrow);
    this.originHelpers = [axes, frontArrow];
    this.scene.add(this.boundsGroup);

    // Pivot point indicator orb
    this.pivotMarker = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0x30e0ff, depthTest: false, transparent: true, opacity: 0.92 }),
    );
    this.pivotMarker.renderOrder = 20;
    this.scene.add(this.pivotMarker);

    this.transformProxy.rotation.order = 'ZYX'; // Matches rotatePointDeg (Rx -> Ry -> Rz = Rz * Ry * Rx)
    this.scene.add(this.meshGroup);
    this.scene.add(this.transformProxy);

    this.axisGuideGroup = new THREE.Group();
    this.axisGuideGroup.visible = false;
    this.scene.add(this.axisGuideGroup);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enableDamping = false;
    this.orbit.autoRotateSpeed = 2.2;
    this.applyOrbitKeymap(false);
    this.unsubKeymap?.();
    this.unsubKeymap = onStudioKeymapChange((preset) => {
      this.keymapPreset = preset;
      if (this.modalTransform.active) this.cancelModalTransform();
      this.applyOrbitKeymap(false);
    });

    this.transform = new TransformControls(this.camera, this.renderer.domElement);
    this.transform.setSize(0.75);
    this.scene.add(this.transform.getHelper());
    this.transform.addEventListener('dragging-changed', (ev) => {
      const dragging = Boolean((ev as { value?: unknown }).value);
      this.orbit.enabled = !dragging;
      if (dragging) {
        this.pushUndo();
        const el = this.selectedElement();
        this.dragStartPos.copy(this.transformProxy.position);
        this.dragBaseElement = el ? cloneElement(el) : null;
        this.dragStartSize = el ? getElementBounds(el).size : [0, 0, 0];
        this.dragPivotSnapshot = this.vpTool === 'pivot';
        this.transformProxy.scale.set(1, 1, 1);
      } else {
        this.dragBaseElement = null;
        this.dragPivotSnapshot = false;
        this.transformProxy.scale.set(1, 1, 1);
        this.syncTransformGizmo();
        this.renderElementProps();
        this.renderCanvas2d();
        this.emitStoreChange('paint');
      }
    });
    this.transform.addEventListener('objectChange', () => this.applyTransformDrag());

    this.allocateGpuTextures();
    this.mat = new THREE.MeshStandardMaterial({
      map: this.texOn,
      emissiveMap: this.texEm,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 1.0,
      roughness: 0.78,
      metalness: 0.14,
      transparent: false,
      alphaTest: 0.5,
    });

    const curGeo = new THREE.BufferGeometry();
    curGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0],
        3,
      ),
    );
    this.cursor3dMesh = new THREE.LineLoop(
      curGeo,
      new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.95 }),
    );
    this.cursor3dMesh.renderOrder = 25;
    this.cursor3dMesh.visible = false;
    this.scene.add(this.cursor3dMesh);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObs = new ResizeObserver(() => this.resizeViewport());
      this.resizeObs.observe(wrap);
    }
  }

  // ---- door test: arrow + dashed open position, and an animated slide of the whole model ----
  private doorGizmo: THREE.Group | null = null;
  private doorVec: THREE.Vector3 | null = null;
  private doorTravelBlocks = 1;
  private doorProgress = 0;
  private doorTarget = 0;
  private doorSpeed = 1.5;
  private doorLast = 0;

  private refreshDoorGizmo(): void {
    if (this.doorGizmo) {
      this.boundsGroup.remove(this.doorGizmo);
      this.doorGizmo.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); (m.material as THREE.Material | undefined)?.dispose?.(); });
      this.doorGizmo = null;
    }
    this.doorVec = null;
    this.doorProgress = 0;
    this.doorTarget = 0;
    this.meshGroup.position.set(0, 0, 0);
    const meta = this.project.meta;
    const isDoor = !!meta.door || (meta.rawType ?? '').toLowerCase() === 'door' || meta.type === 'door';
    const btn = this.root.querySelector('#st-door-test') as HTMLElement | null;
    if (btn) btn.style.display = isDoor ? '' : 'none';
    if (!isDoor) return;
    const door = (meta.door ?? {}) as Record<string, unknown>;
    const vec = doorMoveVector(String(door.MoveDirection ?? 'Right'), meta.frontDirection);
    const cells = blockCellSize(meta);
    const dir = new THREE.Vector3(vec[0], vec[1], vec[2]).normalize();
    const travel = doorTravel(cells, vec);
    // The model is centred on the origin; its extent is (cells.x, cells.y, cells.z) when the size is baked into it.
    const g = new THREE.Group();
    const half = (Math.abs(vec[0]) * cells.x + Math.abs(vec[1]) * cells.y + Math.abs(vec[2]) * cells.z) / 2;
    g.add(new THREE.ArrowHelper(dir, new THREE.Vector3(0, 0, 0), half + travel * 0.6 + 0.3, 0xe8a321, 0.18, 0.12));
    const box = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(cells.x, cells.y, cells.z)),
      new THREE.LineDashedMaterial({ color: 0xe8a321, dashSize: 0.08, gapSize: 0.06 }),
    );
    box.computeLineDistances();
    box.position.copy(dir).multiplyScalar(travel);
    g.add(box);
    this.boundsGroup.add(g);
    this.doorGizmo = g;
    this.doorVec = dir;
    this.doorTravelBlocks = travel;
    this.doorSpeed = Math.max(0.1, Number(door.Speed ?? 1.5) || 1.5);
  }

  private toggleDoorTest(): void {
    if (!this.doorVec) return;
    this.doorTarget = this.doorTarget > 0.5 ? 0 : 1;
    const d = (this.project.meta.door ?? {}) as Record<string, unknown>;
    const snd = this.doorTarget === 1 ? d.OpenSound : d.CloseSound;
    if (typeof snd === 'string' && snd) void this.store.playSoundKey(snd);
  }

  private updateDoorTest(): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - (this.doorLast || now)) / 1000);
    this.doorLast = now;
    if (!this.doorVec) return;
    const step = (this.doorSpeed / this.doorTravelBlocks) * dt;
    if (this.doorProgress < this.doorTarget) this.doorProgress = Math.min(this.doorTarget, this.doorProgress + step);
    else if (this.doorProgress > this.doorTarget) this.doorProgress = Math.max(this.doorTarget, this.doorProgress - step);
    this.meshGroup.position.copy(this.doorVec).multiplyScalar(this.doorTravelBlocks * this.doorProgress);
  }

  private historyForCurrent() {
    return this.store.historyForCurrent();
  }

  private pushUndo() {
    this.store.pushUndo();
    this.store.dirty = true;
    this.updateUndoButtons();
  }

  private undo() {
    if (!this.store.undo('studio')) return;
    blockThumbCache.invalidate();
    this.allocateGpuTextures();
    this.syncAll();
    this.refreshActiveBlockThumb();
    this.emitStoreChange('workspace');
  }

  private redo() {
    if (!this.store.redo('studio')) return;
    blockThumbCache.invalidate();
    this.allocateGpuTextures();
    this.syncAll();
    this.refreshActiveBlockThumb();
    this.emitStoreChange('workspace');
  }

  private updateUndoButtons() {
    this.q<HTMLButtonElement>('#st-undo').disabled = !this.store.canUndo('studio');
    this.q<HTMLButtonElement>('#st-redo').disabled = !this.store.canRedo('studio');
  }

  private allocateGpuTextures() {
    const { width, height, on, off, em } = this.project.texture;
    this.texOn?.dispose();
    this.texOff?.dispose();
    this.texEm?.dispose();
    const make = (buf: Uint8Array) => {
      const t = new THREE.DataTexture(buf, width, height, THREE.RGBAFormat);
      t.magFilter = THREE.NearestFilter;
      t.minFilter = THREE.NearestFilter;
      t.flipY = true;
      t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };
    this.texOn = make(on);
    this.texOff = make(off);
    this.texEm = make(em);
    for (const t of [this.texOn, this.texOff, this.texEm]) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
    this.rebuildSlotGpu();
    if (this.mat) this.syncMaterialPreview();
  }

  private syncGpuTextures() {
    const p = this.project.texture;
    if (this.texOn.image.width !== p.width || this.texOn.image.height !== p.height) {
      this.allocateGpuTextures();
      return;
    }
    (this.texOn.image as { data: Uint8Array }).data = p.on;
    (this.texOff.image as { data: Uint8Array }).data = p.off;
    (this.texEm.image as { data: Uint8Array }).data = p.em;
    this.texOn.needsUpdate = true;
    this.texOff.needsUpdate = true;
    this.texEm.needsUpdate = true;
    for (const slot of this.project.textures ?? []) {
      if (slot === this.project.texture) continue;
      const g = this.slotGpu.get(slot.id);
      if (!g || g.on.image.width !== slot.width || g.on.image.height !== slot.height) {
        this.allocateGpuTextures();
        return;
      }
      (g.on.image as { data: Uint8Array }).data = slot.on;
      (g.off.image as { data: Uint8Array }).data = slot.off;
      (g.em.image as { data: Uint8Array }).data = slot.em;
      g.on.needsUpdate = true;
      g.off.needsUpdate = true;
      g.em.needsUpdate = true;
    }
    this.syncMaterialPreview();
  }

  private syncMaterialPreview() {
    const inactive = this.previewInactive && layerHasPixels(this.project.texture, 'off');
    const activeBuf = inactive ? this.project.texture.off : this.project.texture.on;
    const semi = hasTranslucentAlpha(activeBuf);
    this.mat.map = inactive ? this.texOff : this.texOn;
    this.mat.emissiveMap = inactive ? null : this.texEm;
    this.mat.emissiveIntensity = inactive ? 0 : 1.0;
    this.mat.transparent = semi;
    this.mat.alphaTest = semi ? 0.02 : 0.5;
    this.mat.needsUpdate = true;
    for (const slot of this.project.textures ?? []) {
      const g = this.slotGpu.get(slot.id);
      if (!g) continue;
      const off = this.previewInactive && layerHasPixels(slot, 'off');
      g.mat.map = off ? g.off : g.on;
      g.mat.emissiveMap = off ? null : g.em;
      g.mat.emissiveIntensity = off ? 0 : 1;
      g.mat.needsUpdate = true;
    }
  }

  private resizeViewport() {
    const wrap = this.q<HTMLElement>('#st-vp-wrap');
    if (!wrap || !this.renderer) return;
    const w = Math.max(100, wrap.clientWidth);
    const h = Math.max(100, wrap.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.canvasZoom === 'fit') this.renderCanvas2d();
  }

  private selectedElement(): StudioElement | null {
    return this.project.elements.find((e) => e.id === this.selectedId) ?? null;
  }

  private applyTransformDrag() {
    const base = this.dragBaseElement;
    const target = this.selectedElement();
    if (!base || !target) return;
    const step = this.snapGrid ? 32 : 1000;

    if (this.dragPivotSnapshot) {
      const dx = snapBlock(this.transformProxy.position.x - this.dragStartPos.x, step);
      const dy = snapBlock(this.transformProxy.position.y - this.dragStartPos.y, step);
      const dz = snapBlock(this.transformProxy.position.z - this.dragStartPos.z, step);
      const restored = cloneElement(base);
      setElementPivot(restored, [base.pivot[0] + dx, base.pivot[1] + dy, base.pivot[2] + dz], true);
      Object.assign(target, restored);
      this.rebuildMeshOnly();
      this.pivotMarker.position.set(target.pivot[0], target.pivot[1], target.pivot[2]);
      return;
    }

    if (this.vpTool === 'translate') {
      const dx = snapBlock(this.transformProxy.position.x - this.dragStartPos.x, step);
      const dy = snapBlock(this.transformProxy.position.y - this.dragStartPos.y, step);
      const dz = snapBlock(this.transformProxy.position.z - this.dragStartPos.z, step);
      const restored = cloneElement(base);
      translateElementBy(restored, [dx, dy, dz]);
      Object.assign(target, restored);
      this.rebuildMeshOnly();
      this.pivotMarker.position.set(target.pivot[0], target.pivot[1], target.pivot[2]);
    } else if (this.vpTool === 'scale') {
      const sx = Math.max(0.05, this.transformProxy.scale.x);
      const sy = Math.max(0.05, this.transformProxy.scale.y);
      const sz = Math.max(0.05, this.transformProxy.scale.z);
      const nextSize: V3 = [
        Math.max(1 / 64, snapBlock(this.dragStartSize[0] * sx, step)),
        Math.max(1 / 64, snapBlock(this.dragStartSize[1] * sy, step)),
        Math.max(1 / 64, snapBlock(this.dragStartSize[2] * sz, step)),
      ];
      const restored = cloneElement(base);
      setElementSize(restored, nextSize);
      Object.assign(target, restored);
      this.rebuildMeshOnly();
    } else if (this.vpTool === 'rotate') {
      const r2d = 180 / Math.PI;
      const inc = this.snapGrid ? 5 : 1;
      const snapDeg = (d: number) => Math.round(d / inc) * inc;
      target.rotation = [
        snapDeg(this.transformProxy.rotation.x * r2d),
        snapDeg(this.transformProxy.rotation.y * r2d),
        snapDeg(this.transformProxy.rotation.z * r2d),
      ];
      this.rebuildMeshOnly();
    }
  }

  private rebuildMeshOnly() {
    if (this.mainMesh) {
      this.meshGroup.remove(this.mainMesh);
      this.mainMesh.geometry.dispose();
      this.mainMesh = null;
    }
    if (this.modelWire) {
      this.meshGroup.remove(this.modelWire);
      this.modelWire.geometry.dispose();
      (this.modelWire.material as THREE.Material).dispose();
      this.modelWire = null;
    }
    if (this.selWire) {
      this.meshGroup.remove(this.selWire);
      this.selWire.geometry.dispose();
      (this.selWire.material as THREE.Material).dispose();
      this.selWire = null;
    }

    const compiled = compileProjectMeshData(this.project);
    this.triElementIds = compiled.triElementIds;
    this.triTextureIds = compiled.triTextureIds;
    this.triFaceNames = compiled.triFaceNames;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(compiled.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(compiled.normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(compiled.uvs, 2));
    this.mainMesh = new THREE.Mesh(geo, this.meshMaterials(geo, compiled.triTextureIds));
    this.meshGroup.add(this.mainMesh);

    if (this.showMeshWire) {
      this.modelWire = new THREE.LineSegments(
        new THREE.WireframeGeometry(geo),
        new THREE.LineBasicMaterial({ color: 0x59c2ff, transparent: true, opacity: 0.35 }),
      );
      this.meshGroup.add(this.modelWire);
    }

    const sel = this.selectedElement();
    if (sel && sel.visible !== false) {
      const subData = compileProjectMeshData({ ...this.project, elements: [sel] });
      const sGeo = new THREE.BufferGeometry();
      sGeo.setAttribute('position', new THREE.Float32BufferAttribute(subData.positions, 3));
      this.selWire = new THREE.LineSegments(
        new THREE.EdgesGeometry(sGeo, 14),
        new THREE.LineBasicMaterial({ color: 0xe8a321 }),
      );
      sGeo.dispose();
      this.meshGroup.add(this.selWire);
    }
  }

  private syncTransformGizmo() {
    const sel = this.selectedElement();
    this.pivotMarker.visible = !!sel;
    if (!sel) {
      this.transform.detach();
      return;
    }
    this.pivotMarker.position.set(sel.pivot[0], sel.pivot[1], sel.pivot[2]);
    if (this.vpTool === 'paint3d' || sel.locked) {
      this.transform.detach();
      return;
    }

    const d2r = Math.PI / 180;
    const attachAt = this.vpTool === 'rotate' || this.vpTool === 'pivot'
      ? sel.pivot
      : getElementWorldCenter(sel);
    this.transformProxy.position.set(attachAt[0], attachAt[1], attachAt[2]);
    this.transformProxy.rotation.set(sel.rotation[0] * d2r, sel.rotation[1] * d2r, sel.rotation[2] * d2r);
    this.transformProxy.scale.set(1, 1, 1);

    const mode = this.vpTool === 'pivot' ? 'translate' : this.vpTool;
    this.transform.setMode(mode);
    this.transform.setSpace(this.vpTool === 'scale' ? 'local' : this.gizmoSpace);
    this.transform.attach(this.transformProxy);
  }

  private setViewportTool(tool: ViewportTool) {
    if (this.modalTransform.active) this.cancelModalTransform();
    this.vpTool = tool;
    // Painting on the model belongs to Paint mode.
    if (tool === 'paint3d' && this.editMode !== 'paint') this.setEditMode('paint');
    this.root.querySelectorAll('#st-vp-tools button').forEach((b) =>
      b.classList.toggle('on', (b as HTMLButtonElement).dataset.vptool === tool),
    );
    if (tool !== 'paint3d') {
      if (this.cursor3dMesh) this.cursor3dMesh.visible = false;
      this.hover3dTexel = null;
    }
    this.applyOrbitKeymap(false);
    this.q('#st-vp-wrap').classList.toggle('painting', tool === 'paint3d');
    this.syncTransformGizmo();
  }

  private applyOrbitKeymap(shiftHeld = false): void {
    if (!this.orbit) return;
    if (this.modalTransform.active) {
      this.orbit.enabled = false;
      return;
    }
    if (this.keymapPreset === 'blender') {
      this.orbit.mouseButtons = {
        LEFT: null as unknown as THREE.MOUSE,
        MIDDLE: shiftHeld ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE,
        RIGHT: null as unknown as THREE.MOUSE,
      };
      this.orbit.enabled = !this.transform?.dragging;
      return;
    }
    if (this.vpTool === 'paint3d') {
      this.orbit.mouseButtons = { LEFT: null as unknown as THREE.MOUSE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    } else {
      this.orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    }
    this.orbit.enabled = !this.transform?.dragging;
  }

  private setBlenderCameraView(view: BlenderCameraView): void {
    const dist = Math.max(1.2, this.camera.position.distanceTo(this.orbit.target) || 2.1);
    const target = this.orbit.target.clone();
    const offset = new THREE.Vector3(0, 0, dist);
    if (view === 'back') offset.set(0, 0, -dist);
    else if (view === 'right') offset.set(dist, 0, 0);
    else if (view === 'left') offset.set(-dist, 0, 0);
    else if (view === 'top') offset.set(0, dist, 0.001);
    else if (view === 'bottom') offset.set(0, -dist, -0.001);
    this.camera.position.copy(target).add(offset);
    this.orbit.update();
    this.cb.onStatus(`Camera: ${view[0]!.toUpperCase()}${view.slice(1)}`);
  }

  private frameSelectedPart(): void {
    const sel = this.selectedElement();
    if (!sel) {
      this.orbit.target.set(0, 0, 0);
      this.camera.position.set(1.3, 1.05, 1.55);
      this.orbit.update();
      this.cb.onStatus('Framed origin');
      return;
    }
    const center = getElementWorldCenter(sel);
    const b = getElementBounds(sel);
    const radius = Math.max(0.25, Math.hypot(b.size[0], b.size[1], b.size[2]) * 0.85);
    const dir = this.camera.position.clone().sub(this.orbit.target);
    if (dir.lengthSq() < 1e-4) dir.set(0.6, 0.5, 0.7);
    dir.normalize();
    this.orbit.target.set(center[0], center[1], center[2]);
    this.camera.position.copy(this.orbit.target).addScaledVector(dir, radius * 2.2);
    this.orbit.update();
    this.cb.onStatus(`Framed "${sel.name}"`);
  }

  private captureElementSnapshot(el: StudioElement): ElementTransformSnapshot {
    const b = getElementBounds(el);
    const c = getElementWorldCenter(el);
    return {
      elementId: el.id,
      originalElement: cloneElement(el),
      position: [c[0] * 16, c[1] * 16, c[2] * 16],
      size: [b.size[0] * 16, b.size[1] * 16, b.size[2] * 16],
      rotation: [el.rotation[0], el.rotation[1], el.rotation[2]],
    };
  }

  private applyModalDeltaToSelected(
    snap: ElementTransformSnapshot,
    delta: ModalTransformDelta,
    mode: 'grab' | 'rotate' | 'scale',
  ): void {
    const target = this.project.elements.find((x) => x.id === snap.elementId);
    if (!target) return;
    const restored = cloneElement(snap.originalElement as StudioElement);
    const step = this.snapGrid ? 32 : 1000;
    if (mode === 'grab') {
      const dx = snapBlock(delta.translate[0] / 16, step);
      const dy = snapBlock(delta.translate[1] / 16, step);
      const dz = snapBlock(delta.translate[2] / 16, step);
      translateElementBy(restored, [dx, dy, dz]);
    } else if (mode === 'rotate') {
      const inc = this.snapGrid ? 5 : 1;
      const snapDeg = (d: number) => Math.round(d / inc) * inc;
      restored.rotation = [
        snapDeg(snap.rotation[0] + delta.rotateDeg[0]),
        snapDeg(snap.rotation[1] + delta.rotateDeg[1]),
        snapDeg(snap.rotation[2] + delta.rotateDeg[2]),
      ];
    } else if (mode === 'scale') {
      const baseSize: V3 = [snap.size[0] / 16, snap.size[1] / 16, snap.size[2] / 16];
      const nextSize: V3 = [
        Math.max(1 / 64, snapBlock(baseSize[0] * delta.scale[0], step)),
        Math.max(1 / 64, snapBlock(baseSize[1] * delta.scale[1], step)),
        Math.max(1 / 64, snapBlock(baseSize[2] * delta.scale[2], step)),
      ];
      setElementSize(restored, nextSize);
    }
    Object.assign(target, restored);
    this.rebuildMeshOnly();
    this.pivotMarker.position.set(target.pivot[0], target.pivot[1], target.pivot[2]);
    this.renderElementProps();
  }

  private updateModalGuidesAndHud(): void {
    const ro = this.root.querySelector<HTMLElement>('#st-vp-readout');
    if (ro) {
      if (this.modalTransform.active) {
        ro.textContent = this.modalTransform.formatHud();
        ro.style.display = '';
        ro.classList.add('modal-active');
      } else {
        ro.classList.remove('modal-active');
        ro.style.display = 'none';
      }
    }
    const grp = this.axisGuideGroup;
    if (!grp) return;
    while (grp.children.length > 0) {
      const ch = grp.children.pop() as THREE.Line;
      ch.geometry?.dispose?.();
      (ch.material as THREE.Material | undefined)?.dispose?.();
    }
    const lock = this.modalTransform.axisLock;
    if (!this.modalTransform.active || !lock) {
      grp.visible = false;
      return;
    }
    const sel = this.selectedElement();
    const c = sel ? getElementWorldCenter(sel) : ([0, 0, 0] as V3);
    const axes: Array<'x' | 'y' | 'z'> = lock === 'x' || lock === 'y' || lock === 'z'
      ? [lock]
      : lock === 'yz'
      ? ['y', 'z']
      : lock === 'xz'
      ? ['x', 'z']
      : ['x', 'y'];
    const colors: Record<'x' | 'y' | 'z', number> = { x: 0xef4444, y: 0x22c55e, z: 0x3b82f6 };
    const halfLen = 4;
    for (const ax of axes) {
      const pts = ax === 'x'
        ? [new THREE.Vector3(c[0] - halfLen, c[1], c[2]), new THREE.Vector3(c[0] + halfLen, c[1], c[2])]
        : ax === 'y'
        ? [new THREE.Vector3(c[0], c[1] - halfLen, c[2]), new THREE.Vector3(c[0], c[1] + halfLen, c[2])]
        : [new THREE.Vector3(c[0], c[1], c[2] - halfLen), new THREE.Vector3(c[0], c[1], c[2] + halfLen)];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color: colors[ax], depthTest: false, transparent: true, opacity: 0.9 });
      const line = new THREE.Line(geo, mat);
      line.renderOrder = 30;
      grp.add(line);
    }
    grp.visible = true;
  }

  private startModalTransform(mode: 'grab' | 'rotate' | 'scale'): void {
    const sel = this.selectedElement();
    if (!sel || sel.locked) {
      this.cb.onStatus(sel?.locked ? `"${sel.name}" is locked` : 'Select a 3D part first');
      return;
    }
    if (this.modalTransform.active) this.cancelModalTransform();
    this.modalTransform.start(mode, this.captureElementSnapshot(sel), this.lastClientPointer);
    this.transform.detach();
    this.applyOrbitKeymap(false);
    this.updateModalGuidesAndHud();
  }

  private confirmModalTransform(): void {
    const res = this.modalTransform.confirm();
    if (!res) return;
    const target = this.project.elements.find((x) => x.id === res.snapshot.elementId);
    if (target) {
      Object.assign(target, cloneElement(res.snapshot.originalElement as StudioElement));
      this.pushUndo();
      this.applyModalDeltaToSelected(res.snapshot, res.delta, res.mode);
    }
    this.updateModalGuidesAndHud();
    this.applyOrbitKeymap(false);
    this.syncAll();
    this.emitStoreChange('paint');
  }

  private cancelModalTransform(): void {
    const snap = this.modalTransform.cancel();
    if (!snap) return;
    const target = this.project.elements.find((x) => x.id === snap.elementId);
    if (target) {
      Object.assign(target, cloneElement(snap.originalElement as StudioElement));
    }
    this.updateModalGuidesAndHud();
    this.applyOrbitKeymap(false);
    this.syncAll();
  }

  private deleteSelectedPart(): void {
    if (!this.selectedId || this.project.elements.length <= 1) return;
    this.pushUndo();
    this.project.elements = this.project.elements.filter((e) => e.id !== this.selectedId);
    this.selectedId = this.project.elements[0]?.id ?? null;
    this.syncAll();
  }

  private isCrossMode(): boolean {
    return isUnitCubicBox(this.project) && detectCubeMapping(this.project) === 'six_face';
  }

  private getCurrentPaletteRgba(): Uint8Array {
    if (this.isCrossMode()) return composeCubeCross(this.project, this.activeLayer).rgba;
    return this.project.texture[this.activeLayer];
  }

  private captureCompareSnap(force = false): void {
    const slotId = activeTextureSlotId(this.project);
    const t = this.project.texture;
    if (force || !this.compareSnap || this.compareSnap.blockIdx !== this.activeBlockIndex || this.compareSnap.slotId !== slotId) {
      this.compareSnap = {
        blockIdx: this.activeBlockIndex,
        slotId,
        tex: { width: t.width, height: t.height, on: t.on.slice(), off: t.off.slice(), em: t.em.slice() },
      };
      if (this.isCrossMode()) {
        const onC = composeCubeCross(this.project, 'on');
        const offC = composeCubeCross(this.project, 'off');
        const emC = composeCubeCross(this.project, 'em');
        this.compareCrossTex = {
          width: onC.width,
          height: onC.height,
          on: onC.rgba.slice(),
          off: offC.rgba.slice(),
          em: emC.rgba.slice(),
        };
      } else {
        this.compareCrossTex = null;
      }
    }
  }

  private setViewLayout(mode: ViewLayoutMode): void {
    this.viewLayout = mode;
    const main = this.root.querySelector<HTMLElement>('.st-main');
    if (main) {
      main.classList.toggle('layout-2d', mode === '2d');
      main.classList.toggle('layout-3d', mode === '3d');
    }
    this.root.querySelectorAll('#st-view-layout button[data-view]').forEach((b) =>
      b.classList.toggle('on', (b as HTMLButtonElement).dataset.view === mode),
    );
    if (mode === '3d' && this.editMode !== 'paint') this.setEditMode('paint');
    this.resizeViewport();
    this.renderCanvas2d();
    this.renderMini3dCanvas();
  }

  private setActiveColor(hex: string, opacity?: number): void {
    this.colorHex = hex;
    const colIn = this.root.querySelector<HTMLInputElement>('#st-color');
    if (colIn) colIn.value = hex;
    this.colorPicker?.setColor(hex, opacity, true);
    if (opacity !== undefined) {
      this.brushOpacity = Math.max(0.05, Math.min(1, opacity));
      const opPct = String(Math.round(this.brushOpacity * 100));
      const opRange = this.root.querySelector<HTMLInputElement>('#st-opacity');
      if (opRange) opRange.value = opPct;
      const opLbl = this.root.querySelector<HTMLElement>('#st-opacity-val');
      if (opLbl) opLbl.textContent = `${opPct}%`;
      this.root.querySelectorAll<HTMLButtonElement>('#st-3d-quickbar button[data-qop]').forEach((b) =>
        b.classList.toggle('on', Math.abs(Number(b.dataset.qop) - this.brushOpacity) < 0.03),
      );
    }
  }

  private setBrushSize(sz: number): void {
    const next = Math.max(1, Math.min(16, Math.round(sz) || 1));
    this.brushSize = next;
    const pxIn = this.root.querySelector<HTMLInputElement>('#st-brush-px');
    if (pxIn) pxIn.value = String(next);
    const sel = this.root.querySelector<HTMLSelectElement>('#st-brush');
    if (sel) sel.value = String(next);
    this.root.querySelectorAll<HTMLButtonElement>('#st-3d-quickbar button[data-qsize]').forEach((b) =>
      b.classList.toggle('on', Number(b.dataset.qsize) === next),
    );
  }

  private syncCubeMapBar(): void {
    const bar = this.root.querySelector<HTMLElement>('#st-cube-map-bar');
    if (!bar) return;
    const isUnitCube = isUnitCubicBox(this.project);
    bar.style.display = isUnitCube ? '' : 'none';
    if (!isUnitCube) return;
    const mode = detectCubeMapping(this.project);
    bar.querySelectorAll<HTMLButtonElement>('#st-cubemap-seg button[data-cubemap]').forEach((b) =>
      b.classList.toggle('on', b.dataset.cubemap === mode),
    );
  }

  private paintOptsFor(tool: DrawTool, clipRect?: UVRectPx, symmetryBounds?: UVRectPx): PixelPaintOpts {
    const pxTool: PixelTool = tool === 'pencil' ? 'brush' : tool;
    return {
      tool: pxTool,
      color: hexToRgba(this.colorHex),
      size: this.brushSize,
      opacity: this.brushOpacity,
      strength: this.toolStrength,
      shadeDir: this.shadeDir,
      fillShapes: this.fillShapes,
      lockAlpha: this.lockAlpha,
      symmetry: this.symmetryMode,
      symmetryBounds,
      clipRect,
      layer: this.activeLayer,
      eraseAllLayers: tool === 'eraser',
    };
  }

  private setDrawTool(tool: DrawTool) {
    this.drawTool = tool;
    if (this.editMode === 'edit') this.setEditMode('paint');
    this.root.querySelectorAll('#st-draw-tools button').forEach((b) =>
      b.classList.toggle('on', (b as HTMLButtonElement).dataset.dtool === tool),
    );
    const strWrap = this.root.querySelector<HTMLElement>('#st-strength-wrap');
    if (strWrap) strWrap.style.display = tool === 'shade' || tool === 'noise' ? '' : 'none';
    const shadeBtn = this.root.querySelector<HTMLElement>('#st-shade-dir');
    if (shadeBtn) shadeBtn.style.display = tool === 'shade' ? '' : 'none';
    const fillWrap = this.root.querySelector<HTMLElement>('#st-shape-fill-wrap');
    if (fillWrap) fillWrap.style.display = tool === 'rect' || tool === 'circle' ? '' : 'none';
  }

  private setActiveLayer(layer: TextureLayer) {
    this.activeLayer = layer;
    this.syncLayerButtons();
    this.colorPicker?.setCurrentTexture(this.getCurrentPaletteRgba());
    this.renderCanvas2d();
    this.renderMini3dCanvas();
  }

  private duplicateSelected() {
    const sel = this.selectedElement();
    if (!sel) return;
    this.pushUndo();
    const copy = duplicateElement(sel);
    this.project.elements.push(copy);
    this.selectedId = copy.id;
    allocateElementUv(this.project, copy);
    this.allocateGpuTextures();
    this.syncAll();
    this.cb.onStatus(`Duplicated "${sel.name}"`);
  }

  private bindEvents() {
    this.bindTextureSlotEvents();
    this.q('#st-grid-vis').addEventListener('click', (e) => {
      const on = (e.currentTarget as HTMLElement).classList.toggle('on');
      if (this.floorGrid) this.floorGrid.visible = on;
    });
    this.q('#st-undo').addEventListener('click', () => this.undo());
    this.q('#st-redo').addEventListener('click', () => this.redo());

    const updateSpaceCursor = () => {
      const wrap = this.root.querySelector<HTMLElement>('#st-canvas-wrap');
      if (wrap) wrap.style.cursor = this.spaceHeld ? 'grab' : '';
    };
    this.boundKeyDown = (e: KeyboardEvent) => {
      if (!this.active || this.disposed || this.hasBlockingModalOpen()) return;
      if (e.key === 'Shift' && this.keymapPreset === 'blender' && !this.modalTransform.active) {
        this.applyOrbitKeymap(true);
      }
      if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return;
      if (e.code === 'Space') {
        this.spaceHeld = true;
        updateSpaceCursor();
        e.preventDefault();
        return;
      }
      const blenderAction = resolveStudioKeyAction(e, this.keymapPreset, this.modalTransform.active);
      if (blenderAction) {
        e.preventDefault();
        switch (blenderAction.kind) {
          case 'start-modal':
            this.startModalTransform(blenderAction.mode);
            return;
          case 'modal-axis':
            this.modalTransform.toggleAxis(blenderAction.axis, blenderAction.planar);
            if (this.modalTransform.snapshot && this.modalTransform.mode !== 'idle') {
              this.applyModalDeltaToSelected(this.modalTransform.snapshot, this.modalTransform.delta, this.modalTransform.mode);
            }
            this.updateModalGuidesAndHud();
            return;
          case 'modal-confirm':
            this.confirmModalTransform();
            return;
          case 'modal-cancel':
            this.cancelModalTransform();
            return;
          case 'duplicate':
            this.duplicateSelected();
            return;
          case 'delete':
            this.deleteSelectedPart();
            return;
          case 'hide-selected': {
            const sel = this.selectedElement();
            if (sel) {
              this.pushUndo();
              sel.visible = false;
              this.syncAll();
              this.cb.onStatus(`Hidden "${sel.name}" (Alt+H to unhide all)`);
            }
            return;
          }
          case 'unhide-all': {
            const anyHidden = this.project.elements.some((x) => x.visible === false);
            if (anyHidden) {
              this.pushUndo();
              for (const x of this.project.elements) x.visible = true;
              this.syncAll();
              this.cb.onStatus('Unhid all parts');
            }
            return;
          }
          case 'camera-view':
            this.setBlenderCameraView(blenderAction.view);
            return;
          case 'frame-selected':
            this.frameSelectedPart();
            return;
        }
      }
      if (this.modalTransform.active) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) this.redo(); else this.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        this.redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        this.duplicateSelected();
      } else if (e.key === '1') this.setViewportTool('translate');
      else if (e.key === '2') this.setViewportTool('scale');
      else if (e.key === '3') this.setViewportTool('rotate');
      else if (e.key === '4') this.setViewportTool('pivot');
      else if (e.key === '5') this.setViewportTool('paint3d');
      else if (e.key.toLowerCase() === 'x') {
        this.gizmoSpace = this.gizmoSpace === 'world' ? 'local' : 'world';
        this.q('#st-gizmo-space').textContent = this.gizmoSpace === 'world' ? 'World' : 'Local';
        this.q('#st-gizmo-space').classList.toggle('on', this.gizmoSpace === 'local');
        this.syncTransformGizmo();
      } else if (e.key.toLowerCase() === 't') {
        this.q<HTMLButtonElement>('#st-prev-state').click();
      } else if (e.key.toLowerCase() === 'b') this.setDrawTool('pencil');
      else if (e.key.toLowerCase() === 'g') this.setDrawTool('glow');
      else if (e.key.toLowerCase() === 'e') this.setDrawTool('eraser');
      else if (e.key.toLowerCase() === 'f') this.setDrawTool('fill');
      else if (e.key.toLowerCase() === 'l') this.setDrawTool('line');
      else if (e.key.toLowerCase() === 'r') this.setDrawTool('rect');
      else if (e.key.toLowerCase() === 'o') this.setDrawTool('circle');
      else if (e.key.toLowerCase() === 's') this.setDrawTool('shade');
      else if (e.key.toLowerCase() === 'n') this.setDrawTool('noise');
      else if (e.key.toLowerCase() === 'i') this.setDrawTool('eyedropper');
      else if (e.key === '[') this.setBrushSize(this.brushSize - 1);
      else if (e.key === ']') this.setBrushSize(this.brushSize + 1);
    };
    window.addEventListener('keydown', this.boundKeyDown);
    this.boundKeyUp = (e: KeyboardEvent) => {
      if (this.disposed) return;
      if (e.key === 'Shift' && this.keymapPreset === 'blender' && !this.modalTransform.active) {
        this.applyOrbitKeymap(false);
      }
      if (e.code === 'Space' && this.spaceHeld) {
        this.spaceHeld = false;
        updateSpaceCursor();
      }
    };
    window.addEventListener('keyup', this.boundKeyUp);

    // Starter template modal
    this.q('#st-new-block').addEventListener('click', () => {
      this.q('#st-tpl-mod').textContent = this.workspace.modName || this.workspace.modId;
      this.q('#st-starter-modal').classList.add('show');
    });
    this.q('#st-tpl-cancel').addEventListener('click', () => this.q('#st-starter-modal').classList.remove('show'));
    this.q('#st-starter-modal').addEventListener('mousedown', (e) => {
      if (e.target === this.q('#st-starter-modal')) this.q('#st-starter-modal').classList.remove('show');
    });
    this.q('#st-tpl-cards').addEventListener('click', (e) => {
      const card = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-tpl]');
      if (!card) return;
      const tpl = card.dataset.tpl!;
      const append = this.q<HTMLInputElement>('#st-tpl-append').checked;
      let nextProj: StudioProject;
      if (tpl === '__blank') {
        nextProj = createPresetProject('hull_wedge');
        const box = createBoxElement({ name: 'Main Body', from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] });
        box.uvMode = 'face';
        for (const f of UV_FACES) {
          box.faces[f].uv = [0, 0, 32, 32];
          box.faces[f].rotation = 0;
          delete box.faces[f].textureId;
        }
        nextProj.elements = [box];
        nextProj.textures = undefined;
        nextProj.texture = createStudioTexture(32);
        stampBevel(nextProj.texture, undefined, 'on', 28);
        nextProj.meta.cubeMapping = 'single';
        nextProj.meta.blockId = `custom_block_${this.workspace.projects.length + 1}`;
        nextProj.meta.name = 'Custom Block';
        nextProj.meta.description = 'Clean block ready for sculpting and painting.';
        nextProj.meta.type = 'cube';
      } else {
        nextProj = createPresetProject(tpl as StudioPresetKey);
      }
      nextProj.meta.isPatch = false;
      this.q('#st-starter-modal').classList.remove('show');
      this.selfNotifying = true;
      try {
        this.store.addProject(nextProj, append);
      } finally {
        this.selfNotifying = false;
      }
      this.captureCompareSnap(true);
      this.allocateGpuTextures();
      this.syncAll();
      this.emitStoreChange('workspace');
      this.cb.onStatus(`Created "${this.project.meta.name}"`);
    });

    // File import (.bbmodel / .obj / .png) + Viewport Drag & Drop
    const importSingleFile = async (f: File) => {
      try {
        this.pushUndo();
        if (/\.png$/i.test(f.name)) {
          const bytes = new Uint8Array(await f.arrayBuffer());
          this.project.texture[this.activeLayer] = decodePngToRgba(bytes, this.project.texture.width, this.project.texture.height);
          blockThumbCache.invalidate(this.project.meta.blockId);
          this.syncGpuTextures();
          this.renderCanvas2d();
          this.refreshActiveBlockThumb();
          this.cb.onStatus(`Imported PNG onto "${this.activeLayer}" layer`);
        } else if (/\.obj$/i.test(f.name)) {
          const text = new TextDecoder().decode(new Uint8Array(await f.arrayBuffer()));
          const rawMesh = parseObjToStudioMesh(text, f.name.replace(/\.obj$/i, ''));
          const parts = splitMeshComponents(rawMesh);
          this.project.elements.push(...parts);
          this.selectedId = parts[0]?.id ?? null;
          blockThumbCache.invalidate(this.project.meta.blockId);
          this.syncAll();
          this.cb.onStatus(`Imported .obj mesh "${rawMesh.name}" (${parts.length} parts)`);
        } else {
          const text = new TextDecoder().decode(new Uint8Array(await f.arrayBuffer()));
          const imported = importBbmodel(text);
          imported.meta.modId = this.workspace.modId;
          imported.meta.modName = this.workspace.modName;
          this.workspace.projects[this.activeBlockIndex] = imported;
          this.selectedId = imported.elements[0]?.id ?? null;
          blockThumbCache.invalidate();
          this.allocateGpuTextures();
          this.syncAll();
          this.cb.onStatus(`Imported Blockbench model "${imported.meta.name}"`);
        }
      } catch (err) {
        this.cb.onError(err instanceof Error ? err.message : String(err));
      }
    };
    this.q('#st-import').addEventListener('click', () => this.q<HTMLInputElement>('#st-in-import').click());
    this.q<HTMLInputElement>('#st-in-import').addEventListener('change', (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (f) void importSingleFile(f);
      (e.target as HTMLInputElement).value = '';
    });

    const vp = this.q<HTMLElement>('#st-vp-wrap');
    vp.addEventListener('dragover', (e) => { e.preventDefault(); vp.classList.add('over'); });
    vp.addEventListener('dragleave', () => vp.classList.remove('over'));
    vp.addEventListener('drop', (e) => {
      e.preventDefault();
      vp.classList.remove('over');
      const f = e.dataTransfer?.files[0];
      if (f) void importSingleFile(f);
    });

    // Col 1 Search & Proxy Buttons
    this.q('#st-block-filter').addEventListener('input', (e) => {
      this.blockFilter = (e.target as HTMLInputElement).value.trim().toLowerCase();
      this.renderBlockList();
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-proxy-click]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.dataset.proxyClick;
        if (targetId) (this.root.querySelector(`#${targetId}`) as HTMLElement | null)?.click();
      });
    });

    // Right inspector tabs
    this.q('#st-rtabs').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-rtab]');
      if (!btn) return;
      this.inspectorTab = btn.dataset.rtab as InspectorTab;
      this.root.querySelectorAll('#st-rtabs button').forEach((b) => b.classList.toggle('on', b === btn));
      // Both panes are tool windows now (Transform | Spacebox Block tabs): bring the asked one to the front.
      if (typeof CustomEvent === 'function') this.root.dispatchEvent(new CustomEvent('st:focus-panel', { detail: this.inspectorTab === 'block' ? 'st-blockdef' : 'st-transform', bubbles: true }));
      if (this.inspectorTab === 'block') this.renderRawJson();
    });
    this.q('#st-raw-toggle').addEventListener('change', (e) => {
      this.showRawJson = (e.target as HTMLInputElement).checked;
      this.q('#st-form-fields').style.display = this.showRawJson ? 'none' : 'block';
      this.q('#st-raw-json').style.display = this.showRawJson ? 'block' : 'none';
      if (this.showRawJson) this.renderRawJson();
    });

    // Outliner actions
    this.q('#st-add-box').addEventListener('click', () => {
      this.pushUndo();
      const b = createBoxElement({ name: `Cube ${this.project.elements.length + 1}` });
      this.project.elements.push(b);
      this.selectedId = b.id;
      allocateElementUv(this.project, b);
      this.allocateGpuTextures();
      this.syncAll();
    });
    this.q('#st-add-cyl').addEventListener('click', () => {
      this.pushUndo();
      const c = createCylinderElement({ name: `Cylinder ${this.project.elements.length + 1}`, segments: loadGraphicsPrefs().cylinderSegments });
      this.project.elements.push(c);
      this.selectedId = c.id;
      allocateElementUv(this.project, c);
      this.allocateGpuTextures();
      this.syncAll();
    });
    this.q('#st-dup-el').addEventListener('click', () => this.duplicateSelected());
    this.q('#st-del-el').addEventListener('click', () => this.deleteSelectedPart());
    this.q('#st-unwrap').addEventListener('click', () => {
      this.pushUndo();
      // Every part gets its own non-overlapping island; the current pixels are carried into the new islands.
      autoUnwrapProject(this.project, { preservePixels: true });
      // A single-box net may change the texture size; reallocate GPU textures before redrawing.
      this.allocateGpuTextures();
      this.syncAll();
      this.emitStoreChange('paint');
      this.cb.onStatus('Auto-unwrapped: each part has its own UV island, pixels preserved');
    });
    this.q('#st-units').addEventListener('change', (e) => {
      this.unitMode = (e.target as HTMLSelectElement).value as 'px' | 'block';
      this.renderElementProps();
    });

    // Block metadata bindings
    const bindMeta = (sel: string, fn: (val: string) => void) => {
      this.q(sel).addEventListener('input', (e) => {
        fn((e.target as HTMLInputElement).value);
        blockThumbCache.invalidate();
        this.renderValidation();
        this.renderBlockList();
        this.emitStoreChange('meta');
      });
    };
    bindMeta('#st-blockid', (v) => { this.store.renameProjectBlockId(this.project, v.trim()); });
    bindMeta('#st-name', (v) => { this.project.meta.name = v; });
    bindMeta('#st-desc', (v) => { this.project.meta.description = v; });
    this.q('#st-type').addEventListener('change', (e) => {
      this.project.meta.type = (e.target as HTMLSelectElement).value as StudioBlockType;
      this.renderValidation();
      this.emitStoreChange('meta');
    });
    bindMeta('#st-mass', (v) => { this.project.meta.mass = Math.round(Number(v) || 0); });
    bindMeta('#st-dur', (v) => { this.project.meta.durability = Math.round(Number(v) || 0); });
    bindMeta('#st-drill', (v) => { this.project.meta.powerToDrill = Math.round(Number(v) || 0); });
    bindMeta('#st-eff', (v) => { this.project.meta.efficiency = Number(v) || 1; });
    this.q('#st-transp').addEventListener('change', (e) => {
      this.project.meta.isTransparent = (e.target as HTMLInputElement).checked;
      this.renderRawJson();
      this.emitStoreChange('meta');
    });
    this.q('#st-ispatch').addEventListener('change', (e) => {
      this.project.meta.isPatch = (e.target as HTMLInputElement).checked;
      this.renderRawJson();
      this.emitStoreChange('meta');
    });
    bindMeta('#st-recipe', (v) => {
      const items: StudioIngredient[] = [];
      for (const tok of v.split(',')) {
        const [item, qty] = tok.split(':').map((s) => s.trim());
        if (item) items.push({ item, qty: Math.max(1, Math.min(255, Math.round(Number(qty) || 1))) });
      }
      this.project.meta.ingredients = items.length ? items : [{ item: 'iron_panels', qty: 2 }];
    });

    // Viewport toolbar
    this.q('#st-vp-tools').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-vptool]');
      if (btn) this.setViewportTool(btn.dataset.vptool as ViewportTool);
    });
    this.q('#st-gizmo-space').addEventListener('click', (e) => {
      this.gizmoSpace = this.gizmoSpace === 'world' ? 'local' : 'world';
      const b = e.target as HTMLButtonElement;
      b.textContent = this.gizmoSpace === 'world' ? 'World' : 'Local';
      b.classList.toggle('on', this.gizmoSpace === 'local');
      this.syncTransformGizmo();
    });
    this.q('#st-snap-grid').addEventListener('click', (e) => {
      this.snapGrid = !this.snapGrid;
      (e.target as HTMLButtonElement).classList.toggle('on', this.snapGrid);
    });
    this.q('#st-prev-state').addEventListener('click', (e) => {
      this.previewInactive = !this.previewInactive;
      const b = e.target as HTMLButtonElement;
      b.classList.toggle('on', this.previewInactive);
      b.textContent = this.previewInactive ? 'State: Inactive (Off)' : 'State: Active';
      this.syncMaterialPreview();
    });
    this.q('#st-wire-vis').addEventListener('click', (e) => {
      this.showMeshWire = !this.showMeshWire;
      (e.target as HTMLButtonElement).classList.toggle('on', this.showMeshWire);
      this.rebuildMeshOnly();
    });
    this.q('#st-door-test').addEventListener('click', () => this.toggleDoorTest());
    this.q('#st-auto-rot').addEventListener('click', (e) => {
      this.autoRotate = !this.autoRotate;
      this.orbit.autoRotate = this.autoRotate;
      (e.target as HTMLButtonElement).classList.toggle('on', this.autoRotate);
    });
    this.q('#st-cell-vis').addEventListener('click', (e) => {
      this.showCellBounds = !this.showCellBounds;
      this.boundsGroup.visible = this.showCellBounds;
      (e.target as HTMLButtonElement).classList.toggle('on', this.showCellBounds);
    });
    this.q('#st-cam-btns').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-cam]');
      if (!btn) return;
      const c = btn.dataset.cam;
      if (c === 'front') this.camera.position.set(0, 0.08, 2.0);
      else if (c === 'top') this.camera.position.set(0, 2.1, 0.05);
      else if (c === 'side') this.camera.position.set(2.0, 0.08, 0);
      else this.camera.position.set(1.3, 1.05, 1.55);
      this.orbit.target.set(0, 0, 0);
      this.orbit.update();
    });

    // 3D Viewport click (only on click <5px, never on orbit drag!), hover, and paint3d strokes
    const glCanvas = this.renderer.domElement;
    glCanvas.addEventListener('contextmenu', (e) => {
      if (this.suppressNextContextMenu || this.modalTransform.active) {
        e.preventDefault();
        this.suppressNextContextMenu = false;
      }
    });
    glCanvas.addEventListener('pointerdown', (e) => {
      if (this.modalTransform.active) {
        if (e.button === 0) {
          e.preventDefault();
          e.stopPropagation();
          this.confirmModalTransform();
        } else if (e.button === 2) {
          e.preventDefault();
          e.stopPropagation();
          this.suppressNextContextMenu = true;
          this.cancelModalTransform();
        }
        return;
      }
      if (this.keymapPreset === 'blender' && e.button === 1) {
        e.preventDefault();
        this.applyOrbitKeymap(e.shiftKey);
        return;
      }
      if (e.button !== 0) return;
      if (this.vpTool === 'paint3d') {
        const hit = this.raycastMain(e);
        if (!hit) {
          if (this.keymapPreset === 'default') {
            // Empty background drag in Paint 3D smoothly orbits instead of getting stuck
            this.tempOrbitLmb = true;
            this.orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
          }
          return;
        }
        this.tempOrbitLmb = false;
        this.applyOrbitKeymap(e.shiftKey);
        if (this.drawTool !== 'eyedropper') {
          this.ensureCompareSnap();
          this.pushUndo();
          this.pendingPaintUndo = true;
        }
        this.painting3d = true;
        this.paintVisited = new Set();
        this.last3dPx = null;
        this.paintAt3dEvent(e, hit);
        return;
      }
      this.vpDownAt = [e.clientX, e.clientY];
    }, { capture: true });

    glCanvas.addEventListener('pointermove', (e) => {
      if (this.modalTransform.active) return;
      if (this.tempOrbitLmb) return;
      if (this.painting3d && this.vpTool === 'paint3d') {
        const hit = this.raycastMain(e);
        this.update3dHoverCursor(hit);
        if (hit) this.paintAt3dEvent(e, hit);
        return;
      }
      if (this.transform.dragging || e.buttons !== 0) return;
      const hit = this.raycastMain(e);
      if (this.vpTool === 'paint3d') this.update3dHoverCursor(hit);
      else this.update3dHoverCursor(null);
      const ro = this.q('#st-vp-readout');
      if (!hit || hit.faceIndex == null) {
        ro.style.display = 'none';
        return;
      }
      const elId = this.triElementIds[hit.faceIndex];
      const el = this.project.elements.find((x) => x.id === elId);
      if (el) {
        const b = getElementBounds(el);
        ro.textContent = `${el.name}, ${(b.size[0] * 16).toFixed(1)}×${(b.size[1] * 16).toFixed(1)}×${(b.size[2] * 16).toFixed(1)} px`;
        ro.style.display = '';
      } else {
        ro.style.display = 'none';
      }
    });
    glCanvas.addEventListener('pointerleave', () => {
      if (!this.modalTransform.active) this.q('#st-vp-readout').style.display = 'none';
      this.update3dHoverCursor(null);
    });
    glCanvas.addEventListener('pointerup', (e) => {
      if (this.vpTool !== 'paint3d' && e.button === 0 && this.vpDownAt && !this.transform.dragging) {
        const moved = Math.hypot(e.clientX - this.vpDownAt[0], e.clientY - this.vpDownAt[1]);
        if (moved < 5 && !this.transform.axis) this.pickAt3dEvent(e);
      }
      this.vpDownAt = null;
    });
    this.boundPointerUp = () => {
      if (this.disposed) return;
      const hadUvDrag = Boolean(this.uvDrag);
      if (this.uvDrag) {
        this.uvPointerUp();
      }
      const hadPan = Boolean(this.panning2d);
      if (this.panning2d) {
        this.panning2d = null;
        const wrap = this.root.querySelector<HTMLElement>('#st-canvas-wrap');
        if (wrap) wrap.style.cursor = this.spaceHeld ? 'grab' : '';
      }
      if (this.tempOrbitLmb) {
        this.tempOrbitLmb = false;
        this.applyOrbitKeymap(false);
      }
      const painted = this.painting3d || this.pendingPaintUndo;
      const hadPaintStroke = painted || this.painting2d || Boolean(this.shapeStartPx);
      if (!this.active && !hadUvDrag && !hadPan && !hadPaintStroke) return;
      if (painted) {
        if (this.drawTool !== 'eraser' && this.drawTool !== 'eyedropper' && this.drawTool !== 'shift') {
          this.colorPicker?.recordRecent(this.colorHex);
        }
        this.colorPicker?.setCurrentTexture(this.getCurrentPaletteRgba());
        blockThumbCache.invalidate(this.project.meta.blockId);
        this.refreshActiveBlockThumb();
        this.renderTextureList();
        this.renderMini3dCanvas();
      }
      this.painting3d = false;
      this.painting2d = false;
      this.pendingPaintUndo = false;
      this.activeCrossSession = null;
      this.paintVisited = null;
      this.shapeStartPx = null;
      this.lastPaintPx = null;
      this.last3dPx = null;
      if (hadPaintStroke || hadUvDrag || hadPan) {
        this.renderCanvas2d();
      }
      if (painted) this.emitStoreChange('paint');
    };
    window.addEventListener('pointerup', this.boundPointerUp);

    // View layout focus & painter controls
    this.q('#st-view-layout').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-view]');
      if (btn) this.setViewLayout(btn.dataset.view as ViewLayoutMode);
    });
    this.q('#st-3d-back-split').addEventListener('click', () => this.setViewLayout('split'));

    this.colorPicker = new CompactColorPicker({
      host: this.q('#st-color-picker-host'),
      initialColor: this.colorHex,
      initialOpacity: this.brushOpacity,
      onChange: (hex, op) => this.setActiveColor(hex, op),
      onPickTool: () => this.setDrawTool('eyedropper'),
    });

    this.q('#st-cubemap-seg').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-cubemap]');
      if (!btn) return;
      const mode = btn.dataset.cubemap as CubeMappingMode;
      const cur = detectCubeMapping(this.project);
      if (mode === cur) return;
      this.pushUndo();
      if (mode === 'custom') {
        this.project.meta.cubeMapping = 'custom';
      } else {
        switchCubeMapping(this.project, mode);
        if (mode === 'six_face' && this.editMode !== 'paint') this.setEditMode('paint');
      }
      this.captureCompareSnap(true);
      this.allocateGpuTextures();
      this.syncAll();
      this.refreshActiveBlockThumb();
      this.emitStoreChange('paint');
      this.cb.onStatus(
        mode === 'six_face'
          ? 'Switched to 6-Face Unfolded Cross (Up/Down/Left/Right/Forward/Back)'
          : mode === 'single'
          ? 'Switched to 1-Face (All) native block mapping'
          : 'Switched to Custom per-face UV mapping',
      );
    });

    // 2D Pixel & UV editor controls
    this.q('#st-tex-size').addEventListener('change', (e) => {
      const nextSize = Number((e.target as HTMLSelectElement).value) as StudioTexSize;
      if (this.isCrossMode()) {
        const curFace = composeCubeCross(this.project, 'on').faceSize;
        if (nextSize === curFace) return;
        this.pushUndo();
        switchCubeMapping(this.project, 'six_face', nextSize);
        this.captureCompareSnap(true);
        blockThumbCache.invalidate(this.project.meta.blockId);
        this.allocateGpuTextures();
        this.syncAll();
        this.emitStoreChange('paint');
        return;
      }
      if (nextSize === this.project.texture.width && nextSize === this.project.texture.height) return;
      this.pushUndo();
      // Resample the pixels and scale every UV by the same factor: the model looks the same, only the resolution
      // changes. Never re-unwraps.
      resizeProjectTexture(this.project, nextSize, nextSize);
      this.captureCompareSnap(true);
      blockThumbCache.invalidate(this.project.meta.blockId);
      this.allocateGpuTextures();
      this.syncAll();
      this.emitStoreChange('paint');
    });
    this.q('#st-layers').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-layer]');
      if (btn) this.setActiveLayer(btn.dataset.layer as TextureLayer);
    });
    this.q('#st-uv-layer-pills').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-layer]');
      if (btn) this.setActiveLayer(btn.dataset.layer as TextureLayer);
    });
    this.q('#st-draw-tools').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-dtool]');
      if (btn) this.setDrawTool(btn.dataset.dtool as DrawTool);
    });
    this.q('#st-color').addEventListener('input', (e) => {
      this.setActiveColor((e.target as HTMLInputElement).value);
    });
    this.root.querySelectorAll<HTMLButtonElement>('.st-swatch').forEach((b) => {
      b.addEventListener('click', () => {
        this.setActiveColor(b.dataset.col!);
      });
    });
    this.q('#st-brush').addEventListener('change', (e) => this.setBrushSize(Number((e.target as HTMLSelectElement).value) || 1));
    this.q('#st-brush-px').addEventListener('input', (e) => this.setBrushSize(Number((e.target as HTMLInputElement).value) || 1));
    this.q('#st-opacity').addEventListener('input', (e) => {
      const pct = Math.max(5, Math.min(100, Number((e.target as HTMLInputElement).value) || 100));
      this.brushOpacity = pct / 100;
      this.q('#st-opacity-val').textContent = `${pct}%`;
      this.colorPicker?.setOpacity(this.brushOpacity, true);
      this.root.querySelectorAll<HTMLButtonElement>('#st-3d-quickbar button[data-qop]').forEach((b) =>
        b.classList.toggle('on', Math.abs(Number(b.dataset.qop) - this.brushOpacity) < 0.03),
      );
    });
    this.q('#st-strength').addEventListener('input', (e) => {
      this.toolStrength = Math.max(0.05, Math.min(1, (Number((e.target as HTMLInputElement).value) || 25) / 100));
    });
    this.q('#st-shade-dir').addEventListener('click', (e) => {
      this.shadeDir = this.shadeDir === 'lighten' ? 'darken' : 'lighten';
      (e.target as HTMLButtonElement).textContent = this.shadeDir === 'lighten' ? 'Lighten' : 'Darken';
    });
    this.q('#st-shape-fill').addEventListener('change', (e) => {
      this.fillShapes = (e.target as HTMLInputElement).checked;
    });
    this.q('#st-sym-mode').addEventListener('change', (e) => {
      this.symmetryMode = (e.target as HTMLSelectElement).value as SymmetryMode;
      this.renderCanvas2d();
    });
    this.q('#st-lock-alpha').addEventListener('change', (e) => {
      this.lockAlpha = (e.target as HTMLInputElement).checked;
    });
    this.q('#st-clip-face').addEventListener('change', (e) => {
      this.clipToFace = (e.target as HTMLInputElement).checked;
    });
    this.q('#st-uv-vis').addEventListener('change', (e) => {
      this.showUvOverlay = (e.target as HTMLInputElement).checked;
      this.renderCanvas2d();
    });
    this.q('#st-tiles-vis').addEventListener('change', (e) => {
      this.showTileGuides = (e.target as HTMLInputElement).checked;
      this.renderCanvas2d();
    });
    this.q('#st-grid2d-toggle').addEventListener('change', (e) => {
      this.showPixelGrid = (e.target as HTMLInputElement).checked;
      this.renderCanvas2d();
    });
    const compareBtn = this.q('#st-compare-btn');
    const endCompare = () => {
      if (!this.compareHeld) return;
      this.compareHeld = false;
      compareBtn.classList.remove('on');
      this.renderCanvas2d();
    };
    compareBtn.addEventListener('pointerdown', () => {
      this.ensureCompareSnap();
      this.compareHeld = true;
      compareBtn.classList.add('on');
      this.renderCanvas2d();
    });
    compareBtn.addEventListener('pointerup', endCompare);
    compareBtn.addEventListener('pointerleave', endCompare);
    compareBtn.addEventListener('pointercancel', endCompare);

    this.q('#st-3d-quickbar').addEventListener('click', (e) => {
      const sb = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-qsize]');
      if (sb) { this.setBrushSize(Number(sb.dataset.qsize) || 1); return; }
      const ob = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-qop]');
      if (ob) { this.setActiveColor(this.colorHex, Number(ob.dataset.qop) || 1); return; }
    });
    this.q('#st-zoom').addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      this.canvasZoom = v === 'fit' ? 'fit' : Number(v) || 3;
      this.renderCanvas2d();
    });

    this.q('#st-auto-off').addEventListener('click', () => {
      this.ensureCompareSnap();
      this.pushUndo();
      const targets = this.isCrossMode() && this.project.textures?.length ? this.project.textures : [this.project.texture];
      for (const tex of targets) {
        const { width, height, on, off } = tex;
        for (let i = 0; i < width * height * 4; i += 4) {
          const a = on[i + 3]!;
          if (a === 0) {
            off[i] = off[i + 1] = off[i + 2] = off[i + 3] = 0;
          } else {
            const d = dimGlowColor([on[i]!, on[i + 1]!, on[i + 2]!, a]);
            off[i] = d[0]; off[i + 1] = d[1]; off[i + 2] = d[2]; off[i + 3] = d[3];
          }
        }
      }
      this.syncGpuTextures();
      this.renderCanvas2d();
      this.renderMini3dCanvas();
      this.refreshActiveBlockThumb();
      this.emitStoreChange('paint');
      this.cb.onStatus('Generated dimmed Inactive texture from Active layer');
    });

    // 2D Canvas wheel zoom, Space/MMB panning + painting
    const c2dWrap = this.q<HTMLElement>('#st-canvas-wrap');
    c2dWrap.addEventListener('pointerdown', (e) => {
      if (e.button === 1 || (e.button === 0 && this.spaceHeld)) {
        e.preventDefault();
        this.panning2d = { startX: e.clientX, startY: e.clientY, scrollLeft: c2dWrap.scrollLeft, scrollTop: c2dWrap.scrollTop };
        c2dWrap.style.cursor = 'grabbing';
      }
    });
    this.boundPointerMove = (e: PointerEvent) => {
      if (!this.active || this.disposed) return;
      this.lastClientPointer = { x: e.clientX, y: e.clientY };
      if (this.modalTransform.active && this.modalTransform.snapshot && this.modalTransform.mode !== 'idle') {
        const delta = this.modalTransform.updatePointer(this.lastClientPointer, e.shiftKey);
        this.applyModalDeltaToSelected(this.modalTransform.snapshot, delta, this.modalTransform.mode);
        this.updateModalGuidesAndHud();
        return;
      }
      if (!this.panning2d) return;
      c2dWrap.scrollLeft = this.panning2d.scrollLeft - (e.clientX - this.panning2d.startX);
      c2dWrap.scrollTop = this.panning2d.scrollTop - (e.clientY - this.panning2d.startY);
    };
    window.addEventListener('pointermove', this.boundPointerMove);

    const c2d = this.q<HTMLCanvasElement>('#st-canvas');
    c2d.addEventListener('wheel', (e) => {
      e.preventDefault();
      const cur = this.effectiveZoom();
      const idx = ZOOM_STEPS.findIndex((z) => z >= cur);
      const nextIdx = Math.max(0, Math.min(ZOOM_STEPS.length - 1, (idx < 0 ? 1 : idx) + (e.deltaY < 0 ? 1 : -1)));
      this.canvasZoom = ZOOM_STEPS[nextIdx]!;
      this.q<HTMLSelectElement>('#st-zoom').value = String(this.canvasZoom);
      this.renderCanvas2d();
    }, { passive: false });

    const pxAt = (ev: PointerEvent): [number, number] => {
      const dims = this.getCanvasTexDims();
      const r = c2d.getBoundingClientRect();
      const x = Math.floor(((ev.clientX - r.left) / Math.max(1, r.width)) * dims.width);
      const y = Math.floor(((ev.clientY - r.top) / Math.max(1, r.height)) * dims.height);
      return [
        Math.max(0, Math.min(dims.width - 1, x)),
        Math.max(0, Math.min(dims.height - 1, y)),
      ];
    };
    const isStrokeTool = (t: DrawTool): boolean =>
      t === 'pencil' || t === 'glow' || t === 'eraser' || t === 'shade' || t === 'noise';
    const isShapeTool = (t: DrawTool): boolean => t === 'line' || t === 'rect' || t === 'circle';

    c2d.addEventListener('pointerdown', (e) => {
      if (e.button === 1 || (e.button === 0 && this.spaceHeld)) return;
      if (e.button !== 0) return;
      if (this.editMode === 'edit') { this.uvPointerDown(e); return; }
      const [px, py] = pxAt(e);
      const crossMode = this.isCrossMode();
      if (this.drawTool === 'eyedropper') {
        if (crossMode) {
          const cross = composeCubeCross(this.project, this.activeLayer);
          const idx = (py * cross.width + px) * 4;
          this.setActiveColor(rgbaToHex([cross.rgba[idx]!, cross.rgba[idx + 1]!, cross.rgba[idx + 2]!, cross.rgba[idx + 3]!]));
        } else {
          this.setActiveColor(rgbaToHex(readPixel(this.project.texture, this.activeLayer, px, py)));
        }
        return;
      }
      this.ensureCompareSnap();
      this.pushUndo();
      this.pendingPaintUndo = true;
      this.paintVisited = new Set();

      if (crossMode) {
        const sess = this.openCrossSession([px, py]);
        const cell = cubeCrossCellAt(px, py, sess.faceSize);
        const symBounds: UVRectPx = cell?.cellRect ?? [0, 0, sess.tex.width, sess.tex.height];
        if (this.drawTool === 'fill') {
          if (cell) bucketFill(sess.tex, px, py, this.paintOptsFor('fill', cell.cellRect, symBounds));
          this.flushCrossSession(false);
          return;
        }
        this.painting2d = true;
        this.shapeStartPx = [px, py];
        this.lastPaintPx = [px, py];
        if (isStrokeTool(this.drawTool)) {
          stampBrushDab(sess.tex, px, py, this.paintOptsFor(this.drawTool, sess.clipRect, symBounds), this.paintVisited);
          this.flushCrossSession(this.drawTool === 'glow' || this.drawTool === 'eraser');
        }
        return;
      }

      const clipRect = this.findFaceClipRect2d(px, py);
      const symBounds: UVRectPx = clipRect ?? [0, 0, this.project.texture.width, this.project.texture.height];
      if (this.drawTool === 'fill') {
        bucketFill(this.project.texture, px, py, this.paintOptsFor('fill', clipRect, symBounds));
        this.syncGpuTextures();
        this.renderCanvas2d();
        this.renderMini3dCanvas();
        return;
      }
      this.painting2d = true;
      this.shapeStartPx = [px, py];
      this.lastPaintPx = [px, py];
      if (isStrokeTool(this.drawTool)) {
        stampBrushDab(this.project.texture, px, py, this.paintOptsFor(this.drawTool, clipRect, symBounds), this.paintVisited);
        this.syncGpuTextures();
        this.renderCanvas2d();
        this.renderMini3dCanvas();
      }
    });

    c2d.addEventListener('pointermove', (e) => {
      const [px, py] = pxAt(e);
      this.hover2dPx = [px, py];
      const dims = this.getCanvasTexDims();
      if (dims.crossFaceSize > 0) {
        const cell = cubeCrossCellAt(px, py, dims.crossFaceSize);
        this.q('#st-px-readout').textContent = cell
          ? `Px ${cell.localX}, ${cell.localY} (${this.activeLayer}) • ${cell.spaceboxFace}`
          : `Px ${px}, ${py} (empty cross margin)`;
      } else {
        const regions = elementUvRects(this.project);
        const tileHit = regions.find((r) => r.elementId.startsWith('atlas_') &&
          px >= Math.min(r.uv[0], r.uv[2]) && px < Math.max(r.uv[0], r.uv[2]) &&
          py >= Math.min(r.uv[1], r.uv[3]) && py < Math.max(r.uv[1], r.uv[3]));
        const elHit = regions.find((r) => !r.elementId.startsWith('atlas_') &&
          px >= Math.min(r.uv[0], r.uv[2]) && px < Math.max(r.uv[0], r.uv[2]) &&
          py >= Math.min(r.uv[1], r.uv[3]) && py < Math.max(r.uv[1], r.uv[3]));
        const tag = [tileHit?.label, elHit?.label].filter(Boolean).join(', ');
        this.q('#st-px-readout').textContent = `Px ${px}, ${py} (${this.activeLayer})${tag ? `, ${tag}` : ''}`;
      }

      if (this.editMode === 'edit') {
        if (this.uvDrag) this.uvPointerMove(e);
        else c2d.style.cursor = this.uvHoverCursor(e);
        return;
      }
      c2d.style.cursor = this.spaceHeld ? 'grab' : 'crosshair';
      if (!this.painting2d) {
        this.renderCanvas2d();
        return;
      }

      if (this.drawTool === 'shift' && this.shapeStartPx) {
        const dx = px - this.shapeStartPx[0];
        const dy = py - this.shapeStartPx[1];
        if (dx !== 0 || dy !== 0) {
          this.shapeStartPx = [px, py];
          if (this.activeCrossSession) {
            const cell = cubeCrossCellAt(px, py, this.activeCrossSession.faceSize);
            if (cell) shiftTexturePixels(this.activeCrossSession.tex, dx, dy, 'all', cell.cellRect, true);
            this.flushCrossSession(true);
          } else {
            const clipRect = this.findFaceClipRect2d(px, py);
            shiftTexturePixels(this.project.texture, dx, dy, 'all', clipRect, true);
            this.syncGpuTextures();
            this.renderCanvas2d();
            this.renderMini3dCanvas();
          }
        }
        return;
      }

      if (isShapeTool(this.drawTool)) {
        this.lastPaintPx = [px, py];
        this.renderCanvas2d();
        return;
      }

      if (isStrokeTool(this.drawTool)) {
        const [lx, ly] = this.lastPaintPx ?? [px, py];
        if (this.activeCrossSession) {
          const sess = this.activeCrossSession;
          const cell = cubeCrossCellAt(px, py, sess.faceSize);
          const symBounds: UVRectPx = cell?.cellRect ?? [0, 0, sess.tex.width, sess.tex.height];
          strokeBrushLine(sess.tex, lx, ly, px, py, this.paintOptsFor(this.drawTool, sess.clipRect, symBounds), this.paintVisited ?? undefined);
          this.lastPaintPx = [px, py];
          this.flushCrossSession(this.drawTool === 'glow' || this.drawTool === 'eraser');
        } else {
          const clipRect = this.findFaceClipRect2d(px, py);
          const symBounds: UVRectPx = clipRect ?? [0, 0, this.project.texture.width, this.project.texture.height];
          strokeBrushLine(this.project.texture, lx, ly, px, py, this.paintOptsFor(this.drawTool, clipRect, symBounds), this.paintVisited ?? undefined);
          this.lastPaintPx = [px, py];
          this.syncGpuTextures();
          this.renderCanvas2d();
          this.renderMini3dCanvas();
        }
      }
    });
    c2d.addEventListener('pointerleave', () => {
      this.hover2dPx = null;
      this.q('#st-px-readout').textContent = '';
      if (!this.painting2d && this.editMode === 'paint') this.renderCanvas2d();
    });
    c2d.addEventListener('pointerup', (e) => {
      if (this.uvDrag) { this.uvPointerUp(); return; }
      if (!this.painting2d || !this.shapeStartPx) return;
      const [px, py] = pxAt(e);
      const [sx, sy] = this.shapeStartPx;
      if (this.drawTool === 'line' || this.drawTool === 'rect' || this.drawTool === 'circle') {
        if (this.activeCrossSession) {
          const sess = this.activeCrossSession;
          const cell = cubeCrossCellAt(sx, sy, sess.faceSize);
          const symBounds: UVRectPx = cell?.cellRect ?? [0, 0, sess.tex.width, sess.tex.height];
          applyShapeTool(sess.tex, this.drawTool, sx, sy, px, py, this.paintOptsFor(this.drawTool, sess.clipRect, symBounds));
          this.flushCrossSession(false);
        } else {
          const clipRect = this.findFaceClipRect2d(sx, sy);
          const symBounds: UVRectPx = clipRect ?? [0, 0, this.project.texture.width, this.project.texture.height];
          applyShapeTool(this.project.texture, this.drawTool, sx, sy, px, py, this.paintOptsFor(this.drawTool, clipRect, symBounds));
          this.syncGpuTextures();
          this.renderCanvas2d();
          this.renderMini3dCanvas();
        }
      }
      this.painting2d = false;
      this.activeCrossSession = null;
      this.paintVisited = null;
      this.shapeStartPx = null;
      this.lastPaintPx = null;
    });

    // Procedural stamps targeting the selected element's actual UV islands!
    const applyStamp = (fn: (tex: StudioTexture, rect?: UVRectPx) => void, label: string) => {
      this.ensureCompareSnap();
      this.pushUndo();
      if (this.isCrossMode() && this.project.textures?.length) {
        const seen = new Set<string>();
        let count = 0;
        for (const slot of this.project.textures) {
          if (seen.has(slot.id)) continue;
          seen.add(slot.id);
          fn(slot, [0, 0, slot.width, slot.height]);
          count++;
        }
        this.syncGpuTextures();
        this.renderCanvas2d();
        this.renderMini3dCanvas();
        this.refreshActiveBlockThumb();
        this.emitStoreChange('paint');
        this.cb.onStatus(`Stamped ${label} (${count} faces)`);
        return;
      }
      const sel = this.selectedElement();
      const rects = sel
        ? elementUvRects({ ...this.project, uvRegions: undefined, elements: [sel] }).map((r) => r.uv)
        : [undefined];
      const targets = rects.length ? rects : [undefined];
      for (const r of targets) fn(this.project.texture, r);
      this.syncGpuTextures();
      this.renderCanvas2d();
      this.renderMini3dCanvas();
      this.refreshActiveBlockThumb();
      this.emitStoreChange('paint');
      this.cb.onStatus(`Stamped ${label} (${targets.length} UV region${targets.length === 1 ? '' : 's'})`);
    };
    this.q('#st-stamp-bevel').addEventListener('click', () => applyStamp((t, r) => stampBevel(t, r, this.activeLayer), 'Bevel'));
    this.q('#st-stamp-rivets').addEventListener('click', () => applyStamp((t, r) => stampRivets(t, r, hexToRgba(this.colorHex), this.activeLayer), 'Rivets'));
    this.q('#st-stamp-hazard').addEventListener('click', () => applyStamp((t, r) => stampHazardStripes(t, r, [242, 186, 28, 255], [32, 34, 40, 255], this.activeLayer), 'Hazard Stripes'));

    // Exports
    this.q('#st-btn-packzip').addEventListener('click', () => {
      try {
        this.cb.onStatus(this.store.exportZip());
      } catch (err) {
        this.cb.onError(err instanceof Error ? err.message : String(err));
      }
    });
    this.q('#st-btn-zip').addEventListener('click', () => {
      try {
        const zip = this.project.meta.isPatch
          ? buildWorkspaceZip({ ...this.workspace, projects: [this.project] })
          : buildCustomBlockModZip(this.project);
        downloadBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), `${this.project.meta.modId}_${this.project.meta.blockId}.zip`);
        this.cb.onStatus(`Exported single block mod "${this.project.meta.blockId}"`);
      } catch (err) {
        this.cb.onError(err instanceof Error ? err.message : String(err));
      }
    });
    this.q('#st-btn-obj').addEventListener('click', () => {
      const obj = compileProjectToObj(this.project, { yOffset: this.project.meta.isPatch ? 0.5 : 0 });
      downloadBlob(new Blob([obj], { type: 'text/plain' }), `${this.project.meta.modelName || this.project.meta.blockId}.obj`);
      const png = encodeLayerPng(this.project.texture, 'on');
      downloadBlob(new Blob([png as BlobPart], { type: 'image/png' }), `${this.project.meta.texName || this.project.meta.blockId}.png`);
      this.cb.onStatus(`Exported .obj + .png`);
    });
    this.q('#st-btn-bb').addEventListener('click', () => {
      const bb = exportBbmodel(this.project);
      downloadBlob(new Blob([bb], { type: 'application/json' }), `${this.project.meta.blockId}.bbmodel`);
      this.cb.onStatus(`Exported ${this.project.meta.blockId}.bbmodel`);
    });
  }

  private ensureCompareSnap(): void {
    this.captureCompareSnap(false);
  }

  private getCanvasTexDims(): { width: number; height: number; crossFaceSize: number } {
    if (this.isCrossMode() && this.editMode === 'paint') {
      const faceSize = this.activeCrossSession?.faceSize ?? composeCubeCross(this.project, this.activeLayer).faceSize;
      return { width: faceSize * 4, height: faceSize * 3, crossFaceSize: faceSize };
    }
    return { width: this.project.texture.width, height: this.project.texture.height, crossFaceSize: 0 };
  }

  private findFaceClipRect2d(px: number, py: number): UVRectPx | undefined {
    if (!this.clipToFace) return undefined;
    const regions = elementUvRects(this.project).filter((r) => !r.elementId.startsWith('atlas_'));
    const preferSel = regions.find(
      (r) =>
        r.elementId === this.selectedId &&
        px >= Math.min(r.uv[0], r.uv[2]) &&
        px < Math.max(r.uv[0], r.uv[2]) &&
        py >= Math.min(r.uv[1], r.uv[3]) &&
        py < Math.max(r.uv[1], r.uv[3]),
    );
    const anyHit =
      preferSel ??
      regions.find(
        (r) =>
          px >= Math.min(r.uv[0], r.uv[2]) &&
          px < Math.max(r.uv[0], r.uv[2]) &&
          py >= Math.min(r.uv[1], r.uv[3]) &&
          py < Math.max(r.uv[1], r.uv[3]),
      );
    return anyHit?.uv;
  }

  private findFaceClipRect3d(hit: THREE.Intersection): UVRectPx | undefined {
    if (!this.clipToFace || hit.faceIndex == null) return undefined;
    const elId = this.triElementIds[hit.faceIndex];
    const faceName = this.triFaceNames[hit.faceIndex] ?? '';
    const el = this.project.elements.find((x) => x.id === elId);
    if (!el) return undefined;
    if (el.kind === 'box' && faceName && faceName in el.faces) {
      return normalizeUv(el.faces[faceName as StudioFaceName].uv).rect;
    }
    if (el.kind === 'cylinder') {
      const surf = faceName === 'top' || faceName === 'bottom' ? faceName : 'side';
      return el.uv[surf];
    }
    if (el.kind === 'mesh') {
      const slotId = this.triTextureIds[hit.faceIndex] ?? activeTextureSlotId(this.project);
      const slot = findTextureSlot(this.project, slotId);
      return getMeshUvBoundsPx(el, slot.width, slot.height);
    }
    return undefined;
  }

  private openCrossSession(clipAt?: [number, number]): { faceSize: number; tex: StudioTexture; clipRect?: UVRectPx } {
    const onC = composeCubeCross(this.project, 'on');
    const offC = composeCubeCross(this.project, 'off');
    const emC = composeCubeCross(this.project, 'em');
    const tex: StudioTexture = {
      width: onC.width,
      height: onC.height,
      on: onC.rgba,
      off: offC.rgba,
      em: emC.rgba,
    };
    let clipRect: UVRectPx | undefined;
    if (this.clipToFace && clipAt) {
      clipRect = cubeCrossCellAt(clipAt[0], clipAt[1], onC.faceSize)?.cellRect;
    }
    this.activeCrossSession = { faceSize: onC.faceSize, tex, clipRect };
    return this.activeCrossSession;
  }

  private flushCrossSession(allLayers: boolean): void {
    const sess = this.activeCrossSession;
    if (!sess) return;
    const layers: TextureLayer[] = allLayers ? ['on', 'off', 'em'] : [this.activeLayer];
    for (const l of layers) {
      applyCrossBufferToSlots(this.project, l, sess.tex[l], sess.faceSize);
    }
    this.syncGpuTextures();
    this.renderCanvas2d();
    this.renderMini3dCanvas();
  }

  private raycastMain(e: PointerEvent): THREE.Intersection | null {
    if (!this.mainMesh) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.intersectObject(this.mainMesh, false)[0] ?? null;
  }

  private update3dHoverCursor(hit: THREE.Intersection | null): void {
    const mesh = this.cursor3dMesh;
    if (!mesh || !hit || !hit.uv || hit.faceIndex == null || !this.mainMesh) {
      if (mesh) mesh.visible = false;
      if (this.hover3dTexel) {
        this.hover3dTexel = null;
        this.renderMini3dCanvas();
      }
      return;
    }
    const slotId = this.triTextureIds[hit.faceIndex] ?? activeTextureSlotId(this.project);
    const slot = findTextureSlot(this.project, slotId);
    const u = hit.uv.x - Math.floor(hit.uv.x);
    const v = hit.uv.y - Math.floor(hit.uv.y);
    const px = Math.min(slot.width - 1, Math.max(0, Math.floor(u * slot.width)));
    const py = Math.min(slot.height - 1, Math.max(0, Math.floor((1 - v) * slot.height)));

    const worldNormal = (hit.face?.normal ?? new THREE.Vector3(0, 1, 0))
      .clone()
      .applyMatrix3(new THREE.Matrix3().getNormalMatrix(this.mainMesh.matrixWorld))
      .normalize();
    const upRef = Math.abs(worldNormal.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const tangent = new THREE.Vector3().crossVectors(upRef, worldNormal).normalize();
    const bitangent = new THREE.Vector3().crossVectors(worldNormal, tangent).normalize();
    const basis = new THREE.Matrix4().makeBasis(tangent, bitangent, worldNormal);
    mesh.quaternion.setFromRotationMatrix(basis);
    mesh.position.copy(hit.point).addScaledVector(worldNormal, 0.0025);

    let worldPerPx = 1 / Math.max(16, slot.width);
    const geo = this.mainMesh.geometry;
    const posAttr = geo.getAttribute('position');
    const uvAttr = geo.getAttribute('uv');
    const i0 = hit.faceIndex * 3;
    if (posAttr && uvAttr && i0 + 2 < posAttr.count) {
      const p0 = new THREE.Vector3().fromBufferAttribute(posAttr, i0).applyMatrix4(this.mainMesh.matrixWorld);
      const p1 = new THREE.Vector3().fromBufferAttribute(posAttr, i0 + 1).applyMatrix4(this.mainMesh.matrixWorld);
      const p2 = new THREE.Vector3().fromBufferAttribute(posAttr, i0 + 2).applyMatrix4(this.mainMesh.matrixWorld);
      const du0 = (uvAttr.getX(i0 + 1) - uvAttr.getX(i0)) * slot.width;
      const dv0 = (uvAttr.getY(i0 + 1) - uvAttr.getY(i0)) * slot.height;
      const du1 = (uvAttr.getX(i0 + 2) - uvAttr.getX(i0)) * slot.width;
      const dv1 = (uvAttr.getY(i0 + 2) - uvAttr.getY(i0)) * slot.height;
      const e0 = p1.distanceTo(p0);
      const e1 = p2.distanceTo(p0);
      const pe0 = Math.hypot(du0, dv0);
      const pe1 = Math.hypot(du1, dv1);
      const ratio = pe0 >= pe1 && pe0 > 0.2 ? e0 / pe0 : pe1 > 0.2 ? e1 / pe1 : worldPerPx;
      worldPerPx = Math.max(1 / 1024, Math.min(0.25, ratio));
    }
    const sz = Math.max(0.004, this.brushSize * worldPerPx);
    mesh.scale.set(sz, sz, 1);
    mesh.visible = true;

    this.hover3dTexel = { slotId, px, py, face: this.triFaceNames[hit.faceIndex] ?? '' };
    this.renderMini3dCanvas();
  }

  private pickAt3dEvent(e: PointerEvent) {
    const hit = this.raycastMain(e);
    if (!hit || hit.faceIndex == null) return;
    const elId = this.triElementIds[hit.faceIndex];
    const face = this.triFaceNames[hit.faceIndex] ?? '';
    const el = this.project.elements.find((x) => x.id === elId);
    if (elId && elId !== this.selectedId) {
      this.selectedId = elId;
      this.renderOutliner();
      this.renderElementProps();
      this.rebuildMeshOnly();
      this.syncTransformGizmo();
      this.renderCanvas2d();
    }
    // Clicking a surface highlights its UV rectangle (and opens its texture slot).
    if (el?.kind === 'cylinder' && (face === 'side' || face === 'top' || face === 'bottom')) {
      this.selectedCylSurface = face;
      this.syncUvEditBar();
      this.renderCanvas2d();
    } else if (face && el?.kind === 'box') {
      this.selectFace(face as StudioFaceName);
    } else if (el?.kind === 'mesh') {
      this.syncUvEditBar();
      this.renderCanvas2d();
    }
  }

  private paintAt3dEvent(e: PointerEvent, preHit?: THREE.Intersection | null) {
    const hit = preHit ?? this.raycastMain(e);
    if (!hit || !hit.uv) return;
    // Painting a face of another texture file edits that file.
    const triTex = hit.faceIndex != null ? this.triTextureIds[hit.faceIndex] : '';
    if (triTex && triTex !== activeTextureSlotId(this.project)) {
      this.selectTextureSlot(triTex);
      this.last3dPx = null;
    }
    const u = hit.uv.x - Math.floor(hit.uv.x), v = hit.uv.y - Math.floor(hit.uv.y);
    const px = Math.min(this.project.texture.width - 1, Math.max(0, Math.floor(u * this.project.texture.width)));
    const py = Math.min(this.project.texture.height - 1, Math.max(0, Math.floor((1 - v) * this.project.texture.height)));
    if (this.drawTool === 'eyedropper') {
      this.setActiveColor(rgbaToHex(readPixel(this.project.texture, this.activeLayer, px, py)));
      return;
    }
    const clipRect = this.findFaceClipRect3d(hit);
    const symBounds: UVRectPx = clipRect ?? [0, 0, this.project.texture.width, this.project.texture.height];
    const toolFor3d: DrawTool = this.drawTool === 'shift' || this.drawTool === 'line' || this.drawTool === 'rect' || this.drawTool === 'circle' ? 'pencil' : this.drawTool;
    const opts = this.paintOptsFor(toolFor3d, clipRect, symBounds);
    if (this.drawTool === 'fill') {
      bucketFill(this.project.texture, px, py, opts);
    } else {
      if (this.last3dPx && Math.hypot(px - this.last3dPx[0], py - this.last3dPx[1]) <= 24) {
        strokeBrushLine(this.project.texture, this.last3dPx[0], this.last3dPx[1], px, py, opts, this.paintVisited ?? undefined);
      } else {
        stampBrushDab(this.project.texture, px, py, opts, this.paintVisited ?? undefined);
      }
      this.last3dPx = [px, py];
    }
    this.syncGpuTextures();
    this.renderCanvas2d();
    this.renderMini3dCanvas();
    this.q('#st-px-readout').textContent = `3D Surface Px ${px}, ${py} (${this.activeLayer})`;
  }

  private selectWorkspaceBlock(idx: number) {
    if (idx < 0 || idx >= this.workspace.projects.length || idx === this.activeBlockIndex) return;
    this.activeBlockIndex = idx;
    this.selectedId = this.project.elements[0]?.id ?? null;
    if (this.activeLayer !== 'on' && !layerHasPixels(this.project.texture, this.activeLayer)) {
      this.activeLayer = 'on';
      this.syncLayerButtons();
    }
    this.compareSnap = null;
    this.compareCrossTex = null;
    this.captureCompareSnap(true);
    this.allocateGpuTextures();
    this.syncAll();
  }

  private syncAll() {
    this.q('#st-pack-badge').textContent = String(this.workspace.projects.length);
    this.renderBlockList();
    this.renderOutliner();
    this.renderElementProps();
    this.renderMeta();
    this.rebuildMeshOnly();
    this.syncTransformGizmo();
    this.syncGpuTextures();
    this.syncCubeMapBar();
    this.colorPicker?.setCurrentTexture(this.getCurrentPaletteRgba());
    this.renderCanvas2d();
    this.renderMini3dCanvas();
    this.updateUndoButtons();
    this.refreshDoorGizmo();
    this.renderTextureList();
    this.syncUvEditBar();
  }

  private thumbSrcFor(p: StudioProject): string {
    const iso = blockThumbCache.renderProjectThumb(p);
    if (iso) return iso;
    const { width, height, on } = p.texture;
    this.thumbBufferCanvas.width = width;
    this.thumbBufferCanvas.height = height;
    const tctx = this.thumbBufferCanvas.getContext('2d')!;
    const img = tctx.createImageData(width, height);
    img.data.set(on);
    tctx.putImageData(img, 0, 0);
    return this.thumbBufferCanvas.toDataURL();
  }

  private refreshActiveBlockThumb() {
    blockThumbCache.invalidate(this.project.meta.blockId);
    const img = this.root.querySelector<HTMLImageElement>(`.st-brow[data-bidx="${this.activeBlockIndex}"] img.st-thumb`);
    if (img) img.src = this.thumbSrcFor(this.project);
  }

  private renderBlockList() {
    const host = this.q('#st-blocks');
    const q = this.blockFilter;
    const rows = this.workspace.projects
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => !q || p.meta.blockId.toLowerCase().includes(q) || p.meta.name.toLowerCase().includes(q));

    host.innerHTML = rows.map(({ p, idx }) => {
      const sel = idx === this.activeBlockIndex ? 'sel' : '';
      const hasOff = layerHasPixels(p.texture, 'off');
      const hasEm = layerHasPixels(p.texture, 'em');
      return `<div class="st-brow ${sel}" data-bidx="${idx}" title="${esc(p.meta.name)} (${esc(p.meta.blockId)})">
        <img class="st-thumb" src="${this.thumbSrcFor(p)}" alt="" />
        <div class="st-bmeta">
          <div class="st-bname">${esc(p.meta.name)}</div>
          <div class="st-bid">${esc(p.meta.blockId)}</div>
        </div>
        <span class="st-bdots">
          ${hasOff ? '<span class="st-dot off" title="Has Inactive texture">OFF</span>' : ''}
          ${hasEm ? '<span class="st-dot em" title="Has Emissions glow map">EM</span>' : ''}
          ${this.workspace.projects.length > 1 ? `<button type="button" class="st-bdel" data-bdel="${idx}" title="Remove block from pack">×</button>` : ''}
        </span>
      </div>`;
    }).join('');

    host.querySelectorAll<HTMLElement>('.st-brow').forEach((row) => {
      const idx = Number(row.dataset.bidx);
      const p = this.workspace.projects[idx]!;
      row.addEventListener('click', (ev) => {
        const delBtn = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-bdel]');
        if (delBtn && this.workspace.projects.length > 1) {
          const removedName = p.meta.blockId;
          this.selfNotifying = true;
          let ok = false;
          try { ok = this.store.deleteBlock(idx); } finally { this.selfNotifying = false; }
          if (ok) {
            blockThumbCache.invalidate();
            this.allocateGpuTextures();
            this.syncAll();
            this.emitStoreChange('workspace');
            this.cb.onStatus(`Removed "${removedName}" from pack`);
          }
          return;
        }
        this.selectWorkspaceBlock(idx);
      });
    });
  }

  private renderOutliner() {
    const list = this.q('#st-outliner');
    const p = this.project;
    const open = (k: string) => !this.olClosed.has(k);
    const tri = (k: string) => `<button type="button" class="ol-tri" data-ol-toggle="${k}" title="Expand / collapse">${open(k) ? '&#9662;' : '&#9656;'}</button>`;
    const pad = (depth: number) => `style="padding-left:${4 + depth * 14}px"`;
    const originOn = this.originHelpers[0]?.visible !== false;
    const slots: StudioTextureSlot[] = p.textures?.length
      ? p.textures
      : [{ ...(p.texture as StudioTextureSlot), id: '', name: `${p.meta.texName || p.meta.blockId}.png` }];
    const activeSlot = activeTextureSlotId(p);
    const rows: string[] = [];
    rows.push(`<div class="ol-row ol-root" ${pad(0)}>${tri('root')}${treeIconSvg('assembly')}<span class="ol-name"><b>${esc(p.meta.name || p.meta.blockId)}</b> <small>(${esc(p.meta.blockId)})</small></span></div>`);
    if (open('root')) {
      rows.push(`<div class="ol-row" data-ol="meta" ${pad(1)} title="Spacebox block properties"><span class="ol-tri"></span>${treeIconSvg('settings')}<span class="ol-name">Block Definition</span></div>`);
      rows.push(`<div class="ol-row" data-ol="origin" ${pad(1)} title="Origin and FrontDirection arrow"><span class="ol-tri"></span>${treeIconSvg('origin')}<span class="ol-name">Origin / FrontDirection</span><span class="ol-acts"><button type="button" class="ol-eye${originOn ? '' : ' off'}" data-ol-origin="1" title="Show / hide the origin axes">${iconSvg('eye', 12)}</button></span></div>`);
      rows.push(`<div class="ol-row" ${pad(1)}>${tri('tex')}${treeIconSvg('textures')}<span class="ol-name">Textures <small>${slots.length}</small></span></div>`);
      if (open('tex')) {
        for (const sl of slots) {
          rows.push(`<div class="ol-row ol-tex${sl.id === activeSlot ? ' sel' : ''}" data-ol-slot="${esc(sl.id)}" ${pad(2)} title="Edit ${esc(sl.name)}"><span class="ol-tri"></span><img src="${this.slotThumbUrl(sl)}" alt="" width="14" height="14" class="ol-thumb" /><span class="ol-name">${esc(sl.name)}</span><small class="ol-dim">${sl.width}x${sl.height}</small></div>`);
        }
      }
      rows.push(`<div class="ol-row" ${pad(1)}>${tri('geo')}${treeIconSvg('group')}<span class="ol-name">Parts <small>${p.elements.length}</small></span></div>`);
      if (open('geo')) {
        for (const el of p.elements) {
          const sel = el.id === this.selectedId ? ' sel' : '';
          const vis = el.visible !== false;
          const icon = el.kind === 'box' ? treeIconSvg('box') : el.kind === 'cylinder' ? treeIconSvg('cylinder') : treeIconSvg('mesh');
          rows.push(`<div class="st-el ol-row ol-part${sel}${vis ? '' : ' hidden-part'}${el.locked ? ' locked' : ''}" data-id="${el.id}" ${pad(2)} title="${el.kind} part (double-click the name to rename)">
            <span class="ol-tri"></span>${icon}
            <span class="st-elname ol-name" data-ol-rename="${el.id}">${esc(el.name)}</span>
            <span class="ol-acts">
              <button type="button" class="st-eye ol-eye${vis ? '' : ' off'}" data-eye="${el.id}" title="Show / hide part">${iconSvg('eye', 12)}</button>
              <button type="button" class="ol-lock${el.locked ? ' on' : ''}" data-lock="${el.id}" title="Lock / unlock part">${iconSvg('lock', 12)}</button>
            </span>
          </div>`);
        }
      }
    }
    list.innerHTML = rows.join('');
    list.classList.add('ol-tree');
  }

  /** One delegated handler for the outliner tree (bound once). */
  private bindOutliner() {
    const list = this.q('#st-outliner');
    list.addEventListener('click', (ev) => {
      const t = ev.target as HTMLElement;
      const btn = t.closest<HTMLButtonElement>('button');
      if (btn?.dataset.olToggle) {
        const k = btn.dataset.olToggle;
        if (this.olClosed.has(k)) this.olClosed.delete(k); else this.olClosed.add(k);
        this.renderOutliner();
        return;
      }
      if (btn?.dataset.olOrigin) {
        const on = !(this.originHelpers[0]?.visible !== false);
        for (const h of this.originHelpers) h.visible = on;
        this.renderOutliner();
        return;
      }
      if (btn?.dataset.eye) {
        const el = this.project.elements.find((x) => x.id === btn.dataset.eye);
        if (el) { this.pushUndo(); el.visible = el.visible === false; this.syncAll(); }
        return;
      }
      if (btn?.dataset.lock) {
        const el = this.project.elements.find((x) => x.id === btn.dataset.lock);
        if (el) {
          this.pushUndo();
          el.locked = !el.locked;
          this.renderOutliner();
          this.renderElementProps();
          this.syncTransformGizmo();
          this.cb.onStatus(`${el.name} ${el.locked ? 'locked' : 'unlocked'}`);
        }
        return;
      }
      const row = t.closest<HTMLElement>('.ol-row');
      if (!row) return;
      if (row.dataset.ol === 'meta') { this.root.querySelector<HTMLButtonElement>('#st-rtabs button[data-rtab="block"]')?.click(); return; }
      if (row.dataset.olSlot !== undefined) { this.selectTextureSlot(row.dataset.olSlot); this.renderOutliner(); return; }
      if (row.dataset.id) {
        this.selectedId = row.dataset.id;
        this.renderOutliner();
        this.renderElementProps();
        this.rebuildMeshOnly();
        this.syncTransformGizmo();
        this.renderCanvas2d();
      }
    });
    list.addEventListener('dblclick', (ev) => {
      const span = (ev.target as HTMLElement).closest<HTMLElement>('[data-ol-rename]');
      const id = span?.dataset.olRename;
      const el = id ? this.project.elements.find((x) => x.id === id) : undefined;
      if (!span || !el) return;
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = el.name;
      inp.className = 'ol-rename';
      span.replaceWith(inp);
      inp.focus();
      inp.select();
      let done = false;
      const finish = (commit: boolean) => {
        if (done) return;
        done = true;
        const v = inp.value.trim();
        if (commit && v && v !== el.name) { this.pushUndo(); el.name = v; this.syncAll(); }
        else this.renderOutliner();
      };
      inp.addEventListener('keydown', (k) => {
        if (k.key === 'Enter') finish(true);
        else if (k.key === 'Escape') finish(false);
        k.stopPropagation();
      });
      inp.addEventListener('blur', () => finish(true));
    });
  }

  private renderElementProps() {
    const host = this.q('#st-el-props');
    const el = this.selectedElement();
    if (!el) { host.innerHTML = '<div class="muted">Click any part in the 3D view or Outliner.</div>'; return; }

    const bounds = getElementBounds(el);
    const toUi = (v: number) => this.unitMode === 'px' ? Number((v * 16).toFixed(2)) : Number(v.toFixed(4));
    const fromUi = (v: number) => {
      const blk = this.unitMode === 'px' ? v / 16 : v;
      return this.snapGrid ? snapBlock(blk, 32) : Number(blk.toFixed(4));
    };
    const step = this.unitMode === 'px' ? '0.5' : '0.03125';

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
      const islands = elementUvRects({ ...this.project, uvRegions: undefined, elements: [el] }).length;
      extraHtml = `<div class="muted" style="font-size:11px;margin-top:6px">Mesh assembly: ${Math.floor(el.indices.length / 3)} tris, ${islands} UV island${islands === 1 ? '' : 's'}</div>`;
    }

    host.innerHTML = `
      <label class="f">Part Name <input id="st-el-name" type="text" value="${esc(el.name)}" /></label>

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
            <button type="button" data-qact="snap-px" title="Snap position & size cleanly to 1/16 px grid">Snap Px</button>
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
        ${axisGroup('rot', el.rotation, '5', true)}
      </div>

      <div class="st-qstrip">
        <button type="button" data-qact="mirror-x">Mirror X</button>
        <button type="button" data-qact="mirror-y">Mirror Y</button>
        <button type="button" data-qact="mirror-z">Mirror Z</button>
      </div>
      ${extraHtml}
    `;

    // Track undo before editing any transform text/number field
    let pushedOnFocus = false;
    const ensureUndo = () => {
      if (!pushedOnFocus) {
        this.pushUndo();
        pushedOnFocus = true;
      }
    };

    host.querySelector('#st-el-name')?.addEventListener('input', (e) => {
      ensureUndo();
      el.name = (e.target as HTMLInputElement).value;
      this.renderOutliner();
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
          const cur = getElementBounds(el).size;
          cur[a] = Math.max(1 / 64, Math.abs(fromUi(raw)));
          setElementSize(el, cur);
        } else if (grp === 'pivot') {
          const piv: V3 = [...el.pivot] as V3;
          piv[a] = fromUi(raw);
          setElementPivot(el, piv, true);
        } else if (grp === 'rot') {
          el.rotation[a] = raw;
        }
        this.rebuildMeshOnly();
        this.syncTransformGizmo();
        this.renderCanvas2d();
      });
    });

    host.querySelectorAll<HTMLInputElement>('input[data-scalar]').forEach((inp) => {
      inp.addEventListener('focus', () => { pushedOnFocus = false; });
      inp.addEventListener('input', () => {
        if (el.kind !== 'cylinder') return;
        ensureUndo();
        const prop = inp.dataset.scalar as 'radiusTop' | 'radiusBottom';
        el[prop] = Math.max(0, fromUi(Number(inp.value) || 0));
        this.rebuildMeshOnly();
        this.renderElementProps();
      });
    });
    host.querySelector<HTMLInputElement>('input[data-raw="segments"]')?.addEventListener('input', (e) => {
      if (el.kind !== 'cylinder') return;
      ensureUndo();
      el.segments = Math.max(6, Math.min(64, Math.round(Number((e.target as HTMLInputElement).value) || 12)));
      this.rebuildMeshOnly();
      this.renderCanvas2d();
    });
    host.querySelector('#st-cyl-axis')?.addEventListener('change', (e) => {
      if (el.kind !== 'cylinder') return;
      this.pushUndo();
      el.axis = (e.target as HTMLSelectElement).value as AxisName;
      this.rebuildMeshOnly();
      this.syncTransformGizmo();
      this.renderElementProps();
    });

    host.querySelectorAll<HTMLButtonElement>('button[data-qact]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.pushUndo();
        const act = btn.dataset.qact!;
        const b = getElementBounds(el);
        if (act === 'center-xz') setElementPosition(el, [0, b.center[1], 0]);
        else if (act === 'floor-y') translateElementBy(el, [0, -0.5 - b.min[1], 0]);
        else if (act === 'snap-px') {
          setElementPosition(el, [snapBlock(b.center[0], 16), snapBlock(b.center[1], 16), snapBlock(b.center[2], 16)]);
          setElementSize(el, [Math.max(1 / 16, snapBlock(b.size[0], 16)), Math.max(1 / 16, snapBlock(b.size[1], 16)), Math.max(1 / 16, snapBlock(b.size[2], 16))]);
        } else if (act === 'piv-center') setElementPivot(el, getElementWorldCenter(el), true);
        else if (act === 'piv-origin') setElementPivot(el, [0, 0, 0], true);
        else if (act === 'rot-90y') el.rotation[1] = (el.rotation[1] + 90) % 360;
        else if (act === 'rot-zero') el.rotation = [0, 0, 0];
        else if (act === 'rot-bake') bakeElementRotation(el);
        else if (act === 'mirror-x' || act === 'mirror-y' || act === 'mirror-z') {
          mirrorElementAxis(el, act.slice(-1) as AxisName);
        }
        this.syncAll();
        this.emitStoreChange('paint');
      });
    });

    attachNumericScrubbing(host);
    if (el.locked) {
      host.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('input, button, select').forEach((c) => { c.disabled = true; });
      host.insertAdjacentHTML('afterbegin', '<div class="muted ol-locked-note">Locked: unlock the part in the outliner to edit it.</div>');
    }
  }

  private attachSplitters(): void {
    const main = this.root.querySelector<HTMLElement>('.st-main');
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
        onResize: () => this.resizeViewport(),
      });
    }
    if (col2 && !col2.querySelector('.ui-splitter[data-splitter-id="studio-col2"]')) {
      new Splitter({
        id: 'studio-col2',
        container: main,
        targetPanel: col2,
        cssVar: '--st-col2-w',
        // Half of the space between the docks: the 2D UV pane and the 3D viewport start 50/50.
        defaultPx: Math.max(260, Math.round(((main.clientWidth || 1600) - 200 - 304) / 2)),
        minPx: 180,
        maxPx: 1400,
        direction: 'left',
        onResize: () => this.resizeViewport(),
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
        onResize: () => this.resizeViewport(),
      });
    }
  }

  private renderMeta() {
    const m = this.project.meta;
    this.q<HTMLInputElement>('#st-blockid').value = m.blockId;
    this.q<HTMLInputElement>('#st-name').value = m.name;
    this.q<HTMLInputElement>('#st-desc').value = m.description;
    this.q<HTMLSelectElement>('#st-type').value = m.type;
    this.q('#st-type-help').textContent = BLOCK_TYPE_HELP[m.type] ?? '';
    this.q<HTMLInputElement>('#st-mass').value = String(m.mass);
    this.q<HTMLInputElement>('#st-dur').value = String(m.durability);
    this.q<HTMLInputElement>('#st-drill').value = String(m.powerToDrill);
    this.q<HTMLInputElement>('#st-eff').value = String(m.efficiency ?? 1);
    this.q<HTMLInputElement>('#st-transp').checked = m.isTransparent;
    this.q<HTMLInputElement>('#st-ispatch').checked = Boolean(m.isPatch);
    this.q<HTMLInputElement>('#st-recipe').value = m.ingredients.map((r) => `${r.item}:${r.qty}`).join(', ');
    this.q<HTMLSelectElement>('#st-tex-size').value = String(this.project.texture.width);
    this.renderValidation();
    if (this.showRawJson) this.renderRawJson();
  }

  private renderRawJson() {
    const m = this.project.meta;
    const model = m.modelName || m.blockId;
    const tex = m.texName || `${m.blockId}Tex`;
    const hasOff = layerHasPixels(this.project.texture, 'off');
    const offName = tex.endsWith('_off') ? tex : m.isPatch ? `${tex}_off` : `${tex}Off`;
    const faces = (n: string) => ({ All: n, Up: n, Down: n, Left: n, Right: n, Forward: n, Back: n });
    const obj = m.isPatch
      ? { ID: m.blockId, Model: model, IsTransparent: m.isTransparent, FrontDirection: m.frontDirection, Textures: hasOff ? { Active: faces(tex), Inactive: faces(offName) } : { Active: faces(tex) } }
      : { ID: m.blockId, Name: m.name, Description: m.description, Category: m.category, Type: m.type === 'cube' ? 'block' : m.type, Model: model, IsTransparent: m.isTransparent, FrontDirection: m.frontDirection, Mass: m.mass, Durability: m.durability, PowerToDrill: m.powerToDrill, Textures: hasOff ? { Active: faces(tex), Inactive: faces(offName) } : { Active: faces(tex) } };
    this.q<HTMLElement>('#st-raw-json').innerHTML = highlightJsonHtml(JSON.stringify(obj, null, 2));
  }

  private renderValidation() {
    const cnt = this.q('#st-name-cnt');
    const len = this.project.meta.name.length;
    cnt.textContent = `${len}/20`;
    cnt.style.color = len > 20 || len === 0 ? 'var(--bad)' : 'var(--dim)';

    const check = validateStudioProject(this.project);
    const box = this.q('#st-valid');
    if (check.valid) {
      box.style.display = 'none';
      box.textContent = '';
    } else {
      box.style.display = '';
      box.className = 'st-valid bad';
      box.innerHTML = check.errors.map((e) => `<div>${esc(e)}</div>`).join('');
    }
    if (this.showRawJson) this.renderRawJson();
  }

  private effectiveZoom(): number {
    if (this.canvasZoom !== 'fit') return this.canvasZoom;
    const dims = this.getCanvasTexDims();
    const wrap = this.q<HTMLElement>('#st-canvas-wrap');
    const availW = Math.max(128, (wrap?.clientWidth || 280) - 24);
    const availH = Math.max(128, (wrap?.clientHeight || 280) - 28);
    const zw = Math.floor(availW / dims.width);
    const zh = Math.floor(availH / dims.height);
    return Math.max(1, Math.min(16, Math.min(zw, zh) || 2));
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Edit / Paint modes, texture slots and interactive UV editing
  // ---------------------------------------------------------------------------------------------------------------

  /** Edit = select parts/faces and drag UV rectangles; Paint = brushes on the 2D canvas and the 3D surface. */
  private setEditMode(mode: 'edit' | 'paint') {
    this.editMode = mode;
    this.root.querySelectorAll('#st-mode button').forEach((b) =>
      b.classList.toggle('on', (b as HTMLButtonElement).dataset.mode === mode),
    );
    if (mode === 'paint' && this.vpTool !== 'paint3d') this.setViewportTool('paint3d');
    if (mode === 'edit' && this.vpTool === 'paint3d') this.setViewportTool('translate');
    const drawTools = this.root.querySelector<HTMLElement>('#st-draw-tools');
    if (drawTools) drawTools.style.opacity = mode === 'paint' ? '1' : '0.45';
    this.uvDrag = null;
    this.activeCrossSession = null;
    this.syncUvEditBar();
    this.renderCanvas2d();
    this.renderMini3dCanvas();
    this.cb.onStatus(mode === 'edit' ? 'Edit mode: drag UV rectangles, click faces' : 'Paint mode: brush on the texture or the 3D model');
  }

  private selectedBox(): StudioBox | null {
    const el = this.selectedElement();
    return el && el.kind === 'box' ? el : null;
  }

  /** Faces of a box that sample the texture slot being edited. */
  private facesOnActiveSlot(el: StudioBox): StudioFaceName[] {
    const active = activeTextureSlotId(this.project);
    return UV_FACES.filter((f) => !el.faces[f].hidden && (!this.project.textures?.length || findTextureSlot(this.project, el.faces[f].textureId).id === active));
  }

  /** The project limited to what samples the edited slot (for the UV wireframe overlay). */
  private projectOnActiveSlot(): StudioProject {
    if (!this.project.textures?.length) return this.project;
    const active = activeTextureSlotId(this.project);
    const elements = this.project.elements
      .filter((e) => e.kind === 'box' || findTextureSlot(this.project, e.textureId).id === active)
      .map((e) => {
        if (e.kind !== 'box') return e;
        const faces = { ...e.faces };
        for (const f of UV_FACES) if (findTextureSlot(this.project, e.faces[f].textureId).id !== active) faces[f] = { ...faces[f], hidden: true };
        return { ...e, faces };
      });
    return { ...this.project, elements };
  }

  /** Makes slot `id` the edited texture and refreshes the canvas, GPU textures and list. */
  private selectTextureSlot(id: string) {
    if (!setActiveTextureSlot(this.project, id)) return;
    this.compareSnap = null;
    this.compareCrossTex = null;
    this.captureCompareSnap(true);
    this.allocateGpuTextures();
    this.rebuildMeshOnly();
    this.renderMeta();
    this.colorPicker?.setCurrentTexture(this.getCurrentPaletteRgba());
    this.renderCanvas2d();
    this.renderMini3dCanvas();
    this.renderTextureList();
    this.syncUvEditBar();
  }

  /** Selects a face of the selected box; switches to its texture slot so the canvas shows the right image. */
  private selectFace(face: StudioFaceName) {
    this.selectedFace = face;
    const box = this.selectedBox();
    if (box && this.project.textures?.length) {
      const id = findTextureSlot(this.project, box.faces[face].textureId).id;
      if (id !== activeTextureSlotId(this.project)) { this.selectTextureSlot(id); return; }
    }
    this.syncUvEditBar();
    this.renderCanvas2d();
  }

  private syncUvEditBar() {
    this.syncCubeMapBar();
    const bar = this.root.querySelector<HTMLElement>('#st-uv-edit-bar');
    if (!bar) return;
    bar.style.display = this.editMode === 'edit' ? '' : 'none';
    const drawTools = this.root.querySelector<HTMLElement>('#st-draw-tools');
    if (drawTools) drawTools.style.opacity = this.editMode === 'paint' ? '1' : '0.45';

    const el = this.selectedElement();
    const box = el && el.kind === 'box' ? el : null;
    if (box && (!this.selectedFace || box.faces[this.selectedFace].hidden)) {
      this.selectedFace = this.facesOnActiveSlot(box)[0] ?? UV_FACES.find((f) => !box.faces[f].hidden) ?? null;
    }
    if (!box) this.selectedFace = null;

    const surfHost = bar.querySelector<HTMLElement>('#st-uv-surfaces');
    if (surfHost) {
      if (box) {
        surfHost.innerHTML = UV_FACES.map((f) =>
          `<button type="button" data-uvface="${f}" class="${f === this.selectedFace ? 'on' : ''}" title="${SPACEBOX_FACE_LABEL[f]} (${f})"${box.faces[f].hidden ? ' disabled' : ''}>${SPACEBOX_FACE_SHORT[f]}</button>`,
        ).join('');
      } else if (el?.kind === 'cylinder') {
        surfHost.innerHTML = CYLINDER_SURFACES.map((s) =>
          `<button type="button" data-cylsurf="${s}" class="${s === this.selectedCylSurface ? 'on' : ''}">${s[0]!.toUpperCase()}${s.slice(1)}</button>`,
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
      else b.disabled = !box || !this.selectedFace;
    });
    const modeSel = bar.querySelector<HTMLSelectElement>('#st-uv-mode');
    if (modeSel) { modeSel.value = box?.uvMode === 'box' ? 'box' : 'face'; modeSel.disabled = !box; }

    const xIn = bar.querySelector<HTMLInputElement>('#st-uv-x');
    const yIn = bar.querySelector<HTMLInputElement>('#st-uv-y');
    const wIn = bar.querySelector<HTMLInputElement>('#st-uv-w');
    const hIn = bar.querySelector<HTMLInputElement>('#st-uv-h');
    let curRect: UVRectPx | null = null;
    let extraText = '';
    if (box && this.selectedFace) {
      const f = box.faces[this.selectedFace];
      curRect = normalizeUv(f.uv).rect;
      const slot = findTextureSlot(this.project, f.textureId);
      extraText = `${SPACEBOX_FACE_LABEL[this.selectedFace]}${f.rotation ? ` rot ${f.rotation}°` : ''}${f.repeat ? ` x${f.repeat[0]}x${f.repeat[1]}` : ''}${this.project.textures?.length ? ` · ${slot.name}` : ''}`;
    } else if (el?.kind === 'cylinder') {
      curRect = el.uv[this.selectedCylSurface];
      const slot = findTextureSlot(this.project, el.textureId);
      extraText = `Cylinder ${this.selectedCylSurface}${this.project.textures?.length ? ` · ${slot.name}` : ''}`;
    } else if (el?.kind === 'mesh') {
      const slot = findTextureSlot(this.project, el.textureId);
      curRect = getMeshUvBoundsPx(el, slot.width, slot.height);
      extraText = `Mesh UV bounds${this.project.textures?.length ? ` · ${slot.name}` : ''}`;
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

  /** Texture pixel under the pointer (fractional, may lie outside the texture). */
  private texPxAt(ev: { clientX: number; clientY: number }): [number, number] {
    const c2d = this.q<HTMLCanvasElement>('#st-canvas');
    const dims = this.getCanvasTexDims();
    const r = c2d.getBoundingClientRect();
    return [
      ((ev.clientX - r.left) / Math.max(1, r.width)) * dims.width,
      ((ev.clientY - r.top) / Math.max(1, r.height)) * dims.height,
    ];
  }

  private uvPointerDown(e: PointerEvent) {
    const [px, py] = this.texPxAt(e);
    const grab = Math.max(0.75, 6 / this.effectiveZoom());
    const sel = this.selectedElement();
    const activeSlotId = activeTextureSlotId(this.project);

    const tryElement = (el: StudioElement): { kind: 'box' | 'cylinder' | 'mesh'; face?: StudioFaceName; surface?: CylinderSurface; handle: UvHandle } | null => {
      if (el.kind === 'box') {
        const faces = this.facesOnActiveSlot(el);
        const order = this.selectedFace && faces.includes(this.selectedFace) ? [this.selectedFace, ...faces.filter((f) => f !== this.selectedFace)] : faces;
        const h = hitTestUv(el, order, px, py, grab);
        return h ? { kind: 'box', face: h.face, handle: h.handle } : null;
      }
      if (el.kind === 'cylinder') {
        if (this.project.textures?.length && findTextureSlot(this.project, el.textureId).id !== activeSlotId) return null;
        const order: CylinderSurface[] = [this.selectedCylSurface, ...(['side', 'top', 'bottom'] as const).filter((s) => s !== this.selectedCylSurface)];
        const h = hitTestCylinderUv(el, order, px, py, grab);
        return h ? { kind: 'cylinder', surface: h.surface, handle: h.handle } : null;
      }
      if (this.project.textures?.length && findTextureSlot(this.project, el.textureId).id !== activeSlotId) return null;
      const h = hitTestMeshUv(el, px, py, this.project.texture.width, this.project.texture.height, grab);
      return h ? { kind: 'mesh', handle: h } : null;
    };

    let targetEl = sel;
    let hit = sel && sel.visible !== false ? tryElement(sel) : null;
    if (!hit && this.showAllUvs) {
      for (const el of this.project.elements) {
        if (el === sel || el.visible === false) continue;
        const h = tryElement(el);
        if (h) {
          this.selectedId = el.id;
          targetEl = el;
          this.renderOutliner();
          this.renderElementProps();
          this.rebuildMeshOnly();
          this.syncTransformGizmo();
          hit = h;
          break;
        }
      }
    }
    if (!hit || !targetEl) return;
    this.ensureCompareSnap();
    this.pushUndo();
    if (hit.kind === 'box' && targetEl.kind === 'box' && hit.face) {
      this.selectedFace = hit.face;
      this.uvDrag = { kind: 'box', face: hit.face, handle: hit.handle, start: [px, py], startEl: cloneElement(targetEl) as StudioBox };
    } else if (hit.kind === 'cylinder' && targetEl.kind === 'cylinder' && hit.surface) {
      this.selectedCylSurface = hit.surface;
      this.uvDrag = { kind: 'cylinder', surface: hit.surface, handle: hit.handle, start: [px, py], startEl: cloneElement(targetEl) as StudioCylinder };
    } else if (hit.kind === 'mesh' && targetEl.kind === 'mesh') {
      this.uvDrag = { kind: 'mesh', handle: hit.handle, start: [px, py], startEl: cloneElement(targetEl) as StudioMesh };
    }
    (e.target as Element).setPointerCapture?.(e.pointerId);
    this.syncUvEditBar();
    this.renderCanvas2d();
  }

  private uvPointerMove(e: PointerEvent) {
    const d = this.uvDrag;
    const el = this.selectedElement();
    if (!d || !el) return;
    const [px, py] = this.texPxAt(e);
    const dx = px - d.start[0], dy = py - d.start[1];
    const w = this.project.texture.width, h = this.project.texture.height;
    if (d.kind === 'box' && el.kind === 'box') {
      applyUvDrag(el, d.startEl, d.face, d.handle, dx, dy, w, h);
    } else if (d.kind === 'cylinder' && el.kind === 'cylinder') {
      applyCylinderUvDrag(el, d.startEl, d.surface, d.handle, dx, dy, w, h);
    } else if (d.kind === 'mesh' && el.kind === 'mesh') {
      applyMeshUvDrag(el, d.startEl, d.handle, dx, dy, w, h);
    }
    this.rebuildMeshOnly();
    this.renderCanvas2d();
    this.syncUvEditBar();
  }

  private uvPointerUp() {
    if (!this.uvDrag) return;
    this.uvDrag = null;
    this.emitStoreChange('paint');
  }

  /** Cursor for the handle under the pointer in Edit mode. */
  private uvHoverCursor(e: PointerEvent): string {
    const el = this.selectedElement();
    if (!el) return 'default';
    const [px, py] = this.texPxAt(e);
    const grab = Math.max(0.75, 6 / this.effectiveZoom());
    let handle: UvHandle | null = null;
    if (el.kind === 'box') {
      handle = hitTestUv(el, this.facesOnActiveSlot(el), px, py, grab)?.handle ?? null;
    } else if (el.kind === 'cylinder') {
      handle = hitTestCylinderUv(el, ['side', 'top', 'bottom'], px, py, grab)?.handle ?? null;
    } else {
      handle = hitTestMeshUv(el, px, py, this.project.texture.width, this.project.texture.height, grab);
    }
    if (!handle) return 'default';
    if (handle === 'move') return 'move';
    return ({ n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' } as Record<string, string>)[handle] ?? 'default';
  }

  /** Edit-mode overlay: the selected part's face/surface/mesh rectangles (or all parts) with labels and handles. */
  private drawUvEditOverlay(ctx: CanvasRenderingContext2D, z: number) {
    const sel = this.selectedElement();
    const activeSlot = activeTextureSlotId(this.project);
    const drawRectOverlay = (rect: UVRectPx, label: string, isSel: boolean, active: boolean) => {
      const [x0, y0, x1, y1] = rect;
      ctx.fillStyle = active ? 'rgba(217,130,43,0.20)' : isSel ? 'rgba(255,207,92,0.08)' : 'rgba(89,194,255,0.06)';
      ctx.fillRect(x0 * z, y0 * z, (x1 - x0) * z, (y1 - y0) * z);
      ctx.lineWidth = active ? 2 : 1;
      ctx.strokeStyle = active ? '#d9822b' : isSel ? '#ffcf5c' : 'rgba(89,194,255,0.55)';
      ctx.strokeRect(x0 * z + 0.5, y0 * z + 0.5, Math.max(1, (x1 - x0) * z - 1), Math.max(1, (y1 - y0) * z - 1));
      if ((x1 - x0) * z >= 12 && (y1 - y0) * z >= 12) {
        ctx.fillStyle = active ? '#d9822b' : 'rgba(220,220,224,0.85)';
        ctx.fillText(label, x0 * z + 3, y0 * z + 2);
      }
      if (active) {
        ctx.fillStyle = '#d9822b';
        for (const [hx, hy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1], [x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2]] as const) {
          ctx.fillRect(hx * z - 3, hy * z - 3, 6, 6);
        }
      }
    };

    ctx.font = '10px "Cascadia Mono", Consolas, monospace';
    ctx.textBaseline = 'top';
    for (const el of this.project.elements) {
      if (el.visible === false || (!this.showAllUvs && el !== sel)) continue;
      const isSel = el === sel;
      if (el.kind === 'box') {
        for (const face of this.facesOnActiveSlot(el)) {
          const r = normalizeUv(el.faces[face].uv).rect;
          drawRectOverlay(r, SPACEBOX_FACE_SHORT[face] ?? UV_FACE_LETTER[face], isSel, isSel && face === this.selectedFace);
        }
      } else if (el.kind === 'cylinder') {
        if (this.project.textures?.length && findTextureSlot(this.project, el.textureId).id !== activeSlot) continue;
        for (const s of CYLINDER_SURFACES) {
          const r = normalizeUv(el.uv[s]).rect;
          drawRectOverlay(r, `${s[0]!.toUpperCase()}${s.slice(1)}`, isSel, isSel && s === this.selectedCylSurface);
        }
      } else {
        if (this.project.textures?.length && findTextureSlot(this.project, el.textureId).id !== activeSlot) continue;
        const r = getMeshUvBoundsPx(el, this.project.texture.width, this.project.texture.height);
        drawRectOverlay(r, 'Mesh', isSel, isSel);
      }
    }
  }

  /** 24px thumbnail of a slot's Active layer. */
  private slotThumbUrl(slot: StudioTextureSlot): string {
    const c = this.thumbBufferCanvas;
    c.width = slot.width;
    c.height = slot.height;
    const ctx = c.getContext('2d');
    if (!ctx) return '';
    const img = ctx.createImageData(slot.width, slot.height);
    img.data.set(slot.on);
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  }

  /** TEXTURES list (one row per texture file: thumbnail, name, size). */
  private renderTextureList() {
    const host = this.root.querySelector<HTMLElement>('#st-tex-list');
    if (!host) return;
    const slots: StudioTextureSlot[] = this.project.textures?.length
      ? this.project.textures
      : [{ ...(this.project.texture as StudioTextureSlot), id: '', name: `${this.project.meta.texName || this.project.meta.blockId}.png` }];
    const active = activeTextureSlotId(this.project);
    host.innerHTML = slots.map((s) => `
      <div class="dcc-outliner-row st-tex-row${s.id === active ? ' sel' : ''}" data-slot="${esc(s.id)}" title="Edit ${esc(s.name)}" style="display:flex;align-items:center;gap:6px;cursor:pointer;">
        <img src="${this.slotThumbUrl(s)}" alt="" width="24" height="24" style="image-rendering:pixelated;flex:none;border:1px solid var(--line2);background:var(--bg);" />
        <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(s.name)}</span>
        <small class="muted mono">${s.width}x${s.height}px</small>
      </div>`).join('');
    const el = this.selectedElement();
    const hasSlots = Boolean(this.project.textures?.length);
    const assign = this.root.querySelector<HTMLButtonElement>('#st-tex-assign');
    if (assign) assign.disabled = !hasSlots || !el || (el.kind === 'box' && !this.selectedFace);
    const assignAll = this.root.querySelector<HTMLButtonElement>('#st-tex-assign-all');
    if (assignAll) assignAll.disabled = !hasSlots || !el;
  }

  /** Per-slot GPU textures + materials for the slots that are not being edited (the edited slot uses `this.mat`). */
  private rebuildSlotGpu() {
    for (const g of this.slotGpu.values()) { g.on.dispose(); g.off.dispose(); g.em.dispose(); g.mat.dispose(); }
    this.slotGpu.clear();
    for (const slot of this.project.textures ?? []) {
      if (slot === this.project.texture) continue;
      const make = (buf: Uint8Array) => {
        const t = new THREE.DataTexture(buf, slot.width, slot.height, THREE.RGBAFormat);
        t.magFilter = THREE.NearestFilter;
        t.minFilter = THREE.NearestFilter;
        t.wrapS = THREE.RepeatWrapping;
        t.wrapT = THREE.RepeatWrapping;
        t.flipY = true;
        t.colorSpace = THREE.SRGBColorSpace;
        t.needsUpdate = true;
        return t;
      };
      const on = make(slot.on), off = make(slot.off), em = make(slot.em);
      const inactive = this.previewInactive && layerHasPixels(slot, 'off');
      const mat = new THREE.MeshStandardMaterial({
        map: inactive ? off : on,
        emissiveMap: inactive ? null : em,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: inactive ? 0 : 1,
        roughness: 0.78,
        metalness: 0.14,
        alphaTest: 0.5,
      });
      this.slotGpu.set(slot.id, { mat, on, off, em });
    }
  }

  /** Material(s) for the compiled mesh: one per texture slot, with geometry groups per run of triangles. */
  private meshMaterials(geo: THREE.BufferGeometry, triTextureIds: string[]): THREE.Material | THREE.Material[] {
    const slots = this.project.textures;
    if (!slots || slots.length < 2) return this.mat;
    const mats = slots.map((s) => (s === this.project.texture ? this.mat : this.slotGpu.get(s.id)?.mat ?? this.mat));
    const indexOf = new Map(slots.map((s, i) => [s.id, i]));
    let start = 0;
    for (let t = 1; t <= triTextureIds.length; t++) {
      if (t === triTextureIds.length || triTextureIds[t] !== triTextureIds[start]) {
        geo.addGroup(start * 3, (t - start) * 3, indexOf.get(triTextureIds[start]!) ?? 0);
        start = t;
      }
    }
    return mats;
  }

  private bindTextureSlotEvents() {
    this.q('#st-mode').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-mode]');
      if (b) this.setEditMode(b.dataset.mode as 'edit' | 'paint');
    });
    this.q('#st-uv-edit-bar').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!b || b.disabled) return;
      if (b.dataset.uvface) { this.selectFace(b.dataset.uvface as StudioFaceName); return; }
      if (b.dataset.cylsurf) {
        this.selectedCylSurface = b.dataset.cylsurf as CylinderSurface;
        this.syncUvEditBar();
        this.renderCanvas2d();
        return;
      }
      const el = this.selectedElement();
      if (!el) return;
      const act = b.dataset.uvact;
      if (!act) return;
      this.pushUndo();
      if (act === 'full') {
        if (el.kind === 'box' && this.selectedFace) {
          const slot = findTextureSlot(this.project, el.faces[this.selectedFace].textureId);
          el.faces[this.selectedFace].uv = [0, 0, slot.width, slot.height];
        } else if (el.kind === 'cylinder') {
          const slot = findTextureSlot(this.project, el.textureId);
          el.uv[this.selectedCylSurface] = [0, 0, slot.width, slot.height];
        } else if (el.kind === 'mesh') {
          const slot = findTextureSlot(this.project, el.textureId);
          remapMeshUvToRect(el, cloneElement(el) as StudioMesh, [0, 0, slot.width, slot.height], slot.width, slot.height);
        }
      } else if (el.kind === 'box' && this.selectedFace) {
        if (act === 'rot') rotateFaceUv(el, this.selectedFace);
        else if (act === 'flipu') flipFaceUv(el, this.selectedFace, 'u');
        else if (act === 'flipv') flipFaceUv(el, this.selectedFace, 'v');
      }
      this.rebuildMeshOnly();
      this.renderCanvas2d();
      this.syncUvEditBar();
      this.emitStoreChange('paint');
    });

    for (const id of ['#st-uv-x', '#st-uv-y', '#st-uv-w', '#st-uv-h']) {
      this.q<HTMLInputElement>(id).addEventListener('change', () => {
        const el = this.selectedElement();
        if (!el) return;
        const x = Number(this.q<HTMLInputElement>('#st-uv-x').value) || 0;
        const y = Number(this.q<HTMLInputElement>('#st-uv-y').value) || 0;
        const w = Math.max(1, Number(this.q<HTMLInputElement>('#st-uv-w').value) || 1);
        const h = Math.max(1, Number(this.q<HTMLInputElement>('#st-uv-h').value) || 1);
        this.pushUndo();
        if (el.kind === 'box' && this.selectedFace) {
          el.faces[this.selectedFace].uv = [x, y, x + w, y + h];
        } else if (el.kind === 'cylinder') {
          el.uv[this.selectedCylSurface] = [x, y, x + w, y + h];
        } else if (el.kind === 'mesh') {
          const slot = findTextureSlot(this.project, el.textureId);
          remapMeshUvToRect(el, cloneElement(el) as StudioMesh, [x, y, x + w, y + h], slot.width, slot.height);
        }
        this.rebuildMeshOnly();
        this.renderCanvas2d();
        this.syncUvEditBar();
        this.emitStoreChange('paint');
      });
    }

    this.q<HTMLSelectElement>('#st-uv-mode').addEventListener('change', (e) => {
      const box = this.selectedBox();
      if (!box) return;
      const toBox = (e.target as HTMLSelectElement).value === 'box';
      if (toBox === (box.uvMode === 'box')) return;
      this.pushUndo();
      if (toBox) {
        // Box Net: one unfolded net, each face's current art baked into its new rect (the texture may grow).
        const w = this.project.texture.width, h = this.project.texture.height;
        applyBoxNetUnwrap(this.project, box.id);
        if (w !== this.project.texture.width || h !== this.project.texture.height) this.allocateGpuTextures();
        blockThumbCache.invalidate(this.project.meta.blockId);
        this.syncAll();
      } else {
        setBoxUvMode(box, 'face');
      }
      this.rebuildMeshOnly();
      this.renderCanvas2d();
      this.syncUvEditBar();
      this.emitStoreChange('paint');
    });
    this.q<HTMLInputElement>('#st-uv-all').addEventListener('change', (e) => {
      this.showAllUvs = (e.target as HTMLInputElement).checked;
      this.renderCanvas2d();
    });
    this.bindOutliner();
    this.q('#st-tex-list').addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-slot]');
      if (row && row.dataset.slot) this.selectTextureSlot(row.dataset.slot);
    });
    this.q('#st-tex-add').addEventListener('click', () => {
      this.pushUndo();
      const n = (this.project.textures?.length ?? 1) + 1;
      const size = this.project.texture.width;
      addTextureSlot(this.project, `texture_${n}.png`, size, this.project.texture.height);
      this.selectTextureSlot(activeTextureSlotId(this.project));
      this.emitStoreChange('paint');
      this.cb.onStatus(`Added texture_${n}.png (${size}x${this.project.texture.height}); use "Use for face" to assign it`);
    });
    this.q('#st-tex-import').addEventListener('click', () => this.q<HTMLInputElement>('#st-tex-in').click());
    this.q<HTMLInputElement>('#st-tex-in').addEventListener('change', async (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      (e.target as HTMLInputElement).value = '';
      if (!f) return;
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const info = decodePng(bytes);
        this.pushUndo();
        addTextureSlot(this.project, f.name, info.width, info.height, decodePngToRgba(bytes, info.width, info.height));
        this.selectTextureSlot(activeTextureSlotId(this.project));
        this.emitStoreChange('paint');
        this.cb.onStatus(`Imported ${f.name} (${info.width}x${info.height}) as a texture`);
      } catch (err) {
        this.cb.onError(err instanceof Error ? err.message : String(err));
      }
    });
    this.q('#st-tex-assign').addEventListener('click', () => {
      const el = this.selectedElement();
      if (!el || !this.project.textures?.length) return;
      const slot = this.project.texture as StudioTextureSlot;
      this.pushUndo();
      if (el.kind === 'box') {
        if (!this.selectedFace) return;
        const face = el.faces[this.selectedFace];
        face.textureId = slot.id;
        face.uv = [0, 0, slot.width, slot.height];
        delete face.repeat;
        this.cb.onStatus(`${SPACEBOX_FACE_SHORT[this.selectedFace]} face now uses ${slot.name}`);
      } else if (el.kind === 'cylinder') {
        el.textureId = slot.id;
        el.uv[this.selectedCylSurface] = [0, 0, slot.width, slot.height];
        this.cb.onStatus(`Cylinder ${this.selectedCylSurface} now uses ${slot.name}`);
      } else {
        el.textureId = slot.id;
        this.cb.onStatus(`Mesh "${el.name}" now uses ${slot.name}`);
      }
      this.rebuildMeshOnly();
      this.renderCanvas2d();
      this.syncUvEditBar();
      this.emitStoreChange('paint');
    });
    this.q('#st-tex-assign-all').addEventListener('click', () => {
      const el = this.selectedElement();
      if (!el || !this.project.textures?.length) return;
      const slot = this.project.texture as StudioTextureSlot;
      this.pushUndo();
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
      this.rebuildMeshOnly();
      this.renderCanvas2d();
      this.syncUvEditBar();
      this.emitStoreChange('paint');
      this.cb.onStatus(`All surfaces of "${el.name}" now use ${slot.name}`);
    });
  }

  private compositeRgbaToCtx(dstCtx: CanvasRenderingContext2D, width: number, height: number, src: Uint8Array) {
    this.pxBufferCanvas.width = width;
    this.pxBufferCanvas.height = height;
    const bctx = this.pxBufferCanvas.getContext('2d')!;
    const img = bctx.createImageData(width, height);
    const dst = img.data;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const a = src[i + 3]!;
        const cBg = ((x + y) & 1) === 0 ? 28 : 20;
        if (a === 255) {
          dst[i] = src[i]!; dst[i + 1] = src[i + 1]!; dst[i + 2] = src[i + 2]!; dst[i + 3] = 255;
        } else if (a === 0) {
          dst[i] = cBg; dst[i + 1] = cBg; dst[i + 2] = cBg + 2; dst[i + 3] = 255;
        } else {
          const alpha = a / 255;
          dst[i] = Math.round(src[i]! * alpha + cBg * (1 - alpha));
          dst[i + 1] = Math.round(src[i + 1]! * alpha + cBg * (1 - alpha));
          dst[i + 2] = Math.round(src[i + 2]! * alpha + (cBg + 2) * (1 - alpha));
          dst[i + 3] = 255;
        }
      }
    }
    bctx.putImageData(img, 0, 0);
    dstCtx.imageSmoothingEnabled = false;
    dstCtx.drawImage(this.pxBufferCanvas, 0, 0, dstCtx.canvas.width, dstCtx.canvas.height);
  }

  private renderMini3dCanvas() {
    const mini = this.root.querySelector<HTMLCanvasElement>('#st-mini-canvas');
    if (!mini || this.viewLayout !== '3d') return;
    const ctx = mini.getContext('2d');
    if (!ctx) return;
    const cross = this.isCrossMode();
    let src: Uint8Array;
    let width: number;
    let height: number;
    let faceSize = 0;
    if (cross) {
      const c = composeCubeCross(this.project, this.activeLayer);
      src = c.rgba;
      width = c.width;
      height = c.height;
      faceSize = c.faceSize;
    } else {
      src = this.project.texture[this.activeLayer];
      width = this.project.texture.width;
      height = this.project.texture.height;
    }
    ctx.clearRect(0, 0, mini.width, mini.height);
    this.pxBufferCanvas.width = width;
    this.pxBufferCanvas.height = height;
    const bctx = this.pxBufferCanvas.getContext('2d')!;
    const img = bctx.createImageData(width, height);
    img.data.set(src);
    bctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    const scale = Math.min(mini.width / width, mini.height / height);
    const dw = width * scale, dh = height * scale;
    const ox = (mini.width - dw) / 2, oy = (mini.height - dh) / 2;
    ctx.fillStyle = '#141416';
    ctx.fillRect(0, 0, mini.width, mini.height);
    ctx.drawImage(this.pxBufferCanvas, ox, oy, dw, dh);

    if (this.hover3dTexel) {
      let hx = this.hover3dTexel.px;
      let hy = this.hover3dTexel.py;
      let show = this.hover3dTexel.slotId === activeTextureSlotId(this.project);
      if (cross && faceSize > 0) {
        const cell = CUBE_CROSS_LAYOUT.find((c) => c.studioFace === this.hover3dTexel!.face);
        if (cell) {
          hx += cell.col * faceSize;
          hy += cell.row * faceSize;
          show = true;
        }
      }
      if (show) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(ox + hx * scale, oy + hy * scale, Math.max(2, scale), Math.max(2, scale));
      }
    }
  }

  private renderCanvas2d() {
    const c2d = this.q<HTMLCanvasElement>('#st-canvas');
    const dims = this.getCanvasTexDims();
    const { width, height, crossFaceSize } = dims;
    const z = this.effectiveZoom();
    c2d.width = width * z;
    c2d.height = height * z;

    const ctx = c2d.getContext('2d')!;
    let src: Uint8Array;
    if (crossFaceSize > 0) {
      if (this.compareHeld && this.compareCrossTex && this.compareCrossTex.width === width && this.compareCrossTex.height === height) {
        src = this.compareCrossTex[this.activeLayer];
      } else if (this.activeCrossSession && this.activeCrossSession.faceSize === crossFaceSize) {
        src = this.activeCrossSession.tex[this.activeLayer];
      } else {
        src = composeCubeCross(this.project, this.activeLayer).rgba;
      }
    } else if (this.compareHeld && this.compareSnap && this.compareSnap.slotId === activeTextureSlotId(this.project) && this.compareSnap.tex.width === width && this.compareSnap.tex.height === height) {
      src = this.compareSnap.tex[this.activeLayer];
    } else {
      src = this.project.texture[this.activeLayer];
    }

    this.compositeRgbaToCtx(ctx, width, height, src);

    // Mask non-cell void areas of 4x3 unfolded cube cross cleanly
    if (crossFaceSize > 0) {
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 4; c++) {
          const has = CUBE_CROSS_LAYOUT.some((x) => x.col === c && x.row === r);
          if (!has) {
            ctx.fillStyle = '#111114';
            ctx.fillRect(c * crossFaceSize * z, r * crossFaceSize * z, crossFaceSize * z, crossFaceSize * z);
          }
        }
      }
    }

    if (this.showPixelGrid && z >= 4) {
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= width; x++) { ctx.moveTo(x * z + 0.5, 0); ctx.lineTo(x * z + 0.5, height * z); }
      for (let y = 0; y <= height; y++) { ctx.moveTo(0, y * z + 0.5); ctx.lineTo(width * z, y * z + 0.5); }
      ctx.stroke();
    }

    // 6-Face Unfolded Cross face boundaries & Spacebox labels
    if (crossFaceSize > 0) {
      ctx.font = '10px "Cascadia Mono", Consolas, monospace';
      ctx.textBaseline = 'top';
      const cw = crossFaceSize * z;
      for (const cell of CUBE_CROSS_LAYOUT) {
        const x0 = cell.col * cw;
        const y0 = cell.row * cw;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x0 + 0.5, y0 + 0.5, cw - 1, cw - 1);
        if (cw >= 32) {
          const lbl = cell.spaceboxFace;
          const tw = lbl.length * 6 + 6;
          ctx.fillStyle = 'rgba(14, 14, 18, 0.72)';
          ctx.fillRect(x0 + 1, y0 + 1, Math.min(cw - 2, tw), 13);
          ctx.fillStyle = '#d9822b';
          ctx.fillText(lbl, x0 + 4, y0 + 2);
        }
      }
    }

    // Symmetry guides
    if (this.editMode === 'paint' && this.symmetryMode !== 'off') {
      const symRect: UVRectPx =
        crossFaceSize > 0 && this.hover2dPx
          ? cubeCrossCellAt(this.hover2dPx[0], this.hover2dPx[1], crossFaceSize)?.cellRect ?? [0, 0, width, height]
          : this.hover2dPx
          ? this.findFaceClipRect2d(this.hover2dPx[0], this.hover2dPx[1]) ?? [0, 0, width, height]
          : [0, 0, width, height];
      const cx = ((symRect[0] + symRect[2]) / 2) * z;
      const cy = ((symRect[1] + symRect[3]) / 2) * z;
      ctx.save();
      ctx.strokeStyle = 'rgba(48, 224, 255, 0.55)';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (this.symmetryMode === 'h' || this.symmetryMode === 'quad') {
        ctx.moveTo(cx, symRect[1] * z);
        ctx.lineTo(cx, symRect[3] * z);
      }
      if (this.symmetryMode === 'v' || this.symmetryMode === 'quad') {
        ctx.moveTo(symRect[0] * z, cy);
        ctx.lineTo(symRect[2] * z, cy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Tile Guides (non-overlapping Atlas region slots)
    if (crossFaceSize === 0 && this.showTileGuides && this.project.uvRegions?.length) {
      ctx.font = '10px "Cascadia Mono", Consolas, monospace';
      ctx.textBaseline = 'top';
      for (const r of this.project.uvRegions) {
        const x = r.uv[0] * z, y = r.uv[1] * z;
        const w = (r.uv[2] - r.uv[0]) * z, h = (r.uv[3] - r.uv[1]) * z;
        ctx.strokeStyle = 'rgba(255,255,255,0.16)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1));
        if (w >= 38 && h >= 16) {
          const tw = Math.min(w - 2, r.label.length * 6 + 6);
          ctx.fillStyle = 'rgba(11, 14, 20, 0.72)';
          ctx.fillRect(x + 1, y + 1, tw, 12);
          ctx.fillStyle = '#9fc5eb';
          ctx.fillText(r.label, x + 4, y + 2);
        }
      }
    }

    // Live shape drag preview & hover cursor in Paint mode
    if (this.editMode === 'paint') {
      if (this.painting2d && this.shapeStartPx && this.lastPaintPx && (this.drawTool === 'line' || this.drawTool === 'rect' || this.drawTool === 'circle')) {
        const [sx, sy] = this.shapeStartPx;
        const [ex, ey] = this.lastPaintPx;
        const clipRect = crossFaceSize > 0
          ? (this.clipToFace ? cubeCrossCellAt(sx, sy, crossFaceSize)?.cellRect : undefined)
          : this.findFaceClipRect2d(sx, sy);
        const symBounds: UVRectPx = crossFaceSize > 0
          ? cubeCrossCellAt(sx, sy, crossFaceSize)?.cellRect ?? [0, 0, width, height]
          : clipRect ?? [0, 0, width, height];
        const pts = previewShapePixels(this.drawTool, sx, sy, ex, ey, {
          fillShapes: this.fillShapes,
          symmetry: this.symmetryMode,
          symmetryBounds: symBounds,
          clipRect,
        });
        ctx.fillStyle = this.colorHex;
        ctx.globalAlpha = Math.max(0.35, this.brushOpacity * 0.75);
        for (const [px, py] of pts) {
          if (px >= 0 && py >= 0 && px < width && py < height) {
            ctx.fillRect(px * z, py * z, z, z);
          }
        }
        ctx.globalAlpha = 1;
      } else if (this.hover2dPx && !this.painting2d && (this.drawTool === 'pencil' || this.drawTool === 'glow' || this.drawTool === 'eraser' || this.drawTool === 'shade' || this.drawTool === 'noise')) {
        const [hx, hy] = this.hover2dPx;
        const minOff = -Math.floor((this.brushSize - 1) / 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 1;
        ctx.strokeRect((hx + minOff) * z + 0.5, (hy + minOff) * z + 0.5, this.brushSize * z - 1, this.brushSize * z - 1);
      }
    }

    // Edit mode: selected part face/cylinder/mesh UV rectangles; Paint mode: UV wireframes.
    if (this.editMode === 'edit' && crossFaceSize === 0) {
      this.drawUvEditOverlay(ctx, z);
    } else if (this.editMode === 'paint' && crossFaceSize === 0 && this.showUvOverlay) {
      const segs = computeElementUvSegments(this.projectOnActiveSlot());
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(89, 194, 255, 0.50)';
      ctx.beginPath();
      for (const s of segs) {
        if (s.elementId === this.selectedId) continue;
        ctx.moveTo(s.x0 * z, s.y0 * z);
        ctx.lineTo(s.x1 * z, s.y1 * z);
      }
      ctx.stroke();

      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#ffcf5c';
      ctx.beginPath();
      for (const s of segs) {
        if (s.elementId !== this.selectedId) continue;
        ctx.moveTo(s.x0 * z, s.y0 * z);
        ctx.lineTo(s.x1 * z, s.y1 * z);
      }
      ctx.stroke();
    }
  }

  public destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.active = false;
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    this.unsubStore?.();
    this.unsubStore = null;
    this.unsubKeymap?.();
    this.unsubKeymap = null;
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    if (this.boundKeyDown) {
      window.removeEventListener('keydown', this.boundKeyDown);
      this.boundKeyDown = null;
    }
    if (this.boundKeyUp) {
      window.removeEventListener('keyup', this.boundKeyUp);
      this.boundKeyUp = null;
    }
    if (this.boundPointerUp) {
      window.removeEventListener('pointerup', this.boundPointerUp);
      this.boundPointerUp = null;
    }
    if (this.boundPointerMove) {
      window.removeEventListener('pointermove', this.boundPointerMove);
      this.boundPointerMove = null;
    }
    for (const gpu of this.slotGpu.values()) {
      gpu.on.dispose();
      gpu.off.dispose();
      gpu.em.dispose();
      gpu.mat.dispose();
    }
    this.slotGpu.clear();
    this.texOn?.dispose();
    this.texOff?.dispose();
    this.texEm?.dispose();
    this.mat?.dispose();
    this.orbit?.dispose();
    this.transform?.dispose();
    this.scene.traverse((obj) => {
      if ('dispose' in obj && typeof (obj as { dispose?: unknown }).dispose === 'function' && obj !== (this.scene as unknown)) {
        (obj as unknown as { dispose: () => void }).dispose();
        return;
      }
      if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Line || obj instanceof THREE.LineLoop) {
        obj.geometry?.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m?.dispose();
      }
    });
    this.scene.clear();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.forceContextLoss?.();
    }
  }
}
