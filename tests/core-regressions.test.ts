import { describe, expect, it } from 'vitest';
import { Tag, nbt, readNbt, writeNbt } from '../src/core/nbt';
import { countBlocks, createGrid, decodeOrient, encodeOrient, paletteIndex } from '../src/core/grid';
import { applyEdits } from '../src/core/edits';
import { chunkCount, readSbs, writeSbs } from '../src/core/sbs';

describe('Core & Schema Regressions — SBS, NBT, Grid & Edits', () => {
  it('rejects NBT strings exceeding 65535 UTF-8 bytes instead of silently wrapping u16 length', () => {
    const huge = 'a'.repeat(65536);
    const root = { name: 'root', value: nbt.compound({ text: nbt.string(huge) }) };
    expect(() => writeNbt(root, { gzip: false })).toThrow(/65535/);
  });

  it('rejects negative Tag.List lengths and invalid list item tag types in readNbt', () => {
    // Root compound ("") -> Tag.List ("items"), itemType = Tag.Int (3), length = -1, Tag.End
    const negativeList = new Uint8Array([
      Tag.Compound, 0x00, 0x00,
      Tag.List, 0x00, 0x05, 0x69, 0x74, 0x65, 0x6d, 0x73,
      Tag.Int,
      0xff, 0xff, 0xff, 0xff,
      Tag.End,
    ]);
    expect(() => readNbt(negativeList)).toThrow(/list length/i);
  });

  it('bounds VoxelGrid allocation on extreme sparse .sbs chunk coordinates instead of OOM', () => {
    const chunkA = nbt.compound({
      index_x: nbt.byte(-128),
      index_y: nbt.byte(-128),
      index_z: nbt.byte(-128),
      blocks: (() => {
        const b = new Int8Array(32768);
        b[0] = 1;
        return nbt.byteArray(b);
      })(),
      palette_blocks: nbt.list(Tag.String, [nbt.string('default:void'), nbt.string('default:iron_block')]),
      directions: nbt.intArray(new Int32Array(0)),
      rotations: nbt.intArray(new Int32Array(0)),
    });
    const chunkB = nbt.compound({
      index_x: nbt.byte(127),
      index_y: nbt.byte(127),
      index_z: nbt.byte(127),
      blocks: (() => {
        const b = new Int8Array(32768);
        b[32767] = 1;
        return nbt.byteArray(b);
      })(),
      palette_blocks: nbt.list(Tag.String, [nbt.string('default:void'), nbt.string('default:iron_block')]),
      directions: nbt.intArray(new Int32Array(0)),
      rotations: nbt.intArray(new Int32Array(0)),
    });
    const raw = writeNbt({
      name: 'ship',
      value: nbt.compound({
        format: nbt.int(1),
        entity: nbt.compound({ chunks: nbt.list(Tag.Compound, [chunkA, chunkB]) }),
      }),
    });
    expect(() => readSbs(raw)).toThrow(/limit|too large/i);
  });

  it('caps malformed .sbs chunk block arrays at 32768 cells so trailing bytes do not spill into neighbor chunks', () => {
    const oversized = new Int8Array(33000);
    oversized[0] = 1;
    oversized[32768] = 1; // index outside 32x32x32 chunk
    const raw = writeNbt({
      name: 'ship',
      value: nbt.compound({
        format: nbt.int(1),
        entity: nbt.compound({
          chunks: nbt.list(Tag.Compound, [
            nbt.compound({
              index_x: nbt.byte(0),
              index_y: nbt.byte(0),
              index_z: nbt.byte(0),
              blocks: nbt.byteArray(oversized),
              palette_blocks: nbt.list(Tag.String, [nbt.string('default:void'), nbt.string('default:iron_block')]),
              directions: nbt.intArray(new Int32Array(0)),
              rotations: nbt.intArray(new Int32Array(0)),
            }),
          ]),
        }),
      }),
    });
    const { grid } = readSbs(raw);
    expect(countBlocks(grid)).toBe(1);
    expect(grid.size).toEqual([1, 1, 1]);
  });

  it('preserves non-zero chunk rotations even when directions omits the cell entry', () => {
    const blocks = new Int8Array(32768);
    blocks[0] = 1;
    const raw = writeNbt({
      name: 'ship',
      value: nbt.compound({
        format: nbt.int(1),
        entity: nbt.compound({
          chunks: nbt.list(Tag.Compound, [
            nbt.compound({
              index_x: nbt.byte(0),
              index_y: nbt.byte(0),
              index_z: nbt.byte(0),
              blocks: nbt.byteArray(blocks),
              palette_blocks: nbt.list(Tag.String, [nbt.string('default:void'), nbt.string('default:iron_block')]),
              directions: nbt.intArray(new Int32Array(0)),
              rotations: nbt.intArray(Int32Array.from([0, 3])),
            }),
          ]),
        }),
      }),
    });
    const { grid } = readSbs(raw);
    expect(decodeOrient(grid.orient[0]!)).toEqual({ direction: 0, rotation: 3 });
  });

  it('treats void/air palette names at non-zero indices as air during writeSbs and chunkCount (incl. fast-check custom_mod:air counterexample)', () => {
    const grid = createGrid([0, 0, 0], [3, 1, 1]);
    grid.data[0] = paletteIndex(grid, 'default:void');
    grid.data[1] = paletteIndex(grid, 'custom_mod:air');
    grid.data[2] = paletteIndex(grid, 'default:iron_block');
    expect(chunkCount(grid)).toBe(1);
    const { meta, grid: parsed } = readSbs(writeSbs(grid));
    expect(meta.blocks).toBe(1);
    expect(countBlocks(parsed)).toBe(1);
  });

  it('normalizes negative and >3 rotations in encodeOrient so multi-block place + erase cleans up all cells', () => {
    expect(decodeOrient(encodeOrient(-1, -1))).toEqual({ direction: 5, rotation: 3 });
    expect(decodeOrient(encodeOrient(6, 4))).toEqual({ direction: 0, rotation: 0 });

    const base = createGrid([0, 0, 0], [1, 1, 1]);
    base.data[0] = paletteIndex(base, 'default:hull');
    const sizeOf = (id: string): [number, number, number] => (id === 'default:beam' ? [2, 1, 1] : [1, 1, 1]);

    const placed = applyEdits(
      base,
      [{ type: 'place', pos: [2, 0, 0], blockId: 'default:beam', direction: 1, rotation: -1 }],
      sizeOf,
    );
    expect(countBlocks(placed)).toBe(3);

    // Erase from the non-anchor cell of the placed beam (world [2, 1, 0] or [2, 0, -1] depending on orientationMatrix(1, 3))
    let beamOtherPos: [number, number, number] | null = null;
    for (let y = 0; y < placed.size[1]; y++) {
      for (let z = 0; z < placed.size[2]; z++) {
        for (let x = 0; x < placed.size[0]; x++) {
          const idx = (y * placed.size[2] + z) * placed.size[0] + x;
          if (placed.offsets.has(idx)) {
            beamOtherPos = [placed.min[0] + x, placed.min[1] + y, placed.min[2] + z];
          }
        }
      }
    }
    expect(beamOtherPos).not.toBeNull();
    const erased = applyEdits(placed, [{ type: 'erase', pos: beamOtherPos! }], sizeOf);
    expect(countBlocks(erased)).toBe(1);
    expect(erased.offsets.size).toBe(0);
  });
});
