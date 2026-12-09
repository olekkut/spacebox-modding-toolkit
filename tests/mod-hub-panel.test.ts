import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ModPackHubPanel, type ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import type { AsteroidConfig, BiomeConfig, GeneratorSettings } from '../src/core/generation';

describe('ModPackHubPanel Integration & Lifecycle Tests', () => {
  let cleanupDom: () => void;
  let root: MockElement;
  let store: StudioStore;

  const cb: ModHubCallbacks = {
    onStatus: () => {},
    onError: () => {},
    onOpenInStudio: () => {},
    onOpenInShips: () => {},
  };

  beforeEach(() => {
    cleanupDom = installMockDom();
    root = (globalThis as any).document.createElement('div');
    store = new StudioStore();
    store.workspace.modId = 'test_mod';
    store.workspace.modName = 'Test Mod';
    store.workspace.version = '1.0.0';
    store.workspace.author = 'Tester';
  });

  afterEach(() => {
    cleanupDom();
  });

  it('1. Mounts ModPackHubPanel and instantiates OverviewPanel in #mh-sec-overview without legacy M1 HTML', () => {
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('overview');

    // Overview panel should be mounted and active
    expect(hub.sectionPanel('overview')).not.toBeNull();
    const ovModId = root.querySelector('#ov-mod-id');
    expect(ovModId).toBeDefined();

    // Legacy M1 elements must not exist
    expect(root.querySelector('#mh-ov-form')).toBeNull();
    expect(root.querySelector('#mh-cfg-modid')).toBeNull();

    hub.destroy();
  });

  it('2. Navigates to blocks section and mounts BlocksPanel in #mh-sec-blocks without legacy M1 HTML', () => {
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('blocks');

    // Blocks panel should be mounted
    expect(hub.sectionPanel('blocks')).not.toBeNull();
    const blkSelect = root.querySelector('#blk-select');
    expect(blkSelect).toBeDefined();

    // Legacy M1 elements must not exist
    expect(root.querySelector('#mh-b-form')).toBeNull();
    expect(root.querySelector('#mh-b-id')).toBeNull();

    hub.destroy();
  });

  it('3. Navigates to atlases section and mounts AtlasesPanel in #mh-sec-atlases without legacy M1 HTML', () => {
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('atlases');

    // Atlases panel should be mounted
    expect(hub.sectionPanel('atlases')).not.toBeNull();
    const atlRecompile = root.querySelector('#atl-recompile-btn');
    expect(atlRecompile).toBeDefined();

    // Legacy M1 elements must not exist
    expect(root.querySelector('#mh-a-layers')).toBeNull();

    hub.destroy();
  });

  it('4. Navigates to files section and mounts AllFilesPanel in #mh-sec-files without legacy M1 HTML', () => {
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('files');

    // AllFiles panel should be mounted
    expect(hub.sectionPanel('files')).not.toBeNull();
    const filTree = root.querySelector('#fil-tree-container');
    expect(filTree).toBeDefined();

    // Legacy M1 elements must not exist
    expect(root.querySelector('#mh-f-list')).toBeNull();

    hub.destroy();
  });

  it('5. Synchronizes all Milestone 4 entities in prepareWorkspaceWithEntities to prevent data loss', () => {
    const hub = new ModPackHubPanel(root as any, store, cb);

    // Populate M4 entities in store
    const dummyAsteroid: AsteroidConfig = {
      Id: 'asteroid_dense_iron',
      Name: 'Dense Iron Asteroid',
      MinRadius: 20,
      MaxRadius: 80,
      DensityThreshold: 40,
      NoiseOctaves: 4,
      NoiseScale: 0.05,
      Layers: [
        {
          FillBlockID: 'iron_ore',
          Ratio: 1.0,
        },
      ],
    };
    store.entities.asteroids.set('asteroid_dense_iron', dummyAsteroid);

    const dummyBiome: BiomeConfig = {
      Id: 'biome_crystal_caves',
      Name: 'Crystal Caves',
      SpawnChance: 25,
      Asteroids: {
        asteroid_dense_iron: 100,
      },
    };
    store.entities.biomes.set('biome_crystal_caves', dummyBiome);

    const dummyGenSettings: GeneratorSettings = {
      MinAsteroidsInSector: 5,
      MaxAsteroidsInSector: 20,
      RejectionSamples: 30,
      MinDistanceBetweenAsteroids: 150,
      BiomesMapNoiseFrequency: 0.02,
      Biomes: ['biome_crystal_caves'],
      FallbackBiome: 'biome_crystal_caves',
    };
    store.entities.generatorSettings = dummyGenSettings;

    const dummySound = new Uint8Array([0x4f, 0x67, 0x67, 0x53]); // OggS
    store.entities.soundFiles.set('Sounds/Weapons/laser.ogg', dummySound);

    const dummyRaw = new Uint8Array([1, 2, 3, 4]);
    store.entities.rawFiles.set('Custom/script.lua', dummyRaw);

    const ws = (hub as any).prepareWorkspaceWithEntities(store.workspace);

    expect(ws.asteroids).toBeDefined();
    expect(ws.asteroids.get('asteroid_dense_iron')).toEqual(dummyAsteroid);

    expect(ws.biomes).toBeDefined();
    expect(ws.biomes.get('biome_crystal_caves')).toEqual(dummyBiome);

    expect(ws.generatorSettings).toEqual(dummyGenSettings);

    expect(ws.soundFiles).toBeDefined();
    expect(ws.soundFiles.get('Sounds/Weapons/laser.ogg')).toEqual(dummySound);

    expect(ws.rawFiles).toBeDefined();
    expect(ws.rawFiles.get('Custom/script.lua')).toEqual(dummyRaw);

    expect(ws.extraFiles).toBeDefined();
    expect(ws.extraFiles.get('Custom/script.lua')).toEqual(dummyRaw);

    hub.destroy();
  });

  it('6. Supports sequential navigation and full destroy lifecycle', () => {
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount();

    hub.setSection('blocks');
    expect(hub.sectionPanel('blocks')).not.toBeNull();

    hub.setSection('generation');
    expect(hub.sectionPanel('generation')).not.toBeNull();

    hub.setSection('ships');
    expect(root.querySelector('#ships-cfg-create-btn')).not.toBeNull();

    hub.setSection('sounds');
    expect(hub.sectionPanel('sounds')).not.toBeNull();

    hub.setSection('atlases');
    expect(hub.sectionPanel('atlases')).not.toBeNull();

    hub.setSection('files');
    expect(hub.sectionPanel('files')).not.toBeNull();

    hub.setSection('overview');
    expect(hub.sectionPanel('overview')).not.toBeNull();

    expect(() => hub.destroy()).not.toThrow();
  });
});
