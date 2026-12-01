// Pure Hybrid Tiling (BSP) + Floating Window Layout, Grid/Edge/Quarter Snap,
// Magnetic Alignment Guides, Named Presets, and Lossless `sbx.dock.v2.*` Migration.
// Strictly pure TypeScript: zero browser DOM globals and zero 3D engine imports.

export type SplitDir = 'h' | 'v';

export interface LayoutRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BspLeafNode {
  kind: 'leaf';
  id: string;
  tabs: string[];
  activeTab: string;
  collapsed?: boolean;
}

export interface BspSplitNode {
  kind: 'split';
  id: string;
  dir: SplitDir;
  ratio: number;
  a: BspNode;
  b: BspNode;
}

export type BspNode = BspLeafNode | BspSplitNode;

export interface WindowGapConfig {
  innerGap: number;
  outerGap: number;
  minPaneW: number;
  minPaneH: number;
  snapThreshold: number;
  magneticSnap: boolean;
}

export const DEFAULT_WINDOW_GAPS: Readonly<WindowGapConfig> = {
  innerGap: 6,
  outerGap: 6,
  minPaneW: 180,
  minPaneH: 100,
  snapThreshold: 12,
  magneticSnap: true,
};

export interface FloatingWindowState {
  id: string;
  rect: LayoutRect;
  z: number;
  maximized?: boolean;
  restoreRect?: LayoutRect;
}

export type SnapZoneKind =
  | 'zone-left'
  | 'zone-right'
  | 'zone-bottom'
  | 'half-left'
  | 'half-right'
  | 'half-top'
  | 'half-bottom'
  | 'quarter-tl'
  | 'quarter-tr'
  | 'quarter-bl'
  | 'quarter-br'
  | 'monocle'
  | 'tile-left'
  | 'tile-right'
  | 'tile-top'
  | 'tile-bottom'
  | 'tab';

export interface SnapSolution {
  kind: SnapZoneKind;
  targetId?: string;
  previewRect: LayoutRect;
  label: string;
}

export interface SnapGuideLine {
  axis: 'x' | 'y';
  pos: number;
  from: number;
  to: number;
}

export interface MagneticSnapResult {
  rect: LayoutRect;
  guides: SnapGuideLine[];
}

export type CardinalDir = 'left' | 'right' | 'up' | 'down';

export interface LegacyDockPanelEntry {
  mode: 'docked' | 'floating';
  zone?: 'left' | 'right' | 'bottom';
  order: number;
  tabWith?: string;
  rect?: LayoutRect;
  size?: number;
  closed?: boolean;
}

export interface HybridPanelMeta {
  zone?: 'left' | 'right' | 'bottom';
  order?: number;
  size?: number;
  rect?: LayoutRect;
}

export interface HybridWorkspaceLayout {
  version: 3;
  root: BspNode | null;
  zoneRoots?: Partial<Record<'left' | 'right' | 'bottom', BspNode | null>>;
  floating: Record<string, FloatingWindowState>;
  snapped?: Record<string, { kind: SnapZoneKind; rect: LayoutRect }>;
  closed: string[];
  monocleId: string | null;
  activeId: string | null;
  gaps: WindowGapConfig;
  panelMeta?: Record<string, HybridPanelMeta>;
}

export interface WorkspaceLayoutPreset {
  id: string;
  name: string;
  description: string;
  builtIn?: boolean;
  workspace?: 'mod' | 'studio' | 'ships' | 'any';
  mode: 'default' | 'wide-3d' | 'dual-inspector' | 'tiling-focus' | 'custom';
  gaps?: Partial<WindowGapConfig>;
  dockLayout?: Record<string, LegacyDockPanelEntry>;
  hybrid?: HybridWorkspaceLayout;
}

export interface LayoutStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const LAYOUT_PRESETS_STORAGE_KEY = 'sbx.layout.presets.v1';

export const BUILTIN_LAYOUT_PRESETS: readonly WorkspaceLayoutPreset[] = [
  {
    id: 'default-studio',
    name: 'Default Studio',
    description: 'Balanced docked left/right columns around the central 3D viewport.',
    builtIn: true,
    workspace: 'any',
    mode: 'default',
    gaps: { innerGap: 6, outerGap: 6, magneticSnap: true },
  },
  {
    id: 'wide-3d',
    name: 'Wide 3D',
    description: 'Maximizes viewport canvas space with compact outer margins and stacked side tabs.',
    builtIn: true,
    workspace: 'any',
    mode: 'wide-3d',
    gaps: { innerGap: 4, outerGap: 4, magneticSnap: true },
  },
  {
    id: 'dual-inspector',
    name: 'Dual Inspector',
    description: 'Splits inspector panes vertically for simultaneous property and asset editing.',
    builtIn: true,
    workspace: 'any',
    mode: 'dual-inspector',
    gaps: { innerGap: 6, outerGap: 6, magneticSnap: true },
  },
  {
    id: 'tiling-focus',
    name: 'Tiling Focus',
    description: 'Crisp Hyprland-style BSP tile gaps and keyboard-driven split navigation.',
    builtIn: true,
    workspace: 'any',
    mode: 'tiling-focus',
    gaps: { innerGap: 8, outerGap: 8, magneticSnap: true },
  },
];

const BUILTIN_PRESET_IDS = new Set(BUILTIN_LAYOUT_PRESETS.map((p) => p.id));

const SNAP_LABELS: Record<SnapZoneKind, string> = {
  'zone-left': 'Dock Left',
  'zone-right': 'Dock Right',
  'zone-bottom': 'Dock Bottom',
  'half-left': 'Left Half',
  'half-right': 'Right Half',
  'half-top': 'Top Half',
  'half-bottom': 'Bottom Half',
  'quarter-tl': 'Top-Left',
  'quarter-tr': 'Top-Right',
  'quarter-bl': 'Bottom-Left',
  'quarter-br': 'Bottom-Right',
  monocle: 'Monocle',
  'tile-left': 'Split Left',
  'tile-right': 'Split Right',
  'tile-top': 'Split Top',
  'tile-bottom': 'Split Bottom',
  tab: 'Tab',
};

function clampInt(val: unknown, lo: number, hi: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  const r = Math.round(n);
  const c = r < lo ? lo : r > hi ? hi : r;
  return c === 0 ? 0 : c;
}

function clampSplitRatio(ratio: number | undefined): number {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return 0.5;
  return ratio < 0.1 ? 0.1 : ratio > 0.9 ? 0.9 : ratio;
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function sanitizeRect(raw: unknown): LayoutRect | null {
  if (!isPlainRecord(raw)) return null;
  const x = Number(raw.x);
  const y = Number(raw.y);
  const w = Number(raw.w);
  const h = Number(raw.h);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) {
    return null;
  }
  return {
    x: Math.round(x),
    y: Math.round(y),
    w: Math.max(0, Math.round(w)),
    h: Math.max(0, Math.round(h)),
  };
}

export function clampGapConfig(partial?: Partial<WindowGapConfig>): WindowGapConfig {
  return {
    innerGap: clampInt(partial?.innerGap, 0, 32, DEFAULT_WINDOW_GAPS.innerGap),
    outerGap: clampInt(partial?.outerGap, 0, 32, DEFAULT_WINDOW_GAPS.outerGap),
    minPaneW: clampInt(partial?.minPaneW, 60, 800, DEFAULT_WINDOW_GAPS.minPaneW),
    minPaneH: clampInt(partial?.minPaneH, 48, 600, DEFAULT_WINDOW_GAPS.minPaneH),
    snapThreshold: clampInt(partial?.snapThreshold, 0, 64, DEFAULT_WINDOW_GAPS.snapThreshold),
    magneticSnap:
      typeof partial?.magneticSnap === 'boolean'
        ? partial.magneticSnap
        : DEFAULT_WINDOW_GAPS.magneticSnap,
  };
}

function insetStageRect(stage: LayoutRect, outerGap: number): LayoutRect {
  const sw = Math.max(0, Math.round(stage.w));
  const sh = Math.max(0, Math.round(stage.h));
  const ox = Math.min(outerGap, Math.floor(sw / 2));
  const oy = Math.min(outerGap, Math.floor(sh / 2));
  return {
    x: Math.round(stage.x) + ox,
    y: Math.round(stage.y) + oy,
    w: Math.max(0, sw - ox * 2),
    h: Math.max(0, sh - oy * 2),
  };
}

function leafKey(leaf: BspLeafNode): string {
  if (leaf.activeTab && leaf.tabs.includes(leaf.activeTab)) return leaf.activeTab;
  return leaf.tabs[0] ?? leaf.id;
}

export function findLeafByPanel(root: BspNode | null, panelId: string): BspLeafNode | null {
  if (!root || !panelId) return null;
  if (root.kind === 'leaf') {
    return root.id === panelId || root.tabs.includes(panelId) ? root : null;
  }
  return findLeafByPanel(root.a, panelId) ?? findLeafByPanel(root.b, panelId);
}

export function listPanelsInTree(root: BspNode | null): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (node: BspNode | null): void => {
    if (!node) return;
    if (node.kind === 'leaf') {
      const ids = node.tabs.length > 0 ? node.tabs : [node.id];
      for (const id of ids) {
        if (id && !seen.has(id)) {
          seen.add(id);
          out.push(id);
        }
      }
      return;
    }
    walk(node.a);
    walk(node.b);
  };
  walk(root);
  return out;
}

export function computeBspRects(
  root: BspNode | null,
  stage: LayoutRect,
  gaps?: Partial<WindowGapConfig>,
  monocleId?: string | null,
): Map<string, LayoutRect> {
  const out = new Map<string, LayoutRect>();
  if (!root) return out;

  const cfg = clampGapConfig(gaps);
  const inset = insetStageRect(stage, cfg.outerGap);

  if (monocleId) {
    const monocleLeaf = findLeafByPanel(root, monocleId);
    if (monocleLeaf) {
      out.set(monocleId, inset);
      return out;
    }
  }

  const subdivide = (node: BspNode, box: LayoutRect): void => {
    if (node.kind === 'leaf') {
      out.set(leafKey(node), {
        x: box.x,
        y: box.y,
        w: Math.max(0, box.w),
        h: Math.max(0, box.h),
      });
      return;
    }

    const ratio = clampSplitRatio(node.ratio);
    if (node.dir === 'h') {
      const gap = box.w >= cfg.innerGap ? cfg.innerGap : 0;
      const avail = Math.max(0, box.w - gap);
      let wA: number;
      if (avail >= cfg.minPaneW * 2) {
        wA = Math.max(cfg.minPaneW, Math.min(avail - cfg.minPaneW, Math.round(avail * ratio)));
      } else {
        wA = Math.max(0, Math.min(avail, Math.floor(avail * ratio)));
      }
      const wB = Math.max(0, avail - wA);
      subdivide(node.a, { x: box.x, y: box.y, w: wA, h: box.h });
      subdivide(node.b, { x: box.x + wA + gap, y: box.y, w: wB, h: box.h });
    } else {
      const gap = box.h >= cfg.innerGap ? cfg.innerGap : 0;
      const avail = Math.max(0, box.h - gap);
      let hA: number;
      if (avail >= cfg.minPaneH * 2) {
        hA = Math.max(cfg.minPaneH, Math.min(avail - cfg.minPaneH, Math.round(avail * ratio)));
      } else {
        hA = Math.max(0, Math.min(avail, Math.floor(avail * ratio)));
      }
      const hB = Math.max(0, avail - hA);
      subdivide(node.a, { x: box.x, y: box.y, w: box.w, h: hA });
      subdivide(node.b, { x: box.x, y: box.y + hA + gap, w: box.w, h: hB });
    }
  };

  subdivide(root, inset);
  return out;
}

function collectSplitIds(node: BspNode | null, out = new Set<string>()): Set<string> {
  if (!node) return out;
  if (node.kind === 'split') {
    out.add(node.id);
    collectSplitIds(node.a, out);
    collectSplitIds(node.b, out);
  }
  return out;
}

function nextDeterministicSplitId(root: BspNode | null): string {
  const used = collectSplitIds(root);
  let idx = 1;
  while (used.has(`split_${idx}`)) idx++;
  return `split_${idx}`;
}

export function removePanelFromTree(root: BspNode | null, panelId: string): BspNode | null {
  if (!root || !panelId) return root;
  if (root.kind === 'leaf') {
    const matchesLeaf = root.id === panelId || root.tabs.includes(panelId);
    if (!matchesLeaf) return root;
    const remaining = root.tabs.filter((t) => t !== panelId);
    if (remaining.length === 0) {
      return null;
    }
    const nextActive =
      root.activeTab !== panelId && remaining.includes(root.activeTab)
        ? root.activeTab
        : remaining[0]!;
    const nextId = root.id === panelId ? remaining[0]! : root.id;
    return {
      ...root,
      id: nextId,
      tabs: remaining,
      activeTab: nextActive,
    };
  }

  const nextA = removePanelFromTree(root.a, panelId);
  const nextB = removePanelFromTree(root.b, panelId);
  if (!nextA && !nextB) return null;
  if (!nextA) return nextB;
  if (!nextB) return nextA;
  if (nextA === root.a && nextB === root.b) return root;
  return { ...root, a: nextA, b: nextB };
}

export function insertLeafSplit(
  root: BspNode | null,
  targetPanelOrLeafId: string,
  newPanelId: string,
  side: 'left' | 'right' | 'top' | 'bottom',
  ratio = 0.5,
): BspNode {
  const cleaned = removePanelFromTree(root, newPanelId);
  const newLeaf: BspLeafNode = {
    kind: 'leaf',
    id: newPanelId,
    tabs: [newPanelId],
    activeTab: newPanelId,
  };
  if (!cleaned) return newLeaf;

  const dir: SplitDir = side === 'left' || side === 'right' ? 'h' : 'v';
  const newFirst = side === 'left' || side === 'top';
  const clampedRatio = clampSplitRatio(ratio);
  const splitId = nextDeterministicSplitId(cleaned);

  let inserted = false;
  const replaceTarget = (node: BspNode): BspNode => {
    if (inserted) return node;
    if (node.kind === 'leaf') {
      if (node.id === targetPanelOrLeafId || node.tabs.includes(targetPanelOrLeafId)) {
        inserted = true;
        return {
          kind: 'split',
          id: splitId,
          dir,
          ratio: clampedRatio,
          a: newFirst ? newLeaf : node,
          b: newFirst ? node : newLeaf,
        };
      }
      return node;
    }
    const a = replaceTarget(node.a);
    if (inserted) return { ...node, a };
    const b = replaceTarget(node.b);
    if (inserted) return { ...node, b };
    return node;
  };

  const updated = replaceTarget(cleaned);
  if (inserted) return updated;

  return {
    kind: 'split',
    id: splitId,
    dir,
    ratio: clampedRatio,
    a: newFirst ? newLeaf : cleaned,
    b: newFirst ? cleaned : newLeaf,
  };
}

export function tabPanelInTree(
  root: BspNode | null,
  panelId: string,
  targetPanelOrLeafId: string,
): BspNode {
  if (!root) {
    return { kind: 'leaf', id: panelId, tabs: [panelId], activeTab: panelId };
  }
  if (panelId === targetPanelOrLeafId) {
    if (!findLeafByPanel(root, panelId)) {
      return insertLeafSplit(root, targetPanelOrLeafId, panelId, 'right', 0.5);
    }
    const activateExisting = (node: BspNode): BspNode => {
      if (node.kind === 'leaf') {
        if (node.id === panelId || node.tabs.includes(panelId)) {
          const tabs = node.tabs.includes(panelId) ? [...node.tabs] : [...node.tabs, panelId];
          return { ...node, tabs, activeTab: panelId };
        }
        return node;
      }
      return { ...node, a: activateExisting(node.a), b: activateExisting(node.b) };
    };
    return activateExisting(root);
  }

  const cleaned = removePanelFromTree(root, panelId);
  if (!cleaned) {
    return { kind: 'leaf', id: panelId, tabs: [panelId], activeTab: panelId };
  }

  let matched = false;
  const attachTab = (node: BspNode): BspNode => {
    if (matched) return node;
    if (node.kind === 'leaf') {
      if (node.id === targetPanelOrLeafId || node.tabs.includes(targetPanelOrLeafId)) {
        matched = true;
        const tabs = node.tabs.includes(panelId) ? [...node.tabs] : [...node.tabs, panelId];
        return { ...node, tabs, activeTab: panelId };
      }
      return node;
    }
    const a = attachTab(node.a);
    if (matched) return { ...node, a };
    const b = attachTab(node.b);
    if (matched) return { ...node, b };
    return node;
  };

  const result = attachTab(cleaned);
  if (matched) return result;
  return insertLeafSplit(cleaned, targetPanelOrLeafId, panelId, 'right', 0.5);
}

export function setSplitRatio(root: BspNode | null, splitId: string, ratio: number): BspNode | null {
  if (!root) return null;
  if (root.kind === 'leaf') return root;
  if (root.id === splitId) {
    return { ...root, ratio: clampSplitRatio(ratio) };
  }
  const a = setSplitRatio(root.a, splitId, ratio)!;
  const b = setSplitRatio(root.b, splitId, ratio)!;
  if (a === root.a && b === root.b) return root;
  return { ...root, a, b };
}

function subtreeHasPanel(node: BspNode, id: string): boolean {
  if (node.kind === 'leaf') {
    return node.id === id || node.tabs.includes(id);
  }
  return subtreeHasPanel(node.a, id) || subtreeHasPanel(node.b, id);
}

export function adjustPanelSplitRatio(
  root: BspNode | null,
  panelId: string,
  delta: number,
): BspNode | null {
  if (!root || root.kind === 'leaf' || !Number.isFinite(delta) || delta === 0) return root;

  const adjust = (node: BspNode): { next: BspNode; handled: boolean } => {
    if (node.kind === 'leaf') return { next: node, handled: false };
    const inA = subtreeHasPanel(node.a, panelId);
    const inB = !inA && subtreeHasPanel(node.b, panelId);
    if (!inA && !inB) return { next: node, handled: false };

    const childRes = inA ? adjust(node.a) : adjust(node.b);
    if (childRes.handled) {
      return {
        next: inA ? { ...node, a: childRes.next } : { ...node, b: childRes.next },
        handled: true,
      };
    }

    const signedDelta = inA ? delta : -delta;
    return {
      next: { ...node, ratio: clampSplitRatio(node.ratio + signedDelta) },
      handled: true,
    };
  };

  return adjust(root).next;
}

export function toggleSplitDir(root: BspNode | null, panelOrSplitId: string): BspNode | null {
  if (!root || root.kind === 'leaf') return root;

  const toggleBySplitId = (node: BspNode): { next: BspNode; hit: boolean } => {
    if (node.kind === 'leaf') return { next: node, hit: false };
    if (node.id === panelOrSplitId) {
      return {
        next: { ...node, dir: node.dir === 'h' ? 'v' : 'h' },
        hit: true,
      };
    }
    const a = toggleBySplitId(node.a);
    if (a.hit) return { next: { ...node, a: a.next }, hit: true };
    const b = toggleBySplitId(node.b);
    if (b.hit) return { next: { ...node, b: b.next }, hit: true };
    return { next: node, hit: false };
  };

  const direct = toggleBySplitId(root);
  if (direct.hit) return direct.next;

  const toggleParentOfLeaf = (node: BspNode): { next: BspNode; handled: boolean } => {
    if (node.kind === 'leaf') return { next: node, handled: false };
    const inA = subtreeHasPanel(node.a, panelOrSplitId);
    const inB = !inA && subtreeHasPanel(node.b, panelOrSplitId);
    if (!inA && !inB) return { next: node, handled: false };

    const child = inA ? toggleParentOfLeaf(node.a) : toggleParentOfLeaf(node.b);
    if (child.handled) {
      return {
        next: inA ? { ...node, a: child.next } : { ...node, b: child.next },
        handled: true,
      };
    }
    return {
      next: { ...node, dir: node.dir === 'h' ? 'v' : 'h' },
      handled: true,
    };
  };

  return toggleParentOfLeaf(root).next;
}

export function swapPanelsInTree(root: BspNode | null, idA: string, idB: string): BspNode | null {
  if (!root || !idA || !idB || idA === idB) return root;
  const leafA = findLeafByPanel(root, idA);
  const leafB = findLeafByPanel(root, idB);
  if (!leafA || !leafB) return root;

  if (leafA === leafB) {
    const swapInSameLeaf = (node: BspNode): BspNode => {
      if (node.kind === 'leaf') {
        if (node !== leafA) return node;
        const tabs = [...node.tabs];
        const ia = tabs.indexOf(idA);
        const ib = tabs.indexOf(idB);
        if (ia >= 0 && ib >= 0) {
          tabs[ia] = idB;
          tabs[ib] = idA;
        }
        return { ...node, tabs };
      }
      return { ...node, a: swapInSameLeaf(node.a), b: swapInSameLeaf(node.b) };
    };
    return swapInSameLeaf(root);
  }

  const cloneA: BspLeafNode = { ...leafA, tabs: [...leafA.tabs] };
  const cloneB: BspLeafNode = { ...leafB, tabs: [...leafB.tabs] };
  const swapLeaves = (node: BspNode): BspNode => {
    if (node.kind === 'leaf') {
      if (node === leafA) return cloneB;
      if (node === leafB) return cloneA;
      return node;
    }
    return { ...node, a: swapLeaves(node.a), b: swapLeaves(node.b) };
  };
  return swapLeaves(root);
}

export function findNeighborPanel(
  rects: ReadonlyMap<string, LayoutRect>,
  activeId: string,
  dir: CardinalDir,
): string | null {
  const cur = rects.get(activeId);
  if (!cur) return null;
  const cx = cur.x + cur.w / 2;
  const cy = cur.y + cur.h / 2;

  let bestOverlappingId: string | null = null;
  let bestOverlappingScore = Infinity;
  let bestFallbackId: string | null = null;
  let bestFallbackScore = Infinity;

  for (const [id, r] of rects.entries()) {
    if (id === activeId || (r.w <= 0 && r.h <= 0)) continue;
    const rcx = r.x + r.w / 2;
    const rcy = r.y + r.h / 2;

    let primaryDist = 0;
    let perpOverlap = 0;
    let perpCenterDist = 0;

    if (dir === 'left') {
      if (rcx >= cx - 0.5) continue;
      primaryDist = cur.x >= r.x + r.w ? cur.x - (r.x + r.w) : cx - rcx;
      perpOverlap = Math.min(cur.y + cur.h, r.y + r.h) - Math.max(cur.y, r.y);
      perpCenterDist = Math.abs(cy - rcy);
    } else if (dir === 'right') {
      if (rcx <= cx + 0.5) continue;
      primaryDist = r.x >= cur.x + cur.w ? r.x - (cur.x + cur.w) : rcx - cx;
      perpOverlap = Math.min(cur.y + cur.h, r.y + r.h) - Math.max(cur.y, r.y);
      perpCenterDist = Math.abs(cy - rcy);
    } else if (dir === 'up') {
      if (rcy >= cy - 0.5) continue;
      primaryDist = cur.y >= r.y + r.h ? cur.y - (r.y + r.h) : cy - rcy;
      perpOverlap = Math.min(cur.x + cur.w, r.x + r.w) - Math.max(cur.x, r.x);
      perpCenterDist = Math.abs(cx - rcx);
    } else {
      if (rcy <= cy + 0.5) continue;
      primaryDist = r.y >= cur.y + cur.h ? r.y - (cur.y + cur.h) : rcy - cy;
      perpOverlap = Math.min(cur.x + cur.w, r.x + r.w) - Math.max(cur.x, r.x);
      perpCenterDist = Math.abs(cx - rcx);
    }

    if (perpOverlap > 0) {
      const score = primaryDist * 4 + perpCenterDist * 0.25;
      if (score < bestOverlappingScore) {
        bestOverlappingScore = score;
        bestOverlappingId = id;
      }
    } else {
      const score = primaryDist + perpCenterDist * 2;
      if (score < bestFallbackScore) {
        bestFallbackScore = score;
        bestFallbackId = id;
      }
    }
  }

  return bestOverlappingId ?? bestFallbackId;
}

export const findNeighborLeaf = findNeighborPanel;

export function computeGridSnapRect(
  stage: LayoutRect,
  kind: SnapZoneKind,
  gaps?: Partial<WindowGapConfig>,
): LayoutRect {
  const cfg = clampGapConfig(gaps);
  const inset = insetStageRect(stage, cfg.outerGap);
  const gx = inset.w >= cfg.innerGap ? cfg.innerGap : 0;
  const gy = inset.h >= cfg.innerGap ? cfg.innerGap : 0;

  const halfW = Math.max(0, Math.floor((inset.w - gx) / 2));
  const rightX = inset.x + halfW + gx;
  const rightW = Math.max(0, inset.w - halfW - gx);

  const halfH = Math.max(0, Math.floor((inset.h - gy) / 2));
  const bottomY = inset.y + halfH + gy;
  const bottomH = Math.max(0, inset.h - halfH - gy);

  const sideW = Math.min(inset.w, Math.max(cfg.minPaneW, Math.round(inset.w * 0.25)));
  const shelfH = Math.min(inset.h, Math.max(cfg.minPaneH, Math.round(inset.h * 0.28)));

  switch (kind) {
    case 'monocle':
    case 'tab':
      return inset;
    case 'half-left':
    case 'tile-left':
      return { x: inset.x, y: inset.y, w: halfW, h: inset.h };
    case 'half-right':
    case 'tile-right':
      return { x: rightX, y: inset.y, w: rightW, h: inset.h };
    case 'half-top':
    case 'tile-top':
      return { x: inset.x, y: inset.y, w: inset.w, h: halfH };
    case 'half-bottom':
    case 'tile-bottom':
      return { x: inset.x, y: bottomY, w: inset.w, h: bottomH };
    case 'quarter-tl':
      return { x: inset.x, y: inset.y, w: halfW, h: halfH };
    case 'quarter-tr':
      return { x: rightX, y: inset.y, w: rightW, h: halfH };
    case 'quarter-bl':
      return { x: inset.x, y: bottomY, w: halfW, h: bottomH };
    case 'quarter-br':
      return { x: rightX, y: bottomY, w: rightW, h: bottomH };
    case 'zone-left':
      return { x: inset.x, y: inset.y, w: sideW, h: inset.h };
    case 'zone-right':
      return { x: inset.x + inset.w - sideW, y: inset.y, w: sideW, h: inset.h };
    case 'zone-bottom':
      return { x: inset.x, y: inset.y + inset.h - shelfH, w: inset.w, h: shelfH };
  }
}

export interface DropSnapOptions {
  preferHalves?: boolean;
  edgePx?: number;
  tileEdgePx?: number;
  allowTopSnap?: boolean;
  allowTileSplit?: boolean;
}

export function solveDropSnap(
  stage: LayoutRect,
  pointer: { x: number; y: number },
  tileRects: ReadonlyMap<string, LayoutRect>,
  headerRects: ReadonlyArray<{ id: string; rect: LayoutRect }>,
  skipId?: string,
  gaps?: Partial<WindowGapConfig>,
  opts?: DropSnapOptions,
): SnapSolution | null {
  const { x, y } = pointer;

  for (const h of headerRects) {
    if (h.id === skipId) continue;
    const hr = h.rect;
    if (x >= hr.x && x <= hr.x + hr.w && y >= hr.y && y <= hr.y + hr.h) {
      const targetRect = tileRects.get(h.id) ?? hr;
      return {
        kind: 'tab',
        targetId: h.id,
        previewRect: { ...targetRect },
        label: SNAP_LABELS.tab,
      };
    }
  }

  if (x < stage.x || x > stage.x + stage.w || y < stage.y || y > stage.y + stage.h) {
    return null;
  }

  const cfg = clampGapConfig(gaps);
  const edgePx = opts?.edgePx ?? 24;
  const cornerW = Math.min(36, Math.max(20, Math.round(stage.w * 0.04)));
  const cornerH = Math.min(36, Math.max(20, Math.round(stage.h * 0.04)));
  const allowTop = opts?.allowTopSnap ?? true;

  const nearLeft = x - stage.x <= edgePx;
  const nearRight = stage.x + stage.w - x <= edgePx;
  const nearTop = y - stage.y <= edgePx;
  const nearBottom = stage.y + stage.h - y <= edgePx;

  const inLeftCorner = x - stage.x <= cornerW;
  const inRightCorner = stage.x + stage.w - x <= cornerW;
  const inTopCorner = y - stage.y <= cornerH;
  const inBottomCorner = stage.y + stage.h - y <= cornerH;

  if ((nearLeft && inTopCorner) || (allowTop && nearTop && inLeftCorner)) {
    return {
      kind: 'quarter-tl',
      previewRect: computeGridSnapRect(stage, 'quarter-tl', cfg),
      label: SNAP_LABELS['quarter-tl'],
    };
  }
  if ((nearRight && inTopCorner) || (allowTop && nearTop && inRightCorner)) {
    return {
      kind: 'quarter-tr',
      previewRect: computeGridSnapRect(stage, 'quarter-tr', cfg),
      label: SNAP_LABELS['quarter-tr'],
    };
  }
  if ((nearLeft && inBottomCorner) || (nearBottom && inLeftCorner)) {
    return {
      kind: 'quarter-bl',
      previewRect: computeGridSnapRect(stage, 'quarter-bl', cfg),
      label: SNAP_LABELS['quarter-bl'],
    };
  }
  if ((nearRight && inBottomCorner) || (nearBottom && inRightCorner)) {
    return {
      kind: 'quarter-br',
      previewRect: computeGridSnapRect(stage, 'quarter-br', cfg),
      label: SNAP_LABELS['quarter-br'],
    };
  }

  if (nearTop && allowTop) {
    const centerMin = stage.x + stage.w * 0.3;
    const centerMax = stage.x + stage.w * 0.7;
    const kind: SnapZoneKind = x >= centerMin && x <= centerMax && !opts?.preferHalves ? 'monocle' : 'half-top';
    return {
      kind,
      previewRect: computeGridSnapRect(stage, kind, cfg),
      label: SNAP_LABELS[kind],
    };
  }

  if (nearLeft) {
    const kind: SnapZoneKind = opts?.preferHalves ? 'half-left' : 'zone-left';
    return {
      kind,
      previewRect: computeGridSnapRect(stage, kind, cfg),
      label: SNAP_LABELS[kind],
    };
  }

  if (nearRight) {
    const kind: SnapZoneKind = opts?.preferHalves ? 'half-right' : 'zone-right';
    return {
      kind,
      previewRect: computeGridSnapRect(stage, kind, cfg),
      label: SNAP_LABELS[kind],
    };
  }

  if (nearBottom) {
    const kind: SnapZoneKind = opts?.preferHalves ? 'half-bottom' : 'zone-bottom';
    return {
      kind,
      previewRect: computeGridSnapRect(stage, kind, cfg),
      label: SNAP_LABELS[kind],
    };
  }

  if (opts?.allowTileSplit !== false) {
    const maxTileEdge = opts?.tileEdgePx ?? 32;
    for (const [tileId, tr] of tileRects.entries()) {
      if (tileId === skipId || tr.w <= 0 || tr.h <= 0) continue;
      if (x >= tr.x && x <= tr.x + tr.w && y >= tr.y && y <= tr.y + tr.h) {
        const bandX = Math.min(maxTileEdge, tr.w * 0.22);
        const bandY = Math.min(maxTileEdge, tr.h * 0.22);
        const pxLeft = x - tr.x;
        const pxRight = tr.x + tr.w - x;
        const pxTop = y - tr.y;
        const pxBottom = tr.y + tr.h - y;

        const candidates: Array<{ kind: 'tile-left' | 'tile-right' | 'tile-top' | 'tile-bottom'; dist: number }> = [];
        if (pxLeft <= bandX) candidates.push({ kind: 'tile-left', dist: pxLeft });
        if (pxRight <= bandX) candidates.push({ kind: 'tile-right', dist: pxRight });
        if (pxTop <= bandY) candidates.push({ kind: 'tile-top', dist: pxTop });
        if (pxBottom <= bandY) candidates.push({ kind: 'tile-bottom', dist: pxBottom });

        if (candidates.length > 0) {
          candidates.sort((a, b) => a.dist - b.dist);
          const best = candidates[0]!.kind;
          const gx = tr.w >= cfg.innerGap ? cfg.innerGap : 0;
          const gy = tr.h >= cfg.innerGap ? cfg.innerGap : 0;
          const hw = Math.max(0, Math.floor((tr.w - gx) / 2));
          const hh = Math.max(0, Math.floor((tr.h - gy) / 2));
          if (best === 'tile-left') {
            return {
              kind: 'tile-left',
              targetId: tileId,
              previewRect: { x: tr.x, y: tr.y, w: hw, h: tr.h },
              label: SNAP_LABELS['tile-left'],
            };
          }
          if (best === 'tile-right') {
            return {
              kind: 'tile-right',
              targetId: tileId,
              previewRect: { x: tr.x + tr.w - hw, y: tr.y, w: hw, h: tr.h },
              label: SNAP_LABELS['tile-right'],
            };
          }
          if (best === 'tile-top') {
            return {
              kind: 'tile-top',
              targetId: tileId,
              previewRect: { x: tr.x, y: tr.y, w: tr.w, h: hh },
              label: SNAP_LABELS['tile-top'],
            };
          }
          return {
            kind: 'tile-bottom',
            targetId: tileId,
            previewRect: { x: tr.x, y: tr.y + tr.h - hh, w: tr.w, h: hh },
            label: SNAP_LABELS['tile-bottom'],
          };
        }
        break;
      }
    }
  }

  return null;
}

export function solveMagneticSnap(
  candidate: LayoutRect,
  stage: LayoutRect,
  siblings: ReadonlyArray<LayoutRect>,
  threshold = DEFAULT_WINDOW_GAPS.snapThreshold,
  shiftBypass = false,
  outerGap = DEFAULT_WINDOW_GAPS.outerGap,
): MagneticSnapResult {
  if (shiftBypass || threshold <= 0) {
    return {
      rect: { x: candidate.x, y: candidate.y, w: candidate.w, h: candidate.h },
      guides: [],
    };
  }

  const inset = insetStageRect(stage, clampInt(outerGap, 0, 32, DEFAULT_WINDOW_GAPS.outerGap));

  interface AxisTarget {
    pos: number;
    spanStart: number;
    spanEnd: number;
  }

  const localYSpanStart = Math.max(inset.y, candidate.y - 12);
  const localYSpanEnd = Math.min(inset.y + inset.h, candidate.y + candidate.h + 12);
  const localXSpanStart = Math.max(inset.x, candidate.x - 12);
  const localXSpanEnd = Math.min(inset.x + inset.w, candidate.x + candidate.w + 12);

  const xTargets: AxisTarget[] = [
    { pos: inset.x, spanStart: localYSpanStart, spanEnd: localYSpanEnd },
    { pos: inset.x + inset.w, spanStart: localYSpanStart, spanEnd: localYSpanEnd },
  ];

  const yTargets: AxisTarget[] = [
    { pos: inset.y, spanStart: localXSpanStart, spanEnd: localXSpanEnd },
    { pos: inset.y + inset.h, spanStart: localXSpanStart, spanEnd: localXSpanEnd },
  ];

  for (const s of siblings) {
    if (s.w <= 0 || s.h <= 0) continue;
    xTargets.push(
      { pos: s.x, spanStart: s.y, spanEnd: s.y + s.h },
      { pos: s.x + s.w, spanStart: s.y, spanEnd: s.y + s.h },
    );
    yTargets.push(
      { pos: s.y, spanStart: s.x, spanEnd: s.x + s.w },
      { pos: s.y + s.h, spanStart: s.x, spanEnd: s.x + s.w },
    );
  }

  let nextX = candidate.x;
  let nextY = candidate.y;
  const guides: SnapGuideLine[] = [];

  const xAnchors: Array<{ value: number; offset: number }> = [
    { value: candidate.x, offset: 0 },
    { value: candidate.x + candidate.w, offset: -candidate.w },
  ];

  let bestDx = threshold + 1;
  let bestXMatch: { target: AxisTarget; nextX: number } | null = null;
  for (const anchor of xAnchors) {
    for (const target of xTargets) {
      const dist = Math.abs(anchor.value - target.pos);
      if (dist <= threshold && dist < bestDx) {
        bestDx = dist;
        bestXMatch = { target, nextX: Math.round(target.pos + anchor.offset) };
      }
    }
  }

  const yAnchors: Array<{ value: number; offset: number }> = [
    { value: candidate.y, offset: 0 },
    { value: candidate.y + candidate.h, offset: -candidate.h },
  ];

  let bestDy = threshold + 1;
  let bestYMatch: { target: AxisTarget; nextY: number } | null = null;
  for (const anchor of yAnchors) {
    for (const target of yTargets) {
      const dist = Math.abs(anchor.value - target.pos);
      if (dist <= threshold && dist < bestDy) {
        bestDy = dist;
        bestYMatch = { target, nextY: Math.round(target.pos + anchor.offset) };
      }
    }
  }

  if (bestXMatch) {
    nextX = bestXMatch.nextX;
  }
  if (bestYMatch) {
    nextY = bestYMatch.nextY;
  }

  if (bestXMatch) {
    guides.push({
      axis: 'x',
      pos: Math.round(bestXMatch.target.pos),
      from: Math.min(nextY, bestXMatch.target.spanStart),
      to: Math.max(nextY + candidate.h, bestXMatch.target.spanEnd),
    });
  }
  if (bestYMatch) {
    guides.push({
      axis: 'y',
      pos: Math.round(bestYMatch.target.pos),
      from: Math.min(nextX, bestYMatch.target.spanStart),
      to: Math.max(nextX + candidate.w, bestYMatch.target.spanEnd),
    });
  }

  return {
    rect: { x: nextX, y: nextY, w: candidate.w, h: candidate.h },
    guides,
  };
}

function buildLinearTreeFromLeaves(leaves: BspLeafNode[], dir: SplitDir, prefix: string): BspNode | null {
  if (leaves.length === 0) return null;
  let acc: BspNode = leaves[0]!;
  for (let i = 1; i < leaves.length; i++) {
    acc = {
      kind: 'split',
      id: `${prefix}_${i}`,
      dir,
      ratio: Number((i / (i + 1)).toFixed(4)),
      a: acc,
      b: leaves[i]!,
    };
  }
  return acc;
}

export function migrateDockV2Layout(
  v2: Record<string, LegacyDockPanelEntry>,
  defaultZones?: Record<string, { zone: 'left' | 'right' | 'bottom'; tabWith?: string }>,
): HybridWorkspaceLayout {
  const floating: Record<string, FloatingWindowState> = {};
  const closed: string[] = [];
  const panelMeta: Record<string, HybridPanelMeta> = {};

  const allIds = new Set<string>([
    ...Object.keys(defaultZones ?? {}),
    ...Object.keys(v2 ?? {}),
  ]);

  interface DockedItem {
    id: string;
    zone: 'left' | 'right' | 'bottom';
    order: number;
    tabWith?: string;
  }

  const dockedItems: DockedItem[] = [];
  let fallbackOrder = 1;

  for (const id of allIds) {
    const entry = v2?.[id];
    const def = defaultZones?.[id];
    const order = typeof entry?.order === 'number' && Number.isFinite(entry.order) ? entry.order : fallbackOrder++;
    const zone = entry?.zone ?? def?.zone;

    panelMeta[id] = {
      ...(zone ? { zone } : {}),
      order,
      ...(typeof entry?.size === 'number' && Number.isFinite(entry.size) ? { size: entry.size } : {}),
      ...(entry?.rect ? { rect: { ...entry.rect } } : {}),
    };

    if (entry?.closed) {
      closed.push(id);
    }

    if (entry?.mode === 'floating') {
      if (!entry.closed) {
        const rect = entry.rect
          ? { ...entry.rect }
          : { x: 80, y: 80, w: 320, h: 260 };
        floating[id] = { id, rect, z: order };
      }
      continue;
    }

    if (entry?.closed) {
      // Preserve docked metadata in panelMeta while omitting closed panels from active BSP trees;
      // if tabWith existed on a closed docked panel, attach it below when reconstructing v2.
      if (entry.tabWith) {
        (panelMeta[id] as HybridPanelMeta & { closedTabWith?: string }).closedTabWith = entry.tabWith;
      }
      continue;
    }

    const effectiveZone: 'left' | 'right' | 'bottom' = zone ?? 'left';
    const tabWith = entry ? entry.tabWith : def?.tabWith;
    dockedItems.push({ id, zone: effectiveZone, order, ...(tabWith ? { tabWith } : {}) });
  }

  dockedItems.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

  const itemById = new Map(dockedItems.map((it) => [it.id, it]));
  const tabsByHost = new Map<string, string[]>();
  const primaryDocked: DockedItem[] = [];

  for (const item of dockedItems) {
    if (item.tabWith && item.tabWith !== item.id && itemById.has(item.tabWith)) {
      const rootHost = itemById.get(item.tabWith)?.tabWith ?? item.tabWith;
      const host = itemById.has(rootHost) ? rootHost : item.tabWith;
      const list = tabsByHost.get(host) ?? [host];
      if (!list.includes(item.id)) list.push(item.id);
      tabsByHost.set(host, list);
    } else {
      primaryDocked.push(item);
    }
  }

  const zoneLeaves: Record<'left' | 'right' | 'bottom', BspLeafNode[]> = {
    left: [],
    right: [],
    bottom: [],
  };

  for (const item of primaryDocked) {
    const tabs = tabsByHost.get(item.id) ?? [item.id];
    zoneLeaves[item.zone].push({
      kind: 'leaf',
      id: item.id,
      tabs,
      activeTab: item.id,
    });
  }

  const zoneRoots: Partial<Record<'left' | 'right' | 'bottom', BspNode | null>> = {
    left: buildLinearTreeFromLeaves(zoneLeaves.left, 'v', 'split_left'),
    right: buildLinearTreeFromLeaves(zoneLeaves.right, 'v', 'split_right'),
    bottom: buildLinearTreeFromLeaves(zoneLeaves.bottom, 'h', 'split_bottom'),
  };

  const nonNullZones: Array<{ zone: 'left' | 'right' | 'bottom'; tree: BspNode }> = [];
  for (const z of ['left', 'right', 'bottom'] as const) {
    const t = zoneRoots[z];
    if (t) nonNullZones.push({ zone: z, tree: t });
  }

  let root: BspNode | null = null;
  for (const zEntry of nonNullZones) {
    if (!root) {
      root = zEntry.tree;
    } else {
      const dir: SplitDir = zEntry.zone === 'bottom' ? 'v' : 'h';
      root = {
        kind: 'split',
        id: `split_zone_${zEntry.zone}`,
        dir,
        ratio: zEntry.zone === 'bottom' ? 0.72 : 0.5,
        a: root,
        b: zEntry.tree,
      };
    }
  }

  return {
    version: 3,
    root,
    zoneRoots,
    floating,
    closed,
    monocleId: null,
    activeId: null,
    gaps: clampGapConfig(),
    panelMeta,
  };
}

function collectTabRelationships(
  node: BspNode | null,
  zone: 'left' | 'right' | 'bottom' | undefined,
  out: Map<string, { zone?: 'left' | 'right' | 'bottom'; tabWith?: string }>,
): void {
  if (!node) return;
  if (node.kind === 'leaf') {
    const host = node.tabs[0] ?? node.id;
    out.set(host, { ...(zone ? { zone } : {}) });
    for (let i = 1; i < node.tabs.length; i++) {
      const tabId = node.tabs[i]!;
      out.set(tabId, { ...(zone ? { zone } : {}), tabWith: host });
    }
    return;
  }
  collectTabRelationships(node.a, zone, out);
  collectTabRelationships(node.b, zone, out);
}

export function toDockV2Projection(
  hybrid: HybridWorkspaceLayout,
  existingV2?: Record<string, LegacyDockPanelEntry>,
): Record<string, LegacyDockPanelEntry> {
  const out: Record<string, LegacyDockPanelEntry> = {};
  const closedSet = new Set(hybrid.closed);
  const treeInfo = new Map<string, { zone?: 'left' | 'right' | 'bottom'; tabWith?: string }>();

  if (hybrid.zoneRoots) {
    for (const z of ['left', 'right', 'bottom'] as const) {
      collectTabRelationships(hybrid.zoneRoots[z] ?? null, z, treeInfo);
    }
  }
  if (treeInfo.size === 0 && hybrid.root) {
    collectTabRelationships(hybrid.root, undefined, treeInfo);
  }

  const allIds = new Set<string>([
    ...Object.keys(existingV2 ?? {}),
    ...Object.keys(hybrid.panelMeta ?? {}),
    ...Object.keys(hybrid.floating),
    ...hybrid.closed,
    ...Array.from(treeInfo.keys()),
  ]);

  let seqOrder = 1;
  for (const id of allIds) {
    const prev = existingV2?.[id];
    const meta = hybrid.panelMeta?.[id] as (HybridPanelMeta & { closedTabWith?: string }) | undefined;
    const fl = hybrid.floating[id];
    const tInfo = treeInfo.get(id);
    const isClosed = closedSet.has(id);

    if (fl) {
      out[id] = {
        mode: 'floating',
        order: fl.z || meta?.order || prev?.order || seqOrder++,
        rect: { ...fl.rect },
        ...(meta?.zone ? { zone: meta.zone } : prev?.zone ? { zone: prev.zone } : {}),
        ...(meta?.size !== undefined ? { size: meta.size } : prev?.size !== undefined ? { size: prev.size } : {}),
        ...(isClosed ? { closed: true } : {}),
      };
      continue;
    }

    const wasClosedFloating = isClosed && (Boolean(meta?.rect) || prev?.mode === 'floating') && !tInfo;
    if (wasClosedFloating) {
      const rect = meta?.rect ?? prev?.rect;
      out[id] = {
        mode: 'floating',
        order: meta?.order ?? prev?.order ?? seqOrder++,
        ...(rect ? { rect: { ...rect } } : {}),
        ...(meta?.zone ? { zone: meta.zone } : prev?.zone ? { zone: prev.zone } : {}),
        ...(meta?.size !== undefined ? { size: meta.size } : prev?.size !== undefined ? { size: prev.size } : {}),
        closed: true,
      };
      continue;
    }

    const zone = tInfo?.zone ?? meta?.zone ?? prev?.zone;
    const tabWith = tInfo?.tabWith ?? meta?.closedTabWith ?? (isClosed ? prev?.tabWith : undefined);
    const size = meta?.size ?? prev?.size;

    const entry: LegacyDockPanelEntry = {
      mode: 'docked',
      order: meta?.order ?? prev?.order ?? seqOrder++,
    };
    if (zone) entry.zone = zone;
    if (tabWith) entry.tabWith = tabWith;
    if (size !== undefined) entry.size = size;
    if (meta?.rect) entry.rect = { ...meta.rect };
    if (isClosed) entry.closed = true;
    out[id] = entry;
  }

  return out;
}

function sanitizeBspNode(raw: unknown, depth = 0): BspNode | null {
  if (depth > 32 || !isPlainRecord(raw)) return null;
  if (raw.kind === 'leaf') {
    if (typeof raw.id !== 'string' || !raw.id) return null;
    const tabs = Array.isArray(raw.tabs)
      ? raw.tabs.filter((t): t is string => typeof t === 'string' && t.length > 0)
      : [raw.id];
    const safeTabs = tabs.length > 0 ? tabs : [raw.id];
    const activeTab =
      typeof raw.activeTab === 'string' && safeTabs.includes(raw.activeTab)
        ? raw.activeTab
        : safeTabs[0]!;
    return {
      kind: 'leaf',
      id: raw.id,
      tabs: safeTabs,
      activeTab,
      ...(typeof raw.collapsed === 'boolean' ? { collapsed: raw.collapsed } : {}),
    };
  }
  if (raw.kind === 'split') {
    if (typeof raw.id !== 'string' || !raw.id) return null;
    if (raw.dir !== 'h' && raw.dir !== 'v') return null;
    const a = sanitizeBspNode(raw.a, depth + 1);
    const b = sanitizeBspNode(raw.b, depth + 1);
    if (!a && !b) return null;
    if (!a) return b;
    if (!b) return a;
    return {
      kind: 'split',
      id: raw.id,
      dir: raw.dir,
      ratio: clampSplitRatio(typeof raw.ratio === 'number' ? raw.ratio : Number(raw.ratio)),
      a,
      b,
    };
  }
  return null;
}

function sanitizeHybridLayoutObject(raw: unknown): HybridWorkspaceLayout | null {
  if (!isPlainRecord(raw) || raw.version !== 3) return null;

  const root = raw.root === null || raw.root === undefined ? null : sanitizeBspNode(raw.root);
  if (raw.root !== null && raw.root !== undefined && !root) return null;

  const floating: Record<string, FloatingWindowState> = {};
  if (isPlainRecord(raw.floating)) {
    for (const [k, v] of Object.entries(raw.floating)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (!isPlainRecord(v)) continue;
      const rect = sanitizeRect(v.rect);
      if (!rect) continue;
      const z = typeof v.z === 'number' && Number.isFinite(v.z) ? Math.round(v.z) : 1;
      const restoreRect = v.restoreRect ? sanitizeRect(v.restoreRect) : null;
      floating[k] = {
        id: typeof v.id === 'string' && v.id ? v.id : k,
        rect,
        z,
        ...(typeof v.maximized === 'boolean' ? { maximized: v.maximized } : {}),
        ...(restoreRect ? { restoreRect } : {}),
      };
    }
  }

  let zoneRoots: Partial<Record<'left' | 'right' | 'bottom', BspNode | null>> | undefined;
  if (isPlainRecord(raw.zoneRoots)) {
    zoneRoots = {};
    for (const z of ['left', 'right', 'bottom'] as const) {
      if (z in raw.zoneRoots) {
        const zv = raw.zoneRoots[z];
        zoneRoots[z] = zv === null ? null : sanitizeBspNode(zv);
      }
    }
  }

  let snapped: Record<string, { kind: SnapZoneKind; rect: LayoutRect }> | undefined;
  if (isPlainRecord(raw.snapped)) {
    snapped = {};
    for (const [k, v] of Object.entries(raw.snapped)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (!isPlainRecord(v) || typeof v.kind !== 'string' || !(v.kind in SNAP_LABELS)) continue;
      const rect = sanitizeRect(v.rect);
      if (!rect) continue;
      snapped[k] = { kind: v.kind as SnapZoneKind, rect };
    }
  }

  let panelMeta: Record<string, HybridPanelMeta> | undefined;
  if (isPlainRecord(raw.panelMeta)) {
    panelMeta = {};
    for (const [k, v] of Object.entries(raw.panelMeta)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (!isPlainRecord(v)) continue;
      const meta: HybridPanelMeta & { closedTabWith?: string } = {};
      if (v.zone === 'left' || v.zone === 'right' || v.zone === 'bottom') meta.zone = v.zone;
      if (typeof v.order === 'number' && Number.isFinite(v.order)) meta.order = v.order;
      if (typeof v.size === 'number' && Number.isFinite(v.size)) meta.size = v.size;
      const r = v.rect ? sanitizeRect(v.rect) : null;
      if (r) meta.rect = r;
      if (typeof v.closedTabWith === 'string' && v.closedTabWith) meta.closedTabWith = v.closedTabWith;
      panelMeta[k] = meta;
    }
  }

  const closed = Array.isArray(raw.closed)
    ? raw.closed.filter((c): c is string => typeof c === 'string' && c.length > 0)
    : [];

  return {
    version: 3,
    root,
    ...(zoneRoots ? { zoneRoots } : {}),
    floating,
    ...(snapped ? { snapped } : {}),
    closed,
    monocleId: typeof raw.monocleId === 'string' && raw.monocleId ? raw.monocleId : null,
    activeId: typeof raw.activeId === 'string' && raw.activeId ? raw.activeId : null,
    gaps: clampGapConfig(isPlainRecord(raw.gaps) ? (raw.gaps as Partial<WindowGapConfig>) : undefined),
    ...(panelMeta ? { panelMeta } : {}),
  };
}

export function serializeHybridLayout(hybrid: HybridWorkspaceLayout): string {
  return JSON.stringify({
    ...hybrid,
    version: 3,
    gaps: clampGapConfig(hybrid.gaps),
  });
}

export function deserializeHybridLayout(json: string): HybridWorkspaceLayout | null {
  if (typeof json !== 'string' || !json.trim()) return null;
  try {
    const parsed = JSON.parse(json) as unknown;
    return sanitizeHybridLayoutObject(parsed);
  } catch {
    return null;
  }
}

function getDefaultStorage(): LayoutStorageLike | null {
  try {
    if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.getItem === 'function') {
      return localStorage;
    }
  } catch {
    /* storage unavailable */
  }
  return null;
}

const VALID_PRESET_MODES = new Set(['default', 'wide-3d', 'dual-inspector', 'tiling-focus', 'custom']);
const VALID_PRESET_WS = new Set(['mod', 'studio', 'ships', 'any']);

function sanitizeLegacyDockMap(raw: unknown): Record<string, LegacyDockPanelEntry> | undefined {
  if (!isPlainRecord(raw)) return undefined;
  const out: Record<string, LegacyDockPanelEntry> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (!isPlainRecord(v)) continue;
    if (v.mode !== 'docked' && v.mode !== 'floating') continue;
    const order = typeof v.order === 'number' && Number.isFinite(v.order) ? Math.round(v.order) : 1;
    const entry: LegacyDockPanelEntry = { mode: v.mode, order };
    if (v.zone === 'left' || v.zone === 'right' || v.zone === 'bottom') entry.zone = v.zone;
    if (typeof v.tabWith === 'string' && v.tabWith) entry.tabWith = v.tabWith;
    const rect = v.rect ? sanitizeRect(v.rect) : null;
    if (rect) entry.rect = rect;
    if (typeof v.size === 'number' && Number.isFinite(v.size)) entry.size = Math.round(v.size);
    if (typeof v.closed === 'boolean') entry.closed = v.closed;
    out[k] = entry;
  }
  return out;
}

function sanitizePresetObject(raw: unknown): WorkspaceLayoutPreset | null {
  if (!isPlainRecord(raw)) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) return null;
  const rawMode = typeof raw.mode === 'string' && VALID_PRESET_MODES.has(raw.mode) ? raw.mode : 'custom';
  const rawId = typeof raw.id === 'string' ? raw.id.trim() : '';
  const slug =
    rawId.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') ||
    `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'preset'}`;
  const id = BUILTIN_PRESET_IDS.has(slug) ? `custom-${slug}` : slug;
  const description = typeof raw.description === 'string' ? raw.description : 'Custom workspace layout preset.';
  const workspace =
    typeof raw.workspace === 'string' && VALID_PRESET_WS.has(raw.workspace)
      ? (raw.workspace as WorkspaceLayoutPreset['workspace'])
      : 'any';
  const gaps = isPlainRecord(raw.gaps) ? clampGapConfig(raw.gaps as Partial<WindowGapConfig>) : undefined;
  const dockLayout = sanitizeLegacyDockMap(raw.dockLayout);
  const hybrid = raw.hybrid ? sanitizeHybridLayoutObject(raw.hybrid) : null;

  return {
    id,
    name,
    description,
    builtIn: false,
    workspace,
    mode: rawMode as WorkspaceLayoutPreset['mode'],
    ...(gaps ? { gaps } : {}),
    ...(dockLayout ? { dockLayout } : {}),
    ...(hybrid ? { hybrid } : {}),
  };
}

function readCustomPresets(storage?: LayoutStorageLike | null): WorkspaceLayoutPreset[] {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return [];
  try {
    const raw = store.getItem(LAYOUT_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: WorkspaceLayoutPreset[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      const p = sanitizePresetObject(item);
      if (p && !seen.has(p.id)) {
        seen.add(p.id);
        out.push(p);
      }
    }
    return out;
  } catch {
    return [];
  }
}

function writeCustomPresets(list: WorkspaceLayoutPreset[], storage?: LayoutStorageLike | null): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(LAYOUT_PRESETS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* ignore storage errors */
  }
}

export function listLayoutPresets(storage?: LayoutStorageLike | null): WorkspaceLayoutPreset[] {
  const builtIns = BUILTIN_LAYOUT_PRESETS.map((p) => ({
    ...p,
    ...(p.gaps ? { gaps: { ...p.gaps } } : {}),
  }));
  return [...builtIns, ...readCustomPresets(storage)];
}

export function saveCustomLayoutPreset(
  preset: Omit<WorkspaceLayoutPreset, 'id' | 'builtIn' | 'mode'> & {
    id?: string;
    mode?: WorkspaceLayoutPreset['mode'];
  },
  storage?: LayoutStorageLike | null,
): WorkspaceLayoutPreset {
  const cleanName = preset.name.trim() || 'Custom Layout';
  const baseSlug = (preset.id?.trim() || `custom-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`)
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'custom-layout';
  const id = BUILTIN_PRESET_IDS.has(baseSlug) ? `custom-${baseSlug}` : baseSlug;

  const entry: WorkspaceLayoutPreset = {
    id,
    name: cleanName,
    description: preset.description ?? 'User-saved workspace layout preset.',
    builtIn: false,
    workspace: preset.workspace ?? 'any',
    mode: preset.mode ?? 'custom',
    ...(preset.gaps ? { gaps: clampGapConfig(preset.gaps) } : {}),
    ...(preset.dockLayout ? { dockLayout: sanitizeLegacyDockMap(preset.dockLayout) } : {}),
    ...(preset.hybrid ? { hybrid: sanitizeHybridLayoutObject(preset.hybrid) ?? undefined } : {}),
  };

  const existing = readCustomPresets(storage);
  const idx = existing.findIndex((p) => p.id === id);
  if (idx >= 0) {
    existing[idx] = entry;
  } else {
    existing.push(entry);
  }
  writeCustomPresets(existing, storage);
  return entry;
}

export function renameCustomLayoutPreset(
  id: string,
  newName: string,
  storage?: LayoutStorageLike | null,
): boolean {
  if (!id || BUILTIN_PRESET_IDS.has(id)) return false;
  const trimmed = newName.trim();
  if (!trimmed) return false;
  const existing = readCustomPresets(storage);
  const hit = existing.find((p) => p.id === id);
  if (!hit) return false;
  hit.name = trimmed;
  writeCustomPresets(existing, storage);
  return true;
}

export function deleteCustomLayoutPreset(id: string, storage?: LayoutStorageLike | null): boolean {
  if (!id || BUILTIN_PRESET_IDS.has(id)) return false;
  const existing = readCustomPresets(storage);
  const next = existing.filter((p) => p.id !== id);
  if (next.length === existing.length) return false;
  writeCustomPresets(next, storage);
  return true;
}

export function exportLayoutPresetJson(id: string, storage?: LayoutStorageLike | null): string | null {
  const all = listLayoutPresets(storage);
  const found = all.find((p) => p.id === id);
  if (!found) return null;
  return JSON.stringify(found, null, 2);
}

export function importLayoutPresetJson(
  rawJson: string,
  storage?: LayoutStorageLike | null,
): WorkspaceLayoutPreset | null {
  if (typeof rawJson !== 'string' || !rawJson.trim()) return null;
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    const sanitized = sanitizePresetObject(parsed);
    if (!sanitized) return null;
    const existing = readCustomPresets(storage);
    let uniqueId = sanitized.id;
    let suffix = 2;
    while (BUILTIN_PRESET_IDS.has(uniqueId) || existing.some((p) => p.id === uniqueId && p.name !== sanitized.name)) {
      uniqueId = `${sanitized.id}-${suffix++}`;
    }
    const finalPreset: WorkspaceLayoutPreset = { ...sanitized, id: uniqueId, builtIn: false };
    const idx = existing.findIndex((p) => p.id === uniqueId);
    if (idx >= 0) existing[idx] = finalPreset;
    else existing.push(finalPreset);
    writeCustomPresets(existing, storage);
    return finalPreset;
  } catch {
    return null;
  }
}

export const saveLayoutPreset = saveCustomLayoutPreset;
export const renameLayoutPreset = renameCustomLayoutPreset;
export const deleteLayoutPreset = deleteCustomLayoutPreset;
