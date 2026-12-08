// Which edge stays put when a size is typed in the inspector.
import { getElementBounds, setElementSize, translateElementBy, type StudioElement } from '../../core/model-studio';

export type SizeAnchor = 'min' | 'center' | 'max';

const KEY = 'sbx.studio.sizeAnchor.v1';

export function loadSizeAnchor(): SizeAnchor {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    return raw === 'min' || raw === 'max' ? raw : 'center';
  } catch {
    return 'center';
  }
}

export function saveSizeAnchor(anchor: SizeAnchor): void {
  try { localStorage.setItem(KEY, anchor); } catch { /* storage unavailable */ }
}

/** Sets one axis of the part's size, keeping its min edge, centre or max edge where it was. */
export function setElementSizeAnchored(el: StudioElement, axis: 0 | 1 | 2, size: number, anchor: SizeAnchor): void {
  const before = getElementBounds(el);
  const next = [...before.size] as [number, number, number];
  next[axis] = size;
  setElementSize(el, next);
  if (anchor === 'center') return;
  const after = getElementBounds(el);
  const shift = anchor === 'min' ? before.min[axis]! - after.min[axis]! : before.max[axis]! - after.max[axis]!;
  if (Math.abs(shift) < 1e-9) return;
  const delta: [number, number, number] = [0, 0, 0];
  delta[axis] = shift;
  translateElementBy(el, delta);
}
