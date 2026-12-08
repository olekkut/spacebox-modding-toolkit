/** Marks a toggle or segment button on or off both visually (`.on`) and for screen readers (`aria-pressed`). */
export function setPressed(el: Element, on: boolean): void {
  el.classList.toggle('on', on);
  el.setAttribute('aria-pressed', String(on));
}
