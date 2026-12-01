// Keyboard-driven hybrid tiling & floating window ergonomics (focus, swap, float, monocle, split, resize).
// Strictly respects editable-input & open-modal focus guards, and NEVER binds `Alt+H` (reserved for Blender unhide-all).

import type { CardinalDir } from '../../core/window-layout';

export const DEFAULT_WM_KEYBINDS: Readonly<Record<string, string>> = Object.freeze({
  'wm:focus-left': 'Alt+ArrowLeft',
  'wm:focus-right': 'Alt+ArrowRight',
  'wm:focus-up': 'Alt+ArrowUp',
  'wm:focus-down': 'Alt+ArrowDown',
  'wm:swap-left': 'Alt+Shift+ArrowLeft',
  'wm:swap-right': 'Alt+Shift+ArrowRight',
  'wm:swap-up': 'Alt+Shift+ArrowUp',
  'wm:swap-down': 'Alt+Shift+ArrowDown',
  'wm:toggle-float': 'Alt+F',
  'wm:toggle-monocle': 'Alt+M',
  'wm:toggle-split': 'Alt+V',
  'wm:shrink-tile': 'Alt+Shift+[',
  'wm:grow-tile': 'Alt+Shift+]',
});

export const WM_RESIZE_STEP_DELTA = 0.05;

export interface TilingKeybindActions {
  focusDirection(dir: CardinalDir): boolean;
  swapDirection(dir: CardinalDir): boolean;
  toggleFloatActive(): boolean;
  toggleMonocleActive(): boolean;
  toggleSplitDirection(): boolean;
  resizeActiveStep(delta: number): boolean;
  applyPresetByIndex?(index: number): boolean;
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph']);

function normalizeKeyToken(key: string, code = ''): string {
  if (code === 'BracketLeft' || key === '[' || key === '{') return '[';
  if (code === 'BracketRight' || key === ']' || key === '}') return ']';

  if (key.length === 1) {
    if (/^[A-Za-z0-9[\]\-=;,./`\\']$/.test(key)) {
      return key.toUpperCase();
    }
    if (/^Key[A-Z]$/.test(code)) {
      return code.slice(3).toUpperCase();
    }
    if (/^Digit[0-9]$/.test(code)) {
      return code.slice(5);
    }
    return key.toUpperCase();
  }

  const lower = key.toLowerCase();
  if (lower === 'arrowleft' || lower === 'left') return 'ArrowLeft';
  if (lower === 'arrowright' || lower === 'right') return 'ArrowRight';
  if (lower === 'arrowup' || lower === 'up') return 'ArrowUp';
  if (lower === 'arrowdown' || lower === 'down') return 'ArrowDown';
  if (lower === 'escape' || lower === 'esc') return 'Escape';
  if (lower === 'spacebar' || key === ' ') return 'Space';
  return key;
}

/**
 * Formats a `KeyboardEvent`-like object into a canonical shortcut string such as `Alt+Shift+ArrowLeft` or `Alt+Shift+[`.
 */
export function formatKeyEventCombo(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): string {
  const rawKey = typeof e.key === 'string' ? e.key : '';
  const rawCode = typeof e.code === 'string' ? e.code : '';
  if (!rawKey && !rawCode) return '';
  if (MODIFIER_KEYS.has(rawKey)) return '';

  const token = normalizeKeyToken(rawKey, rawCode);
  if (!token || MODIFIER_KEYS.has(token)) return '';

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(token);
  return parts.join('+');
}

function normalizeBindingCombo(combo: string): string {
  const raw = combo.trim();
  if (!raw || raw.toLowerCase() === 'none') return '';
  const pieces = raw
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (pieces.length === 0) return '';

  let ctrl = false;
  let alt = false;
  let shift = false;
  let keyPart = '';

  for (const p of pieces) {
    const low = p.toLowerCase();
    if (low === 'ctrl' || low === 'control' || low === 'cmd' || low === 'meta') {
      ctrl = true;
    } else if (low === 'alt' || low === 'option') {
      alt = true;
    } else if (low === 'shift') {
      shift = true;
    } else {
      keyPart = normalizeKeyToken(p);
    }
  }

  if (!keyPart) return '';
  const out: string[] = [];
  if (ctrl) out.push('Ctrl');
  if (alt) out.push('Alt');
  if (shift) out.push('Shift');
  out.push(keyPart);
  return out.join('+');
}

function isElementVisible(el: HTMLElement | null | undefined): boolean {
  if (!el) return false;
  let cur: HTMLElement | null | undefined = el;
  while (cur) {
    if (cur.hidden) return false;
    if (cur.style?.display === 'none' || cur.style?.visibility === 'hidden') return false;
    cur = cur.parentElement;
  }
  return true;
}

/**
 * Returns `true` when keyboard tiling shortcuts must NOT intercept the event:
 * - Focus is inside an editable control (`INPUT`, `TEXTAREA`, `SELECT`, `isContentEditable`, `#hdr-cmd-search`)
 * - A modal dialog (`#prefs-dialog`, `#gen-modal.on`, `#app-wiki-modal`, `#mh-starter-modal.show`, `#st-starter-modal.show`) is currently open.
 */
export function isEditableOrModalBlocked(
  target: EventTarget | null,
  doc?: Document | null,
): boolean {
  let cur = target as (HTMLElement & { contentEditable?: string }) | null;
  while (cur && typeof cur === 'object') {
    const tag = typeof cur.tagName === 'string' ? cur.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return true;
    }
    if (cur.id === 'hdr-cmd-search') {
      return true;
    }
    if (
      cur.isContentEditable === true ||
      cur.contentEditable === 'true' ||
      cur.dataset?.contenteditable === 'true'
    ) {
      return true;
    }
    cur = cur.parentElement as (HTMLElement & { contentEditable?: string }) | null;
  }

  const d =
    doc === undefined
      ? typeof document !== 'undefined'
        ? document
        : null
      : doc;

  if (d && typeof d.querySelector === 'function') {
    const prefsDialog = d.querySelector('#prefs-dialog') as HTMLElement | null;
    if (isElementVisible(prefsDialog)) return true;

    const genModal = d.querySelector('#gen-modal') as HTMLElement | null;
    if (genModal && genModal.classList?.contains('on') && isElementVisible(genModal)) {
      return true;
    }

    const wikiModal = d.querySelector('#app-wiki-modal') as HTMLElement | null;
    if (isElementVisible(wikiModal)) return true;

    const mhStarter = d.querySelector('#mh-starter-modal') as HTMLElement | null;
    if (mhStarter && mhStarter.classList?.contains('show') && isElementVisible(mhStarter)) {
      return true;
    }

    const stStarter = d.querySelector('#st-starter-modal') as HTMLElement | null;
    if (stStarter && stStarter.classList?.contains('show') && isElementVisible(stStarter)) {
      return true;
    }

    const rawModal = d.querySelector('.st-raw-json-modal.show') as HTMLElement | null;
    if (isElementVisible(rawModal)) return true;
  }

  return false;
}

function dispatchActionById(actionId: string, actions: TilingKeybindActions): boolean {
  switch (actionId) {
    case 'wm:focus-left':
      return actions.focusDirection('left');
    case 'wm:focus-right':
      return actions.focusDirection('right');
    case 'wm:focus-up':
      return actions.focusDirection('up');
    case 'wm:focus-down':
      return actions.focusDirection('down');
    case 'wm:swap-left':
      return actions.swapDirection('left');
    case 'wm:swap-right':
      return actions.swapDirection('right');
    case 'wm:swap-up':
      return actions.swapDirection('up');
    case 'wm:swap-down':
      return actions.swapDirection('down');
    case 'wm:toggle-float':
      return actions.toggleFloatActive();
    case 'wm:toggle-monocle':
      return actions.toggleMonocleActive();
    case 'wm:toggle-split':
      return actions.toggleSplitDirection();
    case 'wm:shrink-tile':
      return actions.resizeActiveStep(-WM_RESIZE_STEP_DELTA);
    case 'wm:grow-tile':
      return actions.resizeActiveStep(WM_RESIZE_STEP_DELTA);
    default: {
      const presetMatch = /^wm:preset-(\d+)$/.exec(actionId);
      if (presetMatch && actions.applyPresetByIndex) {
        const idx = parseInt(presetMatch[1]!, 10) - 1;
        if (idx >= 0) return actions.applyPresetByIndex(idx);
      }
      return false;
    }
  }
}

export interface AttachTilingKeybindsOptions {
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  doc?: Document | null;
  isActiveWorkspace?: () => boolean;
  getCustomBindings?: () => Record<string, string>;
}

/**
 * Attaches keyboard tiling & window-management keybindings to `win` (defaults to `window`),
 * returning an `() => void` unsubscribe callback.
 */
export function attachTilingKeybinds(
  actions: TilingKeybindActions,
  opts?: AttachTilingKeybindsOptions,
): () => void {
  const w =
    opts?.win ??
    (typeof window !== 'undefined' && typeof window.addEventListener === 'function'
      ? window
      : null);
  if (!w) return () => {};

  const onKeyDown = (ev: Event): void => {
    const e = ev as KeyboardEvent;
    if (opts?.isActiveWorkspace && !opts.isActiveWorkspace()) {
      return;
    }
    if (isEditableOrModalBlocked(e.target ?? null, opts?.doc)) {
      return;
    }

    const pressed = formatKeyEventCombo({
      key: e.key ?? '',
      code: e.code ?? '',
      ctrlKey: Boolean(e.ctrlKey),
      metaKey: Boolean(e.metaKey),
      altKey: Boolean(e.altKey),
      shiftKey: Boolean(e.shiftKey),
    });
    if (!pressed || pressed === 'Alt+H') {
      // Never intercept Alt+H (Blender unhide-all shortcut in 3D Studio).
      return;
    }

    const merged: Record<string, string> = {
      ...DEFAULT_WM_KEYBINDS,
      ...(opts?.getCustomBindings?.() ?? {}),
    };

    for (const [actionId, rawCombo] of Object.entries(merged)) {
      const norm = normalizeBindingCombo(rawCombo);
      if (norm && norm === pressed) {
        const handled = dispatchActionById(actionId, actions);
        if (handled) {
          e.preventDefault?.();
          e.stopPropagation?.();
        }
        return;
      }
    }
  };

  w.addEventListener('keydown', onKeyDown as EventListener);
  return () => {
    w.removeEventListener('keydown', onKeyDown as EventListener);
  };
}
