import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as THREE from 'three';
import { encode as encodePng } from 'fast-png';
import { installMockDom, MockElement } from './helpers/mock-dom';
import * as previewUtils from '../src/ui/preview/preview-utils';
import { AsteroidPreview, asteroidBlockColor } from '../src/ui/preview/asteroid-preview';
import {
  PlayerPreview,
  skinMimeForPath,
  DEFAULT_ASTRONAUT_MODEL_PARTS,
} from '../src/ui/preview/player-preview';
import { generateAsteroidBlocks } from '../src/core/asteroid-voxels';
import { FieldSchemaRegistry } from '../src/core/field-schema';
import {
  resolveFieldHelp,
  fieldHelpBadgeHtml,
  installFieldTooltips,
} from '../src/ui/components/field-help-tooltip';
import { PluginRegistry, pluginStorageKey, type ToolkitPlugin } from '../src/core/plugins';
import {
  MEDIAWIKI_PLUGIN,
  MEDIAWIKI_PLUGIN_ID,
  wikiPrefsToPluginDraft,
  pluginStateToWikiPrefs,
  bindMediaWikiRegistryBridge,
  reconcileMediaWikiExternalStorage,
} from '../src/ui/plugins/mediawiki-plugin';
import {
  ToolkitPluginHost,
  renderEntityPluginActionsHtml,
  bindEntityPluginActions,
  createPluginRuntimeContext,
} from '../src/ui/plugins/plugin-host';
import * as wikiModal from '../src/ui/components/wiki-modal';
import {
  WIKI_ADDON_STORAGE_KEY,
  DEFAULT_WIKI_ADDON_PREFS,
  saveWikiAddonPrefs,
} from '../src/core/wiki-prefs';
import { StudioStore } from '../src/ui/studio-store';
import { createPresetProject } from '../src/core/model-studio';

function asHtml(el: MockElement): HTMLElement {
  return el as unknown as HTMLElement;
}

interface MockDocShape {
  body: MockElement;
  createElement: (tag: string) => MockElement;
  querySelector: (sel: string) => MockElement | null;
  addEventListener?: (ev: string, fn: (e: unknown) => void) => void;
  removeEventListener?: (ev: string, fn: (e: unknown) => void) => void;
}

function getMockDoc(): MockDocShape {
  return (globalThis as unknown as { document: MockDocShape }).document;
}

function makeSolidPng(r: number, g: number, b: number, size = 4): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }
  return new Uint8Array(encodePng({ width: size, height: size, data, channels: 4, depth: 8 }));
}

function makePartObj(offsetY: number): string {
  const y0 = offsetY.toFixed(2);
  const y1 = (offsetY + 0.5).toFixed(2);
  return [
    `v -0.25 ${y0} -0.25`,
    `v  0.25 ${y0} -0.25`,
    `v  0.25 ${y1} -0.25`,
    `v -0.25 ${y1} -0.25`,
    'vt 0 0',
    'vt 1 0',
    'vt 1 1',
    'vt 0 1',
    'vn 0 0 1',
    'f 1/1/1 2/2/1 3/3/1',
    'f 1/1/1 3/3/1 4/4/1',
  ].join('\n');
}

interface MockRendererBundle {
  renderer: THREE.WebGLRenderer;
  canvas: MockElement;
  renderSpy: ReturnType<typeof vi.fn>;
  setSizeSpy: ReturnType<typeof vi.fn>;
  disposeSpy: ReturnType<typeof vi.fn>;
}

function createMockWebGLRenderer(): MockRendererBundle {
  const doc = getMockDoc();
  doc.addEventListener = () => {};
  doc.removeEventListener = () => {};
  const canvas = doc.createElement('canvas');
  const canvasDom = canvas as unknown as { getRootNode: () => unknown; ownerDocument: unknown };
  canvasDom.getRootNode = () => doc;
  canvasDom.ownerDocument = doc;

  const renderSpy = vi.fn();
  const setSizeSpy = vi.fn();
  const disposeSpy = vi.fn();
  const raw = {
    domElement: canvas,
    localClippingEnabled: false,
    clippingPlanes: [] as THREE.Plane[],
    outputColorSpace: THREE.SRGBColorSpace,
    setSize: setSizeSpy,
    setPixelRatio: vi.fn(),
    render: renderSpy,
    dispose: disposeSpy,
    forceContextLoss: vi.fn(),
  };
  return {
    renderer: raw as unknown as THREE.WebGLRenderer,
    canvas,
    renderSpy,
    setSizeSpy,
    disposeSpy,
  };
}

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('Coverage — 3D Previews (Asteroid & Player), MediaWiki Plugin / Host, and Field Help Tooltips', () => {
  let cleanupDom: () => void;

  beforeEach(() => {
    cleanupDom = installMockDom();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    cleanupDom();
  });

  it('AsteroidPreview & asteroidBlockColor: covers non-WebGL stub AND mocked WebGL instanced mesh, wireframe, cutaway, resize, and dispose', () => {
    // Known & procedural block colors
    expect(asteroidBlockColor('default:light_rock')).toBe(0x8a8378);
    expect(asteroidBlockColor('iron_ore')).toBe(0xb5654a);
    expect(asteroidBlockColor('ice_rock')).toBe(0xa9cfe6);
    expect(asteroidBlockColor('custom_mod:mythril_ore')).toBeGreaterThan(0);
    expect(asteroidBlockColor('glacier_ice_crust')).toBeGreaterThan(0);
    expect(asteroidBlockColor('basalt_crust')).toBeGreaterThan(0);

    // 1. Headless non-WebGL fallback stub
    const stubHost = getMockDoc().createElement('div');
    const stubHost2 = getMockDoc().createElement('div');
    const stubPrev = new AsteroidPreview(asHtml(stubHost), { autoRotate: false });
    expect(stubHost.querySelector('.asteroid-preview-stub')).toBeTruthy();

    stubPrev.setAsteroid(
      {
        Id: 'stub_rock',
        Name: 'Stub Rock',
        MinRadius: 4,
        MaxRadius: 6,
        DensityThreshold: 38,
        NoiseOctaves: 2,
        NoiseScale: 0.1,
        Layers: [{ FillBlockID: 'light_rock', Ratio: 100 }],
      },
      101,
    );
    stubPrev.attachTo(asHtml(stubHost)); // no-op same container
    stubPrev.attachTo(asHtml(stubHost2));
    expect(stubHost2.querySelector('.asteroid-preview-stub')).toBeTruthy();
    stubPrev.destroy();
    expect(stubPrev.isDisposed).toBe(true);
    stubPrev.dispose(); // idempotent second dispose

    // 2. Mocked WebGLRenderer + ResizeObserver + rAF tick
    const rafBox: { fn: (() => void) | null } = { fn: null };
    const resizeBox: { fn: (() => void) | null } = { fn: null };
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      rafBox.fn = cb;
      return 77;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resizeBox.fn = cb;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );

    const mockGl = createMockWebGLRenderer();
    vi.spyOn(previewUtils, 'safeCreateRenderer').mockReturnValue(mockGl.renderer);

    const glHost = getMockDoc().createElement('div');
    const glHost2 = getMockDoc().createElement('div');
    glHost2.clientWidth = 480;
    glHost2.clientHeight = 360;

    const glPrev = new AsteroidPreview(asHtml(glHost), { autoRotate: true });
    expect(glPrev.wireframe).toBe(false);
    expect(glPrev.cutaway).toBe(false);

    // Run 1 animation frame
    expect(rafBox.fn).toBeTypeOf('function');
    // Reset rAF stub before invoking so it doesn't recurse synchronously
    vi.stubGlobal('requestAnimationFrame', () => 78);
    rafBox.fn?.();
    expect(mockGl.renderSpy).toHaveBeenCalled();

    // Build real voxel + InstancedMesh asteroid
    const astCfg = {
      Id: 'iron_rich_asteroid',
      Name: 'Iron Rich Asteroid',
      MinRadius: 4,
      MaxRadius: 6,
      DensityThreshold: 38,
      NoiseOctaves: 2,
      NoiseScale: 0.1,
      Layers: [
        {
          FillBlockID: 'light_rock',
          Ratio: 100,
          Veins: [{ BlockId: 'iron_ore', SpawnChance: 250000, MinVeinSize: 2, MaxVeinSize: 3 }],
        },
      ],
    };
    glPrev.setAsteroid(astCfg, 1337);

    // Toggle wireframe and cutaway on live mesh group
    glPrev.setWireframe(true);
    expect(glPrev.wireframe).toBe(true);
    glPrev.setCutaway(true);
    expect(glPrev.cutaway).toBe(true);
    expect(mockGl.renderer.clippingPlanes.length).toBe(1);

    glPrev.setCutaway(false);
    expect(mockGl.renderer.clippingPlanes.length).toBe(0);
    glPrev.setAutoRotate(false);

    // Rebuild via setSeed (disposes previous mesh group & creates fresh one) and setBlocks
    glPrev.setSeed(2026);
    const prebuilt = generateAsteroidBlocks({ Layers: [{ Block: 'ice_rock', Percent: 100 }] }, 3, 9);
    glPrev.setBlocks(prebuilt);

    // ResizeObserver & attachTo reparenting
    resizeBox.fn?.();
    glPrev.attachTo(asHtml(glHost2));
    expect(mockGl.setSizeSpy).toHaveBeenCalledWith(480, 360);

    glPrev.dispose();
    expect(glPrev.isDisposed).toBe(true);
    expect(mockGl.disposeSpy).toHaveBeenCalled();
  });

  it('PlayerPreview & skinMimeForPath: covers non-WebGL stub AND mocked WebGL multi-part OBJ assembly, PNG DataTexture, JPEG Blob URL skin, and dispose', () => {
    expect(skinMimeForPath('Resources/Textures/Skins/Astronaut_White.jpg')).toBe('image/jpeg');
    expect(skinMimeForPath('Resources/Textures/Skins/Astronaut_Red.JPEG')).toBe('image/jpeg');
    expect(skinMimeForPath('Resources/Textures/Skins/Suit.webp')).toBe('image/webp');
    expect(skinMimeForPath('Resources/Textures/Skins/Suit.png')).toBe('image/png');
    expect(DEFAULT_ASTRONAUT_MODEL_PARTS.length).toBe(3);

    // 1. Headless non-WebGL stub lifecycle
    const stubHost = getMockDoc().createElement('div');
    const stubHost2 = getMockDoc().createElement('div');
    const stubPrev = new PlayerPreview(asHtml(stubHost));
    expect(stubHost.querySelector('.player-preview-stub')).toBeTruthy();
    stubPrev.attachTo(asHtml(stubHost));
    stubPrev.attachTo(asHtml(stubHost2));
    expect(stubHost2.querySelector('.player-preview-stub')).toBeTruthy();
    stubPrev.destroy();
    expect(stubPrev.isDisposed).toBe(true);

    // 2. Mocked WebGLRenderer + OBJ parts + PNG & JPG skin textures
    const rafBox: { fn: (() => void) | null } = { fn: null };
    const resizeBox: { fn: (() => void) | null } = { fn: null };
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      rafBox.fn = cb;
      return 91;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resizeBox.fn = cb;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );

    const revokedUrls: string[] = [];
    vi.stubGlobal('URL', {
      createObjectURL: () => 'blob:synthetic-astronaut-skin',
      revokeObjectURL: (u: string) => {
        revokedUrls.push(u);
      },
    });
    vi.stubGlobal('Image', class {});

    const mockGl = createMockWebGLRenderer();
    vi.spyOn(previewUtils, 'safeCreateRenderer').mockReturnValue(mockGl.renderer);

    const glHost = getMockDoc().createElement('div');
    const glHost2 = getMockDoc().createElement('div');
    glHost2.clientWidth = 360;
    glHost2.clientHeight = 280;

    const prev = new PlayerPreview(asHtml(glHost), { autoRotate: true });
    vi.stubGlobal('requestAnimationFrame', () => 92);
    rafBox.fn?.();
    expect(mockGl.renderSpy).toHaveBeenCalled();

    const pngSkin = makeSolidPng(220, 225, 235);
    prev.setAstronaut(
      [
        { path: DEFAULT_ASTRONAUT_MODEL_PARTS[0], objText: makePartObj(0.0) },
        { path: DEFAULT_ASTRONAUT_MODEL_PARTS[1], objText: makePartObj(0.6) },
        { path: 'empty.obj', objText: '   ' },
        { path: 'no_faces.obj', objText: '# comment only\n' },
      ],
      { path: 'Resources/Textures/Skins/Astronaut_White.png', bytes: pngSkin },
    );
    expect(prev.loadedPartCount).toBe(2);
    expect(prev.activeSkinPath).toBe('Resources/Textures/Skins/Astronaut_White.png');

    // Switch to JPEG skin (uses Blob URL + TextureLoader path)
    let capturedOnLoad: ((tex: THREE.Texture) => void) | undefined;
    vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation((_url, onLoad) => {
      capturedOnLoad = onLoad as ((tex: THREE.Texture) => void) | undefined;
      return new THREE.Texture();
    });
    prev.setSkin({
      path: 'Resources/Textures/Skins/Astronaut_Gold.jpg',
      bytes: new Uint8Array([255, 216, 255, 224]),
    });
    expect(prev.activeSkinPath).toBe('Resources/Textures/Skins/Astronaut_Gold.jpg');
    const loadedTex = new THREE.Texture();
    capturedOnLoad?.(loadedTex);

    // Clear skin -> revokes previous JPEG Blob URL and resets material map to null
    prev.setSkin(null);
    expect(prev.activeSkinPath).toBeNull();
    expect(revokedUrls).toContain('blob:synthetic-astronaut-skin');

    prev.setAutoRotate(false);
    resizeBox.fn?.();
    prev.attachTo(asHtml(glHost2));
    expect(mockGl.setSizeSpy).toHaveBeenCalledWith(360, 280);

    prev.dispose();
    expect(prev.isDisposed).toBe(true);
    // Calls after dispose are safe no-ops
    prev.setAstronaut([{ path: 'a.obj', objText: makePartObj(0) }]);
    prev.setSkin({ path: 's.png', bytes: pngSkin });
  });

  it('MEDIAWIKI_PLUGIN & ToolkitPluginHost: covers entity actions, command/exporter execution, bidirectional storage sync, and dockable panel error isolation', async () => {
    const memStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', memStorage);

    const store = new StudioStore();
    const blockProj = createPresetProject();
    blockProj.meta.blockId = 'laser_turret';
    blockProj.meta.name = 'Laser Turret';
    store.workspace.projects.push(blockProj);
    store.entities.items.set('plasma_rifle', {
      ID: 'plasma_rifle',
      Name: 'Plasma Rifle',
      Type: 'weapon',
      ReloadTime: 0.4,
      Projectile: 'plasma_bolt',
    });
    store.entities.mobs.set('space_beetle', {
      Id: 'space_beetle',
      Name: 'Space Beetle',
      Behaviour: 'passive',
      Model: 'beetle',
      Texture: 'beetle',
      Health: 40,
    });

    const blockModalSpy = vi.spyOn(wikiModal, 'openBlockWikiModal').mockImplementation(() => {});
    const itemModalSpy = vi.spyOn(wikiModal, 'openItemWikiModal').mockImplementation(() => {});
    const mobModalSpy = vi.spyOn(wikiModal, 'openMobWikiModal').mockImplementation(() => {});
    const packExportSpy = vi
      .spyOn(wikiModal, 'exportWikiPackZipAsync')
      .mockResolvedValue('Exported 3 MediaWiki pages');

    // Legacy settings migration & draft conversion helpers
    expect(MEDIAWIKI_PLUGIN.migrateSettings?.(null)).toBeNull();
    expect(MEDIAWIKI_PLUGIN.migrateSettings?.(['not_plain_record'])).toBeNull();
    const migrated = MEDIAWIKI_PLUGIN.migrateSettings?.({
      enabled: true,
      scope: 'mods',
      showListLinks: false,
      imageSize: 600,
      activePresetId: 'spacebox-miraheze',
      customPresets: [],
    });
    expect(migrated?.scope).toBe('mods');
    expect(migrated?.settings?.imageSize).toBe('600');

    const roundTripPrefs = pluginStateToWikiPrefs(
      wikiPrefsToPluginDraft({ ...DEFAULT_WIKI_ADDON_PREFS, imageSize: 1024, showListLinks: false }),
      DEFAULT_WIKI_ADDON_PREFS,
    );
    expect(roundTripPrefs.imageSize).toBe(1024);
    expect(roundTripPrefs.showListLinks).toBe(false);

    // Registry + Host + Bidirectional Storage Bridge
    const reg = new PluginRegistry({ storage: memStorage });
    const host = new ToolkitPluginHost(reg);
    const hostStatuses: string[] = [];
    const hostErrors: string[] = [];
    const mountedIds: string[] = [];
    const unmountedIds: string[] = [];
    let allowMount = false;
    let throwOnMount = false;

    const customPanelPlugin: ToolkitPlugin = {
      manifest: {
        id: 'test.dock_inspector',
        name: 'Dock Inspector',
        version: '1.0.0',
        description: 'Test dockable panel lifecycle',
        author: 'olekkut',
        category: 'panel',
        scope: 'all',
        defaultEnabled: true,
        capabilities: { panels: true, commands: true, exporters: true, entityActions: true },
      },
      activate(ctx) {
        ctx.registerPanel({
          id: 'dock-test-panel',
          title: 'Dock Test',
          workspace: 'mod',
          mount: () => {},
        });
        ctx.registerCommand({
          id: 'test:boom-cmd',
          label: 'Boom Command',
          category: 'Tools',
          run: () => {
            throw new Error('Command exploded');
          },
        });
        ctx.registerExporter({
          id: 'test:boom-exp',
          label: 'Boom Exporter',
          extensions: ['.txt'],
          exportWorkspace: () => {
            throw new Error('Exporter exploded');
          },
        });
        ctx.registerEntityAction({
          id: 'test.dock_inspector:icon_block',
          label: 'Inspect',
          icon: 'wrench',
          entityKinds: ['block'],
          run: () => {},
        });
      },
    };
    reg.register(customPanelPlugin);

    host.bind(store, {
      onStatus: (m) => hostStatuses.push(m),
      onError: (m) => hostErrors.push(m),
      onMountPanel: (panel) => {
        if (throwOnMount) throw new Error('Mount failure');
        if (!allowMount) return false; // deferred mount retry path
        mountedIds.push(panel.id);
        return () => {
          throw new Error('Isolated cleanup failure');
        };
      },
      onUnmountPanel: (id) => {
        unmountedIds.push(id);
      },
    });

    // Initially deferred because allowMount === false; retry via refreshPanels()
    expect(mountedIds).toEqual([]);
    allowMount = true;
    host.refreshPanels();
    expect(mountedIds).toEqual(['dock-test-panel']);

    // Disabling custom plugin unmounts panel and isolates throwing cleanup function
    reg.applyDraftState('test.dock_inspector', { enabled: false });
    expect(unmountedIds).toEqual(['dock-test-panel']);

    // Re-enabling when onMountPanel throws reports error to hostErrors cleanly
    throwOnMount = true;
    reg.applyDraftState('test.dock_inspector', { enabled: true });
    expect(hostErrors).toContain('Mount failure');
    throwOnMount = false;
    host.refreshPanels();

    // Command & Exporter execution (success, unknown, error branches)
    expect(await host.runCommand('tools:export-wiki-pack')).toBe(true);
    expect(packExportSpy).toHaveBeenCalledTimes(1);
    expect(hostStatuses).toContain('Exported 3 MediaWiki pages');

    expect(await host.runCommand('nonexistent:cmd')).toBe(false);
    expect(await host.runCommand('test:boom-cmd')).toBe(false);
    expect(hostErrors).toContain('Command exploded');

    packExportSpy.mockRejectedValueOnce(new Error('Zip write failed'));
    expect(await host.runExporter('mediawiki-pack')).toBe(true);
    expect(hostErrors).toContain('Zip write failed');

    expect(await host.runExporter('nonexistent:exporter')).toBe(false);
    expect(await host.runExporter('test:boom-exp')).toBe(false);
    expect(hostErrors).toContain('Exporter exploded');

    // Entity actions: render HTML & execute block / item / mob actions across payload shapes
    const toolbar = getMockDoc().createElement('div');
    toolbar.innerHTML = renderEntityPluginActionsHtml(store, 'block', { blockId: 'laser_turret' }, { registry: reg });
    expect(toolbar.querySelector('#blk-wiki-btn')).toBeTruthy();

    let currentBlockEntity: unknown = { blockId: 'laser_turret' };
    bindEntityPluginActions(asHtml(toolbar), store, 'block', () => currentBlockEntity, {
      registry: reg,
      onStatus: (m) => hostStatuses.push(m),
      onError: (m) => hostErrors.push(m),
    });
    toolbar.querySelector('#blk-wiki-btn')!.click();
    await new Promise((r) => setTimeout(r, 15));
    expect(blockModalSpy).toHaveBeenCalledTimes(1);

    // Also invoke direct entity actions for { project }, direct StudioProject, item { id }, mob { id, renderWikiPng }
    const runtimeEnv = createPluginRuntimeContext(store, MEDIAWIKI_PLUGIN_ID, {
      registry: reg,
      onStatus: (m) => hostStatuses.push(m),
      onError: (m) => hostErrors.push(m),
    });
    const evalCtx = host.getEvalContext();
    const blockAct = reg
      .getEntityActions('block', evalCtx, blockProj)
      .find((a) => a.id === 'builtin.mediawiki:block')!;
    await blockAct.run(runtimeEnv, { project: blockProj });
    await blockAct.run(runtimeEnv, blockProj);
    expect(blockModalSpy).toHaveBeenCalledTimes(3);

    const itemAct = reg
      .getEntityActions('item', evalCtx, { id: 'plasma_rifle' })
      .find((a) => a.id === 'builtin.mediawiki:item')!;
    await itemAct.run(runtimeEnv, { id: 'plasma_rifle' });
    await itemAct.run(runtimeEnv, { itemId: 'missing_item' });
    expect(itemModalSpy).toHaveBeenCalledTimes(1);

    const mobAct = reg
      .getEntityActions('mob', evalCtx, { id: 'space_beetle' })
      .find((a) => a.id === 'builtin.mediawiki:mob')!;
    await mobAct.run(runtimeEnv, {
      id: 'space_beetle',
      renderWikiPng: (sz: number) => `data:image/png;base64,sz_${sz}`,
    });
    await mobAct.run(runtimeEnv, {
      mobId: 'space_beetle',
      mob: { Id: 'space_beetle', Name: 'Space Beetle' },
      pngDataUrl: 'data:image/png;base64,explicit',
    });
    expect(mobModalSpy).toHaveBeenCalledTimes(2);

    // Bidirectional storage bridge & external storage reconciliation
    const disposeBridge = bindMediaWikiRegistryBridge(reg);
    saveWikiAddonPrefs({ ...DEFAULT_WIKI_ADDON_PREFS, imageSize: 256, showListLinks: false });
    expect(reg.getState(MEDIAWIKI_PLUGIN_ID)?.settings.imageSize).toBe('256');

    // External direct write to plugin storage key
    memStorage.setItem(
      pluginStorageKey(MEDIAWIKI_PLUGIN_ID),
      JSON.stringify({ enabled: false, scope: 'gamesets', settings: { imageSize: '600', showListLinks: true } }),
    );
    reconcileMediaWikiExternalStorage(reg);
    expect(reg.getState(MEDIAWIKI_PLUGIN_ID)?.enabled).toBe(false);
    expect(reg.getState(MEDIAWIKI_PLUGIN_ID)?.scope).toBe('gamesets');

    // Malformed external plugin JSON is ignored gracefully
    memStorage.setItem(pluginStorageKey(MEDIAWIKI_PLUGIN_ID), '{bad json');
    reconcileMediaWikiExternalStorage(reg);

    // External direct write to legacy wiki storage key
    memStorage.setItem(
      WIKI_ADDON_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_WIKI_ADDON_PREFS, enabled: true, imageSize: 1024 }),
    );
    reconcileMediaWikiExternalStorage(reg);
    expect(reg.getState(MEDIAWIKI_PLUGIN_ID)?.enabled).toBe(true);

    // Cleared storage resets drifted state back to defaults
    memStorage.clear();
    reconcileMediaWikiExternalStorage(reg);
    expect(reg.getState(MEDIAWIKI_PLUGIN_ID)?.settings.imageSize).toBe(String(DEFAULT_WIKI_ADDON_PREFS.imageSize));

    disposeBridge();
    host.destroy();
  });

  it('field-help-tooltip: covers subtype & case-insensitive resolution, stage inference, idempotency, standalone refresh, and hover/focus popover', () => {
    const schema = new FieldSchemaRegistry();
    schema.load({
      BlockJSON: {
        Mass: 'Synthetic block mass tooltip',
      },
      ThrusterJSON: {
        Force: 'Thruster force in kN',
      },
      WeaponItemJSON: {
        FireRate: 'Shots per second',
      },
      LootEntry: {
        Probability: 'Initial probability tooltip',
      },
    });

    // Empty / fallback / alias / subtype / case-insensitive checks
    expect(resolveFieldHelp(schema, 'BlockJSON', '   ')).toBeNull();
    expect(resolveFieldHelp(schema, 'BlockJSON', '   ', 'Fallback desc')?.description).toBe('Fallback desc');
    expect(resolveFieldHelp(schema, 'BlockJSON', 'Force')?.type).toBe('ThrusterJSON');
    expect(resolveFieldHelp(schema, 'ItemJSON', 'firerate')?.type).toBe('WeaponItemJSON');
    expect(resolveFieldHelp(schema, 'BlockJSON', 'NonExistentKey', 'Custom fallback')?.description).toBe(
      'Custom fallback',
    );
    expect(resolveFieldHelp(schema, 'BlockJSON', 'NonExistentKey')).toBeNull();

    expect(fieldHelpBadgeHtml(schema, 'BlockJSON', 'NonExistentKey')).toBe('');
    const standaloneHtml = fieldHelpBadgeHtml(schema, 'LootEntry', 'Probability');
    expect(standaloneHtml).toContain('dcc-help-tip');

    // Stage section inference (.mh-stage#mh-sec-blocks) + idempotency + standalone badge refresh
    const stage = getMockDoc().createElement('div');
    stage.id = 'mh-sec-blocks';
    stage.className = 'mh-stage';
    stage.innerHTML = `
      <div class="dcc-prop-row">
        <label class="dcc-prop-label">Mass [1..255]</label>
        <div class="dcc-prop-val"><input type="number" value="10" /></div>
      </div>
      <div class="standalone-wrap">${standaloneHtml}</div>
    `;
    getMockDoc().body.appendChild(stage);

    installFieldTooltips(asHtml(stage), () => schema, '');
    // Second call tests idempotent update path without duplicating .dcc-help-tip
    schema.load({
      BlockJSON: { Mass: 'Updated block mass tooltip' },
      LootEntry: { Probability: 'Updated loot probability tooltip' },
    });
    installFieldTooltips(asHtml(stage), () => schema, '');

    const tips = stage.querySelectorAll('.dcc-help-tip');
    expect(tips.length).toBe(2);
    expect(tips[0]?.dataset.helpDesc).toBe('Updated block mass tooltip');
    expect(tips[1]?.dataset.helpDesc).toBe('Updated loot probability tooltip');

    // Hover & focus popover mount, viewport flip positioning, and hide
    const firstTip = tips[0]!;
    firstTip.getBoundingClientRect = () => ({
      width: 13,
      height: 13,
      left: 900,
      top: 740,
      right: 913,
      bottom: 753,
    });

    firstTip.dispatchEvent({ type: 'mouseover', target: firstTip });
    expect(getMockDoc().body.querySelector('#dcc-field-help-popover')).toBeTruthy();
    expect(getMockDoc().body.querySelector('#dcc-field-help-popover')?.textContent).toContain(
      'Updated block mass tooltip',
    );

    firstTip.dispatchEvent({ type: 'mouseout', target: firstTip });
    expect(getMockDoc().body.querySelector('#dcc-field-help-popover')).toBeNull();

    firstTip.dispatchEvent({ type: 'focusin', target: firstTip });
    expect(getMockDoc().body.querySelector('#dcc-field-help-popover')).toBeTruthy();

    firstTip.dispatchEvent({ type: 'focusout', target: firstTip });
    expect(getMockDoc().body.querySelector('#dcc-field-help-popover')).toBeNull();
  });
});
