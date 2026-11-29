// Handles stale lazy-loaded Vite chunks when a newer build is deployed to GitHub Pages
// while a user already has the app open in their browser tab.

const STALE_CHUNK_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /unable to preload css/i,
  /chunkloaderror/i,
  /loading chunk [\w-]+ failed/i,
];

/** Returns true if an error looks like a 404 / stale-hash dynamic import failure after a deploy. */
export function isStaleChunkError(err: unknown): boolean {
  if (!err) return false;
  const parts: string[] = [];
  if (typeof err === 'string') parts.push(err);
  else if (typeof err === 'object') {
    const rec = err as { name?: unknown; message?: unknown; payload?: unknown };
    if (typeof rec.name === 'string') parts.push(rec.name);
    if (typeof rec.message === 'string') parts.push(rec.message);
    if (rec.payload && rec.payload !== err && isStaleChunkError(rec.payload)) return true;
  }
  const text = parts.join(' ');
  return STALE_CHUNK_PATTERNS.some((re) => re.test(text));
}

export interface ChunkRecoveryOptions {
  /** Called once (debounced) when a stale chunk is detected after a live deploy. */
  onStaleChunk: (context: string) => void;
  /** Minimum ms between duplicate prompts. Default 5000 ms. */
  debounceMs?: number;
  /** Optional custom event target (defaults to `window`). */
  target?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
}

/**
 * Listens for Vite's `vite:preloadError` event so an open tab does not crash silently
 * when GitHub Pages replaces hashed JS/CSS chunks during a deploy.
 */
export function installChunkRecovery(opts: ChunkRecoveryOptions): () => void {
  const target = opts.target ?? (typeof window !== 'undefined' ? window : null);
  if (!target) return () => {};
  const debounceMs = opts.debounceMs ?? 5000;
  let lastNotifiedAt = -Infinity;

  const notifyOnce = (context: string) => {
    const now = Date.now();
    if (now - lastNotifiedAt < debounceMs) return;
    lastNotifiedAt = now;
    opts.onStaleChunk(context);
  };

  const onPreloadError = (ev: Event) => {
    ev.preventDefault?.();
    notifyOnce('workspace module');
  };

  target.addEventListener('vite:preloadError', onPreloadError);
  return () => target.removeEventListener('vite:preloadError', onPreloadError);
}

/**
 * Inspects a dynamic `import()` rejection. If it matches a stale-chunk error,
 * invokes `onStaleChunk` and returns `true` so callers can recover gracefully.
 */
export function handleDynamicImportFailure(
  err: unknown,
  context: string,
  onStaleChunk: (context: string) => void,
): boolean {
  if (!isStaleChunkError(err)) return false;
  onStaleChunk(context);
  return true;
}

/**
 * Schedules a low-priority background warm-up of lazy workspace chunks after startup.
 * Once loaded into browser memory, a subsequent GitHub Pages deploy cannot break
 * switching tabs inside the open session.
 */
export function scheduleChunkWarmup(loaders: Array<() => Promise<unknown>>, delayMs = 3500): void {
  if (typeof window === 'undefined') return;
  const run = () => {
    for (const load of loaders) {
      void load().catch(() => {
        /* Ignore background warm-up errors; active click path handles recovery. */
      });
    }
  };
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  setTimeout(() => {
    if (typeof ric === 'function') ric(run, { timeout: 4000 });
    else run();
  }, delayMs);
}
