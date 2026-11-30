import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fc from 'fast-check';
import { installMockDom } from './helpers/mock-dom';
import { escapeHtml } from '../src/core/syntax-highlight';
import { StudioStore } from '../src/ui/studio-store';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { TutorialsPanel } from '../src/ui/panels/tutorials-panel';
import { LootPanel } from '../src/ui/panels/loot-panel';
import { DisassemblyPanel } from '../src/ui/panels/disassembly-panel';
import { SoundsPanel } from '../src/ui/panels/sounds-panel';
import { GenerationPanel } from '../src/ui/panels/generation-panel';
import { AllFilesPanel } from '../src/ui/panels/all-files-panel';
import { PlayerPanel } from '../src/ui/panels/player-panel';
import { OverviewPanel } from '../src/ui/panels/overview-panel';
import { BlocksPanel } from '../src/ui/panels/blocks-panel';
import { ItemsPanel } from '../src/ui/panels/items-panel';
import { MobsPanel } from '../src/ui/panels/mobs-panel';
import { ItemPickerModal } from '../src/ui/components/item-picker-modal';
import { RawJsonEditorComponent } from '../src/ui/components/raw-json-editor';
import { DynamicParamsEditor } from '../src/ui/components/dynamic-params';
import { showInfoModal } from '../src/ui/components/menu-bar';
import { attachCommandPalette } from '../src/ui/components/command-palette';
import { openBlockWikiModal, openItemWikiModal, openMobWikiModal } from '../src/ui/components/wiki-modal';
import * as wikiModalModule from '../src/ui/components/wiki-modal';
import { saveWikiAddonPrefs, DEFAULT_WIKI_ADDON_PREFS } from '../src/core/wiki-prefs';

const XSS = '"><img class="xss-injected-probe" src="x" onerror="window.__xss=1">\'';

function createLocalStorageMock(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    key(i: number) {
      return [...map.keys()][i] ?? null;
    },
    removeItem(k: string) {
      map.delete(k);
    },
    setItem(k: string, v: string) {
      map.set(k, String(v));
    },
  };
}

function assertNoInjectedDom(root: { querySelectorAll: (sel: string) => { length: number } }, contextLabel: string): void {
  const probes = root.querySelectorAll('.xss-injected-probe');
  const handlers = root.querySelectorAll('[onerror], [onload], [onclick="window.__xss=1"]');
  expect(probes.length, `${contextLabel} injected .xss-injected-probe`).toBe(0);
  expect(handlers.length, `${contextLabel} injected inline event handler`).toBe(0);
}

const noopCallbacks: ModHubCallbacks = {
  onOpenInStudio: () => {},
  onOpenInShips: () => {},
  onStatus: () => {},
  onError: () => {},
};

describe('Wave 2B Commit 1: DOM XSS Escaping & External Wiki URL Scheme Sanitization', () => {
  let cleanupDom: () => void;
  let origLocalStorage: unknown;

  beforeEach(() => {
    origLocalStorage = (globalThis as Record<string, unknown>).localStorage;
    (globalThis as Record<string, unknown>).localStorage = createLocalStorageMock();
    cleanupDom = installMockDom();
  });

  afterEach(() => {
    cleanupDom();
    if (origLocalStorage === undefined) {
      delete (globalThis as Record<string, unknown>).localStorage;
    } else {
      (globalThis as Record<string, unknown>).localStorage = origLocalStorage;
    }
  });

  it('1. Escapes adversarial mod strings and search inputs across Tutorials, Loot, Disassembly, Sounds, and Generation panels', () => {
    const store = new StudioStore();

    // 1a. TutorialsPanel (including live #tut-step-text-in input preview)
    store.entities.tutorials.set(XSS, {
      Id: XSS,
      Name: XSS,
      Description: XSS,
      GameModes: [XSS],
      Order: 1,
      Chapters: [
        {
          Id: XSS,
          Title: XSS,
          Icon: XSS,
          Reward: [{ Item: XSS, Count: 1 }],
          Steps: [
            {
              Id: XSS,
              Title: XSS,
              Icon: XSS,
              Text: `Hello ${XSS} {item:evil_item}`,
              Hint: `Hint ${XSS}`,
              CompleteSound: XSS,
              Reward: [{ Item: XSS, Count: 1 }],
              Tasks: [
                { Type: 'press', Label: XSS, Action: XSS },
                { Type: 'place_block', Label: XSS, Block: XSS, Count: 1 },
                { Type: 'craft', Label: XSS, Item: XSS, Count: 1 },
                { Type: 'process', Label: XSS, Machine: XSS, Item: XSS, Count: 1 },
                { Type: 'equip', Label: XSS, Item: XSS, Slot: XSS },
                { Type: 'open_ui', Label: XSS, Window: XSS },
                { Type: 'toggle', Label: XSS, What: XSS, State: true },
              ],
            },
          ],
        },
      ],
    });
    store.entities.items.set('evil_item', { ID: 'evil_item', Name: XSS, Type: 'item', Category: XSS, ShotSound: XSS });

    const tutHost = document.createElement('div');
    document.body.appendChild(tutHost);
    const tutPanel = new TutorialsPanel(tutHost, store, noopCallbacks);
    tutPanel.mount();
    assertNoInjectedDom(tutHost, 'TutorialsPanel initial step mount');

    const stepTextIn = tutHost.querySelector('#tut-step-text-in') as HTMLTextAreaElement | null;
    expect(stepTextIn).not.toBeNull();
    stepTextIn!.value = `Live typing ${XSS}`;
    stepTextIn!.dispatchEvent({ type: 'input' } as unknown as Event);
    assertNoInjectedDom(tutHost, 'TutorialsPanel live #tut-step-text-in input');
    tutPanel.destroy();

    // 1b. LootPanel (table IDs, entry IDs, search query, single & multi-roll simulator)
    store.entities.lootTables.clear();
    store.entities.lootTables.set(XSS, [{ ID: XSS, Probability: 100, MinCount: 1, MaxCount: 2 }]);
    const lootHost = document.createElement('div');
    document.body.appendChild(lootHost);
    const lootPanel = new LootPanel(lootHost, store, noopCallbacks);
    lootPanel.mount();
    assertNoInjectedDom(lootHost, 'LootPanel initial mount');

    const rollBtn = lootHost.querySelector('#lt-sim-roll-btn') as HTMLElement | null;
    rollBtn?.click();
    const multiBtn = lootHost.querySelector('#lt-sim-multitrial-btn') as HTMLElement | null;
    multiBtn?.click();
    assertNoInjectedDom(lootHost, 'LootPanel simulator drops');

    const ltSearch = lootHost.querySelector('#lt-search-in') as HTMLInputElement | null;
    expect(ltSearch).not.toBeNull();
    ltSearch!.value = XSS;
    ltSearch!.dispatchEvent({ type: 'input' } as unknown as Event);
    assertNoInjectedDom(lootHost, 'LootPanel #lt-search-in');
    lootPanel.destroy();

    // 1c. DisassemblyPanel (Item ID, Products, calculated return preview, search query)
    store.entities.disassemblyConfig = {
      DefaultReturnPercent: 50,
      DefaultDurationSec: 5,
      Items: [
        {
          Item: XSS,
          InputQuantity: 1,
          Products: [{ Item: XSS, Quantity: 2 }],
        },
      ],
    };
    const disHost = document.createElement('div');
    document.body.appendChild(disHost);
    const disPanel = new DisassemblyPanel(disHost, store, noopCallbacks);
    disPanel.mount();
    assertNoInjectedDom(disHost, 'DisassemblyPanel initial mount');

    const disSearch = disHost.querySelector('#dis-search-in') as HTMLInputElement | null;
    expect(disSearch).not.toBeNull();
    disSearch!.value = XSS;
    disSearch!.dispatchEvent({ type: 'input' } as unknown as Event);
    assertNoInjectedDom(disHost, 'DisassemblyPanel #dis-search-in');
    disPanel.destroy();

    // 1d. SoundsPanel (paths, sound keys, cross-reference entity IDs)
    store.entities.soundFiles.set(`Sounds/Custom/${XSS}.ogg`, new Uint8Array([0x4f, 0x67, 0x67, 0x53]));
    store.entities.items.set(XSS, { ID: XSS, Name: XSS, Type: 'weapon', ReloadTime: 0.5, Projectile: 'laser', ShotSound: XSS });
    store.entities.soundMappings.set(XSS, [`Sounds/Custom/${XSS}.ogg`]);
    const sndHost = document.createElement('div');
    document.body.appendChild(sndHost);
    const sndPanel = new SoundsPanel(sndHost, store, noopCallbacks);
    sndPanel.mount();
    assertNoInjectedDom(sndHost, 'SoundsPanel mount');
    sndPanel.destroy();

    // 1e. GenerationPanel (asteroids, layers, veins, biome map seed/legend, biomes, generator settings)
    store.entities.asteroids.clear();
    store.entities.asteroids.set(XSS, {
      Id: XSS,
      Name: XSS,
      MinRadius: 8,
      MaxRadius: 16,
      DensityThreshold: 120,
      NoiseOctaves: 3,
      NoiseScale: 0.08,
      Layers: [
        {
          Name: XSS,
          FillBlockID: XSS,
          Ratio: 1,
          Veins: [{ BlockId: XSS, SpawnChance: 25, MinVeinSize: 1, MaxVeinSize: 3 }],
        },
      ],
    });
    store.entities.biomes.clear();
    store.entities.biomes.set(XSS, {
      Id: XSS,
      Name: XSS,
      SpawnChance: 100,
      DebugColor: `#ff0000${XSS}`,
      Asteroids: { [XSS]: 100 },
    });
    store.entities.generatorSettings = {
      MinAsteroidsInSector: 4,
      MaxAsteroidsInSector: 8,
      RejectionSamples: 10,
      MinDistanceBetweenAsteroids: 50,
      BiomesMapNoiseFrequency: 0.01,
      Biomes: [XSS],
      FallbackBiome: XSS,
    };

    const genHost = document.createElement('div');
    document.body.appendChild(genHost);
    const genPanel = new GenerationPanel(genHost, store, noopCallbacks);
    genPanel.render();
    assertNoInjectedDom(genHost, 'GenerationPanel asteroids subtab');

    genPanel.setSubTab('biome_map');
    const mapSeed = genHost.querySelector('#gen-map-seed') as HTMLInputElement | null;
    if (mapSeed) {
      mapSeed.value = `${XSS}'`;
      mapSeed.dispatchEvent({ type: 'input' } as unknown as Event);
    }
    genPanel.render();
    assertNoInjectedDom(genHost, 'GenerationPanel biome_map subtab');

    genPanel.setSubTab('biomes');
    assertNoInjectedDom(genHost, 'GenerationPanel biomes subtab');

    genPanel.setSubTab('generator_settings');
    assertNoInjectedDom(genHost, 'GenerationPanel generator_settings subtab');
    genPanel.destroy();
  });

  it('2. Escapes untrusted titles, IDs, extensions, and colors across shared modals, command palette, AllFilesPanel, and PlayerPanel', () => {
    const store = new StudioStore();

    // 2a. ItemPickerModal (options.title + currentId)
    store.entities.items.set(XSS, { ID: XSS, Name: XSS, Type: 'item', Category: XSS });
    const modal = new ItemPickerModal({ store, title: XSS, currentId: XSS });
    void modal.open();
    assertNoInjectedDom(document.body, 'ItemPickerModal');
    modal.destroy();

    // 2b. RawJsonEditorComponent (options.title + options.filePath)
    const rawModal = new RawJsonEditorComponent({
      title: XSS,
      filePath: XSS,
      initialValue: { ok: true },
      isModal: true,
    });
    rawModal.open();
    assertNoInjectedDom(document.body, 'RawJsonEditorComponent');
    rawModal.destroy();

    // 2c. DynamicParamsEditor (title)
    const dynHost = document.createElement('div');
    document.body.appendChild(dynHost);
    const dyn = new DynamicParamsEditor({
      container: dynHost,
      title: XSS,
      target: { [XSS]: XSS },
    });
    dyn.mount();
    assertNoInjectedDom(dynHost, 'DynamicParamsEditor');

    // 2d. showInfoModal (title)
    showInfoModal(XSS, '<div>Safe body</div>');
    assertNoInjectedDom(document.body, 'showInfoModal');
    document.querySelector('#app-info-modal')?.remove();

    // 2e. attachCommandPalette (double quotes & tags in label/hint)
    const cmdInput = document.createElement('input');
    const cmdResults = document.createElement('div');
    document.body.appendChild(cmdInput);
    document.body.appendChild(cmdResults);
    attachCommandPalette(cmdInput, cmdResults, () => [
      { id: 'xss', label: XSS, hint: XSS, run: () => {} },
    ]);
    cmdInput.dispatchEvent({ type: 'focus' } as unknown as Event);
    assertNoInjectedDom(cmdResults, 'CommandPalette');

    // 2f. AllFilesPanel (hostile file extension)
    store.entities.rawFiles.set(`Custom/evil.${XSS}`, new Uint8Array([0, 1, 2, 3]));
    const filHost = document.createElement('div');
    document.body.appendChild(filHost);
    const filPanel = new AllFilesPanel(filHost, store, noopCallbacks);
    filPanel.render();
    const evilRow = Array.from(filHost.querySelectorAll('.fil-tree-file')).find((el: Element) => (el as HTMLElement).dataset.path?.includes('Custom/evil.'));
    if (evilRow) (evilRow as HTMLElement).click();
    assertNoInjectedDom(filHost, 'AllFilesPanel hostile extension');
    filPanel.destroy();

    // 2g. PlayerPanel (hostile GameMode TagColor)
    store.entities.gameModes = [
      { Id: 3, Key: 'evil_mode', Name: XSS, Base: 'survival', Tag: 'EVL', TagColor: `#4E9A4A${XSS}`, Rules: {} },
    ];
    const plHost = document.createElement('div');
    document.body.appendChild(plHost);
    const plPanel = new PlayerPanel(plHost, store, noopCallbacks);
    plPanel.mount();
    const modesTab = plHost.querySelector('[data-subtab="modes"]') as HTMLElement | null;
    modesTab?.click();
    assertNoInjectedDom(plHost, 'PlayerPanel TagColor');
    plPanel.destroy();
  });

  it('3. Blocks javascript:, data:, and vbscript: wiki baseUrl schemes across wiki-modal and Overview/Blocks/Items/Mobs panels', () => {
    const sanitizeFn = (wikiModalModule as unknown as { sanitizeExternalHttpUrl?: (u: string) => string | null }).sanitizeExternalHttpUrl;
    expect(typeof sanitizeFn).toBe('function');
    expect(sanitizeFn!('javascript:alert(1)')).toBeNull();
    expect(sanitizeFn!('  JaVaScRiPt:alert(document.domain)//')).toBeNull();
    expect(sanitizeFn!('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeFn!('vbscript:msgbox(1)')).toBeNull();
    expect(sanitizeFn!('https://spacebox.miraheze.org/wiki/Iron_Ore')).toBe('https://spacebox.miraheze.org/wiki/Iron_Ore');

    saveWikiAddonPrefs({
      ...DEFAULT_WIKI_ADDON_PREFS,
      enabled: true,
      scope: 'all',
      showListLinks: true,
      activePresetId: 'evil_preset',
      customPresets: [
        {
          id: 'evil_preset',
          name: 'Evil Preset',
          baseUrl: 'javascript:alert(1)//',
          blockTemplate: 'BlockInfobox',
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
    });

    const store = new StudioStore();
    store.entities.items.set('laser_rifle', { ID: 'laser_rifle', Name: 'Laser Rifle', Type: 'weapon', ReloadTime: 0.4, Projectile: 'laser' });
    store.entities.itemOrder = ['laser_rifle'];

    // Wiki modals
    openBlockWikiModal(store, store.workspace.projects[0]!);
    for (const a of Array.from(document.body.querySelectorAll('#app-wiki-modal a'))) {
      const href = (a as unknown as { attributes?: Record<string, string> }).attributes?.href ?? '';
      expect(href.startsWith('http://') || href.startsWith('https://')).toBe(true);
    }
    document.querySelector('#app-wiki-modal')?.remove();

    openItemWikiModal(store, 'laser_rifle', store.entities.items.get('laser_rifle')!);
    for (const a of Array.from(document.body.querySelectorAll('#app-wiki-modal a'))) {
      const href = (a as unknown as { attributes?: Record<string, string> }).attributes?.href ?? '';
      expect(href.startsWith('http://') || href.startsWith('https://')).toBe(true);
    }
    document.querySelector('#app-wiki-modal')?.remove();

    // Panels with wiki links
    const ovHost = document.createElement('div');
    const ovPanel = new OverviewPanel(ovHost, store, noopCallbacks);
    ovPanel.render();
    expect(Array.from(ovHost.querySelectorAll('a')).every((a: Element) => {
      const h = (a as unknown as { attributes?: Record<string, string> }).attributes?.href ?? '';
      return h.startsWith('http://') || h.startsWith('https://');
    })).toBe(true);
    ovPanel.destroy();

    const blkHost = document.createElement('div');
    const blkPanel = new BlocksPanel(blkHost, store, noopCallbacks);
    blkPanel.render();
    expect(blkHost.querySelectorAll('a.dcc-wiki-link').length).toBe(0);
    blkPanel.destroy();

    const itHost = document.createElement('div');
    const itPanel = new ItemsPanel(itHost, store, noopCallbacks);
    itPanel.mount();
    expect(itHost.querySelectorAll('a.dcc-wiki-link').length).toBe(0);
    itPanel.destroy();

    const mobHost = document.createElement('div');
    const mobPanel = new MobsPanel(mobHost, store, noopCallbacks);
    mobPanel.mount();
    expect(mobHost.querySelectorAll('a.dcc-wiki-link').length).toBe(0);
    mobPanel.destroy();
  });

  it('4. Deterministic fast-check property: escapeHtml neutralizes all HTML/attribute breakouts and sanitizeExternalHttpUrl permits only http(s)', () => {
    const sanitizeFn = (wikiModalModule as unknown as { sanitizeExternalHttpUrl?: (u: string) => string | null }).sanitizeExternalHttpUrl;
    expect(typeof sanitizeFn).toBe('function');

    const hostileArb = fc.string({
      unit: fc.constantFrom('<', '>', '&', '"', "'", '/', '=', ' ', 'a', 'i', 'm', 'g', ':', ';', '\n', '\t'),
      minLength: 0,
      maxLength: 60,
    });

    fc.assert(
      fc.property(hostileArb, (raw) => {
        const escaped = escapeHtml(raw);
        expect(/[&<>"']/.test(escaped.replace(/&(amp|lt|gt|quot|#39);/g, ''))).toBe(false);

        const host = document.createElement('div');
        host.innerHTML = `<div data-val="${escaped}" title='${escaped}'>${escaped}</div><input value="${escaped}" />`;
        expect(host.children.length).toBe(2);
      }),
      { seed: 20261130, numRuns: 150 },
    );

    const schemeArb = fc.tuple(
      fc.constantFrom('javascript:', 'data:', 'vbscript:', 'file:', 'blob:', 'JAVASCRIPT:', '  javascript:', 'https://example.org/', 'http://127.0.0.1:5173/'),
      hostileArb,
    );

    fc.assert(
      fc.property(schemeArb, ([prefix, tail]) => {
        const out = sanitizeFn!(`${prefix}${tail}`);
        if (out !== null) {
          expect(out.startsWith('http://') || out.startsWith('https://')).toBe(true);
        }
      }),
      { seed: 20261130, numRuns: 150 },
    );
  });
});
