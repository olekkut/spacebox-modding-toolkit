import { describe, it, expect, beforeEach } from 'vitest';
import {
  BlenderModalTransform,
  STUDIO_KEYMAP_STORAGE_KEY,
  isEditableTarget,
  loadStudioKeymap,
  onStudioKeymapChange,
  resolveStudioKeyAction,
  saveStudioKeymap,
  studioShortcutsForPreset,
  type ElementTransformSnapshot,
} from '../src/studio/keymap';

function makeSnapshot(): ElementTransformSnapshot {
  return {
    elementId: 'box_1',
    originalElement: {
      id: 'box_1',
      kind: 'box',
      name: 'Hull Plate',
      from: [-0.5, -0.5, -0.5],
      to: [0.5, 0.5, 0.5],
      pivot: [0, 0, 0],
      rotation: [0, 0, 0],
    },
    position: [0, 0, 0],
    size: [16, 16, 16],
    rotation: [0, 0, 0],
  };
}

describe('3D Studio Blender Keymap Preset & Modal Transform State Machine (Phase 2)', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() { return store.size; },
    };
  });

  it('persists keymap preset in localStorage and notifies subscribers', () => {
    expect(loadStudioKeymap()).toBe('default');
    const seen: string[] = [];
    const unsub = onStudioKeymapChange((p) => seen.push(p));

    saveStudioKeymap('blender');
    expect(localStorage.getItem(STUDIO_KEYMAP_STORAGE_KEY)).toBe('blender');
    expect(loadStudioKeymap()).toBe('blender');
    expect(seen).toEqual(['blender']);

    saveStudioKeymap('default');
    expect(loadStudioKeymap()).toBe('default');
    expect(seen).toEqual(['blender', 'default']);
    unsub();
  });

  it('strictly guards editable targets so single-key shortcuts never hijack typing', () => {
    expect(isEditableTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV', getAttribute: (n: string) => (n === 'contenteditable' ? 'true' : null) } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'CANVAS' } as unknown as EventTarget)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);

    // Even in Blender preset, typing 'g' inside an INPUT must return null
    expect(resolveStudioKeyAction({ key: 'g', target: { tagName: 'INPUT' } as unknown as EventTarget }, 'blender', false)).toBeNull();
  });

  it('leaves Default keymap untouched and resolves Blender actions accurately', () => {
    expect(resolveStudioKeyAction({ key: 'g' }, 'default', false)).toBeNull();
    expect(resolveStudioKeyAction({ key: 'r' }, 'default', false)).toBeNull();
    expect(resolveStudioKeyAction({ key: 's' }, 'default', false)).toBeNull();

    expect(resolveStudioKeyAction({ key: 'g' }, 'blender', false)).toEqual({ kind: 'start-modal', mode: 'grab' });
    expect(resolveStudioKeyAction({ key: 'r' }, 'blender', false)).toEqual({ kind: 'start-modal', mode: 'rotate' });
    expect(resolveStudioKeyAction({ key: 's' }, 'blender', false)).toEqual({ kind: 'start-modal', mode: 'scale' });
    expect(resolveStudioKeyAction({ key: 'D', shiftKey: true }, 'blender', false)).toEqual({ kind: 'duplicate' });
    expect(resolveStudioKeyAction({ key: 'x' }, 'blender', false)).toEqual({ kind: 'delete' });
    expect(resolveStudioKeyAction({ key: 'Delete' }, 'blender', false)).toEqual({ kind: 'delete' });
    expect(resolveStudioKeyAction({ key: 'h' }, 'blender', false)).toEqual({ kind: 'hide-selected' });
    expect(resolveStudioKeyAction({ key: 'h', altKey: true }, 'blender', false)).toEqual({ kind: 'unhide-all' });

    // Numpad views and framing
    expect(resolveStudioKeyAction({ key: '1', code: 'Numpad1' }, 'blender', false)).toEqual({ kind: 'camera-view', view: 'front' });
    expect(resolveStudioKeyAction({ key: '1', code: 'Numpad1', ctrlKey: true }, 'blender', false)).toEqual({ kind: 'camera-view', view: 'back' });
    expect(resolveStudioKeyAction({ key: '3', code: 'Numpad3' }, 'blender', false)).toEqual({ kind: 'camera-view', view: 'right' });
    expect(resolveStudioKeyAction({ key: '3', code: 'Numpad3', ctrlKey: true }, 'blender', false)).toEqual({ kind: 'camera-view', view: 'left' });
    expect(resolveStudioKeyAction({ key: '7', code: 'Numpad7' }, 'blender', false)).toEqual({ kind: 'camera-view', view: 'top' });
    expect(resolveStudioKeyAction({ key: '7', code: 'Numpad7', ctrlKey: true }, 'blender', false)).toEqual({ kind: 'camera-view', view: 'bottom' });
    expect(resolveStudioKeyAction({ key: '.', code: 'NumpadDecimal' }, 'blender', false)).toEqual({ kind: 'frame-selected' });

    // Modal active key routing
    expect(resolveStudioKeyAction({ key: 'x' }, 'blender', true)).toEqual({ kind: 'modal-axis', axis: 'x', planar: false });
    expect(resolveStudioKeyAction({ key: 'Z', shiftKey: true }, 'blender', true)).toEqual({ kind: 'modal-axis', axis: 'z', planar: true });
    expect(resolveStudioKeyAction({ key: 'Enter' }, 'blender', true)).toEqual({ kind: 'modal-confirm' });
    expect(resolveStudioKeyAction({ key: 'Escape' }, 'blender', true)).toEqual({ kind: 'modal-cancel' });
  });

  it('runs the BlenderModalTransform state machine: grab/rotate/scale, axis/planar locks, confirm, and cancel rollback', () => {
    const mt = new BlenderModalTransform();
    const snap = makeSnapshot();

    expect(mt.active).toBe(false);
    mt.start('grab', snap, { x: 100, y: 100 });
    expect(mt.active).toBe(true);
    expect(mt.mode).toBe('grab');
    expect(mt.axisLock).toBeNull();

    // Free drag (dx = +32px -> +2 studio px, dy = -16px -> +1 studio px)
    mt.updatePointer({ x: 132, y: 84 });
    expect(mt.delta.translate).toEqual([2, 1, 0]);

    // Single-axis lock X zeroes Y and Z
    expect(mt.toggleAxis('x', false)).toBe('x');
    expect(mt.delta.translate).toEqual([2, 0, 0]);
    expect(mt.formatHud()).toContain('GRAB [X]');

    // Planar lock Shift+X -> YZ plane (zeroes X)
    expect(mt.toggleAxis('x', true)).toBe('yz');
    expect(mt.delta.translate).toEqual([0, 1, 2]);
    expect(mt.formatHud()).toContain('GRAB [YZ]');

    // Pressing same constraint again toggles back to free
    expect(mt.toggleAxis('x', true)).toBeNull();
    expect(mt.delta.translate).toEqual([2, 1, 0]);

    // Confirm returns delta and resets to idle
    const committed = mt.confirm();
    expect(committed).not.toBeNull();
    expect(committed!.mode).toBe('grab');
    expect(committed!.delta.translate).toEqual([2, 1, 0]);
    expect(mt.active).toBe(false);
    expect(mt.mode).toBe('idle');

    // Rotate + Cancel returns original snapshot for lossless rollback
    mt.start('rotate', snap, { x: 50, y: 50 });
    mt.toggleAxis('z', false);
    mt.updatePointer({ x: 150, y: 50 });
    expect(mt.delta.rotateDeg[2]).toBeCloseTo(60, 5);
    const rolledBack = mt.cancel();
    expect(rolledBack).toEqual(snap);
    expect(mt.active).toBe(false);

    // Scale with single axis lock Y only scales Y
    mt.start('scale', snap, { x: 0, y: 0 });
    mt.toggleAxis('y', false);
    mt.updatePointer({ x: 120, y: 0 });
    expect(mt.delta.scale).toEqual([1, 2, 1]);
    mt.cancel();
  });

  it('builds dynamic keyboard shortcuts tables matching the active preset', () => {
    const defList = studioShortcutsForPreset('default');
    const blList = studioShortcutsForPreset('blender');
    expect(defList.some(([k]) => k.includes('1 - 5'))).toBe(true);
    expect(blList.some(([k]) => k.includes('G / R / S'))).toBe(true);
    expect(blList.some(([k]) => k.includes('MMB'))).toBe(true);
  });
});
