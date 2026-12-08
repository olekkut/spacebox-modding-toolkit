// Centralized 3D Design Studio keymap presets (Default | Blender), strict input focus guard,
// and modal transform state machine (Grab / Rotate / Scale + axis/planar locks + confirm/cancel).
// Pure TypeScript (no Three.js imports; safe localStorage access).

import {
  BUILTIN_SHORTCUT_CATALOG,
  loadKeybindingOverrides,
  normalizeShortcutCombo,
  resolveEffectiveKeybindings,
  type KeybindingOverrideMap,
} from '../core/preferences';

export type StudioKeymapPreset = 'default' | 'blender';
export type ModalTransformMode = 'idle' | 'grab' | 'rotate' | 'scale';
export type SingleAxis = 'x' | 'y' | 'z';
export type AxisConstraint = null | 'x' | 'y' | 'z' | 'yz' | 'xz' | 'xy';
export type BlenderCameraView = 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom';

export const STUDIO_KEYMAP_STORAGE_KEY = 'sbx.studio.keymap.v1';

const keymapListeners = new Set<(preset: StudioKeymapPreset) => void>();

export function loadStudioKeymap(): StudioKeymapPreset {
  try {
    if (typeof localStorage === 'undefined') return 'default';
    return localStorage.getItem(STUDIO_KEYMAP_STORAGE_KEY) === 'blender' ? 'blender' : 'default';
  } catch {
    return 'default';
  }
}

export function saveStudioKeymap(preset: StudioKeymapPreset): void {
  const clean: StudioKeymapPreset = preset === 'blender' ? 'blender' : 'default';
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STUDIO_KEYMAP_STORAGE_KEY, clean);
  } catch {
    /* ignore storage errors */
  }
  for (const fn of keymapListeners) fn(clean);
}

export function onStudioKeymapChange(fn: (preset: StudioKeymapPreset) => void): () => void {
  keymapListeners.add(fn);
  return () => keymapListeners.delete(fn);
}

/**
 * Strict focus guard: returns true when focus is inside any text/form input or contenteditable surface
 * so single-key studio shortcuts never hijack typing.
 */
export function isEditableTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
    closest?: (sel: string) => unknown;
  };
  const tag = (el.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  if (el.getAttribute?.('contenteditable') !== null && el.getAttribute?.('contenteditable') !== undefined) {
    const val = (el.getAttribute('contenteditable') ?? '').toLowerCase();
    if (val === '' || val === 'true' || val === 'plaintext-only') return true;
  }
  if (typeof el.closest === 'function') {
    if (el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return true;
  }
  return false;
}

export type StudioKeyAction =
  | { kind: 'start-modal'; mode: 'grab' | 'rotate' | 'scale' }
  | { kind: 'modal-axis'; axis: SingleAxis; planar: boolean }
  | { kind: 'modal-confirm' }
  | { kind: 'modal-cancel' }
  | { kind: 'duplicate' }
  | { kind: 'delete' }
  | { kind: 'hide-selected' }
  | { kind: 'unhide-all' }
  | { kind: 'camera-view'; view: BlenderCameraView }
  | { kind: 'frame-selected' };

export interface KeyEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  target?: EventTarget | null;
}

export function resolveStudioKeybinding(
  actionId: string,
  overrides?: KeybindingOverrideMap,
): string {
  const effective = resolveEffectiveKeybindings(
    BUILTIN_SHORTCUT_CATALOG,
    overrides ?? loadKeybindingOverrides(),
  );
  return effective[actionId] ?? '';
}

/**
 * Resolves a keydown event into a structured Blender studio action.
 * Always returns `null` when `preset === 'default'` or focus is inside an editable element.
 */
export function resolveStudioKeyAction(
  e: KeyEventLike,
  preset: StudioKeymapPreset,
  modalActive: boolean,
  overrides?: KeybindingOverrideMap,
): StudioKeyAction | null {
  if (preset !== 'blender') return null;
  if (isEditableTarget(e.target)) return null;

  const key = e.key || '';
  const lower = key.toLowerCase();
  const code = e.code || '';
  const ctrl = !!e.ctrlKey || !!e.metaKey;
  const alt = !!e.altKey;
  const shift = !!e.shiftKey;

  if (modalActive) {
    if (key === 'Escape') return { kind: 'modal-cancel' };
    if (key === 'Enter' || code === 'NumpadEnter') return { kind: 'modal-confirm' };
    if (!ctrl && !alt && (lower === 'x' || lower === 'y' || lower === 'z')) {
      return { kind: 'modal-axis', axis: lower as SingleAxis, planar: shift };
    }
    return null;
  }

  // Check customizable user keybinding overrides first
  const ov = overrides ?? loadKeybindingOverrides();
  if (Object.keys(ov).length > 0) {
    const pressed = normalizeShortcutCombo({
      key,
      code,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
    });
    if (pressed) {
      const eff = resolveEffectiveKeybindings(BUILTIN_SHORTCUT_CATALOG, ov);
      if (pressed === eff['studio:grab']) return { kind: 'start-modal', mode: 'grab' };
      if (pressed === eff['studio:rotate']) return { kind: 'start-modal', mode: 'rotate' };
      if (pressed === eff['studio:scale']) return { kind: 'start-modal', mode: 'scale' };
      if (pressed === eff['studio:duplicate']) return { kind: 'duplicate' };
      if (pressed === eff['studio:delete']) return { kind: 'delete' };
      if (pressed === eff['studio:unhide-all']) return { kind: 'unhide-all' };
      if (pressed === eff['studio:hide-selected']) return { kind: 'hide-selected' };
      if (pressed === eff['studio:frame-selected']) return { kind: 'frame-selected' };
    }
  }

  // Numpad / view navigation (supports both real Numpad codes and NumpadDecimal / '.')
  if (!alt && !shift) {
    if (code === 'Numpad1') return { kind: 'camera-view', view: ctrl ? 'back' : 'front' };
    if (code === 'Numpad3') return { kind: 'camera-view', view: ctrl ? 'left' : 'right' };
    if (code === 'Numpad7') return { kind: 'camera-view', view: ctrl ? 'bottom' : 'top' };
    if ((code === 'NumpadDecimal' || key === '.') && !ctrl) return { kind: 'frame-selected' };
  }

  // Editing shortcuts
  if (shift && !ctrl && !alt && lower === 'd') return { kind: 'duplicate' };
  if (!ctrl && !alt && !shift && (lower === 'x' || key === 'Delete')) return { kind: 'delete' };
  if (alt && !ctrl && !shift && lower === 'h') return { kind: 'unhide-all' };
  if (!ctrl && !alt && !shift && lower === 'h') return { kind: 'hide-selected' };

  // Modal transforms
  if (!ctrl && !alt && !shift) {
    if (lower === 'g') return { kind: 'start-modal', mode: 'grab' };
    if (lower === 'r') return { kind: 'start-modal', mode: 'rotate' };
    if (lower === 's') return { kind: 'start-modal', mode: 'scale' };
  }

  return null;
}

// ---------- Blender Modal Transform State Machine ----------

export interface ElementTransformSnapshot {
  elementId: string;
  /** Original deep-cloned element payload for lossless rollback on cancel. */
  originalElement: unknown;
  /** Center position in Studio pixel units (16 px = 1 Spacebox block). */
  position: [number, number, number];
  /** Box/cylinder dimensions in Studio pixel units. */
  size: [number, number, number];
  /** Euler rotation in degrees [rx, ry, rz]. */
  rotation: [number, number, number];
}

export interface ModalTransformDelta {
  /** Translation offset [dx, dy, dz] in Studio pixel units (active in 'grab'). */
  translate: [number, number, number];
  /** Rotation delta [drx, dry, drz] in degrees (active in 'rotate'). */
  rotateDeg: [number, number, number];
  /** Multiplicative scale factors [sx, sy, sz] (active in 'scale'). */
  scale: [number, number, number];
}

function identityDelta(): ModalTransformDelta {
  return { translate: [0, 0, 0], rotateDeg: [0, 0, 0], scale: [1, 1, 1] };
}

function planarConstraintFor(axis: SingleAxis): 'yz' | 'xz' | 'xy' {
  return axis === 'x' ? 'yz' : axis === 'y' ? 'xz' : 'xy';
}

export class BlenderModalTransform {
  mode: ModalTransformMode = 'idle';
  axisLock: AxisConstraint = null;
  snapshot: ElementTransformSnapshot | null = null;
  originPointer: { x: number; y: number } = { x: 0, y: 0 };
  lastPointer: { x: number; y: number } = { x: 0, y: 0 };
  delta: ModalTransformDelta = identityDelta();

  get active(): boolean {
    return this.mode !== 'idle' && this.snapshot !== null;
  }

  start(
    mode: 'grab' | 'rotate' | 'scale',
    snapshot: ElementTransformSnapshot,
    pointer: { x: number; y: number },
  ): void {
    this.mode = mode;
    this.axisLock = null;
    this.snapshot = snapshot;
    this.originPointer = { ...pointer };
    this.lastPointer = { ...pointer };
    this.delta = identityDelta();
  }

  /**
   * Sets or toggles an axis constraint (`X/Y/Z` single axis, `Shift+X/Y/Z` planar lock).
   * Pressing the same constraint twice releases the lock back to free transform.
   */
  toggleAxis(axis: SingleAxis, planar: boolean): AxisConstraint {
    if (!this.active) return null;
    const next: AxisConstraint = planar ? planarConstraintFor(axis) : axis;
    this.axisLock = this.axisLock === next ? null : next;
    this.recomputeDelta(false);
    return this.axisLock;
  }

  /** Updates pointer coordinates and recomputes constrained transform delta. */
  updatePointer(pointer: { x: number; y: number }, shiftPrecision = false): ModalTransformDelta {
    this.lastPointer = { ...pointer };
    this.recomputeDelta(shiftPrecision);
    return this.delta;
  }

  private recomputeDelta(shiftPrecision: boolean): void {
    if (!this.active) {
      this.delta = identityDelta();
      return;
    }
    const dxPx = this.lastPointer.x - this.originPointer.x;
    const dyPx = this.lastPointer.y - this.originPointer.y;
    const sens = shiftPrecision ? 0.25 : 1;
    const lock = this.axisLock;

    if (this.mode === 'grab') {
      // 16 screen pixels ~ 1 studio pixel unit
      const ux = (dxPx / 16) * sens;
      const uy = (-dyPx / 16) * sens;
      let tx = 0, ty = 0, tz = 0;
      if (lock === 'x') tx = ux;
      else if (lock === 'y') ty = uy;
      else if (lock === 'z') tz = ux;
      else if (lock === 'yz') { ty = uy; tz = ux; }
      else if (lock === 'xz') { tx = ux; tz = -uy; }
      else if (lock === 'xy' || lock === null) { tx = ux; ty = uy; }
      this.delta = { translate: [tx, ty, tz], rotateDeg: [0, 0, 0], scale: [1, 1, 1] };
    } else if (this.mode === 'rotate') {
      const deg = dxPx * 0.6 * sens;
      let rx = 0, ry = 0, rz = 0;
      if (lock === 'x') rx = deg;
      else if (lock === 'z') rz = deg;
      else ry = deg; // default / 'y' / planar rotates around Y
      this.delta = { translate: [0, 0, 0], rotateDeg: [rx, ry, rz], scale: [1, 1, 1] };
    } else if (this.mode === 'scale') {
      const factor = Math.max(0.05, Math.min(10, 1 + (dxPx / 120) * sens));
      let sx = 1, sy = 1, sz = 1;
      if (lock === 'x') sx = factor;
      else if (lock === 'y') sy = factor;
      else if (lock === 'z') sz = factor;
      else if (lock === 'yz') { sy = factor; sz = factor; }
      else if (lock === 'xz') { sx = factor; sz = factor; }
      else if (lock === 'xy') { sx = factor; sy = factor; }
      else { sx = factor; sy = factor; sz = factor; }
      this.delta = { translate: [0, 0, 0], rotateDeg: [0, 0, 0], scale: [sx, sy, sz] };
    }
  }

  /** Commits the modal transform and resets to idle. Returns commit payload or null. */
  confirm(): { mode: 'grab' | 'rotate' | 'scale'; snapshot: ElementTransformSnapshot; delta: ModalTransformDelta } | null {
    if (!this.active || !this.snapshot || this.mode === 'idle') return null;
    const result = {
      mode: this.mode,
      snapshot: this.snapshot,
      delta: {
        translate: [...this.delta.translate] as [number, number, number],
        rotateDeg: [...this.delta.rotateDeg] as [number, number, number],
        scale: [...this.delta.scale] as [number, number, number],
      },
    };
    this.reset();
    return result;
  }

  /** Cancels the modal transform and returns the original element snapshot for rollback. */
  cancel(): ElementTransformSnapshot | null {
    if (!this.active || !this.snapshot) return null;
    const snap = this.snapshot;
    this.reset();
    return snap;
  }

  reset(): void {
    this.mode = 'idle';
    this.axisLock = null;
    this.snapshot = null;
    this.delta = identityDelta();
  }

  /** Compact CAD HUD string displayed in the 3D viewport while a modal transform is active. */
  formatHud(): string {
    if (!this.active) return '';
    const modeLabel = this.mode.toUpperCase();
    const lockLabel = this.axisLock ? ` [${this.axisLock.toUpperCase()}]` : ' [FREE]';
    let readout = '';
    if (this.mode === 'grab') {
      const [x, y, z] = this.delta.translate;
      readout = `dX:${x >= 0 ? '+' : ''}${x.toFixed(2)}  dY:${y >= 0 ? '+' : ''}${y.toFixed(2)}  dZ:${z >= 0 ? '+' : ''}${z.toFixed(2)}`;
    } else if (this.mode === 'rotate') {
      const [x, y, z] = this.delta.rotateDeg;
      readout = `rX:${x.toFixed(1)}deg  rY:${y.toFixed(1)}deg  rZ:${z.toFixed(1)}deg`;
    } else if (this.mode === 'scale') {
      const [x, y, z] = this.delta.scale;
      readout = `sX:${x.toFixed(2)}x  sY:${y.toFixed(2)}x  sZ:${z.toFixed(2)}x`;
    }
    return `${modeLabel}${lockLabel}  |  ${readout}  |  X/Y/Z or Shift+X/Y/Z: Axis  |  LMB/Enter: Confirm  |  RMB/Esc: Cancel`;
  }
}

/** Dynamic keyboard shortcuts table for the active 3D Studio keymap preset. */
export function studioShortcutsForPreset(preset: StudioKeymapPreset): Array<[string, string]> {
  const common: Array<[string, string]> = [
    ['Ctrl+Z / Ctrl+Y', 'Undo / Redo in active workspace'],
    ['Ctrl+S / Ctrl+O', 'Save / Open GameSet or Mod folder'],
    ['Ctrl+,', 'Open Preferences'],
    ['B / G / E / F', '2D Texture Painter tools (when Default keymap or 2D focus)'],
    ['Drag Axis X/Y/Z', 'Scrub numeric values horizontally (hold Shift for 0.1x precision)'],
  ];
  if (preset === 'blender') {
    return [
      ['G / R / S', 'Blender Modal Grab (Move), Rotate, Scale on selected 3D part'],
      ['X / Y / Z', 'Lock modal transform to single axis (Shift+X/Y/Z for planar lock)'],
      ['LMB / Enter', 'Confirm modal transform (pushes one Undo step)'],
      ['RMB / Esc', 'Cancel modal transform and restore original part'],
      ['Shift+D', 'Duplicate selected 3D part'],
      ['X / Delete', 'Delete selected 3D part'],
      ['H / Alt+H', 'Hide selected part / Unhide all parts'],
      ['MMB / Shift+MMB', 'Orbit camera / Pan camera (Scroll Wheel to zoom)'],
      ['Numpad 1 / 3 / 7', 'Front / Right / Top camera (Ctrl+1/3/7 for opposite view)'],
      ['Numpad . (or .)', 'Frame / focus selected part'],
      ...common,
    ];
  }
  return [
    ['1 - 5', '3D Studio tools (Move, Resize, Rotate, Pivot, Paint 3D)'],
    ['R / Shift+R', 'Rotate block placement / Roll in Ship Builder'],
    ['T', 'Toggle Active / Inactive preview state'],
    ['X', 'Toggle World / Local gizmo axes'],
    ['Delete', 'Delete selected 3D part (Edit mode)'],
    ['Ctrl (hold)', 'Invert grid snap while dragging a 3D part'],
    ['LMB / RMB Drag', 'Orbit / Pan 3D camera (Scroll Wheel to zoom)'],
    ...common,
  ];
}
