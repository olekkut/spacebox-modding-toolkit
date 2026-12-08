import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { installMockDom } from './helpers/mock-dom';
import { focusFirst, rememberFocus } from '../src/ui/components/dialog-focus';

describe('dialog focus helpers', () => {
  let cleanup: () => void;
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  const focusable = (tag: string) => {
    const doc = (globalThis as any).document;
    const el = doc.createElement(tag);
    el.focus = () => { doc.activeElement = el; };
    return el;
  };

  it('focuses the first enabled match, trying selectors in order', () => {
    const doc = (globalThis as any).document;
    const root = doc.createElement('div');
    const off = focusable('button');
    off.className = 'on';
    off.disabled = true;
    const first = focusable('button');
    root.appendChild(off);
    root.appendChild(first);
    expect(focusFirst(root, 'button.on', 'button')).toBe(first);
    expect(doc.activeElement).toBe(first);
    expect(focusFirst(root, 'input')).toBeNull();
  });

  it('hands focus back to the element that had it', () => {
    const doc = (globalThis as any).document;
    const opener = focusable('button');
    doc.body.appendChild(opener);
    opener.focus();
    const restore = rememberFocus();
    const inside = focusable('input');
    inside.focus();
    expect(doc.activeElement).toBe(inside);
    restore();
    expect(doc.activeElement).toBe(opener);
  });
});
