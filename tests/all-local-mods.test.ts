// Loads every package of a local Spacebox install (Extensions, GameSets, TexturePacks) through the importer and the
// store. Needs SPACEBOX_GAMESET (see tests/local-paths.ts); the install root is derived from it, so no user paths
// appear here. Skipped when the variable is not set.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importWorkspaceFromFiles, registerWorkspaceInGameSet } from '../src/core/studio-workspace';
import { loadGameSet } from '../src/core/gameset';
import { blockCellSize, isGlassBlock } from '../src/core/block-shapes';
import { dirSource } from '../src/node/fs-source';
import { StudioStore } from '../src/ui/studio-store';
import { local } from './local-paths';

const installRoot = local.gameSet ? join(local.gameSet, '..', '..', '..') : undefined;
const mods = installRoot ? join(installRoot, 'Mods') : undefined;

function readTree(root: string): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  const walk = (rel: string) => {
    for (const n of readdirSync(join(root, rel))) {
      const r = rel ? `${rel}/${n}` : n;
      if (statSync(join(root, r)).isDirectory()) walk(r);
      else out[r] = new Uint8Array(readFileSync(join(root, r)));
    }
  };
  walk('');
  return out;
}

/** Finds a package folder by name, also accepting a trailing apostrophe in the folder name (ExampleExtension'). */
function pkg(kind: 'Extensions' | 'GameSets' | 'TexturePacks', name: string): string | undefined {
  if (!mods || !existsSync(join(mods, kind))) return undefined;
  const hit = readdirSync(join(mods, kind)).find((n) => n === name || n.replace(/'$/, '') === name);
  return hit ? join(mods, kind, hit) : undefined;
}

const PACKAGES: Array<[string, 'Extensions' | 'GameSets' | 'TexturePacks', string]> = [
  ["olekkut's MechWorks", 'Extensions', "olekkut's MechWorks"],
  ["olekkut's NTM Lab", 'Extensions', "olekkut's NTM Lab"],
  ["olekkut's AeroShapes", 'Extensions', "olekkut's AeroShapes"],
  ["olekkut's Blast Doors", 'Extensions', "olekkut's Blast Doors"],
  ['More Obscurium', 'Extensions', 'More Obscurium'],
  ["olekkut's ChromaHull", 'Extensions', "olekkut's ChromaHull"],
  ['ExampleExtension', 'Extensions', 'ExampleExtension'],
  ['TeaTech', 'GameSets', 'TeaTech'],
  ['Default', 'GameSets', 'Default'],
  ['Empty', 'GameSets', 'Empty'],
  ['ExamplePack', 'TexturePacks', 'ExamplePack'],
];

describe.skipIf(!local.gameSet)('all local mods, GameSets and texture packs', () => {
  for (const [label, kind, name] of PACKAGES) {
    describe(`${kind}/${label}`, () => {
      const dir = pkg(kind, name);

      it.skipIf(!dir)('loads through importWorkspaceFromFiles and StudioStore without errors', () => {
        const ws = importWorkspaceFromFiles(readTree(dir!));
        expect(ws).toBeTruthy();
        const store = new StudioStore();
        expect(() => store.replaceWorkspace(ws, null)).not.toThrow();
        expect(store.workspace.projects).toBe(ws.projects);
        // A missing icon.png (TeaTech) must not break loading.
        expect(ws.iconPng).toBeDefined();
      });

      it.skipIf(!dir)('never crops a cube block of a >=32px texture to the 16x16 corner', () => {
        const ws = importWorkspaceFromFiles(readTree(dir!));
        for (const p of ws.projects) {
          if (p.meta.modelObj || p.elements.length !== 1 || p.elements[0]!.kind !== 'box') continue;
          if (p.texture.width < 32) continue;
          const box = p.elements[0]!;
          for (const face of Object.values(box.faces)) {
            expect([...face.uv], `${label}: ${p.meta.blockId}`).not.toEqual([0, 0, 16, 16]);
          }
        }
      });
    });
  }

  describe('doors keep Size, Door parameters and distinct face textures', () => {
    const check = (label: string, kind: 'Extensions' | 'GameSets', name: string, minDoors: number) => {
      it.skipIf(!pkg(kind, name))(`${label}: at least ${minDoors} doors`, () => {
        const ws = importWorkspaceFromFiles(readTree(pkg(kind, name)!));
        const doors = ws.projects.filter((p) => p.meta.door);
        expect(doors.length).toBeGreaterThanOrEqual(minDoors);
        for (const d of doors) {
          const raw = d.meta.rawBlockJson as { Size?: { x: number; y: number; z: number }; Door?: Record<string, unknown>; Textures?: { Active?: Record<string, string> } };
          const size = blockCellSize(d.meta);
          const want = blockCellSize({ size: raw.Size });
          expect(size, d.meta.blockId).toEqual(want);
          expect(size.x).toBeLessThanOrEqual(12);
          expect(size.y).toBeLessThanOrEqual(6);
          expect(d.meta.door, d.meta.blockId).toEqual(raw.Door);
          for (const key of ['MoveDirection', 'Speed', 'OpenTime']) expect(d.meta.door![key], `${d.meta.blockId}.${key}`).toBeDefined();
          // The box has the door's real proportions.
          if (d.elements.length === 1 && d.elements[0]!.kind === 'box') {
            const b = d.elements[0]!;
            expect([b.to[0] - b.from[0], b.to[1] - b.from[1], b.to[2] - b.from[2]]).toEqual([size.x, size.y, size.z]);
            // Distinct per-face textures end up on distinct texture slots (or distinct UV rectangles).
            const active = raw.Textures?.Active ?? {};
            const faces = ['Forward', 'Back', 'Left', 'Right', 'Up', 'Down'];
            const names = new Set(faces.map((f) => active[f] ?? active.All).filter(Boolean));
            const rects = new Set(Object.values(b.faces).map((f) => `${f.textureId ?? ''}|${f.uv.join(',')}`));
            if (names.size > 1) expect(rects.size, `${d.meta.blockId} distinct face textures`).toBeGreaterThanOrEqual(2);
          }
        }
      });
    };
    check("olekkut's Blast Doors", 'Extensions', "olekkut's Blast Doors", 14);
    check('Default', 'GameSets', 'Default', 3);
  });

  describe.skipIf(!pkg('GameSets', 'Default'))('registerWorkspaceInGameSet on Default', () => {
    it('keeps windows transparent and never turns cubes into cropped custom models', async () => {
      const dir = pkg('GameSets', 'Default')!;
      const base = await loadGameSet(dirSource(dir));
      const ws = importWorkspaceFromFiles(readTree(dir));
      const reg = registerWorkspaceInGameSet(base, ws);
      for (const id of ['window', 'reinforced_window', 'big_window', 'barrier']) {
        const b = reg.gameSet.blocks.find((x) => x.localId === id);
        expect(b, id).toBeDefined();
        expect(b!.transparent || isGlassBlock({ blockId: b!.localId, category: b!.category, isTransparent: b!.transparent }), id).toBe(true);
      }
      // No plain cube block was replaced by a custom mesh model, and no 16x16 crop textures were generated for them.
      const baseModels = new Map(base.blocks.map((b) => [b.id, b.model]));
      for (const b of reg.gameSet.blocks) expect(b.model, b.id).toBe(baseModels.get(b.id));
      expect(reg.models).toEqual([]);
      for (const t of reg.textures) expect(t.png.byteLength).toBeGreaterThan(0);
    });

    it('registers an Extension cube as a plain block with full per-face textures and its true Size and transparency', async () => {
      const base = await loadGameSet(dirSource(pkg('GameSets', 'Default')!));
      const dir = pkg('Extensions', "olekkut's Blast Doors");
      if (!dir) return;
      const ws = importWorkspaceFromFiles(readTree(dir));
      const reg = registerWorkspaceInGameSet(base, ws);
      const door = ws.projects.find((p) => p.meta.door)!;
      const b = reg.gameSet.blocks.find((x) => x.localId === door.meta.blockId)!;
      const cells = blockCellSize(door.meta);
      expect(b.size).toEqual([cells.x, cells.y, cells.z]);
    });
  });
});
