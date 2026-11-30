import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudioStore } from '../src/ui/studio-store';
import type { ItemJSON } from '../src/core/items';
import type { MobJSON } from '../src/core/mobs';

describe('Browser-uncovered StudioStore safeguards', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('pushEntityChange no-op deduplication', () => {
    it('ignores repeated identical saves on blur/change so undo pops the real edit in one step', () => {
      const store = new StudioStore();
      const initial: ItemJSON = { ID: 'plasma_torch', Name: 'New Item 1', Type: 'item' };
      store.entities.items.set('plasma_torch', JSON.parse(JSON.stringify(initial)) as ItemJSON);
      store.pushEntityChange({
        kind: 'item',
        entityId: 'plasma_torch',
        filePath: 'Items/plasma_torch.json',
        description: 'Create item',
        before: null,
        after: JSON.parse(JSON.stringify(initial)) as ItemJSON,
      });

      // Panel mutates entity in place and records first change event
      const item = store.entities.items.get('plasma_torch')!;
      item.Name = 'Carbon Plasma Torch';
      store.pushEntityChange({
        kind: 'item',
        entityId: 'plasma_torch',
        filePath: 'Items/plasma_torch.json',
        description: 'Edit item plasma_torch',
        before: JSON.parse(JSON.stringify(item)) as ItemJSON,
        after: JSON.parse(JSON.stringify(item)) as ItemJSON,
      });

      // Subsequent blur fires save again without any field delta
      store.pushEntityChange({
        kind: 'item',
        entityId: 'plasma_torch',
        filePath: 'Items/plasma_torch.json',
        description: 'Edit item plasma_torch',
        before: JSON.parse(JSON.stringify(item)) as ItemJSON,
        after: JSON.parse(JSON.stringify(item)) as ItemJSON,
      });

      // Single undo must revert directly to 'New Item 1'
      expect(store.undo('mod')).toBe(true);
      expect(store.entities.items.get('plasma_torch')?.Name).toBe('New Item 1');

      // Single redo must restore 'Carbon Plasma Torch'
      expect(store.redo('mod')).toBe(true);
      expect(store.entities.items.get('plasma_torch')?.Name).toBe('Carbon Plasma Torch');
    });

    it('does not mark clean baselines dirty on no-op save, while still recording ID-only renames', () => {
      const store = new StudioStore();
      store.loadBlankMod();
      const baseItem: ItemJSON = { ID: 'iron_rod', Name: 'Iron Rod', Type: 'item' };
      store.entities.items.set('iron_rod', JSON.parse(JSON.stringify(baseItem)) as ItemJSON);
      store.seedMissingEntityBaselines();
      expect(store.dirty).toBe(false);

      // No-op save with identical before/after against seeded baseline
      store.pushEntityChange({
        kind: 'item',
        entityId: 'iron_rod',
        filePath: 'Items/iron_rod.json',
        description: 'No-op save',
        before: JSON.parse(JSON.stringify(baseItem)) as ItemJSON,
        after: JSON.parse(JSON.stringify(baseItem)) as ItemJSON,
      });
      expect(store.dirty).toBe(false);
      expect(store.canUndo('mod')).toBe(false);

      // Rename with identical payload except ID/previousEntityId IS recorded
      const renamedItem: ItemJSON = { ...baseItem, ID: 'steel_rod' };
      store.entities.items.delete('iron_rod');
      store.entities.items.set('steel_rod', JSON.parse(JSON.stringify(renamedItem)) as ItemJSON);
      store.pushEntityChange({
        kind: 'item',
        entityId: 'steel_rod',
        previousEntityId: 'iron_rod',
        filePath: 'Items/steel_rod.json',
        previousFilePath: 'Items/iron_rod.json',
        description: 'Rename item',
        before: JSON.parse(JSON.stringify(baseItem)) as ItemJSON,
        after: JSON.parse(JSON.stringify(baseItem)) as ItemJSON,
      });
      expect(store.canUndo('mod')).toBe(true);
    });
  });

  describe('hydrateInstallResources dev probe gating', () => {
    it('does not fetch /__dev/file when /__dev/info reports gameset: false', async () => {
      const requestedUrls: string[] = [];
      vi.stubGlobal('location', { href: 'http://127.0.0.1:5173/' });
      vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        return new Response(JSON.stringify({ gameset: false, model: null }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }));

      const store = new StudioStore();
      const mob: MobJSON = {
        Id: 'drone',
        Behaviour: 'passive',
        Model: 'Resources/Models/Mobs/drone.obj',
        Texture: '',
        Health: 100,
      };
      store.entities.mobs.set('drone', mob);
      await store.hydrateInstallResources();

      expect(requestedUrls).toEqual(['/__dev/info']);
    });

    it('fetches /__dev/file only for paths advertised in /__dev/list when gameset: true', async () => {
      const requestedUrls: string[] = [];
      const helpDoc = JSON.stringify({
        Types: {
          BlockJSON: {
            Fields: {
              Id: { Summary: 'Unique block identifier' },
            },
          },
        },
      });
      vi.stubGlobal('location', { href: 'http://127.0.0.1:5173/' });
      vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url === '/__dev/info') {
          return new Response(JSON.stringify({ gameset: true, model: null }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url === '/__dev/list') {
          return new Response(JSON.stringify(['Resources/Editor/field-help.json']), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.startsWith('/__dev/file?p=')) {
          return new Response(helpDoc, {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('', { status: 404 });
      }));

      const store = new StudioStore();
      const mob: MobJSON = {
        Id: 'drone',
        Behaviour: 'passive',
        Model: 'Resources/Models/Mobs/missing.obj',
        Texture: '',
        Health: 100,
      };
      store.entities.mobs.set('drone', mob);
      await store.hydrateInstallResources();

      expect(requestedUrls).toEqual([
        '/__dev/info',
        '/__dev/list',
        '/__dev/file?p=Resources%2FEditor%2Ffield-help.json',
      ]);
      expect(requestedUrls.some((u) => u.includes('missing.obj'))).toBe(false);
    });
  });
});
