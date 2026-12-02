import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { encode as encodePng } from 'fast-png';
import { zipSync } from 'fflate';
import { test, expect } from './fixtures';

const SYNTH_BLOCK_COUNT = 360;
const SYNTH_ITEM_COUNT = 100;
const SYNTH_BLUEPRINT_COUNT = 100;

function buildPatternPngBytes(seed: number, size = 16): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);
  const rBase = 50 + ((seed * 37) % 180);
  const gBase = 60 + ((seed * 53) % 170);
  const bBase = 70 + ((seed * 71) % 160);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const edge = x === 0 || y === 0 || x === size - 1 || y === size - 1;
      rgba[i] = edge ? 217 : rBase;
      rgba[i + 1] = edge ? 130 : gBase;
      rgba[i + 2] = edge ? 43 : bBase;
      rgba[i + 3] = 255;
    }
  }
  return new Uint8Array(encodePng({ width: size, height: size, data: rgba, channels: 4, depth: 8 }));
}

function buildHeavySyntheticGameSetPack(): {
  zipBytes: Buffer;
  manifestJson: string;
} {
  const enc = new TextEncoder();
  const entries: Record<string, Uint8Array> = {};
  const prefix = 'Mods/GameSets/Default';

  entries[`${prefix}/config.json`] = enc.encode(
    JSON.stringify(
      {
        ModId: 'synth_heavy_016',
        ModName: 'Synthetic Heavy GameSet',
        Author: 'cleanroom',
        Version: '0.1.6',
        GameVersion: '0.1.6',
      },
      null,
      2,
    ),
  );

  // Reuse a small palette of 16 distinct 16x16 PNG buffers so archive build stays fast (<50 ms)
  const pngPalette: Uint8Array[] = [];
  for (let p = 0; p < 16; p++) {
    pngPalette.push(buildPatternPngBytes(p + 1, 16));
  }

  const blockOrder: string[] = [];
  for (let i = 0; i < SYNTH_BLOCK_COUNT; i++) {
    const suffix = String(i).padStart(3, '0');
    const id = `synth_block_${suffix}`;
    const texName = `${id}_tex`;
    blockOrder.push(id);
    entries[`${prefix}/Blocks/Hull/${id}/${id}.json`] = enc.encode(
      JSON.stringify({
        ID: id,
        Name: `Synth Hull ${suffix}`,
        Category: 'Hull',
        Type: 'block',
        Mass: 10 + (i % 20),
        Durability: 100 + i,
        Textures: {
          Active: { All: texName },
        },
      }),
    );
    entries[`${prefix}/Blocks/Hull/${id}/${texName}.png`] = pngPalette[i % pngPalette.length]!;
  }
  entries[`${prefix}/Blocks/order.json`] = enc.encode(JSON.stringify(blockOrder));

  const itemOrder: string[] = [];
  for (let i = 0; i < SYNTH_ITEM_COUNT; i++) {
    const suffix = String(i).padStart(3, '0');
    const id = `synth_item_${suffix}`;
    itemOrder.push(id);
    entries[`${prefix}/Items/Materials/${id}/${id}.json`] = enc.encode(
      JSON.stringify({
        ID: id,
        Name: `Synth Plate ${suffix}`,
        Category: 'Materials',
        Type: 'item',
        MaxStack: 99,
      }),
    );
  }
  entries[`${prefix}/Items/order.json`] = enc.encode(JSON.stringify(itemOrder));

  for (let i = 0; i < SYNTH_BLUEPRINT_COUNT; i++) {
    const suffix = String(i).padStart(3, '0');
    const productBlock = `synth_block_${suffix}`;
    const ingItem = `synth_item_${String(i % SYNTH_ITEM_COUNT).padStart(3, '0')}`;
    entries[`${prefix}/Crafting/bp_${suffix}.json`] = enc.encode(
      JSON.stringify({
        Product: { Item: productBlock, Quantity: 1 },
        Ingredients: [{ Item: ingItem, Quantity: 2 }],
      }),
    );
  }

  entries[`${prefix}/Crafting/categories.json`] = enc.encode(
    JSON.stringify({
      Categories: [
        { Id: 'blocks_hull', Name: 'Hulls & Armor', Icon: 'icon_hull', Row: 1, Group: 'Blocks' },
      ],
    }),
  );
  entries[`${prefix}/Recipes/furnace.json`] = enc.encode(
    JSON.stringify({
      Type: 'furnace',
      Recipes: [
        {
          DurationSec: 4.0,
          Ingredient: { Item: 'synth_item_000', Quantity: 2 },
          Product: { Item: 'synth_item_001', Quantity: 1 },
        },
      ],
    }),
  );

  entries[`${prefix}/Generation/Asteroids/ast_heavy.json`] = enc.encode(
    JSON.stringify({
      Id: 'ast_heavy',
      Name: 'Heavy Silicate Asteroid',
      MinRadius: 14,
      MaxRadius: 22,
      DensityThreshold: 118,
      NoiseOctaves: 3,
      NoiseScale: 0.09,
      HasCavities: true,
      HasOreDeposits: true,
      Layers: [
        {
          Name: 'Crust',
          FillBlockID: 'synth_block_000',
          Ratio: 0.6,
          Veins: [{ BlockId: 'synth_block_001', SpawnChance: 25, MinVeinSize: 2, MaxVeinSize: 4 }],
        },
        {
          Name: 'Core',
          FillBlockID: 'synth_block_002',
          Ratio: 0.4,
          Veins: [],
        },
      ],
    }),
  );
  entries[`${prefix}/Generation/Biomes/bio_heavy.json`] = enc.encode(
    JSON.stringify({
      Id: 'bio_heavy',
      Name: 'Heavy Belt',
      SpawnChance: 100,
      MinDistanceFromCenter: 0,
      MaxDistanceFromCenter: 4000,
      Density: 1.0,
      DebugColor: '#d9822b',
      Asteroids: { ast_heavy: 100 },
    }),
  );
  entries[`${prefix}/Generation/generator.json`] = enc.encode(
    JSON.stringify({
      MinAsteroidsInSector: 8,
      MaxAsteroidsInSector: 20,
      RejectionSamples: 16,
      MinDistanceBetweenAsteroids: 80,
      BiomesMapNoiseFrequency: 0.002,
      Biomes: ['bio_heavy'],
      FallbackBiome: 'bio_heavy',
    }),
  );

  const zipped = zipSync(entries, { level: 1 });
  const zipBytes = Buffer.from(zipped);
  const sha256 = createHash('sha256').update(zipBytes).digest('hex');
  const packMeta = {
    sha256,
    bytes: zipBytes.byteLength,
    files: Object.keys(entries).length,
  };

  const manifestJson = JSON.stringify({
    schemaVersion: 1,
    latest: '0.1.6',
    versions: [
      {
        version: '0.1.6',
        defaultPack: {
          path: 'versions/0.1.6/default-0.1.6.zip',
          ...packMeta,
        },
        fullPack: {
          path: 'versions/0.1.6/full-0.1.6.zip',
          ...packMeta,
        },
      },
    ],
  });

  return { zipBytes, manifestJson };
}

interface ProgressLogWindow {
  __seenInlineSections?: string[];
  __seenGlobalProgressCount?: number;
  __seenStatusSpinner?: boolean;
}

test('Journey 10: Heavy Mod IDE tabs (360 blocks, 920+ files) paint non-blocking spinners/progress, lazy-render WebGL thumbs & revisit cached tabs in <16 ms', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const { zipBytes, manifestJson } = buildHeavySyntheticGameSetPack();
  const screenshotDir = process.env['SMT_PERF_SCREENSHOT_DIR'] || '';

  // Block all external network traffic; fulfill only the hermetic synthetic GameSet mirror
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/i, async (route) => {
    await route.abort('blockedbyclient');
  });
  await page.route('https://olekkut.github.io/spacebox-gamesets/**', async (route) => {
    const url = route.request().url();
    if (url.endsWith('/manifest.json')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: manifestJson,
      });
      return;
    }
    if (url.endsWith('/field-help.json')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ version: '0.1.6', types: {} }),
      });
      return;
    }
    if (url.endsWith('.zip')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/zip',
        headers: { 'content-length': String(zipBytes.byteLength) },
        body: zipBytes,
      });
      return;
    }
    await route.abort('blockedbyclient');
  });

  // Record every visible inline progress bar & global #status-progress transition via MutationObserver
  await page.addInitScript(() => {
    const win = window as unknown as ProgressLogWindow;
    win.__seenInlineSections = [];
    win.__seenGlobalProgressCount = 0;
    win.__seenStatusSpinner = false;

    const checkVisible = () => {
      const globalWrap = document.getElementById('app-progress-wrap');
      if (globalWrap && !globalWrap.hidden && globalWrap.style.display !== 'none') {
        win.__seenGlobalProgressCount = (win.__seenGlobalProgressCount ?? 0) + 1;
        const sp = document.getElementById('status-progress');
        if (sp && sp.querySelector('svg')) {
          win.__seenStatusSpinner = true;
        }
      }
      document.querySelectorAll<HTMLElement>('.dcc-inline-progress').forEach((bar) => {
        if (!bar.hidden && bar.style.display !== 'none' && bar.querySelector('.dcc-spinner svg')) {
          const sec = bar.closest<HTMLElement>('.mh-stage');
          if (sec?.id && !win.__seenInlineSections!.includes(sec.id)) {
            win.__seenInlineSections!.push(sec.id);
          }
        }
      });
    };

    window.addEventListener('DOMContentLoaded', () => {
      const obs = new MutationObserver(checkVisible);
      obs.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['style', 'hidden', 'class'],
      });
    });
  });

  await page.goto('/');
  await expect(page.locator('#boot-splash')).toHaveCount(0);

  // Trigger File Backstage -> Spacebox Default GameSet against our synthetic 360-block / 920+ file pack
  await page.locator('#btn-file-backstage').click();
  await page.locator('button[data-bs-sample="default"]').click();

  await expect(page.locator('#status')).toContainText('360 blocks', { timeout: 30_000 });
  await expect(page.locator('#ov-metric-blocks')).toHaveText('360');

  // 1. Blocks tab (360 blocks): immediate non-blocking initial batch + progressive rows + lazy WebGL thumbnails
  const blocksSwitchSyncMs = await page.evaluate(() => {
    const btn = document.querySelector<HTMLButtonElement>('#ws-mod #mh-nav button[data-sec="blocks"]')!;
    const t0 = performance.now();
    btn.click();
    return performance.now() - t0;
  });
  expect(blocksSwitchSyncMs).toBeLessThan(250);
  await expect(page.locator('#mh-sec-blocks')).toBeVisible();
  await expect(page.locator('#mh-sec-blocks .blk-row-item')).toHaveCount(SYNTH_BLOCK_COUNT, {
    timeout: 15_000,
  });
  await expect
    .poll(async () => page.locator('#mh-sec-blocks .blk-row-item img[src^="data:image/"]').count(), {
      timeout: 15_000,
    })
    .toBeGreaterThan(0);

  if (screenshotDir) {
    await page.screenshot({
      path: join(screenshotDir, 'm1-heavy-blocks-lazy-thumbs.png'),
      fullPage: false,
    });
  }

  // 2. All files tab (750+ files): verify non-blocking switch & complete progressive tree
  const filesSwitchSyncMs = await page.evaluate(() => {
    const btn = document.querySelector<HTMLButtonElement>('#ws-mod #mh-nav button[data-sec="files"]')!;
    const t0 = performance.now();
    btn.click();
    return performance.now() - t0;
  });
  expect(filesSwitchSyncMs).toBeLessThan(250);
  await expect(page.locator('#mh-sec-files')).toBeVisible();
  await expect
    .poll(async () => page.locator('#mh-sec-files .fil-tree-file').count(), { timeout: 15_000 })
    .toBeGreaterThanOrEqual(750);

  // 3. Items (100), Recipes (100), Atlases (720 packed tiles), and Generation tabs
  await page.locator('#ws-mod #mh-nav button[data-sec="items"]').click();
  await expect(page.locator('#mh-sec-items .it-list-card')).toHaveCount(SYNTH_ITEM_COUNT, {
    timeout: 15_000,
  });

  await page.locator('#ws-mod #mh-nav button[data-sec="recipes"]').click();
  await expect(page.locator('#mh-sec-recipes .rcp-bp-card')).toHaveCount(SYNTH_BLUEPRINT_COUNT, {
    timeout: 15_000,
  });

  await page.locator('#ws-mod #mh-nav button[data-sec="atlases"]').click();
  await expect(page.locator('#mh-sec-atlases')).toBeVisible();
  if (screenshotDir) {
    await expect(page.locator('#mh-sec-atlases .dcc-inline-progress')).toBeVisible({ timeout: 5_000 });
    await page.screenshot({
      path: join(screenshotDir, 'm1-heavy-tabs-loading-progress.png'),
      fullPage: false,
    });
  }
  await expect
    .poll(async () => page.locator('#mh-sec-atlases .atl-tile-item').count(), { timeout: 25_000 })
    .toBeGreaterThanOrEqual(SYNTH_BLOCK_COUNT);

  await page.locator('#ws-mod #mh-nav button[data-sec="generation"]').click();
  await expect(page.locator('#mh-sec-generation #gen-ast-composition-note')).toContainText('blocks, radius', {
    timeout: 15_000,
  });

  // Verify visible inline spinner/progress bars AND global #status-progress fired across all 6 heavy tabs
  const progressAudit = await page.evaluate(() => {
    const win = window as unknown as ProgressLogWindow;
    return {
      inlineSections: win.__seenInlineSections ?? [],
      globalCount: win.__seenGlobalProgressCount ?? 0,
      statusSpinner: Boolean(win.__seenStatusSpinner),
    };
  });
  expect(progressAudit.statusSpinner).toBe(true);
  expect(progressAudit.globalCount).toBeGreaterThan(0);
  for (const expectedSec of [
    'mh-sec-blocks',
    'mh-sec-files',
    'mh-sec-items',
    'mh-sec-recipes',
    'mh-sec-atlases',
    'mh-sec-generation',
  ]) {
    expect(progressAudit.inlineSections).toContain(expectedSec);
  }

  // Wait until any background progress bars settle
  await expect(page.locator('#app-progress-wrap')).toBeHidden();

  // 4. Revision-keyed cache check: revisiting Blocks and All files when unchanged is <16 ms!
  await page.locator('#ws-mod #mh-nav button[data-sec="overview"]').click();
  await expect(page.locator('#mh-sec-overview')).toBeVisible();

  const blocksRevisitMs = await page.evaluate(() => {
    const btn = document.querySelector<HTMLButtonElement>('#ws-mod #mh-nav button[data-sec="blocks"]')!;
    const t0 = performance.now();
    btn.click();
    return performance.now() - t0;
  });
  expect(blocksRevisitMs).toBeLessThan(16);
  await expect(page.locator('#mh-sec-blocks .blk-row-item')).toHaveCount(SYNTH_BLOCK_COUNT);

  await page.locator('#ws-mod #mh-nav button[data-sec="overview"]').click();
  await expect(page.locator('#mh-sec-overview')).toBeVisible();

  const filesRevisitMs = await page.evaluate(() => {
    const btn = document.querySelector<HTMLButtonElement>('#ws-mod #mh-nav button[data-sec="files"]')!;
    const t0 = performance.now();
    btn.click();
    return performance.now() - t0;
  });
  expect(filesRevisitMs).toBeLessThan(16);
  await expect
    .poll(async () => page.locator('#mh-sec-files .fil-tree-file').count())
    .toBeGreaterThanOrEqual(750);
});
