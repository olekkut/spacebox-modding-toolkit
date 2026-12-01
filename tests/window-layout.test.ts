import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  DEFAULT_WINDOW_GAPS,
  LAYOUT_PRESETS_STORAGE_KEY,
  adjustPanelSplitRatio,
  clampGapConfig,
  computeBspRects,
  computeGridSnapRect,
  deleteCustomLayoutPreset,
  deserializeHybridLayout,
  exportLayoutPresetJson,
  findLeafByPanel,
  findNeighborPanel,
  importLayoutPresetJson,
  insertLeafSplit,
  listLayoutPresets,
  listPanelsInTree,
  migrateDockV2Layout,
  removePanelFromTree,
  renameCustomLayoutPreset,
  saveCustomLayoutPreset,
  serializeHybridLayout,
  setSplitRatio,
  solveDropSnap,
  solveMagneticSnap,
  swapPanelsInTree,
  tabPanelInTree,
  toDockV2Projection,
  toggleSplitDir,
  type BspNode,
  type LayoutRect,
  type LayoutStorageLike,
  type LegacyDockPanelEntry,
} from '../src/core/window-layout';

function createMemoryStorage(): LayoutStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('Milestone 3A: Pure Hybrid BSP Tiling & Snap Engine (src/core/window-layout.ts)', () => {
  const stage: LayoutRect = { x: 0, y: 0, w: 1200, h: 800 };

  it('1. Clamps gap configs and computes non-overlapping BSP rects, monocle inset, and tiny-stage fallbacks', () => {
    expect(clampGapConfig()).toEqual(DEFAULT_WINDOW_GAPS);
    expect(
      clampGapConfig({
        innerGap: -10,
        outerGap: 99,
        minPaneW: 10,
        minPaneH: 900,
        snapThreshold: 200,
        magneticSnap: false,
      }),
    ).toEqual({
      innerGap: 0,
      outerGap: 32,
      minPaneW: 60,
      minPaneH: 600,
      snapThreshold: 64,
      magneticSnap: false,
    });

    let tree: BspNode | null = null;
    tree = insertLeafSplit(tree, '', 'outliner', 'left');
    tree = insertLeafSplit(tree, 'outliner', 'inspector', 'right', 0.3);
    tree = insertLeafSplit(tree, 'inspector', 'console', 'bottom', 0.7);
    expect(listPanelsInTree(tree)).toEqual(['outliner', 'inspector', 'console']);

    const rects = computeBspRects(tree, stage, { innerGap: 6, outerGap: 8 });
    expect(rects.size).toBe(3);
    const outRect = rects.get('outliner')!;
    const insRect = rects.get('inspector')!;
    const conRect = rects.get('console')!;

    expect(outRect.x).toBe(8);
    expect(outRect.y).toBe(8);
    expect(outRect.h).toBe(800 - 16);
    expect(insRect.x).toBe(outRect.x + outRect.w + 6);
    expect(conRect.y).toBe(insRect.y + insRect.h + 6);

    // Monocle expands active leaf to full inset stage
    const monocleRects = computeBspRects(tree, stage, { outerGap: 10 }, 'inspector');
    expect(monocleRects.size).toBe(1);
    expect(monocleRects.get('inspector')).toEqual({ x: 10, y: 10, w: 1180, h: 780 });

    // Tiny stage fallback never yields negative dimensions
    const tinyRects = computeBspRects(tree, { x: 0, y: 0, w: 12, h: 10 }, { innerGap: 8, outerGap: 8 });
    for (const r of tinyRects.values()) {
      expect(r.w).toBeGreaterThanOrEqual(0);
      expect(r.h).toBeGreaterThanOrEqual(0);
    }
  });

  it('2. Supports tabbing, removal, split ratio adjust, split dir toggle, swapping, and neighbor focus', () => {
    let root: BspNode | null = null;
    root = insertLeafSplit(root, '', 'tl', 'left');
    root = insertLeafSplit(root, 'tl', 'tr', 'right', 0.5);
    root = insertLeafSplit(root, 'tl', 'bl', 'bottom', 0.5);
    root = insertLeafSplit(root, 'tr', 'br', 'bottom', 0.5);

    const rects = computeBspRects(root, stage);
    expect(findNeighborPanel(rects, 'tl', 'right')).toBe('tr');
    expect(findNeighborPanel(rects, 'tl', 'down')).toBe('bl');
    expect(findNeighborPanel(rects, 'br', 'left')).toBe('bl');
    expect(findNeighborPanel(rects, 'br', 'up')).toBe('tr');
    expect(findNeighborPanel(rects, 'tl', 'left')).toBeNull();

    // Tabbing stacks panel into target leaf and makes it activeTab
    const tabbed = tabPanelInTree(root, 'extra_tab', 'tl');
    const tlLeaf = findLeafByPanel(tabbed, 'extra_tab');
    expect(tlLeaf?.tabs).toEqual(['tl', 'extra_tab']);
    expect(tlLeaf?.activeTab).toBe('extra_tab');

    // Removing active tab falls back to remaining tab without destroying leaf
    const afterTabRemove = removePanelFromTree(tabbed, 'extra_tab');
    expect(findLeafByPanel(afterTabRemove, 'tl')?.activeTab).toBe('tl');

    // Grow right-hand leaf ('tr') via adjustPanelSplitRatio (+0.1 grows 'tr' share -> parent ratio decreases or child split adjusts)
    const twoPane = insertLeafSplit(insertLeafSplit(null, '', 'left_p', 'left'), 'left_p', 'right_p', 'right', 0.5);
    const grownRight = adjustPanelSplitRatio(twoPane, 'right_p', 0.1)!;
    expect(grownRight.kind === 'split' && grownRight.ratio).toBeCloseTo(0.4, 5);
    const explicitRatio = setSplitRatio(twoPane, twoPane.kind === 'split' ? twoPane.id : '', 0.99)!;
    expect(explicitRatio.kind === 'split' && explicitRatio.ratio).toBe(0.9);

    // Toggle split dir H <-> V by panel ID
    const toggled = toggleSplitDir(twoPane, 'right_p')!;
    expect(toggled.kind === 'split' && toggled.dir).toBe('v');

    // Swap panels across leaves
    const swapped = swapPanelsInTree(twoPane, 'left_p', 'right_p')!;
    expect(listPanelsInTree(swapped)).toEqual(['right_p', 'left_p']);
  });

  it('3. Solves header tab snaps, quarter corners, top monocle, outer zones/halves, interior tile splits, and magnetic snaps', () => {
    const tiles = new Map<string, LayoutRect>([
      ['center_tile', { x: 200, y: 150, w: 600, h: 500 }],
    ]);
    const headers = [{ id: 'left_hdr', rect: { x: 10, y: 10, w: 220, h: 26 } }];

    // Header hover -> tab
    expect(solveDropSnap(stage, { x: 50, y: 20 }, tiles, headers)?.kind).toBe('tab');

    // 4 outer corners -> quarter snaps
    expect(solveDropSnap(stage, { x: 10, y: 8 }, tiles, [])?.kind).toBe('quarter-tl');
    expect(solveDropSnap(stage, { x: 1190, y: 8 }, tiles, [])?.kind).toBe('quarter-tr');
    expect(solveDropSnap(stage, { x: 10, y: 790 }, tiles, [])?.kind).toBe('quarter-bl');
    expect(solveDropSnap(stage, { x: 1190, y: 790 }, tiles, [])?.kind).toBe('quarter-br');

    // Top center -> monocle; top off-center -> half-top
    expect(solveDropSnap(stage, { x: 600, y: 8 }, tiles, [])?.kind).toBe('monocle');
    expect(solveDropSnap(stage, { x: 240, y: 8 }, tiles, [])?.kind).toBe('half-top');

    // Left/Right/Bottom outer edges: zone dock by default, half snap when preferHalves=true
    expect(solveDropSnap(stage, { x: 8, y: 400 }, tiles, [])?.kind).toBe('zone-left');
    expect(solveDropSnap(stage, { x: 8, y: 400 }, tiles, [], undefined, undefined, { preferHalves: true })?.kind).toBe(
      'half-left',
    );
    expect(solveDropSnap(stage, { x: 1192, y: 400 }, tiles, [])?.kind).toBe('zone-right');
    expect(solveDropSnap(stage, { x: 600, y: 792 }, tiles, [])?.kind).toBe('zone-bottom');

    // Interior hovered tile intentional border band -> tile-left / tile-right, while interior body stays free-floating
    expect(solveDropSnap(stage, { x: 230, y: 400 }, tiles, [])).toMatchObject({
      kind: 'tile-left',
      targetId: 'center_tile',
    });
    expect(solveDropSnap(stage, { x: 770, y: 400 }, tiles, [])).toMatchObject({
      kind: 'tile-right',
      targetId: 'center_tile',
    });
    // Interior body (even within top 25% of a tall tile) and dead center -> null (no accidental "Split Top")
    expect(solveDropSnap(stage, { x: 350, y: 230 }, tiles, [])).toBeNull();
    expect(solveDropSnap(stage, { x: 500, y: 400 }, tiles, [])).toBeNull();

    // Floating drag ergonomics: allowTopSnap=false never hijacks top half of 3D viewport
    expect(solveDropSnap(stage, { x: 500, y: 10 }, tiles, [], undefined, undefined, { allowTopSnap: false })).toBeNull();
    expect(solveDropSnap(stage, { x: 260, y: 10 }, tiles, [], undefined, undefined, { allowTopSnap: false })).toBeNull();
    // Screen corner still snaps when pushed into both left & top corner
    expect(solveDropSnap(stage, { x: 10, y: 10 }, tiles, [], undefined, undefined, { allowTopSnap: false })?.kind).toBe(
      'quarter-tl',
    );

    // Grid snap rect dimensions
    const qtl = computeGridSnapRect(stage, 'quarter-tl', { innerGap: 4, outerGap: 4 });
    expect(qtl.x).toBe(4);
    expect(qtl.y).toBe(4);
    expect(qtl.w).toBe(Math.floor((1192 - 4) / 2));

    // Magnetic floating snap + Shift bypass
    const sibling: LayoutRect = { x: 300, y: 200, w: 250, h: 300 };
    const candidate: LayoutRect = { x: 556, y: 205, w: 220, h: 180 }; // 6px from sibling right (550) & 5px from sibling top (200)
    const bypassed = solveMagneticSnap(candidate, stage, [sibling], 14, true);
    expect(bypassed).toEqual({ rect: candidate, guides: [] });

    const snapped = solveMagneticSnap(candidate, stage, [sibling], 14, false);
    expect(snapped.rect.x).toBe(550);
    expect(snapped.rect.y).toBe(200);
    expect(snapped.guides.some((g) => g.axis === 'x' && g.pos === 550)).toBe(true);
    expect(snapped.guides.some((g) => g.axis === 'y' && g.pos === 200)).toBe(true);

    // Dragging across stage center does not snag on invisible viewport-center crosshairs
    const midViewport: LayoutRect = { x: 495, y: 312, w: 200, h: 180 };
    expect(solveMagneticSnap(midViewport, stage, [], 14, false)).toEqual({
      rect: midViewport,
      guides: [],
    });
  });

  it('4. Migrates sbx.dock.v2.* losslessly, serializes HybridWorkspaceLayout, and manages named Layout Presets', () => {
    const v2: Record<string, LegacyDockPanelEntry> = {
      'st-blocks': { mode: 'docked', zone: 'left', order: 1, size: 280 },
      'st-tex': { mode: 'docked', zone: 'left', order: 2, tabWith: 'st-blocks' },
      'st-props': { mode: 'docked', zone: 'right', order: 3, size: 320 },
      'st-uv': { mode: 'floating', order: 4, rect: { x: 140, y: 90, w: 420, h: 340 } },
      'st-history': { mode: 'docked', zone: 'right', order: 5, closed: true },
    };

    const hybrid = migrateDockV2Layout(v2);
    expect(hybrid.version).toBe(3);
    expect(hybrid.floating['st-uv']?.rect).toEqual({ x: 140, y: 90, w: 420, h: 340 });
    expect(hybrid.closed).toEqual(['st-history']);
    expect(findLeafByPanel(hybrid.zoneRoots?.left ?? null, 'st-blocks')?.tabs).toEqual(['st-blocks', 'st-tex']);

    const projected = toDockV2Projection(hybrid);
    expect(projected).toEqual(v2);

    const json = serializeHybridLayout(hybrid);
    const roundTrip = deserializeHybridLayout(json);
    expect(roundTrip).toEqual(hybrid);
    expect(deserializeHybridLayout('{"version":2}')).toBeNull();
    expect(deserializeHybridLayout('not json')).toBeNull();

    // Presets CRUD + JSON export/import
    const storage = createMemoryStorage();
    expect(BUILTIN_LAYOUT_PRESETS.map((p) => p.id)).toEqual([
      'default-studio',
      'wide-3d',
      'dual-inspector',
      'tiling-focus',
    ]);
    expect(listLayoutPresets(storage).length).toBe(4);

    // Protecting built-in IDs when saving custom preset with colliding id
    const saved = saveCustomLayoutPreset(
      {
        id: 'wide-3d',
        name: 'My Dual Monitor Rig',
        description: 'Custom split setup',
        workspace: 'studio',
        gaps: { innerGap: 8, outerGap: 8 },
        hybrid,
      },
      storage,
    );
    expect(saved.id).toBe('custom-wide-3d');
    expect(storage.map.has(LAYOUT_PRESETS_STORAGE_KEY)).toBe(true);
    expect(listLayoutPresets(storage).length).toBe(5);

    expect(renameCustomLayoutPreset('wide-3d', 'Nope', storage)).toBe(false);
    expect(renameCustomLayoutPreset(saved.id, 'Renamed Rig', storage)).toBe(true);
    expect(listLayoutPresets(storage).find((p) => p.id === saved.id)?.name).toBe('Renamed Rig');

    const exportedJson = exportLayoutPresetJson(saved.id, storage);
    expect(exportedJson).toBeTruthy();

    expect(deleteCustomLayoutPreset('default-studio', storage)).toBe(false);
    expect(deleteCustomLayoutPreset(saved.id, storage)).toBe(true);
    expect(listLayoutPresets(storage).length).toBe(4);

    const reimported = importLayoutPresetJson(exportedJson!, storage);
    expect(reimported?.name).toBe('Renamed Rig');
    expect(listLayoutPresets(storage).length).toBe(5);
    expect(importLayoutPresetJson('[]', storage)).toBeNull();
  });
});
