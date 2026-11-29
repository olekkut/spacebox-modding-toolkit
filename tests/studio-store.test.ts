import { describe, expect, it, beforeEach } from 'vitest';
import { StudioStore, type StudioChangeKind } from '../src/ui/studio-store';
import type { ItemJSON } from '../src/core/items';
import type { ProjectileJSON } from '../src/core/projectiles';

describe('StudioStore Extended State Management', () => {
  let store: StudioStore;

  beforeEach(() => {
    store = new StudioStore();
  });

  describe('Full GameSet Entity Management', () => {
    it('initializes with empty entity collections and clean dirty state', () => {
      expect(store.entities).toBeDefined();
      expect(store.entities.items).toBeDefined();
      expect(store.entities.projectiles).toBeDefined();
      expect(store.entities.mobs).toBeDefined();
      expect(store.dirty).toBe(false);
      expect(store.getDirtyFiles()).toHaveLength(0);
    });

    it('adds, retrieves, and mutates GameSet entities', () => {
      const newItem: ItemJSON = {
        ID: 'laser_battery',
        Name: 'Laser Battery',
        Description: 'High capacity battery',
        Type: 'item',
        Category: 'items',
        Sprite: 'batteryIcon',
        MaxStack: 16,
        ModelDepth: 1.0,
      };

      store.entities.items.set(newItem.ID, newItem);
      expect(store.entities.items.get('laser_battery')).toEqual(newItem);
    });
  });

  describe('Fine-Grained Dirty Tracking', () => {
    it('marks individual file dirty and updates global dirty getter', () => {
      expect(store.dirty).toBe(false);
      expect(store.isDirty('Items/Components/battery.json')).toBe(false);

      store.markDirty('Items/Components/battery.json', 'item');

      expect(store.isDirty('Items/Components/battery.json')).toBe(true);
      expect(store.dirty).toBe(true);
      expect(store.getDirtyFiles()).toContain('Items/Components/battery.json');
    });

    it('clears specific dirty file while retaining other dirty files', () => {
      store.markDirty('Items/a.json', 'item');
      store.markDirty('Projectiles/p.json', 'projectile');

      expect(store.getDirtyFiles()).toHaveLength(2);

      store.clearDirty('Items/a.json');

      expect(store.isDirty('Items/a.json')).toBe(false);
      expect(store.isDirty('Projectiles/p.json')).toBe(true);
      expect(store.dirty).toBe(true);
    });

    it('clears all dirty state on saved notification', () => {
      store.markDirty('config.json', 'meta');
      store.markDirty('disassembly.json', 'disassembly');
      expect(store.dirty).toBe(true);

      store.notify('saved');

      expect(store.dirty).toBe(false);
      expect(store.getDirtyFiles()).toHaveLength(0);
    });
  });

  describe('Multi-Entity Undo / Redo Stacks', () => {
    it('pushes entity change and accurately tracks canUndo / canRedo', () => {
      const before: ProjectileJSON = {
        Speed: 10,
        MaxTravelDistance: 50,
        Length: 1,
        Thickness: 0.2,
        Color: { r: 255, g: 0, b: 0 },
        Damage: 20,
        DamageBlocks: 10,
        Penetration: 50,
        MaximumBlocksCanDestroy: 1,
        DropBlock: false,
        RicochetAngle: 0,
        PossibleRicochets: 0,
        ImpactSphere: false,
        ImpactExplosionRadius: 0,
      };
      const after: ProjectileJSON = { ...before, Speed: 25, Damage: 60 };

      store.entities.projectiles.set('p_laser', before);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);

      store.pushEntityChange({
        kind: 'projectile',
        entityId: 'p_laser',
        filePath: 'Projectiles/p_laser.json',
        description: 'Update laser projectile speed and damage',
        before,
        after,
      });
      store.entities.projectiles.set('p_laser', after);

      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(false);

      // Undo operation
      const undoSuccess = store.undo();
      expect(undoSuccess).toBe(true);
      expect(store.entities.projectiles.get('p_laser')?.Speed).toBe(10);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);

      // Redo operation
      const redoSuccess = store.redo();
      expect(redoSuccess).toBe(true);
      expect(store.entities.projectiles.get('p_laser')?.Speed).toBe(25);
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(false);
    });

    it('preserves existing block model 3D undo/redo independently of entity undo/redo', () => {
      // 3D block model paint undo
      store.pushUndo();
      expect(store.canUndo()).toBe(true);

      // Entity undo
      store.pushEntityChange({
        kind: 'meta',
        entityId: 'config',
        filePath: 'config.json',
        description: 'Change version',
        before: { Version: '1.0' },
        after: { Version: '1.1' },
      });

      // Undo entity first
      store.undo();
      // Block model undo is still available on stack
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('Reactive Subscriptions & Notifications', () => {
    it('notifies general subscribers with change kind and detail', () => {
      const events: StudioChangeKind[] = [];
      const unsub = store.subscribe((kind) => {
        events.push(kind);
      });

      store.notify('item', { action: 'create', entityId: 'new_gem' });
      store.notify('recipe', { action: 'update', entityId: 'crusher' });

      expect(events).toEqual(['item', 'recipe']);
      unsub();

      store.notify('mob');
      expect(events).toEqual(['item', 'recipe']); // No new events after unsub
    });

    it('notifies typed listeners registered via on(kind)', () => {
      let notifiedDetail: unknown = null;
      store.on('disassembly', (detail) => {
        notifiedDetail = detail;
      });

      store.notify('item', { entityId: 'ignored' });
      expect(notifiedDetail).toBeNull();

      store.notify('disassembly', { action: 'update', entityId: 'furnace' });
      expect(notifiedDetail).toEqual({ action: 'update', entityId: 'furnace' });
    });

    it('batches multiple change notifications via batch(fn)', () => {
      const receivedKinds: StudioChangeKind[] = [];
      store.subscribe((kind) => receivedKinds.push(kind));

      store.batch(() => {
        store.notify('item');
        store.notify('item');
        store.notify('recipe');
      });

      // Batched events coalesce duplicate kinds
      expect(receivedKinds).toEqual(['item', 'recipe']);
    });
  });
});
