import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { decode as decodePng } from 'fast-png';
import type { BlockJSON, CubeFace } from '../../core/blocks';
import { resolveFaceTexture } from '../../core/blocks';
import {
  compileProjectMeshData,
  flattenTextureSlots,
  decodePngToRgba,
  layerHasPixels,
  type StudioProject,
  isProjectGlass,
  isPlainCubeProject,
} from '../../core/model-studio';
import { blockCellSize, doorMoveVector, doorTravel, flatPanelSize, makeGlassTranslucent } from '../../core/block-shapes';
import { createFadingBlockGrid, findTextureBytes, type FadingBlockGrid } from './preview-utils';
import { safeCreateRenderer, disposeThreeScene, createDefaultLights, makePixelDataTexture, disposeRenderer, trackPreview, untrackPreview } from './preview-utils';
import { trackRenderer } from '../components/graphics-prefs';

export interface BlockPreviewOptions {
  autoRotate?: boolean;
}

function decodePngBytesToTexture(raw: Uint8Array, glass = false): THREE.DataTexture | null {
  try {
    const info = decodePng(raw);
    const w = Math.max(1, info.width);
    const h = Math.max(1, info.height);
    const rgba = decodePngToRgba(raw, w, h);
    return makePixelDataTexture(glass ? makeGlassTranslucent(rgba, w, h) : rgba, w, h);
  } catch {
    return null;
  }
}

export class BlockPreview {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private currentMesh: THREE.Object3D | null = null;
  private rafId = 0;
  private autoRotate = false;
  private isInactive = false;
  private isWireframe = false;
  private currentBlock: BlockJSON | null = null;
  private currentProject: StudioProject | null = null;
  private textureBank: Map<string, Uint8Array> = new Map();
  private emissionBank: Map<string, Uint8Array> = new Map();
  private createdBlobUrls: string[] = [];
  private cameraFramed = false;
  private grid: FadingBlockGrid;
  private focusHeight = 0.5;

  constructor(container: HTMLElement, options: BlockPreviewOptions = {}) {
    this.container = container;
    this.autoRotate = options.autoRotate ?? true;

    this.scene.background = new THREE.Color(0x141416);
    createDefaultLights(this.scene);

    // 1:1 block-scale grid resting exactly on the floor (y = 0) where every block sits.
    this.grid = createFadingBlockGrid({ radius: 6 });
    this.scene.add(this.grid.mesh);

    const width = Math.max(10, container.clientWidth || 300);
    const height = Math.max(10, container.clientHeight || 300);
    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.05, 50);
    this.camera.position.set(2.2, 1.8, 2.5);

    this.renderer = safeCreateRenderer();
    if (this.renderer) trackPreview(this, () => this.container);
    if (this.renderer) {
      this.renderer.setSize(width, height);
      trackRenderer(this.renderer);
      this.container.appendChild(this.renderer.domElement);

      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.05;
      this.controls.autoRotate = this.autoRotate;
      this.controls.autoRotateSpeed = 1.5;

      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(this.container);
      }

      this.startLoop();
    } else {
      const stub = document.createElement('div');
      stub.className = 'preview-stub block-preview-stub';
      stub.style.display = 'flex';
      stub.style.alignItems = 'center';
      stub.style.justifyContent = 'center';
      stub.style.width = '100%';
      stub.style.height = '100%';
      stub.style.color = '#64748b';
      stub.style.fontSize = '12px';
      stub.textContent = '3D Block Viewport (WebGL fallback)';
      this.container.appendChild(stub);
    }
  }

  /** Moves the live viewport into a freshly rendered container, keeping camera angle and turntable state. */
  public attachTo(container: HTMLElement): void {
    if (this.container === container) return;
    this.resizeObserver?.disconnect();
    this.container = container;
    const el = this.renderer?.domElement;
    if (el) container.appendChild(el);
    if (this.resizeObserver && typeof ResizeObserver !== 'undefined') this.resizeObserver.observe(container);
    this.resize();
  }

  /** Re-frames the camera on the next mesh rebuild (call when the user asks for it, not on every edit). */
  public resetView(): void {
    this.cameraFramed = false;
    if (this.currentMesh) { this.frameCamera(1.2); this.renderNow(); }
  }

  public setInactiveState(inactive: boolean): void {
    if (this.isInactive === inactive) return;
    this.isInactive = inactive;
    if (this.currentBlock || this.currentProject) {
      this.rebuildMesh();
      this.renderNow();
    }
  }

  public setWireframe(wireframe: boolean): void {
    this.isWireframe = wireframe;
    if (this.currentMesh) {
      this.currentMesh.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if ('wireframe' in m) (m as THREE.MeshStandardMaterial).wireframe = wireframe;
          }
        }
      });
      this.renderNow();
    }
  }

  public setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled;
    if (this.controls) {
      this.controls.autoRotate = enabled;
    }
  }

  public setTextureBank(bank: Map<string, Uint8Array>, emissionBank?: Map<string, Uint8Array>): void {
    this.textureBank = bank;
    if (emissionBank) this.emissionBank = emissionBank;
    if (this.currentBlock || this.currentProject) {
      this.rebuildMesh();
      this.renderNow();
    }
  }

  public setProject(
    project: StudioProject,
    block?: BlockJSON,
    textureBank?: Map<string, Uint8Array>,
    emissionBank?: Map<string, Uint8Array>,
  ): void {
    this.currentProject = project;
    if (block) this.currentBlock = block;
    if (textureBank) this.textureBank = textureBank;
    if (emissionBank) this.emissionBank = emissionBank;
    this.rebuildMesh();
    this.renderNow();
  }

  public setBlock(
    block: BlockJSON,
    textureBank?: Map<string, Uint8Array>,
    modelObjText?: string,
    project?: StudioProject,
    emissionBank?: Map<string, Uint8Array>,
  ): void {
    this.currentBlock = block;
    if (project !== undefined) this.currentProject = project;
    if (textureBank) this.textureBank = textureBank;
    if (emissionBank) this.emissionBank = emissionBank;
    this.rebuildMesh(modelObjText);
    this.renderNow();
  }

  private renderNow(): void {
    if (this.renderer) {
      this.controls?.update();
      this.renderer.render(this.scene, this.camera);
    }
  }

  // ---- door gizmo and open/close test ---------------------------------------------------------------
  private doorGizmo: THREE.Group | null = null;
  private doorVec: THREE.Vector3 | null = null;
  private doorTravelWorld = 0;
  private doorBase = new THREE.Vector3();
  private doorProgress = 0;
  private doorTarget = 0;
  private doorSpeedBlocks = 1.5;
  private lastFrame = 0;

  /** True when the current block is a door and has a gizmo. */
  public get hasDoor(): boolean {
    return this.doorVec !== null;
  }

  /** Slides the door open (or closed again); returns true when it is now opening. */
  public toggleDoor(): boolean {
    if (!this.doorVec) return false;
    this.doorTarget = this.doorTarget > 0.5 ? 0 : 1;
    return this.doorTarget === 1;
  }

  private clearDoorGizmo(): void {
    if (this.doorGizmo) {
      this.scene.remove(this.doorGizmo);
      this.doorGizmo.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose?.();
      });
      this.doorGizmo = null;
    }
    this.doorVec = null;
    this.doorProgress = 0;
    this.doorTarget = 0;
  }

  /** Arrow along MoveDirection plus a dashed wireframe of the fully open position. */
  private buildDoorGizmo(): void {
    this.clearDoorGizmo();
    const meta = this.currentProject?.meta;
    if (!meta || !this.currentMesh) return;
    const isDoor = !!meta.door || (meta.rawType ?? '').toLowerCase() === 'door' || meta.type === 'door';
    if (!isDoor) return;
    const door = (meta.door ?? {}) as Record<string, unknown>;
    const vec = doorMoveVector(String(door.MoveDirection ?? 'Right'), meta.frontDirection);
    const cells = blockCellSize(meta);
    const unit = this.grid.mesh.scale.x || 1;
    const travel = doorTravel(cells, vec);
    const center = new THREE.Vector3(0, this.focusHeight, 0);
    const dir = new THREE.Vector3(vec[0], vec[1], vec[2]).normalize();
    const g = new THREE.Group();
    const half = (Math.abs(vec[0]) * cells.x + Math.abs(vec[1]) * cells.y + Math.abs(vec[2]) * cells.z) * unit / 2;
    g.add(new THREE.ArrowHelper(dir, center, half + travel * unit * 0.6 + 0.3 * unit, 0xe8a321, 0.18 * unit, 0.12 * unit));
    const box = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(cells.x * unit, cells.y * unit, cells.z * unit)),
      new THREE.LineDashedMaterial({ color: 0xe8a321, dashSize: 0.08 * unit, gapSize: 0.06 * unit }),
    );
    box.computeLineDistances();
    box.position.copy(center).addScaledVector(dir, travel * unit);
    g.add(box);
    this.scene.add(g);
    this.doorGizmo = g;
    this.doorVec = dir;
    this.doorTravelWorld = travel * unit;
    this.doorBase.copy(this.currentMesh.position);
    this.doorSpeedBlocks = Math.max(0.1, Number(door.Speed ?? 1.5) || 1.5);
    this.doorSpeedWorld = this.doorSpeedBlocks * unit;
  }

  private doorSpeedWorld = 1.5;

  private updateDoor(dt: number): void {
    if (!this.doorVec || !this.currentMesh) return;
    const step = (this.doorSpeedWorld / this.doorTravelWorld) * dt;
    if (this.doorProgress < this.doorTarget) this.doorProgress = Math.min(this.doorTarget, this.doorProgress + step);
    else if (this.doorProgress > this.doorTarget) this.doorProgress = Math.max(this.doorTarget, this.doorProgress - step);
    this.currentMesh.position.copy(this.doorBase).addScaledVector(this.doorVec, this.doorTravelWorld * this.doorProgress);
  }

  private rebuildMesh(modelObjText?: string): void {
    this.buildMesh(modelObjText);
    this.buildDoorGizmo();
  }

  private buildMesh(modelObjText?: string): void {
    if (this.currentMesh) {
      this.scene.remove(this.currentMesh);
      this.currentMesh.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (!mat) continue;
            if ('map' in mat && mat.map && typeof (mat.map as THREE.Texture).dispose === 'function') {
              (mat.map as THREE.Texture).dispose();
            }
            if ('emissiveMap' in mat && mat.emissiveMap && typeof (mat.emissiveMap as THREE.Texture).dispose === 'function') {
              (mat.emissiveMap as THREE.Texture).dispose();
            }
            mat.dispose();
          }
        }
      });
      this.currentMesh = null;
    }

    if (!this.currentBlock && !this.currentProject) return;

    const sz = this.currentBlock?.Size ?? (this.currentProject?.meta.size as BlockJSON['Size']);
    const sx = Number(sz?.X ?? sz?.x ?? 1) || 1;
    const sy = Number(sz?.Y ?? sz?.y ?? 1) || 1;
    const szVal = Number(sz?.Z ?? sz?.z ?? 1) || 1;
    const faceOrder: CubeFace[] = ['Right', 'Left', 'Up', 'Down', 'Forward', 'Back'];
    const state: 'Active' | 'Inactive' = this.isInactive ? 'Inactive' : 'Active';
    const meta = this.currentProject?.meta;
    const flat = meta ? flatPanelSize(meta) : null;
    const glass = this.currentProject ? isProjectGlass(this.currentProject) : false;
    this.grid.setFootprint(flat ? flat.width : sx, flat ? 1 : szVal);

    // Multi-cell blocks and frames imported with a pixel-aligned net render from the project (same as #studio),
    // so per-cell tiling and the thin panel geometry match the game.
    const proj0 = this.currentProject;
    const projectNet = Boolean(
      proj0 && proj0.meta.sizeBaked && proj0.elements.length === 1 && proj0.elements[0]!.kind === 'box' &&
      !isPlainCubeProject(proj0) && layerHasPixels(proj0.texture, 'on') &&
      (flat || sx * sy * szVal > 1 || Boolean(proj0.meta.modelObj)),
    );

    // Wall-mounted frames and signs: a thin slab, canvas on the front face and the edge texture around it.
    if (flat && !projectNet) {
      const tex = (face: CubeFace) => resolveFaceTexture(this.currentBlock?.Textures, face, state);
      const canvasName = tex('Up') ?? tex('Forward') ?? tex('All');
      const edgeName = tex('All') ?? tex('Down');
      const mat = (name: string | undefined) => {
        const raw = name ? findTextureBytes(this.textureBank, name) : null;
        const map = raw ? decodePngBytesToTexture(raw) : null;
        return new THREE.MeshStandardMaterial({ ...(map ? { map } : { color: 0x7b8494 }), roughness: 0.6, metalness: 0.1 });
      };
      const edge = mat(edgeName);
      const geo = new THREE.BoxGeometry(flat.width, flat.height, flat.depth);
      const slab = new THREE.Mesh(geo, [edge, edge, edge, edge, mat(canvasName), edge]);
      this.centerAndScale(slab, 1.2);
      this.scene.add(slab);
      this.currentMesh = slab;
      return;
    }

    // Check if this is a standard 6-face cube with multiple distinct face textures in textureBank
    const isSingleBoxProject =
      !this.currentProject ||
      (this.currentProject.elements.length === 1 &&
        this.currentProject.elements[0]?.kind === 'box' &&
        this.currentProject.elements[0].rotation.every((r) => r === 0));

    const resolvedFaceNames = faceOrder
      .map((f) => resolveFaceTexture(this.currentBlock?.Textures, f, state))
      .filter((n): n is string => Boolean(n));
    const uniqueFaceNames = new Set(resolvedFaceNames.map((n) => n.toLowerCase()));
    // A plain cube whose faces name textures we hold maps each full image across its face (never a cropped corner).
    const hasDistinctFaceTexturesInBank =
      !projectNet &&
      isSingleBoxProject &&
      uniqueFaceNames.size >= 1 &&
      resolvedFaceNames.some((n) => this.findTextureInBank(n) !== null);

    // 1. Render compiled StudioProject 3D geometry & DataTexture (volumetric models, custom blocks, and single-texture blocks)
    // Any block with a project (including custom .obj models) is built exactly like the Studio viewport: the same
    // compiled mesh and the same project texture. The raw .obj is only a fallback when there is no project.
    if (this.currentProject && !hasDistinctFaceTexturesInBank) {
      // One baked texture for multi-texture models and repeated faces.
      const proj = flattenTextureSlots(this.currentProject);
      const meshData = compileProjectMeshData(proj);
      if (meshData.positions.length > 0) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(meshData.positions, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(meshData.normals, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(meshData.uvs, 2));

        const useOff = this.isInactive && layerHasPixels(proj.texture, 'off');
        const activeLayerPixels = useOff ? proj.texture.off : proj.texture.on;
        const hasProjectPixels = layerHasPixels(proj.texture, useOff ? 'off' : 'on') || layerHasPixels(proj.texture, 'on');

        let mapTex: THREE.DataTexture | null = null;
        // Check if user specified a custom texture name in the face input that exists in textureBank
        const primaryFaceName = resolveFaceTexture(this.currentBlock?.Textures, 'All', state) ??
          resolveFaceTexture(this.currentBlock?.Textures, 'Forward', state);
        const bankRaw = primaryFaceName ? this.findTextureInBank(primaryFaceName) : null;

        if (hasProjectPixels) {
          const rawBuf = useOff ? proj.texture.off : proj.texture.on;
          const buf = glass ? makeGlassTranslucent(rawBuf, proj.texture.width, proj.texture.height) : rawBuf;
          mapTex = new THREE.DataTexture(buf, proj.texture.width, proj.texture.height, THREE.RGBAFormat);
          mapTex.magFilter = THREE.NearestFilter;
          mapTex.minFilter = THREE.NearestFilter;
          mapTex.flipY = true;
          mapTex.colorSpace = THREE.SRGBColorSpace;
          mapTex.needsUpdate = true;
        } else if (bankRaw) {
          mapTex = decodePngBytesToTexture(bankRaw);
        }

        let emTex: THREE.DataTexture | null = null;
        if (!this.isInactive && layerHasPixels(proj.texture, 'em')) {
          emTex = new THREE.DataTexture(proj.texture.em, proj.texture.width, proj.texture.height, THREE.RGBAFormat);
          emTex.magFilter = THREE.NearestFilter;
          emTex.minFilter = THREE.NearestFilter;
          emTex.flipY = true;
          emTex.colorSpace = THREE.SRGBColorSpace;
          emTex.needsUpdate = true;
        } else if (!this.isInactive && primaryFaceName) {
          const emRaw = this.findTextureInMap(this.emissionBank, primaryFaceName);
          if (emRaw) emTex = decodePngBytesToTexture(emRaw);
        }

        const semiAlpha = hasProjectPixels && hasTranslucentPixels(useOff ? proj.texture.off : proj.texture.on);
        const mat = new THREE.MeshStandardMaterial({
          ...(mapTex ? { map: mapTex } : { color: this.isInactive ? 0x475569 : 0x94a3b8 }),
          ...(emTex
            ? {
                emissiveMap: emTex,
                emissive: new THREE.Color(0xffffff),
                emissiveIntensity: 1.0,
              }
            : {}),
          roughness: 0.72,
          metalness: 0.15,
          // Opaque model geometry (struts, tanks, frames) always writes depth so nothing sorts inside-out;
          // only real glass panes skip the depth write. Translucent pixels on a model keep depth with alphaTest.
          transparent: glass || semiAlpha,
          depthWrite: !glass,
          depthTest: true,
          alphaTest: glass ? 0.02 : semiAlpha ? 0.1 : 0.5,
        });
        if (mapTex) mapTex.needsUpdate = true;
        if (emTex) emTex.needsUpdate = true;

        const mesh = new THREE.Mesh(geometry, mat);
        if ((sx !== 1 || sy !== 1 || szVal !== 1) && !proj.meta.sizeBaked) {
          mesh.scale.set(sx, sy, szVal);
        }
        this.centerAndScale(mesh, 1.2);
        this.scene.add(mesh);
        this.currentMesh = mesh;
        return;
      }
    }

    if (modelObjText) {
      try {
        const loader = new OBJLoader();
        const obj = loader.parse(modelObjText);
        const primaryFaceName = resolveFaceTexture(this.currentBlock?.Textures, 'All', state) ??
          resolveFaceTexture(this.currentBlock?.Textures, 'Forward', state);
        const raw = primaryFaceName ? this.findTextureInBank(primaryFaceName) : null;
        const tex = raw ? decodePngBytesToTexture(raw) : null;
        const mat = new THREE.MeshStandardMaterial({
          ...(tex ? { map: tex } : { color: 0x94a3b8 }),
          roughness: 0.5,
          metalness: 0.2,
        });
        obj.traverse((child) => {
          if (child instanceof THREE.Mesh) child.material = mat;
        });
        this.centerAndScale(obj, 1.2);
        this.scene.add(obj);
        this.currentMesh = obj;
        return;
      } catch {
        // Fall back to standard box
      }
    }

    // Standard 6-face cube with per-face texture resolution
    const geometry = new THREE.BoxGeometry(sx, sy, szVal);

    const materials: THREE.Material[] = faceOrder.map((face) => {
      const texName = resolveFaceTexture(this.currentBlock?.Textures, face, state);
      let texture: THREE.DataTexture | null = null;
      let emissiveMap: THREE.DataTexture | null = null;

      if (texName) {
        const raw = this.findTextureInBank(texName);
        if (raw) {
          texture = decodePngBytesToTexture(raw, glass);
          if (texture) applyCellTiling(texture, face, [sx, sy, szVal], this.currentProject?.meta);
        }
        if (!this.isInactive) {
          const emRaw = this.findTextureInMap(this.emissionBank, texName);
          if (emRaw) emissiveMap = decodePngBytesToTexture(emRaw);
        }
      }

      if (!texture && this.currentProject) {
        const proj = this.currentProject;
        const useOff = this.isInactive && layerHasPixels(proj.texture, 'off');
        if (layerHasPixels(proj.texture, useOff ? 'off' : 'on') || layerHasPixels(proj.texture, 'on')) {
          const buf = useOff ? proj.texture.off : proj.texture.on;
          texture = makePixelDataTexture(buf, proj.texture.width, proj.texture.height);
        }
        if (!this.isInactive && layerHasPixels(proj.texture, 'em')) {
          emissiveMap = makePixelDataTexture(proj.texture.em, proj.texture.width, proj.texture.height);
        }
      }

      if (texture) {
        texture.needsUpdate = true;
        return new THREE.MeshStandardMaterial({
          map: texture,
          ...(emissiveMap
            ? {
                emissiveMap,
                emissive: new THREE.Color(0xffffff),
                emissiveIntensity: 1.0,
              }
            : {}),
          roughness: 0.6,
          metalness: 0.1,
          ...(glass ? { transparent: true, depthWrite: false, alphaTest: 0.02 } : {}),
        });
      }

      const faceColors: Record<CubeFace, number> = {
        Right: 0x64748b,
        Left: 0x475569,
        Up: 0x94a3b8,
        Down: 0x334155,
        Forward: 0x38bdf8,
        Back: 0x1e293b,
        All: 0x64748b,
      };

      return new THREE.MeshStandardMaterial({
        color: this.isInactive ? 0x475569 : faceColors[face],
        roughness: 0.5,
        metalness: 0.2,
      });
    });

    const mesh = new THREE.Mesh(geometry, materials);
    this.centerAndScale(mesh, 1.2);
    this.scene.add(mesh);
    this.currentMesh = mesh;
  }

  private findTextureInBank(name: string): Uint8Array | null {
    return this.findTextureInMap(this.textureBank, name);
  }

  private findTextureInMap(map: Map<string, Uint8Array>, name: string): Uint8Array | null {
    return findTextureBytes(map, name);
  }

  /** Scales the object to `targetSize` and stands it on the floor: centred on x/z, lowest point at y = 0. */
  private centerAndScale(obj: THREE.Object3D, targetSize: number): void {
    const size = new THREE.Vector3();
    new THREE.Box3().setFromObject(obj).getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const scale = targetSize / maxDim;
    obj.position.set(0, 0, 0);
    obj.scale.setScalar(scale);
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const center = new THREE.Vector3();
    box.getCenter(center);
    obj.position.set(-center.x, -box.min.y, -center.z);
    this.focusHeight = (box.max.y - box.min.y) / 2;
    // One grid cell is one block: a block spans `scale` world units per cell.
    this.grid.mesh.scale.setScalar(scale);
    if (!this.cameraFramed) this.frameCamera(targetSize);
    else this.controls?.target.set(0, this.focusHeight, 0);
  }

  private frameCamera(targetSize: number): void {
    if (!this.camera) return;
    this.camera.position.set(targetSize * 1.6, this.focusHeight + targetSize * 0.8, targetSize * 1.8);
    this.camera.lookAt(0, this.focusHeight, 0);
    this.controls?.target.set(0, this.focusHeight, 0);
    this.controls?.update();
    this.cameraFramed = true;
  }

  private resize(): void {
    if (!this.renderer) return;
    const width = Math.max(10, this.container.clientWidth);
    const height = Math.max(10, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private startLoop(): void {
    const animate = () => {
      this.rafId = requestAnimationFrame(animate);
      const now = performance.now();
      this.updateDoor(Math.min(0.1, (now - (this.lastFrame || now)) / 1000));
      this.lastFrame = now;
      if (this.controls) {
        this.controls.update();
      }
      if (this.renderer) {
        this.renderer.render(this.scene, this.camera);
      }
    };
    this.rafId = requestAnimationFrame(animate);
  }

  public destroy(): void {
    this.dispose();
  }

  private disposed = false;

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
    disposeThreeScene(this.scene);
    if (this.renderer) {
      disposeRenderer(this.renderer);
      this.renderer = null;
    }
    for (const url of this.createdBlobUrls) {
      URL.revokeObjectURL(url);
    }
    this.createdBlobUrls = [];
  }
}

/** True when any pixel is partly transparent (0 < alpha < 250), e.g. a MechWorks glass tile. */
function hasTranslucentPixels(buf: Uint8Array): boolean {
  for (let i = 3; i < buf.length; i += 4) {
    const a = buf[i]!;
    if (a > 0 && a < 250) return true;
  }
  return false;
}

/**
 * Without `TextureFit`, Spacebox repeats a face texture once per cell: a 32px texture on a 2x1 face shows twice.
 * Sets RepeatWrapping + repeat on a per-face texture of a multi-cell box.
 */
function applyCellTiling(
  tex: THREE.DataTexture, face: CubeFace, size: [number, number, number],
  meta: { textureFit?: boolean; cellPixels?: number } | undefined,
): void {
  if (meta?.textureFit === true) return;
  const [sx, sy, sz] = size;
  const [cw, ch] = face === 'Right' || face === 'Left' ? [sz, sy] : face === 'Up' || face === 'Down' ? [sx, sz] : [sx, sy];
  const cp = meta?.cellPixels && meta.cellPixels > 0 ? meta.cellPixels : 32;
  const img = tex.image as { width: number; height: number };
  const rx = Math.max(1, (cw * cp) / Math.max(1, img.width));
  const ry = Math.max(1, (ch * cp) / Math.max(1, img.height));
  if (rx === 1 && ry === 1) return;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.needsUpdate = true;
}
