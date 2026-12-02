// Offscreen 3D isometric thumbnail renderer shared across Mod Pack, 3D Studio, and Ship Builder.
import * as THREE from 'three';
import { decode as decodePng } from 'fast-png';
import {
  compileProjectMeshData,
  flattenTextureSlots,
  decodePngToRgba,
  layerHasPixels,
  type StudioProject,
  isProjectGlass,
} from '../core/model-studio';
import { resolveFaceTexture, type CubeFace } from '../core/blocks';
import { blockCellSize, flatPanelSize, makeGlassTranslucent } from '../core/block-shapes';
import { findTextureBytes, makePixelDataTexture } from './preview/preview-utils';

const FACE_ORDER: CubeFace[] = ['Right', 'Left', 'Up', 'Down', 'Forward', 'Back'];

class BlockThumbCache {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(34, 1, 0.1, 20);
  private cache = new Map<string, string>();
  private decodedFaceCache = new Map<Uint8Array, { width: number; height: number; rgba: Uint8Array }>();
  private failed = false;
  private bank = new Map<string, Uint8Array>();
  private emBank = new Map<string, Uint8Array>();
  private bankVersion = 0;

  /** Textures of the opened GameSet; plain cubes then render each face with its own full image. */
  setTextureBank(bank: Map<string, Uint8Array>, emissions?: Map<string, Uint8Array>): void {
    if (this.bank === bank && (!emissions || this.emBank === emissions)) return;
    this.bank = bank;
    if (emissions) this.emBank = emissions;
    this.bankVersion++;
    this.cache.clear();
    this.decodedFaceCache.clear();
  }

  private faceTex(raw: Uint8Array | null, glass = false): THREE.DataTexture | null {
    if (!raw) return null;
    try {
      let decoded = this.decodedFaceCache.get(raw);
      if (!decoded) {
        const info = decodePng(raw);
        const rgba = decodePngToRgba(raw, info.width, info.height);
        decoded = { width: info.width, height: info.height, rgba };
        if (this.decodedFaceCache.size >= 512) {
          const oldest = this.decodedFaceCache.keys().next().value;
          if (oldest) this.decodedFaceCache.delete(oldest);
        }
        this.decodedFaceCache.set(raw, decoded);
      }
      return makePixelDataTexture(
        glass ? makeGlassTranslucent(decoded.rgba, decoded.width, decoded.height) : decoded.rgba,
        decoded.width,
        decoded.height,
      );
    } catch {
      return null;
    }
  }

  /** Fits the isometric camera around `obj`'s 3D bounding box so zero corners ever clip the PNG edges. */
  private fitCameraToObject(obj: THREE.Object3D, margin = 1.16): void {
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const dir = new THREE.Vector3(1.55, 1.25, 1.68).normalize();
    const worldUp = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(worldUp, dir).normalize();
    const up = new THREE.Vector3().crossVectors(dir, right).normalize();
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);

    const xs = [box.min.x, box.max.x];
    const ys = [box.min.y, box.max.y];
    const zs = [box.min.z, box.max.z];
    let dist = 1.2;
    const corner = new THREE.Vector3();
    for (const x of xs) {
      for (const y of ys) {
        for (const z of zs) {
          corner.set(x - center.x, y - center.y, z - center.z);
          const rx = Math.abs(corner.dot(right));
          const ry = Math.abs(corner.dot(up));
          const rz = corner.dot(dir);
          const needed = rz + (Math.max(rx, ry) * margin) / tanHalf;
          if (needed > dist) dist = needed;
        }
      }
    }
    this.camera.position.copy(center).addScaledVector(dir, dist);
    this.camera.lookAt(center);
    this.camera.updateMatrixWorld();
  }

  private renderCubeThumb(p: StudioProject, r: THREE.WebGLRenderer, fitForExport = false): string | null {
    const textures = p.meta.textures as Parameters<typeof resolveFaceTexture>[0];
    const names = FACE_ORDER.map((f) => resolveFaceTexture(textures, f, 'Active'));
    if (!names.some((n) => n && findTextureBytes(this.bank, n))) return null;
    const created: THREE.Texture[] = [];
    const glass = isProjectGlass(p);
    const flat = flatPanelSize(p.meta);
    // Flat panels: canvas (Up/Forward) on the front face, edge texture elsewhere.
    if (flat) {
      const canvas = resolveFaceTexture(textures, 'Up', 'Active') ?? resolveFaceTexture(textures, 'Forward', 'Active');
      const edge = resolveFaceTexture(textures, 'All', 'Active') ?? resolveFaceTexture(textures, 'Down', 'Active');
      names[0] = names[1] = names[2] = names[3] = names[5] = edge;
      names[4] = canvas ?? edge;
    }
    const mats = names.map((n) => {
      const map = n ? this.faceTex(findTextureBytes(this.bank, n), glass) : null;
      const em = n ? this.faceTex(findTextureBytes(this.emBank, n)) : null;
      if (map) created.push(map);
      if (em) created.push(em);
      return new THREE.MeshStandardMaterial({
        ...(map ? { map } : { color: 0x64748b }),
        ...(em ? { emissiveMap: em, emissive: new THREE.Color(0xffffff), emissiveIntensity: 1 } : {}),
        roughness: 0.78,
        metalness: 0.14,
        ...(glass ? { transparent: true, depthWrite: false, alphaTest: 0.02 } : {}),
      });
    });
    // Real proportions: multi-cell blocks (2x2x1 doors, 2x3x2 machines) and thin frames, scaled to fit the tile.
    const cells = blockCellSize(p.meta);
    const dims = flat ? [flat.width, flat.height, flat.depth] : [cells.x, cells.y, cells.z];
    const m = Math.max(...dims);
    const geo = new THREE.BoxGeometry(dims[0]! / m, dims[1]! / m, dims[2]! / m);
    const mesh = new THREE.Mesh(geo, mats);
    this.scene.add(mesh);
    if (fitForExport) this.fitCameraToObject(mesh, 1.16);
    r.render(this.scene, this.camera);
    const url = r.domElement.toDataURL('image/png');
    this.scene.remove(mesh);
    geo.dispose();
    mats.forEach((m) => m.dispose());
    created.forEach((t) => t.dispose());
    return url;
  }

  private ensureRenderer(): THREE.WebGLRenderer | null {
    if (this.failed) return null;
    if (this.renderer) return this.renderer;
    try {
      const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
      r.setSize(64, 64, false);
      r.setPixelRatio(1);
      r.setClearColor(0x000000, 0);
      this.camera.position.set(1.55, 1.25, 1.68);
      this.camera.lookAt(0, 0, 0);
      this.scene.add(new THREE.AmbientLight(0xffffff, 1.55));
      const key = new THREE.DirectionalLight(0xffffff, 1.85);
      key.position.set(2.5, 3.5, 2.2);
      this.scene.add(key);
      const rim = new THREE.DirectionalLight(0x88a8d8, 0.7);
      rim.position.set(-2, -1, -2);
      this.scene.add(rim);
      this.renderer = r;
      return r;
    } catch {
      this.failed = true;
      return null;
    }
  }

  private signature(p: StudioProject): string {
    const tex = p.texture.on;
    let sum = p.elements.length * 131 + p.texture.width * 17;
    const stride = Math.max(1, Math.floor(tex.length / 48));
    for (let i = 0; i < tex.length; i += stride) sum = ((sum * 31) ^ tex[i]!) >>> 0;
    for (const el of p.elements) {
      sum = ((sum * 33) ^ Math.round((el.pivot[0] + el.pivot[1] + el.pivot[2]) * 100)) >>> 0;
    }
    const tx = JSON.stringify(p.meta.textures ?? '') + JSON.stringify(p.meta.size ?? '') + (p.meta.rawType ?? '') + (p.meta.isTransparent ? 't' : '') + (p.meta.modelObj ? 'm' : '');
    let th = 0;
    for (let i = 0; i < tx.length; i++) th = ((th * 31) ^ tx.charCodeAt(i)) >>> 0;
    return `${p.meta.blockId}:${sum}:${th}:${this.bankVersion}`;
  }

  invalidate(blockId?: string): void {
    if (!blockId) {
      this.cache.clear();
      return;
    }
    const prefix = `${blockId}:`;
    for (const k of this.cache.keys()) {
      if (k.startsWith(prefix)) this.cache.delete(k);
    }
  }

  /** Returns an already-cached thumbnail data URL in O(1), or null on cache miss without triggering WebGL work. */
  peekProjectThumb(pIn: StudioProject): string | null {
    const key = this.signature(pIn);
    return this.cache.get(key) ?? null;
  }

  renderProjectThumb(pIn: StudioProject): string {
    const key = this.signature(pIn);
    const hit = this.cache.get(key);
    if (hit) return hit;
    const p = flattenTextureSlots(pIn);

    const r = this.ensureRenderer();
    if (!r) return '';

    const isCube = !p.meta.modelObj && (flatPanelSize(p.meta) !== null || (p.elements.length === 1 && p.elements[0]?.kind === 'box'));
    if (isCube) {
      const cubeUrl = this.renderCubeThumb(p, r);
      if (cubeUrl) {
        this.remember(key, cubeUrl);
        return cubeUrl;
      }
    }

    const { width, height, on, em } = p.texture;
    const texOn = new THREE.DataTexture(on, width, height, THREE.RGBAFormat);
    texOn.magFilter = THREE.NearestFilter;
    texOn.minFilter = THREE.NearestFilter;
    texOn.flipY = true;
    texOn.colorSpace = THREE.SRGBColorSpace;
    texOn.needsUpdate = true;

    const hasEm = layerHasPixels(p.texture, 'em');
    let texEm: THREE.DataTexture | null = null;
    if (hasEm) {
      texEm = new THREE.DataTexture(em, width, height, THREE.RGBAFormat);
      texEm.magFilter = THREE.NearestFilter;
      texEm.minFilter = THREE.NearestFilter;
      texEm.flipY = true;
      texEm.colorSpace = THREE.SRGBColorSpace;
      texEm.needsUpdate = true;
    }

    const compiled = compileProjectMeshData(p);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(compiled.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(compiled.normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(compiled.uvs, 2));

    const mat = new THREE.MeshStandardMaterial({
      map: texOn,
      emissiveMap: texEm,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: texEm ? 1.0 : 0,
      roughness: 0.78,
      metalness: 0.14,
      alphaTest: 0.15,
    });

    const mesh = new THREE.Mesh(geo, mat);
    this.scene.add(mesh);
    r.render(this.scene, this.camera);
    const url = r.domElement.toDataURL('image/png');
    this.scene.remove(mesh);
    geo.dispose();
    mat.dispose();
    texOn.dispose();
    texEm?.dispose();

    this.remember(key, url);
    return url;
  }

  /**
   * Renders a crisp high-resolution transparent PNG (default 600x600) for Wiki Infoboxes / documentation.
   * Restores the offscreen renderer to 64x64 immediately afterwards.
   */
  renderHighResPng(pIn: StudioProject, size = 512): string | null {
    const p = flattenTextureSlots(pIn);
    const r = this.ensureRenderer();
    if (!r) return null;
    r.setSize(size, size, false);
    try {
      const isCube = !p.meta.modelObj && (flatPanelSize(p.meta) !== null || (p.elements.length === 1 && p.elements[0]?.kind === 'box'));
      if (isCube) {
        const cubeUrl = this.renderCubeThumb(p, r, true);
        if (cubeUrl) return cubeUrl;
      }

      const { width, height, on, em } = p.texture;
      const texOn = new THREE.DataTexture(on, width, height, THREE.RGBAFormat);
      texOn.magFilter = THREE.NearestFilter;
      texOn.minFilter = THREE.NearestFilter;
      texOn.flipY = true;
      texOn.colorSpace = THREE.SRGBColorSpace;
      texOn.needsUpdate = true;

      const hasEm = layerHasPixels(p.texture, 'em');
      let texEm: THREE.DataTexture | null = null;
      if (hasEm) {
        texEm = new THREE.DataTexture(em, width, height, THREE.RGBAFormat);
        texEm.magFilter = THREE.NearestFilter;
        texEm.minFilter = THREE.NearestFilter;
        texEm.flipY = true;
        texEm.colorSpace = THREE.SRGBColorSpace;
        texEm.needsUpdate = true;
      }

      const compiled = compileProjectMeshData(p);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(compiled.positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(compiled.normals, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(compiled.uvs, 2));

      const mat = new THREE.MeshStandardMaterial({
        map: texOn,
        emissiveMap: texEm,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: texEm ? 1.0 : 0,
        roughness: 0.78,
        metalness: 0.14,
        alphaTest: 0.15,
      });

      const mesh = new THREE.Mesh(geo, mat);
      this.scene.add(mesh);
      this.fitCameraToObject(mesh, 1.16);
      r.render(this.scene, this.camera);
      const url = r.domElement.toDataURL('image/png');
      this.scene.remove(mesh);
      geo.dispose();
      mat.dispose();
      texOn.dispose();
      texEm?.dispose();
      return url;
    } finally {
      this.camera.position.set(1.55, 1.25, 1.68);
      this.camera.lookAt(0, 0, 0);
      this.camera.updateMatrixWorld();
      r.setSize(64, 64, false);
    }
  }

  private remember(key: string, url: string): void {
    this.cache.set(key, url);
    if (this.cache.size > 1024) this.cache.delete(this.cache.keys().next().value as string);
  }
}

export const blockThumbCache = new BlockThumbCache();
