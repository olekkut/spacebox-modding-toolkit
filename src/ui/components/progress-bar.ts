// Unified non-blocking DCC Studio progress bar (footer status bar + 2px top track)
// and per-panel / per-viewport inline progress indicators backed by ProgressManager.

import {
  globalProgress,
  yieldToUi,
  type ProgressManager,
  type ProgressTaskState,
} from '../../core/async-progress';
import { iconSvg } from './icons';

interface DocLike {
  createElement: (tag: string) => HTMLElement;
  createDocumentFragment?: () => DocumentFragment;
  getElementById?: (id: string) => HTMLElement | null;
  head?: HTMLElement | null;
}

function getDoc(ref?: HTMLElement | null): DocLike | null {
  const owner = (ref as unknown as { ownerDocument?: DocLike } | null | undefined)?.ownerDocument;
  if (owner && typeof owner.createElement === 'function') return owner;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    return document as unknown as DocLike;
  }
  return null;
}

/**
 * Returns true in real browser / full DOM environments where `requestAnimationFrame`
 * and `createDocumentFragment` exist (false in lightweight `MockElement` unit tests).
 */
export function isRealBrowserDom(ref?: HTMLElement | null): boolean {
  const doc = getDoc(ref);
  return Boolean(
    doc &&
      typeof doc.createDocumentFragment === 'function' &&
      typeof requestAnimationFrame === 'function',
  );
}

const SPINNER_STYLE_ID = 'dcc-progress-spinner-css';

function ensureProgressSpinnerStyles(doc: DocLike | null): void {
  if (!doc?.head) return;
  const existing =
    typeof doc.getElementById === 'function'
      ? doc.getElementById(SPINNER_STYLE_ID)
      : (doc.head.querySelector?.(`#${SPINNER_STYLE_ID}`) as HTMLElement | null);
  if (existing) return;
  try {
    const styleEl = doc.createElement('style');
    styleEl.id = SPINNER_STYLE_ID;
    styleEl.textContent = [
      '@keyframes dcc-spin-rot { to { transform: rotate(360deg); } }',
      '.dcc-spinner { display: inline-flex; align-items: center; justify-content: center; flex: none; color: var(--accent); animation: dcc-spin-rot 0.75s linear infinite; }',
      '@media (prefers-reduced-motion: reduce) { .dcc-spinner { animation: none; } }',
    ].join('\n');
    doc.head.appendChild(styleEl);
  } catch {
    /* ignore read-only head in synthetic environments */
  }
}

/** Clean-room 14x14 monochrome/accent loading spinner SVG (zero external assets or emojis). */
export function spinnerSvg(size = 12): string {
  return `<svg class="dcc-spinner-svg" width="${size}" height="${size}" viewBox="0 0 14 14" aria-hidden="true" style="display:block;flex:none;"><circle cx="7" cy="7" r="5" fill="none" stroke="var(--line2, #383842)" stroke-width="1.6"/><path d="M7 2a5 5 0 0 1 5 5" fill="none" stroke="var(--accent, #d9822b)" stroke-width="1.6" stroke-linecap="round"/></svg>`;
}

function createSpinnerEl(doc: DocLike, size = 12, id?: string): HTMLElement {
  const span = doc.createElement('span');
  if (id) span.id = id;
  span.className = 'dcc-spinner';
  span.style.width = `${size}px`;
  span.style.height = `${size}px`;
  span.style.display = 'inline-flex';
  span.style.alignItems = 'center';
  span.style.justifyContent = 'center';
  span.style.color = 'var(--accent)';
  span.innerHTML = spinnerSvg(size);
  return span;
}

function isAttachedChild(parent: HTMLElement, child: HTMLElement): boolean {
  if (child.parentElement !== parent) return false;
  const list = parent.children as unknown as ArrayLike<Element> | undefined;
  if (!list) return true;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === (child as unknown as Element)) return true;
  }
  return false;
}

function setVisible(el: HTMLElement, visible: boolean, displayWhenVisible: string): void {
  el.hidden = !visible;
  el.style.display = visible ? displayWhenVisible : 'none';
}

/**
 * Browser frame scheduler that prefers `requestAnimationFrame` when available,
 * with a short timer fallback so background tabs and mock-DOM unit tests never stall.
 */
export function uiFrameScheduler(cb: () => void): void {
  if (typeof requestAnimationFrame === 'function') {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      cb();
    };
    const fallback = setTimeout(finish, 16);
    requestAnimationFrame(() => {
      clearTimeout(fallback);
      finish();
    });
    return;
  }
  setTimeout(cb, 0);
}

/** Yields one UI frame to allow progress bars and status text to paint smoothly. */
export function uiFrameYield(): Promise<void> {
  if (typeof requestAnimationFrame === 'function') {
    return yieldToUi(0, uiFrameScheduler);
  }
  return yieldToUi(0);
}

/**
 * Mounts and wires `#app-progress-wrap` in the footer beside `#app-state-pill`
 * and the 2px `#app-top-progress` track at the top of `#ws-stage` (or `root`).
 */
export function mountGlobalProgressBar(
  root: HTMLElement,
  manager: ProgressManager = globalProgress,
): () => void {
  if (!root) return () => {};
  const doc = getDoc(root);
  if (!doc) return () => {};
  ensureProgressSpinnerStyles(doc);

  let wrap =
    root.id === 'app-progress-wrap'
      ? root
      : (root.querySelector('#app-progress-wrap') as HTMLElement | null);
  let createdWrap = false;
  if (!wrap) {
    wrap = doc.createElement('span');
    wrap.id = 'app-progress-wrap';
    wrap.className = 'dcc-progress-wrap';
    const statePill = root.querySelector('#app-state-pill') as HTMLElement | null;
    const footLeft =
      statePill?.parentElement ??
      (root.querySelector('.foot-l') as HTMLElement | null) ??
      (root.querySelector('footer') as HTMLElement | null) ??
      root;
    const afterPill = statePill
      ? (() => {
          const siblings = footLeft.children as unknown as ArrayLike<HTMLElement>;
          for (let i = 0; i < siblings.length; i++) {
            if (siblings[i] === statePill) return siblings[i + 1] ?? null;
          }
          return null;
        })()
      : null;
    if (afterPill && typeof footLeft.insertBefore === 'function') {
      footLeft.insertBefore(wrap, afterPill);
    } else {
      footLeft.appendChild(wrap);
    }
    createdWrap = true;
  }

  let bar = wrap.querySelector('#app-progress-bar') as HTMLElement | null;
  if (!bar) {
    bar = doc.createElement('span');
    bar.id = 'app-progress-bar';
    bar.className = 'dcc-progress-bar';
    wrap.appendChild(bar);
  }

  let statusSpinner = wrap.querySelector('#status-progress') as HTMLElement | null;
  let createdStatusSpinner = false;
  if (!statusSpinner) {
    statusSpinner = createSpinnerEl(doc, 11, 'status-progress');
    if (typeof wrap.insertBefore === 'function') {
      wrap.insertBefore(statusSpinner, bar);
    } else {
      wrap.appendChild(statusSpinner);
    }
    createdStatusSpinner = true;
  }

  let fill = bar.querySelector('#app-progress-fill') as HTMLElement | null;
  if (!fill) {
    fill = doc.createElement('span');
    fill.id = 'app-progress-fill';
    fill.className = 'dcc-progress-fill';
    bar.appendChild(fill);
  }

  let labelEl = wrap.querySelector('#app-progress-label') as HTMLElement | null;
  if (!labelEl) {
    labelEl = doc.createElement('span');
    labelEl.id = 'app-progress-label';
    labelEl.className = 'dcc-progress-label';
    wrap.appendChild(labelEl);
  }

  let pctEl = wrap.querySelector('#app-progress-pct') as HTMLElement | null;
  if (!pctEl) {
    pctEl = doc.createElement('span');
    pctEl.id = 'app-progress-pct';
    pctEl.className = 'dcc-progress-pct mono';
    wrap.appendChild(pctEl);
  }

  let cancelBtn = wrap.querySelector('#app-progress-cancel') as HTMLButtonElement | null;
  if (!cancelBtn) {
    cancelBtn = doc.createElement('button') as HTMLButtonElement;
    cancelBtn.id = 'app-progress-cancel';
    cancelBtn.className = 'dcc-progress-cancel';
    (cancelBtn as unknown as { type?: string }).type = 'button';
    wrap.appendChild(cancelBtn);
  }
  cancelBtn.innerHTML = iconSvg('stop', 10);
  cancelBtn.title = 'Cancel';
  cancelBtn.setAttribute?.('aria-label', 'Cancel');

  let topTrack = root.querySelector('#app-top-progress') as HTMLElement | null;
  let createdTop = false;
  if (!topTrack) {
    topTrack = doc.createElement('div');
    topTrack.id = 'app-top-progress';
    topTrack.className = 'dcc-top-progress';
    const stage = (root.querySelector('#ws-stage') as HTMLElement | null) ?? root;
    if (stage.firstChild && typeof stage.insertBefore === 'function') {
      stage.insertBefore(topTrack, stage.firstChild);
    } else {
      stage.appendChild(topTrack);
    }
    createdTop = true;
  }

  let topFill = topTrack.querySelector('#app-top-progress-fill') as HTMLElement | null;
  if (!topFill) {
    topFill = doc.createElement('div');
    topFill.id = 'app-top-progress-fill';
    topFill.className = 'dcc-top-progress-fill';
    topTrack.appendChild(topFill);
  }

  let cancellableId: string | undefined;
  const onCancelClick = (e: Event) => {
    e.preventDefault?.();
    e.stopPropagation?.();
    if (cancellableId) {
      manager.cancel(cancellableId);
    }
  };
  cancelBtn.addEventListener('click', onCancelClick);

  const sync = (): void => {
    const snap = manager.globalState();
    if (!snap.active) {
      cancellableId = undefined;
      setVisible(wrap!, false, 'inline-flex');
      setVisible(statusSpinner!, false, 'inline-flex');
      setVisible(topTrack!, false, 'block');
      bar!.classList.remove('indeterminate');
      topTrack!.classList.remove('indeterminate');
      fill!.style.width = '0%';
      topFill!.style.width = '0%';
      labelEl!.textContent = '';
      pctEl!.textContent = '';
      setVisible(pctEl!, false, 'inline');
      setVisible(cancelBtn!, false, 'inline-flex');
      return;
    }

    setVisible(wrap!, true, 'inline-flex');
    setVisible(statusSpinner!, true, 'inline-flex');
    setVisible(topTrack!, true, 'block');

    const isIndet = snap.indeterminate || snap.progress === null;
    bar!.classList.toggle('indeterminate', isIndet);
    topTrack!.classList.toggle('indeterminate', isIndet);

    if (!isIndet && snap.progress !== null) {
      const pct = Math.max(0, Math.min(100, Math.round(snap.progress)));
      fill!.style.width = `${pct}%`;
      topFill!.style.width = `${pct}%`;
      pctEl!.textContent = `${pct}%`;
      setVisible(pctEl!, true, 'inline');
    } else {
      fill!.style.width = '38%';
      topFill!.style.width = '38%';
      pctEl!.textContent = '';
      setVisible(pctEl!, false, 'inline');
    }

    const baseText = snap.step ? `${snap.label} — ${snap.step}` : snap.label;
    labelEl!.textContent = snap.count > 1 ? `${baseText} (+${snap.count - 1})` : baseText;

    cancellableId = snap.cancellableId;
    setVisible(cancelBtn!, Boolean(cancellableId), 'inline-flex');
  };

  sync();
  const unsub = manager.subscribe(() => sync());

  return () => {
    unsub();
    cancelBtn?.removeEventListener('click', onCancelClick);
    setVisible(wrap!, false, 'inline-flex');
    setVisible(statusSpinner!, false, 'inline-flex');
    setVisible(topTrack!, false, 'block');
    if (createdStatusSpinner) statusSpinner?.remove();
    if (createdWrap) wrap?.remove();
    if (createdTop) topTrack?.remove();
  };
}

/**
 * Mounts a compact non-blocking `.dcc-inline-progress` banner inside `container`
 * whenever `manager.forTarget(targetId)` has active tasks. Safe in MockElement environments.
 */
export function mountInlineProgress(
  container: HTMLElement,
  targetId: string,
  manager?: ProgressManager,
): () => void;
export function mountInlineProgress(
  container: HTMLElement,
  manager: ProgressManager,
  targetId: string,
): () => void;
export function mountInlineProgress(
  container: HTMLElement,
  targetOrManager: string | ProgressManager,
  managerOrTarget: ProgressManager | string = globalProgress,
): () => void {
  if (!container) return () => {};
  const doc = getDoc(container);
  if (!doc) return () => {};
  ensureProgressSpinnerStyles(doc);

  const targetId =
    typeof targetOrManager === 'string' ? targetOrManager : String(managerOrTarget);
  const manager =
    typeof targetOrManager === 'string'
      ? typeof managerOrTarget === 'string'
        ? globalProgress
        : managerOrTarget
      : targetOrManager;

  const banner = doc.createElement('div');
  banner.className = 'dcc-inline-progress';
  banner.dataset.targetId = targetId;
  banner.style.position = 'absolute';
  banner.style.left = '8px';
  banner.style.bottom = '8px';
  banner.style.zIndex = '35';
  banner.style.flexDirection = 'column';
  banner.style.gap = '4px';
  banner.style.minWidth = '196px';
  banner.style.padding = '5px 8px';
  banner.style.background = 'var(--panel2)';
  banner.style.border = '1px solid var(--line2)';
  banner.style.borderLeft = '2px solid var(--accent)';

  const row = doc.createElement('div');
  row.className = 'dcc-inline-progress-row';
  row.style.display = 'flex';
  row.style.alignItems = 'center';
  row.style.gap = '6px';

  const spinnerEl = createSpinnerEl(doc, 12);

  const labelEl = doc.createElement('span');
  labelEl.className = 'dcc-inline-progress-label';
  labelEl.style.flex = '1';
  labelEl.style.color = 'var(--text)';
  labelEl.style.fontSize = '10.5px';

  const pctEl = doc.createElement('span');
  pctEl.className = 'dcc-inline-progress-pct mono';
  pctEl.style.color = 'var(--accent)';
  pctEl.style.fontSize = '10px';

  const cancelBtn = doc.createElement('button') as HTMLButtonElement;
  cancelBtn.className = 'dcc-inline-progress-cancel';
  (cancelBtn as unknown as { type?: string }).type = 'button';
  cancelBtn.innerHTML = iconSvg('stop', 10);
  cancelBtn.title = 'Cancel';
  cancelBtn.setAttribute?.('aria-label', 'Cancel');

  row.appendChild(spinnerEl);
  row.appendChild(labelEl);
  row.appendChild(pctEl);
  row.appendChild(cancelBtn);

  const track = doc.createElement('div');
  track.className = 'dcc-inline-progress-bar';
  track.style.width = '100%';
  track.style.height = '4px';
  track.style.background = 'var(--panel)';
  track.style.border = '1px solid var(--line2)';
  track.style.overflow = 'hidden';

  const fill = doc.createElement('div');
  fill.className = 'dcc-inline-progress-fill';
  fill.style.height = '100%';
  fill.style.background = 'var(--accent)';
  track.appendChild(fill);

  banner.appendChild(row);
  banner.appendChild(track);

  let cancellableId: string | undefined;
  const onCancel = (e: Event) => {
    e.preventDefault?.();
    e.stopPropagation?.();
    if (cancellableId) {
      manager.cancel(cancellableId);
    }
  };
  cancelBtn.addEventListener('click', onCancel);

  const summarize = (tasks: ProgressTaskState[]): void => {
    if (tasks.length === 0) {
      cancellableId = undefined;
      labelEl.textContent = '';
      pctEl.textContent = '';
      setVisible(spinnerEl, false, 'inline-flex');
      setVisible(banner, false, 'flex');
      if (isAttachedChild(container, banner)) {
        banner.remove();
      }
      return;
    }

    const head = tasks[tasks.length - 1]!;
    let sum = 0;
    let detCount = 0;
    let nextCancel: string | undefined;
    for (const t of tasks) {
      if (t.progress !== null) {
        sum += t.progress;
        detCount++;
      }
      if (t.cancellable && !t.cancelled) {
        nextCancel = t.id;
      }
    }

    const pct = detCount > 0 ? Math.max(0, Math.min(100, Math.round(sum / detCount))) : null;
    const isIndet = pct === null || head.indeterminate;
    track.classList.toggle('indeterminate', isIndet);
    if (!isIndet && pct !== null) {
      fill.style.width = `${pct}%`;
      pctEl.textContent = `${pct}%`;
      setVisible(pctEl, true, 'inline');
    } else {
      fill.style.width = '38%';
      pctEl.textContent = '';
      setVisible(pctEl, false, 'inline');
    }

    labelEl.textContent = head.step ? `${head.label} — ${head.step}` : head.label;
    cancellableId = nextCancel;
    setVisible(spinnerEl, true, 'inline-flex');
    setVisible(cancelBtn, Boolean(cancellableId), 'inline-flex');
    setVisible(banner, true, 'flex');

    if (!container.style.position) {
      container.style.position = 'relative';
    }
    if (!isAttachedChild(container, banner)) {
      container.appendChild(banner);
    }
  };

  summarize(manager.forTarget(targetId));
  const unsub = manager.subscribe(() => {
    summarize(manager.forTarget(targetId));
  });

  return () => {
    unsub();
    cancelBtn.removeEventListener('click', onCancel);
    setVisible(banner, false, 'flex');
    banner.remove();
  };
}

export interface ProgressiveBatchHandle {
  cancel(): void;
  readonly active: boolean;
}

/**
 * Runs progressive slice rendering for large catalog/tree lists after painting an immediate
 * initial batch. Starts a `ProgressManager` task synchronously before yielding Frame 0 so both
 * `.dcc-inline-progress` and `#app-progress-wrap` (`#status-progress`) visibly appear right away.
 */
export function runProgressiveBatches<T>(opts: {
  items: readonly T[];
  startIndex: number;
  chunkSize: number;
  taskId: string;
  label: string;
  unitLabel?: string;
  targetId: string;
  manager?: ProgressManager;
  onBatch: (slice: readonly T[], sliceStart: number, doneCount: number, totalCount: number) => void;
  onComplete?: (completedAll: boolean) => void;
}): ProgressiveBatchHandle {
  const { items, chunkSize, taskId, label, targetId, onBatch, onComplete } = opts;
  const total = items.length;
  const start = Math.max(0, Math.min(total, opts.startIndex));
  if (start >= total) {
    onComplete?.(true);
    return {
      cancel() {},
      get active() {
        return false;
      },
    };
  }

  const manager = opts.manager ?? globalProgress;
  const unit = opts.unitLabel ? ` ${opts.unitLabel}` : '';
  const stepSize = Math.max(1, Math.floor(chunkSize) || 48);
  const initialPct = Math.max(5, Math.min(95, Math.round((start / total) * 100)));
  const reporter = manager.beginTask({
    id: taskId,
    label,
    step: `${start} / ${total}${unit}`,
    progress: initialPct,
    scope: 'panel',
    targetId,
    cancellable: true,
  });

  let cursor = start;
  let stopped = false;

  const finishJob = (completedAll: boolean): void => {
    if (stopped) return;
    stopped = true;
    reporter.finish();
    onComplete?.(completedAll);
  };

  const pump = (): void => {
    if (stopped || reporter.isCancelled()) {
      finishJob(false);
      return;
    }
    const end = Math.min(total, cursor + stepSize);
    const slice = items.slice(cursor, end);
    const sliceStart = cursor;
    cursor = end;
    try {
      onBatch(slice, sliceStart, cursor, total);
    } catch {
      finishJob(false);
      return;
    }
    if (stopped || reporter.isCancelled()) {
      finishJob(false);
      return;
    }
    const pct = Math.round((cursor / total) * 100);
    reporter.update(pct, `${cursor} / ${total}${unit}`);
    if (cursor >= total) {
      finishJob(true);
      return;
    }
    uiFrameScheduler(pump);
  };

  uiFrameScheduler(pump);

  return {
    cancel() {
      finishJob(false);
    },
    get active() {
      return !stopped;
    },
  };
}

export interface LazyMediaHydrator {
  observe(el: HTMLElement): void;
  disconnect(): void;
}

/**
 * Lazily hydrates 2D/3D thumbnail or icon slots via `IntersectionObserver` (prioritizing rows
 * scrolled into view) with a low-priority idle-slice fallback in real browsers.
 */
export function createLazyMediaHydrator(opts: {
  root?: HTMLElement | null;
  batchPerFrame?: number;
  idleBatch?: number;
  hydrate: (el: HTMLElement) => void;
}): LazyMediaHydrator {
  const batchPerFrame = Math.max(1, opts.batchPerFrame ?? 6);
  const idleBatch = Math.max(1, opts.idleBatch ?? 3);
  const priorityQueue: HTMLElement[] = [];
  const idlePool: HTMLElement[] = [];
  const inPriority = new Set<HTMLElement>();
  const hydrated = new WeakSet<HTMLElement>();

  let disconnected = false;
  let frameScheduled = false;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let observer: IntersectionObserver | null = null;

  const hydrateOne = (el: HTMLElement): void => {
    if (disconnected || hydrated.has(el)) return;
    hydrated.add(el);
    inPriority.delete(el);
    observer?.unobserve(el);
    try {
      opts.hydrate(el);
    } catch {
      /* ignore individual thumbnail decode/WebGL failures */
    }
  };

  const scheduleFramePump = (): void => {
    if (disconnected || frameScheduled || priorityQueue.length === 0) return;
    frameScheduled = true;
    uiFrameScheduler(() => {
      frameScheduled = false;
      if (disconnected) return;
      let count = 0;
      while (priorityQueue.length > 0 && count < batchPerFrame) {
        const next = priorityQueue.shift()!;
        if (hydrated.has(next)) continue;
        hydrateOne(next);
        count++;
      }
      if (priorityQueue.length > 0) {
        scheduleFramePump();
      }
    });
  };

  const scheduleIdleFallback = (): void => {
    if (disconnected || idleTimer !== null || idlePool.length === 0) return;
    if (!isRealBrowserDom(opts.root ?? null)) return;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (disconnected) return;
      if (priorityQueue.length > 0) {
        scheduleIdleFallback();
        return;
      }
      let count = 0;
      while (idlePool.length > 0 && count < idleBatch) {
        const next = idlePool.shift()!;
        if (hydrated.has(next)) continue;
        hydrateOne(next);
        count++;
      }
      if (idlePool.length > 0) {
        scheduleIdleFallback();
      }
    }, 36);
  };

  if (typeof IntersectionObserver === 'function') {
    try {
      observer = new IntersectionObserver(
        (entries) => {
          if (disconnected) return;
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const target = entry.target as HTMLElement;
            if (!hydrated.has(target) && !inPriority.has(target)) {
              inPriority.add(target);
              priorityQueue.push(target);
            }
          }
          scheduleFramePump();
        },
        {
          root: opts.root ?? null,
          rootMargin: '180px 0px',
        },
      );
    } catch {
      observer = null;
    }
  }

  return {
    observe(el: HTMLElement): void {
      if (disconnected || !el || hydrated.has(el)) return;
      if (observer) {
        observer.observe(el);
        idlePool.push(el);
        scheduleIdleFallback();
      } else if (isRealBrowserDom(opts.root ?? el)) {
        idlePool.push(el);
        scheduleIdleFallback();
      }
    },
    disconnect(): void {
      if (disconnected) return;
      disconnected = true;
      observer?.disconnect();
      observer = null;
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      priorityQueue.length = 0;
      idlePool.length = 0;
      inPriority.clear();
    },
  };
}
