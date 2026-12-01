import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { importWorkspaceFromFiles } from '../src/core/studio-workspace';
import { computeOverviewCounts, computeWorkspaceCounts } from '../src/core/gameset-counts';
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
const gameSet016 = process.env.SPACEBOX_GAMESET_016 && existsSync(process.env.SPACEBOX_GAMESET_016)
  ? process.env.SPACEBOX_GAMESET_016
  : undefined;

describe('overview counts', () => {
  it('returns exact workspace entity counts consistently whether extending Empty or Default', () => {
    const base = {
      modId: 'default',
      blocks: 85,
      items: 113,
      projectiles: 10,
      blueprints: 160,
      recipeTypes: 2,
      mobs: 1,
      sounds: 37,
      blockTextures: 209,
      itemSprites: 142,
    };
    const expected = {
      blocks: 85,
      items: 113,
      projectiles: 10,
      blueprints: 160,
      recipeTypes: 2,
      mobs: 1,
      sounds: 37,
      blockTextures: 209,
      itemSprites: 142,
    };
    expect(computeOverviewCounts({ ...base, extendsMod: 'empty' })).toEqual(expected);
    expect(computeOverviewCounts({ ...base, extendsMod: 'default' })).toEqual(expected);

    const v016 = {
      modId: 'default',
      extendsMod: 'empty',
      blocks: 207,
      items: 173,
      projectiles: 15,
      blueprints: 263,
      recipeTypes: 2,
      mobs: 4,
      sounds: 85,
      blockTextures: 443,
      itemSprites: 205,
    };
    expect(computeOverviewCounts(v016)).toEqual({
      blocks: 207,
      items: 173,
      projectiles: 15,
      blueprints: 263,
      recipeTypes: 2,
      mobs: 4,
      sounds: 85,
      blockTextures: 443,
      itemSprites: 205,
    });
  });

  it('keeps Emissions images out of item sprites and block textures and never counts blueprint.json as blocks or items', () => {
    const enc = new TextEncoder();
    const files: Record<string, Uint8Array> = {
      'config.json': enc.encode('{"ModId":"t","ModName":"T","Extends":"empty"}'),
      'Blocks/Machines/radar/radar.json': enc.encode('{"ID":"radar","Textures":{"Active":{"All":"radar"}}}'),
      'Blocks/Machines/radar/blueprint.json': enc.encode('{"Product":{"Item":"radar","Quantity":1},"Ingredients":[{"Item":"iron","Quantity":2}]}'),
      'Blocks/Machines/radar/radar.png': png1,
      'Blocks/Machines/radar/Emissions/radar.png': Uint8Array.from([...png1, 0]),
      'Blocks/Ships/Gyroscopes/gyro_heavy/gyro_heavy.json': enc.encode('{"ID":"gyro_heavy","Type":"gyroscope","Textures":{"Active":{"All":"radar"}}}'),
      'Blocks/Ships/Gyroscopes/gyro_heavy/blueprint.json': enc.encode('{"Product":{"Item":"gyro_heavy","Quantity":1},"Ingredients":[{"Item":"iron","Quantity":4}]}'),
      'Items/Weapons/gun/gun.json': enc.encode('{"ID":"gun","Sprite":"w3"}'),
      'Items/Weapons/gun/blueprint.json': enc.encode('{"Product":{"Item":"gun","Quantity":1},"Ingredients":[{"Item":"iron","Quantity":3}]}'),
      'Items/Weapons/gun/w3.png': png1,
      'Items/Weapons/gun/Emissions/w3.png': Uint8Array.from([...png1, 0]),
      'Items/Equipment/Hats/cowboy_hat/cowboy_hat.json': enc.encode('{"ID":"cowboy_hat","Type":"equipment","Sprite":"w3"}'),
    };
    const ws = importWorkspaceFromFiles(files);
    expect(ws.projects.map((p) => p.meta.blockId)).toEqual(['radar', 'gyro_heavy']);
    expect(ws.blockTextures?.get('radar')?.length).toBe(png1.length);
    expect(ws.emissionTextures?.get('radar')?.length).toBe(png1.length + 1);
    expect((ws.itemSprites as Map<string, Uint8Array>).get('w3')?.length).toBe(png1.length);
    expect(computeWorkspaceCounts(ws)).toEqual({
      blocks: 2,
      items: 2,
      projectiles: 0,
      blueprints: 3,
      recipeTypes: 0,
      mobs: 0,
      sounds: 0,
      blockTextures: 1,
      itemSprites: 1,
    });
  });

  it.skipIf(!local.gameSet)('matches exact workspace entity counts for the 0.1.5.1 Default GameSet', () => {
    const ws = importWorkspaceFromFiles(readTree(local.gameSet!));
    expect(computeWorkspaceCounts(ws)).toEqual({
      blocks: 85,
      items: 113,
      projectiles: 10,
      blueprints: 160,
      recipeTypes: 2,
      mobs: 1,
      sounds: 37,
      blockTextures: 209,
      itemSprites: 142,
    });
  });

  it.skipIf(!gameSet016)('matches exact workspace entity counts for the 0.1.6 Default GameSet', () => {
    const ws = importWorkspaceFromFiles(readTree(gameSet016!));
    expect(computeWorkspaceCounts(ws)).toEqual({
      blocks: 207,
      items: 173,
      projectiles: 15,
      blueprints: 263,
      recipeTypes: 2,
      mobs: 4,
      sounds: 85,
      blockTextures: 443,
      itemSprites: 205,
    });
  });
});
