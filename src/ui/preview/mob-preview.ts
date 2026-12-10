import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mobAnimationStyle, mobModelMotion, type MobAnimationStyle } from '../../core/mob-animation';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { decode as decodePng } from 'fast-png';
import { resolveMobAsset, type MobJSON } from '../../core/mobs';
import { decodePngToRgba } from '../../core/model-studio';
import { escapeHtml } from '../../core/syntax-highlight';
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

export type MobAnimationState = 'Idle' | 'Walk' | 'Eating' | 'Bite' | 'Hurt';
export type MobPartPose = 'idle' | 'folded' | 'open';

export interface MobVec3Spec {
  X?: number;
  Y?: number;
  Z?: number;
}

export interface MobPartSpec {
  Model?: string;
  Texture?: string;
  Pivot?: MobVec3Spec;
  Rotation?: MobVec3Spec;
  Trigger?: string;
  OpenRotation?: MobVec3Spec;
  ClosedRotation?: MobVec3Spec;
  FoldedOffset?: MobVec3Spec;
  FoldedRotation?: MobVec3Spec;
  Sway?: number;
}

export interface MobVariantSpec {
  Model?: string;
  Texture?: string;
  Weight?: number;
  Parts?: MobPartSpec[];
}

export interface MobPreviewAssetOptions {
  assetMap?: Map<string, Uint8Array>;
  resolveAsset?: (path: string) => Uint8Array | undefined;
}

type ArticulatedMobJSON = MobJSON & {
  Animation?: string;
  Parts?: MobPartSpec[];
  Variants?: MobVariantSpec[];
};

interface ArticulatedPartNode {
  spec: MobPartSpec;
  pivotGroup: THREE.Group;
  poseGroup: THREE.Group;
}

function readVec3(raw: MobVec3Spec | undefined): [number, number, number] {
  if (!raw || typeof raw !== 'object') return [0, 0, 0];
  const rec = raw as Record<string, unknown>;
  const num = (a: string, b: string): number => {
    const v = rec[a] ?? rec[b];
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  };
  return [num('X', 'x'), num('Y', 'y'), num('Z', 'z')];
}

function shortModelLabel(path: string | undefined, fallback: string): string {
  if (!path) return fallback;
  const base = path.replace(/\\/g, '/').split('/').pop() ?? '';
  const stem = base.replace(/\.obj$/i, '').trim();
  return stem || fallback;
}

export class MobPreview {
  private static defaultAssetResolver: ((path: string) => Uint8Array | undefined) | null = null;

  /** Registers an app-level fallback resolver (e.g. StudioStore mobAssets + Resources) for multi-part & variant assets. */
  public static setDefaultAssetResolver(fn: ((path: string) => Uint8Array | undefined) | null): void {
    MobPreview.defaultAssetResolver = fn;
  }

  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private hudEl: HTMLElement | null = null;
  private rafId = 0;
  private needsRender = true;
  private settleUntil = 0;

  private instanceAssetOpts: MobPreviewAssetOptions | undefined;
  private lastCallAssetOpts: MobPreviewAssetOptions | undefined;
  private lastBaseObjText: string | undefined;
  private lastBaseTexBytes: Uint8Array | undefined;

  private currentMob: MobJSON | null = null;
  private lastMobId: string | null = null;
  private animState: MobAnimationState = 'Idle';
  private partPose: MobPartPose = 'idle';
  private variantIndex = 0;

  // Hierarchical Rigging
  private rootGroup = new THREE.Group();
  private bodyGroup = new THREE.Group();
  private headGroup = new THREE.Group();
  private limbsGroup = new THREE.Group();
  private mandibles: THREE.Mesh[] = [];
  /** Loaded game model root (with any articulated Parts[] attached in its local model space). */
  private modelRoot: THREE.Object3D | null = null;
  private legs: THREE.Group[] = [];
  private partNodes: ArticulatedPartNode[] = [];
  private mobMaterials: THREE.MeshStandardMaterial[] = [];

  // Range Spheres & Overlays
  private rangesGroup = new THREE.Group();
  private modelMinY = 0;
  /** x position that centres the loaded model; the mechanical jolt moves around it. */
  private modelBaseX = 0;
  private modelHeight = 0;
  private sightSphere: THREE.LineSegments | null = null;
  private hearingSphere: THREE.LineSegments | null = null;
  private attackSphere: THREE.LineSegments | null = null;
  private fovCone: THREE.LineSegments | null = null;
  private rangesVisible = false;

  // 1m Reference Block
  private blockRefGroup = new THREE.Group();
  private blockRefVisible = false;

  // Hurt particles
  private hurtParticleGroup = new THREE.Group();
  private hurtFlashTimer = 0;
  private floorGrid: THREE.GridHelper | null = null;

  private lastTime = 0;
  private animTimer = 0;

  constructor(container: HTMLElement, opts?: MobPreviewAssetOptions) {
    this.container = container;
    this.instanceAssetOpts = opts;

    this.scene.background = new THREE.Color(0x141416);
    createDefaultLights(this.scene);

    const grid = new THREE.GridHelper(12, 12, 0x383842, 0x222227);
    grid.position.y = 0;
    this.floorGrid = grid;
    this.scene.add(grid);

    this.scene.add(this.rootGroup);
    this.scene.add(this.rangesGroup);
    this.scene.add(this.blockRefGroup);
    this.scene.add(this.hurtParticleGroup);

    this.build1mBlockReference();

    this.rootGroup.add(this.bodyGroup);
    this.bodyGroup.add(this.headGroup);
    this.bodyGroup.add(this.limbsGroup);

    const width = Math.max(10, container.clientWidth || 300);
    const height = Math.max(10, container.clientHeight || 300);
    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    this.camera.position.set(0, 1.8, 3.5);
    this.camera.lookAt(0, 0.5, 0);

    this.renderer = safeCreateRenderer();
    if (this.renderer) trackPreview(this, () => this.container);
    if (this.renderer) {
      this.renderer.setSize(width, height);
      trackRenderer(this.renderer);
      this.container.appendChild(this.renderer.domElement);

      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.05;
      this.controls.target.set(0, 0.5, 0);
      this.controls.addEventListener('change', () => {
        this.settleUntil = performance.now() + 260;
        this.requestRender();
      });

      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);

      this.lastTime = performance.now();
      this.requestRender();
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
      stub.textContent = '3D Mob Viewport (WebGL fallback)';
      this.container.appendChild(stub);
    }

    this.ensureHudOverlay();
  }

  private resolveBytes(path: string | undefined): Uint8Array | undefined {
    if (!path) return undefined;
    const fromCall =
      this.lastCallAssetOpts?.resolveAsset?.(path) ??
      (this.lastCallAssetOpts?.assetMap ? resolveMobAsset(this.lastCallAssetOpts.assetMap, path) : undefined);
    if (fromCall && fromCall.byteLength > 0) return fromCall;
    const fromInst =
      this.instanceAssetOpts?.resolveAsset?.(path) ??
      (this.instanceAssetOpts?.assetMap ? resolveMobAsset(this.instanceAssetOpts.assetMap, path) : undefined);
    if (fromInst && fromInst.byteLength > 0) return fromInst;
    const fromGlobal = MobPreview.defaultAssetResolver?.(path);
    if (fromGlobal && fromGlobal.byteLength > 0) return fromGlobal;
    return undefined;
  }

  private resolveObjText(path: string | undefined): string | undefined {
    const bytes = this.resolveBytes(path);
    if (!bytes || bytes.byteLength === 0) return undefined;
    return new TextDecoder().decode(bytes);
  }

  public setMob(
    mob: MobJSON,
    modelObjText?: string,
    textureBytes?: Uint8Array,
    opts?: MobPreviewAssetOptions,
  ): void {
    const nextId = mob?.Id ?? null;
    if (nextId !== this.lastMobId) {
      this.variantIndex = 0;
      this.partPose = 'idle';
      this.lastMobId = nextId;
    }
    this.currentMob = mob;
    this.lastBaseObjText = modelObjText;
    this.lastBaseTexBytes = textureBytes;
    if (opts) this.lastCallAssetOpts = opts;

    const variants = this.getVariants();
    if (this.variantIndex >= variants.length) {
      this.variantIndex = 0;
    }

    this.rebuildActiveMob();
    this.renderHudOverlay();
    this.requestRender();
  }

  private getVariants(): MobVariantSpec[] {
    const ext = this.currentMob as ArticulatedMobJSON | null;
    return Array.isArray(ext?.Variants) ? ext.Variants : [];
  }

  private getEffectiveParts(): MobPartSpec[] {
    const ext = this.currentMob as ArticulatedMobJSON | null;
    if (!ext) return [];
    const variants = this.getVariants();
    const activeVariant = variants[this.variantIndex];
    if (activeVariant && Array.isArray(activeVariant.Parts)) {
      return activeVariant.Parts;
    }
    return Array.isArray(ext.Parts) ? ext.Parts : [];
  }

  private hasAnyPartsAcrossVariants(): boolean {
    const ext = this.currentMob as ArticulatedMobJSON | null;
    if (!ext) return false;
    if (Array.isArray(ext.Parts) && ext.Parts.length > 0) return true;
    for (const v of this.getVariants()) {
      if (Array.isArray(v.Parts) && v.Parts.length > 0) return true;
    }
    return false;
  }

  private rebuildActiveMob(): void {
    const mob = this.currentMob;
    if (!mob) return;
    const variants = this.getVariants();
    const activeVariant = variants[this.variantIndex];

    const effectiveModelPath = activeVariant?.Model || mob.Model;
    const effectiveTexPath = activeVariant?.Texture || mob.Texture;

    let bodyObjText = this.lastBaseObjText;
    if (activeVariant?.Model && activeVariant.Model !== mob.Model) {
      bodyObjText = this.resolveObjText(activeVariant.Model) ?? this.lastBaseObjText;
    } else if (!bodyObjText && effectiveModelPath) {
      bodyObjText = this.resolveObjText(effectiveModelPath);
    }

    let bodyTexBytes = this.lastBaseTexBytes;
    if (activeVariant?.Texture && activeVariant.Texture !== mob.Texture) {
      bodyTexBytes = this.resolveBytes(activeVariant.Texture) ?? this.lastBaseTexBytes;
    } else if (!bodyTexBytes && effectiveTexPath) {
      bodyTexBytes = this.resolveBytes(effectiveTexPath);
    }

    this.rebuildMobHierarchy(bodyObjText, bodyTexBytes, this.getEffectiveParts());
    this.updateRangeSpheres();
  }

  /** Moves the live viewport (and pose/variant HUD) into a freshly rendered container without creating another WebGL context. */
  public attachTo(container: HTMLElement): void {
    if (this.container === container) return;
    this.resizeObserver?.disconnect();
    this.container = container;
    const el = this.renderer?.domElement;
    if (el) container.appendChild(el);
    this.ensureHudOverlay();
    this.renderHudOverlay();
    if (this.resizeObserver && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver.observe(container);
    }
    this.resize();
  }

  public setPartPose(pose: MobPartPose): void {
    this.partPose = pose;
    this.applyPartPoseTransforms(0);
    this.renderHudOverlay();
    this.requestRender();
  }

  public getPartPose(): MobPartPose {
    return this.partPose;
  }

  public setVariantIndex(index: number): void {
    const variants = this.getVariants();
    if (variants.length === 0) return;
    const clamped = Math.max(0, Math.min(variants.length - 1, Math.floor(index)));
    if (clamped === this.variantIndex) return;
    this.variantIndex = clamped;
    this.rebuildActiveMob();
    this.renderHudOverlay();
    this.requestRender();
  }

  public getVariantIndex(): number {
    return this.variantIndex;
  }

  public getAttachedPartCount(): number {
    return this.partNodes.length;
  }

  public setAnimationState(state: MobAnimationState): void {
    this.animState = state;
    this.animTimer = 0;
    if (state === 'Hurt') {
      this.hurtFlashTimer = 0.35;
      this.spawnHurtParticles();
    }
    this.tick(0);
    this.requestRender();
  }

  public setRangesVisible(visible: boolean): void {
    this.rangesVisible = visible;
    this.rangesGroup.visible = visible;
    this.requestRender();
  }

  public setBlockReferenceVisible(visible: boolean): void {
    this.blockRefVisible = visible;
    this.blockRefGroup.visible = visible;
    this.requestRender();
  }

  public resetCamera(): void {
    const scale = this.currentMob?.Scale ?? 1.0;
    const dist = Math.max(2.5, scale * 3.2);
    this.camera.position.set(0, dist * 0.5, dist);
    this.camera.lookAt(0, 0.4 * scale, 0);
    if (this.controls) {
      this.controls.target.set(0, 0.4 * scale, 0);
      this.controls.update();
    }
    this.requestRender();
  }

  public requestRender(): void {
    if (this.disposed) return;
    this.needsRender = true;
    this.scheduleFrameIfNeeded();
  }

  private ensureHudOverlay(): void {
    if (!this.hudEl) {
      const hud = document.createElement('div');
      hud.id = 'mob-preview-hud';
      hud.className = 'mob-preview-hud';
      hud.style.cssText =
        'position:absolute;left:8px;top:8px;z-index:5;display:none;align-items:center;gap:6px;flex-wrap:wrap;padding:4px 6px;background:rgba(24,24,28,0.88);border:1px solid var(--line2);border-radius:6px;font-size:11px;color:var(--text);';
      this.hudEl = hud;
    }
    if (this.hudEl.parentElement !== this.container) {
      this.container.appendChild(this.hudEl);
    }
  }

  private renderHudOverlay(): void {
    this.ensureHudOverlay();
    const hud = this.hudEl;
    if (!hud) return;

    const variants = this.getVariants();
    const effectiveParts = this.getEffectiveParts();
    const showPose = effectiveParts.length > 0 || this.hasAnyPartsAcrossVariants();
    const showVariants = variants.length > 0;

    if (!showPose && !showVariants) {
      hud.style.display = 'none';
      hud.innerHTML = '';
      return;
    }

    hud.style.display = 'flex';
    const partsChunks: string[] = [];

    if (showPose) {
      const poseBtns: Array<[MobPartPose, string]> = [
        ['idle', 'Idle'],
        ['folded', 'Folded / Closed'],
        ['open', 'Open'],
      ];
      partsChunks.push(
        `<div id="mob-pose-bar" style="display:inline-flex;align-items:center;gap:3px;">
          <span style="color:var(--dim);font-size:10.5px;margin-right:2px;">Pose</span>
          ${poseBtns
            .map(
              ([id, label]) =>
                `<button type="button" class="dcc-icon-btn ${this.partPose === id ? 'on' : ''}" data-mob-pose="${id}" style="padding:1px 7px;min-height:20px;font-size:10.5px;border-radius:4px;"><span>${escapeHtml(label)}</span></button>`,
            )
            .join('')}
        </div>`,
      );
    }

    if (showVariants) {
      const optionsHtml = variants
        .map((v, idx) => {
          const modelName = shortModelLabel(v.Model || this.currentMob?.Model, `variant_${idx + 1}`);
          const weightSuffix = typeof v.Weight === 'number' ? ` (w:${v.Weight})` : '';
          const partSuffix = Array.isArray(v.Parts) ? ` [${v.Parts.length}p]` : '';
          return `<option value="${idx}" ${idx === this.variantIndex ? 'selected' : ''}>${escapeHtml(`#${idx + 1} ${modelName}${partSuffix}${weightSuffix}`)}</option>`;
        })
        .join('');
      partsChunks.push(
        `<label style="display:inline-flex;align-items:center;gap:4px;color:var(--dim);font-size:10.5px;">
          <span>Variant</span>
          <select id="mob-variant-sel" data-mob-variant-select="1" style="height:20px;padding:0 5px;font-size:10.5px;border-radius:4px;">
            ${optionsHtml}
          </select>
        </label>`,
      );
    }

    hud.innerHTML = partsChunks.join('<span style="width:1px;height:14px;background:var(--line2);"></span>');

    hud.querySelectorAll<HTMLButtonElement>('button[data-mob-pose]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const pose = btn.dataset.mobPose as MobPartPose | undefined;
        if (pose === 'idle' || pose === 'folded' || pose === 'open') {
          this.setPartPose(pose);
        }
      });
    });

    const varSel = hud.querySelector<HTMLSelectElement>('#mob-variant-sel');
    varSel?.addEventListener('change', (e) => {
      e.stopPropagation();
      this.setVariantIndex(Number(varSel.value) || 0);
    });
  }

  /**
   * Renders a clean 600x600 transparent isometric 3/4 PNG of the currently loaded mob for MediaWiki infoboxes.
   * Restores background, helpers, camera, and viewport size immediately afterwards.
   */
  public renderWikiPng(size = 600): string | null {
    if (!this.renderer) return null;
    const r = this.renderer;
    const prevBg = this.scene.background;
    const prevGrid = this.floorGrid?.visible ?? true;
    const prevRanges = this.rangesGroup.visible;
    const prevRef = this.blockRefGroup.visible;
    const prevParticles = this.hurtParticleGroup.visible;
    const prevPos = this.camera.position.clone();
    const prevQuat = this.camera.quaternion.clone();
    const prevFov = this.camera.fov;
    const prevAspect = this.camera.aspect;

    try {
      this.scene.background = null;
      if (this.floorGrid) this.floorGrid.visible = false;
      this.rangesGroup.visible = false;
      this.blockRefGroup.visible = false;
      this.hurtParticleGroup.visible = false;

      this.rootGroup.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(this.rootGroup);
      const center = box.isEmpty() ? new THREE.Vector3(0, 0.4, 0) : box.getCenter(new THREE.Vector3());
      const sphere = box.isEmpty() ? new THREE.Sphere(center, 0.7) : box.getBoundingSphere(new THREE.Sphere());
      const radius = Math.max(0.25, sphere.radius);

      const fovDeg = 28;
      this.camera.fov = fovDeg;
      this.camera.aspect = 1;
      this.camera.updateProjectionMatrix();

      const isoDir = new THREE.Vector3(0.82, 0.56, 0.85).normalize();
      const dist = (radius / Math.sin(THREE.MathUtils.degToRad(fovDeg * 0.5))) * 1.18;
      this.camera.position.copy(center).addScaledVector(isoDir, dist);
      this.camera.lookAt(center);

      r.setClearColor(0x000000, 0);
      r.setSize(size, size, false);
      r.render(this.scene, this.camera);
      return r.domElement.toDataURL('image/png');
    } catch {
      return null;
    } finally {
      this.scene.background = prevBg;
      if (this.floorGrid) this.floorGrid.visible = prevGrid;
      this.rangesGroup.visible = prevRanges;
      this.blockRefGroup.visible = prevRef;
      this.hurtParticleGroup.visible = prevParticles;
      this.camera.position.copy(prevPos);
      this.camera.quaternion.copy(prevQuat);
      this.camera.fov = prevFov;
      this.camera.aspect = prevAspect;
      this.camera.updateProjectionMatrix();
      r.setClearColor(0x141416, 1);
      this.resize();
      r.render(this.scene, this.camera);
    }
  }

  private resize(): void {
    if (!this.renderer) return;
    const width = Math.max(10, this.container.clientWidth || 300);
    const height = Math.max(10, this.container.clientHeight || 300);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.requestRender();
  }

  private isAnimatingContinuously(now: number): boolean {
    if (this.animState !== 'Idle') return true;
    if (this.hurtFlashTimer > 0) return true;
    if (now < this.settleUntil) return true;
    return false;
  }

  private scheduleFrameIfNeeded(): void {
    if (this.disposed || !this.renderer || this.rafId !== 0) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = 0;
      if (this.disposed || !this.renderer) return;
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000));
      this.lastTime = now;

      const animating = this.isAnimatingContinuously(now);
      if (animating) {
        this.updateAnimation(dt);
      } else {
        this.applyStaticRestPose();
      }

      if (this.controls) {
        this.controls.update();
      }
      if (this.needsRender || animating) {
        this.renderer.render(this.scene, this.camera);
        this.needsRender = false;
      }
      if (this.isAnimatingContinuously(performance.now())) {
        this.scheduleFrameIfNeeded();
      }
    });
  }

  /** Public frame step hook (used by unit tests and immediate pose/state transitions). */
  public tick(dt = 0.016): void {
    if (this.animState === 'Idle' && this.hurtFlashTimer <= 0) {
      this.applyStaticRestPose();
    } else {
      this.updateAnimation(dt);
    }
    this.controls?.update();
    if (this.renderer) {
      this.renderer.render(this.scene, this.camera);
      this.needsRender = false;
    }
  }

  private applyStaticRestPose(): void {
    const scale = this.currentMob?.Scale ?? 1.0;
    this.bodyGroup.position.set(0, this.restBodyY(), 0);
    this.bodyGroup.rotation.set(0, 0, 0);
    this.headGroup.position.set(0, 0.1 * scale, 0.45 * scale);
    this.headGroup.rotation.set(0, 0, 0);
    this.legs.forEach((leg) => {
      leg.rotation.x = 0;
    });
    if (this.modelRoot) {
      this.modelRoot.scale.set(1, 1, 1);
      this.modelRoot.position.y = -this.modelMinY;
    }
    this.applyPartPoseTransforms(0);
    this.mobMaterials.forEach((mat) => {
      mat.emissive.setRGB(0, 0, 0);
      mat.emissiveIntensity = 0;
    });
  }

  private applyPartPoseTransforms(swayPhase: number): void {
    for (let i = 0; i < this.partNodes.length; i++) {
      const node = this.partNodes[i]!;
      const { spec, pivotGroup, poseGroup } = node;
      const [px, py, pz] = readVec3(spec.Pivot);
      const [fx, fy, fz] = this.partPose === 'folded' ? readVec3(spec.FoldedOffset) : [0, 0, 0];
      pivotGroup.position.set(px + fx, py + fy, pz + fz);

      const [brx, bry, brz] = readVec3(spec.Rotation);
      pivotGroup.rotation.set(
        THREE.MathUtils.degToRad(brx),
        THREE.MathUtils.degToRad(bry),
        THREE.MathUtils.degToRad(brz),
        'ZYX',
      );

      let targetRot: [number, number, number] = [0, 0, 0];
      if (this.partPose === 'folded') {
        targetRot = spec.ClosedRotation ? readVec3(spec.ClosedRotation) : readVec3(spec.FoldedRotation);
      } else if (this.partPose === 'open') {
        targetRot = readVec3(spec.OpenRotation);
      }

      const swayAmp = typeof spec.Sway === 'number' && swayPhase !== 0 ? spec.Sway : 0;
      const swayDeg = swayAmp ? Math.sin(swayPhase * 3.2 + i * 0.85) * swayAmp : 0;
      poseGroup.rotation.set(
        THREE.MathUtils.degToRad(targetRot[0] + swayDeg),
        THREE.MathUtils.degToRad(targetRot[1]),
        THREE.MathUtils.degToRad(targetRot[2]),
        'XYZ',
      );
    }
  }

  private animStyle(): MobAnimationStyle {
    return mobAnimationStyle(this.currentMob?.Animation);
  }

  private updateAnimation(dt: number): void {
    this.animTimer += dt;
    const time = this.animTimer;
    const scale = this.currentMob?.Scale ?? 1.0;

    this.bodyGroup.position.set(0, this.restBodyY(), 0);
    this.bodyGroup.rotation.set(0, 0, 0);
    this.headGroup.position.set(0, 0.1 * scale, 0.45 * scale);
    this.headGroup.rotation.set(0, 0, 0);

    this.legs.forEach((leg, idx) => {
      const legPhase = (idx * Math.PI) / 3;
      leg.rotation.x = Math.sin(time * 3 + legPhase) * 0.15;
    });

    switch (this.animState) {
      case 'Walk': {
        if (this.animStyle() === 'mechanical') {
          // A machine glides: a slight lean into the move, no bounce or wobble.
          this.bodyGroup.position.y += Math.sin(time * 2) * 0.01 * scale;
          this.bodyGroup.rotation.x = 0.06;
          break;
        }
        this.bodyGroup.position.y += Math.abs(Math.sin(time * 7)) * 0.06 * scale;
        this.bodyGroup.rotation.z = Math.sin(time * 7) * 0.1;
        this.bodyGroup.rotation.y = Math.sin(time * 3.5) * 0.12;
        this.legs.forEach((leg, idx) => {
          leg.rotation.x = Math.sin(time * 9 + (idx * Math.PI) / 3) * 0.5;
        });
        break;
      }
      case 'Idle': {
        this.bodyGroup.position.y += Math.sin(time * 2.5) * 0.02 * scale;
        this.headGroup.rotation.y = Math.sin(time * 1.5) * 0.08;
        this.bodyGroup.rotation.y = Math.sin(time * 0.9) * 0.1;
        break;
      }
      case 'Eating': {
        this.bodyGroup.position.y -= 0.06 * scale;
        this.headGroup.rotation.x = 0.45;
        this.headGroup.position.y += Math.sin(time * 14.0) * 0.02;
        const pinch = Math.sin(time * 18.0) * 0.15;
        if (this.mandibles[0]) this.mandibles[0].rotation.y = 0.2 + pinch;
        if (this.mandibles[1]) this.mandibles[1].rotation.y = -0.2 - pinch;
        break;
      }
      case 'Bite': {
        const period = Math.max(0.4, this.currentMob?.AttackCooldown ?? 1.2);
        const cycle = (time % period) / period;
        if (cycle < 0.3) {
          const t = cycle / 0.3;
          this.bodyGroup.position.z -= 0.15 * t * scale;
          this.headGroup.rotation.x = -0.2 * t;
          if (this.mandibles[0]) this.mandibles[0].rotation.y = 0.4 * t;
          if (this.mandibles[1]) this.mandibles[1].rotation.y = -0.4 * t;
        } else if (cycle < 0.5) {
          const t = (cycle - 0.3) / 0.2;
          this.bodyGroup.position.z = (-0.15 + 0.5 * t) * scale;
          this.headGroup.rotation.x = 0.2 * t;
          if (this.mandibles[0]) this.mandibles[0].rotation.y = -0.3 * t;
          if (this.mandibles[1]) this.mandibles[1].rotation.y = 0.3 * t;
        } else {
          const t = (cycle - 0.5) / 0.5;
          this.bodyGroup.position.z = 0.35 * (1 - t) * scale;
        }
        break;
      }
      case 'Hurt': {
        this.bodyGroup.position.z -= 0.2 * scale;
        // Mechanical mobs jolt sideways (mob-animation.ts) instead of wobbling.
        if (this.animStyle() !== 'mechanical') this.bodyGroup.rotation.z = Math.sin(time * 25.0) * 0.12;
        break;
      }
    }

    this.applyPartPoseTransforms(time);

    if (this.modelRoot) {
      // Organic mobs breathe, pulse mobs swell, mechanical ones keep their size (mob-animation.ts).
      const motion = mobModelMotion(this.animStyle(), this.animState, time);
      this.modelRoot.scale.set(...motion.scale);
      this.modelRoot.position.x = this.modelBaseX + motion.offsetX * scale;
      this.modelRoot.position.y = -this.modelRoot.scale.y * this.modelMinY;
      this.bodyGroup.position.y = Math.max(0, this.bodyGroup.position.y - this.restBodyY());
    }

    if (this.hurtFlashTimer > 0) {
      this.hurtFlashTimer -= dt;
      const intensity = Math.max(0, this.hurtFlashTimer / 0.35);
      this.mobMaterials.forEach((mat) => {
        mat.emissive.setRGB(1.0, 0.1, 0.1);
        mat.emissiveIntensity = intensity * 1.5;
      });
    } else if (this.animState !== 'Hurt') {
      this.mobMaterials.forEach((mat) => {
        mat.emissive.setRGB(0, 0, 0);
        mat.emissiveIntensity = 0;
      });
    }

    if (this.hurtParticleGroup.children.length > 0) {
      this.hurtParticleGroup.children.forEach((p) => {
        const vel = (p as unknown as { velocity: THREE.Vector3 }).velocity;
        if (vel) {
          p.position.addScaledVector(vel, dt);
          vel.y -= 9.8 * dt;
        }
        p.scale.multiplyScalar(0.96);
      });
    }
  }

  private decodeDataTexture(bytes: Uint8Array | undefined): THREE.DataTexture | null {
    if (!bytes || bytes.length === 0) return null;
    try {
      const dec = decodePng(bytes);
      return makePixelDataTexture(decodePngToRgba(bytes, dec.width, dec.height), dec.width, dec.height);
    } catch {
      return null;
    }
  }

  private attachPartsToParent(
    parent: THREE.Object3D,
    parts: MobPartSpec[],
    loader: OBJLoader,
    sharedBodyTexture: THREE.DataTexture | null,
  ): void {
    for (let i = 0; i < parts.length; i++) {
      const spec = parts[i]!;
      const pivotGroup = new THREE.Group();
      pivotGroup.name = `mob-part-pivot-${i}`;
      const poseGroup = new THREE.Group();
      poseGroup.name = `mob-part-pose-${i}`;
      pivotGroup.add(poseGroup);

      const partObjText = this.resolveObjText(spec.Model);
      const partTex = spec.Texture ? this.decodeDataTexture(this.resolveBytes(spec.Texture)) : sharedBodyTexture;

      let attachedObj = false;
      if (partObjText && partObjText.trim().length > 0) {
        try {
          const parsedPart = loader.parse(partObjText);
          let partMeshes = 0;
          parsedPart.traverse((child) => {
            if (child instanceof THREE.Mesh && (child.geometry?.attributes?.position?.count ?? 0) > 0) {
              partMeshes++;
              const mat = new THREE.MeshStandardMaterial({
                map: partTex,
                color: partTex ? 0xffffff : 0x60a5fa,
                roughness: 0.68,
                metalness: 0.14,
              });
              child.material = mat;
              this.mobMaterials.push(mat);
            }
          });
          if (partMeshes > 0) {
            poseGroup.add(parsedPart);
            attachedObj = true;
          } else if (partTex && partTex !== sharedBodyTexture) {
            partTex.dispose();
          }
        } catch {
          if (partTex && partTex !== sharedBodyTexture) partTex.dispose();
        }
      }

      if (!attachedObj) {
        // Clean procedural limb segment when external Resources .obj is unavailable
        const isHang = spec.Trigger === 'hang';
        const limbGeo = new THREE.BoxGeometry(0.08, isHang ? 0.36 : 0.09, isHang ? 0.08 : 0.34);
        limbGeo.translate(0, isHang ? -0.18 : 0, isHang ? 0 : 0.17);
        const limbMat = new THREE.MeshStandardMaterial({
          color: 0x60a5fa,
          roughness: 0.55,
          metalness: 0.2,
        });
        this.mobMaterials.push(limbMat);
        poseGroup.add(new THREE.Mesh(limbGeo, limbMat));
      }

      parent.add(pivotGroup);
      this.partNodes.push({ spec, pivotGroup, poseGroup });
    }
  }

  private rebuildMobHierarchy(
    objText?: string,
    textureBytes?: Uint8Array,
    parts: MobPartSpec[] = [],
  ): void {
    this.clearGroup(this.bodyGroup);
    this.clearGroup(this.headGroup);
    this.clearGroup(this.limbsGroup);
    this.bodyGroup.add(this.headGroup);
    this.bodyGroup.add(this.limbsGroup);
    this.mandibles = [];
    this.legs = [];
    this.partNodes = [];
    this.modelRoot = null;
    this.mobMaterials = [];

    const scale =
      typeof this.currentMob?.Scale === 'number' && this.currentMob.Scale > 0 ? this.currentMob.Scale : 1.0;
    this.rootGroup.scale.set(scale, scale, scale);

    const loader = new OBJLoader();
    if (objText && objText.trim().length > 0) {
      try {
        const obj = loader.parse(objText);
        const texture = this.decodeDataTexture(textureBytes);

        const bodyBbox = new THREE.Box3().setFromObject(obj);
        let meshCount = 0;
        const mats: THREE.MeshStandardMaterial[] = [];
        obj.traverse((child) => {
          if (child instanceof THREE.Mesh && (child.geometry?.attributes?.position?.count ?? 0) > 0) {
            meshCount++;
            const mat = new THREE.MeshStandardMaterial({
              map: texture,
              color: texture ? 0xffffff : 0x7c3aed,
              roughness: 0.7,
              metalness: 0.1,
            });
            child.material = mat;
            mats.push(mat);
          }
        });

        if (meshCount > 0 && !bodyBbox.isEmpty()) {
          this.mobMaterials.push(...mats);
          if (parts.length > 0) {
            this.attachPartsToParent(obj, parts, loader, texture);
            this.applyPartPoseTransforms(0);
          }
          obj.updateMatrixWorld(true);
          const fullBbox = parts.length > 0 ? new THREE.Box3().setFromObject(obj) : bodyBbox;
          const center = new THREE.Vector3();
          bodyBbox.getCenter(center);
          const minY = Math.min(bodyBbox.min.y, fullBbox.min.y);
          const maxY = Math.max(bodyBbox.max.y, fullBbox.max.y);

          obj.position.set(-center.x, -minY, -center.z);
          this.modelBaseX = -center.x;
          this.modelMinY = minY;
          this.modelHeight = maxY - minY;
          this.bodyGroup.add(obj);
          this.modelRoot = obj;
          return;
        }
        mats.forEach((m) => m.dispose());
        texture?.dispose();
      } catch {
        // Fall back to procedural rig
      }
    }

    // Procedural fallback rig (also attaches articulated Parts[] if defined on the mob)
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x6d28d9,
      roughness: 0.5,
      metalness: 0.2,
    });
    this.mobMaterials.push(bodyMat);

    const torsoGeo = new THREE.SphereGeometry(0.35, 16, 16);
    torsoGeo.scale(1.0, 0.75, 1.4);
    const torsoMesh = new THREE.Mesh(torsoGeo, bodyMat);
    this.bodyGroup.add(torsoMesh);

    const headGeo = new THREE.SphereGeometry(0.22, 16, 16);
    headGeo.scale(1.0, 0.8, 1.0);
    const headMesh = new THREE.Mesh(headGeo, bodyMat);
    this.headGroup.add(headMesh);

    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: new THREE.Color(0xff2222),
      emissiveIntensity: 2.5,
    });
    const eyeGeo = new THREE.SphereGeometry(0.05, 8, 8);
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(0.1, 0.08, 0.18);
    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(-0.1, 0.08, 0.18);
    this.headGroup.add(leftEye, rightEye);

    const mandibleGeo = new THREE.ConeGeometry(0.04, 0.2, 8);
    mandibleGeo.rotateX(Math.PI / 2);
    const mandibleMat = new THREE.MeshStandardMaterial({ color: 0x1f2937 });
    const leftMandible = new THREE.Mesh(mandibleGeo, mandibleMat);
    leftMandible.position.set(0.08, -0.06, 0.22);
    const rightMandible = new THREE.Mesh(mandibleGeo, mandibleMat);
    rightMandible.position.set(-0.08, -0.06, 0.22);
    this.headGroup.add(leftMandible, rightMandible);
    this.mandibles = [leftMandible, rightMandible];

    if (parts.length > 0) {
      this.attachPartsToParent(this.bodyGroup, parts, loader, null);
      this.applyPartPoseTransforms(0);
    } else {
      const legGeo = new THREE.CylinderGeometry(0.03, 0.02, 0.45, 8);
      legGeo.translate(0, -0.225, 0);

      for (let i = 0; i < 6; i++) {
        const legGroup = new THREE.Group();
        const legMesh = new THREE.Mesh(legGeo, bodyMat);
        legGroup.add(legMesh);

        const side = i % 2 === 0 ? 1 : -1;
        const row = Math.floor(i / 2) - 1;
        legGroup.position.set(side * 0.3, 0, row * 0.25);
        legGroup.rotation.z = side * -0.55;
        this.limbsGroup.add(legGroup);
        this.legs.push(legGroup);
      }
    }
  }

  private restBodyY(): number {
    const scale = this.currentMob?.Scale ?? 1.0;
    return this.modelRoot ? 0 : 0.35 * scale;
  }

  /** World-space y of the mob's geometric centre at rest; the range spheres are centred there. */
  mobCenterY(): number {
    const s = this.rootGroup.scale.y || 1;
    if (this.modelRoot) return (this.modelHeight * s) / 2;
    const saved = this.bodyGroup.position.clone();
    this.bodyGroup.position.set(0, this.restBodyY(), 0);
    this.rootGroup.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.rootGroup);
    this.bodyGroup.position.copy(saved);
    return box.isEmpty() ? 0 : (box.min.y + box.max.y) / 2;
  }

  private updateRangeSpheres(): void {
    this.clearGroup(this.rangesGroup);
    this.rangesGroup.visible = this.rangesVisible;
    this.rangesGroup.position.set(0, this.mobCenterY(), 0);

    const mob = this.currentMob;
    if (!mob) return;

    const sightR = mob.SightRange ?? 14;
    const hearingR = mob.HearingRange ?? 4;
    const attackR = mob.AttackRange ?? 1.6;
    const fovDeg = mob.FieldOfView ?? 140;

    const sightGeo = new THREE.WireframeGeometry(new THREE.SphereGeometry(sightR, 20, 14));
    this.sightSphere = new THREE.LineSegments(
      sightGeo,
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35 }),
    );
    this.rangesGroup.add(this.sightSphere);

    const hearingGeo = new THREE.WireframeGeometry(new THREE.SphereGeometry(hearingR, 18, 12));
    this.hearingSphere = new THREE.LineSegments(
      hearingGeo,
      new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.45 }),
    );
    this.rangesGroup.add(this.hearingSphere);

    const attackGeo = new THREE.WireframeGeometry(new THREE.SphereGeometry(attackR, 16, 10));
    this.attackSphere = new THREE.LineSegments(
      attackGeo,
      new THREE.LineBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.65 }),
    );
    this.rangesGroup.add(this.attackSphere);

    const fovHalfRad = ((fovDeg / 2) * Math.PI) / 180;
    const coneRadius = Math.sin(fovHalfRad) * sightR;
    const coneHeight = Math.cos(fovHalfRad) * sightR;
    const coneGeo = new THREE.WireframeGeometry(new THREE.ConeGeometry(coneRadius, coneHeight, 16));
    coneGeo.rotateX(-Math.PI / 2);
    coneGeo.translate(0, 0, coneHeight / 2);
    this.fovCone = new THREE.LineSegments(
      coneGeo,
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.25 }),
    );
    this.rangesGroup.add(this.fovCone);
  }

  private build1mBlockReference(): void {
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const boxMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.25,
      roughness: 0.8,
    });
    const boxMesh = new THREE.Mesh(boxGeo, boxMat);

    const edgesGeo = new THREE.EdgesGeometry(boxGeo);
    const edgesMat = new THREE.LineBasicMaterial({ color: 0x60a5fa, linewidth: 2 });
    const edgesMesh = new THREE.LineSegments(edgesGeo, edgesMat);

    this.blockRefGroup.add(boxMesh);
    this.blockRefGroup.add(edgesMesh);
    this.blockRefGroup.position.set(1.2, 0.5, 0);
    this.blockRefGroup.visible = this.blockRefVisible;
  }

  private spawnHurtParticles(): void {
    this.clearGroup(this.hurtParticleGroup);

    const count = 25;
    const pGeo = new THREE.SphereGeometry(0.04, 6, 6);
    const r = this.currentMob?.DeathParticles?.Color?.r ?? 220;
    const g = this.currentMob?.DeathParticles?.Color?.g ?? 30;
    const b = this.currentMob?.DeathParticles?.Color?.b ?? 30;
    const pMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(r / 255, g / 255, b / 255) });

    for (let i = 0; i < count; i++) {
      const p = new THREE.Mesh(pGeo, pMat);
      p.position.set(0, 0.35, 0);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 2.5,
        Math.random() * 2.0 + 1.0,
        (Math.random() - 0.5) * 2.5,
      );
      (p as unknown as { velocity: THREE.Vector3 }).velocity = vel;
      this.hurtParticleGroup.add(p);
    }
  }

  private clearGroup(g: THREE.Group): void {
    const disposedTextures = new Set<THREE.Texture>();
    while (g.children.length > 0) {
      const c = g.children[0]!;
      g.remove(c);
      c.traverse((obj) => {
        if (
          obj instanceof THREE.Mesh ||
          obj instanceof THREE.LineSegments ||
          obj instanceof THREE.Line ||
          obj instanceof THREE.Points
        ) {
          obj.geometry?.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (!mat) continue;
            if ('map' in mat && mat.map && typeof (mat.map as THREE.Texture).dispose === 'function') {
              const tex = mat.map as THREE.Texture;
              if (!disposedTextures.has(tex)) {
                disposedTextures.add(tex);
                tex.dispose();
              }
            }
            mat.dispose();
          }
        }
      });
    }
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
    if (this.hudEl) {
      this.hudEl.remove();
      this.hudEl = null;
    }
    this.clearGroup(this.bodyGroup);
    disposeThreeScene(this.scene);
    if (this.renderer) {
      disposeRenderer(this.renderer);
      this.renderer = null;
    }
  }
}
