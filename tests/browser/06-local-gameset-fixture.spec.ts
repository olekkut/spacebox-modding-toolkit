import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { local } from '../local-paths';
import { test, expect } from './fixtures';

function listGameSetFiles(gsRoot: string, installRoot: string): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const entry of readdirSync(join(gsRoot, rel))) {
      const nextRel = rel ? `${rel}/${entry}` : entry;
      if (statSync(join(gsRoot, nextRel)).isDirectory()) walk(nextRel);
      else out.push(nextRel);
    }
  };
  walk('');
  for (const sub of ['Resources/Models/Mobs', 'Resources/Textures/Mobs', 'Resources/Editor']) {
    const dir = join(installRoot, sub);
    if (!existsSync(dir)) continue;
    try {
      for (const n of readdirSync(dir)) out.push(`${sub}/${n}`);
    } catch {
      /* optional install subfolder */
    }
  }
  return out;
}

function safeReadUnder(baseDir: string, relPath: string): Buffer | null {
  const resolvedBase = resolve(baseDir);
  const resolvedTarget = resolve(resolvedBase, relPath);
  const rel = relative(resolvedBase, resolvedTarget);
  if (rel.startsWith('..') || !existsSync(resolvedTarget) || statSync(resolvedTarget).isDirectory()) {
    return null;
  }
  return readFileSync(resolvedTarget);
}

test('Journey 6: Env-gated local GameSet load via /__dev route with zero remote requests', async ({ page }) => {
  test.skip(!local.gameSet, 'SPACEBOX_GAMESET not set');

  const gsRoot = local.gameSet!;
  const installRoot = resolve(gsRoot, '..', '..', '..');
  const cachedList = listGameSetFiles(gsRoot, installRoot);

  // Override default /__dev/info stub to serve local.gameSet hermetically via page.route
  await page.unroute('**/__dev/info');
  await page.route('**/__dev/**', async (route) => {
    const reqUrl = new URL(route.request().url());
    const subPath = reqUrl.pathname.replace(/^.*\/__dev/, '');
    if (subPath === '/info') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ gameset: true, model: null }),
      });
      return;
    }
    if (subPath === '/list') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(cachedList),
      });
      return;
    }
    if (subPath === '/file') {
      const p = (reqUrl.searchParams.get('p') ?? '').replace(/\\/g, '/');
      const buf = p.startsWith('Resources/')
        ? safeReadUnder(installRoot, p)
        : safeReadUnder(gsRoot, p);
      if (!buf) {
        await route.fulfill({ status: 404, body: '' });
        return;
      }
      const contentType = /\.png$/i.test(p)
        ? 'image/png'
        : /\.json$/i.test(p)
          ? 'application/json'
          : 'application/octet-stream';
      await route.fulfill({ status: 200, contentType, body: buf });
      return;
    }
    await route.fulfill({ status: 404, body: '' });
  });

  await page.goto('/');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await expect(page.locator('#status')).toContainText('GameSet "', { timeout: 30_000 });
  await expect(page.locator('#status')).toContainText('loaded:', { timeout: 30_000 });

  const blockMetric = Number((await page.locator('#ov-metric-blocks').textContent()) ?? '0');
  expect(blockMetric).toBeGreaterThan(0);

  await page.locator('#ws-mod #mh-nav button[data-sec="blocks"]').click();
  await expect(page.locator('#mh-sec-blocks .blk-row-item').first()).toBeVisible();

  await page.locator('#ws-mod #mh-nav button[data-sec="items"]').click();
  await expect(page.locator('#mh-sec-items .it-list-card').first()).toBeVisible();
});
