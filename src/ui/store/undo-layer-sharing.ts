import type { ProjectSnapshot } from './store-types-and-autosave';

/**
 * Undo steps keep whole copies of every texture layer. On a big texture (a 2048 px layer is 16 MiB) thirty steps of
 * three layers reach gigabytes, although most steps change one layer or none. Undo snapshots are never written to
 * after they are taken (undo and redo copy out of them), so a layer that did not change can share the previous
 * step's buffer, and the history is held to a byte budget on top of its step limit.
 */

/** Bytes of texture layers one block's undo history may hold before the oldest steps go. */
export const UNDO_TEXTURE_BYTE_BUDGET = 256 * 1024 * 1024;
/** Steps kept even when they are over the budget. */
export const UNDO_MIN_STEPS = 5;

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  let i = 0;
  if (a.byteOffset % 4 === 0 && b.byteOffset % 4 === 0) {
    const n = a.length >> 2;
    const wa = new Uint32Array(a.buffer, a.byteOffset, n);
    const wb = new Uint32Array(b.buffer, b.byteOffset, n);
    for (; i < n; i++) if (wa[i] !== wb[i]) return false;
    i = n << 2;
  }
  for (; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

const LAYERS = ['on', 'off', 'em'] as const;

/** Points each layer of `next` that has the same bytes as in `prev` at `prev`'s buffer. */
export function shareUnchangedLayers(next: ProjectSnapshot, prev: ProjectSnapshot | undefined): void {
  if (!prev) return;
  if (next.textures?.length) {
    const prevById = new Map((prev.textures ?? []).map((t) => [t.id, t]));
    for (const slot of next.textures) {
      const old = prevById.get(slot.id);
      if (!old || old.width !== slot.width || old.height !== slot.height) continue;
      for (const k of LAYERS) if (sameBytes(slot[k], old[k])) slot[k] = old[k];
    }
    // The top-level layers are the active slot's; keep them the same buffers.
    const active = next.textures[next.activeTexture ?? 0] ?? next.textures[0]!;
    for (const k of LAYERS) next[k] = active[k];
    return;
  }
  if (prev.textures?.length || prev.width !== next.width || prev.height !== next.height) return;
  for (const k of LAYERS) if (sameBytes(next[k], prev[k])) next[k] = prev[k];
}

function snapshotLayers(sn: ProjectSnapshot): Uint8Array[] {
  const out = [sn.on, sn.off, sn.em];
  for (const t of sn.textures ?? []) out.push(t.on, t.off, t.em);
  return out;
}

/** Bytes held by the texture layers of these snapshots, a shared buffer counted once. */
export function undoTextureBytes(stack: readonly ProjectSnapshot[]): number {
  const seen = new Set<Uint8Array>();
  let bytes = 0;
  for (const sn of stack) {
    for (const layer of snapshotLayers(sn)) {
      if (seen.has(layer)) continue;
      seen.add(layer);
      bytes += layer.byteLength;
    }
  }
  return bytes;
}

/** Drops the oldest steps while the stack is over `budget` bytes, keeping at least `minSteps`. */
export function trimUndoToBudget(stack: ProjectSnapshot[], budget = UNDO_TEXTURE_BYTE_BUDGET, minSteps = UNDO_MIN_STEPS): void {
  while (stack.length > minSteps && undoTextureBytes(stack) > budget) stack.shift();
}
