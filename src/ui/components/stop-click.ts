/**
 * Elements marked `data-stop-click` (action buttons inside a clickable row or section header) keep their clicks
 * from reaching the row or header. Replaces inline `onclick` attributes, which the Content-Security-Policy blocks.
 * Call after every render that can produce marked elements; each element is bound once.
 */
export function bindStopClick(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-stop-click]').forEach((el) => {
    if (el.dataset.stopClickBound === '1') return;
    el.dataset.stopClickBound = '1';
    el.addEventListener('click', (e) => e.stopPropagation());
  });
}
