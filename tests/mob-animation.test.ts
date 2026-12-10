import { describe, expect, it } from 'vitest';
import { mobAnimationStyle, mobModelMotion } from '../src/core/mob-animation';

describe('mob animation styles follow the Animation field', () => {
  it('reads the style, defaulting to organic like the game', () => {
    expect(mobAnimationStyle('mechanical')).toBe('mechanical');
    expect(mobAnimationStyle(' Pulse ')).toBe('pulse');
    expect(mobAnimationStyle(undefined)).toBe('organic');
    expect(mobAnimationStyle('wobbly')).toBe('organic');
  });

  it('a mechanical mob (Security Guard) never changes size, in any state', () => {
    for (const state of ['Idle', 'Walk', 'Bite', 'Hurt', 'Eating'] as const) {
      for (const t of [0.1, 0.37, 1.2, 2.9]) {
        expect(mobModelMotion('mechanical', state, t).scale).toEqual([1, 1, 1]);
      }
    }
    // It jolts when hit, and stays still otherwise.
    expect(Math.abs(mobModelMotion('mechanical', 'Hurt', 0.01).offsetX)).toBeGreaterThan(0);
    expect(mobModelMotion('mechanical', 'Idle', 0.01).offsetX).toBe(0);
  });

  it('an organic mob (Mineral Parasite) breathes; a pulse mob swells evenly', () => {
    const organic = mobModelMotion('organic', 'Idle', 0.5).scale;
    expect(organic[1]).not.toBe(1);
    expect(organic[0]).not.toBe(organic[1]); // squash and stretch
    const pulse = mobModelMotion('pulse', 'Idle', 0.5).scale;
    expect(pulse[0]).toBe(pulse[1]);
    expect(pulse[0]).not.toBe(1);
  });
});
