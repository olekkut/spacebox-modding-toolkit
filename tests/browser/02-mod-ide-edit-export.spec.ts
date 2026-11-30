import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { test, expect } from './fixtures';

test('Journey 2: Mod IDE open, metadata & item edit, entity undo/redo, and .zip pack export', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await expect(page.locator('#ctx-mod-name')).toContainText('MechWorks');
  await expect(page.locator('#ov-dirty-badge')).toContainText('Saved');

  // Edit ModName in Overview
  const modNameInput = page.locator('#ov-mod-name');
  await modNameInput.fill('Carbon Test Extension');
  await modNameInput.blur();
  await expect(page.locator('#ov-dirty-badge')).toContainText('Unsaved');
  await expect(page.locator('#ctx-mod-name')).toHaveText('Carbon Test Extension');

  // Navigate to Items, create a new item, edit Name, and verify Undo / Redo
  await page.locator('#ws-mod #mh-nav button[data-sec="items"]').click();
  await expect(page.locator('#mh-sec-items')).toBeVisible();

  await page.locator('#rb-new').click();
  const itemNameInput = page.locator('#it-name-in');
  await expect(itemNameInput).toBeVisible();
  await itemNameInput.fill('Carbon Plasma Torch');
  await itemNameInput.blur();
  await expect(itemNameInput).toHaveValue('Carbon Plasma Torch');

  await page.locator('#hdr-quick-undo').click();
  await expect(itemNameInput).not.toHaveValue('Carbon Plasma Torch');

  await page.locator('#hdr-quick-redo').click();
  await expect(itemNameInput).toHaveValue('Carbon Plasma Torch');

  // Export Mod (.zip) via Package & Sync ribbon tab and inspect archive contents
  await page.locator('.rb-tabs button[data-rb-tab="Package & Sync"]').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#rb-zip').click(),
  ]);

  const dlPath = await download.path();
  expect(dlPath).toBeTruthy();
  const zipBytes = new Uint8Array(readFileSync(dlPath!));
  const archive = unzipSync(zipBytes);
  const paths = Object.keys(archive);

  const cfgPath = paths.find((p) => p.endsWith('config.json'));
  expect(cfgPath).toBeDefined();
  const cfgJson = JSON.parse(new TextDecoder().decode(archive[cfgPath!]!)) as { ModName?: string };
  expect(cfgJson.ModName).toBe('Carbon Test Extension');

  const itemJsonPaths = paths.filter((p) => p.includes('Items/') && p.endsWith('.json') && !p.endsWith('order.json'));
  expect(itemJsonPaths.length).toBeGreaterThan(0);
});
