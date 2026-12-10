// How a mob's model moves in previews, from its `Animation` field (no DOM, no Three.js). The game's field help:
// organic breathes and squashes when it bites or is hurt; pulse is a slow living pulse that quickens while hunting;
// mechanical keeps its size and only jolts when hit (a robot's metal does not breathe).

export type MobAnimationStyle = 'organic' | 'pulse' | 'mechanical';
export type MobMotionState = 'Idle' | 'Walk' | 'Eating' | 'Bite' | 'Hurt';

/** The `Animation` value as one of the three styles; anything else is organic, the game's default. */
export function mobAnimationStyle(raw: unknown): MobAnimationStyle {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return v === 'pulse' || v === 'mechanical' ? v : 'organic';
}

export interface MobModelMotion {
  /** Scale of the model on x, y, z. */
  scale: [number, number, number];
  /** Sideways offset of the model (the jolt of a mechanical mob when hit). */
  offsetX: number;
}

/** Scale and offset of the model at `time` seconds in `state`. */
export function mobModelMotion(style: MobAnimationStyle, state: MobMotionState, time: number): MobModelMotion {
  if (style === 'mechanical') {
    // Same size always; a short sharp shake while hurt.
    return { scale: [1, 1, 1], offsetX: state === 'Hurt' ? Math.sin(time * 40) * 0.03 : 0 };
  }
  if (style === 'pulse') {
    // Swells evenly on every axis: slow at rest, quicker while it hunts or attacks.
    const hunting = state === 'Walk' || state === 'Bite';
    const k = Math.sin(time * (hunting ? 4.5 : 1.6)) * (state === 'Hurt' ? 0.07 : 0.04);
    return { scale: [1 + k, 1 + k, 1 + k], offsetX: 0 };
  }
  const rate = state === 'Walk' ? 7 : state === 'Bite' ? 10 : 2.5;
  const amp = state === 'Walk' ? 0.05 : state === 'Hurt' ? 0.08 : 0.03;
  const k = Math.sin(time * rate) * amp;
  return { scale: [1 - k * 0.5, 1 + k, 1 - k * 0.5], offsetX: 0 };
}
