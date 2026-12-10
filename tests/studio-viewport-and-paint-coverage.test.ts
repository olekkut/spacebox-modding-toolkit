// Deep behavioral & branch coverage suite for 3D Studio viewport gizmos, pixel painter,
// 2D UV editor, 2D canvas compositor, and block explorer / IO modules.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { encode as encodePng } from 'fast-png';
import { MockElement, installMockDom } from './helpers/mock-dom';
import {
  STUDIO_PRESETS,
  activeTextureSlotId,
  addTextureSlot,
  createBoxElement,
  createCylinderElement,
  createPresetProject,
  detectCubeMapping,
  parseObjToStudioMesh,
  switchCubeMapping,
  type StudioBox,
} from '../src/core/model-studio';
import { StudioStore } from '../src/ui/studio-store';
import { ModelStudioPanel, type StudioCallbacks } from '../src/ui/studio-panel';
import type { StudioContext } from '../src/ui/studio/studio-state-and-shell';
import {
  applyModalDeltaToSelected,
  applyOrbitKeymap,
  cancelModalTransform,
  confirmModalTransform,
  frameSelectedPart,
  pickAt3dEvent,
  setBlenderCameraView,
  setEditMode,
  setViewportTool,
  startModalTransform,
  updateModalGuidesAndHud,
} from '../src/ui/studio/viewport-gizmos';
import {
  flushCrossSession,
  openCrossSession,
  paintAt3dEvent,
  setActiveColor,
  setActiveLayer,
  setBrushSize,
  setDrawTool,
  setViewLayout,
} from '../src/ui/studio/pixel-painter';
import {
  renderTextureList,
  syncUvEditBar,
  uvHoverCursor,
  uvPointerDown,
  uvPointerMove,
  uvPointerUp,
} from '../src/ui/studio/uv-editor-2d';
import {
  compositeRgbaToCtx,
  renderCanvas2d,
  renderMini3dCanvas,
  syncCubeMapBar,
} from '../src/ui/studio/canvas-2d-renderer';
import {
  renderBlockList,
  renderMeta,
  selectWorkspaceBlock,
} from '../src/ui/studio/block-explorer-and-io';

type TransformListener = (ev?: { value?: boolean }) => void;
const lastTransformListeners = new Map<string, Set<TransformListener>>();

vi.mock('three', async () => {
  const actual = await vi.importActual<typeof import('three')>('three');

  class FakeWebGLRenderer {
    domElement: HTMLElement;
    toneMapping = 0;
    toneMappingExposure = 1;
    outputColorSpace = '';
    constructor() {
      const el = document.createElement('canvas');
      el.getBoundingClientRect = () => ({
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: 600,
        right: 800,
        width: 800,
        height: 600,
        toJSON: () => ({}),
      });
      this.domElement = el;
    }
    setPixelRatio(): void {}
    setSize(): void {}
    render(): void {}
    dispose(): void {}
  }

  class FakeTextureLoader {
    load(_url: string, onLoad?: (tex: import('three').Texture) => void): import('three').Texture {
      const tex = new actual.Texture();
      onLoad?.(tex);
      return tex;
    }
  }

  return {
    ...actual,
    WebGLRenderer: FakeWebGLRenderer,
    TextureLoader: FakeTextureLoader,
  };
});

vi.mock('three/examples/jsm/controls/OrbitControls.js', async () => {
  const actual = await vi.importActual<typeof import('three')>('three');
  class FakeOrbitControls {
    enableDamping = false;
    dampingFactor = 0.08;
    enabled = true;
    target = new actual.Vector3(0, 0, 0);
    mouseButtons: Record<string, number | null> = {};
    update(): void {}
    dispose(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
  return { OrbitControls: FakeOrbitControls };
});

vi.mock('three/examples/jsm/controls/TransformControls.js', async () => {
  const actual = await vi.importActual<typeof import('three')>('three');
  class FakeTransformControls {
    enabled = true;
    size = 0.75;
    private helper = new actual.Group();
    setSize(s: number): void {
      this.size = s;
    }
    setSpace(): void {}
    setMode(): void {}
    setTranslationSnap(): void {}
    setRotationSnap(): void {}
    setScaleSnap(): void {}
    attach(): void {}
    detach(): void {}
    getHelper(): import('three').Object3D {
      return this.helper;
    }
    addEventListener(type: string, fn: TransformListener): void {
      let set = lastTransformListeners.get(type);
      if (!set) {
        set = new Set();
        lastTransformListeners.set(type, set);
      }
      set.add(fn);
    }
    removeEventListener(type: string, fn: TransformListener): void {
      lastTransformListeners.get(type)?.delete(fn);
    }
    dispose(): void {}
  }
  return { TransformControls: FakeTransformControls };
});

function fireTransformEvent(type: string, payload?: { value?: boolean }): void {
  const set = lastTransformListeners.get(type);
  if (!set) return;
  for (const fn of set) fn(payload);
}

function patchMockElement(): void {
  const proto = MockElement.prototype as unknown as Record<string, unknown>;
  if (!proto.focus) proto.focus = function () {};
  if (!proto.select) proto.select = function () {};
  if (!proto.scrollIntoView) proto.scrollIntoView = function () {};
  if (!proto.setPointerCapture) proto.setPointerCapture = function () {};
  if (!proto.releasePointerCapture) proto.releasePointerCapture = function () {};
  if (!proto.contains) {
    proto.contains = function (this: MockElement, other: MockElement | null): boolean {
      let cur: MockElement | null = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    };
  }
  if (!proto.setAttribute) {
    proto.setAttribute = function (this: MockElement, name: string, val: string) {
      const rec = this as unknown as Record<string, unknown>;
      if (name === 'id') this.id = val;
      else if (name === 'class') this.className = val;
      else if (name === 'title') rec.title = val;
      else if (name === 'disabled') this.disabled = val !== 'false';
      else if (name === 'hidden') rec.hidden = val !== 'false';
      else if (name.startsWith('data-')) {
        const camel = name.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
        this.dataset[camel] = val;
      }
      this.attributes[name] = String(val);
    };
  }
  if (!proto.getAttribute) {
    proto.getAttribute = function (this: MockElement, name: string): string | null {
      const rec = this as unknown as Record<string, unknown>;
      if (name === 'id') return this.id || null;
      if (name === 'class') return this.className || null;
      if (name === 'title') return (rec.title as string | undefined) || null;
      if (name.startsWith('data-')) {
        const camel = name.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
        return this.dataset[camel] ?? null;
      }
      return this.attributes[name] ?? null;
    };
  }
  if (!proto.removeAttribute) {
    proto.removeAttribute = function (this: MockElement, name: string) {
      const rec = this as unknown as Record<string, unknown>;
      if (name === 'disabled') this.disabled = false;
      if (name === 'hidden') rec.hidden = false;
      delete this.attributes[name];
    };
  }
  if (!proto.insertAdjacentHTML) {
    proto.insertAdjacentHTML = function (this: MockElement, pos: string, html: string) {
      const tmp = new MockElement('div');
      tmp.innerHTML = html;
      const nodes = [...tmp.children];
      if (pos === 'beforeend') {
        for (const n of nodes) this.appendChild(n);
      } else if (pos === 'afterend' && this.parentElement) {
        const idx = this.parentElement.children.indexOf(this);
        const ref = this.parentElement.children[idx + 1] ?? null;
        for (const n of nodes) this.parentElement.insertBefore(n, ref);
      }
    };
  }
  if (!proto.replaceWith) {
    proto.replaceWith = function (this: MockElement, replacement: MockElement) {
      if (!this.parentElement) return;
      this.parentElement.insertBefore(replacement, this);
      this.remove();
    };
  }

  const origGetContext = MockElement.prototype.getContext;
  MockElement.prototype.getContext = function (this: MockElement, kind: string) {
    const base = origGetContext.call(this, kind) as Record<string, unknown>;
    base.canvas = this;
    if (!base.createLinearGradient) {
      base.createLinearGradient = () => ({ addColorStop: () => {} });
    }
    if (!base.setLineDash) base.setLineDash = () => {};
    if (!base.arc) base.arc = () => {};
    if (!base.ellipse) base.ellipse = () => {};
    if (!base.closePath) base.closePath = () => {};
    if (!base.fillText) base.fillText = () => {};
    if (!base.measureText) base.measureText = (t: string) => ({ width: t.length * 6 });
    if (!base.createImageData) {
      base.createImageData = (w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
      });
    }
    if (!base.getImageData) {
      base.getImageData = (_x: number, _y: number, w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
      });
    }
    return base;
  };
}

function domEv<T = Event>(type: string, extra: Record<string, unknown> = {}): T {
  return {
    type,
    bubbles: true,
    cancelable: true,
    defaultPrevented: false,
    preventDefault() {
      (this as { defaultPrevented: boolean }).defaultPrevented = true;
    },
    stopPropagation() {},
    ...extra,
  } as unknown as T;
}

function makePointerEvent(
  type: string,
  opts: {
    clientX?: number;
    clientY?: number;
    button?: number;
    buttons?: number;
    pointerId?: number;
    altKey?: boolean;
    shiftKey?: boolean;
    ctrlKey?: boolean;
    target?: unknown;
  } = {},
): PointerEvent {
  return domEv<PointerEvent>(type, {
    clientX: opts.clientX ?? 100,
    clientY: opts.clientY ?? 100,
    button: opts.button ?? 0,
    buttons: opts.buttons ?? 1,
    pointerId: opts.pointerId ?? 1,
    altKey: opts.altKey ?? false,
    shiftKey: opts.shiftKey ?? false,
    ctrlKey: opts.ctrlKey ?? false,
    target: opts.target ?? { setPointerCapture() {}, releasePointerCapture() {} },
  });
}

describe('Studio viewport gizmos, pixel painter, UV editor, canvas compositor, and block IO coverage', () => {
  let cleanupDom: () => void;
  let store: StudioStore;
  let root: HTMLElement;
  let panel: ModelStudioPanel;
  let ctx: StudioContext;
  let statuses: string[];
  let errors: string[];
  let closedCount: number;

  beforeEach(() => {
    patchMockElement();
    lastTransformListeners.clear();
    cleanupDom = installMockDom();

    const g = globalThis as Record<string, unknown>;
    let nextRaf = 1;
    g.requestAnimationFrame = vi.fn(() => nextRaf++);
    g.cancelAnimationFrame = vi.fn();
    g.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    };
    g.PointerEvent = Event;
    g.DragEvent = Event;
    g.WheelEvent = Event;
    g.CustomEvent = class FakeCustomEvent {
      type: string;
      detail: unknown;
      bubbles: boolean;
      constructor(type: string, opts?: { detail?: unknown; bubbles?: boolean }) {
        this.type = type;
        this.detail = opts?.detail;
        this.bubbles = Boolean(opts?.bubbles);
      }
    };
    if (typeof URL.createObjectURL !== 'function') {
      URL.createObjectURL = () => 'blob:studio-test';
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:studio-test');
    }
    if (typeof URL.revokeObjectURL !== 'function') {
      URL.revokeObjectURL = () => {};
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    }

    statuses = [];
    errors = [];
    closedCount = 0;

    store = new StudioStore();
    store.loadDemoMechWorks();

    const rootMock = document.createElement('div');
    rootMock.id = 'ws-studio';
    document.body.appendChild(rootMock);
    root = rootMock;

    const cb: StudioCallbacks = {
      onOpenModPack: () => {},
      onAddToPalette: () => {},
      onStatus: (m) => statuses.push(m),
      onError: (m) => errors.push(m),
      onClose: () => {
        closedCount++;
      },
    };

    panel = new ModelStudioPanel(root, store, cb);
    panel.setActive(true);
    ctx = (panel as unknown as { ctx: StudioContext }).ctx;

    const c2d = root.querySelector('#st-canvas') as unknown as MockElement | null;
    if (c2d) {
      c2d.getBoundingClientRect = () => ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 256,
        bottom: 256,
        width: 256,
        height: 256,
        toJSON: () => ({}),
      });
    }
    const c2dWrap = root.querySelector('#st-canvas-wrap') as unknown as MockElement | null;
    if (c2dWrap) {
      c2dWrap.getBoundingClientRect = () => ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 256,
        bottom: 256,
        width: 256,
        height: 256,
        toJSON: () => ({}),
      });
    }
    const vpWrap = root.querySelector('#st-vp-wrap') as unknown as MockElement | null;
    if (vpWrap) {
      vpWrap.getBoundingClientRect = () => ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 800,
        bottom: 600,
        width: 800,
        height: 600,
        toJSON: () => ({}),
      });
    }
  });

  afterEach(() => {
    panel.setActive(false);
    vi.restoreAllMocks();
    cleanupDom();
  });

  it('covers viewport-gizmos: keymaps, modes, tools, TransformControls drag, Blender camera views, framing, modal G/R/S, 3D picking, and toolbar toggles', () => {
    ctx.keymapPreset = 'default';
    applyOrbitKeymap(ctx, false);
    expect(ctx.orbit.enabled).toBe(true);
    applyOrbitKeymap(ctx, true);

    ctx.keymapPreset = 'blender';
    applyOrbitKeymap(ctx, false);
    applyOrbitKeymap(ctx, true);

    setViewportTool(ctx, 'paint3d');
    expect(ctx.vpTool).toBe('paint3d');
    expect(ctx.editMode).toBe('paint');

    setEditMode(ctx, 'edit');
    expect(ctx.editMode).toBe('edit');
    expect(ctx.vpTool).toBe('translate');

    setEditMode(ctx, 'paint');
    expect(ctx.vpTool).toBe('paint3d');

    setEditMode(ctx, 'edit');
    let firstBox = store.project.elements.find((e): e is StudioBox => e.kind === 'box');
    if (!firstBox) {
      firstBox = createBoxElement({ name: 'TestBox' });
      store.project.elements.push(firstBox);
    }
    store.selectedPartId = firstBox.id;
    ctx.syncAll();

    // A click on the gizmo that moves nothing adds no undo step
    setViewportTool(ctx, 'translate');
    const undoableBeforeClick = store.canUndo('studio');
    fireTransformEvent('dragging-changed', { value: true });
    fireTransformEvent('dragging-changed', { value: false });
    expect(store.canUndo('studio')).toBe(undoableBeforeClick);
    expect(undoableBeforeClick).toBe(false);

    // Translate drag
    setViewportTool(ctx, 'translate');
    ctx.snapGrid = true;
    ctx.transformProxy.position.set(0, 0, 0);
    fireTransformEvent('dragging-changed', { value: true });
    ctx.transformProxy.position.set(0.25, -0.125, 0.5);
    fireTransformEvent('objectChange');
    fireTransformEvent('dragging-changed', { value: false });
    expect(store.canUndo('studio')).toBe(true);

    // Scale drag (unsnapped)
    setViewportTool(ctx, 'scale');
    ctx.snapGrid = false;
    ctx.transformProxy.scale.set(1, 1, 1);
    fireTransformEvent('dragging-changed', { value: true });
    ctx.transformProxy.scale.set(1.5, 0.75, 1.25);
    fireTransformEvent('objectChange');
    fireTransformEvent('dragging-changed', { value: false });

    // Rotate drag (snapped)
    setViewportTool(ctx, 'rotate');
    ctx.snapGrid = true;
    fireTransformEvent('dragging-changed', { value: true });
    ctx.transformProxy.rotation.set(Math.PI / 4, Math.PI / 6, 0);
    fireTransformEvent('objectChange');
    fireTransformEvent('dragging-changed', { value: false });

    // Pivot drag (snapped & unsnapped)
    setViewportTool(ctx, 'pivot');
    ctx.snapGrid = true;
    fireTransformEvent('dragging-changed', { value: true });
    ctx.transformProxy.position.set(0.125, 0.25, -0.125);
    fireTransformEvent('objectChange');
    ctx.snapGrid = false;
    ctx.transformProxy.position.set(0.2, 0.3, -0.2);
    fireTransformEvent('objectChange');
    fireTransformEvent('dragging-changed', { value: false });

    // Blender preset camera views & framing
    for (const view of ['front', 'back', 'right', 'left', 'top', 'bottom'] as const) {
      setBlenderCameraView(ctx, view);
    }
    expect(statuses.some((s) => s.includes('Bottom'))).toBe(true);

    frameSelectedPart(ctx);
    expect(statuses.some((s) => s.includes('Framed "'))).toBe(true);

    store.selectedPartId = null;
    frameSelectedPart(ctx);
    expect(statuses.some((s) => s.includes('Framed the whole model'))).toBe(true);

    // Modal transforms (G / R / S) + axis guides + confirm / cancel + guards
    startModalTransform(ctx, 'grab');
    expect(ctx.modalTransform.active).toBe(false);
    store.selectedPartId = firstBox.id;
    firstBox.locked = true;
    startModalTransform(ctx, 'grab');
    expect(ctx.modalTransform.active).toBe(false);
    firstBox.locked = false;

    const origFromX = firstBox.from[0];
    ctx.snapGrid = true;
    startModalTransform(ctx, 'grab');
    expect(ctx.modalTransform.active).toBe(true);
    for (const ax of [null, 'x', 'y', 'z', 'yz', 'xz', 'xy'] as const) {
      ctx.modalTransform.axisLock = ax;
      const delta = ctx.modalTransform.updatePointer({ x: 140, y: 76 });
      updateModalGuidesAndHud(ctx);
      applyModalDeltaToSelected(ctx, ctx.modalTransform.snapshot!, delta, 'grab');
    }
    cancelModalTransform(ctx);
    expect(ctx.modalTransform.active).toBe(false);
    const restoredBox = store.project.elements.find((e): e is StudioBox => e.id === firstBox.id)!;
    expect(restoredBox.from[0]).toBeCloseTo(origFromX, 4);

    ctx.snapGrid = false;
    startModalTransform(ctx, 'rotate');
    expect(ctx.modalTransform.active).toBe(true);
    ctx.modalTransform.axisLock = 'y';
    applyModalDeltaToSelected(
      ctx,
      ctx.modalTransform.snapshot!,
      ctx.modalTransform.updatePointer({ x: 160, y: 100 }),
      'rotate',
    );
    confirmModalTransform(ctx);
    expect(ctx.modalTransform.active).toBe(false);

    ctx.snapGrid = true;
    startModalTransform(ctx, 'scale');
    expect(ctx.modalTransform.active).toBe(true);
    ctx.modalTransform.axisLock = 'xz';
    applyModalDeltaToSelected(
      ctx,
      ctx.modalTransform.snapshot!,
      ctx.modalTransform.updatePointer({ x: 132, y: 84 }),
      'scale',
    );
    setEditMode(ctx, 'paint');
    expect(ctx.modalTransform.active).toBe(false);
    setEditMode(ctx, 'edit');

    // 3D picking across box, cylinder, and mesh elements
    const cyl = createCylinderElement({ name: 'TestCyl' });
    const meshEl = parseObjToStudioMesh(
      'o TestMesh\nv 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0 1\nf 1/1 2/2 3/3\n',
      'TestMesh',
    );
    store.project.elements.push(cyl, meshEl);
    ctx.syncAll();

    const fakeMeshObj = ctx.mainMesh ?? new THREE.Mesh();
    ctx.mainMesh = fakeMeshObj;

    const spyIntersect = vi.spyOn(ctx.raycaster, 'intersectObject');
    const boxTriIdx = Math.max(0, ctx.triElementIds.indexOf(firstBox.id));
    spyIntersect.mockReturnValueOnce([
      { distance: 1, point: new THREE.Vector3(), object: ctx.mainMesh, faceIndex: boxTriIdx },
    ]);
    pickAt3dEvent(ctx, makePointerEvent('pointerdown', { clientX: 400, clientY: 300 }));
    expect(store.selectedPartId).toBe(firstBox.id);

    const cylTriIdx = Math.max(0, ctx.triElementIds.indexOf(cyl.id));
    spyIntersect.mockReturnValueOnce([
      { distance: 1, point: new THREE.Vector3(), object: ctx.mainMesh!, faceIndex: cylTriIdx },
    ]);
    pickAt3dEvent(ctx, makePointerEvent('pointerdown', { clientX: 400, clientY: 300 }));
    expect(store.selectedPartId).toBe(cyl.id);

    const meshTriIdx = Math.max(0, ctx.triElementIds.indexOf(meshEl.id));
    spyIntersect.mockReturnValueOnce([
      { distance: 1, point: new THREE.Vector3(), object: ctx.mainMesh!, faceIndex: meshTriIdx },
    ]);
    pickAt3dEvent(ctx, makePointerEvent('pointerdown', { clientX: 400, clientY: 300 }));
    expect(store.selectedPartId).toBe(meshEl.id);

    // Viewport toolbar buttons
    root.querySelector<HTMLElement>('#st-grid-vis')?.click();
    root.querySelector<HTMLElement>('#st-gizmo-space')?.click();
    expect(ctx.gizmoSpace).toBe('local');
    root.querySelector<HTMLElement>('#st-snap-grid')?.click();
    root.querySelector<HTMLElement>('#st-prev-state')?.click();
    expect(ctx.previewInactive).toBe(true);
    root.querySelector<HTMLElement>('#st-wire-vis')?.click();
    expect(ctx.showMeshWire).toBe(true);
    root.querySelector<HTMLElement>('#st-door-test')?.click();
    root.querySelector<HTMLElement>('#st-auto-rot')?.click();
    expect(ctx.autoRotate).toBe(true);
    root.querySelector<HTMLElement>('#st-cell-vis')?.click();
    // Cell Bounds hides only the cell wireframe, never the floor grid or origin axes.
    expect(ctx.boundsGroup.visible).toBe(true);
    expect(ctx.boundsGroup.getObjectByName('cell-bounds')?.visible).toBe(false);
    for (const cam of ['fit', 'iso', 'front', 'top', 'side']) {
      root.querySelector<HTMLElement>(`#st-cam-btns button[data-cam="${cam}"]`)?.click();
    }
    root.querySelector<HTMLElement>('#st-mode button[data-mode="paint"]')?.click();
    expect(ctx.editMode).toBe('paint');
    root.querySelector<HTMLElement>('#st-vp-tools button[data-vptool="rotate"]')?.click();
    expect(ctx.vpTool).toBe('rotate');
  });

  it('covers pixel-painter: layouts, brush/color/layers, 2D strokes/shapes/fill/shift/eyedropper, six_face cross sessions, 3D raycast painting, zoom/pan, and procedural stamps', () => {
    for (const layout of ['2d', '3d', 'split'] as const) {
      setViewLayout(ctx, layout);
      expect(ctx.viewLayout).toBe(layout);
    }
    setActiveColor(ctx, '#30e0ff', 0.8);
    expect(ctx.colorHex).toBe('#30e0ff');
    setBrushSize(ctx, 3);
    expect(ctx.brushSize).toBe(3);
    setBrushSize(ctx, 1);

    for (const layer of ['off', 'em', 'on'] as const) {
      setActiveLayer(ctx, layer);
      expect(store.activeLayer).toBe(layer);
    }

    for (const tool of [
      'pencil',
      'glow',
      'eraser',
      'fill',
      'eyedropper',
      'line',
      'rect',
      'circle',
      'shade',
      'noise',
      'shift',
    ] as const) {
      setDrawTool(ctx, tool);
      expect(ctx.drawTool).toBe(tool);
    }

    // Quickbar, symmetry select, zoom select, wheel zoom, and middle-mouse pan
    root.querySelector<HTMLElement>('#st-3d-quickbar button[data-qsize="2"]')?.click();
    expect(ctx.brushSize).toBe(2);
    root.querySelector<HTMLElement>('#st-3d-quickbar button[data-qop="0.75"]')?.click();
    setBrushSize(ctx, 1);

    const symSel = root.querySelector<HTMLSelectElement>('#st-sym-mode');
    if (symSel) {
      for (const sym of ['h', 'v', 'quad', 'off']) {
        symSel.value = sym;
        symSel.dispatchEvent(domEv('change'));
      }
    }

    const zoomSel = root.querySelector<HTMLSelectElement>('#st-zoom');
    if (zoomSel) {
      zoomSel.value = '8';
      zoomSel.dispatchEvent(domEv('change'));
      zoomSel.value = 'fit';
      zoomSel.dispatchEvent(domEv('change'));
    }

    const wrap = root.querySelector<HTMLElement>('#st-canvas-wrap');
    const wheelEv = domEv<WheelEvent>('wheel', { deltaY: -100 });
    wrap?.dispatchEvent(wheelEv);

    wrap?.dispatchEvent(makePointerEvent('pointerdown', { button: 1, clientX: 50, clientY: 50 }));
    window.dispatchEvent(makePointerEvent('pointermove', { clientX: 70, clientY: 80 }));
    window.dispatchEvent(makePointerEvent('pointerup'));

    // 2D Canvas painting in standard mode (pencil, glow, shade, noise, eraser, fill, eyedropper, shift, line, rect, circle)
    setEditMode(ctx, 'paint');
    const c2d = root.querySelector<HTMLElement>('#st-canvas')!;
    setDrawTool(ctx, 'pencil');
    c2d.dispatchEvent(makePointerEvent('pointerdown', { clientX: 20, clientY: 20, buttons: 1 }));
    c2d.dispatchEvent(makePointerEvent('pointermove', { clientX: 60, clientY: 60, buttons: 1 }));
    window.dispatchEvent(makePointerEvent('pointerup'));

    for (const strokeTool of ['glow', 'shade', 'noise', 'eraser'] as const) {
      setDrawTool(ctx, strokeTool);
      c2d.dispatchEvent(makePointerEvent('pointerdown', { clientX: 32, clientY: 32, buttons: 1 }));
      c2d.dispatchEvent(makePointerEvent('pointermove', { clientX: 48, clientY: 48, buttons: 1 }));
      window.dispatchEvent(makePointerEvent('pointerup'));
    }

    setDrawTool(ctx, 'fill');
    c2d.dispatchEvent(makePointerEvent('pointerdown', { clientX: 16, clientY: 16, buttons: 1 }));
    window.dispatchEvent(makePointerEvent('pointerup'));

    setDrawTool(ctx, 'eyedropper');
    c2d.dispatchEvent(makePointerEvent('pointerdown', { clientX: 20, clientY: 20, buttons: 1 }));

    setDrawTool(ctx, 'shift');
    c2d.dispatchEvent(makePointerEvent('pointerdown', { clientX: 40, clientY: 40, buttons: 1 }));
    c2d.dispatchEvent(makePointerEvent('pointermove', { clientX: 80, clientY: 60, buttons: 1 }));
    window.dispatchEvent(makePointerEvent('pointerup'));

    ctx.fillShapes = true;
    for (const shapeTool of ['line', 'rect', 'circle'] as const) {
      setDrawTool(ctx, shapeTool);
      c2d.dispatchEvent(makePointerEvent('pointerdown', { clientX: 16, clientY: 16, buttons: 1 }));
      c2d.dispatchEvent(makePointerEvent('pointermove', { clientX: 120, clientY: 120, buttons: 1 }));
      window.dispatchEvent(makePointerEvent('pointerup'));
    }
    c2d.dispatchEvent(makePointerEvent('pointerleave'));

    // Cube-map switching (`six_face`, `single`, `custom`) + cross-mode painting + resize + compare + auto-off
    // Switch to a unit cubic block so cube-map bar is active
    const unitCubeProj = createPresetProject(STUDIO_PRESETS[0]!.key);
    store.addProject(unitCubeProj, true);
    ctx.syncAll();

    root.querySelector<HTMLElement>('#st-cubemap-seg button[data-cubemap="six_face"]')?.click();
    syncCubeMapBar(ctx);
    setDrawTool(ctx, 'pencil');
    c2d.dispatchEvent(makePointerEvent('pointerdown', { clientX: 96, clientY: 110, buttons: 1 }));
    c2d.dispatchEvent(makePointerEvent('pointermove', { clientX: 110, clientY: 120, buttons: 1 }));
    window.dispatchEvent(makePointerEvent('pointerup'));

    setDrawTool(ctx, 'fill');
    c2d.dispatchEvent(makePointerEvent('pointerdown', { clientX: 96, clientY: 110, buttons: 1 }));
    window.dispatchEvent(makePointerEvent('pointerup'));

    const texSizeSel = root.querySelector<HTMLSelectElement>('#st-tex-size');
    if (texSizeSel) {
      texSizeSel.value = '32';
      texSizeSel.dispatchEvent(domEv('change'));
    }
    root.querySelector<HTMLElement>('#st-cubemap-seg button[data-cubemap="single"]')?.click();
    if (texSizeSel) {
      texSizeSel.value = '16';
      texSizeSel.dispatchEvent(domEv('change'));
    }

    root.querySelector<HTMLElement>('#st-auto-off')?.click();
    const cmpBtn = root.querySelector<HTMLElement>('#st-compare-btn');
    cmpBtn?.dispatchEvent(makePointerEvent('pointerdown'));
    expect(ctx.compareHeld).toBe(true);
    renderCanvas2d(ctx);
    ctx.viewLayout = '3d';
    renderMini3dCanvas(ctx);
    ctx.viewLayout = 'split';
    cmpBtn?.dispatchEvent(makePointerEvent('pointerup'));
    expect(ctx.compareHeld).toBe(false);

    // Procedural stamps (bevel, rivets, hazard)
    root.querySelector<HTMLElement>('#st-stamp-bevel')?.click();
    root.querySelector<HTMLElement>('#st-stamp-rivets')?.click();
    root.querySelector<HTMLElement>('#st-stamp-hazard')?.click();

    // 3D Raycast painting (multi-slot auto-switch, eyedropper, fill, pencil stroke + drag line)
    const secondSlot = addTextureSlot(store.project, 'AccentSlot', 16, 16);
    ctx.syncAll();
    const fakeMeshObj = ctx.mainMesh ?? new THREE.Mesh();
    ctx.mainMesh = fakeMeshObj;
    ctx.triTextureIds = [secondSlot.id];
    ctx.triFaceNames = ['south'];

    const hitCenter: THREE.Intersection = {
      distance: 1,
      point: new THREE.Vector3(),
      object: fakeMeshObj,
      faceIndex: 0,
      uv: new THREE.Vector2(0.5, 0.5),
    };
    const hitNext: THREE.Intersection = {
      distance: 1,
      point: new THREE.Vector3(),
      object: fakeMeshObj,
      faceIndex: 0,
      uv: new THREE.Vector2(0.75, 0.75),
    };

    setDrawTool(ctx, 'eyedropper');
    paintAt3dEvent(ctx, makePointerEvent('pointerdown', { clientX: 400, clientY: 300 }), hitCenter);
    expect(activeTextureSlotId(store.project)).toBe(secondSlot.id);

    setDrawTool(ctx, 'fill');
    paintAt3dEvent(ctx, makePointerEvent('pointerdown', { clientX: 400, clientY: 300 }), hitCenter);

    setDrawTool(ctx, 'pencil');
    ctx.last3dPx = null;
    paintAt3dEvent(ctx, makePointerEvent('pointerdown', { clientX: 400, clientY: 300 }), hitCenter);
    paintAt3dEvent(ctx, makePointerEvent('pointermove', { clientX: 430, clientY: 320 }), hitNext);
  });

  it('covers uv-editor-2d & canvas-2d-renderer: slots, PNG upload, box/cylinder/mesh UV handles & edits, compositor fast-cache, and cross/mini overlays', async () => {
    setEditMode(ctx, 'edit');
    let ensureBox = store.project.elements.find((e): e is StudioBox => e.kind === 'box');
    if (!ensureBox) {
      ensureBox = createBoxElement({ name: 'UvBox' });
      store.project.elements.push(ensureBox);
    }
    const addBtn = root.querySelector<HTMLElement>('#st-tex-add');
    addBtn?.click();
    expect(store.project.textures?.length).toBeGreaterThanOrEqual(2);
    renderTextureList(ctx);

    const slotRows = root.querySelectorAll<HTMLElement>('#st-tex-list [data-slot]');
    expect(slotRows.length).toBeGreaterThanOrEqual(2);
    const secondSlotId = slotRows[1]!.dataset.slot!;
    slotRows[1]!.click();
    expect(activeTextureSlotId(store.project)).toBe(secondSlotId);

    // Textures panel: rename by double-click, delete an unused texture, keep a used one.
    addBtn?.click();
    renderTextureList(ctx);
    const spareId = activeTextureSlotId(store.project);
    const nameSpan = [...root.querySelectorAll<HTMLElement>('#st-tex-list [data-slot-rename]')].find((el) => el.dataset.slotRename === spareId)!;
    nameSpan.dispatchEvent(domEv('dblclick'));
    const renameInput = root.querySelector<HTMLInputElement>('#st-tex-list .st-tex-rename')!;
    renameInput.value = 'Spare Panel';
    renameInput.dispatchEvent(domEv('keydown', { key: 'Enter' }));
    expect(store.project.textures!.find((t) => t.id === spareId)!.name).toBe('Spare Panel.png');
    const slotCount = store.project.textures!.length;
    const delFor = (id: string) => [...root.querySelectorAll<HTMLElement>('#st-tex-list [data-slot-del]')].find((b) => b.dataset.slotDel === id)!;
    const usedId = store.project.textures![0]!.id;
    delFor(usedId).click();
    expect(store.project.textures!.length).toBe(slotCount);
    delFor(spareId).click();
    expect(store.project.textures!.length).toBe(slotCount - 1);
    expect(statuses.at(-1)).toBe('Deleted Spare Panel.png');

    // The same from the keyboard: F2 renames the focused texture, Delete removes it when unused and keeps it when used.
    addBtn?.click();
    renderTextureList(ctx);
    const keyId = activeTextureSlotId(store.project);
    const rowFor = (id: string) => [...root.querySelectorAll<HTMLElement>('#st-tex-list .st-tex-row')].find((r) => r.dataset.slot === id)!;
    rowFor(keyId).dispatchEvent(domEv('keydown', { key: 'F2' }));
    const keyRename = root.querySelector<HTMLInputElement>('#st-tex-list .st-tex-rename')!;
    expect(keyRename).not.toBeNull();
    keyRename.value = 'Keyed';
    keyRename.dispatchEvent(domEv('keydown', { key: 'Enter' }));
    expect(store.project.textures!.find((t) => t.id === keyId)!.name).toBe('Keyed.png');
    const countBeforeKeyDelete = store.project.textures!.length;
    rowFor(usedId).dispatchEvent(domEv('keydown', { key: 'Delete' }));
    expect(store.project.textures!.length).toBe(countBeforeKeyDelete);
    rowFor(keyId).dispatchEvent(domEv('keydown', { key: 'Delete' }));
    expect(store.project.textures!.length).toBe(countBeforeKeyDelete - 1);

    const cyl = createCylinderElement({ name: 'UvCyl' });
    const meshEl = parseObjToStudioMesh(
      'o UvMesh\nv 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0.1 0.1\nvt 0.9 0.1\nvt 0.5 0.9\nf 1/1 2/2 3/3\n',
      'UvMesh',
    );
    store.project.elements.push(cyl, meshEl);

    for (const el of store.project.elements) {
      store.selectedPartId = el.id;
      ctx.selectedFace = 'south';
      renderTextureList(ctx);
      root.querySelector<HTMLElement>('#st-tex-assign')?.click();
      root.querySelector<HTMLElement>('#st-tex-assign-all')?.click();
    }

    // PNG import on #st-tex-in (valid PNG + invalid bytes error path)
    const rgba16 = new Uint8Array(16 * 16 * 4);
    rgba16.fill(200);
    const validPngBytes = encodePng({ width: 16, height: 16, data: rgba16 });
    const pngFile = new File([validPngBytes as BlobPart], 'imported_slot.png', { type: 'image/png' });
    const texInput = root.querySelector<HTMLInputElement>('#st-tex-in')!;
    Object.defineProperty(texInput, 'files', { value: [pngFile], configurable: true });
    texInput.dispatchEvent(domEv('change'));
    await new Promise((r) => setTimeout(r, 20));
    expect(statuses.some((s) => s.includes('16x16'))).toBe(true);

    const badFile = new File([new Uint8Array([1, 2, 3, 4]) as BlobPart], 'corrupt.png', {
      type: 'image/png',
    });
    Object.defineProperty(texInput, 'files', { value: [badFile], configurable: true });
    texInput.dispatchEvent(domEv('change'));
    await new Promise((r) => setTimeout(r, 20));
    expect(errors.length).toBeGreaterThan(0);

    // UV edit bar actions & numeric inputs & UV pointer handle drag across Box, Cylinder, and Mesh
    const activeSlot = activeTextureSlotId(store.project);
    const boxEl = ensureBox;
    store.selectedPartId = boxEl.id;
    ctx.selectedFace = 'south';
    boxEl.uvMode = 'face';
    boxEl.faces.south.textureId = activeSlot;
    boxEl.faces.south.uv = [2, 2, 14, 14];
    syncUvEditBar(ctx);

    for (const act of ['rot', 'flipu', 'flipv', 'full']) {
      root.querySelector<HTMLElement>(`#st-uv-edit-bar button[data-uvact="${act}"]`)?.click();
    }
    for (const [sel, val] of [
      ['#st-uv-x', '2'],
      ['#st-uv-y', '2'],
      ['#st-uv-w', '10'],
      ['#st-uv-h', '10'],
    ] as const) {
      const inp = root.querySelector<HTMLInputElement>(sel);
      if (inp) {
        inp.value = val;
        inp.dispatchEvent(domEv('change'));
      }
    }
    const uvAllChk = root.querySelector<HTMLInputElement>('#st-uv-all');
    if (uvAllChk) {
      uvAllChk.checked = true;
      uvAllChk.dispatchEvent(domEv('change'));
    }

    // Box UV drag (inside rect -> 'move')
    boxEl.faces.south.uv = [2, 2, 14, 14];
    // Canvas rect is 256x256 for 16x16 tex -> clientX=128, clientY=128 maps to texel (8, 8)
    expect(uvHoverCursor(ctx, makePointerEvent('pointermove', { clientX: 128, clientY: 128 }))).toBe(
      'move',
    );
    uvPointerDown(ctx, makePointerEvent('pointerdown', { clientX: 128, clientY: 128 }));
    uvPointerMove(ctx, makePointerEvent('pointermove', { clientX: 144, clientY: 144 }));
    uvPointerUp(ctx);

    // Cylinder UV sync, surface pill click, edit bar actions, and handle drag
    store.selectedPartId = cyl.id;
    cyl.textureId = activeSlot;
    ctx.selectedCylSurface = 'side';
    cyl.uv.side = [2, 2, 14, 14];
    syncUvEditBar(ctx);
    root.querySelector<HTMLElement>('#st-uv-surfaces button[data-cylsurf="top"]')?.click();
    expect(ctx.selectedCylSurface).toBe('top');
    cyl.uv.top = [2, 2, 14, 14];
    root.querySelector<HTMLElement>('#st-uv-edit-bar button[data-uvact="full"]')?.click();
    cyl.uv.top = [2, 2, 14, 14];
    expect(uvHoverCursor(ctx, makePointerEvent('pointermove', { clientX: 128, clientY: 128 }))).toBe(
      'move',
    );
    uvPointerDown(ctx, makePointerEvent('pointerdown', { clientX: 128, clientY: 128 }));
    uvPointerMove(ctx, makePointerEvent('pointermove', { clientX: 150, clientY: 150 }));
    uvPointerUp(ctx);

    // Mesh UV sync, edit bar actions, and handle drag
    store.selectedPartId = meshEl.id;
    meshEl.textureId = activeSlot;
    syncUvEditBar(ctx);
    root.querySelector<HTMLElement>('#st-uv-edit-bar button[data-uvact="full"]')?.click();
    uvHoverCursor(ctx, makePointerEvent('pointermove', { clientX: 128, clientY: 128 }));
    uvPointerDown(ctx, makePointerEvent('pointerdown', { clientX: 128, clientY: 128 }));
    uvPointerMove(ctx, makePointerEvent('pointermove', { clientX: 148, clientY: 148 }));
    uvPointerUp(ctx);

    // compositeRgbaToCtx: opaque, transparent, translucent, and bytesEqualFast BLIT_CACHE hit
    const testCanvas = document.createElement('canvas');
    testCanvas.width = 4;
    testCanvas.height = 4;
    const c2dCtx = testCanvas.getContext('2d')!;
    const mixedRgba = new Uint8Array(4 * 4 * 4);
    mixedRgba.set([255, 0, 0, 0], 0);
    mixedRgba.set([0, 255, 0, 255], 4);
    mixedRgba.set([0, 0, 255, 128], 8);
    compositeRgbaToCtx(ctx, c2dCtx, 4, 4, mixedRgba);
    compositeRgbaToCtx(ctx, c2dCtx, 4, 4, mixedRgba);

    // openCrossSession / flushCrossSession & renderMini3dCanvas with hover3dTexel
    const crossCube = createPresetProject(STUDIO_PRESETS[0]!.key);
    switchCubeMapping(crossCube, 'six_face');
    store.addProject(crossCube, true);
    ctx.clipToFace = true;
    openCrossSession(ctx, [20, 20]);
    expect(ctx.activeCrossSession).not.toBeNull();
    ctx.hover3dTexel = {
      slotId: activeTextureSlotId(store.project),
      px: 4,
      py: 4,
      face: 'south',
    };
    ctx.canvasZoom = 8;
    ctx.symmetryMode = 'quad';
    ctx.showPixelGrid = true;
    ctx.showTileGuides = true;
    ctx.showUvOverlay = true;
    renderCanvas2d(ctx);
    ctx.viewLayout = '3d';
    renderMini3dCanvas(ctx);
    flushCrossSession(ctx, true);
    ctx.activeCrossSession = null;

    // Box UV on a 6-Face cube is a custom layout: the 6-Face mode must not stay on.
    const boxUvCube = createPresetProject(STUDIO_PRESETS[0]!.key);
    boxUvCube.elements = [createBoxElement({ from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] })];
    expect(switchCubeMapping(boxUvCube, 'six_face')).toBe(true);
    store.addProject(boxUvCube, true);
    ctx.syncAll();
    expect(detectCubeMapping(store.project)).toBe('six_face');
    store.selectedPartId = store.project.elements[0]!.id;
    const uvModeSel = root.querySelector<HTMLSelectElement>('#st-uv-mode')!;
    uvModeSel.value = 'box';
    uvModeSel.dispatchEvent(domEv('change'));
    expect((store.project.elements[0] as StudioBox).uvMode).toBe('box');
    expect(detectCubeMapping(store.project)).toBe('custom');

    // Auto-UV on a 1-Face cube packs the faces into a net: the 1-Face mode must not stay on either.
    const unwrapCube = createPresetProject(STUDIO_PRESETS[0]!.key);
    unwrapCube.elements = [createBoxElement({ from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] })];
    unwrapCube.meta.cubeMapping = 'single';
    store.addProject(unwrapCube, true);
    ctx.syncAll();
    expect(detectCubeMapping(store.project)).toBe('single');
    root.querySelector<HTMLElement>('#st-unwrap')!.click();
    expect(detectCubeMapping(store.project)).toBe('custom');
  });

  it('covers block-explorer-and-io: block filter/select/delete, starter modal, file/drop imports, inspector tabs, raw JSON, metadata inputs, and exports', async () => {
    expect(store.workspace.projects.length).toBeGreaterThan(1);
    selectWorkspaceBlock(ctx, 1);
    expect(store.activeBlockIndex).toBe(1);
    selectWorkspaceBlock(ctx, 1);
    selectWorkspaceBlock(ctx, 999);

    const filterInput = root.querySelector<HTMLInputElement>('#st-block-filter')!;
    filterInput.value = store.project.meta.blockId.slice(0, 3);
    filterInput.dispatchEvent(domEv('input'));
    renderBlockList(ctx);
    filterInput.value = '';
    filterInput.dispatchEvent(domEv('input'));

    // Starter modal open, create blank block, create preset block
    const beforeCount = store.workspace.projects.length;
    root.querySelector<HTMLElement>('#st-new-block')?.click();
    root.querySelector<HTMLElement>('#st-tpl-cards [data-tpl="__blank"]')?.click();
    expect(store.workspace.projects.length).toBe(beforeCount + 1);

    root.querySelector<HTMLElement>('#st-new-block')?.click();
    root.querySelector<HTMLElement>(`#st-tpl-cards [data-tpl="${STUDIO_PRESETS[0]!.key}"]`)?.click();
    expect(store.workspace.projects.length).toBe(beforeCount + 2);

    // Delete newly created block via [data-bdel]
    const delBtn = root.querySelector<HTMLElement>(
      `#st-blocks button[data-bdel="${store.workspace.projects.length - 1}"]`,
    );
    delBtn?.click();
    expect(store.workspace.projects.length).toBe(beforeCount + 1);

    // Inspector tabs ('parts' <-> 'block') & Raw JSON preview (patch vs standalone)
    root.querySelector<HTMLElement>('#st-rtabs button[data-rtab="block"]')?.click();
    expect(ctx.inspectorTab).toBe('block');
    const rawChk = root.querySelector<HTMLInputElement>('#st-raw-toggle');
    if (rawChk) {
      rawChk.checked = true;
      rawChk.dispatchEvent(domEv('change'));
    }
    expect(root.querySelector<HTMLElement>('#st-raw-json')!.style.display).toBe('block');
    store.project.meta.isPatch = true;
    renderMeta(ctx);
    expect(root.querySelector('#st-raw-json')!.textContent).not.toContain('Durability');
    store.project.meta.isPatch = false;
    renderMeta(ctx);
    expect(root.querySelector('#st-raw-json')!.textContent).toContain('Durability');

    // Block metadata fields
    selectWorkspaceBlock(ctx, 1);
    const idInput = root.querySelector<HTMLInputElement>('#st-blockid')!;
    idInput.value = 'custom_reactor_mk2';
    idInput.dispatchEvent(domEv('input'));
    expect(store.project.meta.blockId).toBe('custom_reactor_mk2');

    const textInputs: Array<[string, string]> = [
      ['#st-name', 'Custom Reactor Mk2'],
      ['#st-desc', 'High-output modular reactor core'],
      ['#st-mass', '18'],
      ['#st-dur', '200'],
      ['#st-drill', '2'],
      ['#st-eff', '1.5'],
      ['#st-recipe', 'iron_panels:12, copper_wire:6'],
    ];
    for (const [sel, val] of textInputs) {
      const el = root.querySelector<HTMLInputElement>(sel);
      if (el) {
        el.value = val;
        el.dispatchEvent(domEv('input'));
      }
    }
    const transpChk = root.querySelector<HTMLInputElement>('#st-transp');
    if (transpChk) {
      transpChk.checked = true;
      transpChk.dispatchEvent(domEv('change'));
    }
    const patchChk = root.querySelector<HTMLInputElement>('#st-ispatch');
    if (patchChk) {
      patchChk.checked = true;
      patchChk.dispatchEvent(domEv('change'));
      patchChk.checked = false;
      patchChk.dispatchEvent(domEv('change'));
    }
    renderMeta(ctx);

    // Drag-and-drop & file input import (.obj, .bbmodel, .png, and invalid .bbmodel error)
    const vpWrap = root.querySelector<HTMLElement>('#st-vp-wrap')!;
    vpWrap.dispatchEvent(domEv('dragover'));
    expect(vpWrap.classList.contains('over')).toBe(true);
    vpWrap.dispatchEvent(domEv('dragleave'));
    expect(vpWrap.classList.contains('over')).toBe(false);

    const objText = [
      'o ImportedCrate',
      'v 0 0 0',
      'v 1 0 0',
      'v 1 1 0',
      'vt 0 0',
      'vt 1 0',
      'vt 1 1',
      'f 1/1 2/2 3/3',
    ].join('\n');
    const objFile = new File([objText], 'crate_part.obj', { type: 'text/plain' });

    const bbJson = JSON.stringify({
      name: 'bb_thruster',
      resolution: { width: 16, height: 16 },
      elements: [
        {
          name: 'Nozzle',
          from: [2, 0, 2],
          to: [14, 12, 14],
          faces: {
            north: { uv: [0, 0, 12, 12] },
            south: { uv: [0, 0, 12, 12] },
            east: { uv: [0, 0, 12, 12] },
            west: { uv: [0, 0, 12, 12] },
            up: { uv: [0, 0, 12, 12] },
            down: { uv: [0, 0, 12, 12] },
          },
        },
      ],
    });
    const bbFile = new File([bbJson], 'bb_thruster.bbmodel', { type: 'application/json' });
    const badBbFile = new File(['{not valid json'], 'broken.bbmodel', { type: 'application/json' });

    const rgba16 = new Uint8Array(16 * 16 * 4);
    rgba16.fill(180);
    const pngFile = new File([encodePng({ width: 16, height: 16, data: rgba16 }) as BlobPart], 'layer.png', {
      type: 'image/png',
    });

    for (const file of [pngFile, objFile, bbFile, badBbFile]) {
      vpWrap.dispatchEvent(domEv<DragEvent>('drop', { dataTransfer: { files: [file] } }));
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(statuses.some((s) => s.startsWith('Imported layer.png onto ') && s.includes('Active layer'))).toBe(true);
    expect(statuses.some((s) => s.includes('Imported .obj mesh'))).toBe(true);
    expect(statuses.some((s) => s.includes('Imported Blockbench model'))).toBe(true);
    expect(errors.length).toBeGreaterThan(0);

    // Export buttons (Mod Pack ZIP, Single Block ZIP, OBJ + PNGs, Blockbench .bbmodel) + Close
    const smallProj = createPresetProject(STUDIO_PRESETS[0]!.key);
    store.workspace.projects = [smallProj];
    store.activeBlockIndex = 0;

    root.querySelector<HTMLElement>('#st-btn-packzip')?.click();
    await new Promise((r) => setTimeout(r, 40));
    root.querySelector<HTMLElement>('#st-btn-zip')?.click();
    root.querySelector<HTMLElement>('#st-btn-obj')?.click();
    root.querySelector<HTMLElement>('#st-btn-bb')?.click();
    expect(statuses.some((s) => s.includes('.bbmodel'))).toBe(true);

    panel.close();
    expect(closedCount).toBe(1);
  });
});
