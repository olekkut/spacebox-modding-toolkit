let seq = 0;

/**
 * Ties each `label.dcc-prop-label` caption to the input, select or textarea in the same property row, so clicking
 * the caption focuses the field and screen readers announce the caption as its name. Gives the control an id when it
 * has none. Rows without a control (read-only values) are left alone. Safe to call after every render.
 */
export function linkPropLabels(root: ParentNode): void {
  root.querySelectorAll<HTMLLabelElement>('label.dcc-prop-label').forEach((label) => {
    if (label.htmlFor || label.getAttribute?.('for')) return;
    const row = label.parentElement;
    const control = Array.from(row?.querySelectorAll<HTMLElement>('input, select, textarea') ?? []).find(
      (el) => (el.getAttribute?.('type') ?? '').toLowerCase() !== 'hidden',
    );
    if (!control || control === label || label.contains?.(control)) return;
    if (!control.id) control.id = `prop-field-${++seq}`;
    label.htmlFor = control.id;
  });
}
