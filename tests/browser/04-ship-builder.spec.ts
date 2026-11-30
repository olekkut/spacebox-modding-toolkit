import { readFileSync } from 'node:fs';
import { readSbs } from '../../src/core/sbs';
import { test, expect, switchWorkspaceViaRibbon } from './fixtures';

test('Journey 4: Ship Builder demo corvette, Generate 3D modal, Make Air + Undo, and .sbs export', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#boot-splash')).toHaveCount(0);

  await switchWorkspaceViaRibbon(page, 'ships');
  await expect(page.locator('#view canvas')).toBeVisible();

  // Load built-in starter_corvette.sbs demo ship
  await page.locator('#rb-demo').click();
  await expect(page.locator('#status')).toContainText('starter_corvette.sbs');
  await expect(page.locator('#rows .row').first()).toBeVisible();
  expect(await page.locator('#rows .row').count()).toBeGreaterThan(0);

  // Verify Generate 3D modal opens with .on and closes cleanly
  await page.locator('#rb-generate').click();
  await expect(page.locator('#gen-modal')).toHaveClass(/\bon\b/);
  await expect(page.locator('#gen-modal')).toBeVisible();
  await page.locator('#gen-cancel').click();
  await expect(page.locator('#gen-modal')).toBeHidden();

  // Select first source block row, remap to Air, then Undo via Ribbon
  await page.locator('#rows .row').first().click();
  await page.locator('#btn-air').click();
  await expect(page.locator('#btn-undo')).toBeEnabled();
  await page.locator('#rb-sh-undo').click();
  await expect(page.locator('#btn-undo')).toBeDisabled();

  // Export .sbs blueprint, verify completion toast & valid binary .sbs round-trip
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#rb-sbs').click(),
  ]);

  await expect(page.locator('#toast')).toHaveClass(/\bon\b/);
  await expect(page.locator('#toast')).toHaveClass(/\bdone\b/);
  await expect(page.locator('#toast')).toBeVisible();

  const sbsPath = await download.path();
  expect(sbsPath).toBeTruthy();
  const parsed = readSbs(new Uint8Array(readFileSync(sbsPath!)));
  expect(parsed.grid.palette.length).toBeGreaterThan(1);
});
