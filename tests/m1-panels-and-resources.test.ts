import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { encode as encodePng } from 'fast-png';
import { installMockDom, MockElement } from './helpers/mock-dom';
import { StudioStore } from '../src/ui/studio-store';
import { ModPackHubPanel } from '../src/ui/mod-hub-panel';
import type { ModHubCallbacks, ModHubSection } from '../src/ui/mod-hub-types';
import {
  fieldHelpBadgeHtml,
  installFieldTooltips,
  resolveFieldHelp,
} from '../src/ui/components/field-help-tooltip';
import { installFieldMenus } from '../src/ui/components/field-menu';
import { BlocksPanel, toBlockJSON } from '../src/ui/panels/blocks-panel';
import { SoundsPanel, audioMimeForPath } from '../src/ui/panels/sounds-panel';
import { AllFilesPanel } from '../src/ui/panels/all-files-panel';
import { AtlasesPanel, getCachedDecodedTile } from '../src/ui/panels/atlases-panel';
import { TexturePackPanel } from '../src/ui/panels/texture-pack-panel';
import { GenerationPanel } from '../src/ui/panels/generation-panel';
import { PlayerPanel } from '../src/ui/panels/player-panel';
import { OverviewPanel } from '../src/ui/panels/overview-panel';
import { ItemsPanel } from '../src/ui/panels/items-panel';
import { ProjectilesPanel } from '../src/ui/panels/projectiles-panel';
import { RecipesPanel } from '../src/ui/panels/recipes-panel';
import { DisassemblyPanel } from '../src/ui/panels/disassembly-panel';
import { LootPanel } from '../src/ui/panels/loot-panel';
import { MobsPanel } from '../src/ui/panels/mobs-panel';
import { TutorialsPanel } from '../src/ui/panels/tutorials-panel';
import { blockThumbCache } from '../src/ui/block-thumb-renderer';
import { globalProgress, type ProgressTaskState } from '../src/core/async-progress';
import { createPresetProject } from '../src/core/model-studio';

function asHtml(el: MockElement): HTMLElement {
  return el as unknown as HTMLElement;
}

function createMockContainer(): MockElement {
  const doc = (globalThis as unknown as { document: { createElement: (tag: string) => MockElement } }).document;
  return doc.createElement('div');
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

function makeCubeObjText(offsetY: number): string {
  const y0 = offsetY.toFixed(2);
  const y1 = (offsetY + 0.4).toFixed(2);
  return [
    `v -0.2 ${y0} -0.2`,
    `v 0.2 ${y0} -0.2`,
    `v 0.2 ${y1} -0.2`,
    `v -0.2 ${y1} -0.2`,
    'vt 0 0',
    'vt 1 0',
    'vt 1 1',
    'vt 0 1',
    'vn 0 0 1',
    'f 1/1/1 2/2/1 3/3/1',
    'f 1/1/1 3/3/1 4/4/1',
  ].join('\n');
}

describe('Milestone 1 — Mod IDE Panels, Tooltips, Resource Isolation & Astronaut Preview', () => {
  let cleanupDom: () => void;
  let store: StudioStore;
  let statuses: string[];
  let errors: string[];
  let cb: ModHubCallbacks;

  beforeEach(() => {
    cleanupDom = installMockDom();
    store = new StudioStore();
    statuses = [];
    errors = [];
    cb = {
      onStatus: (msg) => statuses.push(msg),
      onError: (msg) => errors.push(msg),
      onOpenInStudio: () => {},
      onOpenInShips: () => {},
    };
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('1. ModPackHubPanel caches iconPng blob URL across unchanged store notifications and revokes on change & destroy', () => {
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];
    let seq = 0;
    const urlApi = globalThis.URL as unknown as {
      createObjectURL: (b: Blob) => string;
      revokeObjectURL: (u: string) => void;
    };
    vi.spyOn(urlApi, 'createObjectURL').mockImplementation(() => {
      const u = `blob:hub-icon-${++seq}`;
      createdUrls.push(u);
      return u;
    });
    vi.spyOn(urlApi, 'revokeObjectURL').mockImplementation((u: string) => {
      revokedUrls.push(u);
    });

    const iconA = makeSolidPng(20, 120, 220, 4);
    const iconB = makeSolidPng(220, 90, 30, 4);
    store.workspace.iconPng = iconA;

    const root = createMockContainer();
    const hub = new ModPackHubPanel(asHtml(root), store, cb);
    hub.mount();

    // ModPackHubPanel header + OverviewPanel icon preview each allocate 1 cached blob URL
    expect(createdUrls).toEqual(['blob:hub-icon-1', 'blob:hub-icon-2']);
    expect(revokedUrls).toEqual([]);

    // Repeated store notifications with identical iconPng bytes must NOT allocate any new blob URLs
    store.notify('meta');
    store.notify('saved');
    expect(createdUrls).toEqual(['blob:hub-icon-1', 'blob:hub-icon-2']);
    expect(revokedUrls).toEqual([]);

    // Changing iconPng revokes previous blob URLs immediately and allocates fresh cached URLs
    store.workspace.iconPng = iconB;
    store.notify('meta');
    expect(createdUrls).toEqual(['blob:hub-icon-1', 'blob:hub-icon-2', 'blob:hub-icon-3', 'blob:hub-icon-4']);
    expect(revokedUrls).toEqual(['blob:hub-icon-1', 'blob:hub-icon-2']);

    // Verify ModHubSection type contract and destroy() cleanup
    const targetSection: ModHubSection = 'overview';
    hub.setSection(targetSection);
    hub.destroy();
    expect(revokedUrls).toEqual(['blob:hub-icon-1', 'blob:hub-icon-2', 'blob:hub-icon-3', 'blob:hub-icon-4']);
  });

  it('2. field-help-tooltip renders offline BUILTIN_FIELD_HELP badges across all 12 Mod IDE inspectors and upgrades to official field-help.json', () => {
    // Offline fallback check across representative schemas
    const builtinBlock = resolveFieldHelp(store.fieldSchema, 'BlockJSON', 'Mass');
    expect(builtinBlock).not.toBeNull();
    expect(builtinBlock?.description.length).toBeGreaterThan(5);

    const badgeHtml = fieldHelpBadgeHtml(store.fieldSchema, 'LootEntry', 'Probability');
    expect(badgeHtml).toContain('dcc-help-tip');
    expect(badgeHtml).toContain('data-help-type="LootEntry"');

    // Load official-shaped field-help.json entry and verify live override
    store.fieldSchema.load({
      ModConfig: { ModName: 'Official Mod Display Title From Install' },
      PlayerSpawnJSON: { HealthOnSpawn: 'Official Spawn HP Description' },
      ItemJSON: { MaxStack: 'Official Max Stack Count' },
    });

    const ovEl = createMockContainer();
    const ov = new OverviewPanel(asHtml(ovEl), store, cb);
    ov.mount();
    const modNameTip = ovEl
      .querySelectorAll<MockElement>('.dcc-help-tip')
      .find((t) => t.dataset.helpField === 'Name' || t.dataset.helpField === 'ModName');
    expect(modNameTip).toBeDefined();
    expect(modNameTip?.attributes['title']).toContain('Official Mod Display Title From Install');

    // Hovering opens shared popover cleanly without breaking MockElement or field-menu
    modNameTip?.dispatchEvent({ type: 'mouseover' });
    const docBody = (globalThis as unknown as { document: { body: MockElement } }).document.body;
    const pop = docBody.querySelector<MockElement>('#dcc-field-help-popover');
    expect(pop).not.toBeNull();
    expect(pop?.textContent).toContain('Official Mod Display Title From Install');
    modNameTip?.dispatchEvent({ type: 'mouseout' });
    ov.destroy();

    // Verify installFieldTooltips preserves right-click field-menu reset behavior
    const testRoot = createMockContainer();
    testRoot.innerHTML = `
      <div class="mh-stage" id="mh-sec-items">
        <div class="dcc-prop-row">
          <label class="dcc-prop-label">MaxStack</label>
          <div class="dcc-prop-val"><textarea id="t-maxstack">99</textarea></div>
        </div>
      </div>
    `;
    installFieldTooltips(asHtml(testRoot), () => store.fieldSchema, 'ItemJSON');
    const unsubMenus = installFieldMenus(asHtml(testRoot), () => store.fieldSchema);
    const tip = testRoot.querySelector<MockElement>('.dcc-help-tip');
    expect(tip?.attributes['title']).toContain('Official Max Stack Count');
    expect(testRoot.querySelector<MockElement>('.dcc-prop-label')?.textContent).toContain('MaxStack');
    expect(testRoot.querySelector<MockElement>('.dcc-field-menu-btn')).not.toBeNull();
    unsubMenus();

    // Verify remaining inspector panels mount cleanly and attach .dcc-help-tip badges
    const panelsToVerify: Array<{ mount: () => void; destroy: () => void; el: MockElement }> = [];
    const makePanel = <T extends { mount: () => void; destroy: () => void }>(
      ctor: (el: HTMLElement) => T,
    ) => {
      const el = createMockContainer();
      const instance = ctor(asHtml(el));
      instance.mount();
      panelsToVerify.push({ mount: () => instance.mount(), destroy: () => instance.destroy(), el });
      return el;
    };

    expect(makePanel((el) => new PlayerPanel(el, store, cb)).querySelectorAll('.dcc-help-tip').length).toBeGreaterThan(0);
    expect(makePanel((el) => new BlocksPanel(el, store, cb)).querySelectorAll('.dcc-help-tip').length).toBeGreaterThan(0);
    expect(makePanel((el) => new ItemsPanel(el, store, cb)).querySelectorAll('.dcc-help-tip').length).toBeGreaterThan(0);
    expect(makePanel((el) => new ProjectilesPanel(el, store, cb)).querySelectorAll('.dcc-help-tip').length).toBeGreaterThan(0);
    expect(makePanel((el) => new RecipesPanel(el, store, cb)).querySelectorAll('.dcc-help-tip').length).toBeGreaterThan(0);
    expect(makePanel((el) => new DisassemblyPanel(el, store, cb)).querySelectorAll('.dcc-help-tip').length).toBeGreaterThan(0);
    expect(makePanel((el) => new LootPanel(el, store, cb)).querySelectorAll('.dcc-help-tip').length).toBeGreaterThan(0);
    expect(makePanel((el) => new MobsPanel(el, store, cb)).querySelectorAll('.dcc-help-tip').length).toBeGreaterThan(0);
    expect(makePanel((el) => new GenerationPanel(el, store, cb)).querySelectorAll('.dcc-help-tip').length).toBeGreaterThan(0);
    expect(makePanel((el) => new TutorialsPanel(el, store, cb)).querySelectorAll('.dcc-help-tip').length).toBeGreaterThan(0);
    const tpEl = createMockContainer();
    const tp = new TexturePackPanel(asHtml(tpEl), store, cb);
    tp.mount();
    tp.setSubtab('pack');
    expect(tpEl.querySelectorAll('.dcc-help-tip').length).toBeGreaterThan(0);
    tp.destroy();

    for (const p of panelsToVerify) p.destroy();
  });

  it('3. BlocksPanel fixes toBlockJSON Type fallback, Raw JSON block ID rename via store, and cancels heavy tasks on destroy', () => {
    const proj = createPresetProject();
    proj.meta.blockId = 'hull_alpha';
    proj.meta.name = 'Alpha Hull';
    proj.meta.rawType = '';
    Reflect.set(proj.meta, 'type', '');
    const jsonFallback = toBlockJSON(proj);
    expect(jsonFallback.Type).toBe('block');

    proj.meta.rawType = 'thruster';
    expect(toBlockJSON(proj).Type).toBe('thruster');

    store.workspace.projects = [proj];
    store.selectBlock(0);
    store.pushUndo();
    expect(store.undoMap.get('hull_alpha')?.undo.length).toBe(1);

    const renameSpy = vi.spyOn(store, 'renameProjectBlockId');
    const thumbInvalidateSpy = vi.spyOn(blockThumbCache, 'invalidate');
    const cancelBgSpy = vi.spyOn(store, 'cancelBackground');

    const el = createMockContainer();
    const panel = new BlocksPanel(asHtml(el), store, cb);
    panel.mount();

    // Open Raw JSON modal and apply a new block ID
    el.querySelector<MockElement>('#blk-raw-json-btn')?.click();
    const docBody = (globalThis as unknown as { document: { body: MockElement } }).document.body;
    const modalTa = docBody.querySelector<MockElement>('.st-rawjson');
    expect(modalTa).not.toBeNull();
    if (modalTa) {
      const parsed = JSON.parse(modalTa.value) as Record<string, unknown>;
      parsed.ID = 'hull_omega';
      modalTa.value = JSON.stringify(parsed, null, 2);
      modalTa.dispatchEvent({ type: 'input' });
    }
    docBody.querySelector<MockElement>('.st-raw-apply')?.click();

    expect(renameSpy).toHaveBeenCalledWith(proj, 'hull_omega');
    expect(thumbInvalidateSpy).toHaveBeenCalledWith('hull_alpha');
    expect(proj.meta.blockId).toBe('hull_omega');
    expect(store.undoMap.get('hull_omega')?.undo.length).toBe(1);

    panel.destroy();
    expect(cancelBgSpy).toHaveBeenCalledWith('blk-heavy:');
  });

  it('4. SoundsPanel maps WAV/MP3/OGG MIME types, caches cross-refs, surfaces Read-Only Install Audio, and revokes blob URLs', () => {
    expect(audioMimeForPath('Audio/Blocks/drill.wav')).toBe('audio/wav');
    expect(audioMimeForPath('Audio/Music/theme.mp3')).toBe('audio/mpeg');
    expect(audioMimeForPath('Audio/UI/click.ogg')).toBe('audio/ogg');

    const createdBlobs: Array<{ url: string; type: string }> = [];
    const revokedUrls: string[] = [];
    let blobSeq = 0;
    const urlApi = globalThis.URL as unknown as {
      createObjectURL: (b: Blob) => string;
      revokeObjectURL: (u: string) => void;
    };
    vi.spyOn(urlApi, 'createObjectURL').mockImplementation((b: Blob) => {
      const url = `blob:snd-${++blobSeq}`;
      createdBlobs.push({ url, type: b.type });
      return url;
    });
    vi.spyOn(urlApi, 'revokeObjectURL').mockImplementation((u: string) => {
      revokedUrls.push(u);
    });

    // Empty install resources initially -> shows Link / Load Online CTA in Install Audio group
    store.entities.soundFiles.set('Audio/UI/ping.mp3', new Uint8Array([0x49, 0x44, 0x33, 0x04]));
    const el = createMockContainer();
    const panel = new SoundsPanel(asHtml(el), store, cb);
    panel.mount();

    expect(el.querySelector<MockElement>('#snd-link-resources-btn')).not.toBeNull();
    expect(el.querySelector<MockElement>('#snd-load-online-resources-btn')).not.toBeNull();

    // Populate read-only install audio (.wav)
    store.entities.installResources.set(
      'Resources/Audio/UI/button_hover.wav',
      new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00]),
    );
    store.notify('resources');

    expect(el.textContent).toContain('Install Audio (Read-Only)');
    expect(store.getAvailableResourceSounds()).toContain('UI/button_hover.wav');

    // Spy on JSON.stringify after initial render to prove repeated row clicks reuse cached cross-ref index
    const stringifySpy = vi.spyOn(JSON, 'stringify');
    const rows = el.querySelectorAll<MockElement>('.snd-file-item');
    expect(rows.length).toBe(2);

    // Click MP3 mod sound row -> plays as audio/mpeg
    rows[0]?.click();
    expect(createdBlobs[createdBlobs.length - 1]?.type).toBe('audio/mpeg');
    const callsAfterFirstClick = stringifySpy.mock.calls.length;

    // Click WAV install sound row -> plays as audio/wav, revokes previous blob URL, 0 new JSON.stringify calls!
    const wavRow = el
      .querySelectorAll<MockElement>('.snd-file-item')
      .find((r) => r.dataset.path === 'Resources/Audio/UI/button_hover.wav');
    expect(wavRow).toBeDefined();
    wavRow?.click();

    expect(stringifySpy.mock.calls.length).toBe(callsAfterFirstClick);
    expect(createdBlobs[createdBlobs.length - 1]?.type).toBe('audio/wav');
    expect(revokedUrls).toContain('blob:snd-1');

    // Read-only install audio must NEVER leak into generated mod export files
    const exported = Object.keys(store.getGeneratedFiles());
    expect(exported.some((k) => /Resources\//i.test(k) || k.includes('button_hover.wav'))).toBe(false);

    panel.destroy();
    expect(revokedUrls).toContain('blob:snd-2');
  });

  it('5. AllFilesPanel skips render when hubHidden=1 and revokes preview objectUrls on re-render & destroy', () => {
    const created: string[] = [];
    const revoked: string[] = [];
    let n = 0;
    const urlApi = globalThis.URL as unknown as {
      createObjectURL: (b: Blob) => string;
      revokeObjectURL: (u: string) => void;
    };
    vi.spyOn(urlApi, 'createObjectURL').mockImplementation(() => {
      const u = `blob:file-${++n}`;
      created.push(u);
      return u;
    });
    vi.spyOn(urlApi, 'revokeObjectURL').mockImplementation((u: string) => {
      revoked.push(u);
    });

    const pngBytes = makeSolidPng(80, 160, 240, 4);
    store.setRawFile('Textures/Blocks/custom_tile.png', pngBytes);

    const el = createMockContainer();
    const panel = new AllFilesPanel(asHtml(el), store, cb);
    panel.mount();

    // Select the PNG file so a preview blob URL is created
    const pngRow = el
      .querySelectorAll<MockElement>('.fil-tree-file')
      .find((r) => r.dataset.path === 'Textures/Blocks/custom_tile.png');
    expect(pngRow).toBeDefined();
    pngRow?.click();
    expect(created.length).toBe(1);

    // Mark container hidden via hubHidden='1' -> store changes must skip render()
    el.dataset.hubHidden = '1';
    store.notify('file');
    expect(created.length).toBe(1);
    expect(revoked.length).toBe(0);

    // Unhide and re-render -> previous blob URL is revoked before new preview URL is created
    el.dataset.hubHidden = '0';
    panel.render();
    expect(revoked).toContain('blob:file-1');
    expect(created.length).toBe(2);

    panel.destroy();
    expect(revoked).toContain('blob:file-2');
  });

  it('6. AtlasesPanel & TexturePackPanel cache decoded RGBA tiles and isolate Read-Only Install Textures until Create Override', () => {
    const tileBytes = makeSolidPng(12, 200, 90, 4);
    const first = getCachedDecodedTile('test_tile', tileBytes, 4, 4);
    const second = getCachedDecodedTile('test_tile', tileBytes, 4, 4);
    expect(second).toBe(first);

    // Populate install textures across UI, Effects, and Items
    const uiTex = makeSolidPng(100, 110, 120, 4);
    const fxTex = makeSolidPng(250, 180, 40, 4);
    store.entities.installResources.set('Resources/Textures/UI/hud_crosshair.png', uiTex);
    store.entities.installResources.set('Resources/Textures/Effects/spark_glow.png', fxTex);

    const tpEl = createMockContainer();
    const tp = new TexturePackPanel(asHtml(tpEl), store, cb);
    tp.mount();

    // Read-only reference section is rendered
    const refSec = tpEl.querySelector<MockElement>('#tp-install-ref-section');
    expect(refSec).not.toBeNull();
    const refRows = tpEl.querySelectorAll<MockElement>('.tp-install-ref-row');
    expect(refRows.length).toBe(2);

    // Zero leak into generated mod files before clicking Create Override
    const beforeFiles = store.getGeneratedFiles();
    expect(Object.keys(beforeFiles).some((p) => /hud_crosshair|spark_glow|^Resources\//i.test(p))).toBe(false);

    // Click Create Override on UI/hud_crosshair.png -> copies bytes into packOverrides cleanly
    const createBtn = tpEl
      .querySelectorAll<MockElement>('.tp-btn-create-override')
      .find((b) => b.dataset.overridePath === 'UI/hud_crosshair.png');
    expect(createBtn).toBeDefined();
    createBtn?.click();

    expect(store.entities.packOverrides.has('UI/hud_crosshair.png')).toBe(true);
    expect(store.entities.packOverrides.get('UI/hud_crosshair.png')).toEqual(uiTex);
    // Unclicked install texture remains strictly excluded from both packOverrides and GameSet exports
    expect(store.entities.packOverrides.has('Effects/spark_glow.png')).toBe(false);
    const afterFiles = store.getGeneratedFiles();
    expect(Object.keys(afterFiles).some((p) => /spark_glow|^Resources\//i.test(p))).toBe(false);

    const atlEl = createMockContainer();
    const atl = new AtlasesPanel(asHtml(atlEl), store, cb);
    atl.mount();
    expect(atlEl.querySelectorAll('.atl-tile-item').length).toBeGreaterThan(0);

    atl.destroy();
    tp.destroy();
  });

  it('7. GenerationPanel & AsteroidPreview report determinate tasks to globalProgress on targetId mh-sec-generation', async () => {
    const observedGenerationTasks: ProgressTaskState[] = [];
    const unsub = globalProgress.subscribe((tasks) => {
      for (const t of tasks) {
        if (t.targetId === 'mh-sec-generation') {
          observedGenerationTasks.push(t);
        }
      }
    });

    const g = globalThis as unknown as { requestAnimationFrame?: typeof requestAnimationFrame };
    const prevRaf = g.requestAnimationFrame;
    g.requestAnimationFrame = undefined;

    try {
      const el = createMockContainer();
      const panel = new GenerationPanel(asHtml(el), store, cb);
      panel.mount();

      el.querySelector<MockElement>('#gen-ast-generate-btn')?.click();
      await new Promise((r) => setTimeout(r, 30));
      expect(observedGenerationTasks.some((t) => t.id === 'generation-asteroid-voxels')).toBe(true);
      expect(globalProgress.forTarget('mh-sec-generation')).toHaveLength(0);

      panel.setSubTab('biome_map');
      el.querySelector<MockElement>('#gen-map-build')?.click();
      expect(observedGenerationTasks.some((t) => t.id === 'generation-biome-map')).toBe(true);
      expect(globalProgress.forTarget('mh-sec-generation')).toHaveLength(0);

      panel.destroy();
      expect(el.children).toHaveLength(0);
    } finally {
      g.requestAnimationFrame = prevRaf;
      unsub();
    }
  });

  it('8. PlayerPanel renders graceful unlinked CTA when empty and mounts 3D Astronaut + Suit Skin selector when linked', () => {
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];
    let seq = 0;
    const urlApi = globalThis.URL as unknown as {
      createObjectURL: (b: Blob) => string;
      revokeObjectURL: (u: string) => void;
    };
    vi.spyOn(urlApi, 'createObjectURL').mockImplementation(() => {
      const u = `blob:skin-${++seq}`;
      createdUrls.push(u);
      return u;
    });
    vi.spyOn(urlApi, 'revokeObjectURL').mockImplementation((u: string) => {
      revokedUrls.push(u);
    });

    const el = createMockContainer();
    const panel = new PlayerPanel(asHtml(el), store, cb);
    panel.mount();

    // Unlinked state: clean DCC placeholder with Link + Load Online buttons, zero preview errors
    expect(el.querySelector<MockElement>('#pl-astronaut-empty')).not.toBeNull();
    expect(el.querySelector<MockElement>('#pl-link-resources-btn')).not.toBeNull();
    expect(el.querySelector<MockElement>('#pl-load-online-resources-btn')).not.toBeNull();
    expect(panel.getPreview()).toBeNull();
    expect(errors).toEqual([]);

    // Populate synthetic Astronaut OBJ parts + Skins in installResources
    const enc = new TextEncoder();
    store.entities.installResources.set(
      'Resources/Models/Player/Astronaut_Body_Fly.obj',
      enc.encode(makeCubeObjText(0.0)),
    );
    store.entities.installResources.set(
      'Resources/Models/Player/Astronaut_Helmet_Closed.obj',
      enc.encode(makeCubeObjText(0.45)),
    );
    store.entities.installResources.set(
      'Resources/Models/Player/Astronaut_Tank_Fly.obj',
      enc.encode(makeCubeObjText(0.1)),
    );
    store.entities.installResources.set(
      'Resources/Textures/Skins/Astronaut_White.jpg',
      new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02]),
    );
    store.entities.installResources.set(
      'Resources/Textures/Skins/Astronaut_Orange.jpg',
      new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x03, 0x04]),
    );
    store.notify('resources');

    expect(el.querySelector<MockElement>('#pl-astronaut-empty')).toBeNull();
    const preview = panel.getPreview();
    expect(preview).not.toBeNull();
    expect(preview?.loadedPartCount).toBe(3);
    expect(preview?.activeSkinPath).toBe('Resources/Textures/Skins/Astronaut_White.jpg');
    expect(createdUrls).toEqual(['blob:skin-1']);

    // Switch skin via #pl-skin-select -> revokes previous skin blob URL and activates Astronaut_Orange.jpg
    const skinSelect = el.querySelector<MockElement>('#pl-skin-select');
    expect(skinSelect).not.toBeNull();
    if (skinSelect) {
      skinSelect.value = 'Resources/Textures/Skins/Astronaut_Orange.jpg';
      skinSelect.dispatchEvent({ type: 'change' });
    }
    expect(preview?.activeSkinPath).toBe('Resources/Textures/Skins/Astronaut_Orange.jpg');
    expect(revokedUrls).toEqual(['blob:skin-1']);
    expect(createdUrls).toEqual(['blob:skin-1', 'blob:skin-2']);

    // Strictly zero Resources/ files in mod exports
    expect(Object.keys(store.getGeneratedFiles()).some((k) => /^Resources\//i.test(k))).toBe(false);

    // Destroy panel -> revokes active skin blob URL and disposes preview
    panel.destroy();
    expect(revokedUrls).toEqual(['blob:skin-1', 'blob:skin-2']);
    expect(preview?.isDisposed).toBe(true);
  });
});
