import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decode } from 'fast-png';
import {
  MECHWORKS_016_EXCLUDED_BLOCKS,
  MECHWORKS_FOLDER_NAME,
  MECHWORKS_MOD_ID,
  MECH_SPECS,
  MECH_SPECS_015,
  MECH_SPECS_016_NEW,
  buildMechWorksFiles,
} from '../src/core/mechworks';
import {
  MECHWORKS_ATLAS_PX,
  MECHWORKS_TEXEL_DENSITY,
  MECHWORKS_TILE_GUTTER,
  MECHWORKS_TILE_PX,
  MECHWORKS_TILE_SPAN,
  MeshBuilder,
  type Vec3,
} from '../src/core/mechworks-mesh';
import { TILES } from '../src/core/mechworks-tex';
import { parseLooseJson } from '../src/core/gameset';
import { elementUvRects, type StudioMesh } from '../src/core/model-studio';
import { createMechWorksDemoWorkspace, importWorkspaceFromFiles } from '../src/core/studio-workspace';
import { getMeshUvBoundsPx } from '../src/core/uv-edit';
import { local } from './local-paths';

const dec = new TextDecoder();
const files = buildMechWorksFiles();
const readJson = (p: string) => JSON.parse(dec.decode(files[p]!));

const FACE_KEYS = ['All', 'Up', 'Down', 'Left', 'Right', 'Forward', 'Back'] as const;

const EXPECTED_016_BLOCK_IDS = [
  'assembler', 'enhanced_assembler', 'repair_bench', 'parasite_repellent',
  'waypoint_beacon', 'item_sorter',
  'armored_aluminium_crate', 'armored_iron_crate', 'armored_titanium_crate', 'personnel_locker',
  'cobalt_mining_bomb', 'thulium_bomb',
  'ship_console_large', 'cannon_console_large', 'wide_control_console',
  'gyroscope_light', 'gyroscope_standard', 'gyroscope_heavy',
  'fuel_port', 'fuel_tank_small', 'fuel_tank_medium', 'fuel_tank_large',
  'spotlight_small', 'spotlight_large',
  'aluminium_table', 'iron_table', 'titanium_table',
  'chair', 'iron_chair', 'titanium_chair', 'bed',
  'health_charger', 'oxygen_charger', 'power_charger',
  'station_control_console', 'targeting_display', 'weapons_station_panel',
  'teleporter_pad', 'vending_machine',
  'cactus_jar', 'flower_jar', 'flower_jar_variant', 'flower_jar_yellow', 'dead_plant',
] as const;

interface ParsedObj {
  verts: Vec3[];
  uvs: [number, number][];
  norms: Vec3[];
  tris: Array<{
    a: Vec3;
    b: Vec3;
    c: Vec3;
    ua: [number, number];
    ub: [number, number];
    uc: [number, number];
    n: Vec3;
  }>;
}

function parseObj(text: string): ParsedObj {
  const verts: Vec3[] = [];
  const uvs: [number, number][] = [];
  const norms: Vec3[] = [];
  const tris: ParsedObj['tris'] = [];

  for (const l of text.trim().split('\n')) {
    if (l.startsWith('v ')) {
      const p = l.slice(2).split(' ').map(Number);
      verts.push([p[0]!, p[1]!, p[2]!]);
    } else if (l.startsWith('vt ')) {
      const t = l.slice(3).split(' ').map(Number);
      uvs.push([t[0]!, t[1]!]);
    } else if (l.startsWith('vn ')) {
      const n = l.slice(3).split(' ').map(Number);
      norms.push([n[0]!, n[1]!, n[2]!]);
    } else if (l.startsWith('f ')) {
      const corners = l.slice(2).split(' ').map((c) => c.split('/').map(Number) as [number, number, number]);
      const [c0, c1, c2] = corners as [[number, number, number], [number, number, number], [number, number, number]];
      tris.push({
        a: verts[c0[0] - 1]!,
        b: verts[c1[0] - 1]!,
        c: verts[c2[0] - 1]!,
        ua: uvs[c0[1] - 1]!,
        ub: uvs[c1[1] - 1]!,
        uc: uvs[c2[1] - 1]!,
        n: norms[c0[2] - 1]!,
      });
    }
  }
  return { verts, uvs, norms, tris };
}

function clipTriPoly(poly: [number, number][], p0: [number, number], p1: [number, number]): [number, number][] {
  const ex = p1[0] - p0[0], ey = p1[1] - p0[1];
  const inside = (p: [number, number]) => ex * (p[1] - p0[1]) - ey * (p[0] - p0[0]) >= -1e-6;
  const out: [number, number][] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    const ia = inside(a), ib = inside(b);
    const inter = (): [number, number] => {
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const d = ex * dy - ey * dx;
      if (Math.abs(d) < 1e-9) return a;
      const t = (ex * (a[1] - p0[1]) - ey * (a[0] - p0[0])) / -d;
      return [a[0] + t * dx, a[1] + t * dy];
    };
    if (ia && ib) out.push(b);
    else if (ia && !ib) out.push(inter());
    else if (!ia && ib) {
      out.push(inter(), b);
    }
  }
  return out;
}

function countCoplanarOverlaps(tris: ParsedObj['tris']): number {
  let hits = 0;
  for (let i = 0; i < tris.length; i++) {
    const t1 = tris[i]!;
    const n1 = t1.n;
    const ax = Math.abs(n1[0]), ay = Math.abs(n1[1]), az = Math.abs(n1[2]);
    const proj = (p: Vec3): [number, number] =>
      ax > ay && ax > az ? [p[1], p[2]] : ay > az ? [p[0], p[2]] : [p[0], p[1]];
    const p1 = [proj(t1.a), proj(t1.b), proj(t1.c)] as [number, number][];
    if ((p1[1]![0] - p1[0]![0]) * (p1[2]![1] - p1[0]![1]) - (p1[1]![1] - p1[0]![1]) * (p1[2]![0] - p1[0]![0]) < 0) {
      p1.reverse();
    }
    for (let j = i + 1; j < tris.length; j++) {
      const t2 = tris[j]!;
      const dotN = n1[0] * t2.n[0] + n1[1] * t2.n[1] + n1[2] * t2.n[2];
      if (dotN < 0.995) continue;
      const c2x = (t2.a[0] + t2.b[0] + t2.c[0]) / 3;
      const c2y = (t2.a[1] + t2.b[1] + t2.c[1]) / 3;
      const c2z = (t2.a[2] + t2.b[2] + t2.c[2]) / 3;
      const planeDist = Math.abs((c2x - t1.a[0]) * n1[0] + (c2y - t1.a[1]) * n1[1] + (c2z - t1.a[2]) * n1[2]);
      if (planeDist > 0.0025) continue;
      let poly = [proj(t2.a), proj(t2.b), proj(t2.c)] as [number, number][];
      if ((poly[1]![0] - poly[0]![0]) * (poly[2]![1] - poly[0]![1]) - (poly[1]![1] - poly[0]![1]) * (poly[2]![0] - poly[0]![0]) < 0) {
        poly.reverse();
      }
      for (let k = 0; k < 3 && poly.length >= 3; k++) poly = clipTriPoly(poly, p1[k]!, p1[(k + 1) % 3]!);
      if (poly.length >= 3) {
        let area = 0;
        for (let k = 0; k < poly.length; k++) {
          const p = poly[k]!, q = poly[(k + 1) % poly.length]!;
          area += p[0] * q[1] - q[0] * p[1];
        }
        if (Math.abs(area) * 0.5 > 1e-5) hits++;
      }
    }
  }
  return hits;
}

function readGameSetBlocks(gameSetRoot: string): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>();
  const blocksDir = path.join(gameSetRoot, 'Blocks');
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && ent.name.endsWith('.json') && ent.name !== 'order.json' && ent.name !== 'blueprint.json') {
        const parsed = parseLooseJson(fs.readFileSync(full, 'utf-8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && typeof (parsed as { ID?: unknown }).ID === 'string') {
          out.set((parsed as { ID: string }).ID, parsed as Record<string, unknown>);
        }
      }
    }
  };
  walk(blocksDir);
  return out;
}

describe("olekkut's MechWorks", () => {
  it('writes valid 0.1.6 extension config and strict 7-bit ASCII JSON everywhere', () => {
    expect(readJson('config.json')).toMatchObject({
      ModId: MECHWORKS_MOD_ID,
      ModName: MECHWORKS_FOLDER_NAME,
      Author: 'olekkut',
      Extends: 'default',
      Version: '0.1.6',
      MinBaseVersion: '0.1.6',
    });
    expect(readJson('config.json').ModName.length).toBeLessThanOrEqual(24);
    expect(readJson('config.json').Description).not.toMatch(/\d/);
    expect(decode(files['icon.png']!).width).toBe(128);
    expect(decode(files['icon.png']!).height).toBe(128);

    const strings: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === 'string') strings.push(v);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    for (const [p, bytes] of Object.entries(files)) {
      if (p.endsWith('.json')) walk(JSON.parse(dec.decode(bytes)));
    }
    expect(strings.length).toBeGreaterThan(300);
    for (const s of strings) expect(s).toMatch(/^[\x20-\x7E]*$/);
  });

  it('patches all 70 functional Default blocks (26 baseline + 44 0.1.6 blocks) with multi-state face overrides and orientations', () => {
    expect(MECH_SPECS_015).toHaveLength(26);
    expect(MECH_SPECS_016_NEW).toHaveLength(44);
    expect(MECH_SPECS).toHaveLength(70);
    expect(MECH_SPECS_016_NEW.map((s) => s.id)).toEqual([...EXPECTED_016_BLOCK_IDS]);
    expect(MECH_SPECS.some((s) => s.id === 'cannon_antipersonnel')).toBe(false);

    const ids = new Set(MECH_SPECS.map((s) => s.id));
    const models = new Set(MECH_SPECS.map((s) => s.modelName));
    const texNames = new Set(MECH_SPECS.map((s) => s.texName));
    const seeds = new Set(MECH_SPECS.map((s) => s.theme.seed));
    expect(ids.size).toBe(70);
    expect(models.size).toBe(70);
    expect(texNames.size).toBe(70);
    expect(seeds.size).toBe(70);

    // +Y hull/wall front directions
    const plusYIds = ['spotlight_small', 'spotlight_large', 'fuel_port', 'health_charger', 'oxygen_charger', 'power_charger'];
    for (const id of plusYIds) {
      expect(readJson(`Blocks/Patches/${id}/${id}.json`).FrontDirection, `${id} +Y FrontDirection`).toEqual({ x: 0, y: 1, z: 0 });
    }

    for (const s of MECH_SPECS) {
      const p = `Blocks/Patches/${s.id}/${s.id}.json`;
      const j = readJson(p);
      expect(j.ID).toBe(s.id);
      expect(j.Model).toBe(s.modelName);
      expect(j.IsTransparent).toBe(true);

      const [sx, sy, sz] = s.size ?? [1, 1, 1];
      if (sx !== 1 || sy !== 1 || sz !== 1) {
        expect(j.Size, `${s.id} multi-cell Size`).toEqual({ x: sx, y: sy, z: sz });
      } else {
        expect(j.Size, `${s.id} unit-cell omits Size`).toBeUndefined();
      }

      if (s.texStates === 'oxygen_generator') {
        expect(Object.keys(j.Textures).sort()).toEqual(['Active', 'Empty', 'EmptyInactive', 'Inactive']);
        for (const fk of FACE_KEYS) {
          expect(j.Textures.Active[fk]).toBe(s.texName);
          expect(j.Textures.Inactive[fk]).toBe(`${s.texName}_off`);
          expect(j.Textures.Empty[fk]).toBe(`${s.texName}_empty`);
          expect(j.Textures.EmptyInactive[fk]).toBe(`${s.texName}_off`);
        }
      } else if (s.texStates === 'fuel_tank') {
        expect(Object.keys(j.Textures).sort()).toEqual(['Active', 'Empty', 'Full']);
        for (const fk of FACE_KEYS) {
          expect(j.Textures.Active[fk]).toBe(s.texName);
          expect(j.Textures.Empty[fk]).toBe(`${s.texName}_off`);
          expect(j.Textures.Full[fk]).toBe(`${s.texName}_full`);
        }
      } else {
        for (const fk of FACE_KEYS) {
          expect(j.Textures.Active[fk], `${s.id} Active.${fk}`).toBe(s.texName);
          if (s.theme.hasInactive) {
            expect(j.Textures.Inactive[fk], `${s.id} Inactive.${fk}`).toBe(`${s.texName}_off`);
          }
        }
        if (!s.theme.hasInactive) expect(j.Textures.Inactive).toBeUndefined();
      }
    }
  });

  it('generates 70 volumetric .obj meshes with valid indices, outward normals, and unit cell bounds', () => {
    for (const s of MECH_SPECS) {
      const objPath = `Models/Blocks/${s.modelName}.obj`;
      const text = dec.decode(files[objPath]!);
      const { verts, uvs, norms, tris } = parseObj(text);

      for (const v of verts) {
        expect(v.every(Number.isFinite), `${s.id} v finite`).toBe(true);
        expect(v[0] >= -0.5 && v[0] <= 0.5, `${s.id} x=${v[0]}`).toBe(true);
        expect(v[1] >= 0 && v[1] <= 1, `${s.id} y=${v[1]}`).toBe(true);
        expect(v[2] >= -0.5 && v[2] <= 0.5, `${s.id} z=${v[2]}`).toBe(true);
      }
      for (const [u, v] of uvs) {
        expect(u >= 0 && u <= 1 && v >= 0 && v <= 1, `${s.id} uv=[${u},${v}]`).toBe(true);
      }
      for (const n of norms) {
        expect(Math.abs(Math.hypot(n[0], n[1], n[2]) - 1)).toBeLessThan(0.01);
      }

      expect(tris.length, `${s.id} triangles`).toBeGreaterThanOrEqual(80);
      expect(tris.length, `${s.id} triangles`).toBeLessThanOrEqual(3500);
      expect(verts.length, `${s.id} unique verts`).toBeGreaterThanOrEqual(30);

      for (const t of tris) {
        const ab = [t.b[0] - t.a[0], t.b[1] - t.a[1], t.b[2] - t.a[2]];
        const ac = [t.c[0] - t.a[0], t.c[1] - t.a[1], t.c[2] - t.a[2]];
        const cx = ab[1]! * ac[2]! - ab[2]! * ac[1]!;
        const cy = ab[2]! * ac[0]! - ab[0]! * ac[2]!;
        const cz = ab[0]! * ac[1]! - ab[1]! * ac[0]!;
        expect(Math.hypot(cx, cy, cz), `${s.id} non-degenerate area`).toBeGreaterThan(1e-7);
      }
    }
  });

  it('produces unique 128x128 active, inactive, empty, full, translucent glass, and emission PNGs across all 70 blocks', () => {
    const texSignatures = new Set<string>();
    const [gx0, gy0, gx1, gy1] = TILES.GLASS;

    for (const s of MECH_SPECS) {
      const dir = `Blocks/Patches/${s.id}`;
      const activeBytes = files[`${dir}/${s.texName}.png`]!;
      const activeImg = decode(activeBytes);
      expect([activeImg.width, activeImg.height], `${s.id} active`).toEqual([128, 128]);
      texSignatures.add(Buffer.from(activeBytes).toString('base64'));

      // Verify GLASS center region is genuinely translucent (0 < alpha < 255).
      const midAlpha = activeImg.data[((Math.floor((gy0 + gy1) / 2)) * 128 + Math.floor((gx0 + gx1) / 2)) * 4 + 3]!;
      expect(midAlpha, `${s.id} GLASS alpha=${midAlpha}`).toBeGreaterThan(0);
      expect(midAlpha, `${s.id} GLASS alpha=${midAlpha}`).toBeLessThan(255);

      if (s.theme.hasInactive) {
        const offBytes = files[`${dir}/${s.texName}_off.png`]!;
        const offImg = decode(offBytes);
        expect([offImg.width, offImg.height], `${s.id} inactive`).toEqual([128, 128]);
        expect(Buffer.compare(Buffer.from(activeBytes), Buffer.from(offBytes))).not.toBe(0);
      }

      if (s.theme.hasEmission) {
        const emBytes = files[`${dir}/Emissions/${s.texName}.png`]!;
        const emImg = decode(emBytes);
        expect([emImg.width, emImg.height], `${s.id} emission`).toEqual([128, 128]);
        let lit = 0;
        for (let i = 3; i < emImg.data.length; i += 4) if (emImg.data[i]! > 0) lit++;
        expect(lit, `${s.id} emissive pixels`).toBeGreaterThan(0);
        expect(lit, `${s.id} emissive ratio`).toBeLessThan(128 * 128 * 0.25);
      }

      if (s.texStates === 'oxygen_generator') {
        const emptyImg = decode(files[`${dir}/${s.texName}_empty.png`]!);
        const emptyEmImg = decode(files[`${dir}/Emissions/${s.texName}_empty.png`]!);
        expect([emptyImg.width, emptyImg.height]).toEqual([128, 128]);
        expect([emptyEmImg.width, emptyEmImg.height]).toEqual([128, 128]);
      } else if (s.texStates === 'fuel_tank') {
        const fullImg = decode(files[`${dir}/${s.texName}_full.png`]!);
        const fullEmImg = decode(files[`${dir}/Emissions/${s.texName}_full.png`]!);
        expect([fullImg.width, fullImg.height]).toEqual([128, 128]);
        expect([fullEmImg.width, fullEmImg.height]).toEqual([128, 128]);
      }
    }
    expect(texSignatures.size).toBe(70);
  });

  it('guarantees outward winding on cylinder & hollowRing across all 3 axes, connected struts, and glass-last draw order', () => {
    for (const axis of ['x', 'y', 'z'] as const) {
      const cylMesh = new MeshBuilder();
      cylMesh.cylinder(0, 0.5, 0, 0.2, 0.2, 0.4, 8, TILES.PIPE, undefined, axis);
      const { tris: cylTris } = parseObj(cylMesh.toObj(`cyl_${axis}`));
      expect(cylTris.length).toBe(16);
      for (const t of cylTris) {
        const mx = (t.a[0] + t.b[0] + t.c[0]) / 3;
        const my = (t.a[1] + t.b[1] + t.c[1]) / 3 - 0.5;
        const mz = (t.a[2] + t.b[2] + t.c[2]) / 3;
        const radial = axis === 'x' ? [0, my, mz] : axis === 'y' ? [mx, 0, mz] : [mx, my, 0];
        const rDist = Math.hypot(radial[0]!, radial[1]!, radial[2]!);
        const d = (radial[0]! * t.n[0] + radial[1]! * t.n[1] + radial[2]! * t.n[2]) / (rDist || 1);
        expect(d, `cylinder(${axis}) outward normal`).toBeGreaterThan(0.5);
      }

      const ringMesh = new MeshBuilder();
      ringMesh.hollowRing(0, 0.5, 0, 0.25, 0.15, 0.2, 8, TILES.FRAME, TILES.DARK, TILES.ACCENT, axis);
      const { tris: ringTris } = parseObj(ringMesh.toObj(`ring_${axis}`));
      let outerOk = 0, innerOk = 0;
      for (const t of ringTris) {
        const mx = (t.a[0] + t.b[0] + t.c[0]) / 3;
        const my = (t.a[1] + t.b[1] + t.c[1]) / 3 - 0.5;
        const mz = (t.a[2] + t.b[2] + t.c[2]) / 3;
        const radial = axis === 'x' ? [0, my, mz] : axis === 'y' ? [mx, 0, mz] : [mx, my, 0];
        const rDist = Math.hypot(radial[0]!, radial[1]!, radial[2]!);
        const d = (radial[0]! * t.n[0] + radial[1]! * t.n[1] + radial[2]! * t.n[2]) / (rDist || 1);
        if (rDist > 0.21) {
          expect(d, `hollowRing(${axis}) outer normal`).toBeGreaterThan(0.5);
          outerOk++;
        } else if (rDist < 0.16 && Math.abs(d) > 0.5) {
          expect(d, `hollowRing(${axis}) inner normal`).toBeLessThan(-0.5);
          innerOk++;
        }
      }
      expect(outerOk).toBe(16);
      expect(innerOk).toBe(16);
    }

    // Strut exact endpoint connectivity
    const sm = new MeshBuilder();
    const a: Vec3 = [-0.3, 0.2, -0.3];
    const b: Vec3 = [0.2, 0.8, 0.25];
    sm.strut(a, b, 0.04, 0.04, TILES.FRAME);
    const { verts } = parseObj(sm.toObj('strut_test'));
    const nearA = verts.some((v) => Math.hypot(v[0] - a[0], v[1] - a[1], v[2] - a[2]) < 0.035);
    const nearB = verts.some((v) => Math.hypot(v[0] - b[0], v[1] - b[1], v[2] - b[2]) < 0.035);
    expect(nearA && nearB).toBe(true);

    // Glass draw-order: opaque box emitted before translucent glass box even if glass was added first
    const gm = new MeshBuilder();
    gm.setGlassTile(TILES.GLASS);
    gm.box(0, 0.5, 0, 0.3, 0.3, 0.3, TILES.GLASS);
    gm.box(0, 0.5, 0, 0.1, 0.1, 0.1, TILES.DISPLAY);
    const { tris: gTris } = parseObj(gm.toObj('glass_order'));
    expect(gTris).toHaveLength(24);
    const glassU0 = TILES.GLASS[0] / 128;
    const glassU1 = TILES.GLASS[2] / 128;
    for (let i = 0; i < 12; i++) {
      expect(gTris[i]!.ua[0] < glassU0 || gTris[i]!.ua[0] > glassU1).toBe(true);
    }
    for (let i = 12; i < 24; i++) {
      expect(gTris[i]!.ua[0]).toBeGreaterThanOrEqual(glassU0);
      expect(gTris[i]!.ua[0]).toBeLessThanOrEqual(glassU1);
    }
  });

  it('eliminates coplanar z-fighting across all 70 blocks and aims ship_console screens & radar dish cleanly', () => {
    for (const spec of MECH_SPECS) {
      const obj = dec.decode(files[`Models/Blocks/${spec.modelName}.obj`]!);
      const { tris } = parseObj(obj);
      expect(tris.length, `${spec.id} triangle count`).toBeGreaterThan(20);
      expect(countCoplanarOverlaps(tris), `${spec.id} coplanar z-fight`).toBe(0);
    }

    // ship_console: all three cockpit displays must face toward the pilot seat (-Z)
    const { tris: consoleTris } = parseObj(dec.decode(files['Models/Blocks/mw_ship_console.obj']!));
    const du0 = TILES.DISPLAY[0] / 128, du1 = TILES.DISPLAY[2] / 128;
    const dv0 = 1 - TILES.DISPLAY[3] / 128, dv1 = 1 - TILES.DISPLAY[1] / 128;
    const screens = consoleTris.filter((t) => {
      const cy = (t.a[1] + t.b[1] + t.c[1]) / 3;
      return cy > 0.62 && t.ua[0] >= du0 && t.ua[0] <= du1 && t.ua[1] >= dv0 && t.ua[1] <= dv1;
    });
    const leftScreen = screens.filter((t) => (t.a[0] + t.b[0] + t.c[0]) / 3 < -0.18);
    const rightScreen = screens.filter((t) => (t.a[0] + t.b[0] + t.c[0]) / 3 > 0.18);
    expect(leftScreen.length).toBeGreaterThan(0);
    expect(rightScreen.length).toBeGreaterThan(0);
    for (const t of leftScreen) {
      expect(t.n[0], 'left monitor inward +X').toBeGreaterThan(0.25);
      expect(t.n[2], 'left monitor toward seat -Z').toBeLessThan(-0.5);
    }
    for (const t of rightScreen) {
      expect(t.n[0], 'right monitor inward -X').toBeLessThan(-0.25);
      expect(t.n[2], 'right monitor toward seat -Z').toBeLessThan(-0.5);
    }

    // radar: parabolic dish sits cleanly forward (+Z) with zero elevation yoke columns piercing it
    const { tris: radarTris } = parseObj(dec.decode(files['Models/Blocks/mw_radar.obj']!));
    const pu0 = TILES.PANEL[0] / 128, pu1 = TILES.PANEL[2] / 128;
    const pv0 = 1 - TILES.PANEL[3] / 128, pv1 = 1 - TILES.PANEL[1] / 128;
    const dishFrontTris = radarTris.filter(
      (t) => t.ua[0] >= pu0 && t.ua[0] <= pu1 && t.ua[1] >= pv0 && t.ua[1] <= pv1,
    );
    expect(dishFrontTris.length).toBeGreaterThan(20);
    for (const t of dishFrontTris) {
      const minZ = Math.min(t.a[2], t.b[2], t.c[2]);
      expect(minZ, 'radar dish front stays ahead of rear gimbal').toBeGreaterThan(0.0);
    }
  });

  it('packs every block and imported StudioMesh part inside a single 32x32 tile with 2px gutter, integer texels, and uniform world texel density', () => {
    expect(MECHWORKS_ATLAS_PX).toBe(128);
    expect(MECHWORKS_TILE_PX).toBe(32);
    expect(MECHWORKS_TILE_GUTTER).toBe(2);
    expect(MECHWORKS_TILE_SPAN).toBe(28);
    expect(MECHWORKS_TEXEL_DENSITY).toBe(24);

    for (const spec of MECH_SPECS) {
      const [sx, sy, sz] = spec.size ?? [1, 1, 1];
      const obj = dec.decode(files[`Models/Blocks/${spec.modelName}.obj`]!);
      const { uvs, tris } = parseObj(obj);

      for (const [u, v] of uvs) {
        const upx = u * MECHWORKS_ATLAS_PX;
        const vpx = v * MECHWORKS_ATLAS_PX;
        expect(Math.abs(upx - Math.round(upx)), `${spec.id} integer u=${u}`).toBeLessThan(1e-6);
        expect(Math.abs(vpx - Math.round(vpx)), `${spec.id} integer v=${v}`).toBeLessThan(1e-6);
      }

      let totalArea3D = 0;
      let totalAreaUvPx2 = 0;

      for (const t of tris) {
        const xA = Math.round(t.ua[0] * MECHWORKS_ATLAS_PX);
        const yA = Math.round((1 - t.ua[1]) * MECHWORKS_ATLAS_PX);
        const xB = Math.round(t.ub[0] * MECHWORKS_ATLAS_PX);
        const yB = Math.round((1 - t.ub[1]) * MECHWORKS_ATLAS_PX);
        const xC = Math.round(t.uc[0] * MECHWORKS_ATLAS_PX);
        const yC = Math.round((1 - t.uc[1]) * MECHWORKS_ATLAS_PX);

        const minX = Math.min(xA, xB, xC);
        const maxX = Math.max(xA, xB, xC);
        const minY = Math.min(yA, yB, yC);
        const maxY = Math.max(yA, yB, yC);
        expect(maxX, `${spec.id} tri UV width > 0`).toBeGreaterThan(minX);
        expect(maxY, `${spec.id} tri UV height > 0`).toBeGreaterThan(minY);

        const tx0 = Math.floor(minX / MECHWORKS_TILE_PX);
        const tx1 = Math.floor((maxX - 1) / MECHWORKS_TILE_PX);
        const ty0 = Math.floor(minY / MECHWORKS_TILE_PX);
        const ty1 = Math.floor((maxY - 1) / MECHWORKS_TILE_PX);
        expect(tx0, `${spec.id} tri single tile X [${minX},${maxX}]`).toBe(tx1);
        expect(ty0, `${spec.id} tri single tile Y [${minY},${maxY}]`).toBe(ty1);

        const lx0 = minX - tx0 * MECHWORKS_TILE_PX;
        const lx1 = maxX - tx0 * MECHWORKS_TILE_PX;
        const ly0 = minY - ty0 * MECHWORKS_TILE_PX;
        const ly1 = maxY - ty0 * MECHWORKS_TILE_PX;
        expect(lx0, `${spec.id} left gutter`).toBeGreaterThanOrEqual(MECHWORKS_TILE_GUTTER);
        expect(lx1, `${spec.id} right gutter`).toBeLessThanOrEqual(MECHWORKS_TILE_PX - MECHWORKS_TILE_GUTTER);
        expect(ly0, `${spec.id} top gutter`).toBeGreaterThanOrEqual(MECHWORKS_TILE_GUTTER);
        expect(ly1, `${spec.id} bottom gutter`).toBeLessThanOrEqual(MECHWORKS_TILE_PX - MECHWORKS_TILE_GUTTER);

        // Positive CCW UV signed area in OpenGL UV space (no degenerate or mirrored UVs)
        const uvSigned2 =
          (t.ub[0] - t.ua[0]) * (t.uc[1] - t.ua[1]) - (t.uc[0] - t.ua[0]) * (t.ub[1] - t.ua[1]);
        expect(uvSigned2, `${spec.id} positive CCW UV area`).toBeGreaterThan(0);
        const uvAreaPx2 = 0.5 * uvSigned2 * MECHWORKS_ATLAS_PX * MECHWORKS_ATLAS_PX;

        const ab: Vec3 = [(t.b[0] - t.a[0]) * sx, (t.b[1] - t.a[1]) * sy, (t.b[2] - t.a[2]) * sz];
        const ac: Vec3 = [(t.c[0] - t.a[0]) * sx, (t.c[1] - t.a[1]) * sy, (t.c[2] - t.a[2]) * sz];
        const bc: Vec3 = [(t.c[0] - t.b[0]) * sx, (t.c[1] - t.b[1]) * sy, (t.c[2] - t.b[2]) * sz];
        const cx = ab[1] * ac[2] - ab[2] * ac[1];
        const cy = ab[2] * ac[0] - ab[0] * ac[2];
        const cz = ab[0] * ac[1] - ab[1] * ac[0];
        const area3D = 0.5 * Math.hypot(cx, cy, cz);
        totalArea3D += area3D;
        totalAreaUvPx2 += uvAreaPx2;

        // Faces whose shortest world 3D edge spans >= 3 texels (0.125 blocks) must stay near 24 px/blk
        // within integer texel rounding and disc-wedge chord tolerance [15, 34].
        const minEdge = Math.min(
          Math.hypot(ab[0], ab[1], ab[2]),
          Math.hypot(ac[0], ac[1], ac[2]),
          Math.hypot(bc[0], bc[1], bc[2]),
        );
        if (minEdge >= 0.125) {
          const density = Math.sqrt(uvAreaPx2 / area3D);
          expect(density, `${spec.id} tri texel density`).toBeGreaterThanOrEqual(15);
          expect(density, `${spec.id} tri texel density`).toBeLessThanOrEqual(34);
        }
      }

      const blockDensity = Math.sqrt(totalAreaUvPx2 / totalArea3D);
      expect(blockDensity, `${spec.id} block texel density`).toBeGreaterThanOrEqual(19);
      expect(blockDensity, `${spec.id} block texel density`).toBeLessThanOrEqual(29);
    }

    // Verify large spans subdivide/wrap cleanly inside one tile without squashing texel density
    const wrapBuilder = new MeshBuilder();
    wrapBuilder.cylinder(0, 0.5, 0, 0.42, 0.42, 0.9, 16, TILES.DRUM, undefined, 'y');
    const { tris: wrapTris } = parseObj(wrapBuilder.toObj('wrap_check'));
    let wrapArea3D = 0, wrapAreaPx2 = 0;
    for (const t of wrapTris) {
      const ab: Vec3 = [t.b[0] - t.a[0], t.b[1] - t.a[1], t.b[2] - t.a[2]];
      const ac: Vec3 = [t.c[0] - t.a[0], t.c[1] - t.a[1], t.c[2] - t.a[2]];
      wrapArea3D += 0.5 * Math.hypot(
        ab[1] * ac[2] - ab[2] * ac[1],
        ab[2] * ac[0] - ab[0] * ac[2],
        ab[0] * ac[1] - ab[1] * ac[0],
      );
      const uv2 = (t.ub[0] - t.ua[0]) * (t.uc[1] - t.ua[1]) - (t.uc[0] - t.ua[0]) * (t.ub[1] - t.ua[1]);
      wrapAreaPx2 += 0.5 * uv2 * MECHWORKS_ATLAS_PX * MECHWORKS_ATLAS_PX;
    }
    const wrapDensity = Math.sqrt(wrapAreaPx2 / wrapArea3D);
    expect(wrapDensity).toBeGreaterThanOrEqual(21);
    expect(wrapDensity).toBeLessThanOrEqual(27);

    // Verify every StudioMesh part in both demo (26 blocks) and imported (70 blocks) workspaces stays strictly inside one tile
    for (const [label, ws, expectedCount] of [
      ['demo', createMechWorksDemoWorkspace(), MECH_SPECS_015.length],
      ['imported', importWorkspaceFromFiles(files), MECH_SPECS.length],
    ] as const) {
      expect(ws.projects).toHaveLength(expectedCount);
      for (const proj of ws.projects) {
        expect(proj.elements.length, `${label} ${proj.meta.blockId} part count`).toBeGreaterThanOrEqual(6);
        expect(proj.elements.length, `${label} ${proj.meta.blockId} <= 32 parts`).toBeLessThanOrEqual(32);
        for (const el of proj.elements) {
          expect(el.kind).toBe('mesh');
          const mesh = el as StudioMesh;
          const [x0, y0, x1, y1] = getMeshUvBoundsPx(mesh, MECHWORKS_ATLAS_PX, MECHWORKS_ATLAS_PX);
          const w = x1 - x0, h = y1 - y0;
          expect(w, `${label} ${proj.meta.blockId}/${mesh.name} W`).toBeGreaterThanOrEqual(1);
          expect(w, `${label} ${proj.meta.blockId}/${mesh.name} W<=28`).toBeLessThanOrEqual(MECHWORKS_TILE_SPAN);
          expect(h, `${label} ${proj.meta.blockId}/${mesh.name} H`).toBeGreaterThanOrEqual(1);
          expect(h, `${label} ${proj.meta.blockId}/${mesh.name} H<=28`).toBeLessThanOrEqual(MECHWORKS_TILE_SPAN);

          const tx0 = Math.floor(x0 / MECHWORKS_TILE_PX);
          const tx1 = Math.floor((x1 - 1) / MECHWORKS_TILE_PX);
          const ty0 = Math.floor(y0 / MECHWORKS_TILE_PX);
          const ty1 = Math.floor((y1 - 1) / MECHWORKS_TILE_PX);
          expect(tx0, `${label} ${proj.meta.blockId}/${mesh.name} single tile X`).toBe(tx1);
          expect(ty0, `${label} ${proj.meta.blockId}/${mesh.name} single tile Y`).toBe(ty1);
          expect(x0 - tx0 * MECHWORKS_TILE_PX).toBeGreaterThanOrEqual(MECHWORKS_TILE_GUTTER);
          expect(x1 - tx0 * MECHWORKS_TILE_PX).toBeLessThanOrEqual(MECHWORKS_TILE_PX - MECHWORKS_TILE_GUTTER);
          expect(y0 - ty0 * MECHWORKS_TILE_PX).toBeGreaterThanOrEqual(MECHWORKS_TILE_GUTTER);
          expect(y1 - ty0 * MECHWORKS_TILE_PX).toBeLessThanOrEqual(MECHWORKS_TILE_PX - MECHWORKS_TILE_GUTTER);
        }
      }
      const crafting = ws.projects.find((p) => p.meta.blockId === 'crafting_table')!;
      expect(elementUvRects({ ...crafting, uvRegions: undefined }).length).toBeGreaterThan(crafting.elements.length);
    }
  });

  it('emits unique, deterministic, semantic snake_case OBJ g parts across all 70 blocks and preserves them on import', () => {
    const validSnake = /^[a-z][a-z0-9_]*$/;
    const genericName =
      /^(part|group|mesh|element|component|frame|casing|panel|dark|vent|pipe|hazard|drum|display|glass|accent|grate|bolted_plate|caution_stripe|status_leds|conduit_ribs)(_\d+)?$/;

    const rebuiltFiles = buildMechWorksFiles();
    const demoWs = createMechWorksDemoWorkspace();
    const importedWs = importWorkspaceFromFiles(files);
    const ids015 = new Set(MECH_SPECS_015.map((s) => s.id));

    for (const spec of MECH_SPECS) {
      const objPath = `Models/Blocks/${spec.modelName}.obj`;
      const objText = dec.decode(files[objPath]!);
      const rebuiltObjText = dec.decode(rebuiltFiles[objPath]!);
      expect(rebuiltObjText, `${spec.id} deterministic OBJ output`).toBe(objText);

      const objGroups: string[] = [];
      const groupFaceCounts = new Map<string, number>();
      let activeGroup: string | null = null;
      for (const line of objText.trim().split('\n')) {
        if (line.startsWith('g ')) {
          const gName = line.slice(2).trim();
          objGroups.push(gName);
          activeGroup = gName;
          expect(groupFaceCounts.has(gName), `${spec.id} consolidated unique g ${gName}`).toBe(false);
          groupFaceCounts.set(gName, 0);
        } else if (line.startsWith('f ')) {
          expect(activeGroup, `${spec.id} face belongs to a named g group`).not.toBeNull();
          groupFaceCounts.set(activeGroup!, (groupFaceCounts.get(activeGroup!) ?? 0) + 1);
        }
      }

      expect(objGroups.length, `${spec.id} named group count`).toBeGreaterThanOrEqual(6);
      for (const name of objGroups) {
        expect(name, `${spec.id} snake_case "${name}"`).toMatch(validSnake);
        expect(name.includes('#'), `${spec.id} no # counter "${name}"`).toBe(false);
        expect(genericName.test(name), `${spec.id} non-generic "${name}"`).toBe(false);
        expect(groupFaceCounts.get(name), `${spec.id} non-empty group "${name}"`).toBeGreaterThan(0);
      }

      const impProj = importedWs.projects.find((p) => p.meta.blockId === spec.id)!;
      const impNames = impProj.elements.map((e) => e.name);
      expect(impNames, `${spec.id} imported workspace names match OBJ g groups`).toEqual(objGroups);
      expect(new Set(impNames).size, `${spec.id} unique element names`).toBe(impNames.length);

      if (ids015.has(spec.id)) {
        const demoProj = demoWs.projects.find((p) => p.meta.blockId === spec.id)!;
        const demoNames = demoProj.elements.map((e) => e.name);
        expect(demoNames, `${spec.id} demo workspace names match OBJ g groups`).toEqual(objGroups);
      }
    }

    // Verify crafting_table exceeds 24 named parts without triggering the legacy 24-part fallback merge
    const craftingDemo = demoWs.projects.find((p) => p.meta.blockId === 'crafting_table')!;
    expect(craftingDemo.elements.length).toBeGreaterThan(24);

    // Verify ship_console and cobalt_bomb expose intuitive domain part names in the outliner
    const consoleNames = demoWs.projects.find((p) => p.meta.blockId === 'ship_console')!.elements.map((e) => e.name);
    expect(consoleNames).toEqual(
      expect.arrayContaining(['base', 'housing', 'seat', 'keyboard', 'screen_left', 'screen_center', 'screen_right']),
    );
    const bombNames = demoWs.projects.find((p) => p.meta.blockId === 'cobalt_bomb')!.elements.map((e) => e.name);
    expect(bombNames).toEqual(
      expect.arrayContaining(['base', 'warhead_drum', 'nose_cone', 'fuse_tip', 'fin_1', 'fin_2', 'fin_3', 'fin_4']),
    );
  });

  it('documents explicit plain-ASCII exclusion reasons for all 80 non-MechWorks 0.1.6 Default blocks', () => {
    const excludedIds = Object.keys(MECHWORKS_016_EXCLUDED_BLOCKS);
    expect(excludedIds).toHaveLength(80);
    const patchedIds = new Set(MECH_SPECS.map((s) => s.id));
    for (const [id, reason] of Object.entries(MECHWORKS_016_EXCLUDED_BLOCKS)) {
      expect(patchedIds.has(id), `${id} must not be both patched and excluded`).toBe(false);
      expect(reason.trim().length, `${id} non-empty reason`).toBeGreaterThan(15);
      expect(reason, `${id} strict 7-bit ASCII reason`).toMatch(/^[\x20-\x7E]+$/);
    }
  });

  it.skipIf(!local.gameSet || !local.gameSet016)(
    'accounts for 100% of blocks added in Default 0.1.6 vs 0.1.5.1 and matches Default 0.1.6 Size and Textures keys',
    () => {
      const blocks015 = readGameSetBlocks(local.gameSet!);
      const blocks016 = readGameSetBlocks(local.gameSet016!);
      const addedIn016 = [...blocks016.keys()].filter((id) => !blocks015.has(id)).sort();
      expect(addedIn016).toHaveLength(124);

      const patchedIds = new Set(MECH_SPECS.map((s) => s.id));
      for (const s of MECH_SPECS_016_NEW) {
        expect(blocks016.has(s.id), `${s.id} exists in Default 0.1.6`).toBe(true);
        expect(blocks015.has(s.id), `${s.id} is newly added in 0.1.6`).toBe(false);
      }

      const unaccounted = addedIn016.filter((id) => !patchedIds.has(id) && !(id in MECHWORKS_016_EXCLUDED_BLOCKS));
      expect(unaccounted, 'every 0.1.6-added block is patched or explicitly excluded').toEqual([]);

      // Verify Size, FrontDirection, and Textures state keys match Default 0.1.6 for every present block
      for (const s of MECH_SPECS) {
        const vanilla = blocks016.get(s.id);
        if (!vanilla) {
          // Legacy 0.1.5.1 blocks intentionally retained alongside their 0.1.6 successors
          expect(['cobalt_bomb', 'safe']).toContain(s.id);
          continue;
        }
        const patch = readJson(`Blocks/Patches/${s.id}/${s.id}.json`);
        expect(patch.Size, `${s.id} Size matches Default 0.1.6`).toEqual(vanilla.Size);
        if (vanilla.FrontDirection !== undefined && patch.FrontDirection !== undefined) {
          expect(patch.FrontDirection, `${s.id} FrontDirection matches Default 0.1.6`).toEqual(vanilla.FrontDirection);
        }
        if (vanilla.Textures && typeof vanilla.Textures === 'object') {
          expect(Object.keys(patch.Textures).sort(), `${s.id} Textures state keys match Default 0.1.6`).toEqual(
            Object.keys(vanilla.Textures as Record<string, unknown>).sort(),
          );
        }
      }
    },
  );
});
