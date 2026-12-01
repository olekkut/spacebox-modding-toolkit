// Pure TypeScript Texture Atlas packing, 4 targets, coordinate hit-testing, and zoom fit calculation.
// Milestone 4 — Feature 13 / 18. Strictly pure TypeScript (0 DOM, 0 Three.js).

import { chunkedLoop, type ProgressReporter } from './async-progress';

export type AtlasTarget = 'Blocks' | 'Blocks emission' | 'Items' | 'Items emission';

export interface AtlasTile {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  target: AtlasTarget;
}

export interface PackedAtlas {
  target: AtlasTarget;
  width: number;
  height: number;
  tiles: AtlasTile[];
  textureCount: number;
}

export function packAtlas(
  textures: { id: string; name: string; width: number; height: number }[],
  target: AtlasTarget,
  maxAtlasWidth = 4096
): PackedAtlas {
  let currentX = 0;
  let currentY = 0;
  let rowHeight = 0;
  let requiredWidth = 0;
  const tiles: AtlasTile[] = [];

  for (const tex of textures) {
    if (currentX + tex.width > maxAtlasWidth && currentX > 0) {
      currentX = 0;
      currentY += rowHeight;
      rowHeight = 0;
    }

    tiles.push({
      id: tex.id,
      name: tex.name,
      x: currentX,
      y: currentY,
      width: tex.width,
      height: tex.height,
      target,
    });

    currentX += tex.width;
    if (currentX > requiredWidth) requiredWidth = currentX;
    if (tex.height > rowHeight) rowHeight = tex.height;
  }

  const totalHeight = currentY + rowHeight;
  const pot = (v: number) => Math.max(32, Math.pow(2, Math.ceil(Math.log2(v || 1))));
  const atlasWidth = pot(requiredWidth);
  const atlasHeight = pot(totalHeight);

  return {
    target,
    width: atlasWidth,
    height: atlasHeight,
    tiles,
    textureCount: tiles.length,
  };
}

export async function packAtlasAsync(
  textures: { id: string; name: string; width: number; height: number }[],
  target: AtlasTarget,
  opts?: {
    maxAtlasWidth?: number;
    chunkSize?: number;
    reporter?: ProgressReporter;
    scheduler?: (cb: () => void) => void;
  },
): Promise<PackedAtlas> {
  const maxAtlasWidth = opts?.maxAtlasWidth ?? 4096;
  let currentX = 0;
  let currentY = 0;
  let rowHeight = 0;
  let requiredWidth = 0;
  const tiles: AtlasTile[] = [];

  await chunkedLoop(
    textures,
    opts?.chunkSize ?? 16,
    (tex) => {
      if (currentX + tex.width > maxAtlasWidth && currentX > 0) {
        currentX = 0;
        currentY += rowHeight;
        rowHeight = 0;
      }

      tiles.push({
        id: tex.id,
        name: tex.name,
        x: currentX,
        y: currentY,
        width: tex.width,
        height: tex.height,
        target,
      });

      currentX += tex.width;
      if (currentX > requiredWidth) requiredWidth = currentX;
      if (tex.height > rowHeight) rowHeight = tex.height;
    },
    {
      reporter: opts?.reporter,
      labelPrefix: `Packing ${target}`,
      scheduler: opts?.scheduler,
    },
  );

  const totalHeight = currentY + rowHeight;
  const pot = (v: number) => Math.max(32, Math.pow(2, Math.ceil(Math.log2(v || 1))));
  return {
    target,
    width: pot(requiredWidth),
    height: pot(totalHeight),
    tiles,
    textureCount: tiles.length,
  };
}

export function hitTestAtlasTile(atlas: PackedAtlas, px: number, py: number): AtlasTile | null {
  for (const tile of atlas.tiles) {
    if (px >= tile.x && px < tile.x + tile.width && py >= tile.y && py < tile.y + tile.height) {
      return tile;
    }
  }
  return null;
}

export function calculateFitToView(
  atlasWidth: number,
  atlasHeight: number,
  viewWidth: number,
  viewHeight: number
): { scale: number; fitScale: number } {
  if (atlasWidth <= 0 || atlasHeight <= 0) return { scale: 1, fitScale: 1 };
  const scaleX = viewWidth / atlasWidth;
  const scaleY = viewHeight / atlasHeight;
  const fitScale = Math.min(scaleX, scaleY);
  const scale = Math.max(0.05, Math.min(10.0, fitScale));
  return { scale, fitScale };
}
