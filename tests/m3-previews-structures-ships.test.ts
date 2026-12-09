import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { installMockDom } from './helpers/mock-dom';
import { local } from './local-paths';
import {
  colorForPaletteBlock,
  createBlankStructurePiece,
  createBlankStructurePool,
  decodeStructureBlocksRle,
  encodeStructureBlocksRle,
  extractStructureVoxels,
  parseStructureEntry,
  resizeStructureBlocksRle,
  serializeStructureEntry,
  structureGroupFromPath,
  validateStructureEntry,
} from '../src/core/structures';
import {
  DEFAULT_SHIP_PHYSICS,
  SHIP_PHYSICS_FIELDS,
  createDefaultShipPhysics,
  parseShipPhysicsJson,
  serializeShipPhysicsJson,
  validateShipPhysics,
} from '../src/core/ships-config';
import type { MobJSON } from '../src/core/mobs';
import { MobPreview, type MobPartSpec, type MobVariantSpec } from '../src/ui/preview/mob-preview';
import { StructurePreview } from '../src/ui/preview/structure-preview';
import { GenerationPanel } from '../src/ui/panels/generation-panel';
import { ShipsConfigPanel } from '../src/ui/panels/ships-config-panel';
import { OverviewPanel } from '../src/ui/panels/overview-panel';
import { AllFilesPanel } from '../src/ui/panels/all-files-panel';
import { ModPackHubPanel, type ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { StudioStore, setAutosaveEnabled } from '../src/ui/studio-store';
import {
  createStudioContext,
  effectiveStudioBlockType,
  getStudioAvailableBlockTypes,
  renderStudioShell,
} from '../src/ui/studio/studio-state-and-shell';
import { bindBlockExplorerAndIo, createStudioBlockPropsPanel, renderMeta } from '../src/ui/studio/block-explorer-and-io';
import { mountPanel } from '../src/ui/workspace/panel';

const UNIT_CUBE_OBJ = [
  'v -0.3 -0.3 -0.3',
  'v  0.3 -0.3 -0.3',
  'v  0.3  0.3 -0.3',
  'v -0.3  0.3 -0.3',
  'v -0.3 -0.3  0.3',
  'v  0.3 -0.3  0.3',
  'v  0.3  0.3  0.3',
  'v -0.3  0.3  0.3',
  'f 1 2 3',
  'f 1 3 4',
  'f 5 6 7',
  'f 5 7 8',
].join('\n');

const LIMB_OBJ = [
  'v -0.05 -0.05  0.0',
  'v  0.05 -0.05  0.0',
  'v  0.05  0.05  0.4',
  'v -0.05  0.05  0.4',
  'f 1 2 3',
  'f 1 3 4',
].join('\n');

function walkJsonFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkJsonFiles(full));
    } else if (name.endsWith('.json')) {
      out.push(full);
    }
  }
  return out.sort();
}

describe('Milestone 3: Structures, ShipPhysicsSettings, Multi-Part MobPreview, 3D Studio 0.1.6 Types & Presets/Languages', () => {
  let cleanupDom: () => void;
  let storageMap: Map<string, string>;
  let trackedStores: StudioStore[];

  const hubCallbacks: ModHubCallbacks = {
    onStatus: () => {},
    onError: () => {},
    onOpenInStudio: () => {},
    onOpenInShips: () => {},
  };

  beforeEach(() => {
    cleanupDom = installMockDom();
    const docWithById = document as Document & {
      getElementById?: (id: string) => HTMLElement | null;
    };
    if (typeof docWithById.getElementById !== 'function') {
      docWithById.getElementById = (id: string) =>
        document.querySelector<HTMLElement>(`#${id}`);
    }
    storageMap = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (storageMap.has(k) ? storageMap.get(k)! : null),
      setItem: (k: string, v: string) => {
        storageMap.set(k, String(v));
      },
      removeItem: (k: string) => {
        storageMap.delete(k);
      },
      clear: () => {
        storageMap.clear();
      },
    });
    setAutosaveEnabled(false);
    trackedStores = [];
  });

  afterEach(() => {
    for (const st of trackedStores) {
      if (st.autosaveTimer) {
        clearTimeout(st.autosaveTimer);
        st.autosaveTimer = null;
      }
      st.cancelBackground();
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    cleanupDom();
  });

  const makeStore = (): StudioStore => {
    const s = new StudioStore();
    trackedStores.push(s);
    return s;
  };

  it('1. R3-pure structures.ts decodes/encodes RLE voxels, extracts x+z*sx+y*sx*sz coordinates, resizes, validates, and preserves custom fields', () => {
    const rawPiece: Record<string, unknown> = {
      Id: 'outpost_cap',
      Size: [2, 6, 5],
      Anchor: [0, 1, 2],
      Underlay: 'concrete',
      Palette: [
        { Block: 'heavy_rock_bricks', Chance: 90, Otherwise: 'heavy_rock' },
        { Block: 'slim_iron_door', Direction: 'Left' },
        { Block: 'air' },
      ],
      Slots: [{ Position: [2, 1, 2], Pool: 'outpost_wings', Turn: 1 }],
      Blocks: '0x14 1 0x9 2 0x9 2 0x9 2 0x15',
      CustomAuthorTag: 'orbital_architect',
    };

    const parsed = parseStructureEntry('abandoned_outpost/outpost_cap.json', rawPiece);
    expect(parsed.kind).toBe('piece');
    if (parsed.kind !== 'piece') throw new Error('expected piece');

    expect(parsed.group).toBe('abandoned_outpost');
    expect(structureGroupFromPath('Pools/outpost_deep.json')).toBe('Pools');
    expect(parsed.size).toEqual([2, 6, 5]);
    expect(parsed.anchor).toEqual([0, 1, 2]);
    expect(parsed.underlay).toBe('concrete');
    expect(validateStructureEntry(parsed)).toEqual([]);

    const decoded = decodeStructureBlocksRle(parsed.blocksRle, 60);
    expect(decoded.length).toBe(60);
    expect(encodeStructureBlocksRle(decoded)).toBe('0x14 1 0x9 2 0x9 2 0x9 2 0x15');
    // Passthrough '.' voxels round-trip cleanly as -1
    const withPassthrough = decodeStructureBlocksRle('.x4 0x2 . 1');
    expect(Array.from(withPassthrough)).toEqual([-1, -1, -1, -1, 0, 0, -1, 1]);
    expect(encodeStructureBlocksRle(withPassthrough)).toBe('.x4 0x2 . 1');

    // Index 14 in [2, 6, 5] corresponds to x=0, y=1, z=2 (the exact Anchor where slim_iron_door sits)
    const voxels = extractStructureVoxels(parsed, { cullInterior: false });
    const doorVoxel = voxels.find((v) => v.paletteIndex === 1);
    expect(doorVoxel).toBeDefined();
    expect([doorVoxel?.x, doorVoxel?.y, doorVoxel?.z]).toEqual([0, 1, 2]);
    expect(voxels.some((v) => v.blockId === 'air')).toBe(false);

    // Y cutaway slice maxY=0 keeps only floor y=0 voxels
    const floorOnly = extractStructureVoxels(parsed, { cullInterior: false, maxY: 0 });
    expect(floorOnly.every((v) => v.y === 0)).toBe(true);
    expect(floorOnly.length).toBe(10);

    // Resize preserves existing coordinates and updates RLE volume cleanly
    const resizedRle = resizeStructureBlocksRle(parsed.blocksRle, [2, 6, 5], [3, 6, 5], 2);
    expect(decodeStructureBlocksRle(resizedRle).length).toBe(90);

    // Lossless serialization keeps CustomAuthorTag
    const roundTripped = serializeStructureEntry(parsed);
    expect(roundTripped.CustomAuthorTag).toBe('orbital_architect');
    expect(roundTripped.Blocks).toBe('0x14 1 0x9 2 0x9 2 0x9 2 0x15');
    expect(colorForPaletteBlock('slim_iron_door', 1).length).toBe(3);

    // Pool parsing, validation, and lossless serialization
    const pool = parseStructureEntry('Pools/outpost_deep.json', {
      Pieces: [
        { Structure: 'outpost_quarters', Weight: 2, MaxPerLayout: 1 },
        { Structure: '', Weight: 3 },
      ],
      Fallback: 'outpost_cap',
      CustomPoolNote: 'deep_wing',
    });
    expect(pool.kind).toBe('pool');
    expect(validateStructureEntry(pool)).toEqual([]);
    const poolOut = serializeStructureEntry(pool);
    expect(poolOut.Fallback).toBe('outpost_cap');
    expect(poolOut.CustomPoolNote).toBe('deep_wing');
  });

  it('2. R3-pure ships-config.ts parses, validates, and losslessly serializes ShipPhysicsSettings', () => {
    expect(SHIP_PHYSICS_FIELDS.length).toBe(13);
    const defaults = createDefaultShipPhysics();
    expect(defaults.MaxSpeed).toBe(DEFAULT_SHIP_PHYSICS.MaxSpeed);
    expect(defaults.FuelPerThrust).toBe(0.0058);
    expect(validateShipPhysics(defaults)).toEqual([]);

    const parsed = parseShipPhysicsJson({
      MaxSpeed: 65,
      AngularDrag: 0.45,
      CustomThrusterCurve: 'quadratic',
    });
    expect(parsed.MaxSpeed).toBe(65);
    expect(parsed.AngularDrag).toBe(0.45);
    expect(parsed.MaxAngularSpeed).toBe(1.5);
    expect(parsed.CustomThrusterCurve).toBe('quadratic');

    const serialized = serializeShipPhysicsJson(parsed);
    expect(serialized.MaxSpeed).toBe(65);
    expect(serialized.CustomThrusterCurve).toBe('quadratic');

    const badIssues = validateShipPhysics({
      ...defaults,
      MaxSpeed: 0,
      CollisionBounce: 1.5,
      BoardDistance: 8,
      LeaveDistance: 3,
    });
    expect(badIssues.length).toBe(3);
  });

  it('3. MobPreview attaches multi-part .obj limbs at Pivot, switches Idle / Folded / Open poses, and switches Variants[]', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const enc = new TextEncoder();
    const assetMap = new Map<string, Uint8Array>([
      ['Resources/Models/Mobs/guard_body.obj', enc.encode(UNIT_CUBE_OBJ)],
      ['Resources/Models/Mobs/guard_tentacles.obj', enc.encode(UNIT_CUBE_OBJ)],
      ['Resources/Models/Mobs/guard_arm_l.obj', enc.encode(LIMB_OBJ)],
      ['Resources/Models/Mobs/guard_arm_r.obj', enc.encode(LIMB_OBJ)],
      ['Resources/Models/Mobs/guard_tentacle.obj', enc.encode(LIMB_OBJ)],
    ]);

    const parts: MobPartSpec[] = [
      {
        Model: 'Resources/Models/Mobs/guard_arm_l.obj',
        Pivot: { X: 0.34, Y: -0.02, Z: 0.02 },
        FoldedOffset: { X: -0.02, Y: -0.02, Z: -0.14 },
        FoldedRotation: { X: 22, Y: 0, Z: 0 },
        OpenRotation: { X: -30, Y: 0, Z: 0 },
      },
      {
        Model: 'Resources/Models/Mobs/guard_arm_r.obj',
        Pivot: { X: -0.34, Y: -0.02, Z: 0.02 },
        FoldedOffset: { X: 0.02, Y: -0.02, Z: -0.14 },
        FoldedRotation: { X: 22, Y: 0, Z: 0 },
        OpenRotation: { X: -30, Y: 0, Z: 0 },
      },
    ];
    const variants: MobVariantSpec[] = [
      { Model: 'Resources/Models/Mobs/guard_body.obj', Weight: 1 },
      {
        Model: 'Resources/Models/Mobs/guard_tentacles.obj',
        Weight: 1,
        Parts: [
          {
            Model: 'Resources/Models/Mobs/guard_tentacle.obj',
            Pivot: { X: -0.12, Y: -0.21, Z: 0.2 },
            FoldedOffset: { X: 0, Y: 0.15, Z: 0 },
            FoldedRotation: { X: 90, Y: 0, Z: 0 },
            Trigger: 'hang',
          },
          {
            Model: 'Resources/Models/Mobs/guard_tentacle.obj',
            Pivot: { X: 0.12, Y: -0.21, Z: 0.2 },
            FoldedOffset: { X: 0, Y: 0.15, Z: 0 },
            FoldedRotation: { X: 90, Y: 0, Z: 0 },
            Trigger: 'hang',
          },
          {
            Model: 'Resources/Models/Mobs/guard_tentacle.obj',
            Pivot: { X: 0, Y: -0.21, Z: -0.2 },
            FoldedOffset: { X: 0, Y: 0.15, Z: 0 },
            FoldedRotation: { X: 90, Y: 0, Z: 0 },
            Trigger: 'hang',
          },
        ],
      },
    ];

    const guardMob: MobJSON & { Parts: MobPartSpec[]; Variants: MobVariantSpec[] } = {
      Id: 'security_guard',
      Name: 'Security Guard',
      Behaviour: 'parasite',
      Model: 'Resources/Models/Mobs/guard_body.obj',
      Texture: 'Resources/Textures/Mobs/guard.png',
      Health: 120,
      Parts: parts,
      Variants: variants,
    };

    const preview = new MobPreview(container, { assetMap });
    preview.setMob(guardMob, UNIT_CUBE_OBJ);
    preview.tick(0.016);

    // Variant 0 inherits mob.Parts (2 arms) and renders HUD overlay with Pose + Variant controls
    expect(preview.getAttachedPartCount()).toBe(2);
    expect(preview.getPartPose()).toBe('idle');
    expect(container.querySelector('#mob-pose-bar')).not.toBeNull();
    expect(container.querySelector('#mob-variant-sel')).not.toBeNull();

    // Switch pose via HUD button -> Folded / Closed & Open
    container.querySelector<HTMLButtonElement>('button[data-mob-pose="folded"]')?.click();
    expect(preview.getPartPose()).toBe('folded');
    container.querySelector<HTMLButtonElement>('button[data-mob-pose="open"]')?.click();
    expect(preview.getPartPose()).toBe('open');

    // Switch to Variant 1 -> rebuilds with 3 tentacles
    const varSel = container.querySelector<HTMLSelectElement>('#mob-variant-sel');
    expect(varSel).not.toBeNull();
    if (varSel) {
      varSel.value = '1';
      varSel.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    expect(preview.getVariantIndex()).toBe(1);
    expect(preview.getAttachedPartCount()).toBe(3);

    preview.dispose();
    expect(preview.isDisposed).toBe(true);
    expect(container.querySelector('#mob-preview-hud')).toBeNull();
  });

  it('4. StructurePreview & GenerationPanel > Structures subtab browse, create, edit, resize, slice, and undo structures/pools', () => {
    const store = makeStore();
    const enc = new TextEncoder();
    const capPiece = createBlankStructurePiece('outpost_cap', 'abandoned_outpost');
    const wingPool = createBlankStructurePool('outpost_wings');
    store.setRawFile(
      `Structures/${capPiece.relPath}`,
      enc.encode(JSON.stringify(serializeStructureEntry(capPiece), null, 2)),
      { markDirty: false },
    );
    store.setRawFile(
      `Structures/${wingPool.relPath}`,
      enc.encode(JSON.stringify(serializeStructureEntry(wingPool), null, 2)),
      { markDirty: false },
    );

    // Direct StructurePreview verification
    const prevHost = document.createElement('div');
    const strPrev = new StructurePreview(prevHost);
    strPrev.setPiece(capPiece);
    expect(strPrev.getStats().size).toEqual([5, 4, 5]);
    expect(strPrev.getStats().voxelCount).toBe(26);
    expect(strPrev.getStats().slotCount).toBe(1);
    expect(strPrev.getStats().hasAnchor).toBe(true);
    strPrev.setOptions({ maxY: 0, wireframe: true });
    expect(strPrev.getStats().voxelCount).toBe(25);
    strPrev.destroy();

    // GenerationPanel > Structures subtab workflow
    const host = document.createElement('div');
    document.body.appendChild(host);
    const panel = new GenerationPanel(host, store, hubCallbacks);
    panel.mount();

    host.querySelector<HTMLButtonElement>('#gen-tab-structures')?.click();
    expect(host.querySelector('#gen-structures-root')).not.toBeNull();
    expect(host.querySelectorAll('.gen-str-row').length).toBe(2);

    // Resize piece X from 5 -> 6 and verify valid RLE badge stays green
    const sxIn = host.querySelector<HTMLInputElement>('#gen-str-sx');
    expect(sxIn?.value).toBe('5');
    if (sxIn) {
      sxIn.value = '6';
      sxIn.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    expect(host.querySelector('#gen-str-valid-badge')?.textContent).toContain('Valid RLE');
    expect(host.querySelector<HTMLInputElement>('#gen-str-sx')?.value).toBe('6');

    // Undo resize -> restores X = 5
    host.querySelector<HTMLButtonElement>('#gen-str-undo-btn')?.click();
    expect(host.querySelector<HTMLInputElement>('#gen-str-sx')?.value).toBe('5');

    // Create a new piece and a new pool via toolbar buttons
    host.querySelector<HTMLButtonElement>('#gen-str-new-piece')?.click();
    expect(host.querySelectorAll('.gen-str-row').length).toBe(3);
    host.querySelector<HTMLButtonElement>('#gen-str-new-pool')?.click();
    expect(host.querySelectorAll('.gen-str-row').length).toBe(4);
    expect(host.querySelector('#gen-str-pool-fallback')).not.toBeNull();

    panel.destroy();
  });

  it('5. ModPackHubPanel mounts ShipsConfigPanel (ships.json), and OverviewPanel + AllFilesPanel surface Presets & Languages', () => {
    const store = makeStore();
    const enc = new TextEncoder();

    store.setRawFile(
      'Presets/classic/classic.json',
      enc.encode(
        JSON.stringify({
          Id: 'classic',
          Name: 'Classic Survival',
          Description: 'Standard asteroid start.',
          Icon: 'classic.png',
          Recommended: true,
          Order: 0,
          GameMode: 'survival',
          Start: 'asteroid',
        }),
      ),
      { markDirty: false },
    );
    store.setRawFile('Presets/classic/classic.png', new Uint8Array([137, 80, 78, 71]), { markDirty: false });
    store.setRawFile(
      'Languages/de/blocks.json',
      enc.encode(JSON.stringify({ iron_block: 'Eisenblock', airlock: 'Luftschleuse' })),
      { markDirty: false },
    );
    store.setRawFile(
      'Languages/ru/items.json',
      enc.encode(JSON.stringify({ pistol: 'Пистолет' })),
      { markDirty: false },
    );

    const hubRoot = document.createElement('div');
    document.body.appendChild(hubRoot);
    const hub = new ModPackHubPanel(hubRoot, store, hubCallbacks);
    hub.mount('ships');

    // Initially no ships.json -> create button renders and creates ships.json with 0.1.6 defaults
    const createBtn = hubRoot.querySelector<HTMLButtonElement>('#ships-cfg-create-btn');
    expect(createBtn).not.toBeNull();
    createBtn?.click();

    const maxSpeedIn = hubRoot.querySelector<HTMLInputElement>('#ships-field-MaxSpeed');
    expect(maxSpeedIn).not.toBeNull();
    expect(maxSpeedIn?.value).toBe('40');

    // Edit MaxSpeed -> updates derived telemetry, then Undo restores 40
    if (maxSpeedIn) {
      maxSpeedIn.value = '72';
      maxSpeedIn.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    expect(hubRoot.querySelector('#ships-tel-speed')?.textContent).toContain('72 m/s');

    store.undo();
    expect(hubRoot.querySelector<HTMLInputElement>('#ships-field-MaxSpeed')?.value).toBe('40');

    // OverviewPanel surfaces Start Presets & Localization Packs
    const ovHost = document.createElement('div');
    document.body.appendChild(ovHost);
    const overview = new OverviewPanel(ovHost, store, hubCallbacks);
    overview.mount();
    expect(ovHost.querySelector('#ov-metric-presets')?.textContent).toBe('1');
    expect(ovHost.querySelector('#ov-metric-languages')?.textContent).toBe('2');
    expect(ovHost.querySelector('#ov-presets-section')?.textContent).toContain('Classic Survival');
    expect(ovHost.querySelector('#ov-languages-section')?.textContent).toContain('blocks.json');

    // AllFilesPanel lists ships.json, Presets/classic/classic.json, and Languages/*/*.json
    const filesHost = document.createElement('div');
    document.body.appendChild(filesHost);
    const allFiles = new AllFilesPanel(filesHost, store, hubCallbacks);
    allFiles.render();
    expect(filesHost.textContent).toContain('ships.json');
    expect(filesHost.textContent).toContain('Presets');
    expect(filesHost.textContent).toContain('Languages');

    allFiles.destroy();
    overview.destroy();
    hub.destroy();
  });

  it('6. 3D Studio Spacebox Block inspector exposes all 0.1.6 block types and preserves 0.1.6 sections in Raw JSON', () => {
    const store = makeStore();
    store.setTargetVersion('0.1.6');
    store.project.meta.rawType = 'airlock';
    store.project.meta.rawBlockJson = {
      ID: store.project.meta.blockId,
      Type: 'airlock',
      Airlock: { CycleDuration: 2.5, VentParticles: true },
      Components: ['power_consumer'],
    };

    const studioRoot = document.createElement('div');
    document.body.appendChild(studioRoot);
    const ctx = createStudioContext(studioRoot, store, {
      onOpenModPack: () => {},
      onAddToPalette: () => {},
      onStatus: () => {},
      onError: () => {},
      onClose: () => {},
    });
    renderStudioShell(ctx);
    bindBlockExplorerAndIo(ctx);
    ctx.blockPropsPanel = mountPanel(createStudioBlockPropsPanel(ctx), studioRoot.querySelector<HTMLElement>('#st-blockdef-box')!);
    renderMeta(ctx);
    const rawToggle = studioRoot.querySelector<HTMLInputElement>('#st-raw-toggle')!;
    rawToggle.checked = true;
    rawToggle.dispatchEvent({ type: 'change' } as unknown as Event);

    const available = getStudioAvailableBlockTypes(ctx);
    for (const expected016 of [
      'airlock',
      'assembler',
      'bait',
      'block',
      'charger',
      'fuelport',
      'gyroscope',
      'modular',
      'neonsign',
      'repairbench',
      'repellent',
      'sorter',
      'spotlight',
      'tank',
      'vent',
      'waypointbeacon',
    ]) {
      expect(available).toContain(expected016);
    }

    const typeSel = studioRoot.querySelector<HTMLSelectElement>('#st-type');
    expect(typeSel?.value).toBe('airlock');
    expect(effectiveStudioBlockType(store.project.meta, '0.1.6')).toBe('airlock');
    expect(studioRoot.querySelector('#st-raw-json')?.textContent).toContain('Airlock');
    expect(studioRoot.querySelector('#st-raw-json')?.textContent).toContain('CycleDuration');

    // Change block type to gyroscope -> updates rawType & rawBlockJson.Type while preserving extra 0.1.6 sections
    if (typeSel) {
      typeSel.value = 'gyroscope';
      typeSel.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    expect(store.project.meta.rawType).toBe('gyroscope');
    expect(studioRoot.querySelector('#st-raw-json')?.textContent).toContain('gyroscope');
    expect(studioRoot.querySelector('#st-raw-json')?.textContent).toContain('CycleDuration');
  });

  it.skipIf(!local.gameSet016)(
    '7. [Fixture 0.1.6] Parses & round-trips all 178 official Structures, ships.json, and multi-part Security Guard / Mineral Parasite',
    () => {
      const gs016 = local.gameSet016!;
      const structRoot = join(gs016, 'Structures');
      const allJsonPaths = walkJsonFiles(structRoot);
      expect(allJsonPaths.length).toBe(178);

      let pieceCount = 0;
      let poolCount = 0;
      for (const fullPath of allJsonPaths) {
        const rel = relative(structRoot, fullPath).replace(/\\/g, '/');
        const raw = JSON.parse(readFileSync(fullPath, 'utf8')) as Record<string, unknown>;
        const parsed = parseStructureEntry(rel, raw);
        expect(validateStructureEntry(parsed)).toEqual([]);
        if (parsed.kind === 'piece') {
          pieceCount++;
          const decoded = decodeStructureBlocksRle(parsed.blocksRle);
          expect(decoded.length).toBe(parsed.size[0] * parsed.size[1] * parsed.size[2]);
          expect(encodeStructureBlocksRle(decoded)).toBe(parsed.blocksRle.trim().replace(/\s+/g, ' '));
        } else {
          poolCount++;
        }
        const reserialized = serializeStructureEntry(parsed);
        expect(reserialized).toEqual(raw);
      }
      expect(pieceCount).toBe(160);
      expect(poolCount).toBe(18);

      // Official 0.1.6 ships.json
      const shipsRaw = JSON.parse(readFileSync(join(gs016, 'ships.json'), 'utf8')) as Record<string, unknown>;
      const shipsParsed = parseShipPhysicsJson(shipsRaw);
      expect(validateShipPhysics(shipsParsed)).toEqual([]);
      expect(serializeShipPhysicsJson(shipsParsed)).toEqual(shipsRaw);

      // Official 0.1.6 multi-part Security Guard & Mineral Parasite in MobPreview
      const installRoot = join(gs016, '..', '..', '..');
      const resolveReal = (relPath: string): Uint8Array | undefined => {
        const full = join(installRoot, relPath);
        return existsSync(full) ? new Uint8Array(readFileSync(full)) : undefined;
      };
      const guardJson = JSON.parse(readFileSync(join(gs016, 'Mobs', 'security_guard.json'), 'utf8')) as MobJSON;
      const parasiteJson = JSON.parse(readFileSync(join(gs016, 'Mobs', 'mineral_parasite.json'), 'utf8')) as MobJSON;

      const mountEl = document.createElement('div');
      const mp = new MobPreview(mountEl, { resolveAsset: resolveReal });
      mp.setMob(guardJson);
      expect(mp.getAttachedPartCount()).toBe(2);
      mp.setVariantIndex(1);
      expect(mp.getAttachedPartCount()).toBe(4);
      mp.setPartPose('folded');
      expect(mp.getPartPose()).toBe('folded');

      mp.setMob(parasiteJson);
      expect(mp.getAttachedPartCount()).toBe(10);
      mp.setPartPose('open');
      expect(mp.getPartPose()).toBe('open');
      mp.dispose();
    },
  );
});
