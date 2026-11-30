import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { Tag, nbt, readNbt, writeNbt, type NbtCompound, type NbtRoot, type NbtValue } from '../src/core/nbt';
import { blockAt, cellIndex, countBlocks, createGrid, decodeOrient, encodeOrient, paletteIndex, type Vec3 } from '../src/core/grid';
import { anchorFromCell, footprint } from '../src/core/orientation';
import { applyEdits } from '../src/core/edits';
import { chunkCount, readSbs, writeSbs } from '../src/core/sbs';
import { local } from './local-paths';

const SEED = 20261130;

function nbtLeafArb(): fc.Arbitrary<NbtValue> {
  return fc.oneof(
    fc.integer({ min: -128, max: 127 }).map((v) => nbt.byte(v)),
    fc.integer({ min: -32768, max: 32767 }).map((v) => nbt.short(v)),
    fc.integer({ min: -2147483648, max: 2147483647 }).map((v) => nbt.int(v)),
    fc.bigInt({ min: -(1n << 63n), max: (1n << 63n) - 1n }).map((v) => nbt.long(v)),
    fc.float({ noNaN: true, noDefaultInfinity: true }).map((v) => nbt.float(Math.fround(v))),
    fc.double({ noNaN: true, noDefaultInfinity: true }).map((v): NbtValue => ({ type: Tag.Double, value: Object.is(v, -0) ? 0 : v })),
    fc.string({ maxLength: 64 }).map((v) => nbt.string(v)),
    fc.int8Array({ maxLength: 32 }).map((v) => nbt.byteArray(v)),
    fc.int32Array({ maxLength: 16 }).map((v) => nbt.intArray(v)),
    fc.bigInt64Array({ maxLength: 8 }).map((v): NbtValue => ({ type: Tag.LongArray, value: v })),
  );
}

function nbtRootArb(): fc.Arbitrary<NbtRoot> {
  const valueArb: fc.Arbitrary<NbtCompound> = fc.letrec((tie) => ({
    leaf: nbtLeafArb(),
    homogList: fc.oneof(
      fc.array(fc.integer({ min: -1000, max: 1000 }), { maxLength: 8 }).map((xs) => nbt.list(Tag.Int, xs.map(nbt.int))),
      fc.array(fc.string({ maxLength: 24 }), { maxLength: 8 }).map((xs) => nbt.list(Tag.String, xs.map(nbt.string))),
      fc.constant(nbt.list(Tag.End, [])),
    ),
    compound: fc
      .dictionary(fc.string({ maxLength: 16 }), tie('node') as fc.Arbitrary<NbtValue>, { maxKeys: 6 })
      .map((rec) => nbt.compound(rec)),
    node: fc.oneof({ depthSize: 'small', withCrossShrink: true }, tie('leaf') as fc.Arbitrary<NbtValue>, tie('homogList') as fc.Arbitrary<NbtValue>, tie('compound') as fc.Arbitrary<NbtValue>),
  })).compound as fc.Arbitrary<NbtCompound>;

  return fc.record({
    name: fc.string({ maxLength: 24 }),
    value: valueArb,
  });
}

function assertNbtEqual(actual: NbtValue, expected: NbtValue): void {
  expect(actual.type).toBe(expected.type);
  switch (expected.type) {
    case Tag.Byte:
    case Tag.Short:
    case Tag.Int:
    case Tag.String:
    case Tag.Long:
      expect(actual.value).toBe(expected.value);
      break;
    case Tag.Float:
    case Tag.Double:
      expect(Object.is(actual.value, -0) ? 0 : actual.value).toBe(Object.is(expected.value, -0) ? 0 : expected.value);
      break;
    case Tag.ByteArray:
    case Tag.IntArray:
    case Tag.LongArray:
      expect(Array.from(actual.value as ArrayLike<number | bigint>)).toEqual(Array.from(expected.value as ArrayLike<number | bigint>));
      break;
    case Tag.List: {
      const actList = actual as Extract<NbtValue, { type: Tag.List }>;
      if (expected.value.length > 0) {
        expect(actList.itemType).toBe(expected.itemType);
      }
      expect(actList.value.length).toBe(expected.value.length);
      for (let i = 0; i < expected.value.length; i++) {
        assertNbtEqual(actList.value[i]!, expected.value[i]!);
      }
      break;
    }
    case Tag.Compound: {
      const actComp = actual as NbtCompound;
      expect([...actComp.value.keys()].sort()).toEqual([...expected.value.keys()].sort());
      for (const [k, v] of expected.value) {
        assertNbtEqual(actComp.value.get(k)!, v);
      }
      break;
    }
  }
}

describe('Property & Fuzz Suite — .sbs, NBT, VoxelGrid & Multi-block Orientation', () => {
  it('round-trips arbitrary nested NBT structures losslessly (gzip and raw)', () => {
    fc.assert(
      fc.property(nbtRootArb(), fc.boolean(), (root, gzip) => {
        const encoded = writeNbt(root, { gzip });
        const decoded = readNbt(encoded);
        expect(decoded.name).toBe(root.name);
        assertNbtEqual(decoded.value, root.value);
      }),
      { seed: SEED, numRuns: 100 },
    );
  });

  it('never hangs or crashes unrecoverably on arbitrary malformed or truncated NBT/SBS byte streams', () => {
    const validSample = writeNbt({
      name: 'ship',
      value: nbt.compound({
        format: nbt.int(1),
        entity: nbt.compound({ chunks: nbt.list(Tag.Compound, []) }),
      }),
    }, { gzip: false });

    fc.assert(
      fc.property(
        fc.oneof(
          fc.uint8Array({ minLength: 0, maxLength: 256 }),
          fc.integer({ min: 0, max: validSample.length }).map((cut) => validSample.slice(0, cut)),
        ),
        (bytes) => {
          try {
            readNbt(bytes);
          } catch (err) {
            expect(err).toBeInstanceOf(Error);
          }
          try {
            readSbs(bytes);
          } catch (err) {
            expect(err).toBeInstanceOf(Error);
          }
        },
      ),
      { seed: SEED, numRuns: 120 },
    );
  });

  it('round-trips arbitrary VoxelGrid structures across negative and multi-chunk coordinates losslessly', () => {
    const blockNameArb = fc.constantFrom(
      'default:iron_block_light',
      'default:titanium_armor',
      'default:window',
      'custom_mod:thruster_mk2',
      'default:void',
      'custom_mod:air',
    );
    const cellArb = fc.record({
      dx: fc.integer({ min: 0, max: 35 }),
      dy: fc.integer({ min: 0, max: 7 }),
      dz: fc.integer({ min: 0, max: 35 }),
      name: blockNameArb,
      hasOrient: fc.boolean(),
      dir: fc.integer({ min: 0, max: 5 }),
      rot: fc.integer({ min: 0, max: 3 }),
      offset: fc.option(fc.integer({ min: 1, max: 0x222 }), { nil: undefined }),
    });

    fc.assert(
      fc.property(
        fc.tuple(
          fc.integer({ min: -96, max: 64 }),
          fc.integer({ min: -96, max: 64 }),
          fc.integer({ min: -96, max: 64 }),
        ),
        fc.array(cellArb, { minLength: 0, maxLength: 32 }),
        fc.string({ minLength: 1, maxLength: 20 }),
        (minCoord, placements, id) => {
          const grid = createGrid(minCoord as Vec3, [36, 8, 36]);
          for (const c of placements) {
            const idx = cellIndex(grid, c.dx, c.dy, c.dz);
            grid.data[idx] = paletteIndex(grid, c.name);
            grid.orient[idx] = c.hasOrient ? encodeOrient(c.dir, c.rot) : 0;
            if (c.offset !== undefined) grid.offsets.set(idx, c.offset);
            else grid.offsets.delete(idx);
          }

          const sbsBytes = writeSbs(grid, { id, name: 'FuzzShip', author: 'fuzzer', gamesets: ['default', 'custom_mod'] });
          const { meta, grid: out } = readSbs(sbsBytes);

          expect(countBlocks(out)).toBe(meta.blocks);
          expect(meta.id).toBe(id);
          expect(meta.bounds).toEqual([
            out.min[0], out.min[1], out.min[2],
            out.min[0] + out.size[0], out.min[1] + out.size[1], out.min[2] + out.size[2],
          ]);
          expect(chunkCount(out)).toBe(chunkCount(grid));

          // Every non-void cell placed in `grid` must appear at the exact same world coordinate in `out`
          let expectedNonVoid = 0;
          for (let y = 0; y < grid.size[1]; y++) {
            for (let z = 0; z < grid.size[2]; z++) {
              for (let x = 0; x < grid.size[0]; x++) {
                const i = cellIndex(grid, x, y, z);
                const name = grid.palette[grid.data[i]!] ?? '';
                const local = name.includes(':') ? name.slice(name.indexOf(':') + 1) : name;
                const isAir = grid.data[i] === 0 || name === '' || local === 'void' || local === 'air';
                const wx = grid.min[0] + x, wy = grid.min[1] + y, wz = grid.min[2] + z;
                const outLocalX = wx - out.min[0], outLocalY = wy - out.min[1], outLocalZ = wz - out.min[2];
                if (isAir) {
                  expect(blockAt(out, outLocalX, outLocalY, outLocalZ)).toBe('');
                } else {
                  expectedNonVoid++;
                  expect(blockAt(out, outLocalX, outLocalY, outLocalZ)).toBe(name);
                  const outIdx = cellIndex(out, outLocalX, outLocalY, outLocalZ);
                  expect(out.orient[outIdx]).toBe(grid.orient[i]);
                  expect(out.offsets.get(outIdx)).toBe(grid.offsets.get(i));
                }
              }
            }
          }
          expect(meta.blocks).toBe(expectedNonVoid);
        },
      ),
      { seed: SEED, numRuns: 25 },
    );
  });

  it('maintains footprint <-> anchorFromCell and applyEdits multi-block place/erase invertibility across arbitrary orientations', () => {
    const sizeOf = (id: string): Vec3 => (id === 'default:multi' ? [2, 3, 1] : [1, 1, 1]);

    fc.assert(
      fc.property(
        fc.tuple(fc.integer({ min: -16, max: 16 }), fc.integer({ min: -16, max: 16 }), fc.tuple(fc.integer({ min: 1, max: 3 }), fc.integer({ min: 1, max: 3 }), fc.integer({ min: 1, max: 3 }))),
        fc.integer({ min: -12, max: 18 }),
        fc.integer({ min: -12, max: 18 }),
        ([ax, ay, size], dir, rot) => {
          const anchor: Vec3 = [ax, ay, 0];
          const cells = footprint(anchor, size as Vec3, dir, rot);
          expect(cells.length).toBe(size[0] * size[1] * size[2]);
          for (const c of cells) {
            expect(anchorFromCell(c.pos, c.offset, dir, rot)).toEqual(anchor);
          }

          // Place multi-block next to an origin sentinel and erase from its last footprint cell
          const g0 = createGrid([-20, -20, -20], [1, 1, 1]);
          g0.data[0] = paletteIndex(g0, 'default:sentinel');
          const g1 = applyEdits(g0, [{ type: 'place', pos: anchor, blockId: 'default:multi', direction: Math.max(0, dir), rotation: rot }], sizeOf);
          const normDir = Math.max(0, dir);
          const placedCells = footprint(anchor, [2, 3, 1], normDir, rot);
          const pick = placedCells[placedCells.length - 1]!;
          const g2 = applyEdits(g1, [{ type: 'erase', pos: pick.pos }], sizeOf);
          expect(g2.offsets.size).toBe(0);
          expect(countBlocks(g2)).toBeLessThanOrEqual(1);
        },
      ),
      { seed: SEED, numRuns: 90 },
    );
  });
});

describe.runIf(Boolean(local.structures))('Real Spacebox .sbs Fixture Fuzz Invariants', () => {
  it('survives arbitrary multi-block edits + .sbs binary re-serialization on real structures', () => {
    const raw = new Uint8Array(readFileSync(join(local.structures!, 'ship.sbs')));
    const { meta, grid } = readSbs(raw);
    const sizeOf = (id: string): Vec3 => (id === 'default:test_beam' ? [2, 1, 1] : [1, 1, 1]);

    const edited = applyEdits(
      grid,
      [{ type: 'place', pos: [grid.min[0] - 3, grid.min[1], grid.min[2]], blockId: 'default:test_beam', direction: 2, rotation: -1 }],
      sizeOf,
    );
    const roundTripped = readSbs(writeSbs(edited, { id: meta.id, gamesets: meta.gamesets }));
    expect(countBlocks(roundTripped.grid)).toBe(meta.blocks + 2);
    const restored = applyEdits(
      roundTripped.grid,
      [{ type: 'erase', pos: [grid.min[0] - 3, grid.min[1], grid.min[2]] }],
      sizeOf,
    );
    expect(countBlocks(restored)).toBe(meta.blocks);
  });
});
