// The Content-Security-Policy in index.html is the backstop if mod data ever reaches the page unescaped:
// it must stay strict on scripts, and the app must not rely on anything it blocks.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { installMockDom } from './helpers/mock-dom';
import { bindStopClick } from '../src/ui/components/stop-click';
import { REMOTE_GAMESETS_BASE_URL } from '../src/core/remote-gamesets';

const html = readFileSync('index.html', 'utf8');

function cspDirectives(): Map<string, string[]> {
  const m = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
  expect(m, 'CSP meta tag in index.html').toBeTruthy();
  const out = new Map<string, string[]>();
  for (const part of m![1]!.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) out.set(name, values);
  }
  return out;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? sourceFiles(p) : /\.(ts|js)$/.test(n) ? [p] : [];
  });
}

describe('Content-Security-Policy', () => {
  it('comes before any script or stylesheet in <head>', () => {
    const csp = html.indexOf('http-equiv="Content-Security-Policy"');
    expect(csp).toBeGreaterThan(0);
    expect(csp).toBeLessThan(html.indexOf('<style'));
    expect(csp).toBeLessThan(html.indexOf('<script'));
  });

  it('only allows scripts from the site itself', () => {
    const d = cspDirectives();
    expect(d.get('default-src')).toEqual(["'self'"]);
    // Cloudflare Pages adds its Web Analytics beacon to the deployed page; it is the only outside script allowed.
    expect(d.get('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'", 'https://static.cloudflareinsights.com']);
    expect(d.get('object-src')).toEqual(["'none'"]);
    expect(d.get('base-uri')).toEqual(["'self'"]);
    for (const [name, values] of d) {
      expect(values, name).not.toContain('*');
      if (name !== 'style-src') expect(values, name).not.toContain("'unsafe-inline'");
      expect(values, name).not.toContain("'unsafe-eval'");
    }
  });

  it('allows the remote GameSet mirror the app downloads from', () => {
    expect(cspDirectives().get('connect-src')).toContain(new URL(REMOTE_GAMESETS_BASE_URL).origin);
    // Where the Web Analytics beacon sends its reports.
    expect(cspDirectives().get('connect-src')).toContain('https://cloudflareinsights.com');
  });

  it('index.html has no inline scripts', () => {
    for (const tag of html.match(/<script\b[^>]*>/g) ?? []) expect(tag).toMatch(/\ssrc=/);
  });

  it('no markup uses inline event handler attributes', () => {
    const offenders: string[] = [];
    if (/<[^>]+\son[a-z]+\s*=/i.test(html.replace(/<!--[\s\S]*?-->/g, ''))) offenders.push('index.html');
    for (const f of sourceFiles('src')) {
      const lines = readFileSync(f, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/<[a-z][^>]*\son[a-z]+=["'`]/i.test(line)) offenders.push(`${f}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});

describe('bindStopClick', () => {
  it('keeps clicks inside a marked element from reaching the row, once per element', () => {
    const cleanup = installMockDom();
    try {
      const root = document.createElement('div');
      root.innerHTML = '<div class="row"><div data-stop-click><button id="act">x</button></div></div>';
      const row = root.querySelector('.row') as HTMLElement;
      let rowClicks = 0;
      let buttonClicks = 0;
      row.addEventListener('click', () => rowClicks++);
      const btn = root.querySelector('#act') as HTMLElement;
      btn.addEventListener('click', () => buttonClicks++);

      bindStopClick(root);
      bindStopClick(root);
      btn.click();
      expect(buttonClicks).toBe(1);
      expect(rowClicks).toBe(0);

      row.click();
      expect(rowClicks).toBe(1);
    } finally {
      cleanup();
    }
  });
});
