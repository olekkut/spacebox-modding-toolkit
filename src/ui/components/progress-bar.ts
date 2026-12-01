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
}

function getDoc(ref?: HTMLElement | null): DocLike | null {
  const owner = (ref as unknown as { ownerDocument?: DocLike } | null | undefined)?.ownerDocument;
  if (owner && typeof owner.createElement === 'function') return owner;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    return document;
  }
  return null;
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
    setVisible(topTrack!, false, 'block');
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

  const row = doc.createElement('div');
  row.className = 'dcc-inline-progress-row';

  const labelEl = doc.createElement('span');
  labelEl.className = 'dcc-inline-progress-label';

  const pctEl = doc.createElement('span');
  pctEl.className = 'dcc-inline-progress-pct mono';

  const cancelBtn = doc.createElement('button') as HTMLButtonElement;
  cancelBtn.className = 'dcc-inline-progress-cancel';
  (cancelBtn as unknown as { type?: string }).type = 'button';
  cancelBtn.innerHTML = iconSvg('stop', 10);

  row.appendChild(labelEl);
  row.appendChild(pctEl);
  row.appendChild(cancelBtn);

  const track = doc.createElement('div');
  track.className = 'dcc-inline-progress-bar';

  const fill = doc.createElement('div');
  fill.className = 'dcc-inline-progress-fill';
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
    setVisible(cancelBtn, Boolean(cancellableId), 'inline-flex');
    setVisible(banner, true, 'flex');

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
