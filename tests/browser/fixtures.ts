import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';

let cachedNucleationWasm: Buffer | null = null;
function getNucleationWasmBytes(): Buffer {
  if (!cachedNucleationWasm) {
    const req = createRequire(import.meta.url);
    cachedNucleationWasm = readFileSync(join(dirname(req.resolve('nucleation')), 'nucleation.wasm'));
  }
  return cachedNucleationWasm;
}

interface HarnessGuards {
  consoleErrors: string[];
  pageErrors: string[];
  blockedRemoteUrls: string[];
}

export const test = base.extend<{ harnessGuards: HarnessGuards }>({
  harnessGuards: [
    async ({ page, context }, use) => {
      const guards: HarnessGuards = {
        consoleErrors: [],
        pageErrors: [],
        blockedRemoteUrls: [],
      };

      await page.addInitScript(() => {
        const w = window as unknown as { __webglLostCount?: number };
        w.__webglLostCount = 0;
        window.addEventListener(
          'webglcontextlost',
          () => {
            w.__webglLostCount = (w.__webglLostCount ?? 0) + 1;
          },
          true,
        );
      });

      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          guards.consoleErrors.push(msg.text());
        }
      });

      page.on('pageerror', (err) => {
        guards.pageErrors.push(err.stack || err.message || String(err));
      });

      // Block live remote GitHub Pages GameSet mirror so browser tests stay 100% hermetic & offline.
      await page.route('https://olekkut.github.io/spacebox-gamesets/**', async (route) => {
        guards.blockedRemoteUrls.push(route.request().url());
        await route.abort('blockedbyclient');
      });

      // When running inside a git worktree (.worktrees/*), Vite's fs.allow blocks /@fs/ parent node_modules WASM fetches.
      await page.route('**/@fs/**/nucleation.wasm*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/wasm',
          body: getNucleationWasmBytes(),
        });
      });

      // Isolate /__dev/info by default so shell SPACEBOX_GAMESET never hijacks Journeys 1-5.
      await page.route('**/__dev/info', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ gameset: false, model: null }),
        });
      });

      await use(guards);

      let webglLostCount = 0;
      if (!page.isClosed()) {
        try {
          webglLostCount = await page.evaluate(() => {
            const w = window as unknown as { __webglLostCount?: number };
            return w.__webglLostCount ?? 0;
          });
        } catch {
          /* page already navigated or closed */
        }

        // Reclaim SwiftShader WebGL contexts deterministically on this 8 GB RAM machine before closing.
        try {
          await page.goto('about:blank');
        } catch {
          /* ignore navigation teardown errors */
        }
        await page.close();
      }
      await context.close();

      expect(guards.consoleErrors, 'Unexpected console.error messages').toEqual([]);
      expect(guards.pageErrors, 'Unexpected uncaught pageerror exceptions').toEqual([]);
      expect(guards.blockedRemoteUrls, 'Unexpected live remote GitHub Pages requests').toEqual([]);
      expect(webglLostCount, 'Unexpected WebGL context loss events').toBe(0);
    },
    { auto: true },
  ],
});

export { expect };

export async function switchWorkspaceViaRibbon(page: Page, target: 'mod' | 'studio' | 'ships'): Promise<void> {
  await page.locator('#ribbon-ws-switcher .rb-ws-tile').click();
  await page.locator(`#ribbon-ws-menu button[data-rb-ws="${target}"]`).click();
  await expect(page.locator(`#ws-${target}`)).toHaveClass(/\bon\b/);
}
