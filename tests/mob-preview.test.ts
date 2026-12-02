import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { resolveMobAsset } from '../src/core/mobs';
import { parseObjToStudioMesh } from '../src/core/model-studio';
import { importWorkspaceFromFiles } from '../src/core/studio-workspace';
import { local } from './local-paths';

const enc = (s: string) => new TextEncoder().encode(s);

describe('mob assets', () => {
  it('resolves the mob Model/Texture reference against stored asset paths', () => {
    const assets = new Map<string, Uint8Array>([
      ['Resources/Models/Mobs/mineral_parasite.obj', enc('o a')],
      ['Resources/Textures/Mobs/mineral_parasite.png', enc('png')],
    ]);
    expect(resolveMobAsset(assets, 'Resources/Models/Mobs/mineral_parasite.obj')).toBeDefined();
    expect(resolveMobAsset(assets, 'Models/Mobs/mineral_parasite.obj')).toBeDefined();
    expect(resolveMobAsset(assets, 'mineral_parasite.png')).toBeDefined();
    expect(resolveMobAsset(assets, 'nope.obj')).toBeUndefined();
    expect(resolveMobAsset(assets, undefined)).toBeUndefined();
  });

  it('keeps Resources mob model and texture files in mobAssets when importing', () => {
    const ws = importWorkspaceFromFiles({
      'config.json': enc('{"ModId":"t"}'),
      'Blocks/A/a/a.json': enc('{"ID":"a"}'),
      'Mobs/m.json': enc('{"Id":"m","Model":"Resources/Models/Mobs/m.obj","Texture":"Resources/Textures/Mobs/m.png"}'),
      'Resources/Models/Mobs/m.obj': enc('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'),
      'Resources/Textures/Mobs/m.png': enc('x'),
    });
    const assets = ws.mobAssets as Map<string, Uint8Array>;
    expect(resolveMobAsset(assets, 'Resources/Models/Mobs/m.obj')).toBeDefined();
    expect(resolveMobAsset(assets, 'Resources/Textures/Mobs/m.png')).toBeDefined();
  });

  it.skipIf(!local.gameSet)('parses the real mineral_parasite model into a mesh', () => {
    const objPath = join(local.gameSet!, '..', '..', '..', 'Resources', 'Models', 'Mobs', 'mineral_parasite.obj');
    if (!existsSync(objPath)) return;
    const mesh = parseObjToStudioMesh(readFileSync(objPath, 'utf8'), 'mineral_parasite', false);
    expect(mesh).toBeTruthy();
  });
});

describe('mob preview floor and range centring', () => {
  it('stands a loaded model on y = 0 and centres the range spheres on the model', async () => {
    const { installMockDom } = await import('./helpers/mock-dom');
    const cleanup = installMockDom();
    try {
      const { MobPreview } = await import('../src/ui/preview/mob-preview');
      const THREE = await import('three');
      const prev = new MobPreview((globalThis as any).document.createElement('div'));
      // A 0.8-tall cube floating between y = 2 and 2.8 in the .obj
      const obj = ['v -0.4 2 -0.4', 'v 0.4 2 -0.4', 'v 0.4 2.8 -0.4', 'v -0.4 2.8 -0.4',
        'v -0.4 2 0.4', 'v 0.4 2 0.4', 'v 0.4 2.8 0.4', 'v -0.4 2.8 0.4',
        'f 1 2 3', 'f 1 3 4', 'f 5 6 7', 'f 5 7 8'].join('\n');
      prev.setMob({ Id: 'm', Scale: 1, SightRange: 14 } as any, obj);
      const p = prev as any;
      (p.animate ?? p.tick ?? (() => {})).call?.(p, 0.016);
      p.rootGroup.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(p.modelRoot);
      expect(box.min.y).toBeCloseTo(0, 2);
      expect(prev.mobCenterY()).toBeCloseTo(0.4, 2);
      expect(p.rangesGroup.position.y).toBeCloseTo(0.4, 2);
      prev.dispose();
    } finally {
      cleanup();
    }
  });

  it('attaches articulated Parts[] and switches Idle / Folded / Open poses and Variants[] cleanly', async () => {
    const { installMockDom } = await import('./helpers/mock-dom');
    const cleanup = installMockDom();
    try {
      const { MobPreview } = await import('../src/ui/preview/mob-preview');
      const host = document.createElement('div');
      const prev = new MobPreview(host);
      prev.setMob({
        Id: 'guard_bot',
        Name: 'Guard Bot',
        Behaviour: 'parasite',
        Model: 'Resources/Models/Mobs/guard.obj',
        Texture: 'Resources/Textures/Mobs/guard.png',
        Health: 100,
        Parts: [
          { Pivot: { X: 0.3, Y: 0, Z: 0 }, FoldedRotation: { X: 25, Y: 0, Z: 0 }, OpenRotation: { X: -25, Y: 0, Z: 0 } },
          { Pivot: { X: -0.3, Y: 0, Z: 0 }, FoldedRotation: { X: 25, Y: 0, Z: 0 }, OpenRotation: { X: -25, Y: 0, Z: 0 } },
        ],
        Variants: [
          { Weight: 1 },
          { Weight: 1, Parts: [{ Pivot: { X: 0, Y: -0.2, Z: 0 }, Trigger: 'hang' }] },
        ],
      } as Parameters<typeof prev.setMob>[0]);
      expect(prev.getAttachedPartCount()).toBe(2);
      prev.setPartPose('folded');
      expect(prev.getPartPose()).toBe('folded');
      prev.setVariantIndex(1);
      expect(prev.getAttachedPartCount()).toBe(1);
      prev.dispose();
    } finally {
      cleanup();
    }
  });
});
