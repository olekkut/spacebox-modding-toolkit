import { test, expect } from './fixtures';

test('Journey 8: Dynamic Core Plugins toggle, Preferences UI density & gaps, keybinding conflict detection & persistence across reload', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('#boot-splash')).toHaveCount(0);

  // Dismiss Start Hub backstage if open on first boot
  const backstage = page.locator('#backstage');
  if (await backstage.isVisible()) {
    await page.keyboard.press('Escape');
    await expect(backstage).toBeHidden();
  }

  // Navigate to Blocks section and verify MediaWiki buttons are present by default
  await page.locator('#ws-mod #mh-nav button[data-sec="blocks"]').click();
  await expect(page.locator('#mh-sec-blocks')).toBeVisible();
  await expect(page.locator('#rb-wiki')).toBeVisible();
  await expect(page.locator('#blk-wiki-btn')).toHaveCount(1);

  // 1. Open Preferences -> Add-ons -> Disable MediaWiki Exporter -> Apply -> Verify Wiki buttons hide
  await page.locator('#hdr-prefs-btn').click();
  await expect(page.locator('#prefs-dialog')).toBeVisible();

  await page.locator('.pf-nav button[data-pf-page="addons"]').click();
  await expect(page.locator('[data-plugin-card="builtin.mediawiki"]')).toBeVisible();
  await page.locator('input[data-pf-check="wikiAddon.enabled"]').uncheck();
  await page.locator('#prefs-dialog button[data-pf="apply"]').click();

  await expect(page.locator('#rb-wiki')).toHaveCount(0);
  await expect(page.locator('#blk-wiki-btn')).toHaveCount(0);

  // Re-enable MediaWiki Exporter -> Apply -> Verify Wiki buttons return immediately
  await page.locator('input[data-pf-check="wikiAddon.enabled"]').check();
  await page.locator('#prefs-dialog button[data-pf="apply"]').click();
  await expect(page.locator('#rb-wiki')).toBeVisible();
  await expect(page.locator('#blk-wiki-btn')).toHaveCount(1);

  // 2. Configure Appearance (Comfortable density + Subtle active window border)
  await page.locator('.pf-nav button[data-pf-page="appearance"]').click();
  await page.locator('button[data-pf-seg="appearance.density"][data-v="comfortable"]').click();
  await page.locator('button[data-pf-seg="appearance.activeBorderStyle"][data-v="subtle"]').click();

  // 3. Configure Layout (Window Manager inner/outer gaps)
  await page.locator('.pf-nav button[data-pf-page="layout"]').click();
  await page.locator('#pf-wm-inner-gap').fill('10');
  await page.locator('#pf-wm-outer-gap').fill('12');

  // 4. Configure Shortcuts: trigger conflict warning (Alt+F), then rebind cleanly to Alt+K
  await page.locator('.pf-nav button[data-pf-page="shortcuts"]').click();
  await page.locator('button[data-pf-rebind="wm:toggle-monocle"]').click();
  await page.keyboard.press('Alt+f');
  await expect(page.locator('#pf-key-conflict-banner')).toBeVisible();
  await expect(page.locator('[data-keybind-conflict="wm:toggle-monocle"]')).toBeVisible();

  await page.locator('button[data-pf-rebind="wm:toggle-monocle"]').click();
  await page.keyboard.press('Alt+k');
  await expect(page.locator('#pf-key-conflict-banner')).toHaveCount(0);
  await expect(page.locator('[data-keybind-kbd="wm:toggle-monocle"]')).toHaveText('Alt+K');

  // Apply & close Preferences via OK
  await page.locator('#prefs-dialog button[data-pf="ok"]').click();
  await expect(page.locator('#prefs-dialog')).toBeHidden();

  await expect(page.locator('html')).toHaveClass(/\bui-density-comfortable\b/);
  await expect(page.locator('html')).toHaveAttribute('data-focus-border', 'subtle');
  const gapsBeforeReload = await page.evaluate(() => ({
    inner: document.documentElement.style.getPropertyValue('--dock-inner-gap'),
    outer: document.documentElement.style.getPropertyValue('--dock-outer-gap'),
  }));
  expect(gapsBeforeReload).toEqual({ inner: '10px', outer: '12px' });

  // 5. Reload page and verify all settings persist cleanly with 0 console/page/WebGL errors
  await page.reload();
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  if (await backstage.isVisible()) {
    await page.keyboard.press('Escape');
    await expect(backstage).toBeHidden();
  }

  await expect(page.locator('html')).toHaveClass(/\bui-density-comfortable\b/);
  await expect(page.locator('html')).toHaveAttribute('data-focus-border', 'subtle');
  const gapsAfterReload = await page.evaluate(() => ({
    inner: document.documentElement.style.getPropertyValue('--dock-inner-gap'),
    outer: document.documentElement.style.getPropertyValue('--dock-outer-gap'),
  }));
  expect(gapsAfterReload).toEqual({ inner: '10px', outer: '12px' });

  await page.locator('#hdr-prefs-btn').click();
  await page.locator('.pf-nav button[data-pf-page="shortcuts"]').click();
  await expect(page.locator('[data-keybind-kbd="wm:toggle-monocle"]')).toHaveText('Alt+K');
  await page.locator('#prefs-dialog .pf-foot button[data-pf="cancel"]').click();
  await expect(page.locator('#prefs-dialog')).toBeHidden();
});
