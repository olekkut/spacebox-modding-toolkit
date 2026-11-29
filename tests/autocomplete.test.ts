import { describe, it, expect } from 'vitest';
import { filterAutocomplete, refKindForInput } from '../src/ui/components/autocomplete';

describe('autocomplete helpers', () => {
  it('ranks prefix matches before substring matches', () => {
    const opts = ['ironLight', 'ironOre', 'basicIron', 'copper'].map((value) => ({ value }));
    expect(filterAutocomplete(opts, 'iron').map((o) => o.value)).toEqual(['ironLight', 'ironOre', 'basicIron']);
    expect(filterAutocomplete(opts, '').length).toBe(4);
    expect(filterAutocomplete(opts, 'zzz')).toEqual([]);
  });

  it('classifies reference inputs by id or data-ref', () => {
    expect(refKindForInput('it-w-sound-in')).toBe('sound');
    expect(refKindForInput('it-w-proj-in')).toBe('projectile');
    expect(refKindForInput('mo-loot-in')).toBe('loot');
    expect(refKindForInput('mo-model-in')).toBe('model');
    expect(refKindForInput('dis-item-id-in')).toBe('item_or_block');
    expect(refKindForInput('rcp-prod-item')).toBe('item_or_block');
    expect(refKindForInput('tut-step-reward-item-in')).toBe('item_or_block');
    expect(refKindForInput('ov-author')).toBeNull();
    expect(refKindForInput('x', 'block')).toBe('block');
  });
});
