// End-to-end Playwright browser spec for Journey 11: Multi-version GameSet switching (0.1.5.1 vs 0.1.6),
// Recent entry path resolution (`Mods/GameSets/Default`), automatic `targetVersion` & status-bar sync,
// 0-error 0.1.6 entity validation (`Gravity.BlackHole`, `Door.AutoClose: false` with 0.1.6 fields, `gyroscope`, `airlock`),
// and 1-click "Migrate Mod to Spacebox 0.1.6" preview diff modal + 1-click Undo Migration.

import { createHash } from 'node:crypto';
import { zipSync } from 'fflate';
import { test, expect } from './fixtures';

interface SyntheticMultiVersionPacks {
  zip0151: Buffer;
  zip016: Buffer;
  manifestJson: string;
}

function buildSyntheticMultiVersionPacks(): SyntheticMultiVersionPacks {
  const enc = new TextEncoder();

  const fieldHelp0151 = {
    ModConfig: {
      ModName: 'Display name of the 0.1.5.1 mod workspace',
    },
    BlockJSON: {
      Mass: 'Block mass in synthetic 0.1.5.1 units',
    },
  };

  const entries0151: Record<string, Uint8Array> = {
    'Mods/GameSets/Default/config.json': enc.encode(
      JSON.stringify(
        {
          ModId: 'default',
          ModName: 'Default',
          Version: '0.1.5.1',
          Author: 'Synthetic Test',
          Extends: 'empty',
        },
        null,
        2,
      ),
    ),
    'Mods/GameSets/Default/Blocks/Doors/legacy_hangar_door/block.json': enc.encode(
      JSON.stringify(
        {
          ID: 'legacy_hangar_door',
          Name: 'Legacy Hangar Door',
          Type: 'door',
          Mass: 40,
          Health: 200,
          Door: {
            AutoClose: false,
            Speed: 2.0,
          },
        },
        null,
        2,
      ),
    ),
    'Mods/GameSets/Default/Blocks/Gravity/legacy_grav_core/block.json': enc.encode(
      JSON.stringify(
        {
          ID: 'legacy_grav_core',
          Name: 'Legacy Gravity Core',
          Type: 'gravity',
          Mass: 80,
          Health: 300,
          Gravity: {
            Force: 9.8,
            BlackHole: true,
          },
        },
        null,
        2,
      ),
    ),
    'Resources/Editor/field-help.json': enc.encode(JSON.stringify(fieldHelp0151, null, 2)),
  };

  const fieldHelp016 = {
    ModConfig: {
      ModName: 'Display name of the 0.1.6 mod workspace',
    },
    BlockJSON: {
      Mass: 'Block mass in synthetic 0.1.6 units',
    },
    GravityBlackHoleJSON: {
      Power: 'Pull strength of the Spacebox 0.1.6 gravity singularity',
    },
    GyroscopeBlockJSON: {
      Torque: 'Rotational torque produced by ship gyroscope',
    },
    AirlockBlockJSON: {
      ScanRange: 'Pressurization scan range in meters',
    },
    ShipPhysicsSettings: {
      MaxSpeed: 'Maximum linear ship cruise speed',
    },
  };

  const entries016: Record<string, Uint8Array> = {
    'Mods/GameSets/Default/config.json': enc.encode(
      JSON.stringify(
        {
          ModId: 'default',
          ModName: 'Default',
          Version: '0.1.6',
          Author: 'Synthetic Test',
          Extends: 'empty',
        },
        null,
        2,
      ),
    ),
    'Mods/GameSets/Default/ships.json': enc.encode(
      JSON.stringify(
        {
          MaxSpeed: 40,
          LinearDamping: 0.25,
          LinearStopSnap: 0.025,
          MaxAngularSpeed: 1.5,
          AngularDamping: 0.03,
          AngularDrag: 0.3,
          AngularStopSnap: 0.003,
          MaxPhysicsSubstep: 0.05,
          CollisionBounce: 0.2,
          BoardDistance: 2.5,
          LeaveDistance: 5.0,
          FuelPerThrust: 0.0058,
          FuelPerTorque: 0.0003,
        },
        null,
        2,
      ),
    ),
    'Mods/GameSets/Default/Blocks/Gravity/black_hole_generator/block.json': enc.encode(
      JSON.stringify(
        {
          ID: 'black_hole_generator',
          Name: 'Black Hole Generator',
          Type: 'gravity',
          Mass: 150,
          Health: 500,
          Gravity: {
            InsideOnly: true,
            PlayerGravityScale: 2.5,
            BlackHole: {
              Power: 9999,
              Delay: 6,
            },
          },
        },
        null,
        2,
      ),
    ),
    'Mods/GameSets/Default/Blocks/Doors/airlock_hatch/block.json': enc.encode(
      JSON.stringify(
        {
          ID: 'airlock_hatch',
          Name: 'Airlock Hatch',
          Type: 'door',
          Mass: 45,
          Health: 220,
          Door: {
            AutoClose: false,
            NeedsPower: true,
            PowerUsage: 15,
            SlideDirections: ['left', 'right'],
          },
        },
        null,
        2,
      ),
    ),
    'Mods/GameSets/Default/Blocks/Ships/ship_gyroscope/block.json': enc.encode(
      JSON.stringify(
        {
          ID: 'ship_gyroscope',
          Name: 'Ship Gyroscope',
          Type: 'gyroscope',
          Mass: 60,
          Health: 250,
          Gyroscope: {
            Torque: 4200,
            Power: 15,
          },
        },
        null,
        2,
      ),
    ),
    'Mods/GameSets/Default/Blocks/Station/station_airlock/block.json': enc.encode(
      JSON.stringify(
        {
          ID: 'station_airlock',
          Name: 'Station Airlock Controller',
          Type: 'airlock',
          Mass: 50,
          Health: 240,
          Airlock: {
            Range: 8,
            PullSeconds: 2.5,
            PowerShare: 0.5,
          },
        },
        null,
        2,
      ),
    ),
    'Resources/Editor/field-help.json': enc.encode(JSON.stringify(fieldHelp016, null, 2)),
  };

  const zip0151 = Buffer.from(zipSync(entries0151, { level: 6 }));
  const zip016 = Buffer.from(zipSync(entries016, { level: 6 }));

  const meta0151 = {
    sha256: createHash('sha256').update(zip0151).digest('hex'),
    bytes: zip0151.byteLength,
    files: Object.keys(entries0151).length,
  };
  const meta016 = {
    sha256: createHash('sha256').update(zip016).digest('hex'),
    bytes: zip016.byteLength,
    files: Object.keys(entries016).length,
  };

  const manifestJson = JSON.stringify({
    schemaVersion: 1,
    latest: '0.1.6',
    versions: [
      {
        version: '0.1.6',
        defaultPack: { path: 'versions/0.1.6/default-0.1.6.zip', ...meta016 },
        fullPack: { path: 'versions/0.1.6/full-0.1.6.zip', ...meta016 },
      },
      {
        version: '0.1.5.1',
        defaultPack: { path: 'versions/0.1.5.1/default-0.1.5.1.zip', ...meta0151 },
        fullPack: { path: 'versions/0.1.5.1/full-0.1.5.1.zip', ...meta0151 },
      },
    ],
  });

  return { zip0151, zip016, manifestJson };
}

test('Journey 11: Multi-version GameSet switching (0.1.5.1 vs 0.1.6), Recent path resolution, 0-error 0.1.6 validation, and 1-click Migrate + Undo', async ({
  page,
}) => {
  const { zip0151, zip016, manifestJson } = buildSyntheticMultiVersionPacks();
  const requestedZipPaths: string[] = [];

  // Override fixtures.ts abort handler in LIFO order so 0 external network requests occur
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
    if (url.includes('/versions/0.1.5.1/')) {
      requestedZipPaths.push('0.1.5.1');
      await route.fulfill({
        status: 200,
        contentType: 'application/zip',
        headers: { 'content-length': String(zip0151.byteLength) },
        body: zip0151,
      });
      return;
    }
    if (url.includes('/versions/0.1.6/')) {
      requestedZipPaths.push('0.1.6');
      await route.fulfill({
        status: 200,
        contentType: 'application/zip',
        headers: { 'content-length': String(zip016.byteLength) },
        body: zip016,
      });
      return;
    }
    await route.abort('blockedbyclient');
  });

  await page.goto('/');
  await expect(page.locator('#boot-splash')).toHaveCount(0);

  // 1. Open Start Hub, select Spacebox 0.1.5.1, and load Spacebox Default GameSet
  await page.locator('#btn-home-backstage').click();
  const backstage = page.locator('#backstage');
  await expect(backstage).toBeVisible();

  const bsTargetSelect = backstage.locator('#bs-target-version');
  await bsTargetSelect.selectOption('0.1.5.1');
  await expect(backstage.locator('button[data-bs-sample="default"]')).toContainText('v0.1.5.1');

  await backstage.locator('button[data-bs-sample="default"]').click();
  await expect(backstage).toBeHidden();

  await expect.poll(() => requestedZipPaths).toContain('0.1.5.1');
  await expect(page.locator('#doc-tabs .doc-tab').filter({ hasText: 'Default (0.1.5.1)' })).toHaveCount(1);
  await expect(page.locator('#status-target-ver')).toHaveText('Target: Spacebox 0.1.5.1');
  await expect(page.locator('#ov-target-version')).toHaveValue('0.1.5.1');

  // 2. Verify Recent entry stores path as `Mods/GameSets/Default` (never `Mods/Extensions/...`), then switch to 0.1.6 in Start Hub
  await page.locator('#btn-home-backstage').click();
  await expect(backstage).toBeVisible();

  const recentRow0151 = backstage.locator('.bs-recent .bs-row').filter({ hasText: 'Spacebox Default (0.1.5.1)' });
  await expect(recentRow0151).toHaveCount(1);
  await expect(recentRow0151.locator('.bs-path')).toHaveText('Mods/GameSets/Default');
  await expect(recentRow0151.locator('.bs-fmt')).toHaveText('GAMESET');
  await expect(recentRow0151).not.toContainText('Mods/Extensions');

  await backstage.locator('#bs-target-version').selectOption('0.1.6');
  await expect(backstage.locator('button[data-bs-sample="default"]')).toContainText('v0.1.6');
  await backstage.locator('button[data-bs-sample="default"]').click();
  await expect(backstage).toBeHidden();

  // 3. Verify 0.1.6 pack fetched, `#status-target-ver` & `#ov-target-version` auto-switched, and 0.1.6 entities validate with 0 errors
  await expect.poll(() => requestedZipPaths).toContain('0.1.6');
  await expect(page.locator('#doc-tabs .doc-tab').filter({ hasText: 'Default (0.1.6)' })).toHaveCount(1);
  await expect(page.locator('#status-target-ver')).toHaveText('Target: Spacebox 0.1.6');
  await expect(page.locator('#ov-target-version')).toHaveValue('0.1.6');

  await expect(page.locator('#ov-val-badge')).toHaveText('Clean');
  await expect(page.locator('#ov-val-body')).toContainText('No version schema issues for Spacebox 0.1.6.');
  await expect(page.locator('#ov-mig-callout')).toHaveCount(0);

  // Verify Recent entry for 0.1.6 also uses `Mods/GameSets/Default`
  await page.locator('#btn-home-backstage').click();
  await expect(backstage).toBeVisible();
  const recentRow016 = backstage.locator('.bs-recent .bs-row').filter({ hasText: 'Spacebox Default (0.1.6)' });
  await expect(recentRow016).toHaveCount(1);
  await expect(recentRow016.locator('.bs-path')).toHaveText('Mods/GameSets/Default');
  await expect(recentRow016).not.toContainText('Mods/Extensions');
  await page.keyboard.press('Escape');
  await expect(backstage).toBeHidden();

  // 4. Switch back to the 0.1.5.1 session tab via `#doc-tabs`, verify `#status-target-ver` reverts to 0.1.5.1, and open Migration Preview Modal
  const tab0151 = page.locator('#doc-tabs .doc-tab').filter({ hasText: 'Default (0.1.5.1)' }).first();
  await tab0151.click();
  await expect(page.locator('#status-target-ver')).toHaveText('Target: Spacebox 0.1.5.1');
  await expect(page.locator('#ov-target-version')).toHaveValue('0.1.5.1');

  const migrateCalloutBtn = page.locator('#ov-migrate-016-btn');
  await expect(migrateCalloutBtn).toBeVisible();
  await expect(migrateCalloutBtn).toContainText('Migrate Mod to Spacebox 0.1.6');
  await migrateCalloutBtn.click();

  const migModal = page.locator('#app-migration-modal');
  await expect(migModal).toBeVisible();
  await expect(migModal.locator('#mig-version-pill')).toContainText('0.1.5.1 -> 0.1.6');
  await expect(migModal.locator('#mig-diff-list')).toContainText('legacy_hangar_door.Door.AutoCloseMode');
  await expect(migModal.locator('#mig-diff-list')).toContainText('legacy_grav_core.Gravity.BlackHole');

  // 5. Run 1-click "Migrate Mod to Spacebox 0.1.6", verify applied state + 0.1.6 target, then 1-click "Undo Migration" -> reverts to 0.1.5.1
  await migModal.locator('#mig-apply-btn').click();
  await expect(migModal.locator('#mig-applied-banner')).toBeVisible();
  await expect(page.locator('#status-target-ver')).toHaveText('Target: Spacebox 0.1.6');
  await expect(page.locator('#ov-target-version')).toHaveValue('0.1.6');

  await migModal.locator('#mig-undo-btn').click();
  await expect(migModal.locator('#mig-reverted-banner')).toBeVisible();
  await expect(page.locator('#status-target-ver')).toHaveText('Target: Spacebox 0.1.5.1');
  await expect(page.locator('#ov-target-version')).toHaveValue('0.1.5.1');

  await migModal.locator('#mig-modal-close').click();
  await expect(migModal).toHaveCount(0);
});
