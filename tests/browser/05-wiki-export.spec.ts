import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { test, expect } from './fixtures';

test('Journey 5: MediaWiki single-block modal preview and All-in-One Wiki Pack (.zip) export', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#boot-splash')).toHaveCount(0);

  // Navigate to Blocks and open the MediaWiki export modal via Ribbon
  await page.locator('#ws-mod #mh-nav button[data-sec="blocks"]').click();
  await expect(page.locator('#mh-sec-blocks')).toBeVisible();

  await page.locator('#rb-wiki').click();
  const modal = page.locator('#app-wiki-modal');
  await expect(modal).toBeVisible();
  await expect(page.locator('#app-wiki-code')).toContainText('{{');

  // Switch to Template XML tab and back, then close modal
  await page.locator('#app-wiki-tab-template').click();
  await expect(page.locator('#app-wiki-code')).toContainText('<infobox');
  await page.locator('#app-wiki-close').click();
  await expect(modal).toHaveCount(0);

  // Export full Wiki Pack (.zip) from Package & Sync ribbon tab
  await page.locator('.rb-tabs button[data-rb-tab="Package & Sync"]').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#rb-wikipack').click(),
  ]);

  const zipPath = await download.path();
  expect(zipPath).toBeTruthy();
  const files = unzipSync(new Uint8Array(readFileSync(zipPath!)));
  const names = Object.keys(files);

  expect(names).toContain('index/Blocks_index.wikitext');
  expect(names).toContain('templates/Template_BlockInfobox.wikitext');
  expect(names).toContain('mediawiki_import.xml');
  expect(names.some((n) => n.startsWith('blocks/') && n.endsWith('.wikitext'))).toBe(true);
  expect(new TextDecoder().decode(files['mediawiki_import.xml']!)).toContain('<mediawiki');
});
