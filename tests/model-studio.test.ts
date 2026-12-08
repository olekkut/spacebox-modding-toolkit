import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decode } from 'fast-png';
import { local } from './local-paths';
import { unzipSync } from 'fflate';
import {
  STUDIO_BLOCK_TYPES,
  STUDIO_PRESETS,
  autoUnwrapProject,
  bakeElementRotation,
  bbToBlock,
  blockToBb,
  buildCustomBlockModFiles,
  buildCustomBlockModZip,
  compileProjectMeshData,
  compileProjectToObj,
  computeElementUvSegments,
  createBoxElement,
  createCylinderElement,
  createPresetProject,
  createStudioTexture,
  dimGlowColor,
  drawLine,
  drawRect,
  elementUvRects,
  exportBbmodel,
  floodFill,
  getElementBounds,
  importBbmodel,
  mirrorElementAxis,
  paintPixel,
  parseObjToStudioMesh,
  readPixel,
  registerCustomBlockInGameSet,
  setElementPivot,
  setElementPosition,
  setElementSize,
  stampBevel,
  stampHazardStripes,
  stampRivets,
  translateElementBy,
  validateStudioProject,
} from '../src/core/model-studio';
import { fallbackGameSet } from '../src/core/fallback';
import {
  MECHWORKS_UV_TILES,
  buildWorkspaceAtlas,
  buildWorkspaceFileEntries,
  buildWorkspaceFiles,
  buildWorkspaceZip,
  createBlankWorkspace,
  createMechWorksDemoWorkspace,
  encodeWorkspaceAtlasPng,
  importWorkspaceFromFiles,
  registerWorkspaceInGameSet,
  splitMeshComponents,
  summarizeWorkspace,
} from '../src/core/studio-workspace';
import { BLOCK_FIELD_HELP, BLOCK_TYPE_HELP, CONFIG_FIELD_HELP } from '../src/core/spacebox-help';

const dec = new TextDecoder();

function parseObjVertices(objText: string): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const line of objText.split(/\r?\n/)) {
    if (!line.startsWith('v ')) continue;
    const parts = line.trim().split(/\s+/).slice(1, 4).map(Number);
    out.push([parts[0]!, parts[1]!, parts[2]!]);
  }
  return out;
}

describe('Model Studio core geometry & .obj compilation', () => {
  it('compiles boxes and cylinders into triangulated .obj inside [-0.5, +0.5]', () => {
    const project = createPresetProject('bell_thruster');
    const obj = compileProjectToObj(project);
    const verts = parseObjVertices(obj);
    expect(verts.length).toBeGreaterThan(20);
    for (const [x, y, z] of verts) {
      expect(x).toBeGreaterThanOrEqual(-0.5001);
      expect(x).toBeLessThanOrEqual(0.5001);
      expect(y).toBeGreaterThanOrEqual(-0.5001);
      expect(y).toBeLessThanOrEqual(0.5001);
      expect(z).toBeGreaterThanOrEqual(-0.5001);
      expect(z).toBeLessThanOrEqual(0.5001);
    }
    const faceLines = obj.split(/\r?\n/).filter((l) => l.startsWith('f '));
    expect(faceLines.length * 3).toBe(verts.length);
    expect(obj).toContain('vt ');
    expect(obj).toContain('vn ');
  });

  it('applies element pivot rotation accurately when compiling .obj', () => {
    const box = createBoxElement({ from: [0, -0.1, -0.1], to: [0.4, 0.1, 0.1], pivot: [0, 0, 0], rotation: [0, 90, 0] });
    const proj = createPresetProject('hull_wedge');
    proj.elements = [box];
    const obj = compileProjectToObj(proj);
    const verts = parseObjVertices(obj);
    // Rotating x=+0.4 around Y by +90 deg puts vertices near z=-0.4.
    const minZ = Math.min(...verts.map((v) => v[2]));
    expect(minZ).toBeCloseTo(-0.4, 3);
  });

  it('auto-unwraps element face UVs onto the canvas without overlaps', () => {
    const proj = createPresetProject('furnace_core');
    proj.elements.push(createBoxElement({ name: 'ExtraBox', from: [-0.2, 0.1, -0.2], to: [0.2, 0.3, 0.2] }));
    proj.elements.push(createCylinderElement({ name: 'ExtraCyl', radiusTop: 0.1, radiusBottom: 0.1, height: 0.3 }));
    autoUnwrapProject(proj);

    const rects = elementUvRects(proj).map((r) => r.uv);
    expect(rects.length).toBeGreaterThan(10);
    for (let i = 0; i < rects.length; i++) {
      const a = rects[i]!;
      expect(a[0]).toBeGreaterThanOrEqual(0);
      expect(a[1]).toBeGreaterThanOrEqual(0);
      expect(a[2]).toBeLessThanOrEqual(proj.texture.width);
      expect(a[3]).toBeLessThanOrEqual(proj.texture.height);
      for (let j = i + 1; j < rects.length; j++) {
        const b = rects[j]!;
        const overlapX = a[0] < b[2] && a[2] > b[0];
        const overlapY = a[1] < b[3] && a[3] > b[1];
        expect(overlapX && overlapY).toBe(false);
      }
    }
  });

  it('imports external .obj text into an editable mesh element', () => {
    const proj = createPresetProject('furnace_core');
    const objText = compileProjectToObj(proj);
    const mesh = parseObjToStudioMesh(objText, 'ImportedFurnace');
    expect(mesh.kind).toBe('mesh');
    expect(mesh.indices.length).toBeGreaterThan(36);
    proj.elements = [mesh];
    const data = compileProjectMeshData(proj);
    expect(data.positions.length).toBe(mesh.indices.length * 3);
  });
});

describe('Model Studio .bbmodel round-trip', () => {
  it('converts coordinates cleanly between Blockbench ([-8..8], [0..16]) and Spacebox [-0.5, +0.5]', () => {
    expect(bbToBlock([-8, 0, -8])).toEqual([-0.5, -0.5, -0.5]);
    expect(bbToBlock([8, 16, 8])).toEqual([0.5, 0.5, 0.5]);
    expect(blockToBb([-0.5, -0.5, -0.5])).toEqual([-8, 0, -8]);
    expect(blockToBb([0.5, 0.5, 0.5])).toEqual([8, 16, 8]);
  });

  it('preserves geometry, rotations, metadata and 3-layer PNG textures across exportBbmodel -> importBbmodel', () => {
    const orig = createPresetProject('cockpit_console');
    paintPixel(orig.texture, 5, 6, [255, 120, 40, 255], 'glow');

    const json = exportBbmodel(orig);
    const parsedJson = JSON.parse(json) as { elements: unknown[]; textures: unknown[] };
    expect(parsedJson.elements.length).toBe(orig.elements.length);
    expect(parsedJson.textures.length).toBe(3);

    const restored = importBbmodel(json);
    expect(restored.meta.blockId).toBe(orig.meta.blockId);
    expect(restored.elements.length).toBe(orig.elements.length);
    expect(restored.elements[2]!.rotation).toEqual(orig.elements[2]!.rotation);
    expect(restored.elements[4]!.kind).toBe('box');
    if (restored.elements[4]!.kind === 'box' && orig.elements[4]!.kind === 'box') {
      expect(restored.elements[4]!.from[1]).toBeCloseTo(orig.elements[4]!.from[1], 3);
      expect(restored.elements[4]!.to[2]).toBeCloseTo(orig.elements[4]!.to[2], 3);
    }
    expect(readPixel(restored.texture, 'on', 5, 6)).toEqual([255, 120, 40, 255]);
    expect(readPixel(restored.texture, 'em', 5, 6)).toEqual([255, 120, 40, 255]);
    expect(readPixel(restored.texture, 'off', 5, 6)).toEqual(dimGlowColor([255, 120, 40, 255]));
  });
});

describe('Model Studio 3-layer pixel painting & procedural stamps', () => {
  it('writes Active, dimmed Inactive (0.2*c+10), and Emissions in glow mode', () => {
    const tex = createStudioTexture(32);
    paintPixel(tex, 10, 12, [200, 100, 50, 255], 'glow');
    expect(readPixel(tex, 'on', 10, 12)).toEqual([200, 100, 50, 255]);
    expect(readPixel(tex, 'em', 10, 12)).toEqual([200, 100, 50, 255]);
    expect(readPixel(tex, 'off', 10, 12)).toEqual([50, 30, 20, 255]);
  });

  it('supports drawLine, drawRect, floodFill, and industrial stamps', () => {
    const tex = createStudioTexture(32);
    drawRect(tex, 2, 2, 10, 10, [80, 90, 100, 255], 'on', false);
    floodFill(tex, 5, 5, [40, 180, 220, 255], 'on');
    expect(readPixel(tex, 'on', 5, 5)).toEqual([40, 180, 220, 255]);
    expect(readPixel(tex, 'on', 2, 2)).toEqual([80, 90, 100, 255]);
    expect(readPixel(tex, 'on', 0, 0)).toEqual([0, 0, 0, 0]);

    drawLine(tex, 0, 0, 3, 3, [255, 255, 255, 255], 'em');
    expect(readPixel(tex, 'em', 2, 2)).toEqual([255, 255, 255, 255]);

    stampBevel(tex, [2, 2, 10, 10], 'on', 30);
    expect(readPixel(tex, 'on', 2, 2)[0]).toBeGreaterThan(readPixel(tex, 'on', 10, 10)[0]);

    stampRivets(tex, [2, 2, 10, 10], [220, 220, 220, 255], 'on');
    expect(readPixel(tex, 'on', 4, 4)).toEqual([220, 220, 220, 255]);

    stampHazardStripes(tex, [14, 14, 24, 24], [240, 190, 20, 255], [20, 20, 25, 255], 'on', 2);
    expect(readPixel(tex, 'on', 14, 14)).toEqual([240, 190, 20, 255]);
    expect(readPixel(tex, 'on', 16, 14)).toEqual([20, 20, 25, 255]);
  });
});

describe('Model Studio Spacebox v0.1.5.1 Extension export & validation', () => {
  it('validates all 5 built-in starter presets and builds complete Spacebox mod packages', () => {
    for (const p of STUDIO_PRESETS) {
      const proj = createPresetProject(p.key);
      const check = validateStudioProject(proj);
      expect(check.errors, `${p.key} errors`).toEqual([]);
      expect(check.valid).toBe(true);

      const files = buildCustomBlockModFiles(proj);
      const id = proj.meta.blockId;
      const cfg = JSON.parse(dec.decode(files['config.json']!)) as Record<string, unknown>;
      expect(cfg.ModId).toBe(proj.meta.modId);
      expect(decode(files['icon.png']!).width).toBe(128);
      expect(files[`Models/Blocks/${id}.obj`]).toBeDefined();

      const blockJson = JSON.parse(dec.decode(files[`Blocks/Custom/${id}/${id}.json`]!)) as Record<string, unknown>;
      expect(blockJson.ID).toBe(id);
      expect(blockJson.Model).toBe(id);
      expect((blockJson.Name as string).length).toBeLessThanOrEqual(20);
      expect(blockJson.Description as string).not.toMatch(/\d/);

      const texPng = decode(files[`Blocks/Custom/${id}/${id}Tex.png`]!);
      expect(texPng.width).toBe(64);
      expect(files[`Blocks/Custom/${id}/${id}TexOff.png`]).toBeDefined();
      expect(files[`Blocks/Custom/${id}/Emissions/${id}Tex.png`]).toBeDefined();

      const bp = JSON.parse(dec.decode(files[`Blocks/Custom/${id}/blueprint.json`]!)) as { Product: { Item: string } };
      expect(bp.Product.Item).toBe(id);
      expect(JSON.parse(dec.decode(files['Blocks/order.json']!))).toEqual([id]);
    }
  });

  it('enforces Spacebox schema guardrails (ASCII, Name <= 20, digit-free Description <= 72, Mass/Durability 1..255)', () => {
    const bad = createPresetProject('hull_wedge');
    bad.meta.name = 'This Name Is Definitely Too Long For Spacebox';
    bad.meta.description = 'Grade 5 reactor block';
    bad.meta.mass = 0;
    bad.meta.durability = 999;
    bad.meta.author = 'Jöhn';

    const check = validateStudioProject(bad);
    expect(check.valid).toBe(false);
    expect(check.errors.length).toBeGreaterThanOrEqual(5);
    expect(() => buildCustomBlockModFiles(bad)).toThrow();
  });

  it('packages a valid unzipped folder structure inside .zip', () => {
    const proj = createPresetProject('hazard_drum');
    const zipBytes = buildCustomBlockModZip(proj);
    const extracted = unzipSync(zipBytes);
    const keys = Object.keys(extracted);
    expect(keys.some((k) => k.endsWith('/config.json'))).toBe(true);
    expect(keys.some((k) => k.endsWith('/Models/Blocks/hazard_drum.obj'))).toBe(true);
    expect(keys.some((k) => k.endsWith('/Blocks/order.json'))).toBe(true);
  });

  it('registers custom Studio block directly into a Blockport GameSet', () => {
    const base = fallbackGameSet();
    const proj = createPresetProject('furnace_core');
    const reg = registerCustomBlockInGameSet(base, proj);
    expect(reg.gameSet.byId.get(`${proj.meta.modId}:${proj.meta.blockId}`)).toBeDefined();
    expect(reg.block.model).toBe(proj.meta.blockId);
    expect(reg.meshData.positions.length).toBeGreaterThan(0);
    expect(decode(reg.texturePng).width).toBe(64);
  });
});

describe("Studio Workspace & olekkut's MechWorks Demo Project", () => {
  it('loads all 26 olekkut MechWorks blocks into the Demo Workspace with split volumetric parts & 128x128 textures', () => {
    const ws = createMechWorksDemoWorkspace();
    expect(ws.modId).toBe('mechworks');
    expect(ws.modName).toBe("olekkut's MechWorks");
    expect(ws.projects.length).toBe(26);
    expect(decode(ws.iconPng).width).toBe(128);

    const byId = new Map(ws.projects.map((p) => [p.meta.blockId, p]));
    for (const p of ws.projects) {
      const check = validateStudioProject(p);
      expect(check.errors, `${p.meta.blockId} schema errors`).toEqual([]);
      expect(p.meta.isPatch).toBe(true);
      expect(p.texture.width).toBe(128);
      expect(p.texture.height).toBe(128);
      expect(p.elements.length).toBeGreaterThanOrEqual(1);

      const verts = parseObjVertices(compileProjectToObj(p));
      expect(verts.length).toBeGreaterThan(0);
      for (const [x, y, z] of verts) {
        expect(x).toBeGreaterThanOrEqual(-0.501);
        expect(x).toBeLessThanOrEqual(0.501);
        expect(y).toBeGreaterThanOrEqual(-0.501);
        expect(y).toBeLessThanOrEqual(0.501);
        expect(z).toBeGreaterThanOrEqual(-0.501);
        expect(z).toBeLessThanOrEqual(0.501);
      }
    }

    expect(byId.get('analyzer')!.elements.length).toBeGreaterThan(1);
    expect(byId.get('furnace')!.elements.length).toBeGreaterThan(1);
    expect(byId.get('ship_console')!.elements.length).toBeGreaterThan(1);
  });

  it('splits a disconnected compiled .obj mesh into semantically labeled parts', () => {
    const proj = createPresetProject('cockpit_console');
    const obj = compileProjectToObj(proj);
    const mesh = parseObjToStudioMesh(obj, 'console_raw', false);
    const parts = splitMeshComponents(mesh, MECHWORKS_UV_TILES);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.kind).toBe('mesh');
      expect(part.indices.length).toBeGreaterThan(0);
    }
  });

  it('exports workspace mod pack .zip (patches + custom blocks) and round-trips via importWorkspaceFromFiles', () => {
    const ws = createMechWorksDemoWorkspace();
    const extra = createPresetProject('furnace_core');
    extra.meta.blockId = 'custom_reactor_core';
    extra.meta.name = 'Custom Reactor';
    extra.meta.isPatch = false;
    ws.projects.push(extra);

    const files = buildWorkspaceFiles(ws);
    expect(files['config.json']).toBeDefined();
    expect(files['icon.png']).toBeDefined();
    expect(files['Blocks/Patches/analyzer/analyzer.json']).toBeDefined();
    expect(files['Models/Blocks/mw_analyzer.obj']).toBeDefined();
    expect(files['Blocks/Custom/custom_reactor_core/custom_reactor_core.json']).toBeDefined();
    expect(files['Blocks/Custom/custom_reactor_core/blueprint.json']).toBeDefined();
    expect(files['Blocks/order.json']).toBeDefined();

    // Verify patch .obj restores Spacebox Y in [0, 1] via yOffset: 0.5
    const analyzerVerts = parseObjVertices(dec.decode(files['Models/Blocks/mw_analyzer.obj']!));
    expect(Math.min(...analyzerVerts.map((v) => v[1]))).toBeGreaterThanOrEqual(-0.001);
    expect(Math.max(...analyzerVerts.map((v) => v[1]))).toBeLessThanOrEqual(1.001);

    const zipBytes = buildWorkspaceZip(ws);
    const unzipped = unzipSync(zipBytes);
    expect(Object.keys(unzipped).some((k) => k.endsWith('/Blocks/Patches/furnace/furnace.json'))).toBe(true);

    const reimported = importWorkspaceFromFiles(unzipped);
    expect(reimported.modId).toBe('mechworks');
    expect(reimported.projects.length).toBe(27);
    const customLoaded = reimported.projects.find((p) => p.meta.blockId === 'custom_reactor_core');
    expect(customLoaded).toBeDefined();
    expect(customLoaded!.meta.isPatch).toBe(false);
    expect(customLoaded!.texture.width).toBe(64);
  });

  const localMechDir = local.mechworks;
  it.skipIf(!localMechDir)('imports a MechWorks Extension folder from disk cleanly', () => {
    const raw: Record<string, Uint8Array> = {};
    const walk = (dir: string, relBase: string) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
        if (ent.isDirectory()) walk(full, rel);
        else raw[rel] = new Uint8Array(fs.readFileSync(full));
      }
    };
    walk(localMechDir!, '');
    const ws = importWorkspaceFromFiles(raw);
    expect(ws.modId).toBe('mechworks');
    expect(ws.projects.length).toBe(26);
    expect(decode(ws.iconPng).width).toBe(128);
  });

  it('compiles a full Mod Texture Atlas across all workspace blocks and layers', () => {
    const ws = createMechWorksDemoWorkspace();
    const atlasAll = buildWorkspaceAtlas(ws, 'all');
    expect(atlasAll.cellSize).toBe(128);
    expect(atlasAll.tiles.length).toBeGreaterThan(40);
    expect(atlasAll.width).toBe(atlasAll.cols * 128);
    expect(atlasAll.height).toBe(atlasAll.rows * 128);
    const decoded = decode(encodeWorkspaceAtlasPng(atlasAll));
    expect(decoded.width).toBe(atlasAll.width);
    expect(decoded.height).toBe(atlasAll.height);

    const atlasOn = buildWorkspaceAtlas(ws, 'on');
    expect(atlasOn.tiles.length).toBe(26);
  });
});

describe('Uniform Element Transforms & Exact UV Wireframes', () => {
  it('supports Position, Size, Mirror, Pivot preservation, and Bake across box, cylinder, and mesh', () => {
    const box = createBoxElement({ from: [-0.2, -0.2, -0.2], to: [0.2, 0.2, 0.2] });
    setElementPosition(box, [0.1, 0.0, -0.1]);
    setElementSize(box, [0.6, 0.25, 0.5]);
    const bBounds = getElementBounds(box);
    expect(bBounds.center[0]).toBeCloseTo(0.1, 3);
    expect(bBounds.size[0]).toBeCloseTo(0.6, 3);
    expect(bBounds.size[1]).toBeCloseTo(0.25, 3);

    const cyl = createCylinderElement({ radiusTop: 0.1, radiusBottom: 0.2, height: 0.4, axis: 'y' });
    setElementSize(cyl, [0.3, 0.8, 0.3]);
    expect(getElementBounds(cyl).size[1]).toBeCloseTo(0.8, 3);
    mirrorElementAxis(cyl, 'y');
    expect(cyl.radiusTop).toBeCloseTo(0.2 * (0.15 / 0.2), 3);

    const proj = createPresetProject('furnace_core');
    const rawMesh = parseObjToStudioMesh(compileProjectToObj(proj), 'mesh_part', false);
    rawMesh.rotation = [25, -40, 15];
    const tmpProj = { ...proj, elements: [rawMesh] };
    const beforeWorld = compileProjectMeshData(tmpProj).positions.slice();

    // Moving pivot with preserveWorld=true keeps rendered world vertices identical
    setElementPivot(rawMesh, [0.25, -0.15, 0.1], true);
    const afterWorld = compileProjectMeshData(tmpProj).positions;
    expect(afterWorld.length).toBe(beforeWorld.length);
    for (let i = 0; i < beforeWorld.length; i++) {
      expect(afterWorld[i]).toBeCloseTo(beforeWorld[i]!, 3);
    }

    // Translating, resizing, mirroring, and baking rotation cleanly updates mesh coordinates
    translateElementBy(rawMesh, [0.1, 0.05, 0]);
    bakeElementRotation(rawMesh);
    expect(rawMesh.rotation).toEqual([0, 0, 0]);
    setElementSize(rawMesh, [0.5, 0.5, 0.5]);
    expect(getElementBounds(rawMesh).size[0]).toBeCloseTo(0.5, 3);
    mirrorElementAxis(rawMesh, 'x');
    expect(getElementBounds(rawMesh).size[0]).toBeCloseTo(0.5, 3);
  });

  it('extracts per-element UV wireframe boundary segments and separate mesh UV islands', () => {
    const ws = createMechWorksDemoWorkspace();
    const crafting = ws.projects.find((p) => p.meta.blockId === 'crafting_table')!;
    const segs = computeElementUvSegments(crafting);
    expect(segs.length).toBeGreaterThan(20);
    for (const s of segs) {
      expect(s.x0).toBeGreaterThanOrEqual(0);
      expect(s.x1).toBeLessThanOrEqual(128);
      expect(s.y0).toBeGreaterThanOrEqual(0);
      expect(s.y1).toBeLessThanOrEqual(128);
    }

    const islands = elementUvRects({ ...crafting, uvRegions: undefined });
    expect(islands.length).toBeGreaterThan(crafting.elements.length);
    // Mesh UV islands should stay tight to 32x32 tiles, not span huge cross-atlas bounding boxes
    const oversized = islands.filter((r) => (r.uv[2] - r.uv[0]) > 48 && (r.uv[3] - r.uv[1]) > 48);
    expect(oversized.length).toBe(0);
  });

  it('summarizes workspaces, builds sorted file entries, round-trips Efficiency, and covers Spacebox help docs', () => {
    const blank = createBlankWorkspace('My Mod');
    expect(blank.projects.length).toBe(1);
    expect(blank.modName).toBe('My Mod');
    const blankSum = summarizeWorkspace(blank);
    expect(blankSum.blockCount).toBe(1);
    expect(blankSum.customCount).toBe(1);
    expect(blankSum.patchCount).toBe(0);
    expect(blankSum.issueCount).toBe(0);

    const mw = createMechWorksDemoWorkspace();
    const mwSum = summarizeWorkspace(mw);
    expect(mwSum.blockCount).toBe(26);
    expect(mwSum.patchCount).toBe(26);
    expect(mwSum.customCount).toBe(0);
    expect(mwSum.activeTexCount).toBe(26);
    expect(mwSum.offTexCount).toBe(17);
    expect(mwSum.emTexCount).toBe(23);
    expect(mwSum.modelCount).toBe(26);

    const furnace = mw.projects.find((p) => p.meta.blockId === 'furnace')!;
    furnace.meta.efficiency = 2.5;
    const files = buildWorkspaceFiles(mw);
    const furnaceJson = JSON.parse(dec.decode(files['Blocks/Patches/furnace/furnace.json']!)) as Record<string, unknown>;
    expect(furnaceJson.Efficiency).toBe(2.5);

    const entries = buildWorkspaceFileEntries(mw);
    expect(entries.some((e) => e.path === 'config.json' && e.kind === 'json')).toBe(true);
    expect(entries.some((e) => e.path === 'icon.png' && e.kind === 'png')).toBe(true);
    expect(entries.some((e) => e.path === 'Models/Blocks/mw_furnace.obj' && e.kind === 'obj')).toBe(true);

    const roundTrip = importWorkspaceFromFiles(files);
    const rtFurnace = roundTrip.projects.find((p) => p.meta.blockId === 'furnace')!;
    expect(rtFurnace.meta.efficiency).toBeCloseTo(2.5, 4);

    for (const bt of STUDIO_BLOCK_TYPES) {
      expect(typeof BLOCK_TYPE_HELP[bt]).toBe('string');
      expect(BLOCK_TYPE_HELP[bt].length).toBeGreaterThan(8);
    }
    expect(Object.keys(BLOCK_FIELD_HELP).length).toBeGreaterThan(8);
    expect(Object.keys(CONFIG_FIELD_HELP).length).toBeGreaterThan(4);
  });

  it('syncs patch and custom workspace blocks directly into Ship Builder GameSet', () => {
    const ws = createMechWorksDemoWorkspace();
    const custom = createPresetProject('furnace_core');
    custom.meta.modId = ws.modId;
    custom.meta.modName = ws.modName;
    custom.meta.blockId = 'quantum_kiln';
    custom.meta.name = 'Quantum Kiln';
    custom.meta.isPatch = false;
    ws.projects.push(custom);

    const base = fallbackGameSet();
    const reg = registerWorkspaceInGameSet(base, ws);

    const patchedFurnace = reg.gameSet.byId.get('default:furnace');
    expect(patchedFurnace).toBeDefined();
    expect(patchedFurnace?.model).toBe('mw_furnace');
    expect(patchedFurnace?.textures.All).toBe('studio_custom/mechworks/furnaceTex.png');
    expect(reg.models.some((m) => m.modelName === 'mw_furnace')).toBe(true);
    expect(reg.textures.some((t) => t.path === 'studio_custom/mechworks/furnaceTex.png')).toBe(true);

    const customId = `${ws.modId}:quantum_kiln`;
    const added = reg.gameSet.byId.get(customId);
    expect(added).toBeDefined();
    expect(added?.name).toBe('Quantum Kiln');
    expect(reg.models.some((m) => m.modelName === 'quantum_kiln')).toBe(true);
  });
});

import {
  CUBE_CROSS_LAYOUT,
  STUDIO_TEX_SIZES,
  addTextureSlot,
  allocateElementUv,
  applyBoxNetUnwrap,
  applyCrossBufferToSlots,
  composeCubeCross,
  cubeCrossCellAt,
  detectCubeMapping,
  ensureTextureSlots,
  findTextureSlot,
  setActiveTextureSlot,
  switchCubeMapping,
  faceTexelAt,
  resizeProjectTexture,
  type StudioBox as TexBox,
  type StudioProject as TexProject,
} from '../src/core/model-studio';
import { packAtlas } from '../src/core/atlases';

describe('texture resolution and pixel-preserving UV layouts', () => {
  const FACES = ['north', 'south', 'east', 'west', 'up', 'down'] as const;
  /** A 1-block cube whose six faces all show the whole 32x32 texture (a gradient, so every texel differs). */
  const sharedCube = (): TexProject => {
    const p = createPresetProject('hull_wedge');
    p.elements = [createBoxElement({ from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] })];
    for (const f of FACES) (p.elements[0] as TexBox).faces[f].uv = [0, 0, 32, 32];
    p.texture = createStudioTexture(32);
    delete p.textures;
    delete p.uvRegions;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const i = (y * 32 + x) * 4;
      p.texture.on.set([x * 8, y * 8, 77, 255], i);
      p.texture.off.set([x * 4, y * 4, 20, 255], i);
    }
    return p;
  };
  const texel = (tex: { width: number; on: Uint8Array }, x: number, y: number) => {
    const i = (Math.floor(y) * tex.width + Math.floor(x)) * 4;
    return Array.from(tex.on.slice(i, i + 4));
  };
  /** What every face shows at a grid of face points, through its UV rect and rotation. */
  const look = (p: TexProject) => {
    const el = p.elements[0] as TexBox;
    const out: number[][] = [];
    for (const f of FACES) {
      // Points off texel edges, so mirrored faces do not depend on edge rounding.
      for (const s of [0.1, 0.37, 0.53, 0.83]) for (const t of [0.1, 0.44, 0.9]) {
        const [x, y] = faceTexelAt(el.faces[f].uv, el.faces[f].rotation, s, t);
        out.push(texel(p.texture, x, y));
      }
    }
    return out;
  };

  it('resizeProjectTexture scales a 32x32 cube to 64x64 without re-unwrapping', () => {
    const p = sharedCube();
    const before = look(p);
    resizeProjectTexture(p, 64, 64);
    expect([p.texture.width, p.texture.height]).toEqual([64, 64]);
    for (const f of FACES) expect((p.elements[0] as TexBox).faces[f].uv).toEqual([0, 0, 64, 64]);
    expect(look(p)).toEqual(before);
    resizeProjectTexture(p, 128, 128);
    expect((p.elements[0] as TexBox).faces.up.uv).toEqual([0, 0, 128, 128]);
    expect(look(p)).toEqual(before);
    resizeProjectTexture(p, 32, 32);
    expect(look(p)).toEqual(before);
  });

  it('resizeProjectTexture keeps the active texture slot in sync', () => {
    const p = sharedCube();
    ensureTextureSlots(p);
    resizeProjectTexture(p, 64, 64);
    expect(p.textures![0]).toBe(p.texture);
    expect([p.textures![0]!.width, p.textures![0]!.on.length]).toEqual([64, 64 * 64 * 4]);
  });

  it('Auto-UV on a shared-face cube gives six islands that each carry the whole face art', () => {
    const p = sharedCube();
    const before = look(p);
    autoUnwrapProject(p, { preservePixels: true });
    const el = p.elements[0] as TexBox;
    const rects = FACES.map((f) => el.faces[f].uv);
    for (const r of rects) {
      expect(r.every((v) => Number.isInteger(v))).toBe(true);
      expect([Math.abs(r[2] - r[0]), Math.abs(r[3] - r[1])]).toEqual([32, 32]);
    }
    expect(new Set(rects.map((r) => r.join(','))).size).toBe(6);
    expect(look(p)).toEqual(before);
  });

  it('Box Net bakes each face into the unfolded net', () => {
    const p = sharedCube();
    const el = p.elements[0] as TexBox;
    el.faces.east.rotation = 90;
    el.faces.west.uv = [32, 0, 0, 32]; // mirrored
    const before = look(p);
    expect(applyBoxNetUnwrap(p)).toBe(true);
    expect(el.uvMode).toBe('box');
    expect(el.boxUvDensity).toBe(32);
    expect(p.texture.width).toBe(128);
    expect(el.faces.north.uv).toEqual([32, 32, 64, 64]);
    expect(look(p)).toEqual(before);
    // Resizing afterwards keeps the net's density in step.
    resizeProjectTexture(p, 64, 64);
    expect(el.boxUvDensity).toBe(16);
    expect(el.faces.north.uv).toEqual([16, 16, 32, 32]);
  });

  it('Box Net takes each face from its own texture slot', () => {
    const p = sharedCube();
    const first = ensureTextureSlots(p)[0]!;
    const red = new Uint8Array(32 * 32 * 4);
    for (let i = 0; i < red.length; i += 4) red.set([200, 10, 10, 255], i);
    const second = addTextureSlot(p, 'side.png', 32, 32, red);
    const el = p.elements[0] as TexBox;
    el.faces.east.textureId = second.id;
    setActiveTextureSlot(p, first.id);
    const shown = (f: (typeof FACES)[number]) => {
      const slot = findTextureSlot(p, el.faces[f].textureId);
      const [x, y] = faceTexelAt(el.faces[f].uv, el.faces[f].rotation, 0.37, 0.44);
      return texel(slot, x, y);
    };
    const before = FACES.map(shown);
    expect(before[2]).toEqual([200, 10, 10, 255]);
    applyBoxNetUnwrap(p);
    expect(FACES.every((f) => el.faces[f].textureId === first.id)).toBe(true);
    expect(FACES.map(shown)).toEqual(before);
  });

  it('supports 1024px Studio sizes and >1024px packAtlas default width', () => {
    expect(STUDIO_TEX_SIZES).toContain(1024);
    expect(STUDIO_TEX_SIZES[0]).toBe(16);
    const tiles = Array.from({ length: 5 }, (_, i) => ({
      id: `t${i}`,
      name: `t${i}.png`,
      width: 512,
      height: 64,
    }));
    const atlas = packAtlas(tiles, 'Blocks');
    expect(atlas.width).toBe(4096);
    expect(atlas.height).toBe(64);
    expect(atlas.tiles[4]!.x).toBe(2048);
    expect(atlas.tiles[4]!.y).toBe(0);
  });

  it('allocateElementUv adds Cube/Cylinder without disturbing existing parts pixels', () => {
    const p = sharedCube();
    const before = look(p);
    const b2 = createBoxElement({ name: 'Cap', from: [-0.25, 0.5, -0.25], to: [0.25, 0.75, 0.25] });
    p.elements.push(b2);
    allocateElementUv(p, b2);
    expect(look(p)).toEqual(before);

    const cyl = createCylinderElement({ name: 'Nozzle' });
    p.elements.push(cyl);
    allocateElementUv(p, cyl);
    expect(look(p)).toEqual(before);
    expect(cyl.uv.side[2]).toBeLessThanOrEqual(p.texture.width);
    expect(cyl.uv.side[3]).toBeLessThanOrEqual(p.texture.height);
  });

  it('switches cleanly between 1-Face (All) and 6-Face Unfolded Cross at 16x16 and 32x32', () => {
    const p = createPresetProject('hull_wedge');
    const box = createBoxElement({ from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] });
    box.faces.north.uv = [0, 0, 16, 16];
    for (const f of FACES) box.faces[f].uv = [0, 0, 16, 16];
    p.elements = [box];
    p.texture = createStudioTexture(16);
    p.meta.cubeMapping = 'single';
    paintPixel(p.texture, 4, 4, [12, 34, 56, 255], 'on', 'on');
    expect(detectCubeMapping(p)).toBe('single');

    expect(switchCubeMapping(p, 'six_face', 16)).toBe(true);
    expect(detectCubeMapping(p)).toBe('six_face');
    const cross = composeCubeCross(p, 'on');
    expect([cross.width, cross.height, cross.layout.density]).toEqual([64, 48, 16]);

    // Paint distinct RGB per Spacebox face onto the 4x3 unfolded cross and flush back
    const colors: Record<string, [number, number, number, number]> = {
      Up: [250, 10, 10, 255],
      Down: [10, 250, 10, 255],
      Left: [10, 10, 250, 255],
      Right: [250, 250, 10, 255],
      Forward: [10, 250, 250, 255],
      Back: [250, 10, 250, 255],
    };
    for (const cell of CUBE_CROSS_LAYOUT) {
      const cx = cell.col * 16 + 3;
      const cy = cell.row * 16 + 3;
      const hit = cubeCrossCellAt(cx, cy, cross.layout);
      expect(hit?.spaceboxFace).toBe(cell.spaceboxFace);
      const col = colors[cell.spaceboxFace]!;
      const idx = (cy * cross.width + cx) * 4;
      cross.rgba.set(col, idx);
    }
    applyCrossBufferToSlots(p, 'on', cross.rgba, cross.layout);

    const verify = composeCubeCross(p, 'on');
    for (const cell of CUBE_CROSS_LAYOUT) {
      const idx = ((cell.row * 16 + 3) * verify.width + (cell.col * 16 + 3)) * 4;
      expect(Array.from(verify.rgba.slice(idx, idx + 4))).toEqual(colors[cell.spaceboxFace]);
    }

    // Folding back to single uses Forward (south) face artwork cleanly
    expect(switchCubeMapping(p, 'single')).toBe(true);
    expect(detectCubeMapping(p)).toBe('single');
    expect(p.textures).toBeUndefined();
    expect(readPixel(p.texture, 'on', 3, 3)).toEqual(colors.Forward);
  });

  it('exports 1-Face and 6-Face cubes natively without .obj while multi-part emits .obj', () => {
    const p = sharedCube();
    p.meta.blockId = 'clean_crate';
    p.meta.modelObj = undefined;
    p.meta.cubeMapping = 'single';

    const singleFiles = buildCustomBlockModFiles(p);
    const singleKeys = Object.keys(singleFiles);
    expect(singleKeys.some((k) => k.endsWith('.obj'))).toBe(false);
    const singleJsonKey = singleKeys.find((k) => k.endsWith('clean_crate.json'))!;
    const singleJson = JSON.parse(new TextDecoder().decode(singleFiles[singleJsonKey]!));
    expect(singleJson.Model).toBeUndefined();
    expect(typeof singleJson.Textures?.Active?.All).toBe('string');

    // Switch to 6-face with 2 unique painted faces and 4 shared faces -> deduplicated PNGs, zero .obj
    switchCubeMapping(p, 'six_face', 32);
    const upSlot = findTextureSlot(p, (p.elements[0] as TexBox).faces.up.textureId);
    paintPixel(upSlot, 0, 0, [255, 0, 0, 255], 'on', 'on');
    const sixFiles = buildCustomBlockModFiles(p);
    const sixKeys = Object.keys(sixFiles);
    expect(sixKeys.some((k) => k.endsWith('.obj'))).toBe(false);
    const sixJsonKey = sixKeys.find((k) => k.endsWith('clean_crate.json'))!;
    const sixJson = JSON.parse(new TextDecoder().decode(sixFiles[sixJsonKey]!));
    expect(sixJson.Model).toBeUndefined();
    expect(sixJson.Textures.Active.Up).not.toBe(sixJson.Textures.Active.Forward);
    // Identical faces reuse the same texture key
    expect(sixJson.Textures.Active.Left).toBe(sixJson.Textures.Active.Right);
    const activePngs = sixKeys.filter((k) => k.endsWith('.png') && !k.includes('off') && !k.includes('_em') && !k.includes('icon'));
    expect(activePngs.length).toBeLessThan(6);

    // Adding a second part forces .obj export cleanly
    const extra = createBoxElement({ name: 'Trim', from: [-0.2, 0.5, -0.2], to: [0.2, 0.7, 0.2] });
    p.elements.push(extra);
    allocateElementUv(p, extra);
    const multiFiles = buildCustomBlockModFiles(p);
    expect(Object.keys(multiFiles).some((k) => k.endsWith('.obj'))).toBe(true);
  });
});
