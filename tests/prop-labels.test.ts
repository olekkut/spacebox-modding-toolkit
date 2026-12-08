import { describe, it, expect, afterEach } from 'vitest';
import { linkPropLabels } from '../src/ui/components/prop-labels';
import { installMockDom } from './helpers/mock-dom';

describe('linkPropLabels', () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => { cleanup?.(); cleanup = null; });

  it('ties each property caption to the field in its row and leaves read-only rows alone', () => {
    cleanup = installMockDom();
    const doc = (globalThis as any).document;
    const root = doc.createElement('div');
    root.innerHTML = `
      <div class="dcc-prop-row"><label class="dcc-prop-label">Hint Text</label><div class="dcc-prop-val"><textarea></textarea></div></div>
      <div class="dcc-prop-row"><label class="dcc-prop-label">Speed</label><div class="dcc-prop-val"><input type="number" id="spd" /></div></div>
      <div class="dcc-prop-row"><label class="dcc-prop-label">Read only</label><div class="dcc-prop-val"><strong>42</strong></div></div>`;
    linkPropLabels(root);
    const [hint, speed, ro] = Array.from(root.querySelectorAll('label.dcc-prop-label')) as HTMLLabelElement[];
    const area = root.querySelector('textarea') as HTMLTextAreaElement;
    expect(area.id).toMatch(/^prop-field-\d+$/);
    expect(hint!.htmlFor).toBe(area.id);
    expect(speed!.htmlFor).toBe('spd');
    expect(ro!.htmlFor || '').toBe('');
    // Idempotent: a second pass keeps the same ids.
    linkPropLabels(root);
    expect(hint!.htmlFor).toBe(area.id);
  });
});
