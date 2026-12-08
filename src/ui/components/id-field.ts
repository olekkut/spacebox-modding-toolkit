/**
 * Marks an id field whose typed value was refused (empty, or taken by another entry) and says why in its tooltip,
 * or clears the mark. The value stays as typed so the user can finish it; `resetIdField` puts the real id back.
 */
export function markIdField(input: HTMLInputElement, problem: string | null): void {
  if (problem) {
    input.setAttribute('aria-invalid', 'true');
    input.title = problem;
    input.style.outline = '1px solid #e5534b';
  } else {
    input.removeAttribute('aria-invalid');
    input.title = '';
    input.style.outline = '';
  }
}

/** On leaving the field, a refused value goes back to the id in use. */
export function resetIdField(input: HTMLInputElement, current: () => string): void {
  input.addEventListener('change', () => {
    if (input.value.trim() !== current()) input.value = current();
    markIdField(input, null);
  });
}

/** Why a block id cannot be used, or null when it can. */
export function blockIdProblem(id: string, takenByOther: boolean): string | null {
  if (!id) return 'A block needs an id';
  if (takenByOther) return `Another block already uses the id "${id}"`;
  return null;
}
