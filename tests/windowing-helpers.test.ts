import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installMockDom, MockElement } from './helpers/mock-dom';
import {
  BSP_RATIO_MAX,
  BSP_RATIO_MIN,
  DEFAULT_WM_KEYBINDS,
  WM_RESIZE_STEP_DELTA,
  applyActivePanelHighlight,
  attachTilingKeybinds,
  computeMaximizedRect,
  createBspSplitterElement,
  createSnapOverlay,
  formatKeyEventCombo,
  isEditableOrModalBlocked,
  prefersReducedMotion,
  type TilingKeybindActions,
} from '../src/ui/windowing';
import type { CardinalDir, SnapSolution } from '../src/core/window-layout';

function asHtml(el: MockElement): HTMLElement {
  return el as unknown as HTMLElement;
}

function getMockDoc(): {
  createElement: (tag: string) => MockElement;
  body: MockElement;
  documentElement: MockElement;
} {
  return (
    globalThis as unknown as {
      document: {
        createElement: (tag: string) => MockElement;
        body: MockElement;
        documentElement: MockElement;
      };
    }
  ).document;
}

describe('Milestone 3B — Windowing UI Helpers (snap-overlay, tile-interactions, tiling-keybinds)', () => {
  let cleanupDom: () => void;

  beforeEach(() => {
    cleanupDom = installMockDom();
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('1. createSnapOverlay manages snap ghost preview, legacy kind compat, magnetic guides, reduced-motion, and cleanup', () => {
    const doc = getMockDoc();
    const stage = doc.createElement('div');
    const overlay = createSnapOverlay(asHtml(stage), doc as unknown as Pick<Document, 'createElement'>);

    expect(overlay.previewEl.hidden).toBe(true);
    expect(stage.querySelector<MockElement>('.dock-snap-preview')).not.toBeNull();

    const snap: SnapSolution = {
      kind: 'zone-left',
      previewRect: { x: 4, y: 8, w: 280, h: 600 },
      label: 'Dock Left',
    };
    overlay.showSnap(snap, { x: 10, y: 20 });

    expect(overlay.previewEl.hidden).toBe(false);
    expect(overlay.previewEl.style.left).toBe('14px');
    expect(overlay.previewEl.style.top).toBe('28px');
    expect(overlay.previewEl.style.width).toBe('280px');
    expect(overlay.previewEl.style.height).toBe('600px');
    expect(overlay.previewEl.dataset.snapKind).toBe('zone-left');
    expect(overlay.previewEl.dataset.kind).toBe('left');
    expect(stage.querySelector<MockElement>('.dock-snap-badge')?.textContent).toBe('Dock Left');

    // Magnetic alignment guides (1 vertical, 1 horizontal)
    overlay.showGuides(
      [
        { axis: 'x', pos: 300, from: 20, to: 520 },
        { axis: 'y', pos: 180, from: 40, to: 640 },
      ],
      { x: 10, y: 20 },
    );

    const guides = stage.querySelectorAll<MockElement>('.dock-snap-guide');
    expect(guides).toHaveLength(2);
    expect(guides[0]?.classList.contains('dock-snap-guide-x')).toBe(true);
    expect(guides[0]?.style.left).toBe('310px');
    expect(guides[0]?.style.top).toBe('40px');
    expect(guides[0]?.style.height).toBe('500px');
    expect(guides[1]?.classList.contains('dock-snap-guide-y')).toBe(true);
    expect(guides[1]?.style.top).toBe('200px');
    expect(guides[1]?.style.width).toBe('600px');

    // Shrinking guide list removes stale guide elements
    overlay.showGuides([{ axis: 'x', pos: 120, from: 0, to: 200 }]);
    expect(stage.querySelectorAll<MockElement>('.dock-snap-guide')).toHaveLength(1);

    // Animations toggle & prefers-reduced-motion support
    overlay.setAnimationsEnabled(false);
    expect(overlay.previewEl.classList.contains('dock-no-anim')).toBe(true);
    overlay.setAnimationsEnabled(true);
    expect(overlay.previewEl.classList.contains('dock-no-anim')).toBe(false);

    const win = window as unknown as Record<string, unknown>;
    win.matchMedia = vi.fn(() => ({ matches: true }));
    expect(prefersReducedMotion()).toBe(true);
    overlay.setAnimationsEnabled(true);
    expect(overlay.previewEl.classList.contains('dock-no-anim')).toBe(true);

    // clear() hides preview and removes guides
    overlay.clear();
    expect(overlay.previewEl.hidden).toBe(true);
    expect(overlay.previewEl.dataset.snapKind).toBeUndefined();
    expect(stage.querySelectorAll<MockElement>('.dock-snap-guide')).toHaveLength(0);

    // destroy() removes owned previewEl; external previewEl is preserved when passed explicitly
    overlay.destroy();
    expect(stage.querySelector<MockElement>('.dock-snap-preview')).toBeNull();

    const extPreview = doc.createElement('div');
    extPreview.className = 'dock-snap-preview';
    stage.appendChild(extPreview);
    const extOverlay = createSnapOverlay(
      asHtml(stage),
      doc as unknown as Pick<Document, 'createElement'>,
      asHtml(extPreview),
    );
    extOverlay.showSnap({
      kind: 'quarter-tl',
      previewRect: { x: 0, y: 0, w: 400, h: 300 },
      label: 'Top-Left Quarter',
    });
    expect(asHtml(extPreview).hidden).toBe(false);
    extOverlay.destroy();
    expect(extPreview.parentElement).toBe(stage);
    expect(extPreview.querySelector<MockElement>('.dock-snap-badge')).toBeNull();
  });

  it('2. applyActivePanelHighlight, computeMaximizedRect, and createBspSplitterElement drag clamping work cleanly', () => {
    const doc = getMockDoc();
    const elA = doc.createElement('div');
    const elB = doc.createElement('div');
    const panels = [
      { id: 'panel-a', el: asHtml(elA) },
      { id: 'panel-b', el: asHtml(elB) },
    ];

    applyActivePanelHighlight(panels, 'panel-b');
    expect(elA.classList.contains('dock-active')).toBe(false);
    expect(elB.classList.contains('dock-active')).toBe(true);
    expect(elB.dataset.dockActive).toBe('1');

    applyActivePanelHighlight(panels, null);
    expect(elB.classList.contains('dock-active')).toBe(false);
    expect(elB.dataset.dockActive).toBeUndefined();

    expect(computeMaximizedRect({ x: 10, y: 20, w: 1000, h: 700 }, { outerGap: 6 })).toEqual({
      x: 16,
      y: 26,
      w: 988,
      h: 688,
    });

    // Horizontal split ('h') -> vertical divider bar, ratio dragged across 400px container
    const splitBox = doc.createElement('div');
    splitBox.clientWidth = 400;
    splitBox.clientHeight = 300;
    splitBox.getBoundingClientRect = () => ({
      width: 400,
      height: 300,
      left: 0,
      top: 0,
      right: 400,
      bottom: 300,
    });

    const mockWin = new MockElement('WINDOW');
    let ratio = 0.5;
    const splitterH = createBspSplitterElement(
      doc as unknown as Pick<Document, 'createElement'>,
      'split-root',
      'h',
      asHtml(splitBox),
      () => ratio,
      (next) => {
        ratio = next;
      },
      mockWin as unknown as Pick<Window, 'addEventListener' | 'removeEventListener'>,
    ) as unknown as MockElement;

    expect(splitterH.classList.contains('dock-split-v')).toBe(true);
    expect(splitterH.dataset.bspSplitId).toBe('split-root');
    expect(splitterH.dataset.bspDir).toBe('h');

    splitterH.dispatchEvent({ type: 'pointerdown', clientX: 200, clientY: 100, pointerId: 1 });
    mockWin.dispatchEvent({ type: 'pointermove', clientX: 280, clientY: 100 });
    expect(ratio).toBeCloseTo(0.7, 3);

    // Clamps to [BSP_RATIO_MIN, BSP_RATIO_MAX] on extreme drags
    mockWin.dispatchEvent({ type: 'pointermove', clientX: -900, clientY: 100 });
    expect(ratio).toBe(BSP_RATIO_MIN);
    mockWin.dispatchEvent({ type: 'pointermove', clientX: 2000, clientY: 100 });
    expect(ratio).toBe(BSP_RATIO_MAX);

    mockWin.dispatchEvent({ type: 'pointerup', clientX: 2000, clientY: 100, pointerId: 1 });
    const settled = ratio;
    mockWin.dispatchEvent({ type: 'pointermove', clientX: 220, clientY: 100 });
    expect(ratio).toBe(settled);

    // Vertical split ('v') -> horizontal divider bar
    let vRatio = 0.4;
    const splitterV = createBspSplitterElement(
      doc as unknown as Pick<Document, 'createElement'>,
      'split-vert',
      'v',
      asHtml(splitBox),
      () => vRatio,
      (next) => {
        vRatio = next;
      },
      mockWin as unknown as Pick<Window, 'addEventListener' | 'removeEventListener'>,
    ) as unknown as MockElement;
    expect(splitterV.classList.contains('dock-split-h')).toBe(true);
    splitterV.dispatchEvent({ type: 'pointerdown', clientX: 50, clientY: 100 });
    splitterV.dispatchEvent({ type: 'pointermove', clientX: 50, clientY: 160 });
    expect(vRatio).toBeCloseTo(0.6, 3);
    splitterV.dispatchEvent({ type: 'pointerup', clientX: 50, clientY: 160 });
  });

  it('3. attachTilingKeybinds dispatches all directional/mode/resize shortcuts, honors custom bindings, and never intercepts Alt+H', () => {
    expect(Object.values(DEFAULT_WM_KEYBINDS)).not.toContain('Alt+H');
    expect(
      formatKeyEventCombo({
        key: '{',
        code: 'BracketLeft',
        ctrlKey: false,
        metaKey: false,
        altKey: true,
        shiftKey: true,
      }),
    ).toBe('Alt+Shift+[');

    const mockWin = new MockElement('WINDOW');
    const doc = getMockDoc();

    const calls: string[] = [];
    const actions: TilingKeybindActions = {
      focusDirection: (dir: CardinalDir) => {
        calls.push(`focus:${dir}`);
        return true;
      },
      swapDirection: (dir: CardinalDir) => {
        calls.push(`swap:${dir}`);
        return true;
      },
      toggleFloatActive: () => {
        calls.push('float');
        return true;
      },
      toggleMonocleActive: () => {
        calls.push('monocle');
        return true;
      },
      toggleSplitDirection: () => {
        calls.push('split');
        return true;
      },
      resizeActiveStep: (delta: number) => {
        calls.push(`resize:${delta > 0 ? '+' : '-'}${Math.abs(delta)}`);
        return true;
      },
      applyPresetByIndex: (idx: number) => {
        calls.push(`preset:${idx}`);
        return true;
      },
    };

    let customBindings: Record<string, string> = {};
    let workspaceActive = true;

    const unsub = attachTilingKeybinds(actions, {
      win: mockWin as unknown as Pick<Window, 'addEventListener' | 'removeEventListener'>,
      doc: doc as unknown as Document,
      isActiveWorkspace: () => workspaceActive,
      getCustomBindings: () => customBindings,
    });

    const fireKey = (
      key: string,
      mods: { alt?: boolean; shift?: boolean; ctrl?: boolean; code?: string; target?: MockElement } = {},
    ): boolean => {
      let prevented = false;
      mockWin.dispatchEvent({
        type: 'keydown',
        key,
        code: mods.code ?? '',
        altKey: Boolean(mods.alt),
        shiftKey: Boolean(mods.shift),
        ctrlKey: Boolean(mods.ctrl),
        metaKey: false,
        target: mods.target ?? doc.body,
        preventDefault: () => {
          prevented = true;
        },
        stopPropagation: () => {},
      });
      return prevented;
    };

    // Directional focus
    expect(fireKey('ArrowLeft', { alt: true })).toBe(true);
    expect(fireKey('ArrowRight', { alt: true })).toBe(true);
    expect(fireKey('ArrowUp', { alt: true })).toBe(true);
    expect(fireKey('ArrowDown', { alt: true })).toBe(true);

    // Directional swap
    expect(fireKey('ArrowLeft', { alt: true, shift: true })).toBe(true);
    expect(fireKey('ArrowRight', { alt: true, shift: true })).toBe(true);
    expect(fireKey('ArrowUp', { alt: true, shift: true })).toBe(true);
    expect(fireKey('ArrowDown', { alt: true, shift: true })).toBe(true);

    // Mode & split toggles + bracket resize
    expect(fireKey('f', { alt: true })).toBe(true);
    expect(fireKey('m', { alt: true })).toBe(true);
    expect(fireKey('v', { alt: true })).toBe(true);
    expect(fireKey('{', { alt: true, shift: true, code: 'BracketLeft' })).toBe(true);
    expect(fireKey('}', { alt: true, shift: true, code: 'BracketRight' })).toBe(true);

    expect(calls).toEqual([
      'focus:left',
      'focus:right',
      'focus:up',
      'focus:down',
      'swap:left',
      'swap:right',
      'swap:up',
      'swap:down',
      'float',
      'monocle',
      'split',
      `resize:-${WM_RESIZE_STEP_DELTA}`,
      `resize:+${WM_RESIZE_STEP_DELTA}`,
    ]);

    // Alt+H MUST NEVER be intercepted (reserved for Blender unhide-all)
    calls.length = 0;
    customBindings = { 'wm:focus-left': 'Alt+H', 'wm:toggle-monocle': 'Ctrl+Alt+Z', 'wm:preset-2': 'Alt+2' };
    expect(fireKey('h', { alt: true })).toBe(false);
    expect(calls).toEqual([]);

    // Custom binding override + preset shortcut
    expect(fireKey('z', { ctrl: true, alt: true })).toBe(true);
    expect(fireKey('2', { alt: true })).toBe(true);
    expect(calls).toEqual(['monocle', 'preset:1']);

    // Inactive workspace guard
    calls.length = 0;
    workspaceActive = false;
    expect(fireKey('f', { alt: true })).toBe(false);
    expect(calls).toEqual([]);
    workspaceActive = true;

    // Unsubscribe stops intercepting keydowns
    unsub();
    expect(fireKey('f', { alt: true })).toBe(false);
    expect(calls).toEqual([]);
  });

  it('4. isEditableOrModalBlocked blocks editable controls and visible modal dialogs cleanly', () => {
    const doc = getMockDoc();
    const docTyped = doc as unknown as Document;

    const inputEl = doc.createElement('input');
    doc.body.appendChild(inputEl);
    expect(isEditableOrModalBlocked(inputEl as unknown as EventTarget, docTyped)).toBe(true);

    const selectEl = doc.createElement('select');
    doc.body.appendChild(selectEl);
    expect(isEditableOrModalBlocked(selectEl as unknown as EventTarget, docTyped)).toBe(true);

    const editableDiv = doc.createElement('div');
    editableDiv.dataset.contenteditable = 'true';
    const nestedSpan = doc.createElement('span');
    editableDiv.appendChild(nestedSpan);
    doc.body.appendChild(editableDiv);
    expect(isEditableOrModalBlocked(nestedSpan as unknown as EventTarget, docTyped)).toBe(true);

    const plainDiv = doc.createElement('div');
    doc.body.appendChild(plainDiv);
    expect(isEditableOrModalBlocked(plainDiv as unknown as EventTarget, docTyped)).toBe(false);

    // Open #prefs-dialog blocks; hidden #prefs-dialog or hidden ancestor #prefs-root unblocks
    const prefsRoot = doc.createElement('div');
    prefsRoot.id = 'prefs-root';
    const prefsDialog = doc.createElement('div');
    prefsDialog.id = 'prefs-dialog';
    asHtml(prefsDialog).hidden = false;
    prefsRoot.appendChild(prefsDialog);
    doc.body.appendChild(prefsRoot);
    expect(isEditableOrModalBlocked(plainDiv as unknown as EventTarget, docTyped)).toBe(true);

    // Closing Preferences hides #prefs-root while leaving #prefs-dialog mounted inside it
    asHtml(prefsRoot).hidden = true;
    expect(isEditableOrModalBlocked(plainDiv as unknown as EventTarget, docTyped)).toBe(false);

    // #mh-starter-modal.st-modal & #st-starter-modal.st-modal block ONLY when .show is present
    const mhStarter = doc.createElement('div');
    mhStarter.id = 'mh-starter-modal';
    mhStarter.className = 'st-modal';
    doc.body.appendChild(mhStarter);
    expect(isEditableOrModalBlocked(plainDiv as unknown as EventTarget, docTyped)).toBe(false);
    mhStarter.classList.add('show');
    expect(isEditableOrModalBlocked(plainDiv as unknown as EventTarget, docTyped)).toBe(true);
    mhStarter.classList.remove('show');
    expect(isEditableOrModalBlocked(plainDiv as unknown as EventTarget, docTyped)).toBe(false);

    // #gen-modal blocks only when .on is present
    const genModal = doc.createElement('div');
    genModal.id = 'gen-modal';
    doc.body.appendChild(genModal);
    expect(isEditableOrModalBlocked(plainDiv as unknown as EventTarget, docTyped)).toBe(false);
    genModal.classList.add('on');
    expect(isEditableOrModalBlocked(plainDiv as unknown as EventTarget, docTyped)).toBe(true);
  });
});
