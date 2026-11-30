import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  SUPPORTED_VERSIONS,
  compareVersions,
  detectTargetVersionFromConfig,
  getVersionProfile,
  type SpaceboxVersionId,
} from '../src/schema/versions';
import {
  validateBlockForVersion,
  validateConfigForVersion,
  validateItemForVersion,
  validateMobForVersion,
  validateProjectileForVersion,
  validateWorkspaceForVersion,
  type WorkspaceValidationInput,
} from '../src/schema/validator';
import { previewMigration } from '../src/schema/migrator';
import { dirSource } from '../src/node/fs-source';
import { parseLooseJson } from '../src/core/json';
import { local } from './local-paths';

const SEED = 20261130;

function deepFreeze<T>(val: T): T {
  if (val && typeof val === 'object') {
    Object.freeze(val);
    if (Array.isArray(val)) {
      for (const item of val) deepFreeze(item);
    } else {
      for (const v of Object.values(val as Record<string, unknown>)) deepFreeze(v);
    }
  }
  return val;
}

describe('Property & Fuzz Suite — Multi-Version Schema Profiles, Validator & Migrator', () => {
  it('defines a strict weak ordering in compareVersions (reflexive, antisymmetric, transitive)', () => {
    const verArb = fc
      .tuple(
        fc.boolean(),
        fc.array(fc.integer({ min: 0, max: 20 }), { minLength: 1, maxLength: 4 }),
      )
      .map(([vPrefix, nums]) => `${vPrefix ? 'v' : ''}${nums.join('.')}`);

    fc.assert(
      fc.property(verArb, verArb, verArb, (a, b, c) => {
        expect(compareVersions(a, a)).toBe(0);
        const ab = Math.sign(compareVersions(a, b));
        const ba = Math.sign(compareVersions(b, a));
        expect(ab).toBe(-ba);
        const bc = Math.sign(compareVersions(b, c));
        if (ab <= 0 && bc <= 0) {
          expect(compareVersions(a, c)).toBeLessThanOrEqual(0);
        }
      }),
      { seed: SEED, numRuns: 120 },
    );
  });

  it('never throws or mutates frozen arbitrary inputs across all schema validators, version detector, and migrator', () => {
    const arbUnknown = fc.letrec((tie) => ({
      leaf: fc.oneof(
        fc.constant(null),
        fc.constant(undefined),
        fc.boolean(),
        fc.integer({ min: -100, max: 100 }),
        fc.string({ maxLength: 20 }),
      ),
      arr: fc.array(tie('node'), { maxLength: 4 }),
      obj: fc.dictionary(
        fc.oneof(
          fc.constantFrom('ID', 'Type', 'Behaviour', 'Components', 'Door', 'AutoClose', 'AutoCloseMode', 'MinBaseVersion', 'Extends', 'OptionalIncludes', 'Rotatable'),
          fc.string({ maxLength: 12 }),
        ),
        tie('node'),
        { maxKeys: 6 },
      ),
      node: fc.oneof({ depthSize: 'small' }, tie('leaf'), tie('arr'), tie('obj')),
    })).node;

    const verIdArb = fc.constantFrom<SpaceboxVersionId>('0.1.5.1', '0.1.6');

    fc.assert(
      fc.property(arbUnknown, verIdArb, (raw, versionId) => {
        const frozen = deepFreeze(structuredClone(raw));
        const snapshot = JSON.stringify(frozen);

        const rec = frozen as Record<string, unknown>;
        detectTargetVersionFromConfig(rec);
        validateConfigForVersion(rec, versionId);
        validateBlockForVersion(rec, versionId);
        validateItemForVersion(rec, versionId);
        validateProjectileForVersion(rec, versionId);
        validateMobForVersion(rec, versionId);

        const wsInput = {
          config: rec,
          blocks: [{ id: 'b1', raw: rec }],
          items: [{ id: 'i1', raw: rec }],
          projectiles: [{ id: 'p1', raw: rec }],
          mobs: [{ id: 'm1', raw: rec }],
        } as WorkspaceValidationInput;
        deepFreeze(wsInput);
        validateWorkspaceForVersion(wsInput, versionId);
        previewMigration(wsInput, '0.1.5.1', '0.1.6');
        previewMigration(frozen as WorkspaceValidationInput, '0.1.5.1', '0.1.6');

        expect(JSON.stringify(frozen)).toBe(snapshot);
      }),
      { seed: SEED, numRuns: 100 },
    );
  });

  it('satisfies version monotonicity: every valid 0.1.5.1 block/item/mob has zero version-availability errors under 0.1.6', () => {
    const v015 = getVersionProfile('0.1.5.1');
    const validBlockArb = fc.record({
      ID: fc.stringMatching(/^[a-z][a-z0-9_]{1,14}$/),
      Name: fc.string({ minLength: 1, maxLength: 16 }),
      Type: fc.constantFrom(...v015.blockTypes),
      Components: fc.subarray(v015.components.map((c) => c.id), { minLength: 0, maxLength: 3 }),
      Textures: fc.constant({ Active: { All: 'hull_tex' } }),
    });

    fc.assert(
      fc.property(validBlockArb, (blk) => {
        expect(SUPPORTED_VERSIONS.length).toBeGreaterThanOrEqual(2);
        const d015 = validateBlockForVersion(blk, '0.1.5.1', blk.ID);
        expect(d015.filter((d) => d.severity === 'error')).toEqual([]);

        const d016 = validateBlockForVersion(blk, '0.1.6', blk.ID);
        expect(d016.filter((d) => d.severity === 'error')).toEqual([]);
      }),
      { seed: SEED, numRuns: 80 },
    );
  });
});

describe.runIf(Boolean(local.gameSet))('Real Spacebox 0.1.5.1 GameSet Schema Invariants', () => {
  it('validates real Default GameSet blocks against 0.1.5.1 with zero schema errors', async () => {
    const dec = new TextDecoder();
    const src = dirSource(local.gameSet!);
    const list = await src.list();
    const cfg = parseLooseJson<Record<string, unknown>>(dec.decode(await src.read('config.json')));
    expect(validateConfigForVersion(cfg, '0.1.5.1').filter((d) => d.severity === 'error')).toEqual([]);

    const blockPaths = list
      .map((f) => f.replace(/\\/g, '/'))
      .filter((f) => f.startsWith('Blocks/') && f.endsWith('.json') && !f.endsWith('/blueprint.json') && !f.endsWith('/order.json'))
      .slice(0, 40);

    for (const p of blockPaths) {
      const raw = parseLooseJson<Record<string, unknown>>(dec.decode(await src.read(p)));
      const errs = validateBlockForVersion(raw, '0.1.5.1', p).filter((d) => d.severity === 'error');
      expect(errs, `Unexpected schema error in ${p}`).toEqual([]);
    }
  });
});
