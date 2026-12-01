// Translucent drop-snap preview ghost (`.dock-snap-preview` + `.dock-snap-badge`)
// and magnetic edge/center alignment guide lines (`.dock-snap-guide`).
// Strictly MockElement-safe: uses `.dataset.*`, null-safe globals, and zero getAttribute calls.

import type { SnapGuideLine, SnapSolution } from '../../core/window-layout';

export interface SnapOverlayController {
  readonly previewEl: HTMLElement;
  showSnap(sol: SnapSolution | null, stageOrigin?: { x: number; y: number }): void;
  showGuides(guides: ReadonlyArray<SnapGuideLine>, stageOrigin?: { x: number; y: number }): void;
  clear(): void;
  setAnimationsEnabled(enabled: boolean): void;
  destroy(): void;
}

export function prefersReducedMotion(): boolean {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)')?.matches);
    }
  } catch {
    /* ignore unavailable matchMedia */
  }
  return false;
}

function resolveDoc(
  stage: HTMLElement,
  doc?: Pick<Document, 'createElement'>,
): Pick<Document, 'createElement'> | null {
  if (doc && typeof doc.createElement === 'function') return doc;
  const owner = (stage as unknown as { ownerDocument?: Pick<Document, 'createElement'> }).ownerDocument;
  if (owner && typeof owner.createElement === 'function') return owner;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    return document;
  }
  return null;
}

function legacyKindForSnap(kind: string): string {
  if (kind === 'zone-left') return 'left';
  if (kind === 'zone-right') return 'right';
  if (kind === 'zone-bottom') return 'bottom';
  return kind;
}

export function createSnapOverlay(
  stage: HTMLElement,
  doc?: Pick<Document, 'createElement'>,
  existingPreviewEl?: HTMLElement,
): SnapOverlayController {
  const d = resolveDoc(stage, doc);
  const ownsPreview = !existingPreviewEl;
  const previewEl: HTMLElement =
    existingPreviewEl ??
    (d
      ? d.createElement('div')
      : ({
          style: {},
          dataset: {},
          hidden: true,
          classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
          appendChild: () => {},
          remove: () => {},
        } as unknown as HTMLElement));

  previewEl.classList?.add('dock-snap-preview');
  if (ownsPreview) {
    previewEl.hidden = true;
    stage.appendChild(previewEl);
  }

  let badgeEl: HTMLElement | null = null;
  let animationsEnabled = true;
  let destroyed = false;
  const guideEls: HTMLElement[] = [];

  const isNoAnim = (): boolean => !animationsEnabled || prefersReducedMotion();

  const syncAnimClasses = (): void => {
    const disableAnim = isNoAnim();
    previewEl.classList?.toggle('dock-no-anim', disableAnim);
    for (const g of guideEls) {
      g.classList?.toggle('dock-no-anim', disableAnim);
    }
  };

  syncAnimClasses();

  const ensureBadge = (): HTMLElement | null => {
    if (badgeEl) return badgeEl;
    if (!d) return null;
    badgeEl = d.createElement('span');
    badgeEl.className = 'dock-snap-badge';
    badgeEl.hidden = true;
    previewEl.appendChild(badgeEl);
    return badgeEl;
  };

  const clearGuides = (): void => {
    while (guideEls.length > 0) {
      const g = guideEls.pop()!;
      g.remove();
    }
  };

  const showSnap = (sol: SnapSolution | null, stageOrigin?: { x: number; y: number }): void => {
    if (destroyed || !sol) {
      previewEl.hidden = true;
      delete previewEl.dataset.snapKind;
      delete previewEl.dataset.kind;
      if (badgeEl) {
        badgeEl.textContent = '';
        badgeEl.hidden = true;
      }
      return;
    }

    const ox = stageOrigin?.x ?? 0;
    const oy = stageOrigin?.y ?? 0;
    previewEl.style.left = `${Math.round(ox + sol.previewRect.x)}px`;
    previewEl.style.top = `${Math.round(oy + sol.previewRect.y)}px`;
    previewEl.style.width = `${Math.max(0, Math.round(sol.previewRect.w))}px`;
    previewEl.style.height = `${Math.max(0, Math.round(sol.previewRect.h))}px`;
    previewEl.dataset.snapKind = sol.kind;
    previewEl.dataset.kind = legacyKindForSnap(sol.kind);

    if (sol.label) {
      const b = ensureBadge();
      if (b) {
        b.textContent = sol.label;
        b.hidden = false;
      }
    } else if (badgeEl) {
      badgeEl.textContent = '';
      badgeEl.hidden = true;
    }

    syncAnimClasses();
    previewEl.hidden = false;
  };

  const showGuides = (
    guides: ReadonlyArray<SnapGuideLine>,
    stageOrigin?: { x: number; y: number },
  ): void => {
    if (destroyed || !d || guides.length === 0) {
      clearGuides();
      return;
    }

    const ox = stageOrigin?.x ?? 0;
    const oy = stageOrigin?.y ?? 0;
    const disableAnim = isNoAnim();

    while (guideEls.length > guides.length) {
      guideEls.pop()?.remove();
    }

    for (let i = 0; i < guides.length; i++) {
      const g = guides[i]!;
      let el = guideEls[i];
      if (!el) {
        el = d.createElement('div');
        stage.appendChild(el);
        guideEls.push(el);
      }
      const isX = g.axis === 'x';
      el.className = `dock-snap-guide ${isX ? 'dock-snap-guide-x' : 'dock-snap-guide-y'}${disableAnim ? ' dock-no-anim' : ''}`;
      el.dataset.axis = g.axis;
      el.hidden = false;

      const start = Math.min(g.from, g.to);
      const len = Math.max(1, Math.round(Math.abs(g.to - g.from)));
      if (isX) {
        el.style.left = `${Math.round(ox + g.pos)}px`;
        el.style.top = `${Math.round(oy + start)}px`;
        el.style.width = '1px';
        el.style.height = `${len}px`;
      } else {
        el.style.left = `${Math.round(ox + start)}px`;
        el.style.top = `${Math.round(oy + g.pos)}px`;
        el.style.width = `${len}px`;
        el.style.height = '1px';
      }
    }
  };

  const clear = (): void => {
    showSnap(null);
    clearGuides();
  };

  const setAnimationsEnabled = (enabled: boolean): void => {
    animationsEnabled = Boolean(enabled);
    syncAnimClasses();
  };

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    clear();
    if (badgeEl) {
      badgeEl.remove();
      badgeEl = null;
    }
    if (ownsPreview) {
      previewEl.remove();
    }
  };

  return {
    previewEl,
    showSnap,
    showGuides,
    clear,
    setAnimationsEnabled,
    destroy,
  };
}
