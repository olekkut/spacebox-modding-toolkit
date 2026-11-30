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
    target = { x: 0, y: 0, z: 0, set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; }, copy(v: { x: number; y: number; z: number }) { this.x = v.x; this.y = v.y; this.z = v.z; } };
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

import * as THREE from 'three';
import { ItemPickerModal } from '../src/ui/components/item-picker-modal';
import { ModelStudioPanel } from '../src/ui/studio-panel';
import { StudioStore } from '../src/ui/studio-store';
import { ItemPreview } from '../src/ui/preview/item-preview';
import { ItemsPanel } from '../src/ui/panels/items-panel';
import { AtlasesPanel } from '../src/ui/panels/atlases-panel';
import { TexturePackPanel } from '../src/ui/panels/texture-pack-panel';
import { OverviewPanel } from '../src/ui/panels/overview-panel';
import { ModPackHubPanel, type ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { Viewer, type BlockLook } from '../src/viewer/viewer';
import { createGrid } from '../src/core/grid';
import { createPresetProject } from '../src/core/model-studio';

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
  };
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
      for (const [, cb] of snapshot) {
        cb(now);
      }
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

describe('Wave 2A Commit 4: Modal Listeners, ModelStudioPanel rAF/Shortcuts, Preview Reuse & Viewer WebGL Leaks', () => {
  let cleanupDom: () => void;

  beforeEach(() => {
    ensureMockAttributes();
    cleanupDom = installMockDom();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanupDom();
  });

  it('1. ItemPickerModal removes its window keydown listener on Cancel, Select, close button, and destroy()', async () => {
    const activeKeyHandlers = new Set<EventListenerOrEventListenerObject>();
    const origAdd = window.addEventListener.bind(window);
    const origRemove = window.removeEventListener.bind(window);

    vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
      if (type === 'keydown') activeKeyHandlers.add(fn);
      origAdd(type, fn, opts);
    });
    vi.spyOn(window, 'removeEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | EventListenerOptions) => {
      if (type === 'keydown') activeKeyHandlers.delete(fn);
      origRemove(type, fn, opts);
    });

    const store = new StudioStore();
    store.entities.items.set('iron_ingot', { ID: 'iron_ingot', Name: 'Iron Ingot', Type: 'item', Category: 'Metals' });
    store.entities.items.set('steel_plate', { ID: 'steel_plate', Name: 'Steel Plate', Type: 'item', Category: 'Armor' });

    // Close via Cancel button
    const pCancel = ItemPickerModal.pick({ store, currentId: 'iron_ingot' });
    expect(activeKeyHandlers.size).toBe(1);
    const cancelBtn = document.body.querySelector('.st-picker-cancel') as HTMLElement | null;
    expect(cancelBtn).not.toBeNull();
    cancelBtn!.click();
    expect(await pCancel).toBeNull();
    expect(activeKeyHandlers.size).toBe(0);

    // Close via Select button
    const pSelect = ItemPickerModal.pick({ store, currentId: 'steel_plate' });
    expect(activeKeyHandlers.size).toBe(1);
    const confirmBtn = document.body.querySelector('.st-picker-confirm') as HTMLElement | null;
    expect(confirmBtn).not.toBeNull();
    confirmBtn!.click();
    expect(await pSelect).toBe('steel_plate');
    expect(activeKeyHandlers.size).toBe(0);

    // Close via direct destroy()
    const modal = new ItemPickerModal({ store });
    void modal.open();
    expect(activeKeyHandlers.size).toBe(1);
    modal.destroy();
    expect(activeKeyHandlers.size).toBe(0);
  });

  it('2. ModelStudioPanel pauses rAF when inactive, guards window.pointerup & releases uvDrag, blocks shortcuts under modals, and cleans up on destroy()', () => {
    const raf = installControlledRaf();
    try {
      const activeWinListeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
      const origAdd = window.addEventListener.bind(window);
      const origRemove = window.removeEventListener.bind(window);
      vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
        if (!activeWinListeners.has(type)) activeWinListeners.set(type, new Set());
        activeWinListeners.get(type)!.add(fn);
        origAdd(type, fn, opts);
      });
      vi.spyOn(window, 'removeEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | EventListenerOptions) => {
        activeWinListeners.get(type)?.delete(fn);
        origRemove(type, fn, opts);
      });
      vi.spyOn(window, 'dispatchEvent').mockImplementation((ev: Event): boolean => {
        const set = activeWinListeners.get(ev.type);
        if (set) {
          for (const listener of [...set]) {
            if (typeof listener === 'function') listener.call(window, ev);
            else listener.handleEvent(ev);
          }
        }
        return true;
      });

      const root = document.createElement('div');
      document.body.appendChild(root);
      const store = new StudioStore();
      store.workspace.projects = [createPresetProject()];
      store.selectedPartId = store.project.elements[0]?.id ?? null;
      const panel = new ModelStudioPanel(root, store, {
        onOpenModPack: () => {},
        onAddToPalette: () => {},
        onStatus: () => {},
        onError: () => {},
        onClose: () => {},
      });

      panel.setActive(true);
      expect(raf.queue.size).toBeGreaterThan(0);
      raf.stepFrame(16);
      expect(raf.queue.size).toBe(1);

      // Pausing panel stops rAF scheduling completely
      panel.setActive(false);
      raf.stepFrame(32);
      expect(raf.queue.size).toBe(0);

      // Unrelated window pointerup while inactive does NOT redraw 2D canvas
      const c2d = root.querySelector('#st-canvas') as HTMLCanvasElement | null;
      expect(c2d).not.toBeNull();
      const ctx2d = c2d!.getContext('2d')!;
      const clearSpy = vi.spyOn(ctx2d, 'clearRect');
      clearSpy.mockClear();
      window.dispatchEvent({ type: 'pointerup', button: 0 } as unknown as Event);
      expect(clearSpy).not.toHaveBeenCalled();

      // Reactivating resumes rAF loop
      panel.setActive(true);
      expect(raf.queue.size).toBeGreaterThan(0);

      // Releasing pointer outside #st-canvas during a UV drag clears uvDrag and notifies 'paint'
      c2d!.getBoundingClientRect = () => ({
        left: 0, top: 0, width: 160, height: 160, right: 160, bottom: 160, x: 0, y: 0, toJSON: () => ({}),
      });
      const firstBox = store.project.elements.find((e) => e.kind === 'box');
      expect(firstBox).toBeDefined();
      store.selectedPartId = firstBox!.id;
      const northUv = firstBox!.faces.north.uv;
      const startX = (((northUv[0] + northUv[2]) / 2) / store.project.texture.width) * 160;
      const startY = (((northUv[1] + northUv[3]) / 2) / store.project.texture.height) * 160;
      let paintEvents = 0;
      const unsubSpy = store.subscribe((kind) => {
        if (kind === 'paint') paintEvents++;
      });
      c2d!.dispatchEvent({ type: 'pointerdown', button: 0, clientX: startX, clientY: startY } as unknown as Event);
      c2d!.dispatchEvent({ type: 'pointermove', buttons: 1, clientX: startX + 20, clientY: startY + 20 } as unknown as Event);
      window.dispatchEvent({ type: 'pointerup', button: 0, clientX: 300, clientY: 300 } as unknown as Event);
      expect(paintEvents).toBeGreaterThan(0);

      // Subsequent pointermove must NOT continue dragging UVs after window pointerup
      const beforeUv = JSON.stringify(store.project.elements[0]);
      c2d!.dispatchEvent({ type: 'pointermove', buttons: 0, clientX: 120, clientY: 120 } as unknown as Event);
      expect(JSON.stringify(store.project.elements[0])).toBe(beforeUv);
      unsubSpy();

      // Shortcuts must NOT bleed through when Preferences, Backstage, Wiki modal, or Texture Painter modal is open
      const prefsRoot = document.createElement('div');
      prefsRoot.id = 'prefs-root';
      prefsRoot.hidden = false;
      document.body.appendChild(prefsRoot);

      const scaleToolBtn = root.querySelector('#st-vp-tools button[data-vptool="scale"]') as HTMLElement | null;
      expect(scaleToolBtn).not.toBeNull();
      expect(scaleToolBtn!.classList.contains('on')).toBe(false);

      const elemCountBefore = store.project.elements.length;
      window.dispatchEvent({
        type: 'keydown',
        key: '2',
        code: 'Digit2',
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        target: document.body,
        preventDefault: () => {},
      } as unknown as Event);
      window.dispatchEvent({
        type: 'keydown',
        key: 'Delete',
        code: 'Delete',
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        target: document.body,
        preventDefault: () => {},
      } as unknown as Event);
      expect(scaleToolBtn!.classList.contains('on')).toBe(false);
      expect(store.project.elements.length).toBe(elemCountBefore);

      // Hide #prefs-root and open #app-wiki-modal -> shortcuts still blocked
      prefsRoot.hidden = true;
      const wikiModal = document.createElement('div');
      wikiModal.id = 'app-wiki-modal';
      document.body.appendChild(wikiModal);
      window.dispatchEvent({
        type: 'keydown',
        key: '2',
        code: 'Digit2',
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        target: document.body,
        preventDefault: () => {},
      } as unknown as Event);
      expect(scaleToolBtn!.classList.contains('on')).toBe(false);

      // Close modal -> shortcut '2' now activates scale tool
      wikiModal.remove();
      window.dispatchEvent({
        type: 'keydown',
        key: '2',
        code: 'Digit2',
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        target: document.body,
        preventDefault: () => {},
      } as unknown as Event);
      expect(scaleToolBtn!.classList.contains('on')).toBe(true);

      // destroy() cancels rAF and removes window listeners + store subscription
      const panelWithDestroy = panel as unknown as { destroy?: () => void };
      expect(typeof panelWithDestroy.destroy).toBe('function');
      panelWithDestroy.destroy!();
      expect(raf.queue.size).toBe(0);
      expect(activeWinListeners.get('keydown')?.size ?? 0).toBe(0);
      expect(activeWinListeners.get('keyup')?.size ?? 0).toBe(0);
      expect(activeWinListeners.get('pointerup')?.size ?? 0).toBe(0);
      expect(activeWinListeners.get('pointermove')?.size ?? 0).toBe(0);
    } finally {
      raf.restore();
    }
  });

  it('3. ItemsPanel reuses ItemPreview via attachTo across edits, and ModPackHubPanel skips hidden section rebuilds', () => {
    const disposeSpy = vi.spyOn(ItemPreview.prototype, 'dispose');
    const store = new StudioStore();
    const itemsContainer = document.createElement('div');
    document.body.appendChild(itemsContainer);

    const modHubCb: ModHubCallbacks = {
      onOpenInStudio: () => {},
      onOpenInShips: () => {},
      onStatus: () => {},
      onError: () => {},
    };
    const itemsPanel = new ItemsPanel(itemsContainer, store, modHubCb);
    itemsPanel.mount();

    const nameIn = itemsContainer.querySelector('#it-name-in') as HTMLInputElement | null;
    expect(nameIn).not.toBeNull();
    nameIn!.value = 'Refined Laser Pistol';
    nameIn!.dispatchEvent({ type: 'change', bubbles: true } as unknown as Event);
    itemsPanel.render();
    itemsPanel.render();

    expect(disposeSpy).toHaveBeenCalledTimes(0);
    itemsPanel.destroy();
    expect(disposeSpy).toHaveBeenCalledTimes(1);

    // ModPackHubPanel lazy hidden-section skipping
    const atlasesRenderSpy = vi.spyOn(AtlasesPanel.prototype, 'render');
    const packRenderSpy = vi.spyOn(TexturePackPanel.prototype, 'render');
    const hubItemsRenderSpy = vi.spyOn(ItemsPanel.prototype, 'render');
    const overviewRenderSpy = vi.spyOn(OverviewPanel.prototype, 'render');

    const hubRoot = document.createElement('div');
    document.body.appendChild(hubRoot);
    const hub = new ModPackHubPanel(hubRoot, store, {
      onOpenInStudio: () => {},
      onOpenInShips: () => {},
      onStatus: () => {},
      onError: () => {},
    });

    hub.mount('overview');
    hub.setSection('atlases');
    hub.setSection('pack');
    hub.setSection('items');
    hub.setSection('overview');

    atlasesRenderSpy.mockClear();
    packRenderSpy.mockClear();
    hubItemsRenderSpy.mockClear();
    overviewRenderSpy.mockClear();

    // Background paint + item notifications while 'overview' is active must NOT rebuild hidden sections
    store.notify('paint');
    store.notify('item');
    expect(atlasesRenderSpy).toHaveBeenCalledTimes(0);
    expect(packRenderSpy).toHaveBeenCalledTimes(0);
    expect(hubItemsRenderSpy).toHaveBeenCalledTimes(0);

    // Deactivating ModPackHubPanel completely skips ALL section rebuilds while user is in Studio/Ship Builder
    hub.setActive(false);
    overviewRenderSpy.mockClear();
    store.notify('paint');
    store.notify('workspace');
    expect(overviewRenderSpy).toHaveBeenCalledTimes(0);
    expect(atlasesRenderSpy).toHaveBeenCalledTimes(0);
    expect(packRenderSpy).toHaveBeenCalledTimes(0);

    // Reactivating on 'atlases' refreshes the newly shown section cleanly
    hub.setActive(true, 'atlases');
    expect(atlasesRenderSpy).toHaveBeenCalledTimes(1);

    hub.destroy();
  });

  it('4. Viewer disposes ArrowHelper GPU resources in setGhost, prunes stale blob: textures in setGrid, pauses autoRotate when hidden, and disposes cleanly', () => {
    const raf = installControlledRaf();
    try {
      const arrowDisposeSpy = vi.spyOn(THREE.ArrowHelper.prototype, 'dispose');
      const texDisposeSpy = vi.spyOn(THREE.Texture.prototype, 'dispose');

      const host = document.createElement('div');
      document.body.appendChild(host);
      const viewer = new Viewer(host);

      // 1. ArrowHelper disposal in setGhost()
      viewer.setGhost({ min: [0, 0, 0], size: [1, 1, 1], direction: 0, valid: true });
      expect(arrowDisposeSpy).toHaveBeenCalledTimes(0);
      viewer.setGhost(null);
      expect(arrowDisposeSpy).toHaveBeenCalledTimes(1);

      // 2. Stale blob: texture pruning in setGrid()
      const grid = createGrid([0, 0, 0], [2, 2, 2]);
      grid.palette.push('hull_block');
      grid.data[0] = 1;

      const looksA = new Map<string, BlockLook>([
        ['hull_block', { color: [200, 200, 200], faces: { all: 'blob:http://127.0.0.1:5173/tex-old' }, transparent: false, size: [1, 1, 1] }],
      ]);
      viewer.setGrid(grid, looksA);
      texDisposeSpy.mockClear();

      const looksB = new Map<string, BlockLook>([
        ['hull_block', { color: [200, 200, 200], faces: { all: 'blob:http://127.0.0.1:5173/tex-new' }, transparent: false, size: [1, 1, 1] }],
      ]);
      viewer.setGrid(grid, looksB);
      expect(texDisposeSpy).toHaveBeenCalledTimes(1);

      // 3. Hidden autoRotate rAF pause & resume via setActive()
      raf.stepFrame(16);
      raf.queue.clear();
      viewer.setAutoRotate(true);
      expect(raf.queue.size).toBeGreaterThan(0);

      const viewerLifecycle = viewer as unknown as {
        setActive?: (visible: boolean) => void;
        dispose?: () => void;
      };
      expect(typeof viewerLifecycle.setActive).toBe('function');
      viewerLifecycle.setActive!(false);
      raf.stepFrame(32);
      expect(raf.queue.size).toBe(0);

      viewerLifecycle.setActive!(true);
      expect(raf.queue.size).toBeGreaterThan(0);

      // 4. Full viewer.dispose()
      expect(typeof viewerLifecycle.dispose).toBe('function');
      texDisposeSpy.mockClear();
      viewerLifecycle.dispose!();
      expect(texDisposeSpy).toHaveBeenCalledTimes(1);
      expect(raf.queue.size).toBe(0);
    } finally {
      raf.restore();
    }
  });
});
