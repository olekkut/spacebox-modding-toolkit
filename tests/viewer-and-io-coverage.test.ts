// Deep behavioral & branch coverage suite for Three.js voxel Viewer, Workspace I/O,
// Command Palette, DockManager hybrid resize/snap/presets, and Progress Bars.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { encode as encodePng } from 'fast-png';
import { MockElement, installMockDom } from './helpers/mock-dom';
import { cellIndex, createGrid, encodeOrient } from '../src/core/grid';
import { ProgressManager } from '../src/core/async-progress';
import { Viewer, type BlockLook, type Hit } from '../src/viewer/viewer';
import { StudioStore } from '../src/ui/studio-store';
import type { ReadableDirectoryHandle } from '../src/ui/store/store-types-and-autosave';
import {
  deleteRawFileOnHost,
  exportZipAsyncOnHost,
  exportZipOnHost,
  findSoundBytesOnHost,
  getAvailableResourceSoundsOnHost,
  getFileBytesOnHost,
  getInstallResourceBytesOnHost,
  getItemEmissionBytesOnHost,
  getItemSpriteBytesOnHost,
  getWorkspaceFileEntriesOnHost,
  hydrateInstallResourcesOnHost,
  linkInstallResourcesFolderOnHost,
  listInstallResourcesOnHost,
  loadMobAssetFilesOnHost,
  openFromFileListOnHost,
  openFromFileSourceOnHost,
  openWithDirectoryPickerOnHost,
  playSoundKeyOnHost,
  removePackOverrideOnHost,
  saveToDirectoryOnHost,
  setPackOverrideOnHost,
  setRawFileOnHost,
  setSoundFileOnHost,
  type WorkspaceIoHost,
} from '../src/ui/store/workspace-io';
import {
  attachCommandPalette,
  searchCommands,
  type PaletteCommand,
} from '../src/ui/components/command-palette';
import {
  DockManager,
  resizeFloatRect,
  type ResizeDir,
} from '../src/ui/components/dock-manager';
import {
  mountGlobalProgressBar,
  mountInlineProgress,
  uiFrameScheduler,
  uiFrameYield,
} from '../src/ui/components/progress-bar';

vi.mock('three', async () => {
  const actual = await vi.importActual<typeof import('three')>('three');

  class FakeWebGLRenderer {
    domElement: HTMLCanvasElement;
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
      (el as unknown as { toBlob: (cb: (b: Blob | null) => void) => void }).toBlob = (cb) => {
        cb(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
      };
      this.domElement = el;
    }
    setPixelRatio(): void {}
    setSize(): void {}
    render(): void {}
    dispose(): void {}
    forceContextLoss(): void {}
  }

  class FakeTextureLoader {
    load(url: string, onLoad?: (tex: import('three').Texture) => void): import('three').Texture {
      const tex = new actual.Texture();
      tex.name = url;
      const fakeImg = { width: 4, height: 4 };
      tex.image = fakeImg;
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
    mouseButtons: Record<string, unknown> = {};
    private listeners = new Map<string, Set<() => void>>();
    update(): void {}
    dispose(): void {}
    addEventListener(type: string, fn: () => void): void {
      let s = this.listeners.get(type);
      if (!s) {
        s = new Set();
        this.listeners.set(type, s);
      }
      s.add(fn);
    }
    removeEventListener(type: string, fn: () => void): void {
      this.listeners.get(type)?.delete(fn);
    }
  }
  return { OrbitControls: FakeOrbitControls };
});

function patchMockDomPrototypes(): void {
  const proto = MockElement.prototype as unknown as Record<string, unknown>;
  if (!proto.focus) {
    proto.focus = function (this: MockElement) {
      this.dispatchEvent({ type: 'focus' });
    };
  }
  if (!proto.blur) {
    proto.blur = function (this: MockElement) {
      this.dispatchEvent({ type: 'blur' });
    };
  }
  if (!proto.select) proto.select = function () {};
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
      if (name === 'id') return this.id || null;
      if (name === 'class') return this.className || null;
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

  const origGetContext = MockElement.prototype.getContext;
  MockElement.prototype.getContext = function (this: MockElement, kind: string) {
    const base = origGetContext.call(this, kind) as Record<string, unknown>;
    if (!base.getImageData) {
      base.getImageData = (_x: number, _y: number, w: number, h: number) => {
        const data = new Uint8ClampedArray(Math.max(4, w * h * 4));
        data.fill(255);
        return { width: w, height: h, data };
      };
    }
    return base;
  };
}

interface FakeDirTree {
  [k: string]: Uint8Array | FakeDirTree;
}

type FakeWritableDir = ReadableDirectoryHandle & {
  written: Map<string, Uint8Array>;
  getDirectoryHandle(sub: string, opts?: { create?: boolean }): Promise<FakeWritableDir>;
  getFileHandle(
    file: string,
    opts?: { create?: boolean },
  ): Promise<{
    createWritable(): Promise<{
      write(data: Uint8Array | Blob | string): Promise<void>;
      close(): Promise<void>;
    }>;
  }>;
};

function makeFakeReadableDir(name: string, tree: FakeDirTree): FakeWritableDir {
  const written = new Map<string, Uint8Array>();

  const buildNode = (nodeName: string, entriesObj: FakeDirTree, prefix = ''): FakeWritableDir => ({
    name: nodeName,
    written,
    async *entries(): AsyncIterableIterator<
      [string, ReadableDirectoryHandle | { kind: 'file'; getFile(): Promise<File> }]
    > {
      for (const [k, v] of Object.entries(entriesObj)) {
        if (v instanceof Uint8Array) {
          yield [
            k,
            {
              kind: 'file',
              getFile: async () => new File([v as BlobPart], k),
            },
          ];
        } else {
          yield [k, buildNode(k, v, prefix ? `${prefix}/${k}` : k)];
        }
      }
    },
    async getDirectoryHandle(sub: string) {
      const child = entriesObj[sub];
      const nextObj: FakeDirTree =
        child && !(child instanceof Uint8Array) ? child : ((entriesObj[sub] = {}) as FakeDirTree);
      return buildNode(sub, nextObj, prefix ? `${prefix}/${sub}` : sub);
    },
    async getFileHandle(file: string) {
      const fullKey = prefix ? `${prefix}/${file}` : file;
      return {
        async createWritable() {
          const chunks: Uint8Array[] = [];
          return {
            async write(data: Uint8Array | Blob | string) {
              if (data instanceof Uint8Array) chunks.push(data);
              else if (typeof data === 'string') chunks.push(new TextEncoder().encode(data));
              else chunks.push(new Uint8Array(await data.arrayBuffer()));
            },
            async close() {
              const total = chunks.reduce((s, c) => s + c.byteLength, 0);
              const merged = new Uint8Array(total);
              let off = 0;
              for (const c of chunks) {
                merged.set(c, off);
                off += c.byteLength;
              }
              written.set(fullKey, merged);
            },
          };
        },
      };
    },
  });

  return buildNode(name, tree);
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

describe('Viewer, Workspace I/O, Command Palette, DockManager, and Progress Bar coverage', () => {
  let cleanupDom: () => void;
  let queuedRafs: Array<() => void>;

  beforeEach(() => {
    patchMockDomPrototypes();
    cleanupDom = installMockDom();
    queuedRafs = [];

    const g = globalThis as Record<string, unknown>;
    let rafId = 1;
    g.requestAnimationFrame = vi.fn((cb: () => void) => {
      queuedRafs.push(cb);
      return rafId++;
    });
    g.cancelAnimationFrame = vi.fn();
    g.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    };
    g.PointerEvent = Event;
    g.Image = class FakeImage {
      width = 4;
      height = 4;
      onload: (() => void) | null = null;
      set src(_v: string) {
        this.onload?.();
      }
    };
    if (typeof URL.createObjectURL !== 'function') {
      URL.createObjectURL = () => 'blob:viewer-test';
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:viewer-test');
    }
    if (typeof URL.revokeObjectURL !== 'function') {
      URL.revokeObjectURL = () => {};
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanupDom();
  });

  it('covers Viewer: setGrid (single/multi-block/aero/custom/glass/isolate/blob-pruning), highlight, cropBox, ghost, camera snap/fit, spin, pick/hover, snapshot, and dispose', async () => {
    const containerMock = document.createElement('div');
    containerMock.getBoundingClientRect = () => ({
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
    document.body.appendChild(containerMock);

    const viewer = new Viewer(containerMock);

    // Register a custom block mesh
    viewer.registerModel('custom_wedge', {
      positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
      normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
      uvs: [0, 0, 1, 0, 0, 1],
    });

    // Build voxel grid with single-cell, 2x2x2 multi-block, aeroshape, custom wedge, and glass block
    const grid = createGrid([0, 0, 0], [6, 4, 6]);
    grid.palette.push(
      'mod:hull',
      'mod:thruster_2x2',
      'mod:slope',
      'mod:wedge',
      'mod:glass',
    );
    grid.data[cellIndex(grid, 0, 0, 0)] = 1; // hull
    grid.orient[cellIndex(grid, 0, 0, 0)] = encodeOrient(0, 0);

    grid.data[cellIndex(grid, 2, 0, 0)] = 2; // 2x2x2 thruster
    grid.data[cellIndex(grid, 0, 1, 0)] = 3; // aero_slope
    grid.data[cellIndex(grid, 1, 1, 0)] = 4; // custom_wedge
    grid.data[cellIndex(grid, 0, 0, 2)] = 5; // glass

    const looks = new Map<string, BlockLook>([
      [
        'mod:hull',
        {
          color: [0.6, 0.7, 0.8],
          faces: { all: 'blob:tex-hull', up: 'blob:tex-up', forward: 'blob:tex-fwd' },
          transparent: false,
          size: [1, 1, 1],
        },
      ],
      [
        'mod:thruster_2x2',
        {
          color: [0.8, 0.5, 0.2],
          faces: { all: 'blob:tex-thruster' },
          transparent: false,
          size: [2, 2, 2],
        },
      ],
      [
        'mod:slope',
        {
          color: null,
          faces: {},
          transparent: false,
          size: [1, 1, 1],
          model: 'aero_slope',
        },
      ],
      [
        'mod:wedge',
        {
          color: [0.5, 0.9, 0.5],
          faces: {},
          transparent: false,
          size: [1, 1, 1],
          model: 'custom_wedge',
        },
      ],
      [
        'mod:glass',
        {
          color: [0.7, 0.9, 1.0],
          faces: { all: 'blob:tex-glass' },
          transparent: true,
          size: [1, 1, 1],
        },
      ],
    ]);

    viewer.setGrid(grid, looks, { refit: true });
    expect(viewer.indexOfCell([0, 0, 0])).toBe(cellIndex(grid, 0, 0, 0));
    expect(viewer.indexOfCell([99, 99, 99])).toBe(-1);

    // Isolate mode + blob texture pruning (pass empty looks to prune previous blob URLs)
    const isolateSet = new Set<number>([cellIndex(grid, 0, 0, 0)]);
    viewer.setGrid(grid, new Map(), { visible: isolateSet, refit: false });
    viewer.setGrid(grid, looks, { refit: false });

    // Highlight, CropBox, and Ghost (box + custom 1x1x1 model + clear)
    viewer.setHighlight(isolateSet);
    viewer.setHighlight(new Set());
    viewer.setHighlight(null);

    viewer.setCropBox({ min: [0, 0, 0], size: [4, 3, 4] });
    viewer.setCropBox(null);

    viewer.setGhost({ min: [1, 0, 1], size: [2, 1, 2], direction: 0, valid: true });
    viewer.setGhost({
      min: [0, 2, 0],
      size: [1, 1, 1],
      direction: 2,
      rotation: 1,
      valid: false,
      model: 'custom_wedge',
    });
    viewer.setGhost(null);

    // Camera fit, snap views, auto-rotate, and active toggle
    viewer.fit();
    for (const v of ['front', 'top', 'side', 'iso'] as const) {
      viewer.snap(v);
    }
    viewer.setAutoRotate(true);
    while (queuedRafs.length > 0) {
      const fn = queuedRafs.shift()!;
      fn();
      break;
    }
    viewer.setAutoRotate(false);
    viewer.setActive(false);
    viewer.setActive(true);

    // Pointer pick & hover events
    const picks: Array<Hit | null> = [];
    const hovers: Array<Hit | null> = [];
    viewer.onPick = (h) => picks.push(h);
    viewer.onHover = (h) => hovers.push(h);
    viewer.tool = 'place';

    const canvas = containerMock.firstChild!;
    canvas.dispatchEvent(domEv<PointerEvent>('pointerdown', { button: 0, clientX: 400, clientY: 300 }));
    canvas.dispatchEvent(domEv<PointerEvent>('pointerup', { button: 0, clientX: 401, clientY: 301 }));
    expect(picks.length).toBe(1);

    canvas.dispatchEvent(domEv<PointerEvent>('pointermove', { buttons: 0, clientX: 400, clientY: 300 }));
    const pendingHover = queuedRafs.pop();
    pendingHover?.();
    expect(hovers.length).toBeGreaterThanOrEqual(1);

    canvas.dispatchEvent(domEv('pointerleave'));

    // Snapshot & captureClean
    const blob = await viewer.snapshot();
    expect(blob).not.toBeNull();
    viewer.setGrid(createGrid([0, 0, 0], [1, 1, 1]), new Map());

    // Dispose idempotency
    viewer.dispose();
    viewer.dispose();
  });

  it('covers workspace-io: asset/sprite/sound/install lookups, raw & pack overrides, folder/source imports, directory picker, mob assets, and sync/async zip export', async () => {
    const store = new StudioStore();
    store.loadBlankMod('0.1.6');
    const host = store as unknown as WorkspaceIoHost;

    // 1. Raw files, pack overrides, and sound file mutations + lookups
    const rawBytes = new TextEncoder().encode('{"hello":"world"}');
    expect(setRawFileOnHost(host, '/Data\\custom.json', rawBytes)).toBe('Data/custom.json');
    expect(getFileBytesOnHost(host, 'Data/custom.json')).toEqual(rawBytes);

    const entries = getWorkspaceFileEntriesOnHost(host);
    expect(entries.length).toBeGreaterThan(0);

    expect(deleteRawFileOnHost(host, 'Data/custom.json')).toBe(true);
    expect(deleteRawFileOnHost(host, 'Data/nonexistent.json')).toBe(false);

    const png1x1 = encodePng({ width: 1, height: 1, data: new Uint8Array([255, 128, 0, 255]) });
    expect(setPackOverrideOnHost(host, 'Textures/Blocks/ovr.png', png1x1, 'ovr')).toBe(
      'Textures/Blocks/ovr.png',
    );
    expect(removePackOverrideOnHost(host, 'Textures/Blocks/ovr.png', 'ovr')).toBe(true);
    expect(removePackOverrideOnHost(host, 'Textures/Blocks/ovr.png')).toBe(false);

    // Item sprite & emission lookups (Sprite, ID, itemSpriteByItem, picture_ fallback)
    store.entities.itemSprites.set('Pictures/poster_1', png1x1);
    store.entities.emissionTextures.set('laser_rifle', png1x1);
    store.entities.items.set('laser_rifle', { ID: 'laser_rifle', Name: 'Laser Rifle', Sprite: 'laser_rifle' });
    expect(getItemSpriteBytesOnHost(host, 'picture_poster_1')).toEqual(png1x1);
    expect(getItemEmissionBytesOnHost(host, 'laser_rifle')).toEqual(png1x1);
    expect(getItemSpriteBytesOnHost(host, 'missing_item')).toBeUndefined();

    // Sound lookups (soundFiles + installResources Resources/Audio + playSoundKeyOnHost + setSoundFileOnHost)
    const wavBytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]);
    setSoundFileOnHost(host, 'Sounds/drill_loop.wav', wavBytes);
    expect(findSoundBytesOnHost(host, 'drill_loop')?.mime).toBe('audio/wav');

    store.entities.installResources.set('Resources/Audio/UI/click.ogg', new Uint8Array([79, 103, 103, 83]));
    store.workspace.installResources = store.entities.installResources;
    expect(findSoundBytesOnHost(host, 'UI/click.ogg')?.mime).toBe('audio/ogg');
    expect(getInstallResourceBytesOnHost(host, 'Audio/UI/click.ogg')).not.toBeNull();
    expect(listInstallResourcesOnHost(host, 'Resources/Audio/')).toContain('Resources/Audio/UI/click.ogg');
    expect(getAvailableResourceSoundsOnHost(host)).toContain('UI/click.ogg');

    // Mock Audio for playSoundKeyOnHost
    const g = globalThis as Record<string, unknown>;
    g.Audio = class FakeAudio {
      volume = 1;
      src: string;
      constructor(src: string) {
        this.src = src;
      }
      pause(): void {}
      async play(): Promise<void> {}
    };
    expect(await playSoundKeyOnHost(host, 'drill_loop', 0.5)).toBe(true);
    // Overwrite sound file to exercise stale sfxUrls revocation branch
    setSoundFileOnHost(host, 'Sounds/drill_loop.wav', wavBytes);

    // 2. loadMobAssetFilesOnHost (.obj + .png + empty)
    expect(await loadMobAssetFilesOnHost(host, [])).toBe('No files selected.');
    const mobObjFile = new File(['v 0 0 0\nf 1 1 1\n'], 'spider_drone.obj', { type: 'text/plain' });
    const mobPngFile = new File([png1x1 as BlobPart], 'spider_drone.png', { type: 'image/png' });
    const mobMsg = await loadMobAssetFilesOnHost(host, [mobObjFile, mobPngFile], {
      Id: 'spider_drone',
      Name: 'Spider Drone',
      Behaviour: 'passive',
      Model: 'Resources/Models/Mobs/spider_drone.obj',
      Texture: 'Resources/Textures/Mobs/spider_drone.png',
      Health: 50,
    });
    expect(mobMsg).toContain('Loaded 2 mob asset file(s)');

    // 3. openFromFileListOnHost & openFromFileSourceOnHost (with mocked fetch disabling dev-server fallback)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('not found', { status: 404, headers: { 'content-type': 'text/html' } })),
    );

    const modCfg = new TextEncoder().encode(
      JSON.stringify({ Id: 'test_pack', Name: 'Test Pack', Author: 'Tester', Version: '1.0.0' }),
    );
    const cfgFile = new File([modCfg], 'config.json', { type: 'application/json' });
    Object.defineProperty(cfgFile, 'webkitRelativePath', { value: 'TestPack/config.json' });
    const fakeFileList = Object.assign([cfgFile], {
      item: (i: number) => [cfgFile][i] ?? null,
    }) as unknown as FileList;
    const listMsg = await openFromFileListOnHost(host, fakeFileList);
    expect(listMsg).toContain('Opened "Test Pack"');

    const srcWs = await openFromFileSourceOnHost(host, {
      list: () => ['FolderRoot/config.json'],
      read: () => modCfg,
    });
    expect(srcWs.modId).toBe('test_pack');

    await hydrateInstallResourcesOnHost(host);

    // 4. Directory picker flows: openWithDirectoryPickerOnHost, saveToDirectoryOnHost, linkInstallResourcesFolderOnHost
    const winObj = window as unknown as {
      showDirectoryPicker?: (opts?: { mode?: string }) => Promise<ReadableDirectoryHandle>;
    };
    delete winObj.showDirectoryPicker;
    await expect(openWithDirectoryPickerOnHost(host)).rejects.toThrow('DIRECT_PICKER_UNAVAILABLE');

    const fakeModDir = makeFakeReadableDir('DirectModFolder', {
      'config.json': modCfg,
    });
    winObj.showDirectoryPicker = vi.fn(async () => fakeModDir);

    const openedDirMsg = await openWithDirectoryPickerOnHost(host);
    expect(openedDirMsg).toContain('DirectModFolder');

    const savedDirMsg = await saveToDirectoryOnHost(host);
    expect(savedDirMsg).toContain('DirectModFolder');
    expect(fakeModDir.written.size).toBeGreaterThan(0);

    // linkInstallResourcesFolderOnHost via showDirectoryPicker (skips Saves/Mods, ingests Resources/*)
    const fieldHelpBytes = new TextEncoder().encode(
      JSON.stringify({ BlockJSON: { Mass: 'Structural mass in kg.' } }),
    );
    const fakeInstallDir = makeFakeReadableDir('GameRoot', {
      Saves: { 'save1.json': modCfg },
      Resources: {
        Editor: { 'field-help.json': fieldHelpBytes },
        Textures: { UI: { 'hud_icon.png': png1x1 } },
      },
    });
    winObj.showDirectoryPicker = vi.fn(async () => fakeInstallDir);
    const linkedMsg = await linkInstallResourcesFolderOnHost(host);
    expect(linkedMsg).toContain('Linked 2 Spacebox resource file(s)');
    expect(host.fieldHelpLoadedFromInstall).toBe(true);

    // Empty install folder branch
    const emptyInstallDir = makeFakeReadableDir('EmptyRoot', {
      Saves: { 'ignored.json': modCfg },
    });
    winObj.showDirectoryPicker = vi.fn(async () => emptyInstallDir);
    const emptyMsg = await linkInstallResourcesFolderOnHost(host);
    expect(emptyMsg).toContain('No Spacebox Resources files');

    // 5. Sync & async ZIP exports
    const syncExportMsg = exportZipOnHost(host);
    expect(syncExportMsg).toContain('Exported');

    const asyncZipBytes = await exportZipAsyncOnHost(host, { download: true });
    expect(asyncZipBytes.byteLength).toBeGreaterThan(20);
  });

  it('covers command-palette: searchCommands ranking/filtering and attachCommandPalette keyboard & mouse UX', () => {
    vi.useFakeTimers();
    try {
      const ran: string[] = [];
      const commands: PaletteCommand[] = [
        { id: 'c1', label: 'Export Mod Pack (.zip)', hint: 'File  Ctrl+Shift+S', keywords: 'archive bundle', run: () => ran.push('c1') },
        { id: 'c2', label: 'Mod Pack Properties', hint: 'Mod IDE', keywords: 'config metadata', run: () => ran.push('c2') },
        { id: 'c3', label: 'Toggle Wireframe [3D]', hint: 'View', keywords: 'mesh edges', run: () => ran.push('c3') },
      ];

      expect(searchCommands(commands, '').length).toBe(3);
      // Prefix ('Export') outranks non-prefix
      expect(searchCommands(commands, ' export ')[0]?.id).toBe('c1');
      // Word boundary ('Pack') + multi-word + regex special chars (`[3D]`)
      expect(searchCommands(commands, 'pack properties').map((c) => c.id)).toEqual(['c2']);
      expect(searchCommands(commands, '[3D]').map((c) => c.id)).toEqual(['c3']);
      expect(searchCommands(commands, 'nonexistent_xyz')).toEqual([]);

      const input = document.createElement('input');
      const results = document.createElement('div');
      document.body.appendChild(input);
      document.body.appendChild(results);

      const handle = attachCommandPalette(input, results, () => commands);
      handle.focus();
      expect(results.classList.contains('open')).toBe(true);

      // Navigate down, up, and press Enter
      input.dispatchEvent(domEv<KeyboardEvent>('keydown', { key: 'ArrowDown' }));
      input.dispatchEvent(domEv<KeyboardEvent>('keydown', { key: 'Enter' }));
      expect(ran).toEqual(['c2']);

      // Empty state + Escape + mousedown selection + blur close
      handle.focus();
      input.value = 'zzz_no_match';
      input.dispatchEvent(domEv('input'));
      expect(results.textContent).toContain('No matching command');

      input.dispatchEvent(domEv<KeyboardEvent>('keydown', { key: 'Escape' }));
      expect(results.classList.contains('open')).toBe(false);

      input.value = 'wireframe';
      input.dispatchEvent(domEv('input'));
      const itemBtn = results.querySelector<HTMLElement>('[data-cmd="0"]')!;
      itemBtn.dispatchEvent(domEv('mousedown'));
      expect(ran).toEqual(['c2', 'c3']);

      handle.focus();
      input.dispatchEvent(domEv('blur'));
      vi.advanceTimersByTime(200);
      expect(results.classList.contains('open')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('covers DockManager 8-direction resize, tab/split/snap/monocle/presets, and global/inline ProgressBars', async () => {
    // 1. resizeFloatRect across all 8 directions
    const allResizeDirs: readonly ResizeDir[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
    const baseRect = { x: 200, y: 150, w: 360, h: 280 };
    for (const dir of allResizeDirs) {
      const next = resizeFloatRect(baseRect, dir, 40, -30, 1280, 800);
      expect(next.w).toBeGreaterThanOrEqual(220);
      expect(next.h).toBeGreaterThanOrEqual(120);
    }

    // 2. DockManager lifecycle: register, tab, split, float, resizeFloat, maximize, snap, monocle, presets, reset
    const stage = document.createElement('div');
    const leftZone = document.createElement('div');
    const rightZone = document.createElement('div');
    const bottomZone = document.createElement('div');
    stage.appendChild(leftZone);
    stage.appendChild(rightZone);
    stage.appendChild(bottomZone);
    document.body.appendChild(stage);

    const makeBox = (id: string) => {
      const b = document.createElement('div');
      b.id = id;
      b.className = 'box';
      b.textContent = id;
      return b;
    };
    const p1 = makeBox('b1');
    const p2 = makeBox('b2');
    const p3 = makeBox('b3');
    leftZone.appendChild(p1);
    rightZone.appendChild(p2);
    rightZone.appendChild(p3);

    const dm = new DockManager(
      stage,
      'coverage-ws',
      {
        left: leftZone,
        right: rightZone,
        bottom: bottomZone,
      },
      { columns: { left: leftZone, right: rightZone } },
    );
    dm.register('p1', 'Blocks', [p1]);
    dm.register('p2', 'Inspector', [p2]);
    dm.register('p3', 'Outliner', [p3]);
    dm.tab('p3', 'p2');

    dm.setActivePanel('p1');
    expect(dm.activePanelId).toBe('p1');

    // Float, moveFloat, resizeFloat, maximize/restore, dockHome
    dm.float('p1', { x: 100, y: 90, w: 320, h: 260 });
    expect(dm.isFloating('p1')).toBe(true);
    dm.moveFloat('p1', 140, 110);
    dm.resizeFloat('p1', 'se', 50, 40);
    dm.resizeActiveStep(0.05);
    dm.toggleMaximizeFloat('p1');
    dm.toggleMaximizeFloat('p1');
    dm.resetPositionAndSize('p1');

    // Snap targets (quarters, halves, zones, monocle)
    dm.snapPanel('p1', 'quarter-br');
    expect(dm.isFloating('p1')).toBe(true);
    dm.snapPanel('p1', 'half-left');
    dm.snapPanel('p1', 'zone-bottom');
    expect(dm.isFloating('p1')).toBe(false);

    // Split horizontal & vertical, toggleSplitDirection, resizeActiveStep on docked row
    dm.split('p3', 'horizontal');
    dm.setActivePanel('p2');
    dm.resizeActiveStep(0.05);
    dm.toggleSplitDirection('p2');

    // Collapse, close/dockHome, monocle toggle, presets, captureAsPreset, resetLayout, destroy
    dm.toggleCollapsed('p1');
    dm.toggleCollapsed('p1');
    dm.close('p3');
    expect(dm.panel('p3')?.classList.contains('dock-closed')).toBe(true);
    dm.dockHome('p3');
    expect(dm.panel('p3')?.classList.contains('dock-closed')).toBe(false);

    dm.toggleMonocle('p1');
    expect(dm.isMonocle('p1')).toBe(true);
    dm.toggleMonocle('p1');
    expect(dm.isMonocle()).toBe(false);

    expect(dm.applyLayoutPreset('wide-3d')).toBe(true);
    expect(dm.applyLayoutPreset('dual-inspector')).toBe(true);
    expect(dm.applyLayoutPreset('tiling-focus')).toBe(true);
    const customPreset = dm.captureAsPreset('Coverage Custom Layout');
    expect(dm.applyLayoutPreset(customPreset)).toBe(true);
    expect(dm.applyLayoutPreset('nonexistent-preset-id')).toBe(false);

    dm.resetLayout();
    dm.destroy();

    // 3. mountGlobalProgressBar & mountInlineProgress + cancel buttons + uiFrameYield
    const mgr = new ProgressManager();
    const appShell = document.createElement('div');
    const footer = document.createElement('footer');
    const statePill = document.createElement('span');
    statePill.id = 'app-state-pill';
    footer.appendChild(statePill);
    const wsStage = document.createElement('div');
    wsStage.id = 'ws-stage';
    const inlineHost = document.createElement('div');
    inlineHost.id = 'view';
    wsStage.appendChild(inlineHost);
    appShell.appendChild(wsStage);
    appShell.appendChild(footer);
    document.body.appendChild(appShell);

    const unsubGlobal = mountGlobalProgressBar(appShell, mgr);
    const unsubInline = mountInlineProgress(inlineHost, 'view', mgr);

    const t1 = mgr.beginTask({
      id: 'cov-task-1',
      label: 'Building Atlas',
      step: 'Tile 4/16',
      progress: 25,
      scope: 'viewport',
      targetId: 'view',
      cancellable: true,
    });
    const t2 = mgr.beginTask({
      id: 'cov-task-2',
      label: 'Streaming Pack',
      progress: null,
      scope: 'global',
    });

    const pctNode = appShell.querySelector('#app-progress-pct');
    expect(pctNode?.textContent).toBe('25%');

    // Click inline cancel button -> cancels t1
    const inlineCancel = inlineHost.querySelector('.dcc-inline-progress-cancel');
    inlineCancel?.dispatchEvent(domEv('click'));
    expect(t1.isCancelled()).toBe(true);
    t1.finish();

    // Now only indeterminate t2 remains -> global bar enters indeterminate state
    expect(pctNode?.textContent).toBe('');
    t2.finish();

    // Test global cancel button as well
    const t3 = mgr.beginTask({
      id: 'cov-task-3',
      label: 'Exporting ZIP',
      progress: 60,
      scope: 'global',
      cancellable: true,
    });
    const globalCancel = appShell.querySelector('#app-progress-cancel');
    globalCancel?.dispatchEvent(domEv('click'));
    expect(t3.isCancelled()).toBe(true);
    t3.finish();

    let scheduled = false;
    uiFrameScheduler(() => {
      scheduled = true;
    });
    while (queuedRafs.length > 0) queuedRafs.shift()!();
    expect(scheduled).toBe(true);
    await uiFrameYield();

    unsubInline();
    unsubGlobal();
  });
});
