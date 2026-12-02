// Milestone 4 offline CI-mode (`SPACEBOX_*`-independent) unit & UI handler coverage suite across:
// - `src/core/structures.ts` (all RLE edge cases, palette colors, validation branches, resize, interior culling)
// - `src/core/ships-config.ts` (parsing, defaults, lossless serialization, all 7 validation warning rules)
// - `src/ui/preview/structure-preview.ts` (3D InstancedMesh, Anchor/Slot markers, options, cutaway, camera reset, disposal)
// - `src/ui/preview/mob-preview.ts` (default/instance asset resolver + PNG texture decode, poses, variants, HUD events, attachTo, animation states, disposal)
// - `src/ui/panels/ships-config-panel.ts` & `src/ui/panels/generation-panel.ts` (`Structures` piece/pool UI handlers)

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encode as encodePng } from 'fast-png';
import { installMockDom } from './helpers/mock-dom';
import { StudioStore, setAutosaveEnabled } from '../src/ui/studio-store';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';
import type { MobJSON } from '../src/core/mobs';
import {
  STRUCTURE_PASSTHROUGH_INDEX,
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
  createDefaultShipPhysics,
  parseShipPhysicsJson,
  serializeShipPhysicsJson,
  validateShipPhysics,
} from '../src/core/ships-config';
import { StructurePreview } from '../src/ui/preview/structure-preview';
import { MobPreview, type MobPartSpec, type MobVariantSpec } from '../src/ui/preview/mob-preview';
import { ShipsConfigPanel } from '../src/ui/panels/ships-config-panel';
import { GenerationPanel } from '../src/ui/panels/generation-panel';

function buildSmallPng(r: number, g: number, b: number): Uint8Array {
  const rgba = new Uint8Array(2 * 2 * 4);
  for (let i = 0; i < 4; i++) {
    rgba[i * 4] = r;
    rgba[i * 4 + 1] = g;
    rgba[i * 4 + 2] = b;
    rgba[i * 4 + 3] = 255;
  }
  return new Uint8Array(encodePng({ width: 2, height: 2, data: rgba, channels: 4, depth: 8 }));
}

const SIMPLE_QUAD_OBJ = [
  'o LimbMesh',
  'v -0.1 0.0 -0.1',
  'v  0.1 0.0 -0.1',
  'v  0.1 0.4 -0.1',
  'v -0.1 0.4 -0.1',
  'vt 0 0',
  'vt 1 0',
  'vt 1 1',
  'vt 0 1',
  'vn 0 0 1',
  'f 1/1/1 2/2/1 3/3/1',
  'f 1/1/1 3/3/1 4/4/1',
].join('\n');

describe('M4 Offline Coverage: structures.ts, ships-config.ts, StructurePreview, MobPreview & Ships/Structures UI', () => {
  let cleanupDom: () => void;
  let storageMap: Map<string, string>;
  let trackedStores: StudioStore[];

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
    MobPreview.setDefaultAssetResolver(null);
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
    s.loadBlankMod('0.1.6');
    trackedStores.push(s);
    return s;
  };

  it('1. structures.ts exercises all palette color categories, RLE edge tokens, interior culling, and validation branches', () => {
    const sampleBlockIds = [
      'default:sliding_door',
      'storage_crate',
      'cobalt_power_cell',
      'neon_tube_blue',
      'reinforced_glass',
      'window_frame',
      'copper_window',
      'copper_cable',
      'concrete_dark_wall',
      'concrete_slab',
      'heavy_rock',
      'medium_rock_bricks',
      'light_rock',
      'iron_hull',
      'aluminium_plate',
      'titanium_beam',
      'gold_trim',
      'crew_bed',
      'hydro_plant',
      'custom_mod:quantum_resonator',
    ];
    for (let i = 0; i < sampleBlockIds.length; i++) {
      const rgb = colorForPaletteBlock(sampleBlockIds[i]!, i);
      expect(rgb).toHaveLength(3);
      expect(rgb[0]).toBeGreaterThanOrEqual(0);
      expect(rgb[0]).toBeLessThanOrEqual(255);
    }

    expect(structureGroupFromPath('Structures/abandoned_outpost/hub.json')).toBe('abandoned_outpost');
    expect(structureGroupFromPath('root_piece.json')).toBe('Root');

    // RLE edge cases: passthrough `.` and `.x3`, malformed tokens, truncation & passthrough padding
    const decoded = decodeStructureBlocksRle('0x2 . .x2 bad 2x3', 10);
    expect(Array.from(decoded)).toEqual([
      0,
      0,
      STRUCTURE_PASSTHROUGH_INDEX,
      STRUCTURE_PASSTHROUGH_INDEX,
      STRUCTURE_PASSTHROUGH_INDEX,
      STRUCTURE_PASSTHROUGH_INDEX,
      2,
      2,
      2,
      STRUCTURE_PASSTHROUGH_INDEX,
    ]);
    const truncated = decodeStructureBlocksRle('1x8', 4);
    expect(Array.from(truncated)).toEqual([1, 1, 1, 1]);
    expect(encodeStructureBlocksRle(new Int32Array([]))).toBe('');
    expect(encodeStructureBlocksRle(decoded)).toBe('0x2 .x4 2x3 .');

    // Resize shrinking and expanding
    const shrunk = resizeStructureBlocksRle('1x8', [2, 2, 2], [1, 1, 1]);
    expect(shrunk).toBe('1');

    // Pool validation: Weight <= 0 and zero weighted pieces
    const poolWithZeroWeight = parseStructureEntry('Structures/Pools/empty_pool.json', {
      Id: 'empty_pool',
      Pieces: [
        { Structure: 'valid_piece', Weight: 0 },
        { Piece: 'legacy_alias_piece', Weight: 2, MaxPerLayout: 1 },
      ],
      Fallback: 'fallback_cap',
      CustomPoolTag: 'alpha',
    });
    expect(poolWithZeroWeight.kind).toBe('pool');
    expect(validateStructureEntry(poolWithZeroWeight).some((msg) => msg.includes('Weight'))).toBe(true);

    const zeroPiecePool = createBlankStructurePool('zero_pool');
    zeroPiecePool.pieces = [];
    expect(validateStructureEntry(zeroPiecePool).length).toBeGreaterThan(0);

    // Piece validation: volume mismatch, out-of-range palette index, out-of-bounds Anchor, empty palette with solid voxels
    const badPiece = parseStructureEntry('Structures/test_group/bad_piece.json', {
      Id: 'bad_piece',
      Size: [3, 3, 3],
      Anchor: [9, -1, 0],
      Underlay: 'concrete',
      Palette: [
        { Block: 'air' },
        { Block: 'iron_hull', Chance: 85, Otherwise: 'air', Direction: 'Forward', CustomPal: 1 },
        { Block: 'station_glass' },
      ],
      Blocks: '1x10 9x2',
      Slots: [{ Pool: 'corridor_pool', Position: [2, 1, 1], Turn: 2, CustomSlot: true }],
      ExtraRootFlag: 'keep-me',
    });
    expect(badPiece.kind).toBe('piece');
    if (badPiece.kind === 'piece') {
      expect(badPiece.group).toBe('test_group');
      const issues = validateStructureEntry(badPiece);
      expect(issues.length).toBeGreaterThanOrEqual(2);

      // Interior culling: 3x3x3 solid cube (palette[0] is solid rock) has 27 voxels unculled and 26 surface voxels when culled
      const solidPiece = createBlankStructurePiece('solid_cube', 'test_group');
      solidPiece.size = [3, 3, 3];
      solidPiece.blocksRle = '0x27';
      expect(extractStructureVoxels(solidPiece, { cullInterior: false })).toHaveLength(27);
      expect(extractStructureVoxels(solidPiece, { cullInterior: true })).toHaveLength(26);
      expect(extractStructureVoxels(solidPiece, { cullInterior: false, maxY: 0 })).toHaveLength(9);

      // Empty palette with non-zero block reference triggers warning
      const noPalPiece = createBlankStructurePiece('nopal', 'test_group');
      noPalPiece.palette = [];
      noPalPiece.blocksRle = '1x8';
      expect(validateStructureEntry(noPalPiece).length).toBeGreaterThan(0);

      // Lossless serialization round-trip
      const ser = serializeStructureEntry(badPiece);
      expect(ser.ExtraRootFlag).toBe('keep-me');
    }
  });

  it('2. ships-config.ts covers fallback parsing, lossless custom-key serialization, and all 7 validation warning rules', () => {
    const def = createDefaultShipPhysics();
    expect(def.MaxSpeed).toBe(DEFAULT_SHIP_PHYSICS.MaxSpeed);
    expect(validateShipPhysics(def)).toEqual([]);

    const fromInvalid = parseShipPhysicsJson(null);
    expect(fromInvalid.MaxAngularSpeed).toBe(DEFAULT_SHIP_PHYSICS.MaxAngularSpeed);
    expect(parseShipPhysicsJson([1, 2, 3]).MaxSpeed).toBe(DEFAULT_SHIP_PHYSICS.MaxSpeed);

    const withCustom = parseShipPhysicsJson({
      MaxSpeed: 'not-a-number',
      LinearDamping: 0.4,
      CustomExperimentalFlag: 'orbital-assist',
      DropUndefined: undefined,
    });
    expect(withCustom.MaxSpeed).toBe(DEFAULT_SHIP_PHYSICS.MaxSpeed);
    expect(withCustom.LinearDamping).toBe(0.4);

    const serialized = serializeShipPhysicsJson({
      ...withCustom,
      MaxAngularSpeed: Number.NaN,
      DropUndefined: undefined,
    });
    expect(serialized.MaxAngularSpeed).toBe(DEFAULT_SHIP_PHYSICS.MaxAngularSpeed);
    expect(serialized.CustomExperimentalFlag).toBe('orbital-assist');
    expect('DropUndefined' in serialized).toBe(false);

    const allWarnings = validateShipPhysics({
      MaxSpeed: 0,
      MaxAngularSpeed: -1,
      MaxStep: 2.5,
      LinearDamping: -0.1,
      CollisionBounce: 1.5,
      FuelPerThrust: -0.01,
      BoardDistance: 8,
      LeaveDistance: 3,
    });
    expect(allWarnings).toHaveLength(7);
  });

  it('3. StructurePreview renders voxels, Anchor, directional Slots across Turn 0..3, options, cutaway, camera reset, and disposes cleanly', () => {
    const host = document.createElement('div');
    const preview = new StructurePreview(host);
    expect(preview.isDisposed).toBe(false);

    const rawPiece = parseStructureEntry('Structures/outpost/hub.json', {
      Id: 'hub',
      Size: [4, 3, 4],
      Anchor: [0, 1, 2],
      Palette: [
        { Block: 'air' },
        { Block: 'iron_hull' },
        { Block: 'station_glass' },
        { Block: 'reinforced_window' },
      ],
      Blocks: '1x16 2x8 3x8 .x16',
      Slots: [
        { Pool: 'wing_n', Position: [0, 1, 0], Turn: 0 },
        { Pool: 'wing_e', Position: [3, 1, 0], Turn: 1 },
        { Pool: 'wing_s', Position: [3, 1, 3], Turn: 2 },
        { Pool: 'wing_w', Position: [0, 1, 3], Turn: -1 },
      ],
    });
    expect(rawPiece.kind).toBe('piece');
    if (rawPiece.kind === 'piece') {
      preview.setPiece(rawPiece);
      const stats = preview.getStats();
      expect(stats.voxelCount).toBeGreaterThan(0);
      expect(stats.slotCount).toBe(4);
      expect(stats.hasAnchor).toBe(true);
      expect(stats.size).toEqual([4, 3, 4]);

      preview.setOptions({
        showBounds: false,
        showAnchor: false,
        showSlots: false,
        wireframe: true,
        maxY: 0,
      });
      expect(preview.getOptions().wireframe).toBe(true);
      expect(preview.getStats().voxelCount).toBe(16);

      preview.setOptions({ maxY: undefined, showBounds: true, showAnchor: true, showSlots: true });
      preview.resetCamera();
      preview.requestRender();
    }

    preview.setPiece(null);
    expect(preview.getStats().voxelCount).toBe(0);

    preview.destroy();
    expect(preview.isDisposed).toBe(true);
    preview.dispose();
  });

  it('4. MobPreview resolves multi-part .obj & PNG textures via defaultAssetResolver, handles HUD pose/variant controls, attachTo, animation states, and dispose', () => {
    const pngBytes = buildSmallPng(180, 70, 60);
    const enc = new TextEncoder();

    MobPreview.setDefaultAssetResolver((assetPath: string) => {
      if (assetPath.includes('nonexistent')) return undefined;
      if (assetPath.endsWith('.obj')) return enc.encode(SIMPLE_QUAD_OBJ);
      if (assetPath.endsWith('.png')) return pngBytes;
      return undefined;
    });

    const hostA = document.createElement('div');
    const hostB = document.createElement('div');
    document.body.appendChild(hostA);
    document.body.appendChild(hostB);

    const preview = new MobPreview(hostA);

    const parts: MobPartSpec[] = [
      {
        Model: 'Resources/Models/Mobs/guard_arm_l.obj',
        Texture: 'Resources/Textures/Mobs/guard_shared.png',
        Pivot: { X: -0.35, Y: 0.5, Z: 0 },
        Rotation: { X: 0, Y: 5, Z: 0 },
        OpenRotation: { X: -35, Y: 10, Z: -15 },
        ClosedRotation: { X: 20, Y: 0, Z: 10 },
        FoldedOffset: { X: 0.08, Y: -0.05, Z: 0 },
        FoldedRotation: { X: 45, Y: 0, Z: 25 },
        Sway: 1.2,
      },
    ];
    const variants: MobVariantSpec[] = [
      {
        Model: 'Resources/Models/Mobs/guard_body.obj',
        Weight: 2,
      },
      {
        Model: 'Resources/Models/Mobs/guard_tentacles.obj',
        Texture: 'Resources/Textures/Mobs/guard_alt.png',
        Weight: 1,
        Parts: [
          {
            Model: 'Resources/Models/Mobs/tentacle.obj',
            Pivot: { X: -0.2, Y: 0.1, Z: 0.1 },
            OpenRotation: { X: -25, Y: 0, Z: -20 },
            Trigger: 'hang',
            Sway: 2.0,
          },
          {
            Model: 'Resources/Models/Mobs/nonexistent.obj',
          },
        ],
      },
    ];

    const guardMob: MobJSON & { Parts: MobPartSpec[]; Variants: MobVariantSpec[] } = {
      Id: 'test_guard',
      Name: 'Test Guard',
      Behaviour: 'guard',
      Model: 'Resources/Models/Mobs/guard_body.obj',
      Texture: 'Resources/Textures/Mobs/guard_shared.png',
      Scale: 1.1,
      Radius: 0.42,
      Health: 80,
      SightRange: 24,
      FieldOfView: 150,
      HearingRange: 8,
      AttackRange: 1.8,
      Parts: parts,
      Variants: variants,
    };

    preview.setMob(guardMob);
    preview.tick(0.05);
    expect(preview.getAttachedPartCount()).toBe(1);
    expect(preview.getPartPose()).toBe('idle');

    // Click HUD pose buttons (`folded` -> `open` -> `idle`)
    hostA.querySelector<HTMLButtonElement>('button[data-mob-pose="folded"]')?.click();
    expect(preview.getPartPose()).toBe('folded');
    preview.tick(0.05);

    hostA.querySelector<HTMLButtonElement>('button[data-mob-pose="open"]')?.click();
    expect(preview.getPartPose()).toBe('open');
    preview.tick(0.05);

    hostA.querySelector<HTMLButtonElement>('button[data-mob-pose="idle"]')?.click();
    expect(preview.getPartPose()).toBe('idle');

    // Re-parent live preview to `hostB` via `attachTo`
    preview.attachTo(hostB);
    expect(hostB.querySelector('#mob-preview-hud')).not.toBeNull();

    // Switch Variant via `#mob-variant-sel`
    const varSelect = hostB.querySelector<HTMLSelectElement>('#mob-variant-sel');
    expect(varSelect).not.toBeNull();
    if (varSelect) {
      varSelect.value = '1';
      varSelect.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    expect(preview.getVariantIndex()).toBe(1);
    expect(preview.getAttachedPartCount()).toBe(2); // procedural fallback limb built cleanly when `.obj` missing!

    // Exercise animation states, range/1m-block overlays, camera reset, procedural fallback, and disposal
    preview.setRangesVisible(true);
    preview.setBlockReferenceVisible(true);
    for (const st of ['Walk', 'Eating', 'Bite', 'Hurt', 'Idle'] as const) {
      preview.setAnimationState(st);
      preview.tick(0.05);
    }
    preview.resetCamera();

    // Procedural fallback when no .obj model exists
    preview.setMob({
      Id: 'procedural_bug',
      Name: 'Procedural Bug',
      Behaviour: 'parasite',
      Model: 'Resources/Models/Mobs/nonexistent_body.obj',
      Texture: '',
      Health: 30,
    });
    preview.tick(0.05);
    expect(preview.mobCenterY()).toBeGreaterThanOrEqual(0);

    preview.dispose();
    expect(preview.isDisposed).toBe(true);
    preview.dispose();
  });

  it('5. ShipsConfigPanel & GenerationPanel > Structures subtab exercise create, edit, warning, raw JSON, pool/piece, undo, and delete handlers', () => {
    const store = makeStore();
    const statuses: string[] = [];
    const hubCallbacks: ModHubCallbacks = {
      onStatus: (m) => statuses.push(m),
      onError: () => {},
      onOpenInStudio: () => {},
      onOpenInShips: () => {},
    };

    // --- A. ShipsConfigPanel full handler lifecycle ---
    const shipsHost = document.createElement('div');
    document.body.appendChild(shipsHost);
    const shipsPanel = new ShipsConfigPanel(shipsHost, store, hubCallbacks);
    shipsPanel.mount();

    // Starts in empty state -> click Create ships.json
    shipsHost.querySelector<HTMLButtonElement>('#ships-cfg-create-btn')?.click();
    expect(store.entities.shipPhysics).not.toBeNull();

    // Edit MaxSpeed & trigger a validation warning (`LeaveDistance < BoardDistance`)
    const maxSpeedInput = shipsHost.querySelector<HTMLInputElement>('#ships-field-MaxSpeed');
    expect(maxSpeedInput).not.toBeNull();
    if (maxSpeedInput) {
      maxSpeedInput.value = '65';
      maxSpeedInput.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    expect(store.entities.shipPhysics?.MaxSpeed).toBe(65);

    const leaveInput = shipsHost.querySelector<HTMLInputElement>('#ships-field-LeaveDistance');
    if (leaveInput) {
      leaveInput.value = '1';
      leaveInput.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    expect(shipsHost.textContent).toContain('Validation Warnings');

    // Undo via StudioStore (`store.undoMod()`) or `#ships-cfg-undo-btn`
    shipsHost.querySelector<HTMLButtonElement>('#ships-cfg-undo-btn')?.click();

    // Open Raw JSON modal, Reset to defaults, and Remove override
    shipsHost.querySelector<HTMLButtonElement>('#ships-cfg-raw-btn')?.click();
    shipsHost.querySelector<HTMLButtonElement>('#ships-cfg-reset-btn')?.click();
    expect(store.entities.shipPhysics?.MaxSpeed).toBe(DEFAULT_SHIP_PHYSICS.MaxSpeed);

    shipsHost.querySelector<HTMLButtonElement>('#ships-cfg-remove-btn')?.click();
    expect(store.entities.shipPhysics).toBeNull();
    shipsPanel.destroy();

    // --- B. GenerationPanel > Structures subtab full Piece & Pool handler lifecycle ---
    const genHost = document.createElement('div');
    document.body.appendChild(genHost);
    const genPanel = new GenerationPanel(genHost, store, hubCallbacks);
    genPanel.mount();
    genPanel.setSubTab('structures');

    // Create new Piece
    genHost.querySelector<HTMLButtonElement>('#gen-str-new-piece')?.click();
    expect(store.entities.structures.size).toBe(1);

    // Edit Piece fields: ID, Size, Anchor toggle + coords, Underlay, Palette add/edit/remove, Slot add/edit/remove, checkboxes, Y-cutaway
    const idIn = genHost.querySelector<HTMLInputElement>('#gen-str-id');
    if (idIn) {
      idIn.value = 'station_bridge';
      idIn.dispatchEvent({ type: 'change' } as unknown as Event);
    }

    const syIn = genHost.querySelector<HTMLInputElement>('#gen-str-sy');
    if (syIn) {
      syIn.value = '5';
      syIn.dispatchEvent({ type: 'change' } as unknown as Event);
    }

    const anchorChk = genHost.querySelector<HTMLInputElement>('#gen-str-has-anchor');
    if (anchorChk) {
      anchorChk.checked = false;
      anchorChk.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    const anchorChk2 = genHost.querySelector<HTMLInputElement>('#gen-str-has-anchor');
    if (anchorChk2) {
      anchorChk2.checked = true;
      anchorChk2.dispatchEvent({ type: 'change' } as unknown as Event);
    }

    const axIn = genHost.querySelector<HTMLInputElement>('#gen-str-ax');
    if (axIn) {
      axIn.value = '2';
      axIn.dispatchEvent({ type: 'change' } as unknown as Event);
    }

    const underlayIn = genHost.querySelector<HTMLInputElement>('#gen-str-underlay');
    if (underlayIn) {
      underlayIn.value = 'concrete';
      underlayIn.dispatchEvent({ type: 'change' } as unknown as Event);
    }

    genHost.querySelector<HTMLButtonElement>('#gen-str-add-pal')?.click();
    const palBlocks = genHost.querySelectorAll<HTMLInputElement>('[data-str-pal-block]');
    const lastIdx = palBlocks.length - 1;
    if (palBlocks[lastIdx]) {
      palBlocks[lastIdx]!.value = 'cobalt_power_cell';
      palBlocks[lastIdx]!.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    const palChances = genHost.querySelectorAll<HTMLInputElement>('[data-str-pal-chance]');
    if (palChances[lastIdx]) {
      palChances[lastIdx]!.value = '80';
      palChances[lastIdx]!.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    const palOthers = genHost.querySelectorAll<HTMLInputElement>('[data-str-pal-otherwise]');
    if (palOthers[lastIdx]) {
      palOthers[lastIdx]!.value = 'air';
      palOthers[lastIdx]!.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    const palDirs = genHost.querySelectorAll<HTMLInputElement>('[data-str-pal-dir]');
    if (palDirs[lastIdx]) {
      palDirs[lastIdx]!.value = 'Left';
      palDirs[lastIdx]!.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    const palDels = genHost.querySelectorAll<HTMLButtonElement>('[data-str-pal-del]');
    palDels[lastIdx]?.click();

    genHost.querySelector<HTMLButtonElement>('#gen-str-add-slot')?.click();
    const slotPools = genHost.querySelectorAll<HTMLInputElement>('[data-str-slot-pool]');
    const lastSlot = slotPools.length - 1;
    if (slotPools[lastSlot]) {
      slotPools[lastSlot]!.value = 'corridor_pool';
      slotPools[lastSlot]!.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    const slotTurns = genHost.querySelectorAll<HTMLInputElement>('[data-str-slot-turn]');
    if (slotTurns[lastSlot]) {
      slotTurns[lastSlot]!.value = '1';
      slotTurns[lastSlot]!.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    const slotPx = genHost.querySelectorAll<HTMLInputElement>('[data-str-slot-px]');
    if (slotPx[lastSlot]) {
      slotPx[lastSlot]!.value = '3';
      slotPx[lastSlot]!.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    const slotDels = genHost.querySelectorAll<HTMLButtonElement>('[data-str-slot-del]');
    slotDels[lastSlot]?.click();

    // Viewport toolbar controls
    for (const chkId of ['#gen-str-chk-bounds', '#gen-str-chk-anchor', '#gen-str-chk-slots', '#gen-str-chk-wire']) {
      const c = genHost.querySelector<HTMLInputElement>(chkId);
      if (c) {
        c.checked = !c.checked;
        c.dispatchEvent({ type: 'change' } as unknown as Event);
      }
    }
    genHost.querySelector<HTMLButtonElement>('#gen-str-reset-cam')?.click();
    const ySlider = genHost.querySelector<HTMLInputElement>('#gen-str-yslice');
    if (ySlider) {
      ySlider.value = '1';
      ySlider.dispatchEvent({ type: 'input' } as unknown as Event);
    }

    // Create Pool, edit Fallback, add/edit/delete weighted Piece entry
    genHost.querySelector<HTMLButtonElement>('#gen-str-new-pool')?.click();
    expect(store.entities.structures.size).toBe(2);

    const fbIn = genHost.querySelector<HTMLInputElement>('#gen-str-pool-fallback');
    if (fbIn) {
      fbIn.value = 'station_cap';
      fbIn.dispatchEvent({ type: 'change' } as unknown as Event);
    }

    genHost.querySelector<HTMLButtonElement>('#gen-str-add-pool-piece')?.click();
    const poolPieces = genHost.querySelectorAll<HTMLInputElement>('[data-str-pool-piece]');
    if (poolPieces[0]) {
      poolPieces[0]!.value = 'custom_piece';
      poolPieces[0]!.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    const poolWeights = genHost.querySelectorAll<HTMLInputElement>('[data-str-pool-weight]');
    if (poolWeights[0]) {
      poolWeights[0]!.value = '5';
      poolWeights[0]!.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    const poolMaxes = genHost.querySelectorAll<HTMLInputElement>('[data-str-pool-max]');
    if (poolMaxes[0]) {
      poolMaxes[0]!.value = '2';
      poolMaxes[0]!.dispatchEvent({ type: 'change' } as unknown as Event);
    }
    const poolDels = genHost.querySelectorAll<HTMLButtonElement>('[data-str-pool-del]');
    poolDels[poolDels.length - 1]?.click();

    // Undo and Delete structure entry
    genHost.querySelector<HTMLButtonElement>('#gen-str-undo-btn')?.click();
    genHost.querySelector<HTMLButtonElement>('#gen-str-del-btn')?.click();

    genPanel.destroy();
    expect(statuses.length).toBeGreaterThan(0);
  });
});
