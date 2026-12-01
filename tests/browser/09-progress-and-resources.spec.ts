import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { encode as encodePng } from 'fast-png';
import { zipSync, unzipSync } from 'fflate';
import { test, expect } from './fixtures';

function buildMinimalWavBytes(): Uint8Array {
  // Valid 48-byte PCM 8-bit mono 8000 Hz RIFF/WAVE clip
  const dataSize = 4;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = PCM
  view.setUint16(22, 1, true); // NumChannels = 1
  view.setUint32(24, 8000, true); // SampleRate
  view.setUint32(28, 8000, true); // ByteRate
  view.setUint16(32, 1, true); // BlockAlign
  view.setUint16(34, 8, true); // BitsPerSample
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);
  for (let i = 0; i < dataSize; i++) {
    view.setUint8(44 + i, 128);
  }
  return new Uint8Array(buf);
}

function buildSolidPngBytes(r: number, g: number, b: number, size = 4): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    rgba[i * 4] = r;
    rgba[i * 4 + 1] = g;
    rgba[i * 4 + 2] = b;
    rgba[i * 4 + 3] = 255;
  }
  return new Uint8Array(encodePng({ width: size, height: size, data: rgba, channels: 4, depth: 8 }));
}

function buildSyntheticOnlinePack(): {
  zipBytes: Buffer;
  manifestJson: string;
} {
  const enc = new TextEncoder();
  const objStr = [
    'o Astronaut_Body_Fly',
    'v -0.25 0.00 -0.20',
    'v  0.25 0.00 -0.20',
    'v  0.25 1.65 -0.20',
    'v -0.25 1.65 -0.20',
    'vt 0 0',
    'vt 1 0',
    'vt 1 1',
    'vt 0 1',
    'vn 0 0 1',
    'f 1/1/1 2/2/1 3/3/1',
    'f 1/1/1 3/3/1 4/4/1',
  ].join('\n');

  const fieldHelpObj = {
    BlockJSON: {
      Mass: 'Mass of the block in synthetic test units',
    },
    PlayerSpawnJSON: {
      HealthOnSpawn: 'Initial health on synthetic spawn',
    },
  };

  const entries: Record<string, Uint8Array> = {
    'Mods/GameSets/Default/config.json': enc.encode(
      JSON.stringify({ ModId: 'default', ModName: 'Default', GameVersion: '0.1.5.1' }, null, 2),
    ),
    'Resources/Editor/field-help.json': enc.encode(JSON.stringify(fieldHelpObj, null, 2)),
    'Resources/Audio/UI/synth_click.wav': buildMinimalWavBytes(),
    'Resources/Models/Player/Astronaut_Body_Fly.obj': enc.encode(objStr),
    'Resources/Textures/Skins/Astronaut_Test.png': buildSolidPngBytes(220, 228, 240, 4),
    'Resources/Textures/UI/synth_crosshair.png': buildSolidPngBytes(217, 130, 43, 4),
  };

  const zipped = zipSync(entries, { level: 6 });
  const zipBytes = Buffer.from(zipped);
  const sha256 = createHash('sha256').update(zipBytes).digest('hex');
  const packMeta = {
    sha256,
    bytes: zipBytes.byteLength,
    files: Object.keys(entries).length,
  };

  const manifestJson = JSON.stringify({
    schemaVersion: 1,
    latest: '0.1.5.1',
    versions: [
      {
        version: '0.1.5.1',
        defaultPack: {
          path: 'versions/0.1.5.1/default-0.1.5.1.zip',
          ...packMeta,
        },
        fullPack: {
          path: 'versions/0.1.5.1/full-0.1.5.1.zip',
          ...packMeta,
        },
      },
    ],
  });

  return { zipBytes, manifestJson };
}

test('Journey 9: Non-blocking global progress bar, online reference resources, field-help tooltips, 3D astronaut skin preview & zero Resources/ export leak', async ({
  page,
}) => {
  const { zipBytes, manifestJson } = buildSyntheticOnlinePack();

  let markZipInFlight!: () => void;
  const zipInFlight = new Promise<void>((resolve) => {
    markZipInFlight = resolve;
  });
  let releaseZipDownload!: () => void;
  const zipReleaseGate = new Promise<void>((resolve) => {
    releaseZipDownload = resolve;
  });

  // Override fixtures.ts abort handler in LIFO order so 0 live remote requests occur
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
    if (url.endsWith('.zip')) {
      markZipInFlight();
      await zipReleaseGate;
      await route.fulfill({
        status: 200,
        contentType: 'application/zip',
        headers: {
          'content-length': String(zipBytes.byteLength),
        },
        body: zipBytes,
      });
      return;
    }
    await route.abort('blockedbyclient');
  });

  await page.goto('/');
  await expect(page.locator('#boot-splash')).toHaveCount(0);

  // Navigate to Mod IDE -> Player (initially unlinked) and start Load Online Resources
  await page.locator('#ws-mod #mh-nav button[data-sec="player"]').click();
  await expect(page.locator('#mh-sec-player')).toBeVisible();
  const loadOnlineBtn = page.locator('#pl-load-online-resources-btn');
  await expect(loadOnlineBtn).toBeVisible();

  await loadOnlineBtn.click();
  await zipInFlight;

  // 1. Assert global progress bar is visible while download is in-flight AND UI remains non-blocking
  await expect(page.locator('#app-progress-wrap')).toBeVisible();
  await page.locator('#ws-mod #mh-nav button[data-sec="sounds"]').click();
  await expect(page.locator('#mh-sec-sounds')).toBeVisible();

  // Release synthetic .zip response and assert progress bar hides cleanly upon completion
  releaseZipDownload();
  await expect(page.locator('#app-progress-wrap')).toBeHidden();

  // 2. Sounds panel lists read-only install audio from Resources/Audio/UI/synth_click.wav
  await expect(page.locator('#mh-sec-sounds')).toContainText('Install Audio (Read-Only)');
  await expect(page.locator('#mh-sec-sounds')).toContainText('synth_click.wav');

  // 3. Blocks panel surfaces loaded Resources/Editor/field-help.json tooltip & hover popover
  await page.locator('#ws-mod #mh-nav button[data-sec="blocks"]').click();
  await expect(page.locator('#mh-sec-blocks')).toBeVisible();
  const massHelpBadge = page.locator('#mh-sec-blocks .dcc-help-tip[data-help-field="Mass"]').first();
  await expect(massHelpBadge).toBeVisible();
  await expect(massHelpBadge).toHaveAttribute('title', /Mass of the block in synthetic test units/);
  await massHelpBadge.hover();
  await expect(page.locator('#dcc-field-help-popover')).toContainText(
    'Mass of the block in synthetic test units',
  );

  // 4. Player panel mounts live WebGL2 3D Astronaut preview & populates skin selector
  await page.locator('#ws-mod #mh-nav button[data-sec="player"]').click();
  await expect(page.locator('#mh-sec-player')).toBeVisible();
  await expect(page.locator('#pl-astronaut-preview-mount')).toBeVisible();
  await expect(page.locator('#pl-astronaut-preview-mount canvas')).toHaveCount(1);
  await expect(page.locator('#pl-skin-select option[value="Resources/Textures/Skins/Astronaut_Test.png"]')).toHaveCount(1);

  const healthHelpBadge = page
    .locator('#mh-sec-player .dcc-help-tip[data-help-field="HealthOnSpawn"]')
    .first();
  await expect(healthHelpBadge).toHaveAttribute('title', /Initial health on synthetic spawn/);

  // 5. Texture Pack panel lists read-only install UI texture without auto-exporting
  await page.locator('#ws-mod #mh-nav button[data-sec="pack"]').click();
  await expect(page.locator('#mh-sec-pack')).toBeVisible();
  await expect(page.locator('#tp-filter-install-ref')).toContainText('(1)');

  // 6. Export Mod (.zip) via Package & Sync ribbon tab (#rb-zip) and assert ZERO Resources/... files leaked into archive
  await page.locator('.rb-tabs button[data-rb-tab="Package & Sync"]').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#rb-zip').click(),
  ]);

  const dlPath = await download.path();
  expect(dlPath).toBeTruthy();
  const exportedZip = unzipSync(new Uint8Array(readFileSync(dlPath!)));
  const exportedPaths = Object.keys(exportedZip);
  expect(exportedPaths.some((p) => p.endsWith('config.json'))).toBe(true);
  const leakedResources = exportedPaths.filter((p) => /(^|\/)Resources\//i.test(p));
  expect(leakedResources).toEqual([]);
});
