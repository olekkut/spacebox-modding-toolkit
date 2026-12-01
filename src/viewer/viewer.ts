// Three.js voxel viewer: one instanced mesh per block type, textured with the user's own Spacebox textures.
// Multi-block blocks (2x2x2 thrusters, doors, ...) are drawn as one box over their whole footprint.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { aeroKindOf, shapeMesh } from '../core/aeroshapes';
import { makeGlassTranslucent } from '../core/block-shapes';
import { cellIndex, decodeOrient, type Vec3, type VoxelGrid } from '../core/grid';
import { DIR_VECTORS, footprint, orientationMatrix } from '../core/orientation';
import { graphicsAntialias, trackRenderer } from '../ui/components/graphics-prefs';

export interface BlockLook {
  color: [number, number, number] | null;
  /** Blob URLs of the block's textures. `all` is used for any face without its own texture. */
  faces: { all?: string; up?: string; down?: string; forward?: string };
  transparent: boolean;
  size: Vec3;
  /** Block model name (for example "aero_slope"); blocks without a known mesh are drawn as unit cubes. */
  model?: string;
}

export interface SetGridOptions {
  /** Only show these cell indexes (isolate mode). */
  visible?: Set<number> | null;
  /** Move the camera to frame the model. */
  refit?: boolean;
}

/** A face under the cursor: the cell that was hit and the outward normal of the face. */
export interface Hit { cell: Vec3; normal: Vec3 }
export type Tool = 'remap' | 'place' | 'erase';
export type ViewName = 'front' | 'top' | 'side' | 'iso';
export interface GhostSpec { min: Vec3; size: Vec3; direction: number; valid: boolean; rotation?: number; model?: string }

export class Viewer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(50, 1, 0.1, 5000);
  private controls: OrbitControls;
  private root = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private overlay: THREE.InstancedMesh | null = null;
  private cropBox: THREE.LineSegments | null = null;
  private ghost = new THREE.Group();
  private unitBox = new THREE.BoxGeometry(1, 1, 1);
  private shapeGeos = new Map<string, THREE.BufferGeometry>();
  private textures = new Map<string, THREE.Texture>();
  private grid: VoxelGrid | null = null;
  private resizeObs: ResizeObserver | null = null;
  private frame = 0;
  private spin = 0;
  private active = true;
  private autoRotating = false;
  private disposed = false;
  private downAt: [number, number] | null = null;
  private hoverQueued = false;
  private hoverFrame = 0;
  private lastPointer: PointerEvent | null = null;
  private center = new THREE.Vector3();
  private radius = 10;

  // Reusable scratch math objects to eliminate per-block & per-hover heap allocations
  private readonly scratchM4 = new THREE.Matrix4();
  private readonly scratchRot = new THREE.Matrix4();
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchScl = new THREE.Vector3();
  private readonly scratchBasisX = new THREE.Vector3();
  private readonly scratchBasisY = new THREE.Vector3();
  private readonly scratchBasisZ = new THREE.Vector3();
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchRaycaster = new THREE.Raycaster();
  private readonly scratchNdc = new THREE.Vector2();
  private readonly scratchNormal = new THREE.Vector3();
  private readonly scratchInstMatrix = new THREE.Matrix4();

  tool: Tool = 'remap';
  /** Click in the view. `null` means empty space. */
  onPick: (hit: Hit | null) => void = () => {};
  /** Pointer moved over the model while the Place or Erase tool is active. */
  onHover: (hit: Hit | null) => void = () => {};

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: graphicsAntialias(), preserveDrawingBuffer: true });
    trackRenderer(this.renderer);
    container.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x0b0e14);
    this.scene.add(this.root, this.ghost);
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(0.6, 1, 0.4);
    this.scene.add(sun);
    const back = new THREE.DirectionalLight(0x8899bb, 0.8);
    back.position.set(-0.7, -0.3, -0.6);
    this.scene.add(back);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.autoRotateSpeed = 2;
    this.controls.addEventListener('change', () => this.requestRender());

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => { this.downAt = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', (e) => {
      if (!this.downAt) return;
      const moved = Math.hypot(e.clientX - this.downAt[0], e.clientY - this.downAt[1]);
      this.downAt = null;
      if (moved < 5 && e.button === 0) this.onPick(this.hitAt(e));
    });
    el.addEventListener('pointermove', (e) => {
      if (this.disposed || !this.active || this.tool === 'remap' || e.buttons !== 0) return;
      this.lastPointer = e;
      if (this.hoverQueued) return;
      this.hoverQueued = true;
      this.hoverFrame = requestAnimationFrame(() => {
        this.hoverFrame = 0;
        this.hoverQueued = false;
        if (this.disposed || !this.active || !this.lastPointer) return;
        this.onHover(this.hitAt(this.lastPointer));
      });
    });
    el.addEventListener('pointerleave', () => { if (this.tool !== 'remap') this.onHover(null); });
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObs = new ResizeObserver(() => this.resize());
      this.resizeObs.observe(container);
    }
    this.resize();
  }

  private resize() {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  requestRender() {
    if (this.frame || this.disposed) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (!this.disposed) this.renderer.render(this.scene, this.camera);
    });
  }

  // ---------- materials ----------
  private texture(url: string): THREE.Texture {
    let t = this.textures.get(url);
    if (!t) {
      t = new THREE.TextureLoader().load(url, () => this.requestRender());
      t.magFilter = THREE.NearestFilter;
      t.minFilter = THREE.NearestFilter;
      t.colorSpace = THREE.SRGBColorSpace;
      this.textures.set(url, t);
    }
    return t;
  }

  /** Glass texture: the interior pane of an opaque window image becomes translucent, the metal border stays solid. */
  private glassTexture(url: string): THREE.Texture {
    const key = `${url}#glass`;
    let t = this.textures.get(key);
    if (!t) {
      t = new THREE.Texture();
      t.magFilter = THREE.NearestFilter;
      t.minFilter = THREE.NearestFilter;
      t.colorSpace = THREE.SRGBColorSpace;
      this.textures.set(key, t);
      const tex = t;
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height);
        d.data.set(makeGlassTranslucent(new Uint8Array(d.data.buffer.slice(0)), c.width, c.height));
        ctx.putImageData(d, 0, 0);
        tex.image = c;
        tex.needsUpdate = true;
        this.requestRender();
      };
      img.src = url;
    }
    return t;
  }

  private single(look: BlockLook | undefined, url: string | undefined): THREE.MeshLambertMaterial {
    const c = look?.color ?? [200, 0, 200];
    const glass = look?.transparent === true;
    const params: THREE.MeshLambertMaterialParameters = url
      ? { map: glass ? this.glassTexture(url) : this.texture(url) }
      : { color: new THREE.Color(c[0] / 255, c[1] / 255, c[2] / 255) };
    // Windows and barriers: light passes through the pane, the frame stays opaque.
    if (glass) { params.transparent = true; params.opacity = 1; params.alphaTest = 0.05; params.depthWrite = false; }
    return new THREE.MeshLambertMaterial(params);
  }

  /** One material, or six when the block has its own top, bottom or front texture (+X, -X, +Y, -Y, +Z, -Z). */
  private material(look: BlockLook | undefined): THREE.Material | THREE.Material[] {
    const f = look?.faces;
    if (!f || (!f.up && !f.down && !f.forward)) return this.single(look, f?.all);
    const side = f.all;
    return [this.single(look, side), this.single(look, side), this.single(look, f.up ?? side), this.single(look, f.down ?? side),
      this.single(look, f.forward ?? side), this.single(look, side)];
  }

  /** Registers a custom procedural or studio block geometry for rendering in place and instanced preview. */
  registerModel(modelName: string, buffers: { positions: number[]; normals: number[]; uvs: number[] }) {
    const old = this.shapeGeos.get(modelName);
    if (old) old.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(buffers.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(buffers.normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(buffers.uvs, 2));
    this.shapeGeos.set(modelName, g);
  }

  /** Cached mesh for a block model (centred on [-0.5, 0.5]^3 like the unit cube), or the unit cube when it has none. */
  private geometryFor(model?: string): THREE.BufferGeometry {
    if (model && this.shapeGeos.has(model)) return this.shapeGeos.get(model)!;
    const kind = aeroKindOf(model);
    if (!kind) return this.unitBox;
    let g = this.shapeGeos.get(kind);
    if (!g) {
      const m = shapeMesh(kind);
      g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(m.positions, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(m.normals, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uvs, 2));
      this.shapeGeos.set(kind, g);
    }
    return g;
  }

  private disposeMaterial(m: THREE.Material | THREE.Material[]) {
    for (const x of Array.isArray(m) ? m : [m]) x.dispose();
  }

  private pruneBlobTextures(looks: Map<string, BlockLook>) {
    const activeBlobUrls = new Set<string>();
    for (const look of looks.values()) {
      const f = look.faces;
      for (const u of [f.all, f.up, f.down, f.forward]) {
        if (u && u.startsWith('blob:')) activeBlobUrls.add(u);
      }
    }
    for (const [key, tex] of [...this.textures.entries()]) {
      if (!key.startsWith('blob:')) continue;
      const baseUrl = key.endsWith('#glass') ? key.slice(0, -6) : key;
      if (!activeBlobUrls.has(baseUrl)) {
        tex.dispose();
        this.textures.delete(key);
      }
    }
  }

  private disposeGhostChild(obj: THREE.Object3D) {
    if ('dispose' in obj && typeof (obj as { dispose?: unknown }).dispose === 'function') {
      (obj as unknown as { dispose: () => void }).dispose();
      return;
    }
    obj.traverse((node) => {
      if (node instanceof THREE.Mesh || node instanceof THREE.LineSegments || node instanceof THREE.Line) {
        if (!node.userData.shared) node.geometry?.dispose();
        if (node.material) this.disposeMaterial(node.material);
      }
    });
  }

  // ---------- model ----------
  setGrid(grid: VoxelGrid, looks: Map<string, BlockLook>, opts: SetGridOptions = {}) {
    this.grid = grid;
    for (const m of this.meshes) { this.root.remove(m); this.disposeMaterial(m.material); }
    this.meshes = [];
    this.pruneBlobTextures(looks);
    const [sx, sy, sz] = grid.size;
    const lists = new Map<number, number[]>();
    for (let i = 0; i < grid.data.length; i++) {
      const p = grid.data[i]!;
      if (p === 0 || (opts.visible && !opts.visible.has(i))) continue;
      const size = looks.get(grid.palette[p]!)?.size;
      if (size && size[0] * size[1] * size[2] > 1 && grid.offsets.has(i)) continue; // drawn with its anchor
      let l = lists.get(p);
      if (!l) { l = []; lists.set(p, l); }
      l.push(i);
    }
    const m4 = this.scratchM4;
    const rot = this.scratchRot;
    const pos = this.scratchPos;
    const scl = this.scratchScl;
    const bx = this.scratchBasisX;
    const by = this.scratchBasisY;
    const bz = this.scratchBasisZ;
    const quat = this.scratchQuat;
    for (const [p, cells] of lists) {
      const look = looks.get(grid.palette[p]!);
      const size = look?.size ?? [1, 1, 1];
      const isMultiCell = size[0] * size[1] * size[2] > 1;
      const mesh = new THREE.InstancedMesh(this.geometryFor(look?.model), this.material(look), cells.length);
      for (let n = 0; n < cells.length; n++) {
        const ci = cells[n]!;
        const x = ci % sx;
        const z = Math.floor(ci / sx) % sz;
        const y = Math.floor(ci / (sx * sz));
        const wx = grid.min[0] + x;
        const wy = grid.min[1] + y;
        const wz = grid.min[2] + z;
        const rawOrient = grid.orient[ci]!;
        const o = rawOrient ? decodeOrient(rawOrient) : null;
        if (isMultiCell) {
          const od = o ?? { direction: 5, rotation: 0 };
          let loX = Infinity, loY = Infinity, loZ = Infinity;
          let hiX = -Infinity, hiY = -Infinity, hiZ = -Infinity;
          for (const c of footprint([wx, wy, wz], size, od.direction, od.rotation)) {
            if (c.pos[0] < loX) loX = c.pos[0];
            if (c.pos[0] > hiX) hiX = c.pos[0];
            if (c.pos[1] < loY) loY = c.pos[1];
            if (c.pos[1] > hiY) hiY = c.pos[1];
            if (c.pos[2] < loZ) loZ = c.pos[2];
            if (c.pos[2] > hiZ) hiZ = c.pos[2];
          }
          pos.set((loX + hiX + 1) / 2, (loY + hiY + 1) / 2, (loZ + hiZ + 1) / 2);
          scl.set(size[0], size[1], size[2]);
        } else {
          pos.set(wx + 0.5, wy + 0.5, wz + 0.5);
          scl.set(1, 1, 1);
        }
        if (o) {
          const m = orientationMatrix(o.direction, o.rotation);
          bx.set(m[0][0], m[0][1], m[0][2]);
          by.set(m[1][0], m[1][1], m[1][2]);
          bz.set(m[2][0], m[2][1], m[2][2]);
          quat.setFromRotationMatrix(rot.makeBasis(bx, by, bz));
        } else {
          quat.identity();
        }
        m4.compose(pos, quat, scl);
        mesh.setMatrixAt(n, m4);
      }
      mesh.userData.cells = Int32Array.from(cells);
      mesh.instanceMatrix.needsUpdate = true;
      this.root.add(mesh);
      this.meshes.push(mesh);
    }
    this.center.set(grid.min[0] + sx / 2, grid.min[1] + sy / 2, grid.min[2] + sz / 2);
    this.radius = Math.max(1, Math.hypot(sx, sy, sz) / 2);
    if (opts.refit) this.fit();
    this.requestRender();
  }

  /** Draws a yellow wireframe around the given output cells (null clears it). */
  setHighlight(cells: Iterable<number> | null, color = 0xffd23f) {
    if (this.overlay) { this.root.remove(this.overlay); this.overlay.geometry.dispose(); (this.overlay.material as THREE.Material).dispose(); this.overlay = null; }
    if (cells && this.grid) {
      const list = [...cells];
      if (list.length) {
        const g = this.grid, [sx, sy, sz] = g.size;
        const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.06, 1.06, 1.06), new THREE.MeshBasicMaterial({ color, wireframe: true }), list.length);
        const m4 = new THREE.Matrix4();
        list.forEach((ci, n) => {
          const x = ci % sx, z = Math.floor(ci / sx) % sz, y = Math.floor(ci / (sx * sz));
          m4.setPosition(g.min[0] + x + 0.5, g.min[1] + y + 0.5, g.min[2] + z + 0.5);
          mesh.setMatrixAt(n, m4);
        });
        mesh.instanceMatrix.needsUpdate = true;
        this.root.add(mesh);
        this.overlay = mesh;
      }
    }
    this.requestRender();
  }

  /** Shows the crop window as a thin blue box (null hides it). */
  setCropBox(box: { min: Vec3; size: Vec3 } | null) {
    if (this.cropBox) { this.root.remove(this.cropBox); this.cropBox.geometry.dispose(); (this.cropBox.material as THREE.Material).dispose(); this.cropBox = null; }
    if (box) {
      const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(box.size[0], box.size[1], box.size[2]));
      const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x59c2ff, transparent: true, opacity: 0.75 }));
      lines.position.set(box.min[0] + box.size[0] / 2, box.min[1] + box.size[1] / 2, box.min[2] + box.size[2] / 2);
      this.root.add(lines);
      this.cropBox = lines;
    }
    this.requestRender();
  }

  /** Translucent preview of the block about to be placed, with an arrow along its direction. */
  setGhost(spec: GhostSpec | null) {
    for (const c of [...this.ghost.children]) {
      this.ghost.remove(c);
      this.disposeGhostChild(c);
    }
    if (spec) {
      const color = spec.valid ? 0x5ec27a : 0xe0686b;
      const center = new THREE.Vector3(spec.min[0] + spec.size[0] / 2, spec.min[1] + spec.size[1] / 2, spec.min[2] + spec.size[2] / 2);
      const box = new THREE.Mesh(new THREE.BoxGeometry(spec.size[0] * 1.01, spec.size[1] * 1.01, spec.size[2] * 1.01),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4, depthWrite: false }));
      box.position.copy(center);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry), new THREE.LineBasicMaterial({ color }));
      edges.position.copy(center);
      const d = DIR_VECTORS[spec.direction] ?? [0, 0, 1];
      const len = Math.max(...spec.size) / 2 + 1.6;
      const arrow = new THREE.ArrowHelper(new THREE.Vector3(d[0], d[1], d[2]), center, len, 0xffd23f, 0.7, 0.45);
      if (spec.model && (aeroKindOf(spec.model) || this.shapeGeos.has(spec.model)) && spec.size[0] * spec.size[1] * spec.size[2] === 1) {
        // Show the real mesh, turned the way the block will be placed.
        const mesh = new THREE.Mesh(this.geometryFor(spec.model), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false }));
        mesh.userData.shared = true;
        mesh.position.copy(center);
        const m = orientationMatrix(spec.direction, spec.rotation ?? 0);
        mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...m[0]), new THREE.Vector3(...m[1]), new THREE.Vector3(...m[2])));
        const wire = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 20), new THREE.LineBasicMaterial({ color }));
        wire.position.copy(center);
        wire.quaternion.copy(mesh.quaternion);
        this.ghost.add(mesh, wire, arrow);
      } else this.ghost.add(box, edges, arrow);
    }
    this.requestRender();
  }

  // ---------- camera ----------
  private distance(): number {
    const vfov = (this.camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    return (this.radius / Math.sin(Math.min(vfov, hfov) / 2)) * 1.05;
  }

  private place(dir: THREE.Vector3) {
    const dist = this.distance();
    this.camera.near = Math.max(0.1, dist / 200);
    this.camera.far = dist * 20;
    this.camera.position.copy(this.center).add(dir.clone().normalize().multiplyScalar(dist));
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(this.center);
    this.controls.update();
    this.requestRender();
  }

  fit() { this.place(new THREE.Vector3(0.8, 0.6, 1)); }

  snap(view: ViewName) {
    const dirs: Record<ViewName, THREE.Vector3> = {
      front: new THREE.Vector3(0, 0, 1), top: new THREE.Vector3(0, 1, 0.0001), side: new THREE.Vector3(1, 0, 0), iso: new THREE.Vector3(0.8, 0.6, 1),
    };
    this.place(dirs[view]);
  }

  setAutoRotate(on: boolean) {
    this.autoRotating = on;
    this.controls.autoRotate = on;
    this.syncAutoRotateLoop();
  }

  setActive(visible: boolean) {
    this.active = visible;
    this.syncAutoRotateLoop();
    if (visible && !this.disposed) this.requestRender();
  }

  private syncAutoRotateLoop() {
    if (this.spin) {
      cancelAnimationFrame(this.spin);
      this.spin = 0;
    }
    if (this.autoRotating && this.active && !this.disposed) {
      const loop = () => {
        this.spin = 0;
        if (!this.autoRotating || !this.active || this.disposed) return;
        this.controls.update();
        this.spin = requestAnimationFrame(loop);
      };
      this.spin = requestAnimationFrame(loop);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.active = false;
    this.autoRotating = false;
    if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
    if (this.hoverFrame) {
      cancelAnimationFrame(this.hoverFrame);
      this.hoverFrame = 0;
    }
    this.hoverQueued = false;
    this.lastPointer = null;
    if (this.spin) {
      cancelAnimationFrame(this.spin);
      this.spin = 0;
    }
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    if (this.overlay) {
      this.root.remove(this.overlay);
      this.overlay.geometry.dispose();
      this.disposeMaterial(this.overlay.material);
      this.overlay = null;
    }
    if (this.cropBox) {
      this.root.remove(this.cropBox);
      this.cropBox.geometry.dispose();
      this.disposeMaterial(this.cropBox.material);
      this.cropBox = null;
    }
    for (const c of [...this.ghost.children]) {
      this.ghost.remove(c);
      this.disposeGhostChild(c);
    }
    for (const m of this.meshes) {
      this.root.remove(m);
      this.disposeMaterial(m.material);
    }
    this.meshes = [];
    this.unitBox.dispose();
    for (const g of this.shapeGeos.values()) g.dispose();
    this.shapeGeos.clear();
    for (const t of this.textures.values()) t.dispose();
    this.textures.clear();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss?.();
  }

  // ---------- picking ----------
  private hitAt(e: PointerEvent): Hit | null {
    if (this.disposed) return null;
    const r = this.renderer.domElement.getBoundingClientRect();
    const w = Math.max(1, r.width);
    const h = Math.max(1, r.height);
    this.scratchNdc.set(((e.clientX - r.left) / w) * 2 - 1, -((e.clientY - r.top) / h) * 2 + 1);
    this.scratchRaycaster.setFromCamera(this.scratchNdc, this.camera);
    const hit = this.scratchRaycaster.intersectObjects(this.meshes, false)[0];
    if (!hit || !hit.face) return null;
    const n = this.scratchNormal.copy(hit.face.normal);
    if (hit.instanceId !== undefined && hit.object instanceof THREE.InstancedMesh) {
      hit.object.getMatrixAt(hit.instanceId, this.scratchInstMatrix);
      n.transformDirection(this.scratchInstMatrix); // rotated blocks: bring the face normal into world space
    }
    // Sloped faces have diagonal normals: snap to the dominant axis so the neighbour cell is a real one.
    const big = Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z));
    const snap = (v: number) => (Math.abs(v) === big ? Math.sign(v) : 0);
    const normal: Vec3 = [snap(n.x), snap(n.y), snap(n.z)];
    const p = hit.point;
    return { cell: [Math.floor(p.x - normal[0] * 0.01), Math.floor(p.y - normal[1] * 0.01), Math.floor(p.z - normal[2] * 0.01)], normal };
  }

  /** Output grid index of a world cell, or -1 when outside the grid. */
  indexOfCell(cell: Vec3): number {
    const g = this.grid;
    if (!g) return -1;
    const x = cell[0] - g.min[0], y = cell[1] - g.min[1], z = cell[2] - g.min[2];
    return x < 0 || y < 0 || z < 0 || x >= g.size[0] || y >= g.size[1] || z >= g.size[2] ? -1 : cellIndex(g, x, y, z);
  }

  /**
   * Renders one frame without helper overlays (crop box, highlights, placement ghost) and hands the canvas to `use`
   * while it still holds that frame.
   */
  captureClean<T>(use: (canvas: HTMLCanvasElement) => T): T {
    const hidden = ([this.overlay, this.cropBox, this.ghost] as (THREE.Object3D | null)[]).filter((o): o is THREE.Object3D => !!o && o.visible);
    for (const o of hidden) o.visible = false;
    this.renderer.render(this.scene, this.camera);
    try { return use(this.renderer.domElement); }
    finally {
      for (const o of hidden) o.visible = true;
      this.requestRender();
    }
  }

  /** JPEG data URL of the current view, for the structure thumbnail. */
  snapshot(): string {
    return this.captureClean((c) => c.toDataURL('image/jpeg', 0.85));
  }
}
