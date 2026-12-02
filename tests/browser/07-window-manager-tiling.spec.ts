// End-to-end Playwright browser spec for Journey 7: Hybrid Tiling & Floating Window Manager
// (focus indicators, keyboard directional focus, float/dock, monocle, input focus guard,
// built-in presets, snap menu, and layout persistence across browser reloads).

import { test, expect, switchWorkspaceViaRibbon } from './fixtures';

test('Journey 7: Hybrid Tiling & Floating Window Manager keyboard ergonomics, input focus guard, presets, snap, and reload persistence', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('#boot-splash')).toHaveCount(0);

  // Switch into 3D Design Studio where multiple dock panels (Blocks, Textures, UV, Outliner, Transform) are mounted
  await switchWorkspaceViaRibbon(page, 'studio');

  const blocksPanel = page.locator('#ws-studio .dock-panel[data-dock-id="st-blocks"]');
  const texturesPanel = page.locator('#ws-studio .dock-panel[data-dock-id="st-textures"]');
  const uvPanel = page.locator('#ws-studio .dock-panel[data-dock-id="st-uv"]');
  const outlinerPanel = page.locator('#ws-studio .dock-panel[data-dock-id="st-outliner"]');
  const transformPanel = page.locator('#ws-studio .dock-panel[data-dock-id="st-transform"]');
  const blockDefPanel = page.locator('#ws-studio .dock-panel[data-dock-id="st-blockdef"]');

  await expect(blocksPanel).toBeVisible();
  await expect(texturesPanel).toBeVisible();
  await expect(uvPanel).toBeVisible();

  // Verify clean rounded corners (border-radius: 8px) and consistent workspace breathing gaps (>= 6px)
  const tiledVisuals = await page.evaluate(() => {
    const blk = document.querySelector<HTMLElement>('#ws-studio .dock-panel[data-dock-id="st-blocks"]');
    const tex = document.querySelector<HTMLElement>('#ws-studio .dock-panel[data-dock-id="st-textures"]');
    const uv = document.querySelector<HTMLElement>('#ws-studio .dock-panel[data-dock-id="st-uv"]');
    const vp = document.querySelector<HTMLElement>('#ws-studio #st-vp-wrap');
    if (!blk || !tex || !uv || !vp) return null;
    const blkStyle = getComputedStyle(blk);
    const vpStyle = getComputedStyle(vp);
    const rBlk = blk.getBoundingClientRect();
    const rTex = tex.getBoundingClientRect();
    const rUv = uv.getBoundingClientRect();
    return {
      panelRadius: blkStyle.borderTopLeftRadius,
      viewportRadius: vpStyle.borderTopLeftRadius,
      verticalGap: Math.round(rTex.top - rBlk.bottom),
      horizontalGap: Math.round(rUv.left - rBlk.right),
    };
  });
  expect(tiledVisuals).not.toBeNull();
  expect(tiledVisuals!.panelRadius).toBe('8px');
  expect(tiledVisuals!.viewportRadius).toBe('8px');
  expect(tiledVisuals!.verticalGap).toBeGreaterThanOrEqual(6);
  expect(tiledVisuals!.horizontalGap).toBeGreaterThanOrEqual(6);

  const blocksTitle = blocksPanel.locator(':scope > .dock-titlebar .dock-title');

  // 1. Click a docked panel header to focus it -> verify `.dock-active` highlight is applied
  await blocksTitle.click();
  await expect(blocksPanel).toHaveClass(/\bdock-active\b/);

  // 2. Press Alt+ArrowDown -> focus moves to the neighboring docked Textures panel; Alt+ArrowUp returns to Blocks
  await page.keyboard.press('Alt+ArrowDown');
  await expect(texturesPanel).toHaveClass(/\bdock-active\b/);
  await expect(blocksPanel).not.toHaveClass(/\bdock-active\b/);

  await page.keyboard.press('Alt+ArrowUp');
  await expect(blocksPanel).toHaveClass(/\bdock-active\b/);
  await expect(texturesPanel).not.toHaveClass(/\bdock-active\b/);

  // 3. Press Alt+F to float the active panel -> `.dock-floating` applied -> verify rounded corners, non-hijacking viewport drag, no default ruler crosshairs, and calm drop indicator
  await page.keyboard.press('Alt+F');
  await expect(blocksPanel).toHaveClass(/\bdock-floating\b/);

  const floatVisuals = await blocksPanel.evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      radius: cs.borderTopLeftRadius,
      borderWidth: cs.borderTopWidth,
      shadow: cs.boxShadow,
    };
  });
  expect(floatVisuals.radius).toBe('8px');
  expect(floatVisuals.borderWidth).toBe('1px');
  expect(floatVisuals.shadow).not.toBe('none');

  // Drag floating window over 3D viewport center AND near top of 3D viewport -> must NOT show orange ruler crosshairs (`showSnapGuides: false`) or hijack top half of viewport
  const vpBox = await page.locator('#ws-studio #st-vp-wrap').boundingBox();
  const barBox = await blocksPanel.locator(':scope > .dock-titlebar').boundingBox();
  const texBarBox = await texturesPanel.locator(':scope > .dock-titlebar').boundingBox();
  expect(vpBox).not.toBeNull();
  expect(barBox).not.toBeNull();
  expect(texBarBox).not.toBeNull();

  await page.mouse.move(barBox!.x + 60, barBox!.y + 12);
  await page.mouse.down();
  await page.mouse.move(vpBox!.x + vpBox!.width * 0.5, vpBox!.y + vpBox!.height * 0.45, { steps: 6 });
  await expect(page.locator('#ws-studio .dock-snap-guide')).toHaveCount(0);
  await expect(page.locator('#ws-studio .dock-snap-preview')).toBeHidden();

  await page.mouse.move(vpBox!.x + vpBox!.width * 0.5, vpBox!.y + 10, { steps: 6 });
  await expect(page.locator('#ws-studio .dock-snap-guide')).toHaveCount(0);
  await expect(page.locator('#ws-studio .dock-snap-preview')).toBeHidden();

  // Approach docked panel header -> verify calm drop indicator triggers on intentional header hover without loud orange banner
  await page.mouse.move(texBarBox!.x + 48, texBarBox!.y + 10, { steps: 6 });
  const snapPreview = page.locator('#ws-studio .dock-snap-preview');
  await expect(snapPreview).toBeVisible();
  await expect(page.locator('#ws-studio .dock-snap-guide')).toHaveCount(0);

  // Approach actual left dock edge -> verify calm studio drop indicator (8px radius, 1px subtle border, discreet pill badge, zero giant orange banner)
  const stageBox = await page.locator('#ws-studio').boundingBox();
  await page.mouse.move(stageBox!.x + 8, stageBox!.y + stageBox!.height * 0.5, { steps: 6 });
  await expect(snapPreview).toBeVisible();
  const dropStyle = await snapPreview.evaluate((el) => {
    const cs = getComputedStyle(el);
    const badge = el.querySelector<HTMLElement>('.dock-snap-badge');
    const badgeRect = badge?.getBoundingClientRect();
    return {
      radius: cs.borderTopLeftRadius,
      borderWidth: cs.borderTopWidth,
      bg: cs.backgroundColor,
      badgeText: badge?.textContent ?? '',
      badgeHeight: badgeRect ? Math.round(badgeRect.height) : 0,
    };
  });
  expect(dropStyle.radius).toBe('8px');
  expect(dropStyle.borderWidth).toBe('1px');
  expect(dropStyle.bg).not.toContain('217, 130, 43');
  expect(dropStyle.badgeText).not.toMatch(/Snap Top Half|Split Tile Top/i);
  expect(dropStyle.badgeHeight).toBeLessThanOrEqual(30);
  // Return to viewport center so window stays floating cleanly, then re-dock via Alt+F
  await page.mouse.move(vpBox!.x + 180, vpBox!.y + 120, { steps: 4 });
  await page.mouse.up();

  await page.keyboard.press('Alt+F');
  await expect(blocksPanel).not.toHaveClass(/\bdock-floating\b/);

  // Detach Studio panels (Texture & UV Editor, Parts Outliner, Transform, Spacebox Block) and verify clean non-overlapping float + smooth re-dock
  await page.locator('#ws-studio button[data-dock-float="st-uv"]:visible').click();
  await page.locator('#ws-studio button[data-dock-float="st-outliner"]:visible').click();
  await page.locator('#ws-studio button[data-dock-float="st-transform"]:visible').click();
  await page.locator('#ws-studio button[data-dock-float="st-blockdef"]:visible').click();
  await expect(uvPanel).toHaveClass(/\bdock-floating\b/);
  await expect(outlinerPanel).toHaveClass(/\bdock-floating\b/);
  await expect(transformPanel).toHaveClass(/\bdock-floating\b/);
  await expect(blockDefPanel).toHaveClass(/\bdock-floating\b/);

  const tBox = await transformPanel.boundingBox();
  const bBox = await blockDefPanel.boundingBox();
  expect(tBox).not.toBeNull();
  expect(bBox).not.toBeNull();
  expect(Math.hypot(tBox!.x - bBox!.x, tBox!.y - bBox!.y)).toBeGreaterThanOrEqual(20);

  await page.locator('#ws-studio button[data-dock-float="st-blockdef"]:visible').click();
  await page.locator('#ws-studio button[data-dock-float="st-transform"]:visible').click();
  await page.locator('#ws-studio button[data-dock-float="st-outliner"]:visible').click();
  await page.locator('#ws-studio button[data-dock-float="st-uv"]:visible').click();
  await expect(uvPanel).not.toHaveClass(/\bdock-floating\b/);
  await expect(outlinerPanel).not.toHaveClass(/\bdock-floating\b/);
  await expect(transformPanel).not.toHaveClass(/\bdock-floating\b/);
  await expect(blockDefPanel).not.toHaveClass(/\bdock-floating\b/);
  await blocksTitle.click();

  // 4. Press Alt+M to toggle Monocle focus -> `.dock-monocle` applied -> press Alt+M to restore
  await page.keyboard.press('Alt+M');
  await expect(blocksPanel).toHaveClass(/\bdock-monocle\b/);
  await page.keyboard.press('Alt+M');
  await expect(blocksPanel).not.toHaveClass(/\bdock-monocle\b/);

  // 5. Strict Input Focus Guard: typing Alt+F and Alt+M inside `#st-block-filter` MUST NOT trigger window actions
  const blockFilterInput = page.locator('#st-block-filter');
  await blockFilterInput.click();
  await expect(blockFilterInput).toBeFocused();
  await page.keyboard.press('Alt+F');
  await page.keyboard.press('Alt+M');
  await expect(blocksPanel).not.toHaveClass(/\bdock-floating\b/);
  await expect(blocksPanel).not.toHaveClass(/\bdock-monocle\b/);

  // Blur the text input so subsequent window actions operate cleanly
  await blocksTitle.click();

  // 6. Apply built-in layout presets ("Wide 3D" then "Tiling Focus") via the Command Palette
  const cmdSearch = page.locator('#hdr-cmd-search');
  await cmdSearch.click();
  await cmdSearch.fill('Layout Preset: Wide 3D');
  await cmdSearch.press('Enter');

  await cmdSearch.click();
  await cmdSearch.fill('Layout Preset: Tiling Focus');
  await cmdSearch.press('Enter');

  // 7. Snap the Textures panel to Bottom-Right Quarter via its "..." dock menu, then verify horizontal Alt+ArrowLeft/Right focus
  await page.locator('#ws-studio button[data-dock-menu="st-textures"]').click();
  await page.locator('#ws-studio .dock-menu button[data-dock-snap="quarter-br"]').click();
  await expect(texturesPanel).toHaveClass(/\bdock-floating\b/);

  await blocksTitle.click();
  await expect(blocksPanel).toHaveClass(/\bdock-active\b/);
  await page.keyboard.press('Alt+ArrowRight');
  await expect(texturesPanel).toHaveClass(/\bdock-active\b/);
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(blocksPanel).toHaveClass(/\bdock-active\b/);

  const beforeReloadBox = await texturesPanel.boundingBox();
  expect(beforeReloadBox).not.toBeNull();
  expect(beforeReloadBox!.width).toBeGreaterThan(180);
  expect(beforeReloadBox!.height).toBeGreaterThan(100);

  // 8. Reload the page and verify the custom hybrid floating/tiling layout persists cleanly
  await page.reload();
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await switchWorkspaceViaRibbon(page, 'studio');

  const reloadedTextures = page.locator('#ws-studio .dock-panel[data-dock-id="st-textures"]');
  await expect(reloadedTextures).toHaveClass(/\bdock-floating\b/);
  const afterReloadBox = await reloadedTextures.boundingBox();
  expect(afterReloadBox).not.toBeNull();
  expect(Math.abs(afterReloadBox!.x - beforeReloadBox!.x)).toBeLessThanOrEqual(8);
  expect(Math.abs(afterReloadBox!.y - beforeReloadBox!.y)).toBeLessThanOrEqual(8);
});
