// Pure task & chunked-execution progress manager for long-running operations.
// Zero browser-specific globals or 3D engine dependencies.

export type ProgressScope = 'global' | 'panel' | 'viewport';

export interface ProgressTaskOptions {
  id?: string;
  label: string;
  step?: string;
  progress?: number | null;
  scope?: ProgressScope;
  targetId?: string;
  cancellable?: boolean;
}

export interface ProgressTaskState {
  id: string;
  label: string;
  step?: string;
  progress: number | null;
  indeterminate: boolean;
  scope: ProgressScope;
  targetId?: string;
  startedAt: number;
  cancellable: boolean;
  cancelled: boolean;
}

export interface ProgressReporter {
  readonly id: string;
  update(progress: number | null, step?: string): void;
  setLabel(label: string): void;
  isCancelled(): boolean;
  finish(): void;
}

export interface GlobalProgressSnapshot {
  active: boolean;
  progress: number | null;
  indeterminate: boolean;
  label: string;
  step?: string;
  count: number;
  cancellableId?: string;
}

function normalizeProgress(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.min(100, value));
}

function cloneTaskState(state: ProgressTaskState): ProgressTaskState {
  const copy: ProgressTaskState = {
    id: state.id,
    label: state.label,
    progress: state.progress,
    indeterminate: state.indeterminate,
    scope: state.scope,
    startedAt: state.startedAt,
    cancellable: state.cancellable,
    cancelled: state.cancelled,
  };
  if (state.step !== undefined) copy.step = state.step;
  if (state.targetId !== undefined) copy.targetId = state.targetId;
  return copy;
}

export class ProgressManager {
  private readonly tasks = new Map<string, ProgressTaskState>();
  private readonly listeners = new Set<(tasks: ProgressTaskState[]) => void>();
  private seq = 0;

  beginTask(opts: ProgressTaskOptions): ProgressReporter {
    const rawId = opts.id?.trim();
    const id = rawId && rawId.length > 0 ? rawId : `progress_${++this.seq}`;
    const progress = normalizeProgress(opts.progress);
    const state: ProgressTaskState = {
      id,
      label: opts.label,
      ...(opts.step !== undefined && opts.step.length > 0 ? { step: opts.step } : {}),
      progress,
      indeterminate: progress === null,
      scope: opts.scope ?? 'global',
      ...(opts.targetId !== undefined && opts.targetId.length > 0 ? { targetId: opts.targetId } : {}),
      startedAt: Date.now(),
      cancellable: Boolean(opts.cancellable),
      cancelled: false,
    };

    // Re-insert so a restarted task ID moves to the top of the active stack.
    if (this.tasks.has(id)) {
      this.tasks.delete(id);
    }
    this.tasks.set(id, state);
    this.emit();

    let finished = false;
    return {
      id,
      update: (nextProgress: number | null, nextStep?: string): void => {
        if (finished) return;
        const current = this.tasks.get(id);
        if (!current) return;
        const norm = normalizeProgress(nextProgress);
        const resolvedStep = nextStep !== undefined ? (nextStep.length > 0 ? nextStep : undefined) : current.step;
        if (current.progress === norm && current.step === resolvedStep) {
          return;
        }
        current.progress = norm;
        current.indeterminate = norm === null;
        if (resolvedStep !== undefined) {
          current.step = resolvedStep;
        } else {
          delete current.step;
        }
        this.emit();
      },
      setLabel: (label: string): void => {
        if (finished) return;
        const current = this.tasks.get(id);
        if (!current || current.label === label) return;
        current.label = label;
        this.emit();
      },
      isCancelled: (): boolean => {
        return state.cancelled;
      },
      finish: (): void => {
        if (finished) return;
        finished = true;
        if (this.tasks.get(id) === state) {
          this.tasks.delete(id);
          this.emit();
        }
      },
    };
  }

  async runTask<T>(
    opts: ProgressTaskOptions,
    fn: (reporter: ProgressReporter) => Promise<T> | T,
  ): Promise<T> {
    const reporter = this.beginTask(opts);
    try {
      return await fn(reporter);
    } finally {
      reporter.finish();
    }
  }

  cancel(id: string): boolean {
    const task = this.tasks.get(id);
    if (!task || !task.cancellable) return false;
    if (!task.cancelled) {
      task.cancelled = true;
      this.emit();
    }
    return true;
  }

  cancelAll(): void {
    let changed = false;
    for (const task of this.tasks.values()) {
      if (task.cancellable && !task.cancelled) {
        task.cancelled = true;
        changed = true;
      }
    }
    if (changed) {
      this.emit();
    }
  }

  activeTasks(): ProgressTaskState[] {
    return Array.from(this.tasks.values(), cloneTaskState);
  }

  forTarget(targetId: string): ProgressTaskState[] {
    const out: ProgressTaskState[] = [];
    for (const task of this.tasks.values()) {
      if (
        task.targetId === targetId ||
        (targetId === 'global' && task.scope === 'global' && !task.targetId)
      ) {
        out.push(cloneTaskState(task));
      }
    }
    return out;
  }

  globalState(): GlobalProgressSnapshot {
    const all = Array.from(this.tasks.values());
    if (all.length === 0) {
      return {
        active: false,
        progress: null,
        indeterminate: false,
        label: '',
        count: 0,
      };
    }

    const head = all[all.length - 1]!;
    let sum = 0;
    let detCount = 0;
    let cancellableId: string | undefined;

    for (const task of all) {
      if (task.progress !== null) {
        sum += task.progress;
        detCount++;
      }
      if (task.cancellable && !task.cancelled) {
        cancellableId = task.id;
      }
    }

    const progress = detCount > 0 ? Math.round(sum / detCount) : null;
    const snap: GlobalProgressSnapshot = {
      active: true,
      progress,
      indeterminate: progress === null,
      label: head.label,
      count: all.length,
    };
    if (head.step !== undefined) snap.step = head.step;
    if (cancellableId !== undefined) snap.cancellableId = cancellableId;
    return snap;
  }

  subscribe(fn: (tasks: ProgressTaskState[]) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit(): void {
    if (this.listeners.size === 0) return;
    const snapshot = this.activeTasks();
    for (const fn of Array.from(this.listeners)) {
      fn(snapshot);
    }
  }
}

export const globalProgress = new ProgressManager();

export function yieldToUi(ms = 0, scheduler?: (cb: () => void) => void): Promise<void> {
  return new Promise<void>((resolve) => {
    if (scheduler) {
      scheduler(() => resolve());
    } else {
      setTimeout(resolve, Math.max(0, ms));
    }
  });
}

export async function chunkedLoop<T>(
  items: readonly T[],
  chunkSize: number,
  onItem: (item: T, index: number) => void | Promise<void>,
  opts?: {
    reporter?: ProgressReporter;
    labelPrefix?: string;
    ms?: number;
    scheduler?: (cb: () => void) => void;
  },
): Promise<void> {
  const total = items.length;
  const reporter = opts?.reporter;
  const prefix = opts?.labelPrefix;

  if (total === 0) {
    if (reporter && !reporter.isCancelled()) {
      reporter.update(100, prefix ? `${prefix} (0/0)` : undefined);
    }
    return;
  }

  const stepSize = Math.max(1, Math.floor(chunkSize) || 1);
  for (let i = 0; i < total; i++) {
    if (reporter?.isCancelled()) break;

    const maybePromise = onItem(items[i]!, i);
    if (maybePromise instanceof Promise) {
      await maybePromise;
    }

    const done = i + 1;
    if (done % stepSize === 0 || done === total) {
      if (reporter && !reporter.isCancelled()) {
        const pct = Math.round((done / total) * 100);
        reporter.update(pct, prefix ? `${prefix} (${done}/${total})` : undefined);
      }
      if (done < total) {
        if (reporter?.isCancelled()) break;
        await yieldToUi(opts?.ms ?? 0, opts?.scheduler);
      }
    }
  }
}
