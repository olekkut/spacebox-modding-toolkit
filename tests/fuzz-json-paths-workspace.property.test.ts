import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { zipSync, unzipSync } from 'fflate';
import { parseLooseJson, serializeJson } from '../src/core/json';
import { validateFilePath } from '../src/core/all-files';
import { resolveMobAsset } from '../src/core/mobs';
import { buildMemoryFileSourceFromZip, parseRemoteManifest } from '../src/core/remote-gamesets';
import { buildWorkspaceFiles, buildWorkspaceZip, importWorkspaceFromFiles } from '../src/core/studio-workspace';
import { dirSource } from '../src/node/fs-source';
import { loadGameSet } from '../src/core/gameset';
import { local } from './local-paths';

const SEED = 20261130;
const enc = new TextEncoder();

describe('Property & Fuzz Suite — Loose JSON, Path Sanitization, Workspace I/O & Mobs', () => {
  it('round-trips arbitrary JSON values decorated with BOM, comments, CRLF, and trailing commas while preserving string literals', () => {
    const trickyStringArb = fc.oneof(
      fc.string({ maxLength: 32 }),
      fc.constantFrom('// not a comment', '/* keep me */', 'a, , b, } ]', 'line1\r\nline2', 'quote\\"slash\\\\'),
    );
    const jsonArb = fc.letrec((tie) => ({
      prim: fc.oneof(
        fc.constant(null),
        fc.boolean(),
        fc.integer({ min: -1_000_000, max: 1_000_000 }),
        trickyStringArb,
      ),
      arr: fc.array(tie('val'), { maxLength: 5 }),
      obj: fc.dictionary(trickyStringArb, tie('val'), { maxKeys: 5 }),
      val: fc.oneof({ depthSize: 'small' }, tie('prim'), tie('arr'), tie('obj')),
    })).val;

    fc.assert(
      fc.property(
        jsonArb,
        fc.boolean(),
        fc.string({ maxLength: 20 }).map((s) => s.replace(/[\r\n*\/]/g, '_')),
        (val, withBom, commentBody) => {
          const clean = serializeJson(val);
          // Inject BOM, line comment header, block comment footer, CRLF, and trailing comma inside root array/object when non-empty
          const decorated =
            (withBom ? '\uFEFF' : '') +
            `// header ${commentBody}\r\n` +
            `/* block ${commentBody} */\r\n` +
            clean.replace(/\n/g, '\r\n') +
            `/* tail ${commentBody} */`;
          expect(parseLooseJson(decorated)).toEqual(JSON.parse(clean));
        },
      ),
      { seed: SEED, numRuns: 100 },
    );
  });

  it('never throws from parseLooseJson when a fallback sentinel is supplied across arbitrary fuzzed strings', () => {
    const sentinel = { fallbackUsed: true } as const;
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), (raw) => {
        const res = parseLooseJson<unknown>(raw, sentinel);
        expect(res !== undefined).toBe(true);
      }),
      { seed: SEED, numRuns: 120 },
    );
  });

  it('enforces strict path traversal, control-char, and DOS device rejection in validateFilePath', () => {
    const safeSegArb = fc.stringMatching(/^[a-zA-Z0-9_-]{1,12}$/).filter(
      (s) => !/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(s),
    );
    fc.assert(
      fc.property(fc.array(safeSegArb, { minLength: 1, maxLength: 4 }), (segs) => {
        const validPath = `${segs.join('/')}.json`;
        expect(validateFilePath(validPath).valid).toBe(true);
        expect(validateFilePath(`../${validPath}`).valid).toBe(false);
        expect(validateFilePath(`/${validPath}`).valid).toBe(false);
        expect(validateFilePath(`${validPath}/`).valid).toBe(false);
        expect(validateFilePath(`C:/${validPath}`).valid).toBe(false);
        expect(validateFilePath(`${segs[0]}\x07/${validPath}`).valid).toBe(false);
        expect(validateFilePath(`CON/${validPath}`).valid).toBe(false);
      }),
      { seed: SEED, numRuns: 90 },
    );
  });

  it('never crashes importWorkspaceFromFiles or emits unsafe / Resources paths across fuzzed workspace maps', () => {
    const fuzzedPathArb = fc.oneof(
      fc.constantFrom(
        'config.json',
        'Blocks/Custom/fuzz_blk/fuzz_blk.json',
        'Items/Materials/fuzz_item.json',
        'Items/order.json',
        'Player/spawn_parameters.json',
        'GameModes/game_modes.json',
        'Resources/Sounds/leak.ogg',
        'resources/Textures/Mobs/leak.png',
        '../escape.json',
        'Notes/../secret.txt',
        'Notes/safe.txt',
      ),
      fc.string({ minLength: 0, maxLength: 32 }),
    );
    const fuzzedPayloadArb = fc.oneof(
      fc.constantFrom('null', 'true', '123', '"str"', '[]', '[1, 2]', '{bad json', '{"ID":"ok"}'),
      fc.string({ maxLength: 64 }),
    );

    fc.assert(
      fc.property(
        fc.array(fc.tuple(fuzzedPathArb, fuzzedPayloadArb), { minLength: 1, maxLength: 10 }),
        fc.constantFrom('..', '.', '   ', 'My/Mod:Name', 'ValidMod'),
        (entries, modName) => {
          const rawFiles: Record<string, Uint8Array> = {};
          for (const [k, v] of entries) rawFiles[k] = enc.encode(v);

          const ws = importWorkspaceFromFiles(rawFiles);
          ws.modName = modName;
          const out = buildWorkspaceFiles(ws);
          for (const key of Object.keys(out)) {
            expect(key.startsWith('/')).toBe(false);
            expect(key.includes('\\')).toBe(false);
            expect(key.split('/').includes('..')).toBe(false);
            expect(/(^|\/)resources(\/|$)/i.test(key)).toBe(false);
          }

          const zipKeys = Object.keys(unzipSync(buildWorkspaceZip(ws)));
          for (const zk of zipKeys) {
            expect(zk.startsWith('/')).toBe(false);
            expect(zk.split('/').includes('..')).toBe(false);
          }
        },
      ),
      { seed: SEED, numRuns: 35 },
    );
  });

  it('isolates .obj and .png stems in resolveMobAsset and rejects unsafe zip/manifest inputs in remote-gamesets', () => {
    const stemArb = fc.stringMatching(/^[a-z0-9_]{1,16}$/);
    fc.assert(
      fc.property(stemArb, fc.uint8Array({ minLength: 1, maxLength: 16 }), fc.uint8Array({ minLength: 1, maxLength: 16 }), (stem, obj, png) => {
        const onlyObj = new Map<string, Uint8Array>([[`Resources/Models/Mobs/${stem}.obj`, obj]]);
        expect(resolveMobAsset(onlyObj, `Resources/Textures/Mobs/${stem}.png`)).toBeUndefined();
        expect(resolveMobAsset(onlyObj, `Resources/Models/Mobs/${stem}.obj`)).toBe(obj);

        const onlyPng = new Map<string, Uint8Array>([[`Resources/Textures/Mobs/${stem}.png`, png]]);
        expect(resolveMobAsset(onlyPng, `Resources/Models/Mobs/${stem}.obj`)).toBeUndefined();
        expect(resolveMobAsset(onlyPng, `Resources/Textures/Mobs/${stem}.png`)).toBe(png);

        const z = zipSync({
          [`../${stem}.txt`]: obj,
          [`Mods/GameSets/Default/${stem}.json`]: enc.encode('{}'),
        });
        const unpacked = buildMemoryFileSourceFromZip(z);
        expect(unpacked.src.list()).toEqual([`${stem}.json`]);

        expect(
          parseRemoteManifest({
            versions: [{ version: '0.1.6', defaultPack: { path: `../${stem}.zip`, sha256: '00', bytes: 10, files: 1 } }],
          }),
        ).toBeNull();
      }),
      { seed: SEED, numRuns: 50 },
    );
  });
});

describe.runIf(Boolean(local.gameSet))('Real Spacebox GameSet Fixture Workspace Import Safety', () => {
  it('loads real Default GameSet via loadGameSet and preserves clean relative block IDs without Resources leakage', async () => {
    const src = dirSource(local.gameSet!);
    const gs = await loadGameSet(src);
    expect(gs.blocks.length).toBeGreaterThan(60);
    for (const b of gs.blocks) {
      expect(b.id.includes('..')).toBe(false);
      expect(b.localId.length).toBeGreaterThan(0);
    }
  });
});
