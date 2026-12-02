// Pure Spacebox 0.1.6 Procedural Structures parser, RLE voxel codec, validator, and serializer.
// R3-pure: zero DOM and zero Three.js imports.

export type Int3Tuple = [number, number, number];

export interface StructurePaletteEntry {
  Block: string;
  Chance?: number;
  Otherwise?: string;
  Direction?: string;
  Rotation?: string;
  Loot?: string;
  Damage?: number;
  Mob?: string;
  MobPost?: string;
  Picture?: string;
  Text?: string;
  [extra: string]: unknown;
}

export interface StructureSlotEntry {
  Position: Int3Tuple;
  Pool: string;
  Turn?: number;
  [extra: string]: unknown;
}

export interface StructurePoolPieceEntry {
  Structure: string;
  Weight?: number;
  MaxPerLayout?: number;
  [extra: string]: unknown;
}

export interface StructurePieceData {
  kind: 'piece';
  relPath: string;
  group: string;
  id: string;
  author?: string;
  size: Int3Tuple;
  anchor?: Int3Tuple;
  underlay?: string;
  palette: StructurePaletteEntry[];
  slots: StructureSlotEntry[];
  blocksRle: string;
  extraFields: Record<string, unknown>;
}

export interface StructurePoolData {
  kind: 'pool';
  relPath: string;
  group: string;
  id: string;
  fallback?: string;
  pieces: StructurePoolPieceEntry[];
  extraFields: Record<string, unknown>;
}

export type ParsedStructureEntry = StructurePieceData | StructurePoolData;

export interface StructureVoxelInstance {
  x: number;
  y: number;
  z: number;
  paletteIndex: number;
  blockId: string;
  color: [number, number, number];
}

const KNOWN_PIECE_KEYS = new Set([
  'Id',
  'Author',
  'Size',
  'Anchor',
  'Underlay',
  'Palette',
  'Slots',
  'Blocks',
]);

const KNOWN_POOL_KEYS = new Set(['Pieces', 'Fallback']);

/** Palette index `-1` represents `.` in Spacebox 0.1.6 RLE (leave existing world voxel untouched). */
export const STRUCTURE_PASSTHROUGH_INDEX = -1;

function parseRleSymbol(sym: string): number | null {
  if (sym === '.') return STRUCTURE_PASSTHROUGH_INDEX;
  if (!/^\d+$/.test(sym)) return null;
  const parsed = parseInt(sym, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function formatRleSymbol(idx: number): string {
  return idx < 0 ? '.' : String(Math.trunc(idx));
}

export function normalizeStructureRelPath(path: string): string {
  return path
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^Structures\//i, '');
}

export function structureGroupFromPath(relPath: string): string {
  const norm = normalizeStructureRelPath(relPath);
  const slash = norm.indexOf('/');
  if (slash <= 0) return 'Root';
  return norm.slice(0, slash);
}

export function structureStemFromPath(relPath: string): string {
  const norm = normalizeStructureRelPath(relPath);
  const file = norm.split('/').pop() ?? norm;
  return file.replace(/\.json$/i, '') || 'structure';
}

export function parseTuple3(raw: unknown, fallback: Int3Tuple = [1, 1, 1]): Int3Tuple {
  if (Array.isArray(raw) && raw.length >= 3) {
    const x = Number(raw[0]);
    const y = Number(raw[1]);
    const z = Number(raw[2]);
    return [
      Number.isFinite(x) ? Math.trunc(x) : fallback[0],
      Number.isFinite(y) ? Math.trunc(y) : fallback[1],
      Number.isFinite(z) ? Math.trunc(z) : fallback[2],
    ];
  }
  if (raw && typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    const x = Number(rec.X ?? rec.x);
    const y = Number(rec.Y ?? rec.y);
    const z = Number(rec.Z ?? rec.z);
    if (Number.isFinite(x) || Number.isFinite(y) || Number.isFinite(z)) {
      return [
        Number.isFinite(x) ? Math.trunc(x) : fallback[0],
        Number.isFinite(y) ? Math.trunc(y) : fallback[1],
        Number.isFinite(z) ? Math.trunc(z) : fallback[2],
      ];
    }
  }
  return [fallback[0], fallback[1], fallback[2]];
}

export function isStructurePoolRecord(raw: Record<string, unknown>): boolean {
  return Array.isArray(raw.Pieces) && !('Blocks' in raw) && !('Palette' in raw);
}

export function parseStructureEntry(
  relPath: string,
  raw: Record<string, unknown>,
): ParsedStructureEntry {
  const cleanRel = normalizeStructureRelPath(relPath);
  const group = structureGroupFromPath(cleanRel);
  const fallbackId = structureStemFromPath(cleanRel);

  if (isStructurePoolRecord(raw)) {
    const extraFields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (!KNOWN_POOL_KEYS.has(k)) extraFields[k] = v;
    }
    const pieces: StructurePoolPieceEntry[] = Array.isArray(raw.Pieces)
      ? raw.Pieces.filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object')).map(
          (p) => {
            const out: StructurePoolPieceEntry = {
              ...p,
              Structure: typeof p.Structure === 'string' ? p.Structure : '',
            };
            if (typeof p.Weight === 'number' && Number.isFinite(p.Weight)) {
              out.Weight = p.Weight;
            }
            if (typeof p.MaxPerLayout === 'number' && Number.isFinite(p.MaxPerLayout)) {
              out.MaxPerLayout = p.MaxPerLayout;
            }
            return out;
          },
        )
      : [];
    return {
      kind: 'pool',
      relPath: cleanRel,
      group,
      id: fallbackId,
      ...(typeof raw.Fallback === 'string' ? { fallback: raw.Fallback } : {}),
      pieces,
      extraFields,
    };
  }

  const extraFields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!KNOWN_PIECE_KEYS.has(k)) extraFields[k] = v;
  }

  const rawSize = parseTuple3(raw.Size, [1, 1, 1]);
  const size: Int3Tuple = [
    Math.max(1, rawSize[0]),
    Math.max(1, rawSize[1]),
    Math.max(1, rawSize[2]),
  ];

  const anchor = raw.Anchor !== undefined ? parseTuple3(raw.Anchor, [0, 0, 0]) : undefined;

  const palette: StructurePaletteEntry[] = Array.isArray(raw.Palette)
    ? raw.Palette.map((entry) => {
        if (typeof entry === 'string') return { Block: entry };
        if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
          const rec = entry as Record<string, unknown>;
          return {
            ...rec,
            Block: typeof rec.Block === 'string' ? rec.Block : 'air',
          };
        }
        return { Block: 'air' };
      })
    : [];

  const slots: StructureSlotEntry[] = Array.isArray(raw.Slots)
    ? raw.Slots.filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object')).map(
        (s) => {
          const out: StructureSlotEntry = {
            ...s,
            Position: parseTuple3(s.Position, [0, 0, 0]),
            Pool: typeof s.Pool === 'string' ? s.Pool : '',
          };
          if (typeof s.Turn === 'number' && Number.isFinite(s.Turn)) {
            out.Turn = Math.trunc(s.Turn);
          }
          return out;
        },
      )
    : [];

  return {
    kind: 'piece',
    relPath: cleanRel,
    group,
    id: typeof raw.Id === 'string' && raw.Id.trim() ? raw.Id.trim() : fallbackId,
    ...(typeof raw.Author === 'string' && raw.Author.trim() ? { author: raw.Author.trim() } : {}),
    size,
    ...(anchor ? { anchor } : {}),
    ...(typeof raw.Underlay === 'string' && raw.Underlay.trim() ? { underlay: raw.Underlay.trim() } : {}),
    palette,
    slots,
    blocksRle: typeof raw.Blocks === 'string' ? raw.Blocks : '',
    extraFields,
  };
}

/**
 * Decodes Spacebox 0.1.6 RLE voxel strings (e.g. `".x96 0x14 1 0x9 2"` -> flat palette index grid,
 * where `.` decodes to `STRUCTURE_PASSTHROUGH_INDEX = -1`).
 * Voxel coordinate order in Spacebox 0.1.6 is `index = x + z * sx + y * sx * sz`.
 */
export function decodeStructureBlocksRle(rle: string, expectedVolume?: number): Int32Array {
  const trimmed = rle.trim();
  const tokens = trimmed.length > 0 ? trimmed.split(/\s+/) : [];

  let computedLen = 0;
  for (const tok of tokens) {
    const xPos = tok.indexOf('x');
    if (xPos > 0) {
      const count = parseInt(tok.slice(xPos + 1), 10);
      if (Number.isFinite(count) && count > 0) computedLen += count;
    } else if (tok.length > 0) {
      computedLen += 1;
    }
  }

  const outLen = expectedVolume !== undefined && expectedVolume >= 0 ? expectedVolume : computedLen;
  const out = new Int32Array(outLen);
  out.fill(STRUCTURE_PASSTHROUGH_INDEX);
  let cursor = 0;

  for (const tok of tokens) {
    if (cursor >= outLen) break;
    const xPos = tok.indexOf('x');
    if (xPos > 0) {
      const idx = parseRleSymbol(tok.slice(0, xPos));
      const count = parseInt(tok.slice(xPos + 1), 10);
      const safeIdx = idx ?? STRUCTURE_PASSTHROUGH_INDEX;
      const safeCount = Number.isFinite(count) && count > 0 ? count : 0;
      const end = Math.min(outLen, cursor + safeCount);
      out.fill(safeIdx, cursor, end);
      cursor = end;
    } else if (tok.length > 0) {
      const idx = parseRleSymbol(tok);
      out[cursor++] = idx ?? STRUCTURE_PASSTHROUGH_INDEX;
    }
  }

  return out;
}

/** Encodes a flat palette index buffer back into canonical Spacebox 0.1.6 RLE (`".x96 0x14 1 0x9"`). */
export function encodeStructureBlocksRle(indices: ArrayLike<number>): string {
  const n = indices.length;
  if (n === 0) return '';
  const parts: string[] = [];
  let runVal = (indices[0] ?? 0) < 0 ? STRUCTURE_PASSTHROUGH_INDEX : Math.trunc(indices[0] ?? 0);
  let runLen = 1;

  for (let i = 1; i < n; i++) {
    const raw = indices[i] ?? 0;
    const v = raw < 0 ? STRUCTURE_PASSTHROUGH_INDEX : Math.trunc(raw);
    if (v === runVal) {
      runLen++;
    } else {
      const sym = formatRleSymbol(runVal);
      parts.push(runLen > 1 ? `${sym}x${runLen}` : sym);
      runVal = v;
      runLen = 1;
    }
  }
  const lastSym = formatRleSymbol(runVal);
  parts.push(runLen > 1 ? `${lastSym}x${runLen}` : lastSym);
  return parts.join(' ');
}

/** Resizes a 3D structure voxel RLE grid from `oldSize` to `newSize`, padding new cells with `fillPaletteIndex`. */
export function resizeStructureBlocksRle(
  rle: string,
  oldSize: Int3Tuple,
  newSize: Int3Tuple,
  fillPaletteIndex = 0,
): string {
  const [ox, oy, oz] = oldSize;
  const [nx, ny, nz] = [
    Math.max(1, Math.trunc(newSize[0])),
    Math.max(1, Math.trunc(newSize[1])),
    Math.max(1, Math.trunc(newSize[2])),
  ];
  const oldGrid = decodeStructureBlocksRle(rle, Math.max(0, ox * oy * oz));
  const nextGrid = new Int32Array(nx * ny * nz);
  if (fillPaletteIndex !== 0) nextGrid.fill(fillPaletteIndex);

  const cx = Math.min(ox, nx);
  const cy = Math.min(oy, ny);
  const cz = Math.min(oz, nz);

  for (let y = 0; y < cy; y++) {
    for (let z = 0; z < cz; z++) {
      const oldRow = z * ox + y * ox * oz;
      const newRow = z * nx + y * nx * nz;
      for (let x = 0; x < cx; x++) {
        nextGrid[newRow + x] = oldGrid[oldRow + x] ?? fillPaletteIndex;
      }
    }
  }
  return encodeStructureBlocksRle(nextGrid);
}

export function isAirBlockId(blockId: string | undefined): boolean {
  if (!blockId) return true;
  const norm = blockId.trim().toLowerCase();
  return norm === '' || norm === 'air' || norm === 'default:air' || norm === 'void';
}

function hslToRgbTuple(hDeg: number, s: number, l: number): [number, number, number] {
  const h = ((hDeg % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

/** Deterministic clean-room RGB shading for structure palette block IDs. */
export function colorForPaletteBlock(blockId: string, paletteIndex = 0): [number, number, number] {
  const b = (blockId.includes(':') ? blockId.split(':').pop()! : blockId).toLowerCase();
  if (b.includes('door') || b.includes('airlock') || b.includes('gate')) return [214, 138, 56];
  if (b.includes('crate') || b.includes('chest') || b.includes('storage')) return [186, 152, 78];
  if (b.includes('power') || b.includes('cobalt') || b.includes('charger') || b.includes('reactor')) return [72, 174, 236];
  if (b.includes('neon') || b.includes('lamp') || b.includes('light') || b.includes('spotlight') || b.includes('glow')) return [244, 214, 108];
  if (b.includes('glass') || b.startsWith('win') || b.includes('_win')) return [124, 198, 224];
  if (b.includes('cable') || b.includes('pipe') || b.includes('vent')) return [196, 112, 72];
  if (b.includes('concrete_dark')) return [78, 82, 92];
  if (b.includes('concrete')) return [114, 119, 130];
  if (b.includes('heavy_rock')) return [92, 88, 96];
  if (b.includes('medium_rock')) return [118, 113, 120];
  if (b.includes('light_rock') || b.includes('rock')) return [142, 136, 140];
  if (b.includes('iron')) return [128, 140, 156];
  if (b.includes('aluminium') || b.includes('aluminum')) return [176, 186, 198];
  if (b.includes('titanium')) return [150, 178, 196];
  if (b.includes('gold') || b.includes('copper')) return [208, 156, 74];
  if (b.includes('bed') || b.includes('seat') || b.includes('chair')) return [168, 88, 96];
  if (b.includes('flower') || b.includes('cactus') || b.includes('plant')) return [96, 176, 106];

  let hash = 2166136261 ^ paletteIndex;
  for (let i = 0; i < b.length; i++) {
    hash ^= b.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hue = ((hash >>> 0) * 137.508) % 360;
  return hslToRgbTuple(hue, 0.36, 0.54);
}

/**
 * Extracts renderable non-air voxels from a `StructurePieceData`, optionally culling fully enclosed
 * interior voxels (`cullInterior`, automatic above 2048 cells) and slicing above `maxY`.
 */
export function extractStructureVoxels(
  piece: StructurePieceData,
  opts?: { cullInterior?: boolean; maxY?: number },
): StructureVoxelInstance[] {
  const [sx, sy, sz] = piece.size;
  const volume = sx * sy * sz;
  if (volume <= 0) return [];

  const grid = decodeStructureBlocksRle(piece.blocksRle, volume);
  const palCount = piece.palette.length;
  const isSolidPal = new Uint8Array(Math.max(1, palCount));
  const palColors: Array<[number, number, number]> = [];
  const palBlocks: string[] = [];

  for (let i = 0; i < palCount; i++) {
    const blk = piece.palette[i]?.Block ?? 'air';
    palBlocks.push(blk);
    isSolidPal[i] = isAirBlockId(blk) ? 0 : 1;
    palColors.push(colorForPaletteBlock(blk, i));
  }

  const cull = opts?.cullInterior ?? volume > 2048;
  const maxY = opts?.maxY !== undefined ? Math.min(sy - 1, Math.max(0, Math.trunc(opts.maxY))) : sy - 1;
  const strideZ = sx;
  const strideY = sx * sz;

  const isSolidAt = (x: number, y: number, z: number): boolean => {
    if (x < 0 || x >= sx || y < 0 || y > maxY || z < 0 || z >= sz) return false;
    const pIdx = grid[x + z * strideZ + y * strideY] ?? -1;
    return pIdx >= 0 && pIdx < palCount && isSolidPal[pIdx] === 1;
  };

  const out: StructureVoxelInstance[] = [];
  for (let y = 0; y <= maxY; y++) {
    for (let z = 0; z < sz; z++) {
      const rowBase = z * strideZ + y * strideY;
      for (let x = 0; x < sx; x++) {
        const pIdx = grid[rowBase + x] ?? -1;
        if (pIdx < 0 || pIdx >= palCount || isSolidPal[pIdx] === 0) continue;
        if (
          cull &&
          isSolidAt(x - 1, y, z) &&
          isSolidAt(x + 1, y, z) &&
          isSolidAt(x, y - 1, z) &&
          isSolidAt(x, y + 1, z) &&
          isSolidAt(x, y, z - 1) &&
          isSolidAt(x, y, z + 1)
        ) {
          continue;
        }
        out.push({
          x,
          y,
          z,
          paletteIndex: pIdx,
          blockId: palBlocks[pIdx]!,
          color: palColors[pIdx]!,
        });
      }
    }
  }
  return out;
}

export function serializeStructurePiece(piece: StructurePieceData): Record<string, unknown> {
  const out: Record<string, unknown> = {
    ...piece.extraFields,
    Id: piece.id,
  };
  if (piece.author) out.Author = piece.author;
  else delete out.Author;

  out.Size = [piece.size[0], piece.size[1], piece.size[2]];
  if (piece.anchor) {
    out.Anchor = [piece.anchor[0], piece.anchor[1], piece.anchor[2]];
  } else {
    delete out.Anchor;
  }
  if (piece.underlay && piece.underlay.trim()) {
    out.Underlay = piece.underlay.trim();
  } else {
    delete out.Underlay;
  }

  out.Palette = piece.palette.map((p) => {
    const entry: Record<string, unknown> = { ...p, Block: p.Block };
    return entry;
  });

  if (piece.slots.length > 0) {
    out.Slots = piece.slots.map((s) => {
      const slotObj: Record<string, unknown> = {
        ...s,
        Position: [s.Position[0], s.Position[1], s.Position[2]],
        Pool: s.Pool,
      };
      if (s.Turn === undefined) delete slotObj.Turn;
      return slotObj;
    });
  } else {
    delete out.Slots;
  }

  out.Blocks = piece.blocksRle;
  return out;
}

export function serializeStructurePool(pool: StructurePoolData): Record<string, unknown> {
  const out: Record<string, unknown> = {
    ...pool.extraFields,
    Pieces: pool.pieces.map((p) => {
      const item: Record<string, unknown> = { ...p, Structure: p.Structure };
      if (p.Weight === undefined) delete item.Weight;
      if (p.MaxPerLayout === undefined) delete item.MaxPerLayout;
      return item;
    }),
  };
  if (pool.fallback !== undefined && pool.fallback !== '') {
    out.Fallback = pool.fallback;
  } else if ('Fallback' in pool.extraFields || pool.fallback === '') {
    delete out.Fallback;
  }
  return out;
}

export function serializeStructureEntry(entry: ParsedStructureEntry): Record<string, unknown> {
  return entry.kind === 'pool' ? serializeStructurePool(entry) : serializeStructurePiece(entry);
}

export function validateStructureEntry(entry: ParsedStructureEntry): string[] {
  const issues: string[] = [];
  if (entry.kind === 'pool') {
    if (entry.pieces.length === 0) {
      issues.push('Structure pool has 0 weighted pieces.');
    }
    entry.pieces.forEach((p, idx) => {
      if (p.Weight !== undefined && (!Number.isFinite(p.Weight) || p.Weight <= 0)) {
        issues.push(`Pool piece #${idx + 1} Weight must be > 0.`);
      }
    });
    return issues;
  }

  const [sx, sy, sz] = entry.size;
  if (sx <= 0 || sy <= 0 || sz <= 0) {
    issues.push(`Size [${sx}, ${sy}, ${sz}] must use positive integers.`);
    return issues;
  }
  const expected = sx * sy * sz;
  let rleTotal = 0;
  let maxIdx = -1;
  const trimmed = entry.blocksRle.trim();
  const tokens = trimmed ? trimmed.split(/\s+/) : [];
  for (const tok of tokens) {
    const xPos = tok.indexOf('x');
    if (xPos > 0) {
      const idx = parseRleSymbol(tok.slice(0, xPos));
      const cntStr = tok.slice(xPos + 1);
      const cnt = /^\d+$/.test(cntStr) ? parseInt(cntStr, 10) : NaN;
      if (idx === null || !Number.isFinite(cnt) || cnt <= 0) {
        issues.push(`Invalid RLE token "${tok}".`);
        break;
      }
      rleTotal += cnt;
      if (idx > maxIdx) maxIdx = idx;
    } else {
      const idx = parseRleSymbol(tok);
      if (idx === null) {
        issues.push(`Invalid RLE index "${tok}".`);
        break;
      }
      rleTotal += 1;
      if (idx > maxIdx) maxIdx = idx;
    }
  }
  if (rleTotal !== expected) {
    issues.push(`Blocks RLE length (${rleTotal}) does not match Size volume ${sx}x${sy}x${sz} (${expected}).`);
  }
  if (maxIdx >= entry.palette.length) {
    issues.push(`Blocks RLE references palette index ${maxIdx}, but Palette has ${entry.palette.length} entries.`);
  }
  entry.slots.forEach((s, idx) => {
    if (!s.Pool.trim()) {
      issues.push(`Slot #${idx + 1} is missing a target Pool name.`);
    }
  });
  return issues;
}

export function createBlankStructurePiece(id = 'custom_piece', group = 'Custom'): StructurePieceData {
  const size: Int3Tuple = [5, 4, 5];
  const [sx, sy, sz] = size;
  const grid = new Int32Array(sx * sy * sz);
  // Fill floor y=0 with palette 0 (hull_floor) and walls/interior with air (palette 1) + center crate (palette 2)
  grid.fill(1);
  for (let z = 0; z < sz; z++) {
    for (let x = 0; x < sx; x++) {
      grid[x + z * sx] = 0;
    }
  }
  grid[2 + 2 * sx + 1 * sx * sz] = 2;
  return {
    kind: 'piece',
    relPath: `${group}/${id}.json`,
    group,
    id,
    size,
    anchor: [0, 1, 2],
    palette: [
      { Block: 'iron_block_medium' },
      { Block: 'air' },
      { Block: 'basic_iron_crate' },
    ],
    slots: [{ Position: [5, 1, 2], Pool: `${id}_pool` }],
    blocksRle: encodeStructureBlocksRle(grid),
    extraFields: {},
  };
}

export function createBlankStructurePool(id = 'custom_pool'): StructurePoolData {
  return {
    kind: 'pool',
    relPath: `Pools/${id}.json`,
    group: 'Pools',
    id,
    fallback: '',
    pieces: [{ Structure: 'outpost_cap', Weight: 1 }],
    extraFields: {},
  };
}
