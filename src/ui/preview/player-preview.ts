import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { decode as decodePng } from 'fast-png';
import { decodePngToRgba } from '../../core/model-studio';
import {
  safeCreateRenderer,
  disposeThreeScene,
  createDefaultLights,
  makePixelDataTexture,
  disposeRenderer,
  trackPreview,
  untrackPreview,
} from './preview-utils';
import { trackRenderer } from '../components/graphics-prefs';

export interface PlayerModelPart {
  path: string;
  objText: string;
}

export interface PlayerSkinAsset {
  path: string;
  bytes: Uint8Array;
}

export const DEFAULT_ASTRONAUT_MODEL_PARTS = [
  'Resources/Models/Player/Astronaut_Body_Fly.obj',
  'Resources/Models/Player/Astronaut_Helmet_Closed.obj',
  'Resources/Models/Player/Astronaut_Tank_Fly.obj',
] as const;

export function skinMimeForPath(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  return 'image/png';
}

export class PlayerPreview {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private stubEl: HTMLElement | null = null;
  private rafId = 0;
  private disposed = false;

  private rootGroup = new THREE.Group();
  private astronautGroup = new THREE.Group();
  private materials: THREE.MeshStandardMaterial[] = [];
  private currentTexture: THREE.Texture | null = null;
  private activeSkinBlobUrl: string | null = null;
  private currentSkinPath: string | null = null;
  private partMeshCount = 0;
  private baseOffsetY = 0.08;
  private animTimer = 0;
  private lastTime = 0;

  constructor(container: HTMLElement, opts: { autoRotate?: boolean } = {}) {
    this.container = container;

    this.scene.background = new THREE.Color(0x141416);
    createDefaultLights(this.scene);

    const grid = new THREE.GridHelper(6, 6, 0x383842, 0x222227);
    grid.position.y = 0;
    this.scene.add(grid);

    this.rootGroup.add(this.astronautGroup);
    this.scene.add(this.rootGroup);

    const width = Math.max(10, container.clientWidth || 280);
    const height = Math.max(10, container.clientHeight || 220);
    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 50);
    this.camera.position.set(1.35, 1.25, 2.25);
    this.camera.lookAt(0, 0.8, 0);

    this.renderer = safeCreateRenderer();
    if (this.renderer) {
      trackPreview(this, () => this.container);
      this.renderer.setSize(width, height);
      trackRenderer(this.renderer);
      this.container.appendChild(this.renderer.domElement);

      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.06;
      this.controls.autoRotate = opts.autoRotate ?? true;
      this.controls.autoRotateSpeed = 1.4;
      this.controls.target.set(0, 0.8, 0);
      this.controls.update();

      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(this.container);
      }

      this.lastTime = typeof performance !== 'undefined' ? performance.now() : 0;
      this.startLoop();
    } else {
      const stub = document.createElement('div');
      stub.className = 'preview-stub player-preview-stub';
      stub.style.display = 'flex';
      stub.style.alignItems = 'center';
      stub.style.justifyContent = 'center';
      stub.style.width = '100%';
      stub.style.height = '100%';
      stub.style.color = '#8c8c96';
      stub.style.fontSize = '11px';
      stub.textContent = '3D Astronaut Viewport (WebGL fallback)';
      this.stubEl = stub;
      this.container.appendChild(stub);
    }
  }

  public get loadedPartCount(): number {
    return this.partMeshCount;
  }

  public get activeSkinPath(): string | null {
    return this.currentSkinPath;
  }

  public get isDisposed(): boolean {
    return this.disposed;
  }

  public attachTo(container: HTMLElement): void {
    if (this.container === container) return;
    this.resizeObserver?.disconnect();
    this.container = container;
    const el = this.renderer?.domElement ?? this.stubEl;
    if (el) container.appendChild(el);
    if (this.resizeObserver && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver.observe(container);
    }
    this.resize();
  }

  public setAutoRotate(enabled: boolean): void {
    if (this.controls) {
      this.controls.autoRotate = enabled;
    }
  }

  public setAstronaut(parts: readonly PlayerModelPart[], skin?: PlayerSkinAsset | null): void {
    if (this.disposed) return;
    this.clearAstronautMeshes();

    const loader = new OBJLoader();
    const assembly = new THREE.Group();
    const mats: THREE.MeshStandardMaterial[] = [];
    let meshCount = 0;

    for (const part of parts) {
      if (!part.objText || part.objText.trim().length === 0) continue;
      try {
        const parsed = loader.parse(part.objText);
        let partMeshes = 0;
        parsed.traverse((child) => {
          if (child instanceof THREE.Mesh && (child.geometry?.attributes?.position?.count ?? 0) > 0) {
            partMeshes++;
            const mat = new THREE.MeshStandardMaterial({
              map: this.currentTexture,
              color: 0xffffff,
              roughness: 0.68,
              metalness: 0.12,
            });
            child.material = mat;
            mats.push(mat);
          }
        });
        if (partMeshes > 0) {
          meshCount += partMeshes;
          assembly.add(parsed);
        }
      } catch {
        // Ignore malformed OBJ part and continue assembling valid parts.
      }
    }

    this.partMeshCount = meshCount;
    this.materials = mats;

    if (meshCount > 0) {
      const bbox = new THREE.Box3().setFromObject(assembly);
      if (!bbox.isEmpty()) {
        const center = new THREE.Vector3();
        bbox.getCenter(center);
        const height = Math.max(0.4, bbox.max.y - bbox.min.y);
        assembly.position.set(-center.x, -bbox.min.y + this.baseOffsetY, -center.z);
        const targetY = height * 0.52 + this.baseOffsetY;
        const dist = Math.max(1.8, height * 1.55);
        this.camera.position.set(dist * 0.62, targetY + height * 0.22, dist);
        this.camera.lookAt(0, targetY, 0);
        if (this.controls) {
          this.controls.target.set(0, targetY, 0);
          this.controls.update();
        }
      }
      this.astronautGroup.add(assembly);
    }

    if (skin !== undefined) {
      this.setSkin(skin);
    }
  }

  public setSkin(skin: PlayerSkinAsset | null): void {
    if (this.disposed) return;
    this.revokeSkinBlobUrl();
    if (this.currentTexture) {
      this.currentTexture.dispose();
      this.currentTexture = null;
    }

    if (!skin || skin.bytes.byteLength === 0) {
      this.currentSkinPath = null;
      this.applyTextureToMaterials(null);
      return;
    }

    this.currentSkinPath = skin.path;
    const ext = skin.path.split('.').pop()?.toLowerCase() ?? '';

    if (ext === 'png') {
      try {
        const dec = decodePng(skin.bytes);
        const tex = makePixelDataTexture(
          decodePngToRgba(skin.bytes, dec.width, dec.height),
          dec.width,
          dec.height,
        );
        this.currentTexture = tex;
        this.applyTextureToMaterials(tex);
        return;
      } catch {
        // Fall back to Blob URL loader below if fast-png cannot decode this PNG.
      }
    }

    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const copy = new Uint8Array(skin.bytes.byteLength);
      copy.set(skin.bytes);
      const blob = new Blob([copy], { type: skinMimeForPath(skin.path) });
      const blobUrl = URL.createObjectURL(blob);
      this.activeSkinBlobUrl = blobUrl;

      if (typeof Image !== 'undefined') {
        try {
          const texLoader = new THREE.TextureLoader();
          const tex = texLoader.load(blobUrl, (loaded) => {
            if (this.disposed || this.activeSkinBlobUrl !== blobUrl) {
              loaded.dispose();
              return;
            }
            loaded.magFilter = THREE.NearestFilter;
            loaded.minFilter = THREE.NearestFilter;
            loaded.colorSpace = THREE.SRGBColorSpace;
            loaded.needsUpdate = true;
          });
          tex.magFilter = THREE.NearestFilter;
          tex.minFilter = THREE.NearestFilter;
          tex.colorSpace = THREE.SRGBColorSpace;
          this.currentTexture = tex;
          this.applyTextureToMaterials(tex);
        } catch {
          this.applyTextureToMaterials(null);
        }
      }
    }
  }

  private applyTextureToMaterials(tex: THREE.Texture | null): void {
    for (const mat of this.materials) {
      mat.map = tex;
      mat.color.setHex(tex ? 0xffffff : 0xdcdce0);
      mat.needsUpdate = true;
    }
  }

  private revokeSkinBlobUrl(): void {
    if (this.activeSkinBlobUrl) {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try {
          URL.revokeObjectURL(this.activeSkinBlobUrl);
        } catch {
          // Ignore invalid blob URL errors in test stubs.
        }
      }
      this.activeSkinBlobUrl = null;
    }
  }

  private clearAstronautMeshes(): void {
    while (this.astronautGroup.children.length > 0) {
      const child = this.astronautGroup.children[0]!;
      this.astronautGroup.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            mat?.dispose();
          }
        }
      });
    }
    this.materials = [];
    this.partMeshCount = 0;
  }

  private resize(): void {
    if (!this.renderer) return;
    const width = Math.max(10, this.container.clientWidth || 280);
    const height = Math.max(10, this.container.clientHeight || 220);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private startLoop(): void {
    if (typeof requestAnimationFrame !== 'function') return;
    const animate = () => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(animate);
      const now = typeof performance !== 'undefined' ? performance.now() : this.lastTime + 16;
      const dt = Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.animTimer += dt;
      this.astronautGroup.position.y = Math.sin(this.animTimer * 2.1) * 0.03;
      this.controls?.update();
      if (this.renderer) {
        this.renderer.render(this.scene, this.camera);
      }
    };
    this.rafId = requestAnimationFrame(animate);
  }

  public destroy(): void {
    this.dispose();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    untrackPreview(this);
    if (this.rafId && typeof cancelAnimationFrame === 'function') {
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
    this.revokeSkinBlobUrl();
    if (this.currentTexture) {
      this.currentTexture.dispose();
      this.currentTexture = null;
    }
    this.clearAstronautMeshes();
    disposeThreeScene(this.scene);
    if (this.renderer) {
      disposeRenderer(this.renderer);
      this.renderer = null;
    }
    if (this.stubEl) {
      this.stubEl.remove();
      this.stubEl = null;
    }
  }
}
