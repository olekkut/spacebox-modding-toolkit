import { describe, it, expect, vi } from 'vitest';
import {
  handleDynamicImportFailure,
  installChunkRecovery,
  isStaleChunkError,
} from '../src/ui/components/chunk-recovery';

describe('Stale-Chunk Recovery After Live Deploy', () => {
  it('detects Vite / browser dynamic-import 404 errors and ignores normal errors', () => {
    expect(isStaleChunkError(new TypeError('Failed to fetch dynamically imported module: https://example.com/assets/studio-panel-abc.js'))).toBe(true);
    expect(isStaleChunkError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isStaleChunkError(new Error('Unable to preload CSS for /assets/foo.css'))).toBe(true);
    expect(isStaleChunkError({ name: 'ChunkLoadError', message: 'Loading chunk 12 failed' })).toBe(true);
    expect(isStaleChunkError({ payload: new Error('Failed to fetch dynamically imported module') })).toBe(true);

    expect(isStaleChunkError(new Error('Invalid JSON syntax on line 4'))).toBe(false);
    expect(isStaleChunkError(null)).toBe(false);
    expect(isStaleChunkError(undefined)).toBe(false);
  });

  it('intercepts vite:preloadError, prevents default crash, and debounces duplicate prompts', () => {
    const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
    const fakeTarget = {
      addEventListener: (type: string, fn: EventListenerOrEventListenerObject) => {
        const set = listeners.get(type) ?? new Set();
        set.add(fn);
        listeners.set(type, set);
      },
      removeEventListener: (type: string, fn: EventListenerOrEventListenerObject) => {
        listeners.get(type)?.delete(fn);
      },
    };

    const onStale = vi.fn();
    const dispose = installChunkRecovery({ onStaleChunk: onStale, debounceMs: 5000, target: fakeTarget });

    const prevent1 = vi.fn();
    const prevent2 = vi.fn();
    for (const fn of listeners.get('vite:preloadError') ?? []) {
      (fn as EventListener)({ preventDefault: prevent1 } as unknown as Event);
      (fn as EventListener)({ preventDefault: prevent2 } as unknown as Event);
    }

    expect(prevent1).toHaveBeenCalledTimes(1);
    expect(prevent2).toHaveBeenCalledTimes(1);
    expect(onStale).toHaveBeenCalledTimes(1);

    dispose();
    expect(listeners.get('vite:preloadError')?.size ?? 0).toBe(0);
  });

  it('handles dynamic import failures selectively', () => {
    const onStale = vi.fn();
    expect(handleDynamicImportFailure(new Error('Failed to fetch dynamically imported module'), '3D Design Studio', onStale)).toBe(true);
    expect(onStale).toHaveBeenCalledWith('3D Design Studio');

    expect(handleDynamicImportFailure(new Error('Some unrelated runtime bug'), '3D Design Studio', onStale)).toBe(false);
    expect(onStale).toHaveBeenCalledTimes(1);
  });
});
