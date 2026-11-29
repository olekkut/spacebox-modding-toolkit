import { describe, expect, it } from 'vitest';
import { decode } from 'fast-png';
import { DOORS_FOLDER_NAME, buildDoorsFiles, doorDefs, doorsGameBlocks, withDoors } from '../src/core/doors';
import { fallbackGameSet } from '../src/core/fallback';

const dec = new TextDecoder();
const files = buildDoorsFiles();
const read = (p: string) => JSON.parse(dec.decode(files[p]!));
const defs = doorDefs();
const json = (id: string) => read(`Blocks/Doors/${id}/${id}.json`);
const dims = (p: string) => { const i = decode(files[p]!); return [i.width, i.height]; };

describe("olekkut's Blast Doors", () => {
  it('has the extension config', () => {
    const c = read('config.json');
    expect(c).toMatchObject({ ModId: 'olekkut_doors', ModName: "olekkut's Blast Doors", Extends: 'default', Version: '0.1.0', Author: 'olekkut' });
    expect(DOORS_FOLDER_NAME).toBe(c.ModName);
    expect(c.Description.length).toBeLessThanOrEqual(78);
  });

  it('has 14 searchable doors from 1x1x1 to 12x6x1', () => {
    expect(defs).toHaveLength(14);
    for (const d of defs) {
      expect(d.localId).toContain('_door');
      expect(d.name).toContain('Door');
      expect(d.name.length).toBeLessThanOrEqual(20);
      expect(json(d.localId)).toMatchObject({ Type: 'door', Category: 'doors', ID: d.localId });
    }
    const sizes = defs.map((d) => d.size.join('x'));
    expect(sizes).toContain('1x1');
    expect(sizes).toContain('12x6');
    expect(json('carrier_gate_door')).toMatchObject({ Size: { x: 12, y: 6, z: 1 }, Mass: 80, Durability: 255, PowerToDrill: 5, Door: { MoveDirection: 'Up', Speed: 1, OpenTime: 8 } });
    expect(json('crew_airlock_side_door').Door.MoveDirection).toBe('Right');
    expect(json('glass_airlock_door').IsTransparent).toBe(true);
    expect(json('duct_hatch_door')).not.toHaveProperty('TextureFit');
    expect(json('duct_hatch_door')).not.toHaveProperty('Size'); // single cell, like vanilla 1x1x1 blocks
    expect(read('Blocks/order.json')).toHaveLength(14);
  });

  it('fits multi-cell door art over the whole door instead of tiling it', () => {
    for (const d of defs) {
      const j = json(d.localId), dir = `Blocks/Doors/${d.localId}`;
      const [w, h] = d.size;
      if (w > 1 || h > 1) expect(j.TextureFit, d.localId).toBe(true);
      const t = j.Textures.Active;
      expect(dims(`${dir}/${t.Forward}.png`), `${d.localId} Forward`).toEqual([w * 32, h * 32]);
      expect(dims(`${dir}/${t.Back}.png`), `${d.localId} Back`).toEqual([w * 32, h * 32]);
      expect(dims(`${dir}/${t.Left}.png`)).toEqual([32, h * 32]);
      expect(dims(`${dir}/${t.Right}.png`)).toEqual([32, h * 32]);
      expect(dims(`${dir}/${t.Up}.png`)).toEqual([w * 32, 32]);
      expect(dims(`${dir}/${t.Down}.png`)).toEqual([w * 32, 32]);
    }
    expect(dims('Blocks/Doors/carrier_gate_door/drCarrierFront.png')).toEqual([384, 192]);
    expect(dims('Blocks/Doors/ntm_silo_hatch_door/drSiloFront.png')).toEqual([160, 160]);
  });

  it('gives glowing doors Inactive textures and matching Emissions masks', () => {
    const glowing = ['containment_rad_door', 'hangar_blast_up_door', 'hangar_blast_side_door', 'ntm_silo_hatch_door', 'frigate_hangar_door', 'cruiser_hangar_door', 'carrier_gate_door', 'crew_airlock_side_door'];
    for (const id of glowing) {
      const dir = `Blocks/Doors/${id}`, name = json(id).Textures.Active.Forward as string;
      expect(json(id).Textures.Inactive.Forward).toBe(`${name}Off`);
      const em = decode(files[`${dir}/Emissions/${name}.png`]!);
      expect([em.width, em.height]).toEqual(dims(`${dir}/${name}.png`));
      expect(dims(`${dir}/${name}Off.png`)).toEqual(dims(`${dir}/${name}.png`));
      let lit = 0; for (let i = 3; i < em.data.length; i += 4) if (em.data[i]! > 0) lit++;
      expect(lit, id).toBeGreaterThan(0);
      expect(lit, id).toBeLessThan(em.width * em.height / 4);
    }
    expect(Object.keys(files).some((p) => p.includes('/carrier_gate_door/') && p.includes('SideV') && p.includes('Emissions'))).toBe(false);
  });

  it('stays inside Spacebox ranges with ASCII-only text and number-free descriptions', () => {
    for (const d of defs) {
      const j = json(d.localId);
      for (const k of ['Mass', 'Durability']) { expect(j[k]).toBeGreaterThanOrEqual(1); expect(j[k]).toBeLessThanOrEqual(255); }
      const size = j.Size ?? { x: 1, y: 1, z: 1 };
      for (const v of [size.x, size.y, size.z]) { expect(v).toBeGreaterThanOrEqual(1); expect(v).toBeLessThanOrEqual(16); }
      expect(j.Description).not.toMatch(/\d/);
      expect(j.Door.Speed).toBeGreaterThanOrEqual(0.1);
    }
    const strings: string[] = [];
    const walk = (v: unknown) => { if (typeof v === 'string') strings.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    for (const [p, bytes] of Object.entries(files)) if (p.endsWith('.json')) walk(JSON.parse(dec.decode(bytes)));
    expect(strings.length).toBeGreaterThan(150);
    for (const s of strings) expect(s).toMatch(/^[\x20-\x7E]*$/);
  });

  it('adds the doors to a GameSet only when enabled, keeping their sizes', () => {
    const base = fallbackGameSet();
    const gs = withDoors(base);
    expect(base.blocks.some((b) => b.id.startsWith('olekkut_doors:'))).toBe(false);
    expect(gs.blocks.filter((b) => b.id.startsWith('olekkut_doors:'))).toHaveLength(14);
    expect(gs.byId.get('olekkut_doors:carrier_gate_door')?.size).toEqual([12, 6, 1]);
    expect(doorsGameBlocks().every((b) => b.type === 'door')).toBe(true);
  });
});
