import { createHash } from 'node:crypto';
import { encode as encodePng } from 'fast-png';
import { zipSync } from 'fflate';
import { test, expect } from './fixtures';

function buildCleanPng(r: number, g: number, b: number, size = 16): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const border = x === 0 || y === 0 || x === size - 1 || y === size - 1;
      rgba[i] = border ? 217 : r;
      rgba[i + 1] = border ? 130 : g;
      rgba[i + 2] = border ? 43 : b;
      rgba[i + 3] = 255;
    }
  }
  return new Uint8Array(encodePng({ width: size, height: size, data: rgba, channels: 4, depth: 8 }));
}

function buildBoxObj(hx: number, hy: number, hz: number): Uint8Array {
  const lines = [
    '# Clean-room procedural box mesh',
    `v ${-hx} 0 ${-hz}`,
    `v ${hx} 0 ${-hz}`,
    `v ${hx} ${hy} ${-hz}`,
    `v ${-hx} ${hy} ${-hz}`,
    `v ${-hx} 0 ${hz}`,
    `v ${hx} 0 ${hz}`,
    `v ${hx} ${hy} ${hz}`,
    `v ${-hx} ${hy} ${hz}`,
    'vt 0 0',
    'vt 1 0',
    'vt 1 1',
    'vt 0 1',
    'vn 0 0 1',
    'f 5/1/1 6/2/1 7/3/1 8/4/1',
    'f 2/1/1 1/2/1 4/3/1 3/4/1',
    'f 4/1/1 8/2/1 7/3/1 3/4/1',
    'f 1/1/1 2/2/1 6/3/1 5/4/1',
    'f 6/1/1 2/2/1 3/3/1 7/4/1',
    'f 1/1/1 5/2/1 8/3/1 4/4/1',
  ];
  return new TextEncoder().encode(lines.join('\n'));
}

function buildSynthetic016GameSetArchive(): {
  zipBytes: Buffer;
  manifestJson: string;
  fieldHelpJson: string;
} {
  const enc = new TextEncoder();
  const entries: Record<string, Uint8Array> = {};
  const prefix = 'Mods/GameSets/Default';

  entries[`${prefix}/config.json`] = enc.encode(
    JSON.stringify(
      {
        ModId: 'synth_spacebox_016',
        ModName: 'Spacebox 0.1.6 Synthetic Suite',
        Author: 'cleanroom',
        Version: '0.1.6',
        GameVersion: '0.1.6',
      },
      null,
      2,
    ),
  );

  // 1. Spacebox 0.1.6 Blocks: gyroscope, airlock (with 0.1.6 Door fields), and gravity (with BlackHole)
  const gyroTex = buildCleanPng(70, 130, 190);
  const airlockTex = buildCleanPng(90, 150, 120);
  const gravTex = buildCleanPng(140, 85, 185);

  entries[`${prefix}/Blocks/Devices/ship_gyroscope/ship_gyroscope.json`] = enc.encode(
    JSON.stringify({
      ID: 'ship_gyroscope',
      Name: 'Ship Gyroscope',
      Category: 'Devices',
      Type: 'gyroscope',
      Mass: 25,
      Durability: 180,
      Rotatable: true,
      Gyroscope: { Torque: 65, Power: 18 },
      Textures: { Active: { All: 'ship_gyroscope_tex' } },
    }),
  );
  entries[`${prefix}/Blocks/Devices/ship_gyroscope/ship_gyroscope_tex.png`] = gyroTex;

  entries[`${prefix}/Blocks/Doors/docking_airlock/docking_airlock.json`] = enc.encode(
    JSON.stringify({
      ID: 'docking_airlock',
      Name: 'Docking Airlock',
      Category: 'Doors',
      Type: 'airlock',
      Mass: 30,
      Durability: 220,
      Door: {
        MoveDirection: 'Left',
        Speed: 2,
        OpenTime: 3,
        AutoClose: false,
        AutoCloseMode: 'powered',
        PowerUsage: 15,
        NeedsPower: true,
        SlideDirections: ['Left', 'Right'],
      },
      Airlock: { Range: 3, PullSeconds: 1.5, PowerShare: 300 },
      Textures: { Active: { All: 'docking_airlock_tex' } },
    }),
  );
  entries[`${prefix}/Blocks/Doors/docking_airlock/docking_airlock_tex.png`] = airlockTex;

  entries[`${prefix}/Blocks/Devices/gravity_generator/gravity_generator.json`] = enc.encode(
    JSON.stringify({
      ID: 'gravity_generator',
      Name: 'Gravity Generator',
      Category: 'Devices',
      Type: 'gravity',
      Mass: 45,
      Durability: 300,
      Gravity: {
        Radius: 32,
        Strength: 9.81,
        Power: 200,
        PlayerGravityScale: 2.5,
        FallDamage: { SafeHeight: 3, DamagePerBlock: 6 },
        BlackHole: {
          Power: 9999,
          Delay: 6,
          CollapseSound: 'bhCollapse',
          Explosion: { Radius: 32, Damage: 500, Penetration: 400, DropBlocks: false },
        },
      },
      Textures: { Active: { All: 'gravity_generator_tex' } },
    }),
  );
  entries[`${prefix}/Blocks/Devices/gravity_generator/gravity_generator_tex.png`] = gravTex;

  entries[`${prefix}/Blocks/order.json`] = enc.encode(
    JSON.stringify(['ship_gyroscope', 'docking_airlock', 'gravity_generator']),
  );

  // 2. Articulated multi-part Security Guard Mob + Variants + clean-room OBJ/PNG assets
  entries[`${prefix}/Resources/Models/Mobs/security_guard.obj`] = buildBoxObj(0.32, 1.35, 0.24);
  entries[`${prefix}/Resources/Models/Mobs/security_guard_heavy.obj`] = buildBoxObj(0.42, 1.45, 0.3);
  entries[`${prefix}/Resources/Models/Mobs/security_guard_arm_l.obj`] = buildBoxObj(0.1, 0.48, 0.1);
  entries[`${prefix}/Resources/Models/Mobs/security_guard_arm_r.obj`] = buildBoxObj(0.1, 0.48, 0.1);
  entries[`${prefix}/Resources/Textures/Mobs/security_guard.png`] = buildCleanPng(80, 140, 210);

  entries[`${prefix}/Mobs/security_guard.json`] = enc.encode(
    JSON.stringify({
      Id: 'security_guard',
      Name: 'Security Guard',
      Behaviour: 'guard',
      Animation: 'mechanical',
      Model: 'Resources/Models/Mobs/security_guard.obj',
      Texture: 'Resources/Textures/Mobs/security_guard.png',
      Health: 80,
      Electronic: true,
      IgnoresGravity: true,
      HostileMobs: ['mineral_parasite'],
      Parts: [
        {
          Model: 'Resources/Models/Mobs/security_guard_arm_l.obj',
          Pivot: { X: 0.34, Y: 0.85, Z: 0.0 },
          FoldedOffset: { X: -0.04, Y: -0.04, Z: -0.1 },
          FoldedRotation: { X: 32, Y: 0, Z: 0 },
          OpenRotation: { X: -45, Y: 0, Z: 0 },
        },
        {
          Model: 'Resources/Models/Mobs/security_guard_arm_r.obj',
          Pivot: { X: -0.34, Y: 0.85, Z: 0.0 },
          FoldedRotation: { X: 32, Y: 0, Z: 0 },
          OpenRotation: { X: -45, Y: 0, Z: 0 },
        },
      ],
      Variants: [
        {
          Model: 'Resources/Models/Mobs/security_guard.obj',
          Weight: 3,
        },
        {
          Model: 'Resources/Models/Mobs/security_guard_heavy.obj',
          Weight: 1,
          Parts: [
            {
              Model: 'Resources/Models/Mobs/security_guard_arm_l.obj',
              Pivot: { X: 0.44, Y: 0.9, Z: 0.0 },
              FoldedRotation: { X: 28, Y: 0, Z: 0 },
            },
          ],
        },
      ],
      Gun: { Projectile: 'p_emp', BurstCount: 4, Range: 26 },
      Combat: { MinRange: 4, PreferredRange: 8, MaxRange: 14, OpensDoors: true },
      Beam: { Range: 14, Angle: 24, Intensity: 1.6 },
      StunParticles: { Count: 16, Speed: 2.4, Size: 0.08, Life: 0.5, Radius: 0.3 },
      Spawn: {
        Enabled: true,
        Structures: ['derelict_hub'],
        Patrols: 2,
        PatrolSpeed: 0.8,
      },
    }),
  );

  // 3. Spacebox 0.1.6 Items (melee + locator) & Projectiles (Emp + Look)
  entries[`${prefix}/Items/Weapons/claw_knife/claw_knife.json`] = enc.encode(
    JSON.stringify({
      ID: 'claw_knife',
      Name: 'Claw Knife',
      Category: 'Weapons',
      Type: 'melee',
      MaxStack: 1,
      Durability: 200,
      RepairMaterials: [{ Item: 'claw_knife', Quantity: 1 }],
      Damage: 18,
      Range: 2.4,
      Cooldown: 0.4,
      SwingSound: 'knifeSwing',
      HitSound: 'knifeHit',
    }),
  );
  entries[`${prefix}/Items/Tools/station_locator/station_locator.json`] = enc.encode(
    JSON.stringify({
      ID: 'station_locator',
      Name: 'Station Locator',
      Category: 'Tools',
      Type: 'locator',
      MaxStack: 1,
      BindsToOwner: true,
      Range: 12000,
      Sound: 'locatorPing',
    }),
  );
  entries[`${prefix}/Items/order.json`] = enc.encode(
    JSON.stringify(['claw_knife', 'station_locator']),
  );

  entries[`${prefix}/Projectiles/p_emp.json`] = enc.encode(
    JSON.stringify({
      Speed: 28,
      MaxTravelDistance: 40,
      Length: 0.9,
      Thickness: 0.16,
      Look: 'swarm_needle',
      LookScale: 0.9,
      Color: { r: 90, g: 210, b: 255 },
      Damage: 6,
      DamageBlocks: 2,
      BreaksOnly: ['ship_gyroscope'],
      ImpactSound: 'empImpact',
      Emp: {
        StunSeconds: 4,
        NetworkMinSeconds: 4,
        NetworkMaxSeconds: 7,
        PlayerPowerDrain: 35,
        PlayerJamSeconds: 4,
      },
    }),
  );

  // 4. Generation > Structures (3D piece + weighted pool) + minimal Asteroid/Biome
  // 4x3x4 = 48 cells: bottom layer (16) = palette #1, middle layer (16) = palette #0 (air), top layer (16) = palette #2
  entries[`${prefix}/Structures/Outposts/derelict_hub.json`] = enc.encode(
    JSON.stringify({
      Id: 'derelict_hub',
      Size: [4, 3, 4],
      Anchor: [2, 0, 2],
      Underlay: 'ship_gyroscope',
      Palette: [
        { Block: 'air' },
        { Block: 'ship_gyroscope' },
        { Block: 'gravity_generator', Chance: 80, Otherwise: 'air' },
      ],
      Slots: [{ Position: [4, 0, 2], Pool: 'outpost_wings', Turn: 1 }],
      Blocks: '1x16 0x16 2x16',
    }),
  );
  entries[`${prefix}/Structures/Pools/outpost_wings.json`] = enc.encode(
    JSON.stringify({
      Fallback: 'derelict_hub',
      Pieces: [{ Structure: 'derelict_hub', Weight: 4, MaxPerLayout: 2 }],
    }),
  );
  entries[`${prefix}/Generation/Asteroids/ast_016.json`] = enc.encode(
    JSON.stringify({
      Id: 'ast_016',
      Name: 'Basalt Asteroid',
      MinRadius: 10,
      MaxRadius: 16,
      DensityThreshold: 120,
      NoiseOctaves: 2,
      NoiseScale: 0.1,
      Layers: [{ Name: 'Core', FillBlockID: 'ship_gyroscope', Ratio: 1.0, Veins: [] }],
    }),
  );
  entries[`${prefix}/Generation/Biomes/bio_016.json`] = enc.encode(
    JSON.stringify({
      Id: 'bio_016',
      Name: 'Outpost Sector',
      SpawnChance: 100,
      MinDistanceFromCenter: 0,
      MaxDistanceFromCenter: 3000,
      Density: 1.0,
      DebugColor: '#38bdf8',
      Asteroids: { ast_016: 100 },
    }),
  );
  entries[`${prefix}/Generation/generator.json`] = enc.encode(
    JSON.stringify({
      MinAsteroidsInSector: 6,
      MaxAsteroidsInSector: 14,
      RejectionSamples: 12,
      MinDistanceBetweenAsteroids: 80,
      BiomesMapNoiseFrequency: 0.002,
      Biomes: ['bio_016'],
      FallbackBiome: 'bio_016',
    }),
  );

  // 5. Root ships.json (ShipPhysicsSettings)
  entries[`${prefix}/ships.json`] = enc.encode(
    JSON.stringify(
      {
        MaxSpeed: 42,
        MaxAngularSpeed: 1.6,
        LinearDamping: 0.25,
        AngularDamping: 0.4,
        BoardDistance: 3.5,
        LeaveDistance: 5.0,
        FuelPerThrust: 0.002,
        FuelPerTorque: 0.001,
      },
      null,
      2,
    ),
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

  const fieldHelpJson = JSON.stringify({
    version: '0.1.6',
    types: {
      GyroscopeJSON: { Torque: 'Rotational torque output in kNm.' },
      GravityBlackHoleJSON: { Power: 'Overload collapse power threshold.' },
      MobJSON: { Behaviour: 'AI controller archetype.' },
      ShipPhysicsSettings: { MaxSpeed: 'Maximum linear vessel cruise speed (m/s).' },
      StructureJSON: { Size: '3D bounding volume [X, Y, Z].' },
    },
  });

  return { zipBytes, manifestJson, fieldHelpJson };
}

test('Journey 12: Spacebox 0.1.6 Blocks, articulated Security Guard MobPreview HUD, Items/Projectiles, 3D Structures cutaway/slots & Ships inspector work end-to-end with WebGL2', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const { zipBytes, manifestJson, fieldHelpJson } = buildSynthetic016GameSetArchive();

  // Hermetically block all external requests while serving our synthetic 0.1.6 GameSet pack
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/i, async (route) => {
    await route.abort('blockedbyclient');
  });
  await page.route('https://olekkut.github.io/spacebox-gamesets/**', async (route) => {
    const url = route.request().url();
    if (url.endsWith('/manifest.json')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: manifestJson });
      return;
    }
    if (url.endsWith('/field-help.json')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: fieldHelpJson });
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

  await page.goto('/');
  await expect(page.locator('#boot-splash')).toHaveCount(0);

  // Load synthetic 0.1.6 GameSet via File Backstage -> Spacebox Default GameSet
  await page.locator('#btn-file-backstage').click();
  await page.locator('button[data-bs-sample="default"]').click();
  await expect(page.locator('#ov-metric-blocks')).toHaveText('3', { timeout: 20_000 });

  // 1. Spacebox 0.1.6 Blocks: gyroscope, airlock, and Gravity.BlackHole
  await page.locator('#ws-mod #mh-nav button[data-sec="blocks"]').click();
  await expect(page.locator('#mh-sec-blocks')).toBeVisible();
  await expect(page.locator('#mh-sec-blocks canvas').first()).toBeVisible();

  await page.locator('#mh-sec-blocks .blk-row-item', { hasText: 'Ship Gyroscope' }).click();
  await expect(page.locator('#blk-type-select')).toHaveValue('gyroscope');
  await expect(page.locator('#blk-gyro-torque')).toHaveValue('65');
  await page.locator('#blk-gyro-torque').fill('90');
  await page.locator('#blk-gyro-torque').blur();
  await expect(page.locator('#blk-gyro-torque')).toHaveValue('90');

  await page.locator('#mh-sec-blocks .blk-row-item', { hasText: 'Docking Airlock' }).click();
  await expect(page.locator('#blk-type-select')).toHaveValue('airlock');
  await expect(page.locator('#blk-airlock-range')).toHaveValue('3');
  await expect(page.locator('#blk-v016-door-autoclose')).toHaveValue('powered');

  await page.locator('#mh-sec-blocks .blk-row-item', { hasText: 'Gravity Generator' }).click();
  await expect(page.locator('#blk-type-select')).toHaveValue('gravity');
  await expect(page.locator('#blk-bh-enable')).toBeChecked();
  await expect(page.locator('#blk-bh-power')).toHaveValue('9999');
  await expect(page.locator('#blk-bh-exp-radius')).toHaveValue('32');

  // 2. Articulated multi-part Security Guard in Mobs + MobPreview Pose & Variant HUD
  await page.locator('#ws-mod #mh-nav button[data-sec="mobs"]').click();
  await expect(page.locator('#mh-sec-mobs')).toBeVisible();
  await expect(page.locator('#mh-sec-mobs #mo-preview-mount canvas')).toBeVisible();
  await expect(page.locator('#mo-behaviour-sel')).toHaveValue('guard');
  await expect(page.locator('#mh-sec-mobs .mo-part-card')).toHaveCount(2);
  await expect(page.locator('#mh-sec-mobs .mo-variant-card')).toHaveCount(2);
  await expect(page.locator('#mo-sub-Gun-BurstCount')).toHaveValue('4');

  // Exercise MobPreview Pose buttons (Idle / Folded / Open) & Variant selector HUD
  const mobHud = page.locator('#mh-sec-mobs #mob-preview-hud');
  await expect(mobHud).toBeVisible();
  await expect(mobHud.locator('#mob-pose-bar')).toBeVisible();

  const foldedBtn = mobHud.locator('button[data-mob-pose="folded"]');
  await foldedBtn.click();
  await expect(foldedBtn).toHaveClass(/\bon\b/);

  const openBtn = mobHud.locator('button[data-mob-pose="open"]');
  await openBtn.click();
  await expect(openBtn).toHaveClass(/\bon\b/);

  const variantSel = mobHud.locator('#mob-variant-sel');
  await expect(variantSel.locator('option')).toHaveCount(2);
  await variantSel.selectOption('1');
  await expect(variantSel).toHaveValue('1');

  // 3. Spacebox 0.1.6 Items (melee / locator) & Projectiles (Emp + Look)
  await page.locator('#ws-mod #mh-nav button[data-sec="items"]').click();
  await expect(page.locator('#mh-sec-items')).toBeVisible();
  await expect(page.locator('#it-type-sel')).toHaveValue('melee');
  await expect(page.locator('#it-durability-in')).toHaveValue('200');
  await expect(page.locator('#it-mel-damage-in')).toHaveValue('18');

  await page.locator('#mh-sec-items .it-list-card[data-id="station_locator"]').click();
  await expect(page.locator('#it-type-sel')).toHaveValue('locator');
  await expect(page.locator('#it-binds-chk')).toBeChecked();
  await expect(page.locator('#it-loc-range-in')).toHaveValue('12000');

  await page.locator('#ws-mod #mh-nav button[data-sec="projectiles"]').click();
  await expect(page.locator('#mh-sec-projectiles')).toBeVisible();
  await expect(page.locator('#mh-sec-projectiles #pr-preview-mount canvas')).toBeVisible();
  await expect(page.locator('#pr-emp-chk')).toBeChecked();
  await expect(page.locator('#pr-emp-stun-in')).toHaveValue('4');
  await expect(page.locator('#pr-emp-drain-in')).toHaveValue('35');
  await expect(page.locator('#pr-look-in')).toHaveValue('swarm_needle');
  await expect(page.locator('#mh-sec-projectiles .pr-hud')).toContainText('EMP 4s');
  await expect(page.locator('#mh-sec-projectiles .pr-hud')).toContainText('Look: swarm_needle');

  // 4. Generation > Structures + 3D StructurePreview cutaway & connector slots
  await page.locator('#ws-mod #mh-nav button[data-sec="generation"]').click();
  await expect(page.locator('#mh-sec-generation')).toBeVisible();
  await page.locator('#mh-sec-generation #gen-tab-structures').click();

  await expect(page.locator('#mh-sec-generation #gen-str-preview-mount canvas')).toBeVisible();
  await expect(page.locator('#gen-str-valid-badge')).toHaveText('Valid RLE');
  await expect(page.locator('#gen-str-yslice-val')).toHaveText('3/3');

  const ySlice = page.locator('#gen-str-yslice');
  await ySlice.fill('1');
  await ySlice.dispatchEvent('input');
  await expect(page.locator('#gen-str-yslice-val')).toHaveText('2/3');

  const slotsChk = page.locator('#gen-str-chk-slots');
  await expect(slotsChk).toBeChecked();
  await slotsChk.uncheck();
  await expect(slotsChk).not.toBeChecked();
  await slotsChk.check();
  await expect(slotsChk).toBeChecked();

  await page.locator('#gen-str-add-slot').click();
  await expect(page.locator('#mh-sec-generation [data-str-slot-pool]')).toHaveCount(2);

  // 5. Ships (ships.json — ShipPhysicsSettings) inspector & Undo
  await page.locator('#ws-mod #mh-nav button[data-sec="ships"]').click();
  await expect(page.locator('#mh-sec-ships #ships-cfg-root')).toBeVisible();
  await expect(page.locator('#ships-cfg-valid-badge')).toHaveText('Clean');
  await expect(page.locator('#ships-tel-speed')).toHaveText('42 m/s');

  const maxSpeedIn = page.locator('#ships-field-MaxSpeed');
  await maxSpeedIn.fill('55');
  await maxSpeedIn.blur();
  await expect(page.locator('#ships-tel-speed')).toHaveText('55 m/s');

  await page.locator('#ships-cfg-undo-btn').click();
  await expect(page.locator('#ships-tel-speed')).toHaveText('42 m/s');
});
