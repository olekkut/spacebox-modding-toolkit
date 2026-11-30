import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { decode as decodePng } from 'fast-png';
import { decodePngToRgba } from '../../core/model-studio';
import type { ItemJSON, PictureItemJSON } from '../../core/items';
import { safeCreateRenderer, disposeThreeScene, createDefaultLights, makePixelDataTexture, disposeRenderer, trackPreview, untrackPreview } from './preview-utils';
import { trackRenderer } from '../components/graphics-prefs';

export interface ItemPreviewOptions {
  autoRotate?: boolean;
}

export class ItemPreview {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private stubEl: HTMLElement | null = null;
  private scene: THREE.Scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private currentMesh: THREE.Object3D | null = null;
  private pointLight: THREE.PointLight | null = null;
  private rafId = 0;
  private autoRotate = true;
  private createdBlobUrls: string[] = [];

  constructor(container: HTMLElement, options: ItemPreviewOptions = {}) {
    this.container = container;
    this.autoRotate = options.autoRotate ?? true;

    this.scene.background = new THREE.Color(0x141416);
    createDefaultLights(this.scene);

    this.pointLight = new THREE.PointLight(0xffffff, 0, 10);
    this.pointLight.position.set(0, 0, 2);
    this.scene.add(this.pointLight);

    const width = Math.max(10, container.clientWidth || 300);
    const height = Math.max(10, container.clientHeight || 300);
    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.05, 50);
    this.camera.position.set(0, 0, 2.5);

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
      this.controls.autoRotateSpeed = 2.0;

      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(this.container);
      }

      this.startLoop();
    } else {
      const stub = document.createElement('div');
      stub.className = 'preview-stub';
      stub.style.display = 'flex';
      stub.style.alignItems = 'center';
      stub.style.justifyContent = 'center';
      stub.style.width = '100%';
      stub.style.height = '100%';
      stub.style.color = '#64748b';
      stub.style.fontSize = '12px';
      stub.textContent = '3D Item Viewport (WebGL fallback)';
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

  public get isAutoRotating(): boolean {
    return this.autoRotate;
  }

  public setItem(item: ItemJSON, spriteBytes?: Uint8Array, modelObjText?: string): void {
    if (this.currentMesh) {
      this.scene.remove(this.currentMesh);
      this.currentMesh.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Line || obj instanceof THREE.Points) {
          obj.geometry?.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (!mat) continue;
            if ('map' in mat && mat.map && typeof (mat.map as THREE.Texture).dispose === 'function') {
              (mat.map as THREE.Texture).dispose();
            }
            mat.dispose();
          }
        }
      });
      this.currentMesh = null;
    }

    if (item.GlowColor && this.pointLight) {
      this.pointLight.color.setRGB(item.GlowColor.r / 255, item.GlowColor.g / 255, item.GlowColor.b / 255);
      this.pointLight.intensity = 1.2;
    } else if (this.pointLight) {
      this.pointLight.intensity = 0;
    }

    if (item.Type === 'picture') {
      this.currentMesh = this.buildPictureFrame(item, spriteBytes);
    } else if (modelObjText) {
      this.currentMesh = this.buildObjModel(modelObjText, item, spriteBytes);
    } else {
      this.currentMesh = this.buildExtrudedSpriteMesh(item, spriteBytes);
    }

    if (this.currentMesh) {
      this.scene.add(this.currentMesh);
    }
  }

  public setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled;
    if (this.controls) {
      this.controls.autoRotate = enabled;
    }
  }

  public resetCamera(): void {
    this.camera.position.set(0, 0, 2.5);
    this.camera.lookAt(0, 0, 0);
    if (this.controls) {
      this.controls.target.set(0, 0, 0);
      this.controls.update();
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
    animate();
  }

  private buildExtrudedSpriteMesh(item: ItemJSON, spriteBytes?: Uint8Array): THREE.Mesh {
    let width = 16;
    let height = 16;
    let rgbaData: Uint8Array;

    if (spriteBytes && spriteBytes.length > 0) {
      try {
        const decoded = decodePng(spriteBytes);
        width = decoded.width;
        height = decoded.height;
        rgbaData = decodePngToRgba(spriteBytes, width, height);
      } catch {
        rgbaData = this.generateFallbackSprite(width, height);
      }
    } else {
      rgbaData = this.generateFallbackSprite(width, height);
    }

    const tex = makePixelDataTexture(rgbaData, width, height);

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];

    const scale = 1.0 / Math.max(width, height);
    const modelDepth = typeof item.ModelDepth === 'number' && item.ModelDepth > 0 ? item.ModelDepth : 1.0;
    const depth = modelDepth * scale;
    const halfD = depth / 2;

    const isSolid = (x: number, y: number) => {
      if (x < 0 || x >= width || y < 0 || y >= height) return false;
      return rgbaData[(y * width + x) * 4 + 3]! > 20;
    };

    const addQuad = (
      p0: [number, number, number],
      p1: [number, number, number],
      p2: [number, number, number],
      p3: [number, number, number],
      norm: [number, number, number],
      uv0: [number, number],
      uv1: [number, number],
      uv2: [number, number],
      uv3: [number, number]
    ) => {
      // Triangle 1: p0, p1, p2
      positions.push(...p0, ...p1, ...p2);
      normals.push(...norm, ...norm, ...norm);
      uvs.push(...uv0, ...uv1, ...uv2);
      // Triangle 2: p0, p2, p3
      positions.push(...p0, ...p2, ...p3);
      normals.push(...norm, ...norm, ...norm);
      uvs.push(...uv0, ...uv2, ...uv3);
    };

    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        if (!isSolid(px, py)) continue;

        const x0 = px * scale - (width * scale) / 2;
        const x1 = x0 + scale;
        // Flip y so py=0 is top
        const y0 = (height - 1 - py) * scale - (height * scale) / 2;
        const y1 = y0 + scale;

        const u0 = px / width;
        const u1 = (px + 1) / width;
        const v0 = (height - 1 - py) / height;
        const v1 = (height - py) / height;

        // Front face (+Z)
        addQuad(
          [x0, y0, halfD],
          [x1, y0, halfD],
          [x1, y1, halfD],
          [x0, y1, halfD],
          [0, 0, 1],
          [u0, v0],
          [u1, v0],
          [u1, v1],
          [u0, v1]
        );

        // Back face (-Z)
        addQuad(
          [x1, y0, -halfD],
          [x0, y0, -halfD],
          [x0, y1, -halfD],
          [x1, y1, -halfD],
          [0, 0, -1],
          [u1, v0],
          [u0, v0],
          [u0, v1],
          [u1, v1]
        );

        const midU = (u0 + u1) / 2;
        const midV = (v0 + v1) / 2;

        // Top edge (+Y)
        if (!isSolid(px, py - 1)) {
          addQuad(
            [x0, y1, halfD],
            [x1, y1, halfD],
            [x1, y1, -halfD],
            [x0, y1, -halfD],
            [0, 1, 0],
            [midU, midV],
            [midU, midV],
            [midU, midV],
            [midU, midV]
          );
        }

        // Bottom edge (-Y)
        if (!isSolid(px, py + 1)) {
          addQuad(
            [x0, y0, -halfD],
            [x1, y0, -halfD],
            [x1, y0, halfD],
            [x0, y0, halfD],
            [0, -1, 0],
            [midU, midV],
            [midU, midV],
            [midU, midV],
            [midU, midV]
          );
        }

        // Left edge (-X)
        if (!isSolid(px - 1, py)) {
          addQuad(
            [x0, y0, -halfD],
            [x0, y0, halfD],
            [x0, y1, halfD],
            [x0, y1, -halfD],
            [-1, 0, 0],
            [midU, midV],
            [midU, midV],
            [midU, midV],
            [midU, midV]
          );
        }

        // Right edge (+X)
        if (!isSolid(px + 1, py)) {
          addQuad(
            [x1, y0, halfD],
            [x1, y0, -halfD],
            [x1, y1, -halfD],
            [x1, y1, halfD],
            [1, 0, 0],
            [midU, midV],
            [midU, midV],
            [midU, midV],
            [midU, midV]
          );
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));

    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.65,
      metalness: 0.15,
      alphaTest: 0.1,
    });

    if (item.GlowColor) {
      mat.emissive = new THREE.Color(item.GlowColor.r / 255, item.GlowColor.g / 255, item.GlowColor.b / 255);
      mat.emissiveIntensity = 0.85;
    }

    return new THREE.Mesh(geo, mat);
  }

  private buildPictureFrame(item: ItemJSON, pictureBytes?: Uint8Array): THREE.Group {
    const group = new THREE.Group();
    const picItem = item as PictureItemJSON;
    const width = Math.min(4, Math.max(1, typeof picItem.Width === 'number' ? picItem.Width : 1));
    const height = Math.min(4, Math.max(1, typeof picItem.Height === 'number' ? picItem.Height : 1));

    // Outer frame: Box
    const frameThickness = 0.08;
    const frameDepth = 0.06;
    const frameGeo = new THREE.BoxGeometry(width + frameThickness * 2, height + frameThickness * 2, frameDepth);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x3d2314, // dark wood
      roughness: 0.8,
      metalness: 0.1,
    });
    const frameMesh = new THREE.Mesh(frameGeo, frameMat);
    group.add(frameMesh);

    // Canvas face
    let tex: THREE.DataTexture;
    if (pictureBytes && pictureBytes.length > 0) {
      try {
        const decoded = decodePng(pictureBytes);
        tex = makePixelDataTexture(decodePngToRgba(pictureBytes, decoded.width, decoded.height), decoded.width, decoded.height);
      } catch {
        tex = makePixelDataTexture(this.generateFallbackSprite(32, 32), 32, 32);
      }
    } else {
      tex = makePixelDataTexture(this.generateFallbackSprite(32, 32), 32, 32);
    }

    const canvasGeo = new THREE.PlaneGeometry(width, height);
    const canvasMat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.9,
      metalness: 0.05,
    });
    const canvasMesh = new THREE.Mesh(canvasGeo, canvasMat);
    canvasMesh.position.z = frameDepth / 2 + 0.005;
    group.add(canvasMesh);

    return group;
  }

  private buildObjModel(objText: string, item: ItemJSON, textureBytes?: Uint8Array): THREE.Group {
    const loader = new OBJLoader();
    let objGroup: THREE.Group;
    try {
      objGroup = loader.parse(objText);
    } catch {
      return new THREE.Group();
    }

    let texture: THREE.DataTexture | null = null;
    if (textureBytes && textureBytes.length > 0) {
      try {
        const decoded = decodePng(textureBytes);
        texture = makePixelDataTexture(decodePngToRgba(textureBytes, decoded.width, decoded.height), decoded.width, decoded.height);
      } catch {
        texture = null;
      }
    }

    const bbox = new THREE.Box3().setFromObject(objGroup);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    bbox.getSize(size);
    bbox.getCenter(center);

    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const scaleFactor = 1.0 / maxDim;

    objGroup.position.sub(center);
    objGroup.scale.multiplyScalar(scaleFactor);

    objGroup.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.material = new THREE.MeshStandardMaterial({
          map: texture,
          color: texture ? 0xffffff : 0xcccccc,
          roughness: 0.6,
          metalness: 0.2,
        });
        if (item.GlowColor) {
          child.material.emissive = new THREE.Color(
            item.GlowColor.r / 255,
            item.GlowColor.g / 255,
            item.GlowColor.b / 255
          );
          child.material.emissiveIntensity = 0.85;
        }
      }
    });

    const root = new THREE.Group();
    root.add(objGroup);
    return root;
  }

  private generateFallbackSprite(w: number, h: number): Uint8Array {
    const buf = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        // Draw a diamond shape
        const cx = w / 2;
        const cy = h / 2;
        const dist = Math.abs(x - cx) + Math.abs(y - cy);
        if (dist <= w / 2 - 1) {
          buf[idx] = 78; // R
          buf[idx + 1] = 154; // G
          buf[idx + 2] = 224; // B
          buf[idx + 3] = 255; // A
        } else {
          buf[idx + 3] = 0;
        }
      }
    }
    return buf;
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
