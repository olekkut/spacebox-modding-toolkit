import * as THREE from 'three';
import { graphicsAntialias } from '../components/graphics-prefs';

/**
 * Creates a THREE.WebGLRenderer safely, catching WebGL unsupported / headless errors.
 * Returns null if WebGL is unavailable (e.g. in headless Node.js/Vitest tests).
 */
export function safeCreateRenderer(
  opts: THREE.WebGLRendererParameters = { alpha: true, antialias: graphicsAntialias(), preserveDrawingBuffer: true }
): THREE.WebGLRenderer | null {
  try {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return null;
    }
    // Browsers allow ~16 contexts per tab. Free contexts held by previews that are not on screen before adding one.
    if (trackedPreviews.size >= MAX_LIVE_PREVIEWS) releaseHiddenPreviews();
    while (trackedPreviews.size >= MAX_LIVE_PREVIEWS) {
      const oldest = trackedPreviews.keys().next().value as TrackedPreview | undefined;
      if (!oldest) break;
      oldest.dispose();
    }
    const canvas = document.createElement('canvas');
    const ctxAttrs: WebGLContextAttributes = {
      alpha: opts.alpha ?? true,
      antialias: opts.antialias ?? true,
      preserveDrawingBuffer: opts.preserveDrawingBuffer ?? true,
    };
    const gl = canvas.getContext('webgl2', ctxAttrs) || canvas.getContext('webgl', ctxAttrs) || canvas.getContext('experimental-webgl', ctxAttrs);
    if (!gl) {
      return null;
    }
    const renderer = new THREE.WebGLRenderer({ canvas, ...opts });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    return renderer;
  } catch {
    return null;
  }
}

/**
 * Recursively disposes all geometries, materials, and textures attached to objects in a THREE.Scene.
 */
export function disposeThreeScene(scene: THREE.Scene): void {
  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      if (obj.geometry && typeof obj.geometry.dispose === 'function') {
        obj.geometry.dispose();
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (!mat) continue;
          for (const key of Object.keys(mat)) {
            const prop = (mat as Record<string, unknown>)[key];
            if (
              prop &&
              typeof prop === 'object' &&
              'isTexture' in prop &&
              typeof (prop as THREE.Texture).dispose === 'function'
            ) {
              (prop as THREE.Texture).dispose();
            }
          }
          if (typeof mat.dispose === 'function') {
            mat.dispose();
          }
        }
      }
    }
  });
  scene.clear();
}

/**
 * Sets up standard 3-point studio lighting in a scene.
 */
export function createDefaultLights(scene: THREE.Scene): {
  ambient: THREE.AmbientLight;
  keyLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
} {
  const ambient = new THREE.AmbientLight(0xffffff, 1.4);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.8);
  keyLight.position.set(3, 5, 4);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0x88a8d8, 0.7);
  fillLight.position.set(-3, -2, -3);
  scene.add(fillLight);

  return { ambient, keyLight, fillLight };
}

/**
 * Creates a pixelated DataTexture from raw RGBA bytes.
 */
export function makePixelDataTexture(
  rgba: Uint8Array,
  width: number,
  height: number
): THREE.DataTexture {
  const tex = new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = true;
  tex.needsUpdate = true;
  return tex;
}


/** Finds PNG bytes by texture name in a bank keyed by file base name or relative path (case-insensitive, .png optional). */
export function findTextureBytes(map: Map<string, Uint8Array>, name: string): Uint8Array | null {
  const hit = findTextureBytesExact(map, name);
  if (hit) return hit;
  // Studio exports name the texture `<id>Tex`; game files name it `<id>`. Accept either spelling.
  const base = name.replace(/\.png$/i, '');
  const alt = /tex$/i.test(base) ? base.slice(0, -3) : `${base}Tex`;
  return alt ? findTextureBytesExact(map, alt) : null;
}

function findTextureBytesExact(map: Map<string, Uint8Array>, name: string): Uint8Array | null {
  const clean = name.replace(/\\/g, '/').replace(/\.png$/i, '').toLowerCase();
  const cleanBase = clean.split('/').pop()!;
  const direct = map.get(name) ?? map.get(cleanBase);
  if (direct) return direct;
  for (const [k, v] of map) {
    const kClean = k.replace(/\\/g, '/').replace(/\.png$/i, '').toLowerCase();
    if (kClean === clean || kClean.split('/').pop() === cleanBase) return v;
  }
  return null;
}


// ---------------------------------------------------------------------------
// WebGL lifecycle: previews register here so contexts of hidden panels are released.
// ---------------------------------------------------------------------------

export interface TrackedPreview {
  dispose(): void;
}

/** Soft cap of simultaneously live preview contexts (hub previews are released when their section is hidden). */
const MAX_LIVE_PREVIEWS = 3;
const trackedPreviews = new Map<TrackedPreview, () => HTMLElement | null>();

export function trackPreview(preview: TrackedPreview, host: () => HTMLElement | null): void {
  trackedPreviews.set(preview, host);
}

export function untrackPreview(preview: TrackedPreview): void {
  trackedPreviews.delete(preview);
}

export function livePreviewCount(): number {
  return trackedPreviews.size;
}

/** Disposes every tracked preview whose host element is detached or hidden (display:none up the tree). */
export function releaseHiddenPreviews(): number {
  let n = 0;
  for (const [preview, host] of Array.from(trackedPreviews)) {
    const el = host();
    const hidden = !el || !el.isConnected || (el as HTMLElement).offsetParent === null;
    if (hidden) {
      preview.dispose();
      n++;
    }
  }
  return n;
}

/** Fully releases a renderer: forces the GL context loss, disposes GPU resources and removes the canvas. */
export function disposeRenderer(renderer: THREE.WebGLRenderer | null): void {
  if (!renderer) return;
  try { renderer.forceContextLoss(); } catch { /* already lost */ }
  try { renderer.dispose(); } catch { /* ignore */ }
  renderer.domElement.remove();
}

// ---------------------------------------------------------------------------
// Fading 1:1 block grid (one primary cell = one Spacebox block), radial alpha falloff.
// ---------------------------------------------------------------------------

export interface FadingBlockGridOptions {
  radius?: number;
  color?: number;
  /** Block footprint in cells; odd sizes centre cells on the origin, even sizes put a cell edge there. */
  footprint?: { x: number; z: number };
  /** Show 1/16 pixel subdivisions inside the footprint. */
  pixelSubdivisions?: boolean;
}

export interface FadingBlockGrid {
  mesh: THREE.Mesh;
  setFootprint(x: number, z: number): void;
}

const GRID_VERT = `
varying vec2 vPos;
void main() {
  vPos = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const GRID_FRAG = `
varying vec2 vPos;
uniform float uRadius;
uniform vec3 uColor;
uniform vec2 uOffset;
uniform vec2 uHalf;
uniform float uSub;
float gridLine(float c) {
  float w = fwidth(c);
  float d = abs(fract(c - 0.5) - 0.5);
  return 1.0 - smoothstep(0.0, max(w, 1e-4) * 1.2, d);
}
void main() {
  vec2 p = vPos - uOffset;
  float major = max(gridLine(p.x), gridLine(p.y));
  float fade = 1.0 - smoothstep(uRadius * 0.2, uRadius, length(vPos));
  float a = major * 0.55;
  if (uSub > 0.5 && abs(vPos.x) <= uHalf.x && abs(vPos.y) <= uHalf.y) {
    vec2 q = vPos * 16.0;
    float minor = max(gridLine(q.x), gridLine(q.y)); // lines on texel edges (k/16)
    a = max(a, minor * 0.22);
  }
  a *= fade;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
}`;

export function createFadingBlockGrid(opts: FadingBlockGridOptions = {}): FadingBlockGrid {
  const radius = opts.radius ?? 6;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uRadius: { value: radius },
      uColor: { value: new THREE.Color(opts.color ?? 0x9a9aa6) },
      uOffset: { value: new THREE.Vector2(0, 0) },
      uHalf: { value: new THREE.Vector2(0.5, 0.5) },
      uSub: { value: opts.pixelSubdivisions ? 1 : 0 },
    },
    vertexShader: GRID_VERT,
    fragmentShader: GRID_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  // PlaneGeometry lies in XY and the shader reads position.xy; rotating the mesh lays it flat on the XZ floor.
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = -1;
  const grid: FadingBlockGrid = {
    mesh,
    setFootprint(x: number, z: number) {
      const sx = Math.max(1, Math.round(x));
      const sz = Math.max(1, Math.round(z));
      (mat.uniforms.uOffset!.value as THREE.Vector2).set(sx % 2 === 1 ? 0.5 : 0, sz % 2 === 1 ? 0.5 : 0);
      (mat.uniforms.uHalf!.value as THREE.Vector2).set(sx / 2, sz / 2);
    },
  };
  grid.setFootprint(opts.footprint?.x ?? 1, opts.footprint?.z ?? 1);
  return grid;
}
