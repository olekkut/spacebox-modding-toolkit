import { describe, expect, it } from 'vitest';
import {
  addTextureSlot,
  createBoxElement,
  createCylinderElement,
  createPresetProject,
  findTextureSlot,
  nextTextureSlotId,
  removeTextureSlot,
  renameTextureSlot,
  repairDuplicateSlotIds,
  textureSlotUses,
  type StudioBox,
  type StudioProject,
} from '../src/core/model-studio';

/** One box using `front` on its south face and `body` everywhere else, a cylinder on `body`, and an unused `spare`. */
function project(): StudioProject {
  const p = createPresetProject('furnace_core');
  const box = createBoxElement({ from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] });
  const cyl = createCylinderElement();
  p.elements = [box, cyl];
  const body = addTextureSlot(p, 'body.png', 16, 16);
  const front = addTextureSlot(p, 'front.png', 16, 16);
  addTextureSlot(p, 'spare.png', 16, 16);
  // addTextureSlot turned the original texture into the first slot; drop it so `body` is first.
  p.textures = p.textures!.filter((t) => t.name !== `${p.meta.blockId}.png`);
  for (const f of ['north', 'east', 'west', 'up', 'down'] as const) box.faces[f].textureId = body.id;
  box.faces.south.textureId = front.id;
  cyl.textureId = body.id;
  return p;
}

const slotId = (p: StudioProject, name: string) => p.textures!.find((t) => t.name === name)!.id;

describe('Texture slot uses', () => {
  it('lists every visible face and part that shows a texture', () => {
    const p = project();
    expect(textureSlotUses(p, slotId(p, 'front.png')).map((u) => u.face)).toEqual(['south']);
    const body = textureSlotUses(p, slotId(p, 'body.png'));
    expect(body).toHaveLength(6);
    expect(body.filter((u) => !u.face)).toHaveLength(1);
    expect(textureSlotUses(p, slotId(p, 'spare.png'))).toEqual([]);
  });

  it('skips hidden faces and counts faces without a texture as using the first one', () => {
    const p = project();
    const box = p.elements[0] as StudioBox;
    box.faces.south.hidden = true;
    expect(textureSlotUses(p, slotId(p, 'front.png'))).toEqual([]);
    box.faces.north.textureId = undefined;
    expect(textureSlotUses(p, slotId(p, 'body.png')).some((u) => u.face === 'north')).toBe(true);
  });
});

describe('Removing a texture', () => {
  it('removes an unused texture and keeps the edited one valid', () => {
    const p = project();
    p.texture = findTextureSlot(p, slotId(p, 'spare.png'));
    expect(removeTextureSlot(p, slotId(p, 'spare.png'))).toBe(true);
    expect(p.textures!.map((t) => t.name)).toEqual(['body.png', 'front.png']);
    expect(p.textures!.includes(p.texture as never)).toBe(true);
  });

  it('refuses a texture that a face or part still shows, and the last texture', () => {
    const p = project();
    expect(removeTextureSlot(p, slotId(p, 'front.png'))).toBe(false);
    expect(removeTextureSlot(p, slotId(p, 'body.png'))).toBe(false);
    expect(p.textures).toHaveLength(3);
    const one = createPresetProject('furnace_core');
    const only = addTextureSlot(one, 'only.png', 16, 16);
    one.textures = [only];
    expect(removeTextureSlot(one, only.id)).toBe(false);
  });

  it('moves hidden faces that pointed at the removed texture to the first one', () => {
    const p = project();
    const box = p.elements[0] as StudioBox;
    box.faces.south.hidden = true;
    const frontId = slotId(p, 'front.png');
    expect(removeTextureSlot(p, frontId)).toBe(true);
    expect(box.faces.south.textureId).toBe(slotId(p, 'body.png'));
  });
});

describe('Renaming a texture', () => {
  it('adds .png, cleans the name and keeps names unique', () => {
    const p = project();
    const spare = slotId(p, 'spare.png');
    expect(renameTextureSlot(p, spare, '  panel  ')).toBe('panel.png');
    expect(renameTextureSlot(p, spare, 'a/b:c.PNG')).toBe('a_b_c.png');
    expect(renameTextureSlot(p, spare, 'Front')).toBe('Front_2.png');
    expect(renameTextureSlot(p, spare, 'spare.png')).toBe('spare.png');
  });

  it('refuses an empty name or an unknown texture', () => {
    const p = project();
    expect(renameTextureSlot(p, slotId(p, 'spare.png'), '   ')).toBeNull();
    expect(renameTextureSlot(p, slotId(p, 'spare.png'), '.png')).toBeNull();
    expect(renameTextureSlot(p, 'nope', 'x')).toBeNull();
    expect(p.textures!.map((t) => t.name)).toContain('spare.png');
  });
});

describe('Adding a texture', () => {
  it('gives a new texture a name no other texture has', () => {
    const p = project();
    expect(addTextureSlot(p, 'spare.png', 16, 16).name).toBe('spare_2.png');
    expect(addTextureSlot(p, 'SPARE.png', 16, 16).name).toBe('SPARE_3.png');
    expect(addTextureSlot(p, 'decal', 16, 16).name).toBe('decal.png');
  });
});

describe('Texture slot ids', () => {
  it('never hands a new texture an id the project already has', () => {
    const p = createPresetProject('furnace_core');
    addTextureSlot(p, 'a.png', 16, 16);
    // A project saved before a reload may already hold the id this load would hand out next.
    const probe = nextTextureSlotId();
    const m = /^(.*?)([0-9a-z])$/.exec(probe)!;
    const upcoming = `${m[1]}${(parseInt(m[2]!, 36) + 1).toString(36)}`;
    addTextureSlot(p, 'saved.png', 16, 16).id = upcoming;
    const b = addTextureSlot(p, 'b.png', 16, 16);
    expect(b.id).not.toBe(upcoming);
    const ids = p.textures!.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('repairs duplicate ids without changing which texture a face shows', () => {
    const p = project();
    const front = findTextureSlot(p, slotId(p, 'front.png'));
    const spare = p.textures!.find((t) => t.name === 'spare.png')!;
    spare.id = front.id;
    const box = p.elements[0] as StudioBox;
    expect(findTextureSlot(p, box.faces.south.textureId)).toBe(front);
    expect(repairDuplicateSlotIds(p)).toBe(1);
    expect(spare.id).not.toBe(front.id);
    expect(findTextureSlot(p, box.faces.south.textureId)).toBe(front);
    expect(new Set(p.textures!.map((t) => t.id)).size).toBe(3);
    expect(repairDuplicateSlotIds(p)).toBe(0);
  });
});
