import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  adjustPanelSplitRatio,
  clampGapConfig,
  computeBspRects,
  deserializeHybridLayout,
  insertLeafSplit,
  listPanelsInTree,
  migrateDockV2Layout,
  removePanelFromTree,
  serializeHybridLayout,
  setSplitRatio,
  solveMagneticSnap,
  swapPanelsInTree,
  tabPanelInTree,
  toDockV2Projection,
  toggleSplitDir,
  type BspNode,
  type LayoutRect,
  type LegacyDockPanelEntry,
  type WindowGapConfig,
} from '../src/core/window-layout';

const SEED = 20261201;

type TreeOp =
  | { kind: 'split'; target: string; panel: string; side: 'left' | 'right' | 'top' | 'bottom'; ratio: number }
  | { kind: 'tab'; panel: string; target: string }
  | { kind: 'remove'; panel: string }
  | { kind: 'adjust'; panel: string; delta: number }
  | { kind: 'toggle'; panel: string }
  | { kind: 'swap'; a: string; b: string }
  | { kind: 'setRatio'; ratio: number };

const panelIdArb = fc.constantFrom('p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7');

const treeOpArb: fc.Arbitrary<TreeOp> = fc.oneof(
  fc.record({
    kind: fc.constant('split' as const),
    target: panelIdArb,
    panel: panelIdArb,
    side: fc.constantFrom('left', 'right', 'top', 'bottom'),
    ratio: fc.double({ min: -0.5, max: 1.5, noNaN: false }),
  }),
  fc.record({
    kind: fc.constant('tab' as const),
    panel: panelIdArb,
    target: panelIdArb,
  }),
  fc.record({
    kind: fc.constant('remove' as const),
    panel: panelIdArb,
  }),
  fc.record({
    kind: fc.constant('adjust' as const),
    panel: panelIdArb,
    delta: fc.double({ min: -0.4, max: 0.4, noNaN: true }),
  }),
  fc.record({
    kind: fc.constant('toggle' as const),
    panel: panelIdArb,
  }),
  fc.record({
    kind: fc.constant('swap' as const),
    a: panelIdArb,
    b: panelIdArb,
  }),
  fc.record({
    kind: fc.constant('setRatio' as const),
    ratio: fc.double({ min: 0, max: 1, noNaN: true }),
  }),
);

const gapPartialArb: fc.Arbitrary<Partial<WindowGapConfig>> = fc.record(
  {
    innerGap: fc.double({ min: -50, max: 100 }),
    outerGap: fc.double({ min: -50, max: 100 }),
    minPaneW: fc.double({ min: -100, max: 1200 }),
    minPaneH: fc.double({ min: -100, max: 1200 }),
    snapThreshold: fc.double({ min: -20, max: 120 }),
    magneticSnap: fc.boolean(),
  },
  { requiredKeys: [] },
);

const stageArb: fc.Arbitrary<LayoutRect> = fc.record({
  x: fc.integer({ min: -200, max: 400 }),
  y: fc.integer({ min: -200, max: 400 }),
  w: fc.integer({ min: 0, max: 2560 }),
  h: fc.integer({ min: 0, max: 1440 }),
});

describe('Property-Based Window Layout Invariants (fast-check, seed 20261201)', () => {
  it('1. clampGapConfig clamps arbitrary partial configs to safe bounds and is strictly idempotent', () => {
    fc.assert(
      fc.property(gapPartialArb, (partial) => {
        const clamped = clampGapConfig(partial);
        expect(Number.isInteger(clamped.innerGap)).toBe(true);
        expect(clamped.innerGap).toBeGreaterThanOrEqual(0);
        expect(clamped.innerGap).toBeLessThanOrEqual(32);

        expect(Number.isInteger(clamped.outerGap)).toBe(true);
        expect(clamped.outerGap).toBeGreaterThanOrEqual(0);
        expect(clamped.outerGap).toBeLessThanOrEqual(32);

        expect(clamped.minPaneW).toBeGreaterThanOrEqual(60);
        expect(clamped.minPaneW).toBeLessThanOrEqual(800);
        expect(clamped.minPaneH).toBeGreaterThanOrEqual(48);
        expect(clamped.minPaneH).toBeLessThanOrEqual(600);
        expect(clamped.snapThreshold).toBeGreaterThanOrEqual(0);
        expect(clamped.snapThreshold).toBeLessThanOrEqual(64);
        expect(typeof clamped.magneticSnap).toBe('boolean');

        expect(clampGapConfig(clamped)).toEqual(clamped);
      }),
      { seed: SEED, numRuns: 100 },
    );
  });

  it('2. BSP tree operations preserve unique panel membership and produce strictly non-overlapping, stage-bounded rects', () => {
    fc.assert(
      fc.property(
        fc.array(treeOpArb, { minLength: 1, maxLength: 24 }),
        stageArb,
        gapPartialArb,
        (ops, stage, gaps) => {
          let root: BspNode | null = null;
          const expectedPanels = new Set<string>();

          for (const op of ops) {
            if (op.kind === 'split') {
              root = insertLeafSplit(root, op.target, op.panel, op.side, op.ratio);
              expectedPanels.add(op.panel);
            } else if (op.kind === 'tab') {
              root = tabPanelInTree(root, op.panel, op.target);
              expectedPanels.add(op.panel);
            } else if (op.kind === 'remove') {
              root = removePanelFromTree(root, op.panel);
              expectedPanels.delete(op.panel);
            } else if (op.kind === 'adjust') {
              root = adjustPanelSplitRatio(root, op.panel, op.delta);
            } else if (op.kind === 'toggle') {
              root = toggleSplitDir(root, op.panel);
            } else if (op.kind === 'swap') {
              root = swapPanelsInTree(root, op.a, op.b);
            } else if (op.kind === 'setRatio') {
              if (root && root.kind === 'split') {
                root = setSplitRatio(root, root.id, op.ratio);
              }
            }
          }

          const listed = listPanelsInTree(root);
          expect(new Set(listed).size).toBe(listed.length);
          expect(new Set(listed)).toEqual(expectedPanels);

          const rects = computeBspRects(root, stage, gaps);
          const entries = Array.from(rects.entries());

          const minX = stage.x;
          const minY = stage.y;
          const maxX = stage.x + Math.max(0, stage.w);
          const maxY = stage.y + Math.max(0, stage.h);

          for (const [, r] of entries) {
            expect(Number.isFinite(r.x)).toBe(true);
            expect(Number.isFinite(r.y)).toBe(true);
            expect(r.w).toBeGreaterThanOrEqual(0);
            expect(r.h).toBeGreaterThanOrEqual(0);
            expect(r.x).toBeGreaterThanOrEqual(minX);
            expect(r.y).toBeGreaterThanOrEqual(minY);
            expect(r.x + r.w).toBeLessThanOrEqual(maxX);
            expect(r.y + r.h).toBeLessThanOrEqual(maxY);
          }

          // Pairwise zero interior overlap across all leaf tiles
          for (let i = 0; i < entries.length; i++) {
            for (let j = i + 1; j < entries.length; j++) {
              const a = entries[i]![1];
              const b = entries[j]![1];
              const overlapW = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
              const overlapH = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
              expect(overlapW * overlapH).toBe(0);
            }
          }
        },
      ),
      { seed: SEED, numRuns: 100 },
    );
  });

  it('3. solveMagneticSnap guarantees exact Shift-bypass identity and bounded snap displacement', () => {
    const rectArb = fc.record({
      x: fc.integer({ min: 0, max: 1600 }),
      y: fc.integer({ min: 0, max: 1000 }),
      w: fc.integer({ min: 100, max: 600 }),
      h: fc.integer({ min: 80, max: 500 }),
    });

    fc.assert(
      fc.property(
        rectArb,
        stageArb,
        fc.array(rectArb, { maxLength: 6 }),
        fc.integer({ min: 0, max: 40 }),
        fc.integer({ min: 0, max: 20 }),
        (candidate, stage, siblings, threshold, outerGap) => {
          const bypassed = solveMagneticSnap(candidate, stage, siblings, threshold, true, outerGap);
          expect(bypassed.rect).toEqual(candidate);
          expect(bypassed.guides).toEqual([]);

          const active = solveMagneticSnap(candidate, stage, siblings, threshold, false, outerGap);
          expect(active.rect.w).toBe(candidate.w);
          expect(active.rect.h).toBe(candidate.h);
          expect(Math.abs(active.rect.x - candidate.x)).toBeLessThanOrEqual(threshold + 1);
          expect(Math.abs(active.rect.y - candidate.y)).toBeLessThanOrEqual(threshold + 1);
        },
      ),
      { seed: SEED, numRuns: 90 },
    );
  });

  it('4. Losslessly round-trips sbx.dock.v2.* layouts and HybridWorkspaceLayout JSON serialization', () => {
    const rectArb = fc.record({
      x: fc.integer({ min: 0, max: 1200 }),
      y: fc.integer({ min: 0, max: 800 }),
      w: fc.integer({ min: 200, max: 600 }),
      h: fc.integer({ min: 120, max: 500 }),
    });

    const v2LayoutArb = fc
      .array(
        fc.record({
          id: fc.constantFrom('p_alpha', 'p_beta', 'p_gamma', 'p_delta', 'p_eps'),
          mode: fc.constantFrom('docked' as const, 'floating' as const),
          zone: fc.constantFrom('left' as const, 'right' as const, 'bottom' as const),
          size: fc.option(fc.integer({ min: 140, max: 500 }), { nil: undefined }),
          closed: fc.boolean(),
          rect: rectArb,
        }),
        { minLength: 1, maxLength: 5 },
      )
      .map((items) => {
        const v2: Record<string, LegacyDockPanelEntry> = {};
        const openDockedByZone: Record<'left' | 'right' | 'bottom', string[]> = {
          left: [],
          right: [],
          bottom: [],
        };
        let order = 1;
        for (const it of items) {
          if (v2[it.id]) continue;
          const curOrder = order++;
          if (it.mode === 'floating') {
            v2[it.id] = {
              mode: 'floating',
              order: curOrder,
              rect: it.rect,
              zone: it.zone,
              ...(it.size !== undefined ? { size: it.size } : {}),
              ...(it.closed ? { closed: true } : {}),
            };
          } else {
            const hosts = openDockedByZone[it.zone];
            const tabWith = !it.closed && hosts.length > 0 ? hosts[0] : undefined;
            if (!it.closed && !tabWith) {
              hosts.push(it.id);
            }
            v2[it.id] = {
              mode: 'docked',
              zone: it.zone,
              order: curOrder,
              ...(tabWith ? { tabWith } : {}),
              ...(it.size !== undefined ? { size: it.size } : {}),
              ...(it.closed ? { closed: true } : {}),
            };
          }
        }
        return v2;
      });

    fc.assert(
      fc.property(v2LayoutArb, gapPartialArb, (v2, gaps) => {
        const hybrid = migrateDockV2Layout(v2);
        hybrid.gaps = clampGapConfig(gaps);

        const serialized = serializeHybridLayout(hybrid);
        const deserialized = deserializeHybridLayout(serialized);
        expect(deserialized).toEqual(hybrid);

        const projected = toDockV2Projection(deserialized!);
        expect(projected).toEqual(v2);
      }),
      { seed: SEED, numRuns: 80 },
    );
  });
});
