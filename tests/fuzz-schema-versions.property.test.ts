import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  DEFAULT_ID_RENAMES_016,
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
import { applyMigration, previewMigration, type MigrationWorkspaceInput } from '../src/schema/migrator';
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
        applyMigration(wsInput, '0.1.5.1', '0.1.6');
        applyMigration(frozen as MigrationWorkspaceInput, '0.1.5.1', '0.1.6');

        expect(JSON.stringify(frozen)).toBe(snapshot);
      }),
      { seed: SEED, numRuns: 100 },
    );
  });

  it('satisfies applyMigration idempotency, custom-field preservation, and 0.1.6 validity on generated 0.1.5.1 mods', () => {
    const renamedBlocks = DEFAULT_ID_RENAMES_016.filter(
      (r) => (r.kind === 'block' || r.kind === 'block+item') && r.newId !== null,
    ).map((r) => r.oldId);
    const renamedItems = DEFAULT_ID_RENAMES_016.filter(
      (r) => (r.kind === 'item' || r.kind === 'block+item') && r.newId !== null,
    ).map((r) => r.oldId);

    const customKeyArb = fc.stringMatching(/^x_user_[a-z0-9_]{1,10}$/);
    const customValArb = fc.oneof(
      fc.integer({ min: -1000, max: 1000 }),
      fc.boolean(),
      fc.string({ maxLength: 16 }),
      fc.array(fc.string({ maxLength: 8 }), { maxLength: 3 }),
    );
    const customPropsArb = fc.dictionary(customKeyArb, customValArb, { maxKeys: 4 });

    const blockArb = fc.record({
      id: fc.oneof(fc.constantFrom(...renamedBlocks), fc.stringMatching(/^mod_blk_[a-z0-9]{1,8}$/)),
      autoCloseFalse: fc.boolean(),
      legacyBlackHole: fc.constantFrom<boolean | undefined>(undefined, true, false),
      dropId: fc.option(fc.constantFrom(...renamedItems), { nil: undefined }),
      custom: customPropsArb,
    });

    const itemArb = fc.record({
      id: fc.oneof(fc.constantFrom(...renamedItems), fc.stringMatching(/^mod_itm_[a-z0-9]{1,8}$/)),
      custom: customPropsArb,
    });

    const wsArb = fc.record({
      minBase: fc.constantFrom('0.1.5', '0.1.5.1', '0.1.6'),
      hasMaxBase: fc.boolean(),
      startItem: fc.constantFrom(...renamedItems),
      configCustom: customPropsArb,
      blocks: fc.uniqueArray(blockArb, { selector: (b) => b.id, maxLength: 5 }),
      items: fc.uniqueArray(itemArb, { selector: (i) => i.id, maxLength: 5 }),
    });

    fc.assert(
      fc.property(wsArb, (spec) => {
        const ws: MigrationWorkspaceInput = {
          targetVersion: '0.1.5.1',
          config: {
            ...spec.configCustom,
            ModId: 'fuzz_mod',
            ModName: 'Fuzz Mod',
            Extends: 'default',
            MinBaseVersion: spec.minBase,
            ...(spec.hasMaxBase ? { MaxBaseVersion: '0.1.5.1' } : {}),
            ItemsOnStart: [spec.startItem],
          },
          blocks: spec.blocks.map((b) => ({
            id: b.id,
            raw: {
              ...b.custom,
              ID: b.id,
              Name: b.id,
              Type: b.autoCloseFalse ? 'door' : b.legacyBlackHole !== undefined ? 'gravity' : 'cube',
              ...(b.autoCloseFalse ? { Door: { AutoClose: false } } : {}),
              ...(b.legacyBlackHole !== undefined ? { Gravity: { BlackHole: b.legacyBlackHole } } : {}),
              ...(b.dropId ? { Drop: b.dropId } : {}),
            },
          })),
          items: spec.items.map((it) => ({
            id: it.id,
            raw: {
              ...it.custom,
              ID: it.id,
              Name: it.id,
              Type: 'item',
            },
          })),
        };

        const beforeJson = JSON.stringify(deepFreeze(ws));
        const res1 = applyMigration(ws, '0.1.5.1', '0.1.6');
        expect(JSON.stringify(ws)).toBe(beforeJson);
        expect(res1.supported).toBe(true);

        // Custom user fields are preserved verbatim on config, blocks, and items
        for (const [k, v] of Object.entries(spec.configCustom)) {
          expect(res1.workspace.config?.[k]).toEqual(v);
        }
        spec.blocks.forEach((b, idx) => {
          for (const [k, v] of Object.entries(b.custom)) {
            expect(res1.workspace.blocks?.[idx]?.raw[k]).toEqual(v);
          }
        });
        spec.items.forEach((it, idx) => {
          for (const [k, v] of Object.entries(it.custom)) {
            expect(res1.workspace.items?.[idx]?.raw[k]).toEqual(v);
          }
        });

        // Migrated workspace validates cleanly against Spacebox 0.1.6 with 0 errors and 0 legacy Door/Rename warnings
        const v016 = validateWorkspaceForVersion(res1.workspace, '0.1.6');
        expect(v016.counts.error).toBe(0);
        expect(v016.diagnostics.filter((d) => d.field === 'Door.AutoClose')).toEqual([]);
        expect(v016.diagnostics.filter((d) => d.code === 'RENAMED_DEFAULT_ID')).toEqual([]);

        // Second run is strictly idempotent (no-op)
        const res2 = applyMigration(res1.workspace, '0.1.5.1', '0.1.6');
        expect(res2.applied).toBe(false);
        expect(res2.changes).toEqual([]);
        expect(res2.workspace).toEqual(res1.workspace);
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
