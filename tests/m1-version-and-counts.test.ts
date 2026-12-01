import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { zipSync } from 'fflate';
import { computeOverviewCounts, computeWorkspaceCounts } from '../src/core/gameset-counts';
import { importWorkspaceFromFiles } from '../src/core/studio-workspace';
import { detectTargetVersionFromWorkspace, getVersionProfile } from '../src/schema/versions';
import { Backstage, recentEntryPath, recentFormat } from '../src/ui/components/backstage';
import {
  WelcomeModal,
  loadRecent,
  parseRecentVersion,
  rememberRecent,
  type RecentEntry,
  type WelcomeAction,
} from '../src/ui/components/welcome-modal';
import {
  clearCachedInstallResources,
  getCachedResourceStats,
  loadCachedFieldHelpForVersion,
  loadCachedInstallResources,
  saveCachedInstallResources,
} from '../src/ui/install-resources-cache';
import { ModPackHubPanel, type ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { BlocksPanel } from '../src/ui/panels/blocks-panel';
import { OverviewPanel } from '../src/ui/panels/overview-panel';
import { fetchRemoteDefaultGameSet } from '../src/ui/remote-gameset-loader';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';

const enc = new TextEncoder();
const png1x1 = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
    'base64',
  ),
);

const noopCallbacks: ModHubCallbacks = {
  onStatus: () => {},
  onError: () => {},
  onOpenInStudio: () => {},
  onOpenInShips: () => {},
};

function createFakeIndexedDb() {
  const dbs = new Map<string, Map<string, Map<string, unknown>>>();

  const getStoreMap = (dbName: string, storeName: string): Map<string, unknown> => {
    let db = dbs.get(dbName);
    if (!db) {
      db = new Map();
      dbs.set(dbName, db);
    }
    let st = db.get(storeName);
    if (!st) {
      st = new Map();
      db.set(storeName, st);
    }
    return st;
  };

  const storeKeyPaths = new Map<string, string | undefined>();

  return {
    open(dbName: string) {
      const req: {
        result: unknown;
        onupgradeneeded: (() => void) | null;
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
      } = {
        result: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      queueMicrotask(() => {
        const dbMap = dbs.get(dbName) ?? new Map<string, Map<string, unknown>>();
        const isNew = !dbs.has(dbName);
        dbs.set(dbName, dbMap);
        const dbObj = {
          objectStoreNames: {
            contains: (n: string) => dbMap.has(n),
          },
          createObjectStore: (n: string, opts?: { keyPath?: string }) => {
            if (!dbMap.has(n)) dbMap.set(n, new Map());
            storeKeyPaths.set(`${dbName}:${n}`, opts?.keyPath);
            return {};
          },
          transaction: (storeName: string) => {
            const st = getStoreMap(dbName, storeName);
            const kp = storeKeyPaths.get(`${dbName}:${storeName}`);
            const tx: {
              oncomplete: (() => void) | null;
              onerror: (() => void) | null;
              objectStore: () => unknown;
            } = {
              oncomplete: null,
              onerror: null,
              objectStore: () => ({
                get(key: string) {
                  const r: { result: unknown; onsuccess: (() => void) | null; onerror: (() => void) | null } = {
                    result: st.get(key),
                    onsuccess: null,
                    onerror: null,
                  };
                  queueMicrotask(() => r.onsuccess?.());
                  return r;
                },
                getAll() {
                  const r: { result: unknown; onsuccess: (() => void) | null; onerror: (() => void) | null } = {
                    result: Array.from(st.values()),
                    onsuccess: null,
                    onerror: null,
                  };
                  queueMicrotask(() => r.onsuccess?.());
                  return r;
                },
                put(val: unknown, key?: string) {
                  const resolvedKey =
                    key ?? (kp && val && typeof val === 'object' ? String((val as Record<string, unknown>)[kp]) : '');
                  st.set(resolvedKey, val);
                  queueMicrotask(() => tx.oncomplete?.());
                  return {};
                },
                delete(key: string) {
                  st.delete(key);
                  queueMicrotask(() => tx.oncomplete?.());
                  return {};
                },
                clear() {
                  st.clear();
                  queueMicrotask(() => tx.oncomplete?.());
                  return {};
                },
                openCursor() {
                  const entries = Array.from(st.entries());
                  let idx = 0;
                  const r: {
                    result: { key: string; value: unknown; continue: () => void } | null;
                    onsuccess: (() => void) | null;
                    onerror: (() => void) | null;
                  } = {
                    result: null,
                    onsuccess: null,
                    onerror: null,
                  };
                  const step = () => {
                    if (idx < entries.length) {
                      const [k, v] = entries[idx++]!;
                      r.result = {
                        key: k,
                        value: v,
                        continue: () => queueMicrotask(step),
                      };
                    } else {
                      r.result = null;
                    }
                    r.onsuccess?.();
                  };
                  queueMicrotask(step);
                  return r;
                },
              }),
            };
            return tx;
          },
        };
        req.result = dbObj;
        if (isNew) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
}

describe('M1.3 — Multi-Version Auto-Switching, Online GameSet Version Lookup & Entity Count Consistency', () => {
  let cleanupDom: (() => void) | null = null;

  beforeEach(() => {
    cleanupDom = installMockDom();
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => { storage.set(k, String(v)); },
      removeItem: (k: string) => { storage.delete(k); },
      clear: () => { storage.clear(); },
    });
    vi.stubGlobal('indexedDB', createFakeIndexedDb());
  });

  afterEach(async () => {
    await clearCachedInstallResources();
    cleanupDom?.();
    cleanupDom = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('1. Fetches version-matched online Default GameSet & field-help.json (0.1.5.1 vs 0.1.6) without cross-version shadowing', async () => {
    const fieldHelp015 = {
      BlockJSON: { ID: '0.1.5.1 block id doc', Mass: '0.1.5.1 mass doc' },
    };
    const fieldHelp016: Record<string, Record<string, string>> = {
      BlockJSON: { ID: '0.1.6 block id doc', Gyroscope: '0.1.6 gyroscope doc' },
      GyroscopeSettings: { Torque: 'Rotational torque' },
      AirlockSettings: { CycleTime: 'Airlock cycle seconds' },
    };
    for (let i = 0; i < 124; i++) {
      fieldHelp016[`SchemaType_${i}`] = { Value: `Doc ${i}` };
    }

    const zip015 = zipSync({
      'Mods/GameSets/Default/config.json': enc.encode(
        JSON.stringify({ ModId: 'default', ModName: 'Default', Version: '0.1.5.1', Extends: 'empty' }),
      ),
      'Mods/GameSets/Default/Blocks/MetalBlocks/iron_block/iron_block.json': enc.encode(
        JSON.stringify({ ID: 'iron_block', Name: 'Iron Block', Type: 'block' }),
      ),
      'Mods/GameSets/Default/Blocks/MetalBlocks/iron_block/blueprint.json': enc.encode(
        JSON.stringify({ Product: { Item: 'iron_block', Quantity: 1 }, Ingredients: [{ Item: 'iron_ingot', Quantity: 2 }] }),
      ),
      'Resources/Editor/field-help.json': enc.encode(JSON.stringify(fieldHelp015)),
    });

    const zip016 = zipSync({
      'Mods/GameSets/Default/config.json': enc.encode(
        JSON.stringify({ ModId: 'default', ModName: 'Default', Version: '0.1.6', Extends: 'empty' }),
      ),
      'Mods/GameSets/Default/Blocks/Ships/Gyroscopes/gyroscope_heavy/gyroscope_heavy.json': enc.encode(
        JSON.stringify({ ID: 'gyroscope_heavy', Name: 'Heavy Gyroscope', Type: 'gyroscope', Gyroscope: { Torque: 10000 } }),
      ),
      'Mods/GameSets/Default/Blocks/Ships/Gyroscopes/gyroscope_heavy/blueprint.json': enc.encode(
        JSON.stringify({ Product: { Item: 'gyroscope_heavy', Quantity: 1 }, Ingredients: [{ Item: 'titanium', Quantity: 4 }] }),
      ),
      'Mods/GameSets/Default/Items/Equipment/Hats/cowboy_hat/cowboy_hat.json': enc.encode(
        JSON.stringify({ ID: 'cowboy_hat', Name: 'Cowboy Hat', Type: 'equipment', Category: 'armor' }),
      ),
      'Resources/Editor/field-help.json': enc.encode(JSON.stringify(fieldHelp016)),
    });

    const requestedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.endsWith('/manifest.json')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              schemaVersion: 1,
              latest: '0.1.6',
              versions: [
                {
                  version: '0.1.5.1',
                  defaultPack: { path: 'packs/default-0.1.5.1.zip', sha256: 'sha-015', bytes: zip015.byteLength, files: 4 },
                },
                {
                  version: '0.1.6',
                  defaultPack: { path: 'packs/default-0.1.6.zip', sha256: 'sha-016', bytes: zip016.byteLength, files: 5 },
                },
              ],
            }),
          } as unknown as Response;
        }
        if (url.endsWith('/packs/default-0.1.5.1.zip')) {
          return { ok: true, status: 200, arrayBuffer: async () => zip015.buffer.slice(zip015.byteOffset, zip015.byteOffset + zip015.byteLength) } as unknown as Response;
        }
        if (url.endsWith('/packs/default-0.1.6.zip')) {
          return { ok: true, status: 200, arrayBuffer: async () => zip016.buffer.slice(zip016.byteOffset, zip016.byteOffset + zip016.byteLength) } as unknown as Response;
        }
        return { ok: false, status: 404 } as unknown as Response;
      }),
    );

    // Explicitly requesting 0.1.5.1 must NOT fetch latest (0.1.6)
    const res015 = await fetchRemoteDefaultGameSet({
      version: '0.1.5.1',
      baseUrl: 'https://mock.local/spacebox-gamesets',
    });
    expect(res015.version).toBe('0.1.5.1');
    expect(requestedUrls).toContain('https://mock.local/spacebox-gamesets/packs/default-0.1.5.1.zip');
    expect(requestedUrls).not.toContain('https://mock.local/spacebox-gamesets/packs/default-0.1.6.zip');

    // Before 0.1.6 is cached, 0.1.5.1's field-help must NOT shadow 0.1.6 lookups
    expect(await loadCachedFieldHelpForVersion('0.1.5.1')).not.toBeNull();
    expect(await loadCachedFieldHelpForVersion('0.1.6')).toBeNull();
    expect((await loadCachedInstallResources('0.1.6')).has('Resources/Editor/field-help.json')).toBe(false);

    // Now fetch 0.1.6: both 0.1.5.1 and 0.1.6 field-help coexist cleanly in IndexedDB
    const res016 = await fetchRemoteDefaultGameSet({
      version: '0.1.6',
      baseUrl: 'https://mock.local/spacebox-gamesets',
    });
    expect(res016.version).toBe('0.1.6');
    expect(requestedUrls).toContain('https://mock.local/spacebox-gamesets/packs/default-0.1.6.zip');

    // Re-caching 0.1.5.1 afterwards must NOT overwrite 0.1.6's 127-type field-help
    await saveCachedInstallResources({ 'Resources/Editor/field-help.json': enc.encode(JSON.stringify(fieldHelp015)) }, '0.1.5.1');
    const cached016Bytes = await loadCachedFieldHelpForVersion('0.1.6');
    expect(cached016Bytes).not.toBeNull();
    const parsed016Help = JSON.parse(new TextDecoder().decode(cached016Bytes!)) as Record<string, unknown>;
    expect(Object.keys(parsed016Help)).toHaveLength(127);
    expect(parsed016Help.GyroscopeSettings).toBeDefined();
    expect((await getCachedResourceStats()).fileCount).toBe(1);

    // Loading 0.1.6 into StudioStore sets targetVersion = '0.1.6', loads 127-type fieldSchema, then opening 0.1.5.1 switches back to '0.1.5.1'
    const store = new StudioStore();
    await store.openFromFileSource(res016.src);
    expect(store.targetVersion).toBe('0.1.6');
    expect(store.workspace.projects).toHaveLength(1);
    expect(store.entities.items.size).toBe(1);
    expect(store.fieldSchema.get('GyroscopeSettings', 'Torque')?.description).toContain('Rotational torque');

    await store.openFromFileSource(res015.src);
    expect(store.targetVersion).toBe('0.1.5.1');
    expect(store.workspace.projects).toHaveLength(1);
    expect(store.entities.items.size).toBe(0);
    expect(store.fieldSchema.get('GyroscopeSettings', 'Torque')).toBeUndefined();
    expect(store.fieldSchema.get('BlockJSON', 'ID')?.description).toBe('0.1.5.1 block id doc');
  });

  it('2. Fixes Recent entry path for online Default GameSet (Mods/GameSets/Default) and routes selected version in Start Hub & Welcome Modal', async () => {
    rememberRecent('Spacebox Default (0.1.6)', 'load-dev-gameset', {
      path: 'Mods/GameSets/Default',
      version: '0.1.6',
    });
    rememberRecent('Spacebox Default (0.1.5.1)', 'load-dev-gameset');
    rememberRecent("olekkut's MechWorks", 'open-extension');

    const recent = loadRecent();
    expect(recent).toHaveLength(3);
    expect(recentEntryPath(recent[1]!)).toBe('Mods/GameSets/Default');
    expect(recentEntryPath(recent[2]!)).toBe('Mods/GameSets/Default');
    expect(recentEntryPath(recent[0]!)).toBe("Mods/Extensions/olekkut's MechWorks");
    expect(recentFormat('load-dev-gameset')).toBe('GAMESET');
    expect(parseRecentVersion({ label: 'Spacebox Default (0.1.6)' })).toBe('0.1.6');
    expect(parseRecentVersion({ label: 'Spacebox Default (0.1.5.1)' })).toBe('0.1.5.1');

    let selectedVer: '0.1.5.1' | '0.1.6' = '0.1.5.1';
    let sampleTriggeredWithVer = '';
    let recentClicked: RecentEntry | null = null;

    const bsRoot = (globalThis as unknown as { document: { createElement: (t: string) => MockElement } }).document.createElement('div');
    const bs = new Backstage(bsRoot as unknown as HTMLElement, {
      projectName: () => 'Untitled',
      hasSession: () => false,
      getNewModVersion: () => selectedVer,
      setNewModVersion: (v) => { selectedVer = v; },
      onNew: () => {},
      onSave: () => {},
      onSaveAs: () => {},
      onExport: () => {},
      onModProperties: () => {},
      onSample: (key) => {
        if (key === 'default') sampleTriggeredWithVer = selectedVer;
      },
      onRecent: (entry) => { recentClicked = entry; },
      listRecover: async () => [],
      onRestore: () => {},
      onDownload: () => {},
      onDelete: () => {},
      getUiScale: () => 1,
      setUiScale: () => {},
      getAutosave: () => true,
      setAutosave: () => {},
      getShowStart: () => true,
      setShowStart: () => {},
      shortcuts: () => [],
    });

    await bs.open('start');
    const paths = bsRoot.querySelectorAll('.bs-path').map((el) => el.textContent);
    expect(paths).toContain('Mods/GameSets/Default');
    expect(paths.some((p) => p.includes('Mods/Extensions/Spacebox Default'))).toBe(false);

    // Switch Start Hub Target Spacebox Version to 0.1.6 and click Spacebox Default GameSet
    const verSel = bsRoot.querySelector('#bs-target-version')!;
    verSel.value = '0.1.6';
    verSel.dispatchEvent({ type: 'change', target: verSel });
    expect(selectedVer).toBe('0.1.6');
    expect(bsRoot.innerHTML).toContain('Spacebox v0.1.6');

    bsRoot.querySelector('[data-bs-sample="default"]')?.click();
    expect(sampleTriggeredWithVer).toBe('0.1.6');

    await bs.open('start');
    bsRoot.querySelector('[data-bs-recent="1"]')?.click();
    expect((recentClicked as RecentEntry | null)?.label).toBe('Spacebox Default (0.1.5.1)');

    // WelcomeModal version selector & recent entry callback
    let welcomeActionTriggered: WelcomeAction | null = null;
    let welcomeRecentTriggered: RecentEntry | null = null;
    const wm = new WelcomeModal(
      (a) => { welcomeActionTriggered = a; },
      async () => false,
      {
        getVersion: () => selectedVer,
        setVersion: (v) => { selectedVer = v; },
        onRecent: (entry) => { welcomeRecentTriggered = entry; },
      },
    );
    await wm.open();
    const docBody = (globalThis as unknown as { document: { body: MockElement } }).document.body;
    const wmSel = docBody.querySelector('#welcome-target-version')!;
    expect(wmSel.value).toBe('0.1.6');
    wmSel.value = '0.1.5.1';
    wmSel.dispatchEvent({ type: 'change', target: wmSel });
    expect(selectedVer).toBe('0.1.5.1');
    expect(docBody.querySelector('#welcome-load-gameset-btn')?.textContent).toContain('v0.1.5.1');

    docBody.querySelector('[data-recent-idx="2"]')?.click();
    expect((welcomeRecentTriggered as RecentEntry | null)?.version).toBe('0.1.6');
    expect(welcomeActionTriggered).toBeNull();
  });

  it('3. Automatically detects 0.1.6 vs 0.1.5.1 on open across folders, zips, and content signals, updating Overview, Blocks & status bar', async () => {
    expect(detectTargetVersionFromWorkspace({ filePaths: ['Structures/derelict.json'] })).toMatchObject({
      versionId: '0.1.6',
      detected: true,
    });
    expect(detectTargetVersionFromWorkspace({ filePaths: ['Presets/default_start.json'] })).toMatchObject({
      versionId: '0.1.6',
      detected: true,
    });
    expect(detectTargetVersionFromWorkspace({ filePaths: ['Languages/en/blocks.json'] })).toMatchObject({
      versionId: '0.1.6',
      detected: true,
    });
    expect(detectTargetVersionFromWorkspace({ shipsJson: { MaxSpeed: 40, FuelPerThrust: 0.0058 } })).toMatchObject({
      versionId: '0.1.6',
      detected: true,
    });
    expect(detectTargetVersionFromWorkspace({ shipsJson: { MaxSpeed: 20 } })).toMatchObject({
      versionId: '0.1.5.1',
      detected: true,
    });
    expect(detectTargetVersionFromWorkspace({ blocks: [{ ID: 'airlock_1', Type: 'airlock' }] })).toMatchObject({
      versionId: '0.1.6',
      detected: true,
    });
    expect(detectTargetVersionFromWorkspace({ items: [{ ID: 'wrench_blade', Type: 'melee' }] })).toMatchObject({
      versionId: '0.1.6',
      detected: true,
    });
    expect(detectTargetVersionFromWorkspace({ mobs: [{ Id: 'sentry', Behaviour: 'guard' }] })).toMatchObject({
      versionId: '0.1.6',
      detected: true,
    });
    expect(detectTargetVersionFromWorkspace({ projectiles: [{ Emp: { Duration: 5 } }] })).toMatchObject({
      versionId: '0.1.6',
      detected: true,
    });

    const doc = (globalThis as unknown as { document: { createElement: (t: string) => MockElement; body: MockElement } }).document;
    const statusTargetEl = doc.createElement('span');
    statusTargetEl.id = 'status-target-ver';
    doc.body.appendChild(statusTargetEl);

    const store = new StudioStore();
    const syncFooter = () => {
      statusTargetEl.textContent = `Target: ${getVersionProfile(store.targetVersion).label}`;
    };
    store.subscribe((k) => {
      if (k === 'workspace' || k === 'meta') syncFooter();
    });
    syncFooter();

    const ovHost = doc.createElement('div');
    const blkHost = doc.createElement('div');
    const ovPanel = new OverviewPanel(ovHost as unknown as HTMLElement, store, noopCallbacks);
    const blkPanel = new BlocksPanel(blkHost as unknown as HTMLElement, store, noopCallbacks);
    ovPanel.mount();
    blkPanel.mount();

    // 1) Open an untagged Extension Mod containing a 0.1.6 assembler block + Structures/ file -> auto-switches to 0.1.6
    const mod016Ws = importWorkspaceFromFiles({
      'config.json': enc.encode(JSON.stringify({ ModId: 'auto_fac', ModName: 'Auto Factory', Version: '1.0.0', Extends: 'default' })),
      'Blocks/Machines/auto_assembler/auto_assembler.json': enc.encode(
        JSON.stringify({ ID: 'auto_assembler', Name: 'Auto Assembler', Type: 'assembler', Assembler: { Speed: 2 } }),
      ),
      'Structures/factory_outpost.json': enc.encode(JSON.stringify({ Size: { x: 4, y: 4, z: 4 } })),
    });
    expect(mod016Ws.targetVersion).toBe('0.1.6');
    store.replaceWorkspace(mod016Ws);

    expect(store.targetVersion).toBe('0.1.6');
    expect(statusTargetEl.textContent).toBe('Target: Spacebox 0.1.6');
    expect(ovHost.querySelector('#ov-target-version')?.value).toBe('0.1.6');
    expect(blkHost.querySelector('#blk-v016-section')).not.toBeNull();

    // 2) Now open a 0.1.5.1 GameSet (.zip via openFromFileList) AFTER 0.1.6 -> must auto-switch BACK to 0.1.5.1!
    const zip015Bytes = zipSync({
      'Default/config.json': enc.encode(JSON.stringify({ ModId: 'default', ModName: 'Default', Version: '0.1.5.1', Extends: 'empty' })),
      'Default/Blocks/Machines/furnace/furnace.json': enc.encode(JSON.stringify({ ID: 'furnace', Name: 'Furnace', Type: 'furnace' })),
    });
    const fakeZipList = [
      {
        name: 'default-0.1.5.1.zip',
        arrayBuffer: async () => zip015Bytes.buffer.slice(zip015Bytes.byteOffset, zip015Bytes.byteOffset + zip015Bytes.byteLength),
      },
    ] as unknown as FileList;
    await store.openFromFileList(fakeZipList);

    expect(store.targetVersion).toBe('0.1.5.1');
    expect(statusTargetEl.textContent).toBe('Target: Spacebox 0.1.5.1');
    expect(ovHost.querySelector('#ov-target-version')?.value).toBe('0.1.5.1');
    expect(blkHost.querySelector('#blk-v016-section')).toBeNull();

    // 3) Switching #ov-target-version on an untouched remote Default session invokes onSwitchRemoteDefaultVersion
    store.workspace.remoteDefaultVersion = '0.1.5.1';
    store.dirty = false;
    let switchedRemoteTo = '';
    store.onSwitchRemoteDefaultVersion = (ver) => { switchedRemoteTo = ver; };
    const ovSel = ovHost.querySelector('#ov-target-version')!;
    ovSel.value = '0.1.6';
    ovSel.dispatchEvent({ type: 'change', target: ovSel });
    expect(switchedRemoteTo).toBe('0.1.6');

    // 4) Multi-tab deduplication distinguishes Default (0.1.5.1) vs Default (0.1.6)
    const gs015 = importWorkspaceFromFiles({
      'config.json': enc.encode(JSON.stringify({ ModId: 'default', ModName: 'Default', Version: '0.1.5.1', Extends: 'empty' })),
      'Blocks/MetalBlocks/hull/hull.json': enc.encode(JSON.stringify({ ID: 'hull', Name: 'Hull', Type: 'block' })),
    });
    const gs016 = importWorkspaceFromFiles({
      'config.json': enc.encode(JSON.stringify({ ModId: 'default', ModName: 'Default', Version: '0.1.6', Extends: 'empty' })),
      'Blocks/Ships/Gyroscopes/gyro/gyro.json': enc.encode(JSON.stringify({ ID: 'gyro', Name: 'Gyro', Type: 'gyroscope' })),
    });
    const multiStore = new StudioStore();
    multiStore.replaceWorkspace(gs015);
    expect(multiStore.targetVersion).toBe('0.1.5.1');
    multiStore.openNextInNewTab = true;
    multiStore.replaceWorkspace(gs016);
    expect(multiStore.sessions).toHaveLength(2);
    expect(multiStore.targetVersion).toBe('0.1.6');
    expect(multiStore.dirty).toBe(false);
    expect(multiStore.sessions.map((t) => multiStore.sessionTitle(t))).toEqual([
      'Default (0.1.5.1)',
      'Default (0.1.6)',
    ]);

    ovPanel.destroy();
    blkPanel.destroy();
    statusTargetEl.remove();
  });

  it('4. Reports identical entity counts across Overview, ModHub sidebar badges, and toolbar for nested 0.1.6 GameSets', () => {
    const ws = importWorkspaceFromFiles({
      'config.json': enc.encode(JSON.stringify({ ModId: 'default', ModName: 'Default', Version: '0.1.6', Extends: 'empty' })),
      'Blocks/order.json': enc.encode(JSON.stringify(['hull_a', 'gyro_a', 'airlock_a'])),
      'Blocks/MetalBlocks/hull_a/hull_a.json': enc.encode(JSON.stringify({ ID: 'hull_a', Name: 'Hull A', Type: 'block', Textures: { Active: 'hull_a' } })),
      'Blocks/MetalBlocks/hull_a/hull_a.png': png1x1,
      'Blocks/MetalBlocks/hull_a/blueprint.json': enc.encode(JSON.stringify({ Product: { Item: 'hull_a', Quantity: 1 }, Ingredients: [{ Item: 'iron', Quantity: 1 }] })),
      'Blocks/Ships/Gyroscopes/gyro_a/gyro_a.json': enc.encode(JSON.stringify({ ID: 'gyro_a', Name: 'Gyro A', Type: 'gyroscope', Textures: { Active: 'gyro_a' } })),
      'Blocks/Ships/Gyroscopes/gyro_a/gyro_a.png': png1x1,
      'Blocks/Ships/Gyroscopes/gyro_a/blueprint.json': enc.encode(JSON.stringify({ Product: { Item: 'gyro_a', Quantity: 1 }, Ingredients: [{ Item: 'iron', Quantity: 2 }] })),
      'Blocks/Doors/airlock_a/airlock_a.json': enc.encode(JSON.stringify({ ID: 'airlock_a', Name: 'Airlock A', Type: 'airlock' })),
      'Items/order.json': enc.encode(JSON.stringify(['iron', 'cowboy_hat'])),
      'Items/Materials/iron/iron.json': enc.encode(JSON.stringify({ ID: 'iron', Name: 'Iron', Type: 'item', Sprite: 'iron' })),
      'Items/Materials/iron/iron.png': png1x1,
      'Items/Equipment/Hats/cowboy_hat/cowboy_hat.json': enc.encode(JSON.stringify({ ID: 'cowboy_hat', Name: 'Cowboy Hat', Type: 'equipment', Sprite: 'cowboy_hat' })),
      'Items/Equipment/Hats/cowboy_hat/cowboy_hat.png': png1x1,
      'Items/Equipment/Hats/cowboy_hat/blueprint.json': enc.encode(JSON.stringify({ Product: { Item: 'cowboy_hat', Quantity: 1 }, Ingredients: [{ Item: 'iron', Quantity: 1 }] })),
      'Projectiles/emp_bolt.json': enc.encode(JSON.stringify({ Speed: 30, Damage: 10, Emp: { Duration: 4 } })),
      'Mobs/security_guard.json': enc.encode(JSON.stringify({ Id: 'security_guard', Name: 'Security Guard', Behaviour: 'guard', Health: 120 })),
      'Recipes/furnace.json': enc.encode(JSON.stringify({ Type: 'furnace', Recipes: [] })),
      'Sounds/airlock_open.ogg': new Uint8Array([0x4f, 0x67, 0x67, 0x53]),
    });

    const store = new StudioStore();
    store.replaceWorkspace(ws);

    const doc = (globalThis as unknown as { document: { createElement: (t: string) => MockElement } }).document;
    const hubRoot = doc.createElement('div');
    const hub = new ModPackHubPanel(hubRoot as unknown as HTMLElement, store, noopCallbacks);
    hub.mount('overview');

    const wsCounts = computeWorkspaceCounts(ws);
    expect(wsCounts).toEqual(
      computeOverviewCounts({
        extendsMod: 'empty',
        modId: 'default',
        blocks: 3,
        items: 2,
        projectiles: 1,
        blueprints: 3,
        recipeTypes: 1,
        mobs: 1,
        sounds: 1,
        blockTextures: 2,
        itemSprites: 2,
      }),
    );

    // Overview metrics MUST equal Sidebar badges & Toolbar header counts (never +2 blocks or +blocks+4 items!)
    expect(hubRoot.querySelector('#ov-metric-blocks')?.textContent).toBe('3');
    expect(hubRoot.querySelector('#mh-nav-blocks')?.textContent).toBe('3');
    expect(hubRoot.querySelector('#mh-head-sub')?.textContent).toContain('3 blocks');

    expect(hubRoot.querySelector('#ov-metric-items')?.textContent).toBe('2');
    expect(hubRoot.querySelector('#mh-nav-items')?.textContent).toBe('2');

    expect(hubRoot.querySelector('#ov-metric-projectiles')?.textContent).toBe('1');
    expect(hubRoot.querySelector('#mh-nav-projectiles')?.textContent).toBe('1');

    expect(hubRoot.querySelector('#ov-metric-mobs')?.textContent).toBe('1');
    expect(hubRoot.querySelector('#mh-nav-mobs')?.textContent).toBe('1');

    expect(hubRoot.querySelector('#ov-metric-sounds')?.textContent).toBe('1');
    expect(hubRoot.querySelector('#mh-nav-sounds')?.textContent).toBe('1');

    const ovBp = Number(hubRoot.querySelector('#ov-metric-blueprints')?.textContent);
    const ovRec = Number(hubRoot.querySelector('#ov-metric-recipes')?.textContent);
    expect(ovBp).toBe(3);
    expect(ovRec).toBe(1);
    expect(hubRoot.querySelector('#mh-nav-recipes')?.textContent).toBe(String(ovBp + ovRec));

    hub.destroy();
  });
});
