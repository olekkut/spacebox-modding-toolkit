import type { StudioElement, StudioProject, StudioTextureSlot } from '../../core/model-studio';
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

/**
 * An undo snapshot of `project` (as cloneProjectSnapshot makes), except that a layer with the same bytes as in `prev`
 * reuses `prev`'s buffer instead of being copied: no copy and no garbage for layers the step did not change.
 */
export function snapshotProject(project: StudioProject, prev: ProjectSnapshot | undefined): ProjectSnapshot {
  const layer = (live: Uint8Array, old: Uint8Array | undefined): Uint8Array => (old && sameBytes(live, old) ? old : live.slice());
  const elements = JSON.parse(JSON.stringify(project.elements)) as StudioElement[];
  const { width, height } = project.texture;
  if (project.textures?.length) {
    const prevById = new Map((prev?.textures ?? []).map((t) => [t.id, t]));
    const textures = project.textures.map((t): StudioTextureSlot => {
      const o = prevById.get(t.id);
      const fit = o && o.width === t.width && o.height === t.height ? o : undefined;
      return { ...t, on: layer(t.on, fit?.on), off: layer(t.off, fit?.off), em: layer(t.em, fit?.em) };
    });
    const idx = Math.max(0, project.textures.indexOf(project.texture as StudioTextureSlot));
    const active = textures[idx]!;
    return { elements, on: active.on, off: active.off, em: active.em, width, height, textures, activeTexture: idx, cubeMapping: project.meta.cubeMapping };
  }
  const fit = prev && !prev.textures?.length && prev.width === width && prev.height === height ? prev : undefined;
  const t = project.texture;
  return { elements, on: layer(t.on, fit?.on), off: layer(t.off, fit?.off), em: layer(t.em, fit?.em), width, height, cubeMapping: project.meta.cubeMapping };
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
