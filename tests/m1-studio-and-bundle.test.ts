import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { zipSync, unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMockDom, MockElement } from './helpers/mock-dom';

type ListenerFn = (...args: unknown[]) => void;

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
      this.domElement =
        opts?.canvas ?? (globalThis.document.createElement('canvas') as unknown as HTMLElement);
    }
  }

  return {
    ...actual,
    WebGLRenderer: FakeWebGLRenderer,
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
    listeners = new Map<string, Set<ListenerFn>>();
    target = {
      x: 0,
      y: 0,
      z: 0,
      set(x: number, y: number, z: number) {
        this.x = x;
        this.y = y;
        this.z = z;
      },
      copy(v: { x: number; y: number; z: number }) {
        this.x = v.x;
        this.y = v.y;
        this.z = v.z;
      },
      clone() {
        return { x: this.x, y: this.y, z: this.z };
      },
    };
    update = vi.fn();
    dispose = vi.fn();
    addEventListener = vi.fn((type: string, fn: ListenerFn) => {
      const set = this.listeners.get(type) ?? new Set<ListenerFn>();
      set.add(fn);
      this.listeners.set(type, set);
    });
    removeEventListener = vi.fn((type: string, fn: ListenerFn) => {
      this.listeners.get(type)?.delete(fn);
    });
    emit(type: string, ev?: unknown): void {
      for (const fn of this.listeners.get(type) ?? []) {
        fn(ev);
      }
    }
  },
}));

vi.mock('three/examples/jsm/controls/TransformControls.js', async () => {
  const actualThree = await vi.importActual<typeof import('three')>('three');
  return {
    TransformControls: class FakeTransformControls {
      dragging = false;
      axis: string | null = null;
      enabled = true;
      listeners = new Map<string, Set<ListenerFn>>();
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
      addEventListener = vi.fn((type: string, fn: ListenerFn) => {
        const set = this.listeners.get(type) ?? new Set<ListenerFn>();
        set.add(fn);
        this.listeners.set(type, set);
      });
      removeEventListener = vi.fn((type: string, fn: ListenerFn) => {
        this.listeners.get(type)?.delete(fn);
      });
      emit(type: string, ev?: unknown): void {
        for (const fn of this.listeners.get(type) ?? []) {
          fn(ev);
        }
      }
    },
  };
});

import { ProgressManager, globalProgress } from '../src/core/async-progress';
import { AUTOSAVE_DELAY_MS, AUTOSAVE_MIN_INTERVAL_MS } from '../src/core/autosave';
import { createPresetProject, paintPixel } from '../src/core/model-studio';
import { DEFAULT_WIKI_ADDON_PREFS, cloneWikiAddonPrefs } from '../src/core/wiki-prefs';
import { DEFAULT_GRAPHICS_PREFS } from '../src/ui/components/graphics-prefs';
import { DEFAULT_NAV_PREFS } from '../src/ui/components/nav-bar';
import { PreferencesDialog, type PrefsValues } from '../src/ui/components/preferences-dialog';
import {
  mountGlobalProgressBar,
  mountInlineProgress,
  uiFrameYield,
} from '../src/ui/components/progress-bar';
import { preserveRender } from '../src/ui/components/render-preserve';
import { DEFAULT_RIBBON_PREFS } from '../src/ui/components/ribbon';
import { exportWikiPackZipAsync, sanitizeExternalHttpUrl } from '../src/ui/components/wiki-modal';
import { ModelStudioPanel } from '../src/ui/studio-panel';
import { StudioStore } from '../src/ui/studio-store';

function patchMockElement(): void {
  const proto = MockElement.prototype as unknown as {
    _ctx2dPatched?: boolean;
    _cached2d?: Record<string, unknown>;
    getContext?: (kind: string) => Record<string, unknown> | null;
  };
  if (!proto._ctx2dPatched && typeof proto.getContext === 'function') {
    const origGetContext = proto.getContext;
    proto.getContext = function (
      this: MockElement & { _cached2d?: Record<string, unknown> },
      kind: string,
    ): Record<string, unknown> | null {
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

function defaultPrefsValues(): PrefsValues {
  return {
    ribbon: { ...DEFAULT_RIBBON_PREFS, hiddenGroups: [], hiddenButtons: [], hiddenTabs: [] },
    nav: { ...DEFAULT_NAV_PREFS, slots: DEFAULT_NAV_PREFS.slots.slice() },
    graphics: { ...DEFAULT_GRAPHICS_PREFS },
    uiScale: 1,
    autosave: true,
    showStart: true,
    startupScreen: 'hub',
    sync: true,
    studioKeymap: 'default',
    wikiAddon: cloneWikiAddonPrefs(DEFAULT_WIKI_ADDON_PREFS),
  };
}

describe('Milestone 1: Progress UX, Studio Idle Rendering, Store Resources, Autosave Throttling & Bundle Hygiene', () => {
  let cleanupDom: () => void;

  beforeEach(() => {
    patchMockElement();
    cleanupDom = installMockDom();
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
      setItem: (k: string, v: string) => {
        mem.set(k, String(v));
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
      clear: () => {
        mem.clear();
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    cleanupDom();
  });

  it('1. PreferencesDialog escapes single quotes via shared escapeHtml, deduplicates keydown listeners on repeated open(), and cleans up on destroy()', () => {
    const activeKeyHandlers = new Set<EventListenerOrEventListenerObject>();
    vi.spyOn(window, 'addEventListener').mockImplementation(
      (type: string, fn: EventListenerOrEventListenerObject) => {
        if (type === 'keydown') activeKeyHandlers.add(fn);
      },
    );
    vi.spyOn(window, 'removeEventListener').mockImplementation(
      (type: string, fn: EventListenerOrEventListenerObject) => {
        if (type === 'keydown') activeKeyHandlers.delete(fn);
      },
    );

    const root = document.createElement('div');
    document.body.appendChild(root);

    const hostile = `olekkut's "quoted" <img src=x onerror=alert('xss')>`;
    const prefs = defaultPrefsValues();
    prefs.wikiAddon = {
      ...cloneWikiAddonPrefs(DEFAULT_WIKI_ADDON_PREFS),
      enabled: true,
      activePresetId: 'custom_1',
      customPresets: [
        {
          id: 'custom_1',
          name: hostile,
          baseUrl: `https://example.com/'><script>alert(1)</script>`,
          blockTemplate: hostile,
          itemTemplate: 'ItemInfobox',
          mobTemplate: 'MobInfobox',
          blockCategory: 'Blocks',
          itemCategory: 'Items',
          mobCategory: 'Mobs',
          imageSyntax: 'plain',
          includeSpecs: true,
          includeObtaining: true,
          includeUsage: true,
          includeMobDrops: true,
          includeRecipeInInfobox: true,
        },
      ],
    };

    const dlg = new PreferencesDialog(root, {
      get: () => prefs,
      apply: () => {},
      shortcuts: () => [[`Ctrl+'`, hostile]],
      onResetLayout: () => {},
    });

    // Open twice without close(): must never leak duplicate window keydown listeners
    dlg.open('addons');
    dlg.open('addons');
    expect(activeKeyHandlers.size).toBe(1);

    // Verify no <script> or <img> elements were injected via unescaped quotes/tags
    expect(root.querySelectorAll('script').length).toBe(0);
    expect(root.querySelectorAll('img').length).toBe(0);
    const nameInput = root.querySelector('[data-pf-wp-field="name"]') as HTMLInputElement | null;
    expect(nameInput).not.toBeNull();
    expect(nameInput!.value).toContain('&#39;');

    // Verify shortcuts page also escapes single quotes cleanly
    dlg.open('shortcuts');
    expect(activeKeyHandlers.size).toBe(1);
    expect(root.querySelectorAll('script').length).toBe(0);
    expect(root.querySelectorAll('img').length).toBe(0);

    // Verify preferences-dialog.ts source no longer defines local `const esc =`
    const src = readFileSync(
      join(process.cwd(), 'src/ui/components/preferences-dialog.ts'),
      'utf8',
    );
    expect(src).toContain("import { escapeHtml } from '../../core/syntax-highlight'");
    expect(src).not.toMatch(/\bconst\s+esc\s*=/);

    dlg.destroy();
    expect(dlg.isOpen).toBe(false);
    expect(activeKeyHandlers.size).toBe(0);
  });

  it('2. preserveRender is idempotent across repeated calls and render-preserve.ts stays free of Three.js and wiki-modal imports', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    let innerCalls = 0;
    const panel = {
      render(): string {
        innerCalls++;
        container.innerHTML = '<input id="keep-focus" type="text" value="abc" />';
        return 'rendered';
      },
    };

    preserveRender(panel, container);
    const wrappedOnce = panel.render;
    preserveRender(panel, container);
    preserveRender(panel, container);
    expect(panel.render).toBe(wrappedOnce);

    expect(panel.render()).toBe('rendered');
    expect(innerCalls).toBe(1);

    container.dataset.hubHidden = '1';
    expect(panel.render()).toBeUndefined();
    expect(innerCalls).toBe(1);

    const rpSource = readFileSync(
      join(process.cwd(), 'src/ui/components/render-preserve.ts'),
      'utf8',
    );
    expect(rpSource).not.toMatch(/from\s+['"]three/);
    expect(rpSource).not.toMatch(/wiki-modal/);
  });

  it('3. mountGlobalProgressBar, mountInlineProgress, and uiFrameYield animate deterministically and clean up cleanly', async () => {
    const manager = new ProgressManager();
    const appRoot = document.createElement('div');
    appRoot.id = 'app';
    appRoot.innerHTML = `
      <div id="ws-stage"></div>
      <footer><div class="foot-l"><span id="app-state-pill">Ready</span></div></footer>
    `;
    document.body.appendChild(appRoot);

    const unsubGlobal = mountGlobalProgressBar(appRoot, manager);
    const wrap = appRoot.querySelector('#app-progress-wrap') as HTMLElement | null;
    const topTrack = appRoot.querySelector('#app-top-progress') as HTMLElement | null;
    expect(wrap).not.toBeNull();
    expect(topTrack).not.toBeNull();
    expect(wrap!.hidden).toBe(true);
    expect(topTrack!.hidden).toBe(true);

    const vpContainer = document.createElement('div');
    vpContainer.id = 'st-vp-wrap';
    appRoot.querySelector('#ws-stage')!.appendChild(vpContainer);
    const unsubInline = mountInlineProgress(vpContainer, 'st-vp-wrap', manager);
    expect(vpContainer.querySelector('.dcc-inline-progress')).toBeNull();

    // Begin cancellable determinate task targeting st-vp-wrap
    const reporter = manager.beginTask({
      id: 'import-obj',
      label: 'Importing hull.obj',
      step: 'Parsing faces',
      progress: 42,
      scope: 'viewport',
      targetId: 'st-vp-wrap',
      cancellable: true,
    });

    expect(wrap!.hidden).toBe(false);
    expect(topTrack!.hidden).toBe(false);
    expect(appRoot.querySelector<HTMLElement>('#app-progress-fill')?.style.width).toBe('42%');
    expect(appRoot.querySelector<HTMLElement>('#app-top-progress-fill')?.style.width).toBe('42%');
    expect(appRoot.querySelector('#app-progress-pct')?.textContent).toBe('42%');
    expect(appRoot.querySelector('#app-progress-label')?.textContent).toContain('Importing hull.obj');

    const inlineBanner = vpContainer.querySelector('.dcc-inline-progress') as HTMLElement | null;
    expect(inlineBanner).not.toBeNull();
    expect(inlineBanner!.querySelector('.dcc-inline-progress-pct')?.textContent).toBe('42%');

    // Simulate panel innerHTML wipe mid-task: next progress update re-attaches banner cleanly
    vpContainer.innerHTML = '<div class="panel-rebuilt"></div>';
    expect(vpContainer.querySelector('.dcc-inline-progress')).toBeNull();
    reporter.update(null, 'Finalizing');
    expect(appRoot.querySelector('#app-progress-bar')?.classList.contains('indeterminate')).toBe(true);
    expect(vpContainer.querySelector('.dcc-inline-progress')).not.toBeNull();

    // Clicking global cancel button cancels the active task via ProgressManager
    const cancelBtn = appRoot.querySelector('#app-progress-cancel') as HTMLButtonElement | null;
    expect(cancelBtn).not.toBeNull();
    expect(cancelBtn!.hidden).toBe(false);
    cancelBtn!.click();
    expect(reporter.isCancelled()).toBe(true);

    reporter.finish();
    expect(wrap!.hidden).toBe(true);
    expect(topTrack!.hidden).toBe(true);
    expect(vpContainer.querySelector('.dcc-inline-progress')).toBeNull();

    unsubInline();
    unsubGlobal();

    // uiFrameYield resolves even when MockElement's requestAnimationFrame does not invoke its callback
    await uiFrameYield();
  });

  it('4. ModelStudioPanel performs ZERO WebGL draw calls on idle frames, redraws on orbit/gizmo/paint, coalesces hover raycasting, caches 2D pixel blits, and cleans up on destroy()', () => {
    const raf = installControlledRaf();
    try {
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
      expect(raf.queue.size).toBe(1);

      const internals = panel as unknown as {
        ctx: {
          renderer: { render: ReturnType<typeof vi.fn>; domElement: HTMLElement };
          orbit: {
            emit: (t: string) => void;
            removeEventListener: ReturnType<typeof vi.fn>;
          };
          transform: {
            emit: (t: string) => void;
            removeEventListener: ReturnType<typeof vi.fn>;
          };
          raycaster: { intersectObject: (...args: unknown[]) => unknown[] };
          pxBufferCanvas: HTMLCanvasElement;
        };
      };

      const renderSpy = internals.ctx.renderer.render;
      renderSpy.mockClear();

      // 5 consecutive idle rAF ticks: heartbeat stays queued (size === 1) with ZERO WebGL draw calls!
      for (let i = 1; i <= 5; i++) {
        raf.stepFrame(i * 16);
        expect(raf.queue.size).toBe(1);
      }
      expect(renderSpy).toHaveBeenCalledTimes(0);

      // Orbit 'change' event triggers exactly 1 render on next tick, then returns to 0 on idle
      internals.ctx.orbit.emit('change');
      raf.stepFrame(100);
      expect(renderSpy).toHaveBeenCalledTimes(1);
      raf.stepFrame(116);
      expect(renderSpy).toHaveBeenCalledTimes(1);

      // Transform 'change' event triggers 1 render on next tick
      internals.ctx.transform.emit('change');
      raf.stepFrame(132);
      expect(renderSpy).toHaveBeenCalledTimes(2);

      // Coalesced pointermove hover raycasting: 6 rapid moves in 1 frame execute only 1 raycast
      const raySpy = vi
        .spyOn(internals.ctx.raycaster, 'intersectObject')
        .mockReturnValue([]);
      const glCanvas = internals.ctx.renderer.domElement;
      for (let i = 0; i < 6; i++) {
        glCanvas.dispatchEvent({
          type: 'pointermove',
          buttons: 0,
          clientX: 20 + i * 5,
          clientY: 30 + i * 3,
        } as unknown as Event);
      }
      expect(raySpy).toHaveBeenCalledTimes(0);
      raf.stepFrame(148);
      expect(raySpy).toHaveBeenCalledTimes(1);

      // 2D canvas blit cache: hovering across pixels without modifying RGBA skips putImageData
      panel.enterPaintMode('on');
      const bctx = internals.ctx.pxBufferCanvas.getContext('2d')!;
      const putImageSpy = vi.spyOn(bctx, 'putImageData');
      putImageSpy.mockClear();
      const c2d = root.querySelector('#st-canvas') as HTMLCanvasElement;
      c2d.getBoundingClientRect = () => ({
        left: 0,
        top: 0,
        width: 128,
        height: 128,
        right: 128,
        bottom: 128,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      c2d.dispatchEvent({ type: 'pointermove', buttons: 0, clientX: 12, clientY: 12 } as unknown as Event);
      c2d.dispatchEvent({ type: 'pointermove', buttons: 0, clientX: 48, clientY: 48 } as unknown as Event);
      expect(putImageSpy).toHaveBeenCalledTimes(0);

      // Painting a pixel changes the texture buffer -> putImageData runs once
      paintPixel(store.project.texture, 0, 0, [255, 40, 40, 255], 'on');
      c2d.dispatchEvent({ type: 'pointermove', buttons: 0, clientX: 64, clientY: 64 } as unknown as Event);
      expect(putImageSpy).toHaveBeenCalledTimes(1);

      // Queue a hover rAF and immediately destroy(): must cancel both rAFs, detach listeners, and remove glCanvas
      glCanvas.dispatchEvent({
        type: 'pointermove',
        buttons: 0,
        clientX: 80,
        clientY: 80,
      } as unknown as Event);
      expect(raf.queue.size).toBeGreaterThanOrEqual(2);

      const vpWrap = root.querySelector('#st-vp-wrap')!;
      expect(Array.from(vpWrap.children).includes(glCanvas)).toBe(true);

      panel.destroy();
      expect(raf.queue.size).toBe(0);
      expect(internals.ctx.orbit.removeEventListener).toHaveBeenCalledWith(
        'change',
        expect.any(Function),
      );
      expect(internals.ctx.transform.removeEventListener).toHaveBeenCalledWith(
        'change',
        expect.any(Function),
      );
      expect(Array.from(vpWrap.children).includes(glCanvas)).toBe(false);
    } finally {
      raf.restore();
    }
  });

  it('5. StudioStore tracks fieldHelpLoadedFromInstall across session tabs, exposes installResources & loadOnlineResourcesPack without export leaks, and enforces single-flight autosave throttling', async () => {
    const store = new StudioStore();
    expect(store.fieldHelpLoadedFromInstall).toBe(false);

    // Build a synthetic remote full-pack zip containing config.json, field-help.json, Audio, and Skins
    const fieldHelpJson = JSON.stringify({
      BlockJSON: {
        Mass: 'Official test mass summary',
      },
    });
    const fakePackZip = zipSync({
      'Mods/GameSets/Default/config.json': new TextEncoder().encode(
        JSON.stringify({ ModId: 'default', ModName: 'Default', Extends: 'empty' }),
      ),
      'Resources/Editor/field-help.json': new TextEncoder().encode(fieldHelpJson),
      'Resources/Audio/UI/click.ogg': new Uint8Array([0x4f, 0x67, 0x67, 0x53, 1, 2]),
      'Resources/Audio/flashlight.ogg': new Uint8Array([0x4f, 0x67, 0x67, 0x53, 3, 4]),
      'Resources/Textures/Skins/Astronaut_Blue.jpg': new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
    });

    const manifest = {
      schemaVersion: 1,
      latest: '0.1.5.1',
      versions: [
        {
          version: '0.1.5.1',
          defaultPack: {
            path: 'packs/default-0.1.5.1.zip',
            sha256: 'abc123',
            bytes: fakePackZip.byteLength,
            files: 5,
          },
          fullPack: {
            path: 'packs/full-0.1.5.1.zip',
            sha256: 'def456',
            bytes: fakePackZip.byteLength,
            files: 5,
          },
        },
      ],
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.endsWith('manifest.json')) {
          return new Response(JSON.stringify(manifest), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(fakePackZip as BlobPart, {
          status: 200,
          headers: { 'content-type': 'application/zip' },
        });
      }),
    );

    const count = await store.loadOnlineResourcesPack('full');
    expect(count).toBeGreaterThanOrEqual(2);
    expect(store.fieldHelpLoadedFromInstall).toBe(true);
    expect(store.fieldSchema.get('BlockJSON', 'Mass')?.description).toBe(
      'Official test mass summary',
    );

    // If resourceFiles in core also included Audio/Skins (or stored directly), verify lookup helpers & zero export leak
    store.entities.installResources.set(
      'Resources/Audio/UI/click.ogg',
      new Uint8Array([0x4f, 0x67, 0x67, 0x53, 1, 2]),
    );
    store.entities.installResources.set(
      'Resources/Audio/flashlight.ogg',
      new Uint8Array([0x4f, 0x67, 0x67, 0x53, 3, 4]),
    );
    store.entities.installResources.set(
      'Resources/Textures/Skins/Astronaut_Blue.jpg',
      new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
    );
    store.workspace.installResources = store.entities.installResources;

    expect(store.getInstallResourceBytes('Resources\\Audio\\UI\\click.ogg')).not.toBeNull();
    expect(store.getInstallResourceBytes('Audio/flashlight.ogg')).not.toBeNull();
    expect(store.listInstallResources('Resources/Audio/')).toEqual([
      'Resources/Audio/UI/click.ogg',
      'Resources/Audio/flashlight.ogg',
    ]);
    expect(store.getAvailableResourceSounds()).toEqual(['UI/click.ogg', 'flashlight.ogg']);

    // Verify exported zip NEVER leaks installResources
    const exportedBytes = await store.exportZipAsync({ download: false });
    const exportedEntries = Object.keys(unzipSync(exportedBytes));
    expect(exportedEntries.some((p) => /^resources\//i.test(p))).toBe(false);

    // Session tab switching preserves fieldHelpLoadedFromInstall per tab, resetting to false on blank tab
    const firstTabId = store.activeSessionId;
    const secondTabId = store.createNewSessionTab({ title: 'Blank Mod' });
    expect(secondTabId).not.toBe(firstTabId);
    expect(store.fieldHelpLoadedFromInstall).toBe(false);

    store.switchSessionTab(firstTabId);
    expect(store.fieldHelpLoadedFromInstall).toBe(true);

    // Single-flight autosave lock + AUTOSAVE_MIN_INTERVAL_MS throttling
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    let inFlightCount = 0;
    let maxConcurrentPuts = 0;
    let totalPuts = 0;
    let releaseFirstPut: (() => void) | null = null;

    vi.spyOn(store.autosaves, 'put').mockImplementation(async () => {
      inFlightCount++;
      maxConcurrentPuts = Math.max(maxConcurrentPuts, inFlightCount);
      totalPuts++;
      if (totalPuts === 1) {
        await new Promise<void>((resolve) => {
          releaseFirstPut = resolve;
        });
      }
      inFlightCount--;
    });

    store.scheduleAutosave();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(totalPuts).toBe(1);
    expect(inFlightCount).toBe(1);

    // Rapid edits arrive while first put() is still in-flight: must NOT start a 2nd concurrent put()
    store.scheduleAutosave();
    store.scheduleAutosave();
    void store.autosaveNow();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(maxConcurrentPuts).toBe(1);
    expect(totalPuts).toBe(1);

    // Finish first put -> coalesced follow-up waits for AUTOSAVE_MIN_INTERVAL_MS from first save
    releaseFirstPut!();
    await Promise.resolve();
    await Promise.resolve();
    expect(totalPuts).toBe(1);

    await vi.advanceTimersByTimeAsync(AUTOSAVE_MIN_INTERVAL_MS);
    expect(totalPuts).toBe(2);
    expect(maxConcurrentPuts).toBe(1);
  });

  it('6. exportWikiPackZipAsync reports progress to globalProgress (mh-sec-blocks) and re-exports sanitizeExternalHttpUrl', async () => {
    expect(sanitizeExternalHttpUrl('https://spacebox.miraheze.org/wiki/Main_Page')).toBe(
      'https://spacebox.miraheze.org/wiki/Main_Page',
    );
    expect(sanitizeExternalHttpUrl('javascript:alert(1)')).toBeNull();

    const store = new StudioStore();
    store.workspace.projects = [createPresetProject()];
    const observedSteps: Array<number | null> = [];
    const unsub = globalProgress.subscribe((tasks) => {
      const hit = tasks.find((t) => t.targetId === 'mh-sec-blocks');
      if (hit) observedSteps.push(hit.progress);
    });

    const summary = await exportWikiPackZipAsync(store, {
      includeBlockRenders: false,
      download: false,
    });
    unsub();

    expect(summary).toContain('Exported All-in-One Wiki Pack');
    expect(observedSteps.length).toBeGreaterThan(0);
    expect(globalProgress.activeTasks().length).toBe(0);
  });

  it('7. vite.config.ts uses Rolldown codeSplitting.groups and app-menus-and-palette.ts lazy-loads wiki-modal with chunk recovery', () => {
    const viteCfg = readFileSync(join(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain('rolldownOptions');
    expect(viteCfg).toContain('codeSplitting');
    expect(viteCfg).toContain("'three-core'");
    expect(viteCfg).toContain("'three-controls'");
    expect(viteCfg).toContain("'vendor-codecs'");
    expect(viteCfg).toContain("'schema-core'");
    expect(viteCfg).not.toContain('rollupOptions');
    expect(viteCfg).not.toContain('manualChunks');

    const menusSrc = readFileSync(
      join(process.cwd(), 'src/ui/shell/app-menus-and-palette.ts'),
      'utf8',
    );
    expect(menusSrc).not.toMatch(/import\s+\{[^}]*openWikiModal[^}]*\}\s+from\s+['"]\.\.\/components\/wiki-modal['"]/);
    expect(menusSrc).toContain("import('../components/wiki-modal')");
    expect(menusSrc).toContain('handleDynamicImportFailure');

    const store = new StudioStore();
    let sawResourcesEvent = false;
    store.subscribe((kind) => {
      if (kind === 'resources') sawResourcesEvent = true;
    });
    store.notify('resources');
    expect(sawResourcesEvent).toBe(true);
    expect(store.isDirty()).toBe(false);
  });
});
