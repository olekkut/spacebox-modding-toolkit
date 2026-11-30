import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GenerationPanel } from '../src/ui/panels/generation-panel';
import { AsteroidPreview } from '../src/ui/preview/asteroid-preview';
import { StudioStore } from '../src/ui/studio-store';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { installMockDom, MockElement } from './helpers/mock-dom';

const noopCallbacks: ModHubCallbacks = {
  onStatus: () => {},
  onError: () => {},
  onOpenInStudio: () => {},
  onOpenInShips: () => {},
};

describe('Wave 2A Commit 3: GenerationPanel Wiring, ID Renames, Undo/Redo, and WebGL Reuse', () => {
  let cleanupDom: () => void;
  let host: MockElement;
  let store: StudioStore;

  beforeEach(() => {
    cleanupDom = installMockDom();
    host = document.createElement('div') as unknown as MockElement;
    store = new StudioStore();
    store.loadBlankMod();
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('1. Wires all 12 previously dead Asteroid, Layer, and Vein controls with undo/redo support', () => {
    const panel = new GenerationPanel(host as unknown as HTMLElement, store, noopCallbacks);
    panel.mount();

    const astId = Array.from(store.entities.asteroids.keys())[0]!;

    const octIn = host.querySelector('#gen-ast-octaves')!;
    octIn.value = '5';
    octIn.dispatchEvent({ type: 'input' });
    expect(store.entities.asteroids.get(astId)!.NoiseOctaves).toBe(5);

    const scaleIn = host.querySelector('#gen-ast-scale')!;
    scaleIn.value = '0.25';
    scaleIn.dispatchEvent({ type: 'input' });
    expect(store.entities.asteroids.get(astId)!.NoiseScale).toBeCloseTo(0.25, 5);

    const cavChk = host.querySelector('#gen-ast-cavities')!;
    cavChk.checked = false;
    cavChk.dispatchEvent({ type: 'change' });
    expect(store.entities.asteroids.get(astId)!.HasCavities).toBe(false);

    const oresChk = host.querySelector('#gen-ast-ores')!;
    oresChk.checked = false;
    oresChk.dispatchEvent({ type: 'change' });
    expect(store.entities.asteroids.get(astId)!.HasOreDeposits).toBe(false);

    const wormsChk = host.querySelector('#gen-ast-worms')!;
    wormsChk.checked = true;
    wormsChk.dispatchEvent({ type: 'change' });
    expect(store.entities.asteroids.get(astId)!.UsePerlinWorms).toBe(true);

    // Layer controls (#0)
    const layerNameIn = host.querySelector('.gen-layer-name[data-idx="0"]')!;
    layerNameIn.value = 'Outer Regolith';
    layerNameIn.dispatchEvent({ type: 'change' });
    expect(store.entities.asteroids.get(astId)!.Layers[0]!.Name).toBe('Outer Regolith');

    const layerFillIn = host.querySelector('.gen-layer-fill[data-idx="0"]')!;
    layerFillIn.value = 'cobalt_rock';
    layerFillIn.dispatchEvent({ type: 'change' });
    expect(store.entities.asteroids.get(astId)!.Layers[0]!.FillBlockID).toBe('cobalt_rock');

    const layerRatioIn = host.querySelector('.gen-layer-ratio[data-idx="0"]')!;
    layerRatioIn.value = '0.75';
    layerRatioIn.dispatchEvent({ type: 'change' });
    expect(store.entities.asteroids.get(astId)!.Layers[0]!.Ratio).toBeCloseTo(0.75, 5);

    // Vein controls (#0 on layer #0)
    const veinBlockIn = host.querySelector('.gen-vein-block[data-vidx="0"]')!;
    veinBlockIn.value = 'uranium_ore';
    veinBlockIn.dispatchEvent({ type: 'change' });
    expect(store.entities.asteroids.get(astId)!.Layers[0]!.Veins![0]!.BlockId).toBe('uranium_ore');

    const veinChanceIn = host.querySelector('.gen-vein-chance[data-vidx="0"]')!;
    veinChanceIn.value = '65';
    veinChanceIn.dispatchEvent({ type: 'change' });
    expect(store.entities.asteroids.get(astId)!.Layers[0]!.Veins![0]!.SpawnChance).toBe(65);

    const veinMinIn = host.querySelector('.gen-vein-minsize[data-vidx="0"]')!;
    veinMinIn.value = '4';
    veinMinIn.dispatchEvent({ type: 'change' });
    expect(store.entities.asteroids.get(astId)!.Layers[0]!.Veins![0]!.MinVeinSize).toBe(4);

    const veinMaxIn = host.querySelector('.gen-vein-maxsize[data-vidx="0"]')!;
    veinMaxIn.value = '9';
    veinMaxIn.dispatchEvent({ type: 'change' });
    expect(store.entities.asteroids.get(astId)!.Layers[0]!.Veins![0]!.MaxVeinSize).toBe(9);

    // Undo reverts last vein MaxVeinSize edit cleanly
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.asteroids.get(astId)!.Layers[0]!.Veins![0]!.MaxVeinSize).not.toBe(9);
    expect(store.redo('mod')).toBe(true);
    expect(store.entities.asteroids.get(astId)!.Layers[0]!.Veins![0]!.MaxVeinSize).toBe(9);

    panel.destroy();
  });

  it('2. Wires all 4 previously dead Biome & Generator Settings controls with undo/redo', () => {
    const panel = new GenerationPanel(host as unknown as HTMLElement, store, noopCallbacks);
    panel.mount();

    panel.setSubTab('biomes');
    const bioId = Array.from(store.entities.biomes.keys())[0]!;

    const densIn = host.querySelector('#gen-b-density')!;
    densIn.value = '1.6';
    densIn.dispatchEvent({ type: 'input' });
    expect(store.entities.biomes.get(bioId)!.Density).toBeCloseTo(1.6, 5);

    const oreMultIn = host.querySelector('#gen-b-oremult')!;
    oreMultIn.value = '2.4';
    oreMultIn.dispatchEvent({ type: 'input' });
    expect(store.entities.biomes.get(bioId)!.OreMultiplier).toBeCloseTo(2.4, 5);

    expect(store.undo('mod')).toBe(true);
    expect(store.entities.biomes.get(bioId)!.OreMultiplier).toBeCloseTo(1.0, 5);

    panel.setSubTab('generator_settings');
    const minDistIn = host.querySelector('#gen-set-mindist')!;
    minDistIn.value = '140';
    minDistIn.dispatchEvent({ type: 'input' });
    expect(store.entities.generatorSettings!.MinDistanceBetweenAsteroids).toBe(140);

    const freqIn = host.querySelector('#gen-set-noisefreq')!;
    freqIn.value = '0.0045';
    freqIn.dispatchEvent({ type: 'input' });
    expect(store.entities.generatorSettings!.BiomesMapNoiseFrequency).toBeCloseTo(0.0045, 6);

    expect(store.undo('mod')).toBe(true);
    expect(store.entities.generatorSettings!.BiomesMapNoiseFrequency).toBeCloseTo(0.002, 6);

    panel.destroy();
  });

  it('3. Re-keys asteroids and biomes maps on ID rename and undoes rename atomically in one step', () => {
    const panel = new GenerationPanel(host as unknown as HTMLElement, store, noopCallbacks);
    panel.mount();

    const origAstId = Array.from(store.entities.asteroids.keys())[0]!;
    const astIdIn = host.querySelector('#gen-ast-id')!;
    astIdIn.value = 'metallic_giant';
    astIdIn.dispatchEvent({ type: 'change' });

    expect(store.entities.asteroids.has('metallic_giant')).toBe(true);
    expect(store.entities.asteroids.has(origAstId)).toBe(false);
    expect(store.entities.asteroids.get('metallic_giant')!.Id).toBe('metallic_giant');

    expect(store.undo('mod')).toBe(true);
    expect(store.entities.asteroids.has(origAstId)).toBe(true);
    expect(store.entities.asteroids.has('metallic_giant')).toBe(false);

    // Biome ID rename
    panel.setSubTab('biomes');
    const origBioId = Array.from(store.entities.biomes.keys())[0]!;
    const bioIdIn = host.querySelector('#gen-b-id')!;
    bioIdIn.value = 'deep_nebula';
    bioIdIn.dispatchEvent({ type: 'change' });

    expect(store.entities.biomes.has('deep_nebula')).toBe(true);
    expect(store.entities.biomes.has(origBioId)).toBe(false);
    expect(store.entities.biomes.get('deep_nebula')!.Id).toBe('deep_nebula');

    expect(store.undo('mod')).toBe(true);
    expect(store.entities.biomes.has(origBioId)).toBe(true);
    expect(store.entities.biomes.has('deep_nebula')).toBe(false);

    panel.destroy();
  });

  it('4. Reuses AsteroidPreview via attachTo across repeated edits instead of destroying/recreating WebGL previews', () => {
    const disposeSpy = vi.spyOn(AsteroidPreview.prototype, 'dispose');
    const panel = new GenerationPanel(host as unknown as HTMLElement, store, noopCallbacks);
    panel.mount();

    expect(disposeSpy).toHaveBeenCalledTimes(0);

    // Repeated keystrokes / parameter edits must attach the existing AsteroidPreview rather than disposing it
    for (const label of ['R', 'Ro', 'Roc', 'Rock', 'Rocky']) {
      const nameIn = host.querySelector('#gen-ast-name')!;
      nameIn.value = label;
      nameIn.dispatchEvent({ type: 'input' });
    }
    expect(disposeSpy).toHaveBeenCalledTimes(0);

    panel.destroy();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
  });
});
