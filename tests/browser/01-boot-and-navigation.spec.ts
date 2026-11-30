import { test, expect } from './fixtures';

const MOD_SECTIONS = [
  'overview',
  'player',
  'blocks',
  'items',
  'projectiles',
  'recipes',
  'disassembly',
  'loot',
  'mobs',
  'generation',
  'tutorials',
  'sounds',
  'atlases',
  'files',
  'pack',
] as const;

test('Journey 1: Clean boot, WebGL2 SwiftShader context, Start Hub, and all 15 Mod IDE sections', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await expect(page.locator('#ws-mod')).toHaveClass(/\bon\b/);
  await expect(page.locator('#error')).toHaveText('');

  const hasWebGl2 = await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2')));
  expect(hasWebGl2).toBe(true);

  // Start Hub (Backstage) open & Escape dismiss
  await page.locator('#btn-home-backstage').click();
  await expect(page.locator('#backstage')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#backstage')).toBeHidden();

  // Navigate across all 15 Mod IDE sections with zero runtime/WebGL errors
  for (const sec of MOD_SECTIONS) {
    await page.locator(`#ws-mod #mh-nav button[data-sec="${sec}"]`).click();
    await expect(page.locator(`#mh-sec-${sec}`)).toBeVisible();
  }
});
