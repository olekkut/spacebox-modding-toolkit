// Interactive demand-rendered 3D Procedural Structure Piece Preview (InstancedMesh voxels,
// volume bounds wireframe, Anchor marker, and directional Slot connector markers).

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  extractStructureVoxels,
  type Int3Tuple,
  type StructurePieceData,
} from '../../core/structures';
import {
  safeCreateRenderer,
  disposeThreeScene,
  createDefaultLights,
  disposeRenderer,
  trackPreview,
  untrackPreview,
} from './preview-utils';
import { trackRenderer } from '../components/graphics-prefs';

export interface StructurePreviewOptions {
  showBounds?: boolean;
  showAnchor?: boolean;
  showSlots?: boolean;
  wireframe?: boolean;
  maxY?: number;
}

export interface StructurePreviewStats {
  voxelCount: number;
  slotCount: number;
  hasAnchor: boolean;
  size: Int3Tuple;
}

export class StructurePreview {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private rafId = 0;
  private needsRender = true;
  private settleUntil = 0;
  private disposed = false;

  private rootGroup = new THREE.Group();
  private voxelGroup = new THREE.Group();
  private boundsGroup = new THREE.Group();
  private anchorGroup = new THREE.Group();
  private slotsGroup = new THREE.Group();
  private floorGrid: THREE.GridHelper | null = null;

  private currentPiece: StructurePieceData | null = null;
  private lastPiecePath = '';
  private opts: Required<Omit<StructurePreviewOptions, 'maxY'>> & { maxY: number | undefined } = {
    showBounds: true,
    showAnchor: true,
    showSlots: true,
    wireframe: false,
    maxY: undefined,
  };
  private stats: StructurePreviewStats = {
    voxelCount: 0,
    slotCount: 0,
    hasAnchor: false,
    size: [0, 0, 0],
  };

  constructor(container: HTMLElement, initialOpts?: StructurePreviewOptions) {
    this.container = container;
    if (initialOpts) {
      this.opts = { ...this.opts, ...initialOpts };
    }

    this.scene.background = new THREE.Color(0x141416);
    createDefaultLights(this.scene);

    const grid = new THREE.GridHelper(32, 32, 0x383842, 0x202026);
    grid.position.y = -0.01;
    this.floorGrid = grid;
    this.scene.add(grid);

    this.rootGroup.add(this.voxelGroup);
    this.rootGroup.add(this.boundsGroup);
    this.rootGroup.add(this.anchorGroup);
    this.rootGroup.add(this.slotsGroup);
    this.scene.add(this.rootGroup);

    const width = Math.max(10, container.clientWidth || 360);
    const height = Math.max(10, container.clientHeight || 280);
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 400);
    this.camera.position.set(14, 12, 16);
    this.camera.lookAt(0, 3, 0);

    this.renderer = safeCreateRenderer();
    if (this.renderer) {
      trackPreview(this, () => this.container);
      this.renderer.setSize(width, height);
      trackRenderer(this.renderer);
      this.container.appendChild(this.renderer.domElement);

      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.08;
      this.controls.target.set(0, 2, 0);
      this.controls.addEventListener('change', () => {
        this.settleUntil = performance.now() + 240;
        this.requestRender();
      });

      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(this.container);
      }
      this.requestRender();
    } else {
      const stub = document.createElement('div');
      stub.className = 'preview-stub';
      stub.style.cssText =
        'display:flex;align-items:center;justify-content:center;width:100%;height:100%;color:var(--dim);font-size:11.5px;';
      stub.textContent = '3D Structure Viewport (WebGL fallback)';
      this.container.appendChild(stub);
    }
  }

  public attachTo(container: HTMLElement): void {
    if (this.container === container) return;
    this.resizeObserver?.disconnect();
    this.container = container;
    if (this.renderer?.domElement) {
      container.appendChild(this.renderer.domElement);
    }
    if (this.resizeObserver && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver.observe(container);
    }
    this.resize();
  }

  public setPiece(piece: StructurePieceData | null, resetCamIfChanged = true): void {
    const prevPath = this.lastPiecePath;
    this.currentPiece = piece;
    this.lastPiecePath = piece?.relPath ?? '';
    if (piece && prevPath !== piece.relPath) {
      this.opts.maxY = undefined;
    }
    this.rebuildScene();
    if (piece && resetCamIfChanged && prevPath !== piece.relPath) {
      this.resetCamera();
    } else {
      this.requestRender();
    }
  }

  public setOptions(patch: Partial<StructurePreviewOptions>): void {
    const maxYChanged = 'maxY' in patch && patch.maxY !== this.opts.maxY;
    const wireChanged = patch.wireframe !== undefined && patch.wireframe !== this.opts.wireframe;
    this.opts = { ...this.opts, ...patch };
    this.boundsGroup.visible = this.opts.showBounds;
    this.anchorGroup.visible = this.opts.showAnchor;
    this.slotsGroup.visible = this.opts.showSlots;
    if (maxYChanged || wireChanged) {
      this.rebuildVoxelsOnly();
    }
    this.requestRender();
  }

  public getOptions(): Readonly<StructurePreviewOptions> {
    return { ...this.opts };
  }

  public getStats(): StructurePreviewStats {
    return {
      ...this.stats,
      size: [this.stats.size[0], this.stats.size[1], this.stats.size[2]],
    };
  }

  public resetCamera(): void {
    const piece = this.currentPiece;
    const [sx, sy, sz] = piece ? piece.size : [8, 6, 8];
    const maxDim = Math.max(4, sx, sy, sz);
    const centerY = Math.max(1, sy * 0.42);
    const dist = maxDim * 1.45;
    this.camera.position.set(dist * 0.85, centerY + dist * 0.62, dist * 0.92);
    this.camera.lookAt(0, centerY, 0);
    if (this.controls) {
      this.controls.target.set(0, centerY, 0);
      this.controls.update();
    }
    this.requestRender();
  }

  public requestRender(): void {
    if (this.disposed || !this.renderer) return;
    this.needsRender = true;
    if (this.rafId !== 0) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = 0;
      if (this.disposed || !this.renderer) return;
      this.controls?.update();
      if (this.needsRender || performance.now() < this.settleUntil) {
        this.renderer.render(this.scene, this.camera);
        this.needsRender = false;
      }
      if (performance.now() < this.settleUntil) {
        this.requestRender();
      }
    });
  }

  private resize(): void {
    if (!this.renderer) return;
    const width = Math.max(10, this.container.clientWidth || 360);
    const height = Math.max(10, this.container.clientHeight || 280);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.requestRender();
  }

  private rebuildVoxelsOnly(): void {
    this.clearGroup(this.voxelGroup);
    const piece = this.currentPiece;
    if (!piece) {
      this.stats.voxelCount = 0;
      return;
    }

    const voxels = extractStructureVoxels(piece, { maxY: this.opts.maxY });
    this.stats.voxelCount = voxels.length;
    if (voxels.length === 0) return;

    const [sx, , sz] = piece.size;
    const ox = -sx * 0.5 + 0.5;
    const oz = -sz * 0.5 + 0.5;

    const boxGeo = new THREE.BoxGeometry(0.96, 0.96, 0.96);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.14,
      wireframe: this.opts.wireframe,
    });
    const inst = new THREE.InstancedMesh(boxGeo, mat, voxels.length);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let i = 0; i < voxels.length; i++) {
      const v = voxels[i]!;
      dummy.position.set(v.x + ox, v.y + 0.5, v.z + oz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      color.setRGB(v.color[0] / 255, v.color[1] / 255, v.color[2] / 255);
      inst.setColorAt(i, color);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.voxelGroup.add(inst);
  }

  private rebuildScene(): void {
    this.clearGroup(this.voxelGroup);
    this.clearGroup(this.boundsGroup);
    this.clearGroup(this.anchorGroup);
    this.clearGroup(this.slotsGroup);

    const piece = this.currentPiece;
    if (!piece) {
      this.stats = { voxelCount: 0, slotCount: 0, hasAnchor: false, size: [0, 0, 0] };
      return;
    }

    const [sx, sy, sz] = piece.size;
    const ox = -sx * 0.5 + 0.5;
    const oz = -sz * 0.5 + 0.5;

    this.rebuildVoxelsOnly();

    // Volume bounding box outline
    const bGeo = new THREE.BoxGeometry(sx, sy, sz);
    const edges = new THREE.EdgesGeometry(bGeo);
    bGeo.dispose();
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.45,
    });
    const boundsWire = new THREE.LineSegments(edges, lineMat);
    boundsWire.position.set(0, sy * 0.5, 0);
    this.boundsGroup.add(boundsWire);
    this.boundsGroup.visible = this.opts.showBounds;

    // Anchor marker (emerald cube + axes wireframe)
    const hasAnchor = Boolean(piece.anchor);
    if (piece.anchor) {
      const [ax, ay, az] = piece.anchor;
      const aBoxGeo = new THREE.BoxGeometry(1.08, 1.08, 1.08);
      const aEdges = new THREE.EdgesGeometry(aBoxGeo);
      aBoxGeo.dispose();
      const aWire = new THREE.LineSegments(
        aEdges,
        new THREE.LineBasicMaterial({ color: 0x34d399 }),
      );
      const aCore = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28, 0),
        new THREE.MeshBasicMaterial({ color: 0x34d399 }),
      );
      const holder = new THREE.Group();
      holder.position.set(ax + ox, ay + 0.5, az + oz);
      holder.add(aWire, aCore);
      this.anchorGroup.add(holder);
    }
    this.anchorGroup.visible = this.opts.showAnchor;

    // Slot connector markers (amber wireframe + Turn orientation stem)
    for (const sl of piece.slots) {
      const [px, py, pz] = sl.Position;
      const sBoxGeo = new THREE.BoxGeometry(1.04, 1.04, 1.04);
      const sEdges = new THREE.EdgesGeometry(sBoxGeo);
      sBoxGeo.dispose();
      const sWire = new THREE.LineSegments(
        sEdges,
        new THREE.LineBasicMaterial({ color: 0xfbbf24 }),
      );
      const sCore = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
      );
      const turn = ((sl.Turn ?? 0) % 4 + 4) % 4;
      const yaw = -turn * (Math.PI / 2);
      const arrowGeo = new THREE.ConeGeometry(0.16, 0.44, 6);
      arrowGeo.rotateZ(-Math.PI / 2);
      arrowGeo.translate(0.55, 0, 0);
      const arrowMesh = new THREE.Mesh(
        arrowGeo,
        new THREE.MeshBasicMaterial({ color: 0xfbbf24 }),
      );
      arrowMesh.rotation.y = yaw;

      const sGroup = new THREE.Group();
      sGroup.position.set(px + ox, py + 0.5, pz + oz);
      sGroup.add(sWire, sCore, arrowMesh);
      this.slotsGroup.add(sGroup);
    }
    this.slotsGroup.visible = this.opts.showSlots;

    this.stats = {
      voxelCount: this.stats.voxelCount,
      slotCount: piece.slots.length,
      hasAnchor,
      size: [sx, sy, sz],
    };
  }

  private clearGroup(g: THREE.Group): void {
    while (g.children.length > 0) {
      const c = g.children[0]!;
      g.remove(c);
      c.traverse((obj) => {
        if (
          obj instanceof THREE.Mesh ||
          obj instanceof THREE.InstancedMesh ||
          obj instanceof THREE.LineSegments ||
          obj instanceof THREE.Line
        ) {
          obj.geometry?.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) m?.dispose();
        }
      });
    }
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    untrackPreview(this);
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.controls) {
      this.controls.dispose();
      this.controls = null;
    }
    this.clearGroup(this.voxelGroup);
    this.clearGroup(this.boundsGroup);
    this.clearGroup(this.anchorGroup);
    this.clearGroup(this.slotsGroup);
    disposeThreeScene(this.scene);
    if (this.renderer) {
      disposeRenderer(this.renderer);
      this.renderer = null;
    }
  }

  public destroy(): void {
    this.dispose();
  }
}
