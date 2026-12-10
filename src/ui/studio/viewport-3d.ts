// Three.js WebGL viewport initialization, lighting/grid/bounds setup, door slide test gizmo,
// GPU DataTexture & multi-slot material sync, mesh compilation, raycasting, and WebGL disposal.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { blockCellSize, doorMoveVector, doorTravel } from '../../core/block-shapes';
import {
  activeTextureSlotId,
  compileProjectMeshData,
  findTextureSlot,
  getElementWorldCenter,
  layerHasPixels,
} from '../../core/model-studio';
import { graphicsAntialias, trackRenderer } from '../components/graphics-prefs';
import { mountInlineProgress } from '../components/progress-bar';
import { createFadingBlockGrid } from '../preview/preview-utils';
import { hasTranslucentAlpha, q, selectedElement, type StudioContext } from './studio-state-and-shell';
import { containFov } from './viewport-fit';
import { syncPaintGrid } from './paint-grid-3d';

interface StudioViewportRuntime {
  needsRender: boolean;
  onOrbitChange: (() => void) | null;
  onTransformChange: (() => void) | null;
  onTransformDragChanged: ((ev: unknown) => void) | null;
  onTransformObjectChange: (() => void) | null;
  unsubInlineProgress: (() => void) | null;
}

type RenderAwareContext = StudioContext & { needsRender?: boolean };

const VIEWPORT_RUNTIME = new WeakMap<StudioContext, StudioViewportRuntime>();

const SCRATCH_NDC = new THREE.Vector2();
const SCRATCH_NORMAL = new THREE.Vector3();
const SCRATCH_NORMAL_MAT = new THREE.Matrix3();
const SCRATCH_UP = new THREE.Vector3();
const SCRATCH_TANGENT = new THREE.Vector3();
const SCRATCH_BITANGENT = new THREE.Vector3();
const SCRATCH_BASIS = new THREE.Matrix4();
const SCRATCH_P0 = new THREE.Vector3();
const SCRATCH_P1 = new THREE.Vector3();
const SCRATCH_P2 = new THREE.Vector3();

export function getStudioViewportRuntime(ctx: StudioContext): StudioViewportRuntime {
  let rt = VIEWPORT_RUNTIME.get(ctx);
  if (!rt) {
    rt = {
      needsRender: true,
      onOrbitChange: null,
      onTransformChange: null,
      onTransformDragChanged: null,
      onTransformObjectChange: null,
      unsubInlineProgress: null,
    };
    VIEWPORT_RUNTIME.set(ctx, rt);
    (ctx as RenderAwareContext).needsRender = true;
  }
  return rt;
}

export function requestStudioRender(ctx: StudioContext): void {
  const rt = getStudioViewportRuntime(ctx);
  rt.needsRender = true;
  (ctx as RenderAwareContext).needsRender = true;
}

export function clearStudioRenderFlag(ctx: StudioContext): void {
  const rt = getStudioViewportRuntime(ctx);
  rt.needsRender = false;
  (ctx as RenderAwareContext).needsRender = false;
}

export function shouldStudioRenderFrame(ctx: StudioContext): boolean {
  const rt = getStudioViewportRuntime(ctx);
  const ctxNeeds = (ctx as RenderAwareContext).needsRender;
  const dirty = rt.needsRender || ctxNeeds === true;
  const doorMoving = Boolean(ctx.doorVec) && Math.abs(ctx.doorProgress - ctx.doorTarget) > 1e-4;
  return (
    dirty ||
    ctx.autoRotate ||
    doorMoving ||
    Boolean(ctx.transform?.dragging) ||
    ctx.modalTransform.active
  );
}

export function initThreeViewport(ctx: StudioContext): void {
  const rt = getStudioViewportRuntime(ctx);
  const wrap = q<HTMLElement>(ctx, '#st-vp-wrap');
  ctx.renderer = new THREE.WebGLRenderer({ antialias: graphicsAntialias(), preserveDrawingBuffer: true });
  trackRenderer(ctx.renderer);
  wrap.insertBefore(ctx.renderer.domElement, wrap.firstChild);
  rt.unsubInlineProgress?.();
  rt.unsubInlineProgress = mountInlineProgress(wrap, 'st-vp-wrap');

  ctx.scene.background = new THREE.Color(0x141416);
  ctx.camera.position.set(1.3, 1.05, 1.55);

  ctx.scene.add(new THREE.AmbientLight(0xffffff, 1.45));
  const key = new THREE.DirectionalLight(0xffffff, 1.85);
  key.position.set(2, 3, 2);
  ctx.scene.add(key);
  const fill = new THREE.DirectionalLight(0xc8c8d4, 0.75);
  fill.position.set(-2, -1, -2);
  ctx.scene.add(fill);

  const bounds = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
    new THREE.LineBasicMaterial({ color: 0x484854, transparent: true, opacity: 0.85 }),
  );
  const fading = createFadingBlockGrid({ radius: 5, pixelSubdivisions: true });
  const grid = fading.mesh;
  grid.position.y = -0.5005;
  ctx.floorGrid = grid;
  const axes = new THREE.AxesHelper(0.55);
  axes.position.set(-0.5, -0.5, -0.5);
  const frontArrow = new THREE.ArrowHelper(
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, -0.5, 0.52),
    0.35,
    0xe8a321,
    0.11,
    0.07,
  );
  bounds.name = 'cell-bounds';
  ctx.boundsGroup.add(bounds, grid, axes, frontArrow);
  ctx.originHelpers = [axes, frontArrow];
  ctx.scene.add(ctx.boundsGroup);

  ctx.pivotMarker = new THREE.Mesh(
    new THREE.SphereGeometry(0.022, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0x30e0ff, depthTest: false, transparent: true, opacity: 0.92 }),
  );
  ctx.pivotMarker.renderOrder = 20;
  ctx.scene.add(ctx.pivotMarker);

  ctx.transformProxy.rotation.order = 'ZYX';
  ctx.scene.add(ctx.meshGroup);
  ctx.scene.add(ctx.transformProxy);

  ctx.axisGuideGroup = new THREE.Group();
  ctx.axisGuideGroup.visible = false;
  ctx.scene.add(ctx.axisGuideGroup);

  ctx.orbit = new OrbitControls(ctx.camera, ctx.renderer.domElement);
  ctx.orbit.enableDamping = false;
  ctx.orbit.autoRotateSpeed = 2.2;
  rt.onOrbitChange = () => requestStudioRender(ctx);
  ctx.orbit.addEventListener('change', rt.onOrbitChange);

  ctx.transform = new TransformControls(ctx.camera, ctx.renderer.domElement);
  ctx.transform.setSize(0.75);
  rt.onTransformChange = () => requestStudioRender(ctx);
  ctx.transform.addEventListener('change', rt.onTransformChange);
  ctx.scene.add(ctx.transform.getHelper());

  allocateGpuTextures(ctx);
  ctx.mat = new THREE.MeshStandardMaterial({
    map: ctx.texOn,
    emissiveMap: ctx.texEm,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 1.0,
    roughness: 0.78,
    metalness: 0.14,
    transparent: false,
    alphaTest: 0.5,
  });

  const curGeo = new THREE.BufferGeometry();
  curGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3),
  );
  ctx.cursor3dMesh = new THREE.LineLoop(
    curGeo,
    new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.95 }),
  );
  ctx.cursor3dMesh.renderOrder = 25;
  ctx.cursor3dMesh.visible = false;
  ctx.scene.add(ctx.cursor3dMesh);

  if (typeof ResizeObserver !== 'undefined') {
    ctx.resizeObs = new ResizeObserver(() => resizeViewport(ctx));
    ctx.resizeObs.observe(wrap);
  }
  requestStudioRender(ctx);
}

export function refreshDoorGizmo(ctx: StudioContext): void {
  if (ctx.doorGizmo) {
    ctx.boundsGroup.remove(ctx.doorGizmo);
    ctx.doorGizmo.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      (m.material as THREE.Material | undefined)?.dispose?.();
    });
    ctx.doorGizmo = null;
  }
  ctx.doorVec = null;
  ctx.doorProgress = 0;
  ctx.doorTarget = 0;
  ctx.meshGroup.position.set(0, 0, 0);
  const meta = ctx.store.project.meta;
  const isDoor = !!meta.door || (meta.rawType ?? '').toLowerCase() === 'door' || meta.type === 'door';
  const btn = ctx.root.querySelector('#st-door-test') as HTMLElement | null;
  if (btn) btn.style.display = isDoor ? '' : 'none';
  if (!isDoor) {
    requestStudioRender(ctx);
    return;
  }
  const door = (meta.door ?? {}) as Record<string, unknown>;
  const vec = doorMoveVector(String(door.MoveDirection ?? 'Right'), meta.frontDirection);
  const cells = blockCellSize(meta);
  const dir = new THREE.Vector3(vec[0], vec[1], vec[2]).normalize();
  const travel = doorTravel(cells, vec);
  const g = new THREE.Group();
  const half = (Math.abs(vec[0]) * cells.x + Math.abs(vec[1]) * cells.y + Math.abs(vec[2]) * cells.z) / 2;
  g.add(new THREE.ArrowHelper(dir, new THREE.Vector3(0, 0, 0), half + travel * 0.6 + 0.3, 0xe8a321, 0.18, 0.12));
  const box = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(cells.x, cells.y, cells.z)),
    new THREE.LineDashedMaterial({ color: 0xe8a321, dashSize: 0.08, gapSize: 0.06 }),
  );
  box.computeLineDistances();
  box.position.copy(dir).multiplyScalar(travel);
  g.add(box);
  ctx.boundsGroup.add(g);
  ctx.doorGizmo = g;
  ctx.doorVec = dir;
  ctx.doorTravelBlocks = travel;
  ctx.doorSpeed = Math.max(0.1, Number(door.Speed ?? 1.5) || 1.5);
  requestStudioRender(ctx);
}

export function toggleDoorTest(ctx: StudioContext): void {
  if (!ctx.doorVec) return;
  ctx.doorTarget = ctx.doorTarget > 0.5 ? 0 : 1;
  const d = (ctx.store.project.meta.door ?? {}) as Record<string, unknown>;
  const snd = ctx.doorTarget === 1 ? d.OpenSound : d.CloseSound;
  if (typeof snd === 'string' && snd) void ctx.store.playSoundKey(snd);
  requestStudioRender(ctx);
}

export function updateDoorTest(ctx: StudioContext): void {
  const now = performance.now();
  const dt = Math.min(0.1, (now - (ctx.doorLast || now)) / 1000);
  ctx.doorLast = now;
  if (!ctx.doorVec) return;
  const step = (ctx.doorSpeed / ctx.doorTravelBlocks) * dt;
  if (ctx.doorProgress < ctx.doorTarget) ctx.doorProgress = Math.min(ctx.doorTarget, ctx.doorProgress + step);
  else if (ctx.doorProgress > ctx.doorTarget) ctx.doorProgress = Math.max(ctx.doorTarget, ctx.doorProgress - step);
  ctx.meshGroup.position.copy(ctx.doorVec).multiplyScalar(ctx.doorTravelBlocks * ctx.doorProgress);
}

export function rebuildSlotGpu(ctx: StudioContext): void {
  for (const g of ctx.slotGpu.values()) {
    g.on.dispose();
    g.off.dispose();
    g.em.dispose();
    g.mat.dispose();
  }
  ctx.slotGpu.clear();
  const proj = ctx.store.project;
  for (const slot of proj.textures ?? []) {
    if (slot === proj.texture) continue;
    const make = (buf: Uint8Array) => {
      const t = new THREE.DataTexture(buf, slot.width, slot.height, THREE.RGBAFormat);
      t.magFilter = THREE.NearestFilter;
      t.minFilter = THREE.NearestFilter;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.flipY = true;
      t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };
    const on = make(slot.on), off = make(slot.off), em = make(slot.em);
    const inactive = ctx.previewInactive && layerHasPixels(slot, 'off');
    const mat = new THREE.MeshStandardMaterial({
      map: inactive ? off : on,
      emissiveMap: inactive ? null : em,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: inactive ? 0 : 1,
      roughness: 0.78,
      metalness: 0.14,
      alphaTest: 0.5,
    });
    ctx.slotGpu.set(slot.id, { mat, on, off, em });
  }
}

export function syncMaterialPreview(ctx: StudioContext): void {
  const proj = ctx.store.project;
  const inactive = ctx.previewInactive && layerHasPixels(proj.texture, 'off');
  const activeBuf = inactive ? proj.texture.off : proj.texture.on;
  const semi = hasTranslucentAlpha(activeBuf);
  ctx.mat.map = inactive ? ctx.texOff : ctx.texOn;
  ctx.mat.emissiveMap = inactive ? null : ctx.texEm;
  ctx.mat.emissiveIntensity = inactive ? 0 : 1.0;
  ctx.mat.transparent = semi;
  ctx.mat.alphaTest = semi ? 0.02 : 0.5;
  ctx.mat.needsUpdate = true;
  for (const slot of proj.textures ?? []) {
    const g = ctx.slotGpu.get(slot.id);
    if (!g) continue;
    const off = ctx.previewInactive && layerHasPixels(slot, 'off');
    g.mat.map = off ? g.off : g.on;
    g.mat.emissiveMap = off ? null : g.em;
    g.mat.emissiveIntensity = off ? 0 : 1;
    g.mat.needsUpdate = true;
  }
  requestStudioRender(ctx);
}

export function allocateGpuTextures(ctx: StudioContext): void {
  const { width, height, on, off, em } = ctx.store.project.texture;
  ctx.texOn?.dispose();
  ctx.texOff?.dispose();
  ctx.texEm?.dispose();
  const make = (buf: Uint8Array) => {
    const t = new THREE.DataTexture(buf, width, height, THREE.RGBAFormat);
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.flipY = true;
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  ctx.texOn = make(on);
  ctx.texOff = make(off);
  ctx.texEm = make(em);
  for (const t of [ctx.texOn, ctx.texOff, ctx.texEm]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  rebuildSlotGpu(ctx);
  if (ctx.mat) syncMaterialPreview(ctx);
  requestStudioRender(ctx);
}

export function syncGpuTextures(ctx: StudioContext): void {
  const proj = ctx.store.project;
  const p = proj.texture;
  if (ctx.texOn.image.width !== p.width || ctx.texOn.image.height !== p.height) {
    allocateGpuTextures(ctx);
    return;
  }
  (ctx.texOn.image as { data: Uint8Array }).data = p.on;
  (ctx.texOff.image as { data: Uint8Array }).data = p.off;
  (ctx.texEm.image as { data: Uint8Array }).data = p.em;
  ctx.texOn.needsUpdate = true;
  ctx.texOff.needsUpdate = true;
  ctx.texEm.needsUpdate = true;
  for (const slot of proj.textures ?? []) {
    if (slot === p) continue;
    const g = ctx.slotGpu.get(slot.id);
    if (!g || g.on.image.width !== slot.width || g.on.image.height !== slot.height) {
      allocateGpuTextures(ctx);
      return;
    }
    (g.on.image as { data: Uint8Array }).data = slot.on;
    (g.off.image as { data: Uint8Array }).data = slot.off;
    (g.em.image as { data: Uint8Array }).data = slot.em;
    g.on.needsUpdate = true;
    g.off.needsUpdate = true;
    g.em.needsUpdate = true;
  }
  syncMaterialPreview(ctx);
  requestStudioRender(ctx);
}

export function meshMaterials(
  ctx: StudioContext,
  geo: THREE.BufferGeometry,
  triTextureIds: string[],
): THREE.Material | THREE.Material[] {
  const proj = ctx.store.project;
  const slots = proj.textures;
  if (!slots || slots.length < 2) return ctx.mat;
  const mats = slots.map((s) => (s === proj.texture ? ctx.mat : ctx.slotGpu.get(s.id)?.mat ?? ctx.mat));
  const indexOf = new Map(slots.map((s, i) => [s.id, i]));
  let start = 0;
  for (let t = 1; t <= triTextureIds.length; t++) {
    if (t === triTextureIds.length || triTextureIds[t] !== triTextureIds[start]) {
      geo.addGroup(start * 3, (t - start) * 3, indexOf.get(triTextureIds[start]!) ?? 0);
      start = t;
    }
  }
  return mats;
}

export function resizeViewport(ctx: StudioContext): void {
  const wrap = q<HTMLElement>(ctx, '#st-vp-wrap');
  if (!wrap || !ctx.renderer) return;
  const w = Math.max(100, wrap.clientWidth);
  const h = Math.max(100, wrap.clientHeight);
  ctx.camera.aspect = w / h;
  // Narrow viewports widen the view instead of cropping the model at the sides.
  ctx.camera.fov = containFov(w / h);
  ctx.camera.updateProjectionMatrix();
  ctx.renderer.setSize(w, h);
  requestStudioRender(ctx);
}

export function rebuildMeshOnly(ctx: StudioContext): void {
  if (ctx.mainMesh) {
    ctx.meshGroup.remove(ctx.mainMesh);
    ctx.mainMesh.geometry.dispose();
    ctx.mainMesh = null;
  }
  if (ctx.modelWire) {
    ctx.meshGroup.remove(ctx.modelWire);
    ctx.modelWire.geometry.dispose();
    (ctx.modelWire.material as THREE.Material).dispose();
    ctx.modelWire = null;
  }
  if (ctx.selWire) {
    ctx.meshGroup.remove(ctx.selWire);
    ctx.selWire.geometry.dispose();
    (ctx.selWire.material as THREE.Material).dispose();
    ctx.selWire = null;
  }

  const proj = ctx.store.project;
  const compiled = compileProjectMeshData(proj);
  ctx.triElementIds = compiled.triElementIds;
  ctx.triTextureIds = compiled.triTextureIds;
  ctx.triFaceNames = compiled.triFaceNames;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(compiled.positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(compiled.normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(compiled.uvs, 2));
  ctx.mainMesh = new THREE.Mesh(geo, meshMaterials(ctx, geo, compiled.triTextureIds));
  ctx.meshGroup.add(ctx.mainMesh);
  syncPaintGrid(ctx);

  if (ctx.showMeshWire) {
    ctx.modelWire = new THREE.LineSegments(
      new THREE.WireframeGeometry(geo),
      new THREE.LineBasicMaterial({ color: 0x59c2ff, transparent: true, opacity: 0.35 }),
    );
    ctx.meshGroup.add(ctx.modelWire);
  }

  const sel = selectedElement(ctx);
  if (sel && sel.visible !== false) {
    const subData = compileProjectMeshData({ ...proj, elements: [sel] });
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.Float32BufferAttribute(subData.positions, 3));
    ctx.selWire = new THREE.LineSegments(
      new THREE.EdgesGeometry(sGeo, 14),
      new THREE.LineBasicMaterial({ color: 0xe8a321 }),
    );
    sGeo.dispose();
    ctx.meshGroup.add(ctx.selWire);
  }
  syncSelectedFaceOverlay(ctx);
  // The mesh was rebuilt: draw the texture-side hover outline again on the new triangles (an emptied key forces it).
  const hoverKey = ctx.hoverFaceKey;
  const sep = hoverKey.lastIndexOf(':');
  if (sep > 0) {
    ctx.hoverFaceKey = '';
    syncHoverFaceOverlay(ctx, { elementId: hoverKey.slice(0, sep), face: hoverKey.slice(sep + 1) });
  }
  requestStudioRender(ctx);
}

/**
 * Linked highlight: fills the selected face of the selected part with the accent colour in Edit mode, the same face
 * the texture editor outlines. Cheap (a few triangles), so it is rebuilt whenever the selection or mode changes.
 */
export function syncSelectedFaceOverlay(ctx: StudioContext): void {
  if (ctx.selFaceMesh) {
    ctx.meshGroup.remove(ctx.selFaceMesh);
    ctx.selFaceMesh.geometry.dispose();
    (ctx.selFaceMesh.material as THREE.Material).dispose();
    ctx.selFaceMesh = null;
    requestStudioRender(ctx);
  }
  const sel = selectedElement(ctx);
  const geo = ctx.mainMesh?.geometry;
  if (!sel || sel.visible === false || !ctx.selectedFace || ctx.editMode !== 'edit' || !geo) return;
  const pos = geo.getAttribute('position');
  if (!pos) return;
  const out: number[] = [];
  const tris = ctx.triElementIds.length;
  for (let t = 0; t < tris; t++) {
    if (ctx.triElementIds[t] !== sel.id || ctx.triFaceNames[t] !== ctx.selectedFace) continue;
    for (let k = 0; k < 3; k++) out.push(pos.getX(t * 3 + k), pos.getY(t * 3 + k), pos.getZ(t * 3 + k));
  }
  if (!out.length) return;
  const fGeo = new THREE.BufferGeometry();
  fGeo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  ctx.selFaceMesh = new THREE.Mesh(
    fGeo,
    new THREE.MeshBasicMaterial({
      color: 0xd9822b, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }),
  );
  ctx.selFaceMesh.renderOrder = 5;
  ctx.meshGroup.add(ctx.selFaceMesh);
  requestStudioRender(ctx);
}

export function syncTransformGizmo(ctx: StudioContext): void {
  const sel = selectedElement(ctx);
  ctx.pivotMarker.visible = !!sel;
  if (!sel) {
    ctx.transform.detach();
    requestStudioRender(ctx);
    return;
  }
  ctx.pivotMarker.position.set(sel.pivot[0], sel.pivot[1], sel.pivot[2]);
  if (ctx.vpTool === 'paint3d' || sel.locked) {
    ctx.transform.detach();
    requestStudioRender(ctx);
    return;
  }

  const d2r = Math.PI / 180;
  const attachAt = ctx.vpTool === 'rotate' || ctx.vpTool === 'pivot'
    ? sel.pivot
    : getElementWorldCenter(sel);
  ctx.transformProxy.position.set(attachAt[0], attachAt[1], attachAt[2]);
  ctx.transformProxy.rotation.set(sel.rotation[0] * d2r, sel.rotation[1] * d2r, sel.rotation[2] * d2r);
  ctx.transformProxy.scale.set(1, 1, 1);

  const mode = ctx.vpTool === 'pivot' ? 'translate' : ctx.vpTool;
  ctx.transform.setMode(mode);
  ctx.transform.setSpace(ctx.vpTool === 'scale' ? 'local' : ctx.gizmoSpace);
  ctx.transform.attach(ctx.transformProxy);
  requestStudioRender(ctx);
}

export function raycastMain(ctx: StudioContext, e: PointerEvent): THREE.Intersection | null {
  if (!ctx.mainMesh) return null;
  const rect = ctx.renderer.domElement.getBoundingClientRect();
  SCRATCH_NDC.set(
    ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
    -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
  );
  ctx.raycaster.setFromCamera(SCRATCH_NDC, ctx.camera);
  return ctx.raycaster.intersectObject(ctx.mainMesh, false)[0] ?? null;
}

/** The floor is the bottom face of the block cell (y = -0.5), where the grid is drawn. */
const FLOOR_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.5);
const SCRATCH_FLOOR = new THREE.Vector3();

/** Where the pointer ray meets the floor plane, or null when it points away from it. */
export function raycastFloor(ctx: StudioContext, e: PointerEvent): THREE.Vector3 | null {
  const rect = ctx.renderer.domElement.getBoundingClientRect();
  SCRATCH_NDC.set(
    ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
    -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
  );
  ctx.raycaster.setFromCamera(SCRATCH_NDC, ctx.camera);
  return ctx.raycaster.ray.intersectPlane(FLOOR_PLANE, SCRATCH_FLOOR);
}

/**
 * Linked highlight, texture side: a dashed outline on the model around the face under the pointer on the texture
 * (`target` null hides it). Rebuilt only when that face changes.
 */
export function syncHoverFaceOverlay(ctx: StudioContext, target: { elementId: string; face: string } | null): void {
  const key = target ? `${target.elementId}:${target.face}` : '';
  if (key === ctx.hoverFaceKey && (!key || ctx.hoverFaceLines)) return;
  ctx.hoverFaceKey = key;
  if (ctx.hoverFaceLines) {
    ctx.meshGroup.remove(ctx.hoverFaceLines);
    ctx.hoverFaceLines.geometry.dispose();
    (ctx.hoverFaceLines.material as THREE.Material).dispose();
    ctx.hoverFaceLines = null;
    requestStudioRender(ctx);
  }
  const pos = ctx.mainMesh?.geometry.getAttribute('position');
  if (!target || !pos) return;
  const out: number[] = [];
  for (let t = 0; t < ctx.triElementIds.length; t++) {
    if (ctx.triElementIds[t] !== target.elementId || ctx.triFaceNames[t] !== target.face) continue;
    for (let k = 0; k < 3; k++) out.push(pos.getX(t * 3 + k), pos.getY(t * 3 + k), pos.getZ(t * 3 + k));
  }
  if (!out.length) return;
  const tris = new THREE.BufferGeometry();
  tris.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  // Only the face's outer edges, not the diagonals between its triangles.
  const edges = new THREE.EdgesGeometry(tris, 1);
  tris.dispose();
  ctx.hoverFaceLines = new THREE.LineSegments(
    edges,
    new THREE.LineDashedMaterial({ color: 0xffb35c, dashSize: 0.04, gapSize: 0.03, depthTest: false, transparent: true }),
  );
  ctx.hoverFaceLines.computeLineDistances();
  ctx.hoverFaceLines.renderOrder = 26;
  ctx.meshGroup.add(ctx.hoverFaceLines);
  requestStudioRender(ctx);
}

const SCRATCH_DU = new THREE.Vector3();
const SCRATCH_DV = new THREE.Vector3();

/**
 * Snaps the brush outline to the texels the brush will paint: centred on the brush's square of texels around (px, py)
 * and lined up with the texture's axes on this triangle, so painting on the model goes pixel by pixel.
 * `normal` is the hit normal in world space. Returns false when the triangle's UVs cannot place it.
 */
export function placeTexelCursor(
  ctx: Pick<StudioContext, 'mainMesh' | 'brushSize'>, mesh: THREE.Object3D, hit: THREE.Intersection,
  w: number, h: number, px: number, py: number, normal: THREE.Vector3,
): boolean {
  const main = ctx.mainMesh;
  if (!main || hit.faceIndex == null || !hit.uv) return false;
  const pos = main.geometry.getAttribute('position');
  const uv = main.geometry.getAttribute('uv');
  const i0 = hit.faceIndex * 3;
  if (!pos || !uv || i0 + 2 >= pos.count) return false;
  SCRATCH_P0.fromBufferAttribute(pos, i0).applyMatrix4(main.matrixWorld);
  SCRATCH_P1.fromBufferAttribute(pos, i0 + 1).applyMatrix4(main.matrixWorld).sub(SCRATCH_P0);
  SCRATCH_P2.fromBufferAttribute(pos, i0 + 2).applyMatrix4(main.matrixWorld).sub(SCRATCH_P0);
  // Texel coordinates (u right, v up) of the triangle's corners.
  const u0 = uv.getX(i0) * w, v0 = uv.getY(i0) * h;
  const du1 = uv.getX(i0 + 1) * w - u0, dv1 = uv.getY(i0 + 1) * h - v0;
  const du2 = uv.getX(i0 + 2) * w - u0, dv2 = uv.getY(i0 + 2) * h - v0;
  const det = du1 * dv2 - du2 * dv1;
  if (Math.abs(det) < 1e-6) return false;
  // World step of one texel along u and along v.
  SCRATCH_DU.copy(SCRATCH_P1).multiplyScalar(dv2).addScaledVector(SCRATCH_P2, -dv1).divideScalar(det);
  SCRATCH_DV.copy(SCRATCH_P2).multiplyScalar(du1).addScaledVector(SCRATCH_P1, -du2).divideScalar(det);
  const lu = SCRATCH_DU.length(), lv = SCRATCH_DV.length();
  if (!(lu > 1e-7) || !(lv > 1e-7)) return false;
  // The brush paints texels px + minOff .. px + minOff + size - 1 (stampBrushDab); aim at the middle of that square,
  // in the same repeat of the texture as the hit.
  const size = Math.max(1, Math.round(ctx.brushSize));
  const minOff = -Math.floor((size - 1) / 2);
  const tu = Math.floor(hit.uv.x) * w + px + minOff + size / 2;
  const tv = Math.floor(hit.uv.y) * h + h - (py + minOff + size / 2);
  mesh.position.copy(SCRATCH_P0)
    .addScaledVector(SCRATCH_DU, tu - u0)
    .addScaledVector(SCRATCH_DV, tv - v0)
    .addScaledVector(normal, 0.0025);
  SCRATCH_TANGENT.copy(SCRATCH_DU).normalize();
  SCRATCH_BITANGENT.crossVectors(normal, SCRATCH_TANGENT).normalize();
  SCRATCH_BASIS.makeBasis(SCRATCH_TANGENT, SCRATCH_BITANGENT, normal);
  mesh.quaternion.setFromRotationMatrix(SCRATCH_BASIS);
  mesh.scale.set(lu * size, lv * size, 1);
  return true;
}

/**
 * Tracks the texel, face and part under the pointer on the model (`ctx.hover3dTexel`). With `showCursor` (the Paint 3D
 * tool) it also places the brush outline there; otherwise the hover only feeds the mode line and the linked highlight.
 */
export function update3dHoverCursor(ctx: StudioContext, hit: THREE.Intersection | null, showCursor = true): void {
  const mesh = ctx.cursor3dMesh;
  if (!mesh || !hit || !hit.uv || hit.faceIndex == null || !ctx.mainMesh) {
    if (mesh && mesh.visible) {
      mesh.visible = false;
      requestStudioRender(ctx);
    }
    // The texture editor redraws its side of the linked highlight from the hover state (studio-panel.ts).
    if (ctx.hover3dTexel) ctx.hover3dTexel = null;
    return;
  }
  const proj = ctx.store.project;
  const slotId = ctx.triTextureIds[hit.faceIndex] ?? activeTextureSlotId(proj);
  const slot = findTextureSlot(proj, slotId);
  const u = hit.uv.x - Math.floor(hit.uv.x);
  const v = hit.uv.y - Math.floor(hit.uv.y);
  const px = Math.min(slot.width - 1, Math.max(0, Math.floor(u * slot.width)));
  const py = Math.min(slot.height - 1, Math.max(0, Math.floor((1 - v) * slot.height)));

  if (!showCursor) {
    if (mesh.visible) {
      mesh.visible = false;
      requestStudioRender(ctx);
    }
  } else {
    if (hit.face?.normal) SCRATCH_NORMAL.copy(hit.face.normal);
    else SCRATCH_NORMAL.set(0, 1, 0);
    SCRATCH_NORMAL.applyMatrix3(SCRATCH_NORMAL_MAT.getNormalMatrix(ctx.mainMesh.matrixWorld)).normalize();
    if (!placeTexelCursor(ctx, mesh, hit, slot.width, slot.height, px, py, SCRATCH_NORMAL)) {
      // No usable UVs on this triangle: a square at the hit point, sized from the texture.
      if (Math.abs(SCRATCH_NORMAL.y) < 0.9) SCRATCH_UP.set(0, 1, 0);
      else SCRATCH_UP.set(1, 0, 0);
      SCRATCH_TANGENT.crossVectors(SCRATCH_UP, SCRATCH_NORMAL).normalize();
      SCRATCH_BITANGENT.crossVectors(SCRATCH_NORMAL, SCRATCH_TANGENT).normalize();
      SCRATCH_BASIS.makeBasis(SCRATCH_TANGENT, SCRATCH_BITANGENT, SCRATCH_NORMAL);
      mesh.quaternion.setFromRotationMatrix(SCRATCH_BASIS);
      mesh.position.copy(hit.point).addScaledVector(SCRATCH_NORMAL, 0.0025);
      const sz = Math.max(0.004, ctx.brushSize / Math.max(16, slot.width));
      mesh.scale.set(sz, sz, 1);
    }
    mesh.visible = true;
    requestStudioRender(ctx);
  }

  const face = ctx.triFaceNames[hit.faceIndex] ?? '';
  const elementId = ctx.triElementIds[hit.faceIndex] ?? '';
  const prev = ctx.hover3dTexel;
  if (!prev || prev.slotId !== slotId || prev.px !== px || prev.py !== py || prev.face !== face || prev.elementId !== elementId) {
    ctx.hover3dTexel = { slotId, px, py, face, elementId };
  }
}

export function disposeThreeViewport(ctx: StudioContext): void {
  const rt = VIEWPORT_RUNTIME.get(ctx);
  if (rt) {
    rt.unsubInlineProgress?.();
    rt.unsubInlineProgress = null;
    if (rt.onOrbitChange && ctx.orbit) {
      ctx.orbit.removeEventListener('change', rt.onOrbitChange);
      rt.onOrbitChange = null;
    }
    if (ctx.transform) {
      if (rt.onTransformChange) {
        ctx.transform.removeEventListener('change', rt.onTransformChange);
        rt.onTransformChange = null;
      }
      if (rt.onTransformDragChanged) {
        ctx.transform.removeEventListener('dragging-changed', rt.onTransformDragChanged as never);
        rt.onTransformDragChanged = null;
      }
      if (rt.onTransformObjectChange) {
        ctx.transform.removeEventListener('objectChange', rt.onTransformObjectChange);
        rt.onTransformObjectChange = null;
      }
    }
  }
  // The colour picker belongs to the Palette window, which frees it itself.
  for (const gpu of ctx.slotGpu.values()) {
    gpu.on.dispose();
    gpu.off.dispose();
    gpu.em.dispose();
    gpu.mat.dispose();
  }
  ctx.slotGpu.clear();
  ctx.texOn?.dispose();
  ctx.texOff?.dispose();
  ctx.texEm?.dispose();
  ctx.mat?.dispose();
  ctx.orbit?.dispose();
  ctx.transform?.dispose();
  ctx.scene.traverse((obj) => {
    if ('dispose' in obj && typeof (obj as { dispose?: unknown }).dispose === 'function' && obj !== (ctx.scene as unknown)) {
      (obj as unknown as { dispose: () => void }).dispose();
      return;
    }
    if (
      obj instanceof THREE.Mesh ||
      obj instanceof THREE.LineSegments ||
      obj instanceof THREE.Line ||
      obj instanceof THREE.LineLoop
    ) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) m?.dispose();
    }
  });
  ctx.scene.clear();
  if (ctx.renderer) {
    ctx.renderer.domElement?.remove?.();
    ctx.renderer.dispose();
    ctx.renderer.forceContextLoss?.();
  }
}
