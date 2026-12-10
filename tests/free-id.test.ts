import { describe, expect, it } from 'vitest';
import { freeId } from '../src/core/free-id';

describe('freeId', () => {
  it('keeps a free id and numbers a taken one', () => {
    const taken = new Set(['a_copy', 'a_copy_2']);
    expect(freeId('b_copy', (k) => taken.has(k))).toBe('b_copy');
    expect(freeId('a_copy', (k) => taken.has(k))).toBe('a_copy_3');
  });
});
