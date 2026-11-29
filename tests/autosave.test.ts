import { describe, it, expect } from 'vitest';
import {
  autosaveMeta, decodeTagged, deserializeAutosaveSnapshot, encodeTagged, pruneAutosaves, serializeAutosaveSnapshot,
} from '../src/core/autosave';
import { addTextureSlot, createPresetProject, readPixel, paintPixel } from '../src/core/model-studio';
import { StudioStore } from '../src/ui/studio-store';

describe('autosave snapshots', () => {
  it('tags Uint8Array, Map and Set values through JSON', () => {
    const v = { a: new Uint8Array([1, 2, 250]), m: new Map([['x', { n: 1 }]]), s: new Set(['q']) };
    const back = decodeTagged<typeof v>(encodeTagged(v));
    expect(Array.from(back.a)).toEqual([1, 2, 250]);
    expect(back.m.get('x')).toEqual({ n: 1 });
    expect(back.s.has('q')).toBe(true);
  });

  it('round-trips a workspace with pixels, texture slots and entities, leaving out binary asset maps', () => {
    const store = new StudioStore();
    const p = createPresetProject();
    paintPixel(p.texture, 2, 3, [10, 20, 30, 255]);
    addTextureSlot(p, 'second.png', 16, 16);
    paintPixel(p.texture, 1, 1, [200, 0, 0, 255]);
    store.workspace.projects = [p];
    store.workspace.modName = 'Test Mod';
    store.entities.items.set('ingot', { ID: 'ingot', Name: 'Ingot' } as any);
    store.entities.soundFiles.set('big.ogg', new Uint8Array(1000));
    store.markDirty('Items/ingot.json');
    const { meta, text } = store.snapshotText(1_700_000_000_000);
    expect(meta.modName).toBe('Test Mod');
    expect(meta.dirtyFiles).toContain('Items/ingot.json');
    expect(text).not.toContain('big.ogg'); // binary asset maps are not stored

    const snap = deserializeAutosaveSnapshot(text);
    const q = snap.workspace.projects[0]!;
    expect(q.textures?.length).toBe(2);
    expect(q.texture).toBe(q.textures![1]); // the active slot link survives
    expect(readPixel(q.textures![0]!, 'on', 2, 3)).toEqual([10, 20, 30, 255]);
    expect(readPixel(q.texture, 'on', 1, 1)).toEqual([200, 0, 0, 255]);
    expect((snap.entities.items as Map<string, unknown>).get('ingot')).toEqual({ ID: 'ingot', Name: 'Ingot' });
  });

  it('restores a snapshot into the store, keeps loaded binary assets and marks the session unsaved', () => {
    const a = new StudioStore();
    a.workspace.projects = [createPresetProject()];
    a.workspace.modName = 'Before';
    a.entities.items.set('gear', { ID: 'gear', Name: 'Gear' } as any);
    a.markDirty('Items/gear.json');
    const { text } = a.snapshotText();

    const b = new StudioStore();
    b.entities.soundFiles.set('keep.ogg', new Uint8Array([1]));
    b.restoreSnapshotText(text);
    expect(b.workspace.modName).toBe('Before');
    expect(b.entities.items.get('gear')).toEqual({ ID: 'gear', Name: 'Gear' });
    expect(b.entities.soundFiles.get('keep.ogg')).toBeDefined();
    expect(b.dirty).toBe(true);
    expect(b.getDirtyFiles()).toContain('Items/gear.json');
  });

  it('keeps the newest 10', () => {
    const list = Array.from({ length: 13 }, (_, i) => ({ at: i }));
    const [kept, removed] = pruneAutosaves(list);
    expect(kept.length).toBe(10);
    expect(kept[0]!.at).toBe(12);
    expect(removed.map((r) => r.at)).toEqual([2, 1, 0]);
  });

  it('builds metadata', () => {
    const store = new StudioStore();
    const m = autosaveMeta(store.workspace, ['a'], 5);
    expect(m.at).toBe(5);
    expect(m.id).toMatch(/^as_/);
    expect(serializeAutosaveSnapshot({ meta: m, workspace: store.workspace, entities: store.entities })).toContain('"format":1');
  });
});
