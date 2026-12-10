// Writes a mode line's values as separate items; CSS draws a thin divider between them (`.ml-item + .ml-item`).

/** Replaces the line's content with one span per item. The tooltip lists the items one per line. */
export function setModeLineItems(line: HTMLElement, items: readonly string[]): void {
  const doc = line.ownerDocument ?? document;
  line.textContent = '';
  for (const text of items) {
    const span = doc.createElement('span');
    span.className = 'ml-item';
    span.textContent = text;
    line.appendChild(span);
  }
  line.title = items.join('\n');
  // Screen readers and copy get the values apart; the divider is drawn only by CSS.
  line.setAttribute('aria-label', items.join(', '));
}
