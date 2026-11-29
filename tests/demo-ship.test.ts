import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { countBlocks } from '../src/core/grid';
import { readSbs } from '../src/core/sbs';
import { fallbackGameSet } from '../src/core/fallback';
import { buildStarterCorvetteGrid } from '../scripts/generate-demo-ship';

describe('Starter Corvette Mk1 demo ship', () => {
  it('public/demo/starter_corvette.sbs parses cleanly and matches the procedural generator', () => {
    const filePath = resolve(process.cwd(), 'public', 'demo', 'starter_corvette.sbs');
    const bytes = new Uint8Array(readFileSync(filePath));
    const parsed = readSbs(bytes);
    const expected = buildStarterCorvetteGrid();
    const expectedCount = countBlocks(expected);
    const gs = fallbackGameSet();

    expect(parsed.meta.id).toBe('starter_corvette_mk1');
    expect(parsed.meta.name).toBe('Starter Corvette Mk1');
    expect(parsed.meta.author).toBe('olekkut');
    expect(parsed.meta.blocks).toBe(expectedCount);
    expect(countBlocks(parsed.grid)).toBe(expectedCount);
    expect(parsed.meta.gamesets).toEqual(['default']);

    // Every non-void block in the demo ship must exist in the built-in fallback GameSet
    for (const id of parsed.grid.palette) {
      if (!id || id.endsWith(':void')) continue;
      expect(gs.byId.has(id), `Unknown fallback block: ${id}`).toBe(true);
    }
  });
});
