// Reusable DCC/CAD Resizable Panel Splitter using Pointer Events (setPointerCapture) + CSS Custom Properties.

export const LAYOUT_STORAGE_KEY = 'spacebox_studio_layout_v1';

export interface SplitterOptions {
  /** Unique ID used for persisting width in localStorage (`spacebox_studio_layout_v1`). */
  id: string;
  /** Element on which the CSS custom property (`cssVar`) will be set. */
  container: HTMLElement;
  /** The panel being resized (receives the splitter handle and `.is-collapsed` state). */
  targetPanel?: HTMLElement | null;
  /** CSS variable name (e.g. `'--ships-left-w'`). */
  cssVar: string;
  /** Default width in pixels (restored on double-click or layout reset). */
  defaultPx: number;
  /** Minimum clamped width in pixels when open (default: 120). */
  minPx?: number;
  /** Maximum clamped width in pixels (default: 680). */
  maxPx?: number;
  /** Collapse threshold in pixels (default: 60). */
  collapseBelowPx?: number;
  /**
   * `'left'` = panel is on the left, handle sits on its right edge (dragging right widens).
   * `'right'` = panel is on the right, handle sits on its left edge (dragging left widens).
   */
  direction?: 'left' | 'right';
  /** Optional callback fired whenever the splitter updates width or collapsed state. */
  onResize?: (widthPx: number, collapsed: boolean) => void;
}

interface PersistedLayoutMap {
  [id: string]: { widthPx: number; collapsed?: boolean };
}

function readPersistedLayout(): PersistedLayoutMap {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as PersistedLayoutMap) : {};
  } catch {
    return {};
  }
}

function writePersistedEntry(id: string, widthPx: number, collapsed: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const map = readPersistedLayout();
    map[id] = { widthPx: Math.round(widthPx), collapsed };
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export class Splitter {
  private static instances = new Set<Splitter>();

  /** Collapses or expands the live splitter with this id; false when none is mounted. */
  public static toggleById(id: string): boolean {
    for (const inst of Splitter.instances) {
      if (inst.opts.id === id) { inst.toggleCollapsed(); return true; }
    }
    return false;
  }

  public static resetAll(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(LAYOUT_STORAGE_KEY);
      }
    } catch {}
    for (const inst of Splitter.instances) {
      inst.reset();
    }
  }

  public readonly handle: HTMLElement;
  private opts: Required<
    Pick<SplitterOptions, 'id' | 'container' | 'cssVar' | 'defaultPx' | 'minPx' | 'maxPx' | 'collapseBelowPx' | 'direction'>
  > &
    Pick<SplitterOptions, 'targetPanel' | 'onResize'>;
  private currentPx: number;
  private isCollapsed = false;
  private dragging = false;
  private dragStartX = 0;
  private dragStartWidth = 0;

  constructor(options: SplitterOptions) {
    this.opts = {
      id: options.id,
      container: options.container,
      targetPanel: options.targetPanel ?? null,
      cssVar: options.cssVar,
      defaultPx: options.defaultPx,
      minPx: options.minPx ?? 120,
      maxPx: options.maxPx ?? 680,
      collapseBelowPx: options.collapseBelowPx ?? 60,
      direction: options.direction ?? 'left',
      onResize: options.onResize,
    };

    this.currentPx = this.opts.defaultPx;

    // Load saved width from localStorage if available
    const saved = readPersistedLayout()[this.opts.id];
    if (saved && typeof saved.widthPx === 'number') {
      if (saved.collapsed) {
        this.isCollapsed = true;
        this.currentPx = this.opts.defaultPx;
      } else {
        this.currentPx = Math.max(this.opts.minPx, Math.min(this.opts.maxPx, saved.widthPx));
      }
    }

    this.handle = document.createElement('div');
    this.handle.className = `ui-splitter ui-splitter-${this.opts.direction}`;
    this.handle.dataset.splitterId = this.opts.id;
    this.handle.title = 'Drag to resize, Double-click to reset';

    const mountTarget = this.opts.targetPanel ?? this.opts.container;
    if (this.opts.targetPanel) {
      this.opts.targetPanel.classList.add('has-splitter');
      const prevExist = this.opts.targetPanel.querySelector(`.ui-splitter[data-splitter-id="${this.opts.id}"]`);
      if (prevExist) prevExist.remove();
    }
    mountTarget.appendChild(this.handle);

    this.applyStyle();
    this.bindEvents();
    Splitter.instances.add(this);
  }

  public getWidth(): number {
    return this.isCollapsed ? 0 : this.currentPx;
  }

  public getCollapsed(): boolean {
    return this.isCollapsed;
  }

  public setCollapsed(collapsed: boolean): void {
    this.isCollapsed = collapsed;
    if (!collapsed && this.currentPx < this.opts.minPx) {
      this.currentPx = this.opts.defaultPx;
    }
    this.applyStyle();
    writePersistedEntry(this.opts.id, this.currentPx, this.isCollapsed);
  }

  public toggleCollapsed(): boolean {
    this.setCollapsed(!this.isCollapsed);
    return this.isCollapsed;
  }

  public setWidth(px: number): void {
    if (px < this.opts.collapseBelowPx) {
      this.isCollapsed = true;
    } else {
      this.isCollapsed = false;
      this.currentPx = Math.max(this.opts.minPx, Math.min(this.opts.maxPx, Math.round(px)));
    }
    this.applyStyle();
    writePersistedEntry(this.opts.id, this.currentPx, this.isCollapsed);
  }

  public reset(): void {
    this.isCollapsed = false;
    this.currentPx = this.opts.defaultPx;
    this.applyStyle();
    writePersistedEntry(this.opts.id, this.currentPx, false);
  }

  public destroy(): void {
    Splitter.instances.delete(this);
    this.handle.remove();
  }

  private applyStyle(): void {
    const cssVal = this.isCollapsed ? '6px' : `${this.currentPx}px`;
    if (this.opts.container.style && typeof this.opts.container.style.setProperty === 'function') {
      this.opts.container.style.setProperty(this.opts.cssVar, cssVal);
    } else if (this.opts.container.style) {
      (this.opts.container.style as unknown as Record<string, string>)[this.opts.cssVar] = cssVal;
    }

    if (this.opts.targetPanel) {
      this.opts.targetPanel.classList.toggle('is-collapsed', this.isCollapsed);
    }
    this.handle.classList.toggle('is-collapsed', this.isCollapsed);
    this.opts.onResize?.(this.isCollapsed ? 0 : this.currentPx, this.isCollapsed);
  }

  private bindEvents(): void {
    this.handle.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      this.dragging = true;
      this.dragStartX = e.clientX;
      this.dragStartWidth = this.isCollapsed ? 0 : this.currentPx;
      this.handle.classList.add('is-dragging');
      if (typeof this.handle.setPointerCapture === 'function') {
        try {
          this.handle.setPointerCapture(e.pointerId);
        } catch {}
      }
    });

    this.handle.addEventListener('pointermove', (e: PointerEvent) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.dragStartX;
      const delta = this.opts.direction === 'left' ? dx : -dx;
      const rawWidth = this.dragStartWidth + delta;

      if (rawWidth < this.opts.collapseBelowPx) {
        this.isCollapsed = true;
      } else {
        this.isCollapsed = false;
        this.currentPx = Math.max(this.opts.minPx, Math.min(this.opts.maxPx, Math.round(rawWidth)));
      }
      this.applyStyle();
    });

    const endDrag = (e: PointerEvent) => {
      if (!this.dragging) return;
      this.dragging = false;
      this.handle.classList.remove('is-dragging');
      if (typeof this.handle.releasePointerCapture === 'function') {
        try {
          this.handle.releasePointerCapture(e.pointerId);
        } catch {}
      }
      writePersistedEntry(this.opts.id, this.currentPx, this.isCollapsed);
    };

    this.handle.addEventListener('pointerup', endDrag);
    this.handle.addEventListener('pointercancel', endDrag);

    this.handle.addEventListener('dblclick', (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      this.reset();
    });
  }
}

/**
 * Attaches horizontal drag-scrubbing (`cursor: ew-resize`, `Shift` for 0.1x precision step)
 * to numeric field labels and axis badges (`.st-axis > span`, `label[data-scrub]`).
 */
export function attachNumericScrubbing(root: HTMLElement): void {
  const attachToLabel = (handleEl: HTMLElement, input: HTMLInputElement) => {
    if (handleEl.dataset.scrubBound === '1') return;
    handleEl.dataset.scrubBound = '1';
    handleEl.classList.add('scrub-label');

    let scrubbing = false;
    let startX = 0;
    let startVal = 0;

    handleEl.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0 || e.target === input) return;
      // Never hijack real controls: range sliders, selects, text fields and buttons keep their own pointer behaviour.
      if ((e.target as HTMLElement | null)?.closest?.('input, select, textarea, button')) return;
      e.preventDefault();
      scrubbing = true;
      startX = e.clientX;
      startVal = parseFloat(input.value) || 0;
      input.dispatchEvent(new Event('focus'));
      if (typeof handleEl.setPointerCapture === 'function') {
        try {
          handleEl.setPointerCapture(e.pointerId);
        } catch {}
      }
    });

    handleEl.addEventListener('pointermove', (e: PointerEvent) => {
      if (!scrubbing) return;
      const dx = e.clientX - startX;
      const baseStep = parseFloat(input.step) || 1;
      const mult = e.shiftKey ? 0.1 : 1;
      const step = baseStep * mult;
      let next = startVal + Math.round(dx / 2) * step;
      if (input.min !== '' && Number.isFinite(parseFloat(input.min))) {
        next = Math.max(parseFloat(input.min), next);
      }
      if (input.max !== '' && Number.isFinite(parseFloat(input.max))) {
        next = Math.min(parseFloat(input.max), next);
      }
      const decimals = step < 0.01 ? 4 : step < 0.1 ? 3 : step < 1 ? 2 : 0;
      input.value = String(Number(next.toFixed(decimals)));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const stopScrub = (e: PointerEvent) => {
      if (!scrubbing) return;
      scrubbing = false;
      if (typeof handleEl.releasePointerCapture === 'function') {
        try {
          handleEl.releasePointerCapture(e.pointerId);
        } catch {}
      }
    };

    handleEl.addEventListener('pointerup', stopScrub);
    handleEl.addEventListener('pointercancel', stopScrub);
  };

  root.querySelectorAll<HTMLElement>('.st-axis > span').forEach((span) => {
    const input = span.parentElement?.querySelector<HTMLInputElement>('input[type="number"]');
    if (input) attachToLabel(span, input);
  });

  root.querySelectorAll<HTMLElement>('label').forEach((lbl) => {
    if (lbl.classList.contains('st-axis')) return;
    const input = lbl.querySelector<HTMLInputElement>('input[type="number"]');
    if (input) attachToLabel(lbl, input);
  });

  root.querySelectorAll<HTMLElement>('.dcc-prop-row').forEach((row) => {
    const lbl = row.querySelector<HTMLElement>('.dcc-prop-label');
    const inputs = row.querySelectorAll<HTMLInputElement>('input[type="number"]');
    if (lbl && inputs.length === 1 && inputs[0]) {
      attachToLabel(lbl, inputs[0]);
    }
  });
}

/**
 * Makes `.box` sections and `.dcc-sec-hdr` headers collapsible on click.
 */
const CONTROL_TAGS = new Set(['BUTTON', 'SELECT', 'INPUT', 'A', 'LABEL', 'TEXTAREA']);

/** True when the click landed on a control inside the header (those keep their own behaviour). */
function isControlClick(target: HTMLElement | null, header: HTMLElement): boolean {
  for (let el = target; el && el !== header; el = el.parentElement as HTMLElement | null) {
    if (CONTROL_TAGS.has(el.tagName)) return true;
  }
  return false;
}

/**
 * Lets a click-to-collapse header work from the keyboard too: it joins the tab order,
 * announces itself as a toggle button and flips on Enter/Space (only when the header
 * itself has focus, so typing in a control inside it is untouched).
 */
export function bindHeaderKeys(header: HTMLElement, toggle: () => boolean, collapsed: boolean): void {
  header.tabIndex = 0;
  header.setAttribute?.('role', 'button');
  header.setAttribute?.('aria-expanded', String(!collapsed));
  header.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.target !== header || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault?.();
    const collapsedNow = toggle(); // call first: an optional-call below would skip its arguments
    header.setAttribute?.('aria-expanded', String(!collapsedNow));
  });
}

export function attachCollapsibleBoxes(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('.box').forEach((box) => {
    const h2 = box.querySelector<HTMLElement>('h2');
    if (!h2) return;
    // The clickable header is the h2, or its `.st-rowhead` row when the title sits in one (controls excluded).
    let header: HTMLElement = h2;
    while (header.parentElement && header.parentElement !== box) header = header.parentElement as HTMLElement;
    if (header.parentElement !== box) return;
    if (header !== h2 && !header.classList.contains('st-rowhead')) header.classList.add('box-hdr');
    if (header.dataset.collapseBound === '1') return;
    header.dataset.collapseBound = '1';
    h2.classList.add('collapsible-h2');
    const toggleBox = (): boolean => {
      const collapsed = box.classList.toggle('collapsed');
      box.classList.toggle('box-collapsed', collapsed);
      header.dataset.expanded = String(!collapsed);
      header.setAttribute?.('aria-expanded', String(!collapsed));
      return collapsed;
    };
    header.addEventListener('click', (e: MouseEvent) => {
      if (isControlClick(e.target as HTMLElement, header)) return;
      toggleBox();
    });
    bindHeaderKeys(header, toggleBox, box.classList.contains('collapsed'));
  });

  root.querySelectorAll<HTMLElement>('.dcc-sec-hdr').forEach((hdr) => {
    if (hdr.dataset.collapseBound === '1') return;
    hdr.dataset.collapseBound = '1';
    const toggleSec = (): boolean => {
      const collapsed = hdr.classList.toggle('collapsed');
      hdr.setAttribute?.('aria-expanded', String(!collapsed));
      return collapsed;
    };
    hdr.addEventListener('click', (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('button, select, input, a, label')) return;
      toggleSec();
    });
    bindHeaderKeys(hdr, toggleSec, hdr.classList.contains('collapsed'));
  });
}
