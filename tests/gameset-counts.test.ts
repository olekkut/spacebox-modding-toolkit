import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { importWorkspaceFromFiles } from '../src/core/studio-workspace';
import { computeOverviewCounts } from '../src/core/gameset-counts';
import { local } from './local-paths';

function readTree(root: string): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  const walk = (rel: string) => {
    for (const n of readdirSync(join(root, rel))) {
      const r = rel ? `${rel}/${n}` : n;
      if (statSync(join(root, r)).isDirectory()) walk(r);
      else out[r] = new Uint8Array(readFileSync(join(root, r)));
    }
  };
  walk('');
  return out;
}

const png1 = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64'));

describe('overview counts', () => {
  it('adds the base GameSet contribution only when extending Empty', () => {
    const base = { modId: 'x', blocks: 85, items: 113, projectiles: 10, blueprints: 160, recipeTypes: 2, mobs: 1, sounds: 37, blockTextures: 209, itemSprites: 142 };
    expect(computeOverviewCounts({ ...base, extendsMod: 'empty' })).toEqual({
      blocks: 87, items: 204, projectiles: 10, blueprints: 160, recipeTypes: 2, mobs: 1, sounds: 65, blockTextures: 210, itemSprites: 233,
    });
    expect(computeOverviewCounts({ ...base, extendsMod: 'default' }).blocks).toBe(85);
  });

  it('keeps Emissions images out of item sprites and block textures', () => {
    const files: Record<string, Uint8Array> = {
      'config.json': new TextEncoder().encode('{"ModId":"t","ModName":"T"}'),
      'Blocks/Machines/radar/radar.json': new TextEncoder().encode('{"ID":"radar","Textures":{"Active":{"All":"radar"}}}'),
      'Blocks/Machines/radar/radar.png': png1,
      'Blocks/Machines/radar/Emissions/radar.png': Uint8Array.from([...png1, 0]),
      'Items/Weapons/gun/gun.json': new TextEncoder().encode('{"ID":"gun","Sprite":"w3"}'),
      'Items/Weapons/gun/w3.png': png1,
      'Items/Weapons/gun/Emissions/w3.png': Uint8Array.from([...png1, 0]),
    };
    const ws = importWorkspaceFromFiles(files);
    expect(ws.blockTextures?.get('radar')?.length).toBe(png1.length);
    expect(ws.emissionTextures?.get('radar')?.length).toBe(png1.length + 1);
    expect((ws.itemSprites as Map<string, Uint8Array>).get('w3')?.length).toBe(png1.length);
  });

  it.skipIf(!local.gameSet)('matches the native Overview for the Default GameSet', () => {
    const ws = importWorkspaceFromFiles(readTree(local.gameSet!));
    const c = computeOverviewCounts({
      extendsMod: ws.extendsMod ?? '', modId: ws.modId,
      blocks: ws.projects.length,
      items: Array.isArray(ws.items) ? ws.items.length : (ws.items as Map<string, unknown>).size,
      projectiles: Object.keys(ws.projectiles ?? {}).length,
      blueprints: ws.blueprints?.size ?? 0,
      recipeTypes: ws.machineRecipes?.size ?? 0,
      mobs: Object.keys(ws.mobs ?? {}).length,
      sounds: (ws.soundFiles as Map<string, unknown>).size,
      blockTextures: ws.blockTextures?.size ?? 0,
      itemSprites: (ws.itemSprites as Map<string, unknown>).size,
    });
    expect(c).toEqual({ blocks: 87, items: 204, projectiles: 10, blueprints: 160, recipeTypes: 2, mobs: 1, sounds: 65, blockTextures: 210, itemSprites: 233 });
  });
});
