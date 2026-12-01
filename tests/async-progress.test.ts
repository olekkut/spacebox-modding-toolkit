import { describe, expect, it, vi } from 'vitest';
import {
  ProgressManager,
  chunkedLoop,
  globalProgress,
  yieldToUi,
  type ProgressTaskState,
} from '../src/core/async-progress';

describe('ProgressManager, yieldToUi & chunkedLoop (src/core/async-progress.ts)', () => {
  it('tracks determinate and indeterminate tasks, clamps bounds, and aggregates globalState()', () => {
    const pm = new ProgressManager();
    expect(pm.globalState()).toEqual({
      active: false,
      progress: null,
      indeterminate: false,
      label: '',
      count: 0,
    });

    const r1 = pm.beginTask({ label: 'Indeterminate op' });
    expect(pm.globalState()).toEqual({
      active: true,
      progress: null,
      indeterminate: true,
      label: 'Indeterminate op',
      count: 1,
    });

    const r2 = pm.beginTask({
      id: 'det-a',
      label: 'Compiling blocks',
      step: 'Block 1/4',
      progress: -25,
      scope: 'panel',
      targetId: 'mh-sec-blocks',
      cancellable: true,
    });
    expect(pm.forTarget('mh-sec-blocks')[0]?.progress).toBe(0);
    expect(pm.globalState()).toMatchObject({
      active: true,
      progress: 0,
      indeterminate: false,
      label: 'Compiling blocks',
      step: 'Block 1/4',
      count: 2,
      cancellableId: 'det-a',
    });

    const r3 = pm.beginTask({
      id: 'det-b',
      label: 'Packing atlas',
      progress: 140,
      scope: 'panel',
      targetId: 'mh-sec-atlases',
    });
    expect(pm.forTarget('mh-sec-atlases')[0]?.progress).toBe(100);
    // Average of determinate tasks (0 and 100) = 50
    expect(pm.globalState().progress).toBe(50);
    expect(pm.globalState().label).toBe('Packing atlas');

    r2.update(40); // step omitted -> preserves 'Block 1/4'
    expect(pm.forTarget('mh-sec-blocks')[0]?.step).toBe('Block 1/4');
    r2.update(60, ''); // empty string clears step
    expect(pm.forTarget('mh-sec-blocks')[0]?.step).toBeUndefined();
    r2.setLabel('Compiling custom blocks');
    expect(pm.forTarget('mh-sec-blocks')[0]?.label).toBe('Compiling custom blocks');

    r3.update(Number.NaN, 'Fallback');
    expect(pm.forTarget('mh-sec-atlases')[0]?.indeterminate).toBe(true);

    // Mutating returned task snapshots never corrupts internal manager state
    const snap = pm.activeTasks();
    snap[0]!.label = 'mutated';
    expect(pm.activeTasks()[0]!.label).toBe('Indeterminate op');

    r3.finish();
    r2.finish();
    r2.finish(); // idempotent finish
    expect(pm.activeTasks().length).toBe(1);
    r1.finish();
    expect(pm.globalState().active).toBe(false);
  });

  it('supports target filtering, subscriber notifications, and cooperative cancellation', () => {
    const pm = new ProgressManager();
    const events: ProgressTaskState[][] = [];
    const unsub = pm.subscribe((tasks) => events.push(tasks));

    const gTask = pm.beginTask({ label: 'Global sync' });
    const pTask = pm.beginTask({
      id: 'vp-task',
      label: 'Generating mesh',
      scope: 'viewport',
      targetId: 'view',
      cancellable: true,
      progress: 25,
    });

    expect(pm.forTarget('global').map((t) => t.id)).toEqual([gTask.id]);
    expect(pm.forTarget('view').map((t) => t.id)).toEqual(['vp-task']);

    // Non-cancellable tasks reject cancel()
    expect(pm.cancel(gTask.id)).toBe(false);
    expect(gTask.isCancelled()).toBe(false);
    expect(pm.cancel('unknown-id')).toBe(false);

    // Cancellable task accepts cancel()
    expect(pm.cancel('vp-task')).toBe(true);
    expect(pTask.isCancelled()).toBe(true);
    expect(pm.globalState().cancellableId).toBeUndefined();

    // Duplicate update with identical values avoids redundant subscriber spam
    const countBeforeNoop = events.length;
    pTask.update(25);
    pTask.setLabel('Generating mesh');
    expect(events.length).toBe(countBeforeNoop);

    // Restarting with same ID moves task to top of stack and resets cancelled
    const restarted = pm.beginTask({ id: gTask.id, label: 'Restarted', cancellable: true });
    expect(pm.activeTasks().at(-1)?.id).toBe(gTask.id);
    pm.cancelAll();
    expect(restarted.isCancelled()).toBe(true);

    unsub();
    const countAfterUnsub = events.length;
    restarted.finish();
    pTask.finish();
    expect(events.length).toBe(countAfterUnsub);
  });

  it('cleans up active tasks via runTask() on both resolution and thrown errors', async () => {
    const pm = new ProgressManager();
    const value = await pm.runTask({ label: 'Compute', progress: 10 }, async (rep) => {
      expect(pm.activeTasks().length).toBe(1);
      rep.update(80, 'Almost there');
      expect(pm.globalState().progress).toBe(80);
      return 42;
    });
    expect(value).toBe(42);
    expect(pm.activeTasks().length).toBe(0);

    await expect(
      pm.runTask({ label: 'Boom' }, () => {
        throw new Error('synthetic failure');
      }),
    ).rejects.toThrow('synthetic failure');
    expect(pm.activeTasks().length).toBe(0);
    expect(globalProgress).toBeInstanceOf(ProgressManager);
  });

  it('yields via custom scheduler or timer in yieldToUi() and processes chunks in chunkedLoop()', async () => {
    let customTicks = 0;
    const immediateScheduler = (cb: () => void) => {
      customTicks++;
      cb();
    };

    await yieldToUi(0, immediateScheduler);
    expect(customTicks).toBe(1);
    await yieldToUi(1);

    const pm = new ProgressManager();
    const updates: Array<{ pct: number | null; step?: string }> = [];
    pm.subscribe((tasks) => {
      const t = tasks[0];
      if (t) updates.push({ pct: t.progress, step: t.step });
    });

    // Empty list reports 100% immediately
    const emptyRep = pm.beginTask({ label: 'Empty' });
    await chunkedLoop([], 4, vi.fn(), { reporter: emptyRep, labelPrefix: 'Items', scheduler: immediateScheduler });
    expect(updates.at(-1)).toEqual({ pct: 100, step: 'Items (0/0)' });
    emptyRep.finish();

    // Multi-chunk loop with cancellation partway through
    const visited: number[] = [];
    const loopRep = pm.beginTask({ id: 'chunk-job', label: 'Loop', cancellable: true, progress: 0 });
    await chunkedLoop(
      [10, 20, 30, 40, 50, 60, 70],
      2,
      async (val, idx) => {
        visited.push(val);
        if (idx === 3) {
          pm.cancel('chunk-job');
        }
      },
      { reporter: loopRep, labelPrefix: 'Tile', scheduler: immediateScheduler },
    );
    expect(visited).toEqual([10, 20, 30, 40]);
    loopRep.finish();
  });
});
