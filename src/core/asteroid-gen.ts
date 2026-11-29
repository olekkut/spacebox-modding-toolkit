// Pure TypeScript Procedural 3D Asteroid Voxel Generation Math Engine.
// Milestone 4 — Feature 10 / 16. Strictly compliant with R3: 0 DOM and 0 Three.js.

import type { AsteroidConfig, AsteroidLayerJSON, AsteroidVeinJSON } from './generation';
import { readSbs } from './sbs';

export interface AsteroidVoxel {
  x: number;
  y: number;
  z: number;
  blockId: string;
  layerIndex: number;
  isVein?: boolean;
}

export interface ProceduralAsteroidResult {
  voxels: Map<string, AsteroidVoxel>;
  composition: Record<string, number>;
  bounds: { min: [number, number, number]; max: [number, number, number] };
  radius: number;
  totalVoxels: number;
}

/**
 * Deterministic 32-bit Mulberry32 PRNG.
 */
export function createMulberry32(seed: number): () => number {
  let s = Math.floor(seed) >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic hash-based 3D value noise with cubic interpolation.
 */
function hash3D(x: number, y: number, z: number, seed: number): number {
  let h = seed ^ (x * 374761393) ^ (y * 668265263) ^ (z * 951261391);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

export function calculateAsteroidNoise(
  x: number,
  y: number,
  z: number,
  octaves: number = 3,
  scale: number = 0.1,
  seed: number = 1337
): number {
  let total = 0;
  let frequency = scale;
  let amplitude = 1.0;
  let maxVal = 0;

  for (let i = 0; i < octaves; i++) {
    const nx = x * frequency;
    const ny = y * frequency;
    const nz = z * frequency;

    const x0 = Math.floor(nx);
    const y0 = Math.floor(ny);
    const z0 = Math.floor(nz);
    const fx = smoothstep(nx - x0);
    const fy = smoothstep(ny - y0);
    const fz = smoothstep(nz - z0);

    const c000 = hash3D(x0, y0, z0, seed + i * 101);
    const c100 = hash3D(x0 + 1, y0, z0, seed + i * 101);
    const c010 = hash3D(x0, y0 + 1, z0, seed + i * 101);
    const c110 = hash3D(x0 + 1, y0 + 1, z0, seed + i * 101);
    const c001 = hash3D(x0, y0, z0 + 1, seed + i * 101);
    const c101 = hash3D(x0 + 1, y0, z0 + 1, seed + i * 101);
    const c011 = hash3D(x0, y0 + 1, z0 + 1, seed + i * 101);
    const c111 = hash3D(x0 + 1, y0 + 1, z0 + 1, seed + i * 101);

    const x00 = c000 * (1 - fx) + c100 * fx;
    const x10 = c010 * (1 - fx) + c110 * fx;
    const x01 = c001 * (1 - fx) + c101 * fx;
    const x11 = c011 * (1 - fx) + c111 * fx;

    const y0v = x00 * (1 - fy) + x10 * fy;
    const y1v = x01 * (1 - fy) + x11 * fy;

    const val = y0v * (1 - fz) + y1v * fz;

    total += val * amplitude;
    maxVal += amplitude;
    amplitude *= 0.5;
    frequency *= 2.0;
  }

  return maxVal > 0 ? total / maxVal : 0.5;
}

/**
 * Procedural 3D voxel generator for Asteroids based on Spacebox configuration.
 */
export function generateAsteroidVoxels(
  asteroid: AsteroidConfig,
  seed: number = 1337,
  maxResolutionRadius: number = 16
): ProceduralAsteroidResult {
  const rng = createMulberry32(seed);

  // Compute effective radius bounded by maxResolutionRadius for memory safety
  const minR = asteroid.MinRadius || 8;
  const maxR = asteroid.MaxRadius || 24;
  const nominalR = minR + rng() * (maxR - minR);
  const radius = Math.max(4, Math.min(nominalR, maxResolutionRadius));

  const densityThreshold = (asteroid.DensityThreshold ?? 35) / 255;
  const octaves = Math.max(1, Math.min(asteroid.NoiseOctaves || 3, 5));
  const noiseScale = asteroid.NoiseScale || 0.12;
  const hollowPercent = Math.max(0, Math.min(asteroid.HollowCorePercent || 0, 90));
  const hollowCutoff = (hollowPercent / 100) * radius;

  // Prepare layers: order shell-to-core
  const layers: AsteroidLayerJSON[] = asteroid.Layers && asteroid.Layers.length > 0
    ? asteroid.Layers
    : [{ Name: 'Rock', FillBlockID: 'rock_basalt', Ratio: 1.0 }];

  const totalRatio = layers.reduce((acc, l) => acc + (l.Ratio || 1), 0);
  // Layer thresholds from outer surface (1.0) down to core (0.0)
  // layerCumulative[i] is the inner radius fraction boundary of layer i
  const layerCumulative: number[] = [];
  let cumRatio = totalRatio;
  for (let i = 0; i < layers.length; i++) {
    cumRatio -= (layers[i]!.Ratio || 1);
    layerCumulative.push(cumRatio / totalRatio);
  }

  // Pre-generate cavities if enabled
  interface Cavity {
    x: number;
    y: number;
    z: number;
    radiusSq: number;
  }
  const cavities: Cavity[] = [];
  if (asteroid.HasCavities && asteroid.Cavities) {
    const cavCount = Math.floor(
      asteroid.Cavities.MinCount + rng() * (asteroid.Cavities.MaxCount - asteroid.Cavities.MinCount + 1)
    );
    for (let c = 0; c < cavCount; c++) {
      const cr = (asteroid.Cavities.MinRadius + rng() * (asteroid.Cavities.MaxRadius - asteroid.Cavities.MinRadius)) * 0.4;
      const dist = rng() * (radius * 0.7);
      const theta = rng() * Math.PI * 2;
      const phi = (rng() - 0.5) * Math.PI;
      cavities.push({
        x: dist * Math.cos(phi) * Math.cos(theta),
        y: dist * Math.sin(phi),
        z: dist * Math.cos(phi) * Math.sin(theta),
        radiusSq: cr * cr,
      });
    }
  }

  // Pre-generate Perlin worm tunnels if enabled
  const wormCarvedCoords = new Set<string>();
  if (asteroid.UsePerlinWorms && asteroid.WormSettings) {
    const wormCount = Math.floor(
      asteroid.WormSettings.MinCount + rng() * (asteroid.WormSettings.MaxCount - asteroid.WormSettings.MinCount + 1)
    );
    const tunnelLen = Math.min(asteroid.WormSettings.MaxTunnelLength || 40, Math.floor(radius * 3));
    const stepSize = Math.max(1, asteroid.WormSettings.StepSize || 1);
    const wormRadius = Math.max(1, Math.floor((asteroid.WormSettings.DiameterInBlocks || 3) / 2));

    for (let w = 0; w < wormCount; w++) {
      let wx = (rng() - 0.5) * radius * 0.8;
      let wy = (rng() - 0.5) * radius * 0.8;
      let wz = (rng() - 0.5) * radius * 0.8;
      let dx = (rng() - 0.5);
      let dy = (rng() - 0.5);
      let dz = (rng() - 0.5);
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      dx /= len; dy /= len; dz /= len;

      for (let s = 0; s < tunnelLen; s += stepSize) {
        wx += dx * stepSize;
        wy += dy * stepSize;
        wz += dz * stepSize;
        // Carve sphere along worm
        const ix = Math.round(wx);
        const iy = Math.round(wy);
        const iz = Math.round(wz);
        for (let ox = -wormRadius; ox <= wormRadius; ox++) {
          for (let oy = -wormRadius; oy <= wormRadius; oy++) {
            for (let oz = -wormRadius; oz <= wormRadius; oz++) {
              if (ox * ox + oy * oy + oz * oz <= wormRadius * wormRadius) {
                wormCarvedCoords.add(`${ix + ox},${iy + oy},${iz + oz}`);
              }
            }
          }
        }
        // Wander direction slightly
        dx += (rng() - 0.5) * 0.3;
        dy += (rng() - 0.5) * 0.3;
        dz += (rng() - 0.5) * 0.3;
        const dlen = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        dx /= dlen; dy /= dlen; dz /= dlen;
      }
    }
  }

  // Pre-seed vein centers for each layer
  interface VeinCenter {
    x: number;
    y: number;
    z: number;
    radiusSq: number;
    blockId: string;
    layerIdx: number;
  }
  const veinCenters: VeinCenter[] = [];
  if (asteroid.HasOreDeposits !== false) {
    for (let lIdx = 0; lIdx < layers.length; lIdx++) {
      const l = layers[lIdx]!;
      if (!l.Veins || l.Veins.length === 0) continue;
      for (const v of l.Veins) {
        // Vein spawn probability
        const chance = v.SpawnChance > 1 ? v.SpawnChance / 100 : v.SpawnChance;
        const clusterCount = Math.max(1, Math.round(chance * 5));
        for (let c = 0; c < clusterCount; c++) {
          const vSize = (v.MinVeinSize + rng() * (v.MaxVeinSize - v.MinVeinSize)) * 0.4;
          const distFrac = 0.2 + rng() * 0.7;
          const dist = distFrac * radius;
          const theta = rng() * Math.PI * 2;
          const phi = (rng() - 0.5) * Math.PI;
          veinCenters.push({
            x: dist * Math.cos(phi) * Math.cos(theta),
            y: dist * Math.sin(phi),
            z: dist * Math.cos(phi) * Math.sin(theta),
            radiusSq: vSize * vSize,
            blockId: v.BlockId,
            layerIdx: lIdx,
          });
        }
      }
    }
  }

  const voxels = new Map<string, AsteroidVoxel>();
  const bounds = {
    min: [Infinity, Infinity, Infinity] as [number, number, number],
    max: [-Infinity, -Infinity, -Infinity] as [number, number, number],
  };

  const rInt = Math.ceil(radius * 1.25);
  for (let x = -rInt; x <= rInt; x++) {
    for (let y = -rInt; y <= rInt; y++) {
      for (let z = -rInt; z <= rInt; z++) {
        const d = Math.sqrt(x * x + y * y + z * z);
        if (d > radius * 1.3) continue;

        // Base spherical falloff + 3D noise
        const n = calculateAsteroidNoise(x, y, z, octaves, noiseScale, seed);
        const perturbedDist = d - (n - 0.5) * (radius * 0.7);

        // Density check
        if (perturbedDist > radius) continue;

        // Hollow core carving
        if (hollowCutoff > 0 && d < hollowCutoff) continue;

        // Worm tunnel carving
        const key = `${x},${y},${z}`;
        if (wormCarvedCoords.has(key)) continue;

        // Cavity carving
        let inCavity = false;
        for (const cav of cavities) {
          const dx = x - cav.x;
          const dy = y - cav.y;
          const dz = z - cav.z;
          if (dx * dx + dy * dy + dz * dz < cav.radiusSq) {
            inCavity = true;
            break;
          }
        }
        if (inCavity) continue;

        // Determine layer by radius fraction: 1.0 (outer) to 0.0 (center)
        const radFrac = Math.max(0, Math.min(1, d / radius));
        let layerIdx = 0;
        for (let l = 0; l < layers.length; l++) {
          if (radFrac >= layerCumulative[l]!) {
            layerIdx = l;
            break;
          }
        }

        // Check vein assignment
        let assignedBlock = layers[layerIdx]!.FillBlockID;
        let isVein = false;
        for (const vc of veinCenters) {
          if (vc.layerIdx === layerIdx) {
            const dx = x - vc.x;
            const dy = y - vc.y;
            const dz = z - vc.z;
            if (dx * dx + dy * dy + dz * dz < vc.radiusSq) {
              assignedBlock = vc.blockId;
              isVein = true;
              break;
            }
          }
        }

        voxels.set(key, {
          x,
          y,
          z,
          blockId: assignedBlock,
          layerIndex: layerIdx,
          isVein,
        });

        if (x < bounds.min[0]) bounds.min[0] = x;
        if (y < bounds.min[1]) bounds.min[1] = y;
        if (z < bounds.min[2]) bounds.min[2] = z;
        if (x > bounds.max[0]) bounds.max[0] = x;
        if (y > bounds.max[1]) bounds.max[1] = y;
        if (z > bounds.max[2]) bounds.max[2] = z;
      }
    }
  }

  // Calculate actual composition breakdown %
  const total = voxels.size;
  const compCounts: Record<string, number> = {};
  for (const v of voxels.values()) {
    compCounts[v.blockId] = (compCounts[v.blockId] || 0) + 1;
  }
  const composition: Record<string, number> = {};
  if (total > 0) {
    for (const [id, count] of Object.entries(compCounts)) {
      composition[id] = Math.round((count / total) * 1000) / 10;
    }
  }

  if (voxels.size === 0) {
    bounds.min = [0, 0, 0];
    bounds.max = [0, 0, 0];
  }

  return {
    voxels,
    composition,
    bounds,
    radius,
    totalVoxels: total,
  };
}

// ---------------------------------------------------------------------------
// Comparing a generated asteroid with a real exported .sbs asteroid (for example one saved from a Seed 12345 world).
// ---------------------------------------------------------------------------

export interface AsteroidBlockComparison {
  blockId: string;
  generated: number;
  sbs: number;
  generatedPct: number;
  sbsPct: number;
  /** Absolute difference of the two shares, in percentage points. */
  deltaPct: number;
}

export interface AsteroidComparison {
  generatedBlocks: number;
  sbsBlocks: number;
  rows: AsteroidBlockComparison[];
  onlyGenerated: string[];
  onlySbs: string[];
  /** Largest per-block difference of share, in percentage points. */
  maxDeltaPct: number;
  /** Total-count difference relative to the .sbs asteroid (0.02 = 2%). */
  sizeDeltaRatio: number;
  /** True when every block share is within `tolerancePct` points and both contain the same block kinds. */
  matches(tolerancePct?: number): boolean;
}

const localName = (id: string): string => (id.includes(':') ? id.slice(id.indexOf(':') + 1) : id);
const isAir = (id: string): boolean => id === '' || localName(id) === 'void' || localName(id) === 'air';

/** Compares block counts and shares of a generated asteroid with the blocks stored in an `.sbs` file's bytes. */
export function compareAsteroidWithSbs(generated: ProceduralAsteroidResult, sbsBytes: Uint8Array): AsteroidComparison {
  const gen = new Map<string, number>();
  for (const v of generated.voxels.values()) gen.set(localName(v.blockId), (gen.get(localName(v.blockId)) ?? 0) + 1);

  const { grid } = readSbs(sbsBytes);
  const real = new Map<string, number>();
  for (let i = 0; i < grid.data.length; i++) {
    const name = grid.palette[grid.data[i]!] ?? '';
    if (isAir(name)) continue;
    real.set(localName(name), (real.get(localName(name)) ?? 0) + 1);
  }

  const genTotal = [...gen.values()].reduce((a, b) => a + b, 0);
  const realTotal = [...real.values()].reduce((a, b) => a + b, 0);
  const ids = [...new Set([...gen.keys(), ...real.keys()])].sort();
  const rows: AsteroidBlockComparison[] = ids.map((blockId) => {
    const g = gen.get(blockId) ?? 0;
    const s = real.get(blockId) ?? 0;
    const gp = genTotal ? (g / genTotal) * 100 : 0;
    const sp = realTotal ? (s / realTotal) * 100 : 0;
    return { blockId, generated: g, sbs: s, generatedPct: gp, sbsPct: sp, deltaPct: Math.abs(gp - sp) };
  });
  const maxDeltaPct = rows.reduce((m, r) => Math.max(m, r.deltaPct), 0);
  const onlyGenerated = rows.filter((r) => r.generated > 0 && r.sbs === 0).map((r) => r.blockId);
  const onlySbs = rows.filter((r) => r.sbs > 0 && r.generated === 0).map((r) => r.blockId);
  return {
    generatedBlocks: genTotal,
    sbsBlocks: realTotal,
    rows,
    onlyGenerated,
    onlySbs,
    maxDeltaPct,
    sizeDeltaRatio: realTotal ? Math.abs(genTotal - realTotal) / realTotal : 0,
    matches: (tolerancePct = 1) => maxDeltaPct <= tolerancePct && onlyGenerated.length === 0 && onlySbs.length === 0,
  };
}
