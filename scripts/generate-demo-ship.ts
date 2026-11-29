// Generates the 100% original procedural demo ship: public/demo/starter_corvette.sbs.
// Uses only default Spacebox 1x1x1 blocks so it renders cleanly both before and after a GameSet is loaded.
// Run: npx tsx scripts/generate-demo-ship.ts

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cellIndex, countBlocks, createGrid, paletteIndex, type VoxelGrid } from '../src/core/grid';
import { readSbs, writeSbs } from '../src/core/sbs';

const SX = 23; // X: -11..+11 (cx = 11)
const SY = 9;  // Y: 0..8
const SZ = 29; // Z: 0..28 (0 = stern engines, 28 = nose)
const CX = 11;

export function buildStarterCorvetteGrid(): VoxelGrid {
  const grid = createGrid([-CX, 0, 0], [SX, SY, SZ]);

  const set = (x: number, y: number, z: number, id: string) => {
    const gx = x + CX;
    if (gx < 0 || gx >= SX || y < 0 || y >= SY || z < 0 || z >= SZ) return;
    grid.data[cellIndex(grid, gx, y, z)] = id === '' ? 0 : paletteIndex(grid, `default:${id}`);
  };

  const sym = (x: number, y: number, z: number, id: string) => {
    set(x, y, z, id);
    if (x !== 0) set(-x, y, z, id);
  };

  const get = (x: number, y: number, z: number): number => {
    const gx = x + CX;
    if (gx < 0 || gx >= SX || y < 0 || y >= SY || z < 0 || z >= SZ) return 0;
    return grid.data[cellIndex(grid, gx, y, z)]!;
  };

  // 1. Main tapered fuselage (z = 2..28): teardrop cross-section, hollow cabin inside
  for (let z = 2; z <= 28; z++) {
    const t = (z - 2) / 26; // 0 = stern, 1 = nose
    // Half-width profile: broad amidships, sharp nose, tapered stern
    const halfW = t < 0.25
      ? Math.round(3.5 + (t / 0.25) * 1.5)
      : t < 0.65
        ? 5
        : Math.max(0, Math.round(5 * (1 - (t - 0.65) / 0.35)));
    // Vertical extent: flat keel at y=1..2, arched upper hull up to y=5..6
    const yMin = z >= 5 && z <= 22 ? 1 : 2;
    const yMax = z >= 7 && z <= 19 ? 6 : z >= 4 && z <= 24 ? 5 : z <= 26 ? 4 : 3;

    for (let y = yMin; y <= yMax; y++) {
      // Narrow slightly at top and bottom rows for sleek chamfered profile
      const yTrim = (y === yMin && z >= 6 && z <= 21) ? 1 : (y === yMax ? 2 : y === yMax - 1 ? 1 : 0);
      const w = Math.max(0, halfW - yTrim);
      for (let x = -w; x <= w; x++) {
        const isOuter =
          Math.abs(x) === w ||
          y === yMin ||
          y === yMax ||
          z === 2 ||
          z === 28;
        if (!isOuter) continue;

        let block = 'aluminium_block_medium';
        if (y === yMin) block = 'titanium_block_heavy';
        else if (Math.abs(x) <= 1 && y === yMax) block = 'aluminium_block_light';
        else if (Math.abs(x) === w && y === 3) block = 'titanium_block_medium';
        else if (z >= 25) block = 'aluminium_block_light';
        set(x, y, z, block);
      }
    }
  }

  // 2. Floor deck inside cabin (y = 2, z = 5..21)
  for (let z = 5; z <= 21; z++) {
    for (let x = -3; x <= 3; x++) {
      if (z > 18 && Math.abs(x) > 2) continue;
      set(x, 2, z, Math.abs(x) === 0 ? 'titanium_block_light' : 'titanium_block_medium');
    }
  }

  // 3. Panoramic reinforced cockpit bridge canopy (z = 17..23, y = 4..6)
  for (let z = 18; z <= 23; z++) {
    const w = z <= 20 ? 3 : z <= 22 ? 2 : 1;
    for (let x = -w; x <= w; x++) {
      if (Math.abs(x) === w || z === 23) set(x, 4, z, 'reinforced_window');
      if (z <= 21 && Math.abs(x) <= Math.max(1, w - 1)) set(x, 5, z, 'reinforced_window');
    }
  }
  // Side observation windows along mid-hull
  for (const z of [10, 11, 13, 14]) {
    sym(4, 4, z, 'window');
  }

  // 4. Swept delta wings (x = 4..11, z = 4..16, y = 2..3)
  for (let x = 4; x <= 11; x++) {
    const wingT = (x - 4) / 7; // 0 = root, 1 = wingtip
    const zLead = Math.round(17 - wingT * 10); // sweeps back from z=17 to z=7
    const zTrail = Math.round(4 + wingT * 1.5); // slight forward trail taper
    for (let z = zTrail; z <= zLead; z++) {
      const isLead = z === zLead;
      const isTrail = z === zTrail;
      const isTip = x === 11;
      const mat = isLead || isTip
        ? 'titanium_block_heavy'
        : isTrail
          ? 'iron_block_heavy'
          : (x + z) % 3 === 0
            ? 'aluminium_block_light'
            : 'aluminium_block_medium';
      sym(x, 3, z, mat);
      // Thicker wing root
      if (x <= 7 && z > zTrail && z < zLead) {
        sym(x, 2, z, 'titanium_block_medium');
      }
    }
    // Wingtip vertical winglets
    if (x === 11) {
      sym(11, 4, 6, 'titanium_block_heavy');
      sym(11, 4, 7, 'aluminium_block_light');
      sym(11, 5, 6, 'titanium_block_medium');
    }
  }
  // Port (red) and starboard (green) navigation lights on wingtips + forward nose beacon
  set(-11, 3, 7, 'light_red');
  set(11, 3, 7, 'light_green');
  set(0, 3, 28, 'light_white');
  sym(2, 3, 24, 'light_white');

  // 5. Twin outboard engine nacelles (centered at x = ±7, y = 3, z = 0..11)
  for (const side of [-1, 1]) {
    const nx = side * 7;
    for (let z = 0; z <= 11; z++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          // Octagonal nacelle cross-section (skip corners at ends)
          if (Math.abs(dx) === 1 && Math.abs(dy) === 1 && (z <= 1 || z >= 10)) continue;
          const x = nx + dx;
          const y = 3 + dy;
          if (z === 0) {
            set(x, y, z, dx === 0 && dy === 0 ? 'light_cyan' : 'iron_block_heavy');
          } else if (z === 1) {
            set(x, y, z, dx === 0 && dy === 0 ? 'light_blue' : 'iron_block_heavy');
          } else if (z === 11) {
            set(x, y, z, dx === 0 && dy === 0 ? 'light_cyan' : 'titanium_block_heavy');
          } else {
            const isVent = dy === 1 && dx === 0 && (z === 4 || z === 6 || z === 8);
            set(x, y, z, isVent ? 'light_cyan' : Math.abs(dx) === 1 && dy === 0 ? 'aluminium_block_light' : 'titanium_block_heavy');
          }
        }
      }
    }
  }

  // 6. Center stern impulse engine cluster (z = 1..2, x = -2..2, y = 2..4)
  for (let y = 2; y <= 4; y++) {
    for (let x = -2; x <= 2; x++) {
      const ring = Math.abs(x) === 2 || y === 2 || y === 4;
      set(x, y, 1, ring ? 'iron_block_heavy' : 'light_cyan');
      if (!ring) set(x, y, 2, 'light_blue');
    }
  }

  // 7. Dorsal spine fin & sensor mast (x = 0, z = 4..14, y = 6..8)
  for (let z = 4; z <= 14; z++) {
    set(0, 6, z, z % 2 === 0 ? 'titanium_block_heavy' : 'aluminium_block_light');
    if (z >= 5 && z <= 11) set(0, 7, z, z === 11 ? 'aluminium_block_light' : 'titanium_block_medium');
    if (z >= 5 && z <= 8) set(0, 8, z, z === 5 ? 'light_red' : 'titanium_block_heavy');
  }

  // 8. Forward twin cannon/sensor pods (x = ±3, y = 2, z = 19..25)
  for (let z = 19; z <= 25; z++) {
    sym(3, 2, z, z === 25 ? 'iron_block_heavy' : 'titanium_block_heavy');
  }

  // 9. Ventral landing skids (y = 0, x = ±3, z = 7..10 and 16..19)
  for (const z of [7, 8, 9, 10, 16, 17, 18, 19]) {
    sym(3, 0, z, 'iron_block_heavy');
  }
  sym(3, 1, 8, 'iron_block_heavy');
  sym(3, 1, 18, 'iron_block_heavy');

  // 10. Walkable interior fittings (bridge consoles, life support, storage, lighting)
  set(0, 3, 20, 'ship_console');
  set(-1, 3, 19, 'cannon_console');
  set(1, 3, 19, 'radar');
  set(-2, 3, 12, 'oxygen_generator');
  set(2, 3, 12, 'gravity_generator');
  set(-2, 3, 8, 'crafting_table');
  set(2, 3, 8, 'basic_aluminium_crate');
  set(2, 3, 9, 'basic_aluminium_crate');
  // Interior overhead lights
  for (const z of [8, 13, 18]) {
    if (get(0, 5, z) === 0) set(0, 5, z, 'light_white');
  }

  return grid;
}

if (resolve(process.argv[1] ?? '') === resolve(fileURLToPath(import.meta.url))) {
  const outPath = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'demo', 'starter_corvette.sbs');
  const grid = buildStarterCorvetteGrid();
  const blocks = countBlocks(grid);
  const bytes = writeSbs(grid, {
    id: 'starter_corvette_mk1',
    name: 'Starter Corvette Mk1',
    author: 'olekkut',
    description: 'Original procedural twin-nacelle Spacebox corvette demo ship.',
    gameVersion: '0.1.5.1',
    gamesets: ['default'],
    voidName: 'default:void',
    created: '2026-11-29T00:00:00.000Z',
  });
  // Round-trip self-check
  const verified = readSbs(bytes);
  if (countBlocks(verified.grid) !== blocks) {
    throw new Error(`Round-trip mismatch: wrote ${blocks}, read ${countBlocks(verified.grid)}`);
  }
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, bytes);
  console.log(`Generated ${outPath}: ${blocks} blocks, ${bytes.length} bytes, bounds=${JSON.stringify(verified.meta.bounds)}`);
}
