import { describe, expect, it } from 'vitest';
import { decode } from 'fast-png';
import { CHROMA_PALETTE, buildChromaHullFiles, chromaBlocks, withChromaHull } from '../src/core/chromahull';
import { fallbackGameSet } from '../src/core/fallback';

const dec = new TextDecoder();
const files = buildChromaHullFiles();
const read = (p: string) => JSON.parse(dec.decode(files[p]!));

describe('ChromaHull extension', () => {
  it('has the v0.1.5 extension config', () => {
    const c = read('config.json');
    expect(c).toMatchObject({ ModId: 'chromahull', ModName: "olekkut's ChromaHull", Version: '0.1.0', Extends: 'default', Author: 'olekkut' });
  });

  it('builds 16 hulls, 16 heavy blocks and 2 hazard blocks with recipes', () => {
    expect(CHROMA_PALETTE).toHaveLength(16);
    const blocks = chromaBlocks();
    expect(blocks).toHaveLength(34);
    expect(read('Blocks/ColoredHulls/hull_red/blueprint.json')).toEqual({ Product: { Item: 'hull_red', Quantity: 1 }, Ingredients: [{ Item: 'iron_panels', Quantity: 1 }, { Item: 'plastic', Quantity: 1 }] });
    expect(read('Blocks/ColoredHulls/heavy_hull_red/heavy_hull_red.json')).toMatchObject({ Mass: 8, Durability: 100, PowerToDrill: 4, Sounds: { Place: 'blockPlaceHeavy' } });
    expect(read('Blocks/order.json')).toHaveLength(34);
  });

  it('writes 32x32 textures and a 128x128 icon', () => {
    const tex = decode(files['Blocks/ColoredHulls/hazard_yellow_black/chromaHazardYellow.png']!);
    expect([tex.width, tex.height]).toEqual([32, 32]);
    const icon = decode(files['icon.png']!);
    expect([icon.width, icon.height]).toEqual([128, 128]);
  });

  it('patches Paint to stack and be craftable', () => {
    expect(read('Items/Patches/paint/paint.json')).toEqual({ ID: 'paint', Category: 'items', MaxStack: 64 });
    expect(read('Items/Patches/paint/blueprint.json').Product).toEqual({ Item: 'paint', Quantity: 4 });
  });

  it('adds hulls to the MetalBlocks pool only when asked', () => {
    const base = fallbackGameSet();
    const withColors = withChromaHull(base);
    expect(base.byId.has('chromahull:hull_red')).toBe(false);
    expect(withColors.byId.get('chromahull:hull_red')?.category).toBe('MetalBlocks');
    expect(withColors.byId.get('chromahull:hazard_yellow_black')?.category).toBe('ColoredHulls');
  });
});

describe('ChromaHull strings and schema', () => {
  it('patches Paint with the items category', () => {
    expect(read('Items/Patches/paint/paint.json')).toEqual({ ID: 'paint', Category: 'items', MaxStack: 64 });
  });

  it('uses only printable ASCII in every JSON string and short block names', () => {
    const strings: string[] = [];
    const walk = (v: unknown) => { if (typeof v === 'string') strings.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    for (const [p, bytes] of Object.entries(files)) if (p.endsWith('.json')) walk(JSON.parse(dec.decode(bytes)));
    expect(strings.length).toBeGreaterThan(100);
    for (const s of strings) expect(s).toMatch(/^[\x20-\x7E]*$/);
    for (const b of chromaBlocks()) { expect(b.name.length).toBeLessThanOrEqual(21); expect(b.description).toMatch(/^[\x20-\x7E]*$/); }
  });

  it('omits Type on blocks like vanilla MetalBlocks', () => {
    expect(read('Blocks/ColoredHulls/hull_red/hull_red.json')).not.toHaveProperty('Type');
  });
});
