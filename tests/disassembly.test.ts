import { describe, expect, it } from 'vitest';
import {
  calculateDisassemblyReturn,
  type DisassemblyConfig,
  type BlueprintLookup,
} from '../src/core/disassembly';
import type { BlueprintJSON } from '../src/core/recipes';

describe('Disassembly Return Calculation Algorithms', () => {
  const defaultConfig: DisassemblyConfig = {
    DefaultReturnPercent: 50,
    DefaultDurationSec: 10,
    Items: [
      { Item: 'titanium_block_heavy', ReturnPercent: 100 },
      { Item: 'custom_crate', Products: [{ Item: 'titanium_panels', Quantity: 3 }] },
      { Item: 'unstable_device', Disabled: true },
      { Item: 'microchip', InputQuantity: 2 },
      { Item: 'heavy_turret', DurationSec: 25 },
    ],
  };

  const sampleBlueprints = new Map<string, BlueprintJSON>([
    [
      'aluminium_wall',
      {
        Product: { Item: 'aluminium_wall', Quantity: 1 },
        Ingredients: [{ Item: 'aluminium_panels', Quantity: 4 }],
      },
    ],
    [
      'widget_cheap',
      {
        Product: { Item: 'widget_cheap', Quantity: 1 },
        Ingredients: [{ Item: 'iron_ingot', Quantity: 1 }],
      },
    ],
    [
      'titanium_block_heavy',
      {
        Product: { Item: 'titanium_block_heavy', Quantity: 1 },
        Ingredients: [{ Item: 'titanium_panels', Quantity: 4 }],
      },
    ],
    [
      'energy_shield',
      {
        Product: { Item: 'energy_shield', Quantity: 1 },
        Ingredients: [
          { Item: 'copper_wire', Quantity: 6 },
          { Item: '$power', Quantity: 150 },
          { Item: '$health', Quantity: 20 },
        ],
      },
    ],
    [
      'cable_bundle',
      {
        Product: { Item: 'cable_bundle', Quantity: 4 },
        Ingredients: [
          { Item: 'copper_wire', Quantity: 2 },
          { Item: 'rubber', Quantity: 4 },
        ],
      },
    ],
  ]);

  const lookup: BlueprintLookup = {
    getBlueprint: (itemId: string) => sampleBlueprints.get(itemId),
  };

  it('calculates standard 50% pro-rated return with floor rounding', () => {
    const res = calculateDisassemblyReturn('aluminium_wall', defaultConfig, lookup);
    expect(res).not.toBeNull();
    expect(res!.disabled).toBe(false);
    expect(res!.inputQuantity).toBe(1);
    expect(res!.products).toEqual([{ Item: 'aluminium_panels', Quantity: 2 }]);
    expect(res!.durationSec).toBe(10);
  });

  it('marks item as untakeable if all ingredients round down to 0 at default percent', () => {
    // 1 iron_ingot * 50% = 0.5 -> floor = 0
    const res = calculateDisassemblyReturn('widget_cheap', defaultConfig, lookup);
    expect(res).not.toBeNull();
    // When 0 items returned after rounding, item cannot be disassembled
    expect(res!.disabled).toBe(true);
    expect(res!.products).toHaveLength(0);
  });

  it('applies item-specific ReturnPercent override from disassembly.json (100%)', () => {
    // titanium_block_heavy has ReturnPercent: 100 in config
    const res = calculateDisassemblyReturn('titanium_block_heavy', defaultConfig, lookup);
    expect(res).not.toBeNull();
    expect(res!.disabled).toBe(false);
    // 4 titanium_panels * 100% = 4
    expect(res!.products).toEqual([{ Item: 'titanium_panels', Quantity: 4 }]);
  });

  it('uses explicit fixed Products override from disassembly.json ignoring blueprint', () => {
    const res = calculateDisassemblyReturn('custom_crate', defaultConfig, lookup);
    expect(res).not.toBeNull();
    expect(res!.disabled).toBe(false);
    expect(res!.inputQuantity).toBe(1);
    expect(res!.products).toEqual([{ Item: 'titanium_panels', Quantity: 3 }]);
  });

  it('respects Disabled: true flag in disassembly.json', () => {
    const res = calculateDisassemblyReturn('unstable_device', defaultConfig, lookup);
    expect(res).not.toBeNull();
    expect(res!.disabled).toBe(true);
    expect(res!.products).toHaveLength(0);
  });

  it('strictly excludes virtual ingredients ($health, $power) from returned products', () => {
    const res = calculateDisassemblyReturn('energy_shield', defaultConfig, lookup);
    expect(res).not.toBeNull();
    expect(res!.disabled).toBe(false);
    // Only copper_wire returns (6 * 50% = 3). $power and $health are excluded completely.
    expect(res!.products).toEqual([{ Item: 'copper_wire', Quantity: 3 }]);
    expect(res!.products.some((p) => p.Item.startsWith('$'))).toBe(false);
  });

  it('scales input batch quantity matching blueprint output count', () => {
    // cable_bundle blueprint produces 4 items
    const res = calculateDisassemblyReturn('cable_bundle', defaultConfig, lookup);
    expect(res).not.toBeNull();
    expect(res!.inputQuantity).toBe(4);
    // copper_wire: 2 * 50% = 1; rubber: 4 * 50% = 2
    expect(res!.products).toEqual([
      { Item: 'copper_wire', Quantity: 1 },
      { Item: 'rubber', Quantity: 2 },
    ]);
  });

  it('resolves duration precedence: Item DurationSec -> DefaultDurationSec', () => {
    const normal = calculateDisassemblyReturn('aluminium_wall', defaultConfig, lookup);
    const heavy = calculateDisassemblyReturn('heavy_turret', defaultConfig, lookup);

    expect(normal!.durationSec).toBe(10); // default
    expect(heavy!.durationSec).toBe(25);  // override on item
  });

  it('handles missing Items array gracefully in config without throwing', () => {
    const configWithoutItems: DisassemblyConfig = {
      DefaultReturnPercent: 50,
      DefaultDurationSec: 10,
    };
    const res = calculateDisassemblyReturn('aluminium_wall', configWithoutItems, lookup);
    expect(res).not.toBeNull();
    expect(res!.disabled).toBe(false);
    expect(res!.products).toEqual([{ Item: 'aluminium_panels', Quantity: 2 }]);
  });
});
