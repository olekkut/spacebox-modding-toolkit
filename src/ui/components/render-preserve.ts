// Keeps keyboard focus, text selection and scroll positions across a panel's full re-render, so filtering,
// selecting in a list or editing a field never drops the cursor or jumps a list back to the top.

interface Snapshot {
  focusKey: string | null;
  selStart: number | null;
  selEnd: number | null;
  scrolls: Array<[string, number, number]>;
}

function pathOf(root: HTMLElement, el: Element): string {
  const parts: number[] = [];
  let cur: Element | null = el;
  while (cur && cur !== root) {
    const parent: Element | null = cur.parentElement;
    if (!parent) return '';
    parts.push(Array.prototype.indexOf.call(parent.children, cur));
    cur = parent;
  }
  return parts.reverse().join('/');
}

function resolvePath(root: HTMLElement, path: string): HTMLElement | null {
  let cur: Element | undefined = root;
  if (path === '') return root;
  for (const p of path.split('/')) {
    cur = cur?.children[Number(p)];
    if (!cur) return null;
  }
  return cur as HTMLElement;
}

function focusKeyOf(root: HTMLElement, el: HTMLElement): string {
  return el.id ? `#${el.id}` : `path:${pathOf(root, el)}`;
}

export function captureUiState(root: HTMLElement): Snapshot {
  const snap: Snapshot = { focusKey: null, selStart: null, selEnd: null, scrolls: [] };
  try {
    const ae = document.activeElement as HTMLInputElement | null;
    if (ae && ae !== (root as unknown) && root.contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && ae.type !== 'range' && ae.type !== 'checkbox') {
      snap.focusKey = focusKeyOf(root, ae);
      snap.selStart = ae.selectionStart ?? null;
      snap.selEnd = ae.selectionEnd ?? null;
    }
    if (root.scrollTop > 0 || root.scrollLeft > 0) snap.scrolls.push(['', root.scrollTop, root.scrollLeft]);
    root.querySelectorAll('*').forEach((el) => {
      const h = el as HTMLElement;
      if (h.scrollTop > 0 || h.scrollLeft > 0) snap.scrolls.push([pathOf(root, h), h.scrollTop, h.scrollLeft]);
    });
  } catch {
    /* environments without full DOM support simply skip preservation */
  }
  return snap;
}

export function restoreUiState(root: HTMLElement, snap: Snapshot): void {
  try {
    for (const [path, top, left] of snap.scrolls) {
      const el = resolvePath(root, path);
      if (el) { el.scrollTop = top; el.scrollLeft = left; }
    }
    if (snap.focusKey) {
      const el = (snap.focusKey.startsWith('#')
        ? root.querySelector(snap.focusKey)
        : resolvePath(root, snap.focusKey.slice(5))) as HTMLInputElement | null;
      if (el && typeof el.focus === 'function') {
        el.focus({ preventScroll: true });
        if (snap.selStart !== null && snap.selEnd !== null && typeof el.setSelectionRange === 'function') {
          try { el.setSelectionRange(snap.selStart, snap.selEnd); } catch { /* input type without selection */ }
        }
      }
    }
  } catch {
    /* ignore */
  }
}

const PRESERVED_PANELS = new WeakSet<object>();

/** Wraps `panel.render` (including calls the panel makes on itself) so each render keeps focus and scroll, and skips hidden hub sections. */
export function preserveRender(panel: { render?: (...a: never[]) => unknown }, container: HTMLElement): void {
  if (!panel || typeof panel !== 'object' || PRESERVED_PANELS.has(panel)) return;
  const orig = panel.render;
  if (typeof orig !== 'function') return;
  PRESERVED_PANELS.add(panel);
  panel.render = function (this: unknown, ...args: never[]) {
    if (container.dataset?.hubHidden === '1') return undefined;
    const snap = captureUiState(container);
    const out = orig.apply(this ?? panel, args);
    restoreUiState(container, snap);
    return out;
  } as typeof panel.render;
}

/**
 * Triggers a browser file download for an in-memory `Blob` using a temporary object URL,
 * revoking the object URL asynchronously once the download navigation has started.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
