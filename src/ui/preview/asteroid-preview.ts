import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { AsteroidConfig } from '../../core/generation';
import { generateAsteroidBlocks, type AsteroidBlocksResult, type AsteroidVoxelJson } from '../../core/asteroid-voxels';
import { globalProgress } from '../../core/async-progress';
import { safeCreateRenderer, disposeThreeScene, createDefaultLights, disposeRenderer, trackPreview, untrackPreview } from './preview-utils';
import { trackRenderer } from '../components/graphics-prefs';

export interface AsteroidPreviewOptions {
  autoRotate?: boolean;
}

export class AsteroidPreview {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private currentMeshGroup: THREE.Group | null = null;
  private rafId = 0;
  private autoRotate = true;
  private isWireframe = false;
  private isCutaway = false;
  private seed = 1337;
  private currentAsteroid: AsteroidConfig | null = null;
  private currentBlocks: AsteroidBlocksResult | null = null;
  private clipPlane: THREE.Plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
  private stubEl: HTMLElement | null = null;

  constructor(container: HTMLElement, options: AsteroidPreviewOptions = {}) {
    this.container = container;
    this.autoRotate = options.autoRotate ?? true;

    this.scene.background = new THREE.Color(0x141416);
    createDefaultLights(this.scene);

    const width = Math.max(10, container.clientWidth || 300);
    const height = Math.max(10, container.clientHeight || 300);
    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    this.camera.position.set(24, 18, 24);

    this.renderer = safeCreateRenderer();
    if (this.renderer) trackPreview(this, () => this.container);
    if (this.renderer) {
      this.renderer.setSize(width, height);
      trackRenderer(this.renderer);
      this.renderer.localClippingEnabled = true;
      this.container.appendChild(this.renderer.domElement);

      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.05;
      this.controls.autoRotate = this.autoRotate;
      this.controls.autoRotateSpeed = 1.0;

      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(this.container);
      }

      this.startLoop();
    } else {
      const stub = document.createElement('div');
      stub.className = 'preview-stub asteroid-preview-stub';
      stub.style.display = 'flex';
      stub.style.alignItems = 'center';
      stub.style.justifyContent = 'center';
      stub.style.width = '100%';
      stub.style.height = '100%';
      stub.style.color = '#64748b';
      stub.style.fontSize = '12px';
      stub.textContent = '3D Asteroid Viewport (WebGL fallback)';
      this.stubEl = stub;
      this.container.appendChild(stub);
    }
  }

  /** Moves the live viewport into a freshly rendered container without recreating the WebGL context. */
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

  public get wireframe(): boolean {
    return this.isWireframe;
  }

  public get cutaway(): boolean {
    return this.isCutaway;
  }

  /** Generates the asteroid (radius = its MinRadius) with the game's generator and shows it. */
  public setAsteroid(asteroid: AsteroidConfig, seed?: number): void {
    this.currentAsteroid = asteroid;
    if (seed !== undefined) this.seed = seed;
    this.currentBlocks = null;
    this.rebuildAsteroid();
  }

  /** Shows an asteroid that was already generated (the panel generates once and shares the result). */
  public setBlocks(result: AsteroidBlocksResult): void {
    this.currentBlocks = result;
    this.rebuildAsteroid();
  }

  public setSeed(seed: number): void {
    this.seed = seed;
    if (this.currentAsteroid) {
      this.rebuildAsteroid();
    }
  }

  public setWireframe(enabled: boolean): void {
    this.isWireframe = enabled;
    if (this.currentMeshGroup) {
      this.currentMeshGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            m.wireframe = this.isWireframe;
          }
        }
      });
    }
  }

  public setCutaway(enabled: boolean): void {
    this.isCutaway = enabled;
    if (this.renderer) {
      this.renderer.clippingPlanes = this.isCutaway ? [this.clipPlane] : [];
    }
    if (this.currentMeshGroup) {
      this.currentMeshGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            m.clippingPlanes = this.isCutaway ? [this.clipPlane] : [];
            m.clipShadows = true;
          }
        }
      });
    }
  }

  public setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled;
    if (this.controls) {
      this.controls.autoRotate = enabled;
    }
  }

  private rebuildAsteroid(): void {
    if (this.currentMeshGroup) {
      this.scene.remove(this.currentMeshGroup);
      this.currentMeshGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) m?.dispose();
        }
      });
      this.currentMeshGroup = null;
    }

    if (!this.currentBlocks && !this.currentAsteroid) return;
    const reporter = globalProgress.beginTask({
      id: 'asteroid-preview-mesh',
      label: 'Meshing 3D asteroid',
      progress: 0,
      scope: 'viewport',
      targetId: 'mh-sec-generation',
    });
    try {
      if (!this.renderer) {
        reporter.update(100, 'Viewport stub ready');
        return;
      }
      let res = this.currentBlocks;
      if (!res) {
        if (!this.currentAsteroid) return;
        const a = this.currentAsteroid as unknown as AsteroidVoxelJson;
        const targetRadius = Math.max(2, Math.round(Number(a.MinRadius) || 16));
        reporter.update(15, `Generating voxels (r=${targetRadius})`);
        res = generateAsteroidBlocks(a, targetRadius, this.seed);
        this.currentBlocks = res;
      }
      const group = new THREE.Group();
      const { min, size, palette, data } = res.volume;
      const at = (x: number, y: number, z: number) =>
        x < 0 || y < 0 || z < 0 || x >= size || y >= size || z >= size ? 0 : data[x + y * size + z * size * size]!;
      // Only cells that can be seen: a face open to air, or the z = 0 slice the cutaway plane exposes.
      const cells = new Map<number, number[]>();
      const reportStride = Math.max(1, Math.floor(size / 4));
      for (let z = 0; z < size; z++) {
        const onCut = Math.abs(z + min) <= 1;
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const b = at(x, y, z);
            if (!b) continue;
            const open = onCut || !at(x + 1, y, z) || !at(x - 1, y, z) || !at(x, y + 1, z) || !at(x, y - 1, z) || !at(x, y, z + 1) || !at(x, y, z - 1);
            if (!open) continue;
            let list = cells.get(b);
            if (!list) cells.set(b, (list = []));
            list.push(x + min, y + min, z + min);
          }
        }
        if ((z + 1) % reportStride === 0 || z + 1 === size) {
          reporter.update(20 + Math.round(((z + 1) / Math.max(1, size)) * 60), `Culling exposed faces (${z + 1}/${size})`);
        }
      }
      reporter.update(85, 'Building instanced meshes');
      const boxGeo = new THREE.BoxGeometry(0.98, 0.98, 0.98);
      const dummy = new THREE.Object3D();
      for (const [b, pos] of cells) {
        const name = palette[b] ?? '';
        const mat = new THREE.MeshStandardMaterial({
          color: asteroidBlockColor(name),
          roughness: /ore/.test(name) ? 0.35 : 0.85,
          metalness: /ore/.test(name) ? 0.55 : 0.05,
          wireframe: this.isWireframe,
          clippingPlanes: this.isCutaway ? [this.clipPlane] : [],
        });
        const n = pos.length / 3;
        const mesh = new THREE.InstancedMesh(boxGeo, mat, n);
        for (let i = 0; i < n; i++) {
          dummy.position.set(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
        group.add(mesh);
      }

      this.scene.add(group);
      this.currentMeshGroup = group;

      // Frame the camera on the generated asteroid.
      const maxR = Math.max(4, res.radius);
      this.camera.far = Math.max(100, maxR * 12);
      this.camera.updateProjectionMatrix();
      this.camera.position.set(maxR * 1.8, maxR * 1.4, maxR * 1.8);
      this.controls?.target.set(0, 0, 0);
      this.controls?.update();
      reporter.update(100, 'Done');
    } finally {
      reporter.finish();
    }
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
  }
}

/** Display colour for an asteroid block id (rock shades, icy blues, distinct ore colours). */
export function asteroidBlockColor(fullId: string): number {
  const id = fullId.includes(':') ? fullId.slice(fullId.indexOf(':') + 1) : fullId;
  const known: Record<string, number> = {
    light_rock: 0x8a8378, medium_rock: 0x6b655d, heavy_rock: 0x4a4641, cobaltite_rock: 0x4d5f7a,
    ice_rock: 0xa9cfe6, dense_ice_rock: 0x6fa3c9, aluminium_ore: 0xc9ccd2, iron_ore: 0xb5654a,
    titanium_ore: 0x7f8fb3, thulium_ore: 0x6fc29a, uranium_ore: 0x8be04e, obscurium_ore: 0x9b59d0,
  };
  if (known[id] !== undefined) return known[id]!;
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) | 0;
  const c = new THREE.Color().setHSL(((h >>> 0) % 360) / 360, /ore/.test(id) ? 0.6 : 0.12, /ice/.test(id) ? 0.7 : 0.45);
  return c.getHex();
}
