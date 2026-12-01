import { describe, it, expect } from 'vitest';
import { zipSync } from 'fflate';
import {
  REMOTE_GAMESETS_BASE_URL,
  buildMemoryFileSourceFromZip,
  parseRemoteManifest,
  resolveRemotePackUrl,
  selectRemoteVersion,
} from '../src/core/remote-gamesets';
import { loadGameSet } from '../src/core/gameset';
import { importWorkspaceFromFiles } from '../src/core/studio-workspace';

describe('Remote Spacebox GameSets Mirror (manifest + ZIP FileSource)', () => {
  it('parses valid manifest.json, rejects path traversal, and selects requested or latest version', () => {
    const manifest = parseRemoteManifest({
      schemaVersion: 1,
      latest: '0.1.6',
      versions: [
        {
          version: '0.1.5.1',
          defaultPack: { path: 'packs/default-0.1.5.1.zip', sha256: 'abc', bytes: 1000, files: 10 },
        },
        {
          version: '0.1.6',
          defaultPack: { path: 'packs/default-0.1.6.zip', sha256: 'def', bytes: 1200, files: 12 },
        },
        {
          version: 'bad',
          defaultPack: { path: '../evil.zip', sha256: '000', bytes: 10, files: 1 },
        },
      ],
    });
    expect(manifest).not.toBeNull();
    expect(manifest!.versions.length).toBe(2);
    expect(selectRemoteVersion(manifest!, '0.1.5.1')?.version).toBe('0.1.5.1');
    expect(selectRemoteVersion(manifest!, '0.1.6')?.version).toBe('0.1.6');
    expect(selectRemoteVersion(manifest!)?.version).toBe('0.1.6');
    expect(selectRemoteVersion(manifest!, '9.9.9')?.version).toBe('0.1.6');
    expect(resolveRemotePackUrl('packs/default-0.1.5.1.zip')).toBe(
      `${REMOTE_GAMESETS_BASE_URL}/packs/default-0.1.5.1.zip`,
    );
    expect(resolveRemotePackUrl('packs/default-0.1.6.zip')).toBe(
      `${REMOTE_GAMESETS_BASE_URL}/packs/default-0.1.6.zip`,
    );
  });

  it('unpacks a default-<ver>.zip into a FileSource compatible with both loadGameSet and importWorkspaceFromFiles', async () => {
    const enc = new TextEncoder();
    const fakeObj = enc.encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n');
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const zipBytes = zipSync({
      'Mods/GameSets/Default/config.json': enc.encode(
        JSON.stringify({ ModId: 'default', ModName: 'Default', Version: '0.1.5.1', Extends: 'empty' }),
      ),
      'Mods/GameSets/Default/Blocks/TestCat/test_hull/test_hull.json': enc.encode(
        JSON.stringify({ ID: 'test_hull', Name: 'Test Hull', Type: 'block', Mass: 2, Durability: 10 }),
      ),
      'Mods/GameSets/Default/Mobs/test_mob.json': enc.encode(
        JSON.stringify({
          Id: 'test_mob',
          Name: 'Test Mob',
          Model: 'Resources/Models/Mobs/test_mob.obj',
          Texture: 'Resources/Textures/Mobs/test_mob.png',
          Health: 50,
        }),
      ),
      'Resources/Models/Mobs/test_mob.obj': fakeObj,
      'Resources/Textures/Mobs/test_mob.png': fakePng,
    });

    const unpacked = buildMemoryFileSourceFromZip(zipBytes);
    expect(unpacked.resourceFiles.has('Resources/Models/Mobs/test_mob.obj')).toBe(true);
    expect(unpacked.resourceFiles.has('Resources/Textures/Mobs/test_mob.png')).toBe(true);

    const gs = await loadGameSet(unpacked.src);
    expect(gs.modId).toBe('default');
    expect(gs.blocks.some((b) => b.localId === 'test_hull')).toBe(true);

    const ws = importWorkspaceFromFiles(unpacked.files);
    expect(ws.projects.some((p) => p.meta.blockId === 'test_hull')).toBe(true);
    const mobAssets = ws.mobAssets instanceof Map ? ws.mobAssets : new Map(Object.entries(ws.mobAssets ?? {}));
    expect(mobAssets.has('Resources/Models/Mobs/test_mob.obj')).toBe(true);
  });
});
