import { readFileSync } from 'node:fs';
import { test, expect, switchWorkspaceViaRibbon } from './fixtures';

test('Journey 3: 3D Design Studio viewport, outliner, transforms, UV/pixel painter, undo/redo, and .bbmodel export', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#boot-splash')).toHaveCount(0);

  await switchWorkspaceViaRibbon(page, 'studio');

  // Verify 3D WebGL viewport canvas and 2D UV/pixel canvas both mounted with positive dimensions
  const glCanvas = page.locator('#st-vp-wrap canvas').first();
  await expect(glCanvas).toBeVisible();
  const glBox = await glCanvas.boundingBox();
  expect(glBox).not.toBeNull();
  expect(glBox!.width).toBeGreaterThan(50);
  expect(glBox!.height).toBeGreaterThan(50);

  const uvCanvas = page.locator('#st-canvas');
  await expect(uvCanvas).toBeVisible();
  const uvBox = await uvCanvas.boundingBox();
  expect(uvBox).not.toBeNull();
  expect(uvBox!.width).toBeGreaterThan(20);
  expect(uvBox!.height).toBeGreaterThan(20);

  // Outliner & Part Creation (+ Cube, + Cylinder)
  const partRows = page.locator('#st-outliner .ol-part');
  const initialCount = await partRows.count();
  await page.locator('#rb-cube').click();
  await page.locator('#rb-cyl').click();
  await expect(partRows).toHaveCount(initialCount + 2);

  // Transform gizmo tools & World/Local space toggle
  await page.locator('#rb-resize').click();
  await expect(page.locator('#ws-studio #st-vp-tools button[data-vptool="scale"]')).toHaveClass(/\bon\b/);
  await page.locator('#rb-rotate').click();
  await expect(page.locator('#ws-studio #st-vp-tools button[data-vptool="rotate"]')).toHaveClass(/\bon\b/);
  await page.locator('#rb-space').click();
  await expect(page.locator('#st-gizmo-space')).toHaveText('Local');
  await page.locator('#rb-space').click();
  await expect(page.locator('#st-gizmo-space')).toHaveText('World');
  await page.locator('#rb-move').click();

  // Camera presets & Display toggles via Inspect ribbon tab
  await page.locator('.rb-tabs button[data-rb-tab="Inspect"]').click();
  await page.locator('#rb-cam-front').click();
  await page.locator('#rb-cam-top').click();
  await page.locator('#rb-cam-home').click();
  await page.locator('#rb-st-wire').click();
  await expect(page.locator('#st-wire-vis')).toHaveClass(/\bon\b/);
  await page.locator('#rb-st-state').click();

  // UV & Paint mode: procedural stamp + 2D brush stroke + layer switching + Undo/Redo
  await page.locator('.rb-tabs button[data-rb-tab="UV & Paint"]').click();
  await page.locator('#rb-mode-paint').click();
  await expect(page.locator('#ws-studio #st-mode button[data-mode="paint"]')).toHaveClass(/\bon\b/);

  await page.locator('#rb-bevel').click();
  const paintBox = await uvCanvas.boundingBox();
  expect(paintBox).not.toBeNull();
  const cx = paintBox!.x + paintBox!.width * 0.35;
  const cy = paintBox!.y + paintBox!.height * 0.35;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 24, cy + 24, { steps: 4 });
  await page.mouse.up();

  await page.locator('#rb-l-em').click();
  await expect(page.locator('#ws-studio #st-layers button[data-layer="em"]')).toHaveClass(/\bon\b/);
  await page.locator('#rb-l-on').click();

  // Undo & Redo in Studio
  await page.locator('#hdr-quick-undo').click();
  await page.locator('#hdr-quick-redo').click();

  // Export Blockbench .bbmodel via Model ribbon tab
  await page.locator('.rb-tabs button[data-rb-tab="Model"]').click();
  const [bbDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#rb-exp-bb').click(),
  ]);

  const bbPath = await bbDownload.path();
  expect(bbPath).toBeTruthy();
  const bbJson = JSON.parse(readFileSync(bbPath!, 'utf8')) as { elements?: unknown[]; textures?: unknown[] };
  expect(Array.isArray(bbJson.elements)).toBe(true);
  expect((bbJson.elements ?? []).length).toBeGreaterThan(0);
  expect(Array.isArray(bbJson.textures)).toBe(true);
  expect((bbJson.textures ?? []).length).toBeGreaterThan(0);
});
