import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installMockDom, MockElement } from './helpers/mock-dom';

vi.mock('three', async () => {
  const actual = await vi.importActual<typeof import('three')>('three');

  class FakeWebGLRenderer {
    domElement: HTMLElement;
    outputColorSpace: unknown = actual.SRGBColorSpace;
    shadowMap = { enabled: false };
    localClippingEnabled = false;
    info = { memory: { geometries: 0, textures: 0 } };
    dispose = vi.fn();
    forceContextLoss = vi.fn();
    setSize = vi.fn();
    setPixelRatio = vi.fn();
    render = vi.fn();

    constructor(opts?: { canvas?: HTMLElement }) {
      this.domElement = opts?.canvas ?? (globalThis.document.createElement('canvas') as unknown as HTMLElement);
    }
  }

  class FakeTextureLoader {
    load(url: string, onLoad?: (tex: import('three').Texture) => void): import('three').Texture {
      const tex = new actual.Texture();
      tex.name = url;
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

vi.mock('three/examples/jsm/controls/OrbitControls.js', () => ({
  OrbitControls: class FakeOrbitControls {
    enableDamping = false;
    dampingFactor = 0.05;
    autoRotate = false;
    autoRotateSpeed = 2.0;
    enabled = true;
    enablePan = true;
    enableRotate = true;
    enableZoom = true;
    mouseButtons: Record<string, unknown> = {};
    touches: Record<string, unknown> = {};
    target = {
      x: 0,
      y: 0,
      z: 0,
      set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; },
      copy(v: { x: number; y: number; z: number }) { this.x = v.x; this.y = v.y; this.z = v.z; },
      clone() { return { x: this.x, y: this.y, z: this.z }; },
    };
    update = vi.fn();
    dispose = vi.fn();
    addEventListener = vi.fn();
    removeEventListener = vi.fn();
  },
}));

vi.mock('three/examples/jsm/controls/TransformControls.js', async () => {
  const actualThree = await vi.importActual<typeof import('three')>('three');
  return {
    TransformControls: class FakeTransformControls {
      dragging = false;
      axis: string | null = null;
      enabled = true;
      private helper = new actualThree.Group();
      setSize = vi.fn();
      setMode = vi.fn();
      setSpace = vi.fn();
      attach = vi.fn();
      detach = vi.fn();
      dispose = vi.fn();
      getHelper(): import('three').Object3D {
        return this.helper;
      }
      addEventListener = vi.fn();
      removeEventListener = vi.fn();
    },
  };
});

import * as StudioPanelModule from '../src/ui/studio-panel';
import { ModelStudioPanel, type StudioCallbacks } from '../src/ui/studio-panel';
import { StudioStore } from '../src/ui/studio-store';
import { STUDIO_PRESETS, activeTextureSlotId, createPresetProject, layerHasPixels, readPixel } from '../src/core/model-studio';

function ensureMockAttributes(): void {
  const proto = MockElement.prototype as unknown as {
    _attrs?: Map<string, string>;
    _ctx2dPatched?: boolean;
    _cached2d?: Record<string, unknown>;
    hidden?: boolean;
    getContext?: (kind: string) => Record<string, unknown> | null;
    setAttribute?: (name: string, val: string) => void;
    getAttribute?: (name: string) => string | null;
    removeAttribute?: (name: string) => void;
    hasAttribute?: (name: string) => boolean;
    replaceWith?: (node: MockElement) => void;
    insertAdjacentHTML?: (pos: string, html: string) => void;
    select?: () => void;
    focus?: () => void;
  };
  if (!proto.select) {
    proto.select = function () {};
  }
  if (!proto.focus) {
    proto.focus = function () {};
  }
  if (!proto.insertAdjacentHTML) {
    proto.insertAdjacentHTML = function (this: MockElement, pos: string, html: string) {
      const tmp = globalThis.document.createElement('div') as unknown as MockElement;
      tmp.innerHTML = html;
      const nodes = [...tmp.children];
      for (const n of nodes) n.parentElement = this;
      if (pos === 'afterbegin') this.children.unshift(...nodes);
      else this.children.push(...nodes);
    };
  }
  if (!proto.replaceWith) {
    proto.replaceWith = function (this: MockElement, node: MockElement) {
      const parent = this.parentElement;
      if (!parent) return;
      const idx = parent.children.indexOf(this);
      if (idx >= 0) {
        node.parentElement = parent;
        parent.children.splice(idx, 1, node);
        this.parentElement = null;
      }
    };
  }
  if (!proto._ctx2dPatched && typeof proto.getContext === 'function') {
    const origGetContext = proto.getContext;
    proto.getContext = function (this: MockElement & { _cached2d?: Record<string, unknown> }, kind: string): Record<string, unknown> | null {
      if (kind === '2d' && this._cached2d) return this._cached2d;
      const ctx = origGetContext.call(this, kind);
      if (ctx && kind === '2d') {
        ctx.createLinearGradient = () => ({ addColorStop: () => {} });
        ctx.createRadialGradient = () => ({ addColorStop: () => {} });
        this._cached2d = ctx;
      }
      return ctx;
    };
    proto._ctx2dPatched = true;
  }
  if (!proto.setAttribute) {
    proto.setAttribute = function (this: MockElement & { _attrs?: Map<string, string>; hidden?: boolean }, name: string, val: string) {
      if (!this._attrs) this._attrs = new Map();
      this._attrs.set(name, String(val));
      if (name === 'id') this.id = String(val);
      if (name === 'class') this.className = String(val);
      if (name === 'hidden') this.hidden = true;
      if (name.startsWith('data-')) {
        const camel = name.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
        this.dataset[camel] = String(val);
      }
    };
  }
  if (!proto.getAttribute) {
    proto.getAttribute = function (this: MockElement & { _attrs?: Map<string, string>; hidden?: boolean }, name: string): string | null {
      if (name === 'id') return this.id || null;
      if (name === 'class') return this.className || null;
      if (name.startsWith('data-')) {
        const camel = name.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
        if (camel in this.dataset) return this.dataset[camel]!;
      }
      return this._attrs?.get(name) ?? null;
    };
  }
  if (!proto.removeAttribute) {
    proto.removeAttribute = function (this: MockElement & { _attrs?: Map<string, string>; hidden?: boolean }, name: string) {
      this._attrs?.delete(name);
      if (name === 'hidden') this.hidden = false;
      if (name.startsWith('data-')) {
        const camel = name.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
        delete this.dataset[camel];
      }
    };
  }
  if (!proto.hasAttribute) {
    proto.hasAttribute = function (this: MockElement & { _attrs?: Map<string, string>; hidden?: boolean }, name: string): boolean {
      if (name === 'hidden') return Boolean(this.hidden);
      return this._attrs?.has(name) ?? false;
    };
  }
}

interface ControlledRaf {
  queue: Map<number, FrameRequestCallback>;
  stepFrame: (now?: number) => number;
  restore: () => void;
}

function installControlledRaf(): ControlledRaf {
  const origRaf = globalThis.requestAnimationFrame;
  const origCaf = globalThis.cancelAnimationFrame;
  const win = globalThis.window as unknown as {
    requestAnimationFrame: typeof requestAnimationFrame;
    cancelAnimationFrame: typeof cancelAnimationFrame;
  };
  let nextId = 1;
  const queue = new Map<number, FrameRequestCallback>();

  const raf = ((cb: FrameRequestCallback): number => {
    const id = nextId++;
    queue.set(id, cb);
    return id;
  }) as typeof requestAnimationFrame;

  const caf = ((id: number): void => {
    queue.delete(id);
  }) as typeof cancelAnimationFrame;

  globalThis.requestAnimationFrame = raf;
  globalThis.cancelAnimationFrame = caf;
  win.requestAnimationFrame = raf;
  win.cancelAnimationFrame = caf;

  return {
    queue,
    stepFrame(now = 16) {
      const snapshot = [...queue.entries()];
      queue.clear();
      for (const [, cb] of snapshot) cb(now);
      return snapshot.length;
    },
    restore() {
      queue.clear();
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCaf;
      win.requestAnimationFrame = origRaf;
      win.cancelAnimationFrame = origCaf;
    },
  };
}

interface WindowEventHarness {
  listeners: Map<string, Set<EventListenerOrEventListenerObject>>;
  dispatch: (type: string, props?: Record<string, unknown>) => void;
}

function installWindowEventHarness(): WindowEventHarness {
  const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
  const origAdd = window.addEventListener.bind(window);
  const origRemove = window.removeEventListener.bind(window);

  vi.spyOn(window, 'addEventListener').mockImplementation(
    (type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
      origAdd(type, fn, opts);
    },
  );
  vi.spyOn(window, 'removeEventListener').mockImplementation(
    (type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | EventListenerOptions) => {
      listeners.get(type)?.delete(fn);
      origRemove(type, fn, opts);
    },
  );

  return {
    listeners,
    dispatch(type: string, props: Record<string, unknown> = {}) {
      const ev = {
        type,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
        ...props,
      } as unknown as Event;
      for (const listener of [...(listeners.get(type) ?? [])]) {
        if (typeof listener === 'function') listener.call(window, ev);
        else listener.handleEvent(ev);
      }
    },
  };
}

function mockDomEvent(type: string, extra: Record<string, unknown> = {}): Event {
  return {
    type,
    bubbles: true,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    ...extra,
  } as unknown as Event;
}

function mountStudio(): {
  root: HTMLElement;
  store: StudioStore;
  panel: ModelStudioPanel;
  statuses: string[];
  errors: string[];
  closedCount: () => number;
} {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const store = new StudioStore();
  const p1 = createPresetProject('hull_wedge');
  p1.meta.blockId = 'alpha_wedge';
  p1.meta.name = 'Alpha Wedge';
  const p2 = createPresetProject(STUDIO_PRESETS[1]?.key);
  p2.meta.blockId = 'beta_crate';
  p2.meta.name = 'Beta Crate';
  store.workspace.projects = [p1, p2];
  store.activeBlockIndex = 0;
  store.selectedPartId = p1.elements[0]?.id ?? null;

  const statuses: string[] = [];
  const errors: string[] = [];
  let closed = 0;
  const callbacks: StudioCallbacks = {
    onOpenModPack: () => {},
    onAddToPalette: () => {},
    onStatus: (msg) => statuses.push(msg),
    onError: (msg) => errors.push(msg),
    onClose: () => { closed++; },
  };
  const panel = new ModelStudioPanel(root, store, callbacks);
  return { root, store, panel, statuses, errors, closedCount: () => closed };
}

describe('Phase 5 Target #6: ModelStudioPanel Barrel, Outliner, Inspector, UV/Pixel Painter & Lifecycle Characterization', () => {
  let cleanupDom: () => void;
  let raf: ControlledRaf;

  beforeEach(() => {
    ensureMockAttributes();
    cleanupDom = installMockDom();
    raf = installControlledRaf();
    vi.stubGlobal(
      'CustomEvent',
      class MockCustomEvent {
        type: string;
        detail: unknown;
        bubbles: boolean;
        constructor(type: string, init?: CustomEventInit) {
          this.type = type;
          this.detail = init?.detail;
          this.bubbles = Boolean(init?.bubbles);
        }
      },
    );
  });

  afterEach(() => {
    raf.restore();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    cleanupDom();
  });

  it('1. Preserves public barrel exports, lifecycle methods (open, close, setActive, enterPaintMode, destroy), and shell DOM IDs', () => {
    expect(Object.keys(StudioPanelModule)).toEqual(['ModelStudioPanel']);
    const winEvents = installWindowEventHarness();
    const { root, panel, closedCount } = mountStudio();

    expect(typeof panel.setActive).toBe('function');
    expect(typeof panel.enterPaintMode).toBe('function');
    expect(typeof panel.open).toBe('function');
    expect(typeof panel.close).toBe('function');
    expect(typeof panel.destroy).toBe('function');

    panel.open();
    expect(raf.queue.size).toBeGreaterThan(0);

    const requiredIds = [
      '#st-new-block', '#st-import', '#st-undo', '#st-redo',
      '#st-btn-packzip', '#st-btn-zip', '#st-btn-obj', '#st-btn-bb',
      '#st-block-filter', '#st-blocks', '#st-tex-box', '#st-tex-list',
      '#st-col-uv', '#st-view-layout', '#st-layers', '#st-uv-layer-pills',
      '#st-cube-map-bar', '#st-uv-edit-bar', '#st-paint-opts', '#st-draw-tools',
      '#st-canvas-wrap', '#st-canvas', '#st-color-picker-host', '#st-quickfill-box',
      '#st-vp-wrap', '#st-vp-bar', '#st-mode', '#st-vp-tools', '#st-vp-dock',
      '#st-rtabs', '#st-outliner', '#st-el-props', '#st-form-fields', '#st-starter-modal',
    ];
    for (const sel of requiredIds) {
      expect(root.querySelector(sel), `missing ${sel}`).not.toBeNull();
    }

    panel.close();
    expect(closedCount()).toBe(1);
    raf.stepFrame(32);
    expect(raf.queue.size).toBe(0);

    panel.open();
    expect(raf.queue.size).toBeGreaterThan(0);
    expect((winEvents.listeners.get('keydown')?.size ?? 0)).toBeGreaterThan(0);
    expect((winEvents.listeners.get('pointerup')?.size ?? 0)).toBeGreaterThan(0);

    panel.destroy();
    expect(raf.queue.size).toBe(0);
    expect(winEvents.listeners.get('keydown')?.size ?? 0).toBe(0);
    expect(winEvents.listeners.get('keyup')?.size ?? 0).toBe(0);
    expect(winEvents.listeners.get('pointerup')?.size ?? 0).toBe(0);
    expect(winEvents.listeners.get('pointermove')?.size ?? 0).toBe(0);
  });

  it('2. Supports Block Explorer search/selection/deletion and Starter Template creation', () => {
    const { root, store, panel } = mountStudio();
    panel.setActive(true);

    expect(root.querySelector('#st-pack-badge')?.textContent).toBe('2');
    expect(root.querySelectorAll('#st-blocks .st-brow').length).toBe(2);

    // Search filter narrows list
    const filterIn = root.querySelector<HTMLInputElement>('#st-block-filter')!;
    filterIn.value = 'beta';
    filterIn.dispatchEvent(mockDomEvent('input'));
    const filteredRows = root.querySelectorAll<HTMLElement>('#st-blocks .st-brow');
    expect(filteredRows.length).toBe(1);
    expect(filteredRows[0]!.dataset.bidx).toBe('1');

    // Click row selects block 1
    filteredRows[0]!.click();
    expect(store.activeBlockIndex).toBe(1);
    expect(store.project.meta.blockId).toBe('beta_crate');

    // Clear filter and create a new Blank 1x1 Cube via Starter Template modal
    filterIn.value = '';
    filterIn.dispatchEvent(mockDomEvent('input'));
    expect(root.querySelectorAll('#st-blocks .st-brow').length).toBe(2);

    root.querySelector<HTMLButtonElement>('#st-new-block')!.click();
    expect(root.querySelector('#st-starter-modal')!.classList.contains('show')).toBe(true);
    const blankCard = root.querySelector<HTMLButtonElement>('#st-tpl-cards button[data-tpl="__blank"]')!;
    blankCard.click();
    expect(root.querySelector('#st-starter-modal')!.classList.contains('show')).toBe(false);
    expect(store.workspace.projects.length).toBe(3);
    expect(store.activeBlockIndex).toBe(2);
    expect(store.project.meta.type).toBe('cube');

    // Delete newly created block via row delete button
    const delBtn = root.querySelector<HTMLButtonElement>('#st-blocks button[data-bdel="2"]')!;
    delBtn.click();
    expect(store.workspace.projects.length).toBe(2);

    panel.destroy();
  });

  it('3. Supports Outliner part add (+ Cube, + Cyl), duplicate, delete, inline rename, hide, lock, and Undo/Redo', () => {
    const { root, store, panel } = mountStudio();
    panel.setActive(true);

    const initialCount = store.project.elements.length;

    // Toggle and segment buttons report their state to screen readers, not only with the .on class
    const pressed = (sel: string) => [...root.querySelectorAll<HTMLElement>(sel)].map((b) => b.getAttribute('aria-pressed'));
    expect(pressed('#st-layers button')).toContain('true');
    expect(pressed('#st-layers button').filter((v) => v === 'true').length).toBe(1);

    // Add Box
    root.querySelector<HTMLButtonElement>('#st-add-box')!.click();
    expect(store.project.elements.length).toBe(initialCount + 1);
    const addedBox = store.project.elements[store.project.elements.length - 1]!;
    expect(addedBox.kind).toBe('box');
    expect(store.selectedPartId).toBe(addedBox.id);

    // Add Cylinder
    root.querySelector<HTMLButtonElement>('#st-add-cyl')!.click();
    expect(store.project.elements.length).toBe(initialCount + 2);
    const addedCyl = store.project.elements[store.project.elements.length - 1]!;
    expect(addedCyl.kind).toBe('cylinder');
    expect(store.selectedPartId).toBe(addedCyl.id);

    // Typing a radius keeps the same field (re-rendering the inspector used to drop focus after one keystroke) and
    // keeps the Size fields in step.
    const rTop = root.querySelector<HTMLInputElement>('#st-el-props input[data-scalar="radiusTop"]')!;
    const rBot = root.querySelector<HTMLInputElement>('#st-el-props input[data-scalar="radiusBottom"]')!;
    rBot.value = '4';
    rBot.dispatchEvent(mockDomEvent('input'));
    rTop.value = '6';
    rTop.dispatchEvent(mockDomEvent('input'));
    expect(root.querySelector('#st-el-props input[data-scalar="radiusTop"]')).toBe(rTop);
    expect(root.querySelectorAll<HTMLInputElement>('#st-el-props input[data-grp="size"]')[0]!.value).toBe('12');

    // Duplicate Cylinder
    root.querySelector<HTMLButtonElement>('#st-dup-el')!.click();
    expect(store.project.elements.length).toBe(initialCount + 3);

    // Delete duplicated Cylinder
    root.querySelector<HTMLButtonElement>('#st-del-el')!.click();
    expect(store.project.elements.length).toBe(initialCount + 2);

    // Inline double-click rename on addedBox in Outliner
    const renameSpan = root.querySelector<HTMLElement>(`#st-outliner [data-ol-rename="${addedBox.id}"]`)!;
    expect(renameSpan).not.toBeNull();
    renameSpan.dispatchEvent(mockDomEvent('dblclick'));
    const renameInput = root.querySelector<HTMLInputElement>('#st-outliner input.ol-rename')!;
    expect(renameInput).not.toBeNull();
    renameInput.value = 'Renamed Strut';
    renameInput.dispatchEvent(mockDomEvent('keydown', { key: 'Enter' }));
    expect(addedBox.name).toBe('Renamed Strut');

    // F2 on a focused part row renames it too
    const partRow = [...root.querySelectorAll<HTMLElement>('#st-outliner .ol-part')].find((r) => r.dataset.id === addedBox.id)!;
    partRow.dispatchEvent(mockDomEvent('keydown', { key: 'F2' }));
    const f2Input = root.querySelector<HTMLInputElement>('#st-outliner input.ol-rename')!;
    expect(f2Input).not.toBeNull();
    f2Input.value = 'Keyed Strut';
    f2Input.dispatchEvent(mockDomEvent('keydown', { key: 'Enter' }));
    expect(addedBox.name).toBe('Keyed Strut');

    // Toggle visibility (eye) & lock on addedBox
    const eyeBtn = root.querySelector<HTMLButtonElement>(`#st-outliner button[data-eye="${addedBox.id}"]`)!;
    eyeBtn.click();
    expect(addedBox.visible).toBe(false);
    const eyeBtnAfter = root.querySelector<HTMLButtonElement>(`#st-outliner button[data-eye="${addedBox.id}"]`)!;
    eyeBtnAfter.click();
    expect(addedBox.visible).toBe(true);

    // Select addedBox row and lock it -> transform inputs become disabled
    root.querySelector<HTMLElement>(`#st-outliner .ol-part[data-id="${addedBox.id}"]`)!.click();
    expect(store.selectedPartId).toBe(addedBox.id);
    root.querySelector<HTMLButtonElement>(`#st-outliner button[data-lock="${addedBox.id}"]`)!.click();
    expect(addedBox.locked).toBe(true);
    expect(root.querySelector('#st-el-props .ol-locked-note')).not.toBeNull();
    expect(root.querySelector<HTMLInputElement>('#st-el-name')!.disabled).toBe(true);

    // A locked part is not deleted
    const countLocked = store.project.elements.length;
    root.querySelector<HTMLButtonElement>('#st-del-el')!.click();
    expect(store.project.elements.length).toBe(countLocked);
    expect(store.project.elements.some((e) => e.id === addedBox.id)).toBe(true);

    // Undo restores unlocked state; Redo re-applies lock
    root.querySelector<HTMLButtonElement>('#st-undo')!.click();
    const boxAfterUndo = store.project.elements.find((e) => e.id === addedBox.id)!;
    expect(Boolean(boxAfterUndo.locked)).toBe(false);
    root.querySelector<HTMLButtonElement>('#st-redo')!.click();
    const boxAfterRedo = store.project.elements.find((e) => e.id === addedBox.id)!;
    expect(boxAfterRedo.locked).toBe(true);

    panel.destroy();
  });

  it('4. Updates Transform Inspector and Spacebox Block Definition form, Raw JSON preview, and validation', () => {
    const { root, store, panel } = mountStudio();
    panel.setActive(true);

    // Edit part name & rotation quick-action in Transform Inspector
    const nameIn = root.querySelector<HTMLInputElement>('#st-el-name')!;
    nameIn.value = 'Primary Hull';
    nameIn.dispatchEvent(mockDomEvent('input'));
    const selEl = store.project.elements.find((e) => e.id === store.selectedPartId)!;
    expect(selEl.name).toBe('Primary Hull');

    const rot90Btn = root.querySelector<HTMLButtonElement>('#st-el-props button[data-qact="rot-90y"]')!;
    const prevRotY = selEl.rotation[1];
    rot90Btn.click();
    const rotatedEl = store.project.elements.find((e) => e.id === store.selectedPartId)!;
    expect(rotatedEl.rotation[1]).toBe((prevRotY + 90) % 360);

    // Switch unit mode to Block Units and edit X size in block units
    const sizeInputsPx = root.querySelectorAll<HTMLInputElement>('#st-el-props input[data-grp="size"]');
    const prevPxVal = Number(sizeInputsPx[0]!.value);
    const unitsSel = root.querySelector<HTMLSelectElement>('#st-units')!;
    unitsSel.value = 'block';
    unitsSel.dispatchEvent(mockDomEvent('change'));
    const sizeInputsBlock = root.querySelectorAll<HTMLInputElement>('#st-el-props input[data-grp="size"]');
    expect(Number(sizeInputsBlock[0]!.value)).toBeCloseTo(prevPxVal / 16, 3);

    // Switch right inspector tab to Spacebox Block and edit metadata + Raw JSON + validation
    root.querySelector<HTMLButtonElement>('#st-rtabs button[data-rtab="block"]')!.click();
    const rawToggle = root.querySelector<HTMLInputElement>('#st-raw-toggle')!;
    rawToggle.checked = true;
    rawToggle.dispatchEvent(mockDomEvent('change'));
    expect(root.querySelector<HTMLElement>('#st-raw-json')!.style.display).toBe('block');
    expect(root.querySelector<HTMLElement>('#st-raw-json')!.textContent).toContain('alpha_wedge');

    // Rename Block ID and update recipe + trigger validation error on empty Name
    const blockIdIn = root.querySelector<HTMLInputElement>('#st-blockid')!;
    blockIdIn.value = 'omega_wedge';
    blockIdIn.dispatchEvent(mockDomEvent('input'));
    expect(store.project.meta.blockId).toBe('omega_wedge');

    const recipeIn = root.querySelector<HTMLInputElement>('#st-recipe')!;
    recipeIn.value = 'titanium_plate:6, circuit:2';
    recipeIn.dispatchEvent(mockDomEvent('input'));
    expect(store.project.meta.ingredients).toEqual([
      { item: 'titanium_plate', qty: 6 },
      { item: 'circuit', qty: 2 },
    ]);

    const blockNameIn = root.querySelector<HTMLInputElement>('#st-name')!;
    blockNameIn.value = '';
    blockNameIn.dispatchEvent(mockDomEvent('input'));
    expect(root.querySelector<HTMLElement>('#st-valid')!.style.display).not.toBe('none');

    panel.destroy();
  });

  it('5. Supports 2D UV bar actions, texture slots, Paint mode canvas strokes, procedural stamps, Gen Inactive, and modal shortcut guard', () => {
    const winEvents = installWindowEventHarness();
    const { root, store, panel } = mountStudio();
    panel.setActive(true);

    // Select a box part and test Edit mode UV actions (Rot 90 + numeric W/H)
    const boxEl = store.project.elements.find((e) => e.kind === 'box')!;
    root.querySelector<HTMLElement>(`#st-outliner .ol-part[data-id="${boxEl.id}"]`)!.click();
    const prevRot = boxEl.faces.north.rotation ?? 0;
    root.querySelector<HTMLButtonElement>('#st-uv-surfaces button[data-uvface="north"]')!.click();
    root.querySelector<HTMLButtonElement>('#st-uv-edit-bar button[data-uvact="rot"]')!.click();
    expect(boxEl.faces.north.rotation).toBe((prevRot + 90) % 360);

    // Add a second texture slot and assign it to the selected face
    root.querySelector<HTMLButtonElement>('#st-tex-add')!.click();
    expect(store.project.textures?.length).toBe(2);
    const secondSlotId = activeTextureSlotId(store.project);
    root.querySelector<HTMLButtonElement>('#st-tex-assign')!.click();
    expect(boxEl.faces.north.textureId).toBe(secondSlotId);

    // Enter Paint mode on Emissions ('em') layer and paint a pixel stroke on #st-canvas
    panel.enterPaintMode('em');
    expect(store.activeLayer).toBe('em');
    const c2d = root.querySelector<HTMLCanvasElement>('#st-canvas')!;
    c2d.getBoundingClientRect = () => ({
      left: 0, top: 0, width: 128, height: 128, right: 128, bottom: 128, x: 0, y: 0, toJSON: () => ({}),
    });
    const swatch = root.querySelector<HTMLButtonElement>('.st-swatch[data-col="#30e0ff"]')!;
    swatch.click();

    c2d.dispatchEvent(mockDomEvent('pointerdown', { button: 0, clientX: 16, clientY: 16 }));
    winEvents.dispatch('pointerup', { button: 0 });

    const pxX = Math.floor((16 / 128) * store.project.texture.width);
    const pxY = Math.floor((16 / 128) * store.project.texture.height);
    expect(readPixel(store.project.texture, 'em', pxX, pxY)).toEqual([48, 224, 255, 255]);

    // Switch back to Active ('on'), stamp Hazard Stripes, and generate Inactive ('off') layer
    root.querySelector<HTMLButtonElement>('#st-layers button[data-layer="on"]')!.click();
    expect(store.activeLayer).toBe('on');
    root.querySelector<HTMLButtonElement>('#st-stamp-hazard')!.click();
    expect(layerHasPixels(store.project.texture, 'on')).toBe(true);
    root.querySelector<HTMLButtonElement>('#st-auto-off')!.click();
    expect(layerHasPixels(store.project.texture, 'off')).toBe(true);

    // Blocking modal guard suppresses Studio keyboard shortcuts (e.g. Ctrl+D duplicate)
    const countBeforeModal = store.project.elements.length;
    const backstage = document.createElement('div');
    backstage.id = 'backstage';
    backstage.hidden = false;
    document.body.appendChild(backstage);
    winEvents.dispatch('keydown', { key: 'd', code: 'KeyD', ctrlKey: true, shiftKey: false, metaKey: false, altKey: false, target: document.body });
    expect(store.project.elements.length).toBe(countBeforeModal);
    backstage.hidden = true;
    backstage.remove();

    // Once modal is closed, Ctrl+D duplicates the selected part
    winEvents.dispatch('keydown', { key: 'd', code: 'KeyD', ctrlKey: true, shiftKey: false, metaKey: false, altKey: false, target: document.body });
    expect(store.project.elements.length).toBe(countBeforeModal + 1);

    panel.destroy();
  });
});
