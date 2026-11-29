import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const created = vi.hoisted(() => ({ count: 0 }));
vi.mock('../src/ui/preview/preview-utils', async (orig) => {
  const real = await orig<typeof import('../src/ui/preview/preview-utils')>();
  return { ...real, safeCreateRenderer: () => { created.count++; return null; } };
});

import { ProjectilePreview } from '../src/ui/preview/projectile-preview';
import { ProjectilesPanel } from '../src/ui/panels/projectiles-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom } from './helpers/mock-dom';

describe('ProjectilePreview', () => {
  let cleanup: () => void;
  beforeEach(() => { cleanup = installMockDom(); created.count = 0; });
  afterEach(() => cleanup());

  it('clamps RicochetAngle, Thickness and Length instead of producing NaN geometry', () => {
    const el = (globalThis as any).document.createElement('div');
    const pv = new ProjectilePreview(el);
    const proj: any = { Speed: 10, MaxTravelDistance: 50, Damage: 1, RicochetAngle: Number.NaN, Thickness: Infinity, Length: -5 };
    expect(() => pv.update(proj)).not.toThrow();
    expect(proj.RicochetAngle).toBe(0);
    proj.RicochetAngle = 5000;
    pv.update(proj);
    expect(proj.RicochetAngle).toBe(90);
    pv.dispose();
  });

  it('keeps one WebGL context while RicochetAngle is edited repeatedly', () => {
    const store = new StudioStore();
    store.entities.projectiles.set('p', { Speed: 20, MaxTravelDistance: 80, Damage: 10, RicochetAngle: 15 } as any);
    const container = (globalThis as any).document.createElement('div');
    const panel = new ProjectilesPanel(container as any, store, { onStatus() {}, onError() {}, onOpenInStudio() {}, onOpenInShips() {} } as any);
    panel.mount();
    const input = container.querySelector('#pr-ric-angle-in') as any;
    expect(input).toBeTruthy();
    for (const v of ['20', '45', '90', '7']) {
      input.value = v;
      input.dispatchEvent({ type: 'change' } as any);
    }
    expect(created.count).toBe(1);
    expect(store.entities.projectiles.get('p')?.RicochetAngle).toBe(7);
    panel.destroy();
  });
});
