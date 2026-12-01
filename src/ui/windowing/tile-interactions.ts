// Active-tile focus styling, draggable BSP shared-border splitters, and maximized rect math.
// Strictly MockElement-safe: uses `.dataset.*`, null-safe window/document, and zero getAttribute calls.

import type { LayoutRect, SplitDir, WindowGapConfig } from '../../core/window-layout';

export const BSP_RATIO_MIN = 0.12;
export const BSP_RATIO_MAX = 0.88;

function clampBspRatio(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.max(BSP_RATIO_MIN, Math.min(BSP_RATIO_MAX, value));
}

/**
 * Applies `.dock-active` focus border to the active panel and clears it from all others.
 */
export function applyActivePanelHighlight(
  panels: Iterable<{ id: string; el: HTMLElement }>,
  activeId: string | null,
): void {
  for (const p of panels) {
    const isActive = activeId !== null && p.id === activeId;
    p.el.classList?.toggle('dock-active', isActive);
    if (isActive) {
      p.el.dataset.dockActive = '1';
    } else {
      delete p.el.dataset.dockActive;
    }
  }
}

/**
 * Creates a draggable shared-border BSP splitter element adjusting a split's ratio in `[0.12, 0.88]`.
 * - `dir === 'h'` (left/right split) renders a vertical divider bar (`dock-split-v`, `ew-resize`).
 * - `dir === 'v'` (top/bottom split) renders a horizontal divider bar (`dock-split-h`, `ns-resize`).
 */
export function createBspSplitterElement(
  doc: Pick<Document, 'createElement'>,
  splitId: string,
  dir: SplitDir,
  containerEl: HTMLElement,
  getRatio: () => number,
  onRatio: (next: number) => void,
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'>,
): HTMLElement {
  const bar = doc.createElement('div');
  const orientClass = dir === 'h' ? 'dock-split-v' : 'dock-split-h';
  bar.className = `dock-split dock-bsp-splitter ${orientClass}`;
  bar.dataset.bspSplitId = splitId;
  bar.dataset.bspDir = dir;
  bar.style.cursor = dir === 'h' ? 'ew-resize' : 'ns-resize';

  bar.addEventListener('pointerdown', (downEv: Event) => {
    const e = downEv as PointerEvent;
    e.preventDefault?.();
    e.stopPropagation?.();

    const startX = typeof e.clientX === 'number' ? e.clientX : 0;
    const startY = typeof e.clientY === 'number' ? e.clientY : 0;
    const startRatio = clampBspRatio(getRatio());
    const pointerId = typeof e.pointerId === 'number' ? e.pointerId : undefined;

    const targetWin =
      win ??
      (typeof window !== 'undefined' && typeof window.addEventListener === 'function'
        ? window
        : null);

    bar.classList?.add('dock-split-dragging');
    try {
      if (pointerId !== undefined) {
        bar.setPointerCapture?.(pointerId);
      }
    } catch {
      /* synthetic pointer event without capture support */
    }

    let lastMoveEvent: Event | null = null;
    let cleanedUp = false;

    const measureSpan = (): number => {
      const rect =
        typeof containerEl.getBoundingClientRect === 'function'
          ? containerEl.getBoundingClientRect()
          : null;
      if (dir === 'h') {
        const w = (rect && rect.width > 0 ? rect.width : containerEl.clientWidth) || 400;
        return Math.max(1, w);
      }
      const h = (rect && rect.height > 0 ? rect.height : containerEl.clientHeight) || 300;
      return Math.max(1, h);
    };

    const onMove = (moveEv: Event): void => {
      if (cleanedUp || moveEv === lastMoveEvent) return;
      lastMoveEvent = moveEv;
      const m = moveEv as PointerEvent;
      const curX = typeof m.clientX === 'number' ? m.clientX : startX;
      const curY = typeof m.clientY === 'number' ? m.clientY : startY;
      const deltaPx = dir === 'h' ? curX - startX : curY - startY;
      const next = clampBspRatio(startRatio + deltaPx / measureSpan());
      onRatio(Number(next.toFixed(4)));
    };

    const onUp = (upEv: Event): void => {
      if (cleanedUp) return;
      cleanedUp = true;
      const u = upEv as PointerEvent;
      bar.classList?.remove('dock-split-dragging');
      try {
        const releaseId = typeof u.pointerId === 'number' ? u.pointerId : pointerId;
        if (releaseId !== undefined) {
          bar.releasePointerCapture?.(releaseId);
        }
      } catch {
        /* ignore */
      }
      targetWin?.removeEventListener('pointermove', onMove as EventListener);
      targetWin?.removeEventListener('pointerup', onUp as EventListener);
      targetWin?.removeEventListener('pointercancel', onUp as EventListener);
      bar.removeEventListener('pointermove', onMove as EventListener);
      bar.removeEventListener('pointerup', onUp as EventListener);
      bar.removeEventListener('pointercancel', onUp as EventListener);
    };

    targetWin?.addEventListener('pointermove', onMove as EventListener);
    targetWin?.addEventListener('pointerup', onUp as EventListener);
    targetWin?.addEventListener('pointercancel', onUp as EventListener);
    bar.addEventListener('pointermove', onMove as EventListener);
    bar.addEventListener('pointerup', onUp as EventListener);
    bar.addEventListener('pointercancel', onUp as EventListener);
  });

  return bar;
}

/**
 * Computes the stage-bounded maximized rect inset by `gaps.outerGap`.
 */
export function computeMaximizedRect(
  stage: LayoutRect,
  gaps: Pick<WindowGapConfig, 'outerGap'>,
): LayoutRect {
  const inset = Math.max(0, Math.round(Number.isFinite(gaps.outerGap) ? gaps.outerGap : 0));
  return {
    x: Math.round(stage.x + inset),
    y: Math.round(stage.y + inset),
    w: Math.max(1, Math.round(stage.w - inset * 2)),
    h: Math.max(1, Math.round(stage.h - inset * 2)),
  };
}
