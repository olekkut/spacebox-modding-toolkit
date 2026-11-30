// Uniform 3D element transforms, triangle mesh compiler, and Wavefront OBJ import/export.
// Zero DOM / Three.js imports.
import { FACE_ORDER, clamp, nextElementId, round4, type AxisName, type CompiledMeshData, type ElementBounds, type StudioElement, type StudioFaceName, type StudioMesh, type StudioProject, type UVRectPx, type V3 } from "./types";
import { findTextureSlot } from "./texture-io";

export function getElementBounds(el: StudioElement): ElementBounds {
  if (el.kind === 'box') {
    const min: V3 = [Math.min(el.from[0], el.to[0]), Math.min(el.from[1], el.to[1]), Math.min(el.from[2], el.to[2])];
    const max: V3 = [Math.max(el.from[0], el.to[0]), Math.max(el.from[1], el.to[1]), Math.max(el.from[2], el.to[2])];
    return {
      min,
      max,
      center: [round4((min[0] + max[0]) * 0.5), round4((min[1] + max[1]) * 0.5), round4((min[2] + max[2]) * 0.5)],
      size: [round4(max[0] - min[0]), round4(max[1] - min[1]), round4(max[2] - min[2])],
    };
  }
  if (el.kind === 'cylinder') {
    const d = Math.max(el.radiusTop, el.radiusBottom) * 2;
    const h = el.height;
    const size: V3 = el.axis === 'y' ? [d, h, d] : el.axis === 'x' ? [h, d, d] : [d, d, h];
    const min: V3 = [round4(el.center[0] - size[0] * 0.5), round4(el.center[1] - size[1] * 0.5), round4(el.center[2] - size[2] * 0.5)];
    const max: V3 = [round4(el.center[0] + size[0] * 0.5), round4(el.center[1] + size[1] * 0.5), round4(el.center[2] + size[2] * 0.5)];
    return { min, max, center: [...el.center] as V3, size: [round4(size[0]), round4(size[1]), round4(size[2])] };
  }
  if (el.positions.length < 3) {
    return { min: [0, 0, 0], max: [0, 0, 0], center: [...el.pivot] as V3, size: [0, 0, 0] };
  }
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i + 2 < el.positions.length; i += 3) {
    const x = el.positions[i]!, y = el.positions[i + 1]!, z = el.positions[i + 2]!;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return {
    min: [round4(minX), round4(minY), round4(minZ)],
    max: [round4(maxX), round4(maxY), round4(maxZ)],
    center: [round4((minX + maxX) * 0.5), round4((minY + maxY) * 0.5), round4((minZ + maxZ) * 0.5)],
    size: [round4(maxX - minX), round4(maxY - minY), round4(maxZ - minZ)],
  };
}

/** Returns the world position of an element's local bounding-box center after pivot rotation. */
export function getElementWorldCenter(el: StudioElement): V3 {
  return rotatePointDeg(getElementBounds(el).center, el.pivot, el.rotation);
}

export function translateElementBy(el: StudioElement, delta: V3): void {
  const [dx, dy, dz] = delta;
  if (!dx && !dy && !dz) return;
  el.pivot = [round4(el.pivot[0] + dx), round4(el.pivot[1] + dy), round4(el.pivot[2] + dz)];
  if (el.kind === 'box') {
    el.from = [round4(el.from[0] + dx), round4(el.from[1] + dy), round4(el.from[2] + dz)];
    el.to = [round4(el.to[0] + dx), round4(el.to[1] + dy), round4(el.to[2] + dz)];
  } else if (el.kind === 'cylinder') {
    el.center = [round4(el.center[0] + dx), round4(el.center[1] + dy), round4(el.center[2] + dz)];
  } else {
    for (let i = 0; i + 2 < el.positions.length; i += 3) {
      el.positions[i] = el.positions[i]! + dx;
      el.positions[i + 1] = el.positions[i + 1]! + dy;
      el.positions[i + 2] = el.positions[i + 2]! + dz;
    }
  }
}

export function setElementPosition(el: StudioElement, newCenter: V3): void {
  const cur = getElementBounds(el).center;
  translateElementBy(el, [newCenter[0] - cur[0], newCenter[1] - cur[1], newCenter[2] - cur[2]]);
}

export function setElementSize(el: StudioElement, rawSize: V3): void {
  const minS = 1 / 64;
  const target: V3 = [
    Math.max(minS, Math.abs(rawSize[0])),
    Math.max(minS, Math.abs(rawSize[1])),
    Math.max(minS, Math.abs(rawSize[2])),
  ];
  const bounds = getElementBounds(el);
  if (el.kind === 'box') {
    el.from = [
      round4(bounds.center[0] - target[0] * 0.5),
      round4(bounds.center[1] - target[1] * 0.5),
      round4(bounds.center[2] - target[2] * 0.5),
    ];
    el.to = [
      round4(bounds.center[0] + target[0] * 0.5),
      round4(bounds.center[1] + target[1] * 0.5),
      round4(bounds.center[2] + target[2] * 0.5),
    ];
  } else if (el.kind === 'cylinder') {
    const hAxis = el.axis === 'x' ? 0 : el.axis === 'y' ? 1 : 2;
    const rAxes: [number, number] = el.axis === 'y' ? [0, 2] : el.axis === 'x' ? [1, 2] : [0, 1];
    const oldR = Math.max(minS, Math.max(el.radiusTop, el.radiusBottom));
    const d0 = Math.abs(target[rAxes[0]]! - bounds.size[rAxes[0]]!);
    const d1 = Math.abs(target[rAxes[1]]! - bounds.size[rAxes[1]]!);
    const newD = d0 >= d1 ? target[rAxes[0]]! : target[rAxes[1]]!;
    const rScale = Math.max(0.01, (newD * 0.5) / oldR);
    el.height = round4(Math.max(minS, target[hAxis]!));
    el.radiusTop = round4(Math.max(0, el.radiusTop * rScale));
    el.radiusBottom = round4(Math.max(0, el.radiusBottom * rScale));
  } else {
    const sx = bounds.size[0] > 1e-5 ? target[0] / bounds.size[0] : 1;
    const sy = bounds.size[1] > 1e-5 ? target[1] / bounds.size[1] : 1;
    const sz = bounds.size[2] > 1e-5 ? target[2] / bounds.size[2] : 1;
    for (let i = 0; i + 2 < el.positions.length; i += 3) {
      el.positions[i] = bounds.center[0] + (el.positions[i]! - bounds.center[0]) * sx;
      el.positions[i + 1] = bounds.center[1] + (el.positions[i + 1]! - bounds.center[1]) * sy;
      el.positions[i + 2] = bounds.center[2] + (el.positions[i + 2]! - bounds.center[2]) * sz;
    }
  }
}

export function mirrorElementAxis(el: StudioElement, axis: AxisName): void {
  const ai = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
  const c = getElementBounds(el).center[ai]!;
  if (el.kind === 'box') {
    const nf = 2 * c - el.to[ai]!;
    const nt = 2 * c - el.from[ai]!;
    el.from[ai] = round4(Math.min(nf, nt));
    el.to[ai] = round4(Math.max(nf, nt));
  } else if (el.kind === 'cylinder') {
    if (el.axis === axis) {
      const tmp = el.radiusTop;
      el.radiusTop = el.radiusBottom;
      el.radiusBottom = tmp;
    }
  } else {
    for (let i = 0; i + 2 < el.positions.length; i += 3) {
      el.positions[i + ai] = 2 * c - el.positions[i + ai]!;
      el.normals[i + ai] = -(el.normals[i + ai] ?? 0);
    }
    for (let i = 0; i + 2 < el.indices.length; i += 3) {
      const tmp = el.indices[i + 1]!;
      el.indices[i + 1] = el.indices[i + 2]!;
      el.indices[i + 2] = tmp;
    }
  }
  // Flip rotations on perpendicular axes so mirror stays intuitive
  el.rotation = [
    axis === 'x' ? el.rotation[0] : -el.rotation[0],
    axis === 'y' ? el.rotation[1] : -el.rotation[1],
    axis === 'z' ? el.rotation[2] : -el.rotation[2],
  ];
}

export function bakeElementRotation(el: StudioElement): void {
  if (!el.rotation[0] && !el.rotation[1] && !el.rotation[2]) return;
  if (el.kind === 'mesh') {
    for (let i = 0; i + 2 < el.positions.length; i += 3) {
      const rotated = rotatePointDeg(
        [el.positions[i]!, el.positions[i + 1]!, el.positions[i + 2]!],
        el.pivot,
        el.rotation,
      );
      el.positions[i] = rotated[0];
      el.positions[i + 1] = rotated[1];
      el.positions[i + 2] = rotated[2];
    }
    el.rotation = [0, 0, 0];
    el.pivot = getElementBounds(el).center;
  } else {
    const newCenter = getElementWorldCenter(el);
    setElementPosition(el, newCenter);
    el.rotation = [0, 0, 0];
  }
}

// ---------- Rotation & Wavefront .obj compilation / parsing ----------

const DEG2RAD = Math.PI / 180;
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export function normalize(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > 1e-8 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 1, 0];
}

function inverseRotatePointDeg(w: V3, pivot: V3, rotDeg: V3): V3 {
  const [rx, ry, rz] = rotDeg;
  if (!rx && !ry && !rz) return w;
  let x = w[0] - pivot[0];
  let y = w[1] - pivot[1];
  let z = w[2] - pivot[2];
  if (rz) {
    const c = Math.cos(-rz * DEG2RAD), s = Math.sin(-rz * DEG2RAD);
    [x, y] = [x * c - y * s, x * s + y * c];
  }
  if (ry) {
    const c = Math.cos(-ry * DEG2RAD), s = Math.sin(-ry * DEG2RAD);
    [x, z] = [x * c + z * s, -x * s + z * c];
  }
  if (rx) {
    const c = Math.cos(-rx * DEG2RAD), s = Math.sin(-rx * DEG2RAD);
    [y, z] = [y * c - z * s, y * s + z * c];
  }
  return [x + pivot[0], y + pivot[1], z + pivot[2]];
}

/** Updates an element's rotation hinge pivot; for mesh parts with active rotation, preserves world positions cleanly. */
export function setElementPivot(el: StudioElement, newPivot: V3, preserveWorld = true): void {
  const clean: V3 = [round4(newPivot[0]), round4(newPivot[1]), round4(newPivot[2])];
  if (preserveWorld && el.kind === 'mesh' && (el.rotation[0] || el.rotation[1] || el.rotation[2])) {
    const oldPivot = el.pivot;
    for (let i = 0; i + 2 < el.positions.length; i += 3) {
      const world = rotatePointDeg([el.positions[i]!, el.positions[i + 1]!, el.positions[i + 2]!], oldPivot, el.rotation);
      const local = inverseRotatePointDeg(world, clean, el.rotation);
      el.positions[i] = local[0];
      el.positions[i + 1] = local[1];
      el.positions[i + 2] = local[2];
    }
  }
  el.pivot = clean;
}

export function rotatePointDeg(p: V3, pivot: V3, rotDeg: V3): V3 {
  const [rx, ry, rz] = rotDeg;
  if (!rx && !ry && !rz) return p;
  let x = p[0] - pivot[0];
  let y = p[1] - pivot[1];
  let z = p[2] - pivot[2];
  if (rx) {
    const c = Math.cos(rx * DEG2RAD), s = Math.sin(rx * DEG2RAD);
    [y, z] = [y * c - z * s, y * s + z * c];
  }
  if (ry) {
    const c = Math.cos(ry * DEG2RAD), s = Math.sin(ry * DEG2RAD);
    [x, z] = [x * c + z * s, -x * s + z * c];
  }
  if (rz) {
    const c = Math.cos(rz * DEG2RAD), s = Math.sin(rz * DEG2RAD);
    [x, y] = [x * c - y * s, x * s + y * c];
  }
  return [x + pivot[0], y + pivot[1], z + pivot[2]];
}

export function uvCorners(uv: UVRectPx, texW: number, texH: number, rotDeg: 0 | 90 | 180 | 270 = 0): [number, number][] {
  const u0 = uv[0] / texW, u1 = uv[2] / texW;
  // Top-down image pixel Y -> bottom-up OpenGL V
  const vTop = 1 - uv[1] / texH, vBot = 1 - uv[3] / texH;
  const base: [number, number][] = [
    [u0, vBot], // bottom-left
    [u1, vBot], // bottom-right
    [u1, vTop], // top-right
    [u0, vTop], // top-left
  ];
  const shift = ((rotDeg / 90) | 0) & 3;
  if (shift === 0) return base;
  return [
    base[(0 + shift) & 3]!,
    base[(1 + shift) & 3]!,
    base[(2 + shift) & 3]!,
    base[(3 + shift) & 3]!,
  ];
}

function pushTri(
  out: CompiledMeshData,
  elementId: string,
  p0: V3, p1: V3, p2: V3,
  t0: [number, number], t1: [number, number], t2: [number, number],
  customNormal?: V3,
): void {
  const n = customNormal ?? normalize(cross(sub(p1, p0), sub(p2, p0)));
  out.positions.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
  out.uvs.push(t0[0], t0[1], t1[0], t1[1], t2[0], t2[1]);
  out.normals.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
  out.triElementIds.push(elementId);
}

function pushQuad(
  out: CompiledMeshData,
  elementId: string,
  pts: [V3, V3, V3, V3],
  uvs: [number, number][],
): void {
  const n = normalize(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
  pushTri(out, elementId, pts[0], pts[1], pts[2], uvs[0]!, uvs[1]!, uvs[2]!, n);
  pushTri(out, elementId, pts[0], pts[2], pts[3], uvs[0]!, uvs[2]!, uvs[3]!, n);
}

export function mapCylAxis(x: number, y: number, z: number, axis: AxisName): V3 {
  if (axis === 'y') return [x, y, z];
  if (axis === 'x') return [y, x, z];
  return [x, z, y]; // axis === 'z'
}

export function compileProjectMeshData(project: StudioProject): CompiledMeshData {
  const out: CompiledMeshData = { positions: [], uvs: [], normals: [], triElementIds: [], triTextureIds: [], triFaceNames: [] };
  const multi = Boolean(project.textures?.length);
  let curTex = '';
  let curFace = '';
  const tagTris = () => {
    while (out.triTextureIds.length < out.triElementIds.length) out.triTextureIds.push(curTex);
    while (out.triFaceNames.length < out.triElementIds.length) out.triFaceNames.push(curFace);
  };
  const dims = (id?: string): [number, number] => {
    const slot = findTextureSlot(project, id);
    curTex = multi ? slot.id : '';
    return [slot.width, slot.height];
  };

  for (const el of project.elements) {
    if (el.visible === false) continue;
    let [W, H] = el.kind === 'box' ? [project.texture.width, project.texture.height] : dims(el.textureId);

    if (el.kind === 'box') {
      const x0 = Math.min(el.from[0], el.to[0]), x1 = Math.max(el.from[0], el.to[0]);
      const y0 = Math.min(el.from[1], el.to[1]), y1 = Math.max(el.from[1], el.to[1]);
      const z0 = Math.min(el.from[2], el.to[2]), z1 = Math.max(el.from[2], el.to[2]);
      const rot = (v: V3): V3 => rotatePointDeg(v, el.pivot, el.rotation);

      // Outward CCW quads [bottom-left, bottom-right, top-right, top-left] from viewer looking onto the face.
      const quads: Record<StudioFaceName, [V3, V3, V3, V3]> = {
        north: [rot([x1, y0, z0]), rot([x0, y0, z0]), rot([x0, y1, z0]), rot([x1, y1, z0])], // -Z
        south: [rot([x0, y0, z1]), rot([x1, y0, z1]), rot([x1, y1, z1]), rot([x0, y1, z1])], // +Z
        east:  [rot([x1, y0, z1]), rot([x1, y0, z0]), rot([x1, y1, z0]), rot([x1, y1, z1])], // +X
        west:  [rot([x0, y0, z0]), rot([x0, y0, z1]), rot([x0, y1, z1]), rot([x0, y1, z0])], // -X
        up:    [rot([x0, y1, z1]), rot([x1, y1, z1]), rot([x1, y1, z0]), rot([x0, y1, z0])], // +Y
        down:  [rot([x0, y0, z0]), rot([x1, y0, z0]), rot([x1, y0, z1]), rot([x0, y0, z1])], // -Y
      };
      for (const face of FACE_ORDER) {
        const f = el.faces[face];
        if (f.hidden) continue;
        [W, H] = dims(f.textureId);
        let corners = uvCorners(f.uv, W, H, f.rotation ?? 0);
        if (f.repeat && (f.repeat[0] !== 1 || f.repeat[1] !== 1)) {
          // Repeat the face texture: stretch the UV span; renderers sample with repeat wrapping.
          const u0 = f.uv[0] / W, vTop = 1 - f.uv[1] / H;
          const [nx, ny] = f.repeat;
          corners = corners.map(([u, v]) => [u0 + (u - u0) * nx, vTop - (vTop - v) * ny] as [number, number]);
        }
        curFace = face;
        pushQuad(out, el.id, quads[face], corners);
        tagTris();
      }
      curFace = '';
    } else if (el.kind === 'cylinder') {
      const seg = clamp(Math.round(el.segments), 6, 64);
      const hh = el.height * 0.5;
      const rot = (lx: number, ly: number, lz: number): V3 => {
        const mapped = mapCylAxis(lx, ly, lz, el.axis);
        const world: V3 = [el.center[0] + mapped[0], el.center[1] + mapped[1], el.center[2] + mapped[2]];
        return rotatePointDeg(world, el.pivot, el.rotation);
      };

      const sideU0 = el.uv.side[0] / W, sideU1 = el.uv.side[2] / W;
      const sideVTop = 1 - el.uv.side[1] / H, sideVBot = 1 - el.uv.side[3] / H;

      const topC = rot(0, hh, 0);
      const botC = rot(0, -hh, 0);
      const topUvCenter: [number, number] = [
        (el.uv.top[0] + el.uv.top[2]) * 0.5 / W,
        1 - (el.uv.top[1] + el.uv.top[3]) * 0.5 / H,
      ];
      const topUvRx = Math.abs(el.uv.top[2] - el.uv.top[0]) * 0.5 / W;
      const topUvRy = Math.abs(el.uv.top[3] - el.uv.top[1]) * 0.5 / H;

      const botUvCenter: [number, number] = [
        (el.uv.bottom[0] + el.uv.bottom[2]) * 0.5 / W,
        1 - (el.uv.bottom[1] + el.uv.bottom[3]) * 0.5 / H,
      ];
      const botUvRx = Math.abs(el.uv.bottom[2] - el.uv.bottom[0]) * 0.5 / W;
      const botUvRy = Math.abs(el.uv.bottom[3] - el.uv.bottom[1]) * 0.5 / H;

      const ringTop: V3[] = [];
      const ringBot: V3[] = [];
      const cosA: number[] = [];
      const sinA: number[] = [];
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        cosA.push(c);
        sinA.push(s);
        ringTop.push(rot(c * el.radiusTop, hh, s * el.radiusTop));
        ringBot.push(rot(c * el.radiusBottom, -hh, s * el.radiusBottom));
      }

      for (let i = 0; i < seg; i++) {
        const uA = sideU0 + (sideU1 - sideU0) * (i / seg);
        const uB = sideU0 + (sideU1 - sideU0) * ((i + 1) / seg);
        // Side quad (CCW from outside)
        const b0 = ringBot[i]!, b1 = ringBot[i + 1]!, t1 = ringTop[i + 1]!, t0 = ringTop[i]!;
        // For axis === 'y', (cos a, sin a) goes around +Y; both 'x' and 'z' swap two axes in mapCylAxis (det = -1).
        const swap = el.axis !== 'y';
        const quad: [V3, V3, V3, V3] = swap ? [b0, b1, t1, t0] : [b1, b0, t0, t1];
        const quadUv: [number, number][] = swap
          ? [[uA, sideVBot], [uB, sideVBot], [uB, sideVTop], [uA, sideVTop]]
          : [[uB, sideVBot], [uA, sideVBot], [uA, sideVTop], [uB, sideVTop]];
        pushQuad(out, el.id, quad, quadUv);

        // Caps
        if (el.radiusTop > 1e-5) {
          const tu0: [number, number] = [topUvCenter[0] + cosA[i]! * topUvRx, topUvCenter[1] - sinA[i]! * topUvRy];
          const tu1: [number, number] = [topUvCenter[0] + cosA[i + 1]! * topUvRx, topUvCenter[1] - sinA[i + 1]! * topUvRy];
          if (swap) pushTri(out, el.id, topC, ringTop[i]!, ringTop[i + 1]!, topUvCenter, tu0, tu1);
          else pushTri(out, el.id, topC, ringTop[i + 1]!, ringTop[i]!, topUvCenter, tu1, tu0);
        }
        if (el.radiusBottom > 1e-5) {
          const bu0: [number, number] = [botUvCenter[0] + cosA[i]! * botUvRx, botUvCenter[1] - sinA[i]! * botUvRy];
          const bu1: [number, number] = [botUvCenter[0] + cosA[i + 1]! * botUvRx, botUvCenter[1] - sinA[i + 1]! * botUvRy];
          if (swap) pushTri(out, el.id, botC, ringBot[i + 1]!, ringBot[i]!, botUvCenter, bu1, bu0);
          else pushTri(out, el.id, botC, ringBot[i]!, ringBot[i + 1]!, botUvCenter, bu0, bu1);
        }
      }
    } else if (el.kind === 'mesh') {
      const rot = (v: V3): V3 => rotatePointDeg(v, el.pivot, el.rotation);
      for (let i = 0; i + 2 < el.indices.length; i += 3) {
        const i0 = el.indices[i]!, i1 = el.indices[i + 1]!, i2 = el.indices[i + 2]!;
        const p0 = rot([el.positions[i0 * 3]!, el.positions[i0 * 3 + 1]!, el.positions[i0 * 3 + 2]!]);
        const p1 = rot([el.positions[i1 * 3]!, el.positions[i1 * 3 + 1]!, el.positions[i1 * 3 + 2]!]);
        const p2 = rot([el.positions[i2 * 3]!, el.positions[i2 * 3 + 1]!, el.positions[i2 * 3 + 2]!]);
        const t0: [number, number] = [el.uvs[i0 * 2] ?? 0, el.uvs[i0 * 2 + 1] ?? 0];
        const t1: [number, number] = [el.uvs[i1 * 2] ?? 0, el.uvs[i1 * 2 + 1] ?? 0];
        const t2: [number, number] = [el.uvs[i2 * 2] ?? 0, el.uvs[i2 * 2 + 1] ?? 0];
        pushTri(out, el.id, p0, p1, p2, t0, t1, t2);
      }
    }
    tagTris();
  }
  return out;
}

const fmt = (n: number): string => {
  const r = Math.abs(n) < 1e-6 ? 0 : Math.round(n * 100000) / 100000;
  return String(r);
};

export function compileProjectToObj(project: StudioProject, opts: { yOffset?: number } = {}): string {
  const data = compileProjectMeshData(project);
  const yOff = opts.yOffset ?? 0;
  const lines: string[] = [
    `# Generated by Spacebox Studio`,
    `o ${project.meta.blockId}`,
  ];
  const vertCount = Math.floor(data.positions.length / 3);
  for (let i = 0; i < vertCount; i++) {
    lines.push(`v ${fmt(data.positions[i * 3]!)} ${fmt(data.positions[i * 3 + 1]! + yOff)} ${fmt(data.positions[i * 3 + 2]!)}`);
  }
  for (let i = 0; i < vertCount; i++) {
    lines.push(`vt ${fmt(data.uvs[i * 2]!)} ${fmt(data.uvs[i * 2 + 1]!)}`);
  }
  for (let i = 0; i < vertCount; i++) {
    lines.push(`vn ${fmt(data.normals[i * 3]!)} ${fmt(data.normals[i * 3 + 1]!)} ${fmt(data.normals[i * 3 + 2]!)}`);
  }
  for (let i = 1; i <= vertCount; i += 3) {
    lines.push(`f ${i}/${i}/${i} ${i + 1}/${i + 1}/${i + 1} ${i + 2}/${i + 2}/${i + 2}`);
  }
  return lines.join('\n') + '\n';
}

export function parseObjToStudioMesh(objText: string, name = 'Imported Mesh', centerIntoUnitCube = true): StudioMesh {
  const vs: V3[] = [];
  const vts: [number, number][] = [];
  const vns: V3[] = [];
  const positions: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  const finiteNum = (s: string | undefined, fallback = 0): number => {
    const n = Number(s);
    return Number.isFinite(n) ? n : fallback;
  };

  for (const raw of objText.split(/\r?\n/)) {
    const hashIdx = raw.indexOf('#');
    const line = (hashIdx >= 0 ? raw.slice(0, hashIdx) : raw).trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === 'v' && parts.length >= 4) {
      vs.push([finiteNum(parts[1]), finiteNum(parts[2]), finiteNum(parts[3])]);
    } else if (parts[0] === 'vt' && parts.length >= 3) {
      vts.push([finiteNum(parts[1]), finiteNum(parts[2])]);
    } else if (parts[0] === 'vn' && parts.length >= 4) {
      vns.push([finiteNum(parts[1]), finiteNum(parts[2]), finiteNum(parts[3])]);
    } else if (parts[0] === 'f' && parts.length >= 4) {
      const refs: Array<{ p: V3; t: [number, number]; n: V3 }> = [];
      for (const tok of parts.slice(1)) {
        const [vi, ti, ni] = tok.split('/');
        const pIdx = Number(vi);
        if (!Number.isInteger(pIdx) || pIdx === 0) continue;
        const tIdx = ti ? Number(ti) : 0;
        const nIdx = ni ? Number(ni) : 0;
        const p = vs[pIdx < 0 ? vs.length + pIdx : pIdx - 1] ?? [0, 0, 0];
        const t: [number, number] = Number.isInteger(tIdx) && tIdx !== 0 ? (vts[tIdx < 0 ? vts.length + tIdx : tIdx - 1] ?? [0, 0]) : [0, 0];
        const n: V3 = Number.isInteger(nIdx) && nIdx !== 0 ? (vns[nIdx < 0 ? vns.length + nIdx : nIdx - 1] ?? [0, 1, 0]) : [0, 1, 0];
        refs.push({ p, t, n });
      }
      for (let i = 1; i + 1 < refs.length; i++) {
        const tri = [refs[0]!, refs[i]!, refs[i + 1]!] as const;
        const computedN = normalize(cross(sub(tri[1].p, tri[0].p), sub(tri[2].p, tri[0].p)));
        for (const v of tri) {
          const idx = positions.length / 3;
          positions.push(v.p[0], v.p[1], v.p[2]);
          uvs.push(v.t[0], v.t[1]);
          const vn = (v.n[0] || v.n[1] || v.n[2]) ? v.n : computedN;
          normals.push(vn[0], vn[1], vn[2]);
          indices.push(idx);
        }
      }
    }
  }

  if (centerIntoUnitCube && positions.length >= 3) {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      minX = Math.min(minX, positions[i]!); maxX = Math.max(maxX, positions[i]!);
      minY = Math.min(minY, positions[i + 1]!); maxY = Math.max(maxY, positions[i + 1]!);
      minZ = Math.min(minZ, positions[i + 2]!); maxZ = Math.max(maxZ, positions[i + 2]!);
    }
    const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
    const span = Math.max(1e-6, maxX - minX, maxY - minY, maxZ - minZ);
    const scale = span > 1.001 || maxY > 0.501 || minY < -0.501 ? 1 / span : 1;
    if (scale !== 1 || Math.abs(cx) > 0.5 || Math.abs(cy) > 0.5 || Math.abs(cz) > 0.5) {
      for (let i = 0; i < positions.length; i += 3) {
        positions[i] = round4((positions[i]! - cx) * scale);
        positions[i + 1] = round4((positions[i + 1]! - cy) * scale);
        positions[i + 2] = round4((positions[i + 2]! - cz) * scale);
      }
    }
  }

  return {
    id: nextElementId('mesh'),
    kind: 'mesh',
    name,
    visible: true,
    pivot: [0, 0, 0],
    rotation: [0, 0, 0],
    positions,
    uvs,
    normals,
    indices,
  };
}
