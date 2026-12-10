// Shared workspace state: small typed slices with change listeners, so windows react to state instead of calling each
// other. See docs/architecture/ui-modules.md, section 3.2.

export interface Slice<T extends object> {
  get(): Readonly<T>;
  /** Changes the given fields; listeners run once, and only if a value actually changed. */
  set(patch: Partial<T>): void;
  /** Listens for changes. Returns a remover. */
  on(fn: (next: Readonly<T>, prev: Readonly<T>) => void): () => void;
}

export function createSlice<T extends object>(initial: T): Slice<T> {
  let state: T = { ...initial };
  const listeners = new Set<(next: Readonly<T>, prev: Readonly<T>) => void>();
  return {
    get: () => state,
    set(patch) {
      let changed = false;
      for (const k of Object.keys(patch) as Array<keyof T>) {
        if (!Object.is(state[k], patch[k])) {
          changed = true;
          break;
        }
      }
      if (!changed) return;
      const prev = state;
      state = { ...state, ...patch };
      for (const fn of [...listeners]) {
        try {
          fn(state, prev);
        } catch (err) {
          // One broken window must not stop the others from updating.
          console.error(err);
        }
      }
    },
    on(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

/**
 * Migration helper: turns `target[key]` into an accessor for `slice[field]`, so existing code that reads and writes
 * the plain property keeps working while every write now notifies the slice's listeners. The property's current
 * value becomes the slice's value.
 */
export function bridgeField<T extends object, K extends keyof T>(
  target: object,
  key: string,
  slice: Slice<T>,
  field: K,
): void {
  const current = (target as Record<string, unknown>)[key];
  if (current !== undefined) slice.set({ [field]: current } as unknown as Partial<T>);
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: true,
    get: () => slice.get()[field],
    set: (v: T[K]) => slice.set({ [field]: v } as unknown as Partial<T>),
  });
}
