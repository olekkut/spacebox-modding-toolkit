import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { ProjectileJSON } from '../../core/projectiles';
import { safeCreateRenderer, disposeThreeScene, createDefaultLights, disposeRenderer, trackPreview, untrackPreview } from './preview-utils';
import { trackRenderer } from '../components/graphics-prefs';

export type ProjectilePreviewMode = 'flight' | 'static';

function clampFinite(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, n));
}

export class ProjectilePreview {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private rafId = 0;

  private mode: ProjectilePreviewMode = 'flight';
  private currentProj: ProjectileJSON | null = null;

  // Visual Meshes
  private projRoot: THREE.Group = new THREE.Group();
  private beamMesh: THREE.Mesh | null = null;
  private trailLine: THREE.Line | null = null;
  private explosionGroup: THREE.Group = new THREE.Group();
  private explosionSphere: THREE.Mesh | null = null;
  private shockwaveRing: THREE.Mesh | null = null;
  private sparkParticles: THREE.Points | null = null;
  private trackLine: THREE.Line | null = null;
  private refLine: THREE.Line | null = null;
  private gridHelper: THREE.GridHelper | null = null;

  // Animation / Flight Simulation state
  private flightZ = 0;
  private maxDistance = 30;
  private flightSpeed = 15;
  private exploding = false;
  private explodeTimer = 0;
  private readonly explodeDuration = 0.5;
  private trailPositions: THREE.Vector3[] = [];
  private lastTime = 0;

  constructor(container: HTMLElement) {
    this.container = container;

    this.scene.background = new THREE.Color(0x141416);
    createDefaultLights(this.scene);

    this.gridHelper = new THREE.GridHelper(40, 40, 0x383842, 0x222227);
    this.gridHelper.position.y = -1;
    this.scene.add(this.gridHelper);

    this.scene.add(this.projRoot);
    this.scene.add(this.explosionGroup);

    const width = Math.max(10, container.clientWidth || 300);
    const height = Math.max(10, container.clientHeight || 300);
    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    this.camera.position.set(4, 3, -4);
    this.camera.lookAt(0, 0, 10);

    this.renderer = safeCreateRenderer();
    if (this.renderer) trackPreview(this, () => this.container);
    if (this.renderer) {
      this.renderer.setSize(width, height);
      trackRenderer(this.renderer);
      this.container.appendChild(this.renderer.domElement);

      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.05;
      this.controls.target.set(0, 0, 10);

      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);

      this.lastTime = performance.now();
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
      stub.textContent = '3D Projectile Viewport (WebGL fallback)';
      this.container.appendChild(stub);
    }
  }

  public setProjectile(proj: ProjectileJSON): void {
    this.currentProj = proj;
    this.rebuildProjectileMeshes();
    this.triggerFireAnimation();
  }

  /** Applies edited values in place (same WebGL context, same camera); the running flight keeps going. */
  public update(proj: ProjectileJSON): void {
    this.currentProj = proj;
    this.rebuildProjectileMeshes();
  }

  /** Moves the live viewport into a freshly rendered container instead of creating another WebGL context. */
  public attachTo(container: HTMLElement): void {
    if (this.container === container) return;
    this.resizeObserver?.disconnect();
    this.container = container;
    const el = this.renderer?.domElement;
    if (el) container.appendChild(el);
    if (this.hudEl) {
      if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
      container.appendChild(this.hudEl);
    }
    if (this.resizeObserver && typeof ResizeObserver !== 'undefined') this.resizeObserver.observe(container);
    this.resize();
  }

  public setMode(mode: ProjectilePreviewMode): void {
    this.mode = mode;
    if (mode === 'static') {
      this.projRoot.position.set(0, 0, 0);
      this.projRoot.visible = true;
      this.explosionGroup.visible = false;
      this.camera.position.set(0, 1.2, 2.5);
      this.camera.lookAt(0, 0, 0);
      if (this.controls) {
        this.controls.target.set(0, 0, 0);
        this.controls.update();
      }
    } else {
      this.camera.position.set(4, 3, -4);
      this.camera.lookAt(0, 0, 10);
      if (this.controls) {
        this.controls.target.set(0, 0, 10);
        this.controls.update();
      }
      this.triggerFireAnimation();
    }
  }

  public setGridVisible(visible: boolean): void {
    if (this.gridHelper) {
      this.gridHelper.visible = visible;
    }
  }

  public resetCamera(): void {
    if (this.mode === 'static') {
      this.camera.position.set(0, 1.2, 2.5);
      this.camera.lookAt(0, 0, 0);
      if (this.controls) {
        this.controls.target.set(0, 0, 0);
        this.controls.update();
      }
    } else {
      this.camera.position.set(4, 3, -4);
      this.camera.lookAt(0, 0, 10);
      if (this.controls) {
        this.controls.target.set(0, 0, 10);
        this.controls.update();
      }
    }
  }

  public triggerFireAnimation(): void {
    this.flightZ = 0;
    this.exploding = false;
    this.explodeTimer = 0;
    this.trailPositions = [];
    this.projRoot.visible = true;
    this.explosionGroup.visible = false;
  }

  private rebuildProjectileMeshes(): void {
    while (this.projRoot.children.length > 0) {
      const obj = this.projRoot.children[0]!;
      this.projRoot.remove(obj);
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    }

    if (this.trailLine) {
      this.scene.remove(this.trailLine);
      this.trailLine.geometry.dispose();
      if (Array.isArray(this.trailLine.material)) {
        this.trailLine.material.forEach((m) => m.dispose());
      } else {
        this.trailLine.material.dispose();
      }
      this.trailLine = null;
    }

    const proj: ProjectileJSON = this.currentProj ?? { Speed: 15, MaxTravelDistance: 100, Damage: 20 };
    const lookName = typeof proj.Look === 'string' ? proj.Look.trim() : '';
    const lookScale = clampFinite(proj.LookScale, 0.05, 10, 1.0);
    const thickness = clampFinite(proj.Thickness, 0.01, 4, 0.2) * lookScale;
    const length = clampFinite(proj.Length, 0.05, 40, 1.0) * lookScale;
    // RicochetAngle is edited as a free number; keep it inside 0..90 so nothing derived from it can become NaN.
    proj.RicochetAngle = clampFinite(proj.RicochetAngle, 0, 90, 0);

    const r = clampFinite(proj.Color?.r, 0, 255, 0);
    const g = clampFinite(proj.Color?.g, 0, 255, 0);
    const b = clampFinite(proj.Color?.b, 0, 255, 255);
    const color = new THREE.Color(r / 255, g / 255, b / 255);

    if (lookName) {
      // Custom 0.1.6 Look silhouette (e.g. swarm_needle): tapered crystalline dart oriented along +Z, scaled by LookScale.
      const dartRadius = Math.max(0.03, thickness * 1.35);
      const coneGeo = new THREE.ConeGeometry(dartRadius, length, 6);
      coneGeo.rotateX(Math.PI / 2);
      const coneMat = new THREE.MeshStandardMaterial({
        color,
        emissive: color.clone().multiplyScalar(0.35),
        roughness: 0.35,
        metalness: 0.25,
      });
      this.beamMesh = new THREE.Mesh(coneGeo, coneMat);
      this.projRoot.add(this.beamMesh);
    } else {
      const coreGeo = new THREE.BoxGeometry(thickness, thickness, length);
      const coreMat = new THREE.MeshBasicMaterial({ color });
      this.beamMesh = new THREE.Mesh(coreGeo, coreMat);
      this.projRoot.add(this.beamMesh);
    }
    this.projRoot.scale.set(1, 1, 1);

    // Trailing wake ribbon
    const trailGeo = new THREE.BufferGeometry();
    const trailPositions = new Float32Array(32 * 3);
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    const trailMat = new THREE.LineBasicMaterial({
      color: proj.Emp ? new THREE.Color(0x5ad2ff) : color,
      transparent: true,
      opacity: 0.65,
    });
    this.trailLine = new THREE.Line(trailGeo, trailMat);
    this.scene.add(this.trailLine);

    // Explosion / EMP setup
    const baseRadius = clampFinite(proj.ImpactExplosionRadius, 0, 50, proj.Emp ? 2.2 : 1.5);
    this.rebuildExplosionMeshes(color, baseRadius, Boolean(proj.Emp));

    this.updateHud(proj);
    this.flightSpeed = Math.max(5, clampFinite(proj.Speed, 0, 2000, 15) * 0.75);
    this.maxDistance = Math.min(30, clampFinite(proj.MaxTravelDistance, 1, 100000, 100));
    this.rebuildGuides();
  }

  /** Grey trajectory track plus a thin white 1.0-unit reference line offset to its right. */
  private rebuildGuides(): void {
    for (const l of [this.trackLine, this.refLine]) {
      if (!l) continue;
      this.scene.remove(l);
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
    }
    const mk = (pts: number[], color: number): THREE.Line => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      return new THREE.Line(g, new THREE.LineBasicMaterial({ color }));
    };
    this.trackLine = mk([0, 0, -1, 0, 0, this.maxDistance], 0x55555f);
    const rx = 1.8, cap = 0.14;
    this.refLine = mk([rx - cap, 0, 0, rx + cap, 0, 0, rx, 0, 0, rx, 0, 1, rx - cap, 0, 1, rx + cap, 0, 1], 0xffffff);
    this.scene.add(this.trackLine, this.refLine);
  }

  private hudEl: HTMLElement | null = null;

  /** Top HUD line: flight time, damage and block damage, plus Look / EMP tags and 1-block ruler legend. */
  private updateHud(proj: ProjectileJSON): void {
    if (!this.renderer) return;
    if (!this.hudEl) {
      this.hudEl = document.createElement('div');
      this.hudEl.className = 'pr-hud';
      this.hudEl.style.cssText = 'position:absolute;left:6px;top:4px;right:6px;color:#dcdce0;font:11px "Cascadia Mono",Consolas,monospace;pointer-events:none;text-shadow:0 1px 2px #000;';
      if (getComputedStyle(this.container).position === 'static') this.container.style.position = 'relative';
      this.container.appendChild(this.hudEl);
    }
    const speed = clampFinite(proj.Speed, 0.001, 100000, 5);
    const dist = clampFinite(proj.MaxTravelDistance, 0, 1e6, 100);
    const t = dist / speed;
    const extras: string[] = [];
    if (proj.Look) {
      const ls = clampFinite(proj.LookScale, 0.05, 10, 1);
      extras.push(`Look: ${proj.Look} (${ls}x)`);
    }
    if (proj.Emp) {
      extras.push(`EMP ${proj.Emp.StunSeconds ?? 0}s`);
    }
    const extraSuffix = extras.length ? ` [${extras.join(', ')}]` : '';
    this.hudEl.textContent = `Flight time ${t.toFixed(2)}s, damage ${proj.Damage ?? 0} / blocks ${proj.DamageBlocks ?? 0}${extraSuffix}. White line = 1 block`;
  }

  private rebuildExplosionMeshes(color: THREE.Color, radius: number, isEmp: boolean): void {
    while (this.explosionGroup.children.length > 0) {
      const obj = this.explosionGroup.children[0]!;
      this.explosionGroup.remove(obj);
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    }

    const maxR = Math.max(0.8, radius);

    // Expanding flash sphere
    const sphereGeo = new THREE.SphereGeometry(maxR, 20, 20);
    const sphereMat = new THREE.MeshStandardMaterial({
      color: isEmp ? new THREE.Color(0x5ad2ff) : color,
      emissive: new THREE.Color(isEmp ? 0x2299ff : 0xffaa22),
      emissiveIntensity: 2.5,
      transparent: true,
      opacity: 0.9,
    });
    this.explosionSphere = new THREE.Mesh(sphereGeo, sphereMat);
    this.explosionGroup.add(this.explosionSphere);

    // Shockwave ring
    const ringGeo = new THREE.RingGeometry(0.1, isEmp ? 0.55 : 0.4, 32);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: isEmp ? 0x70e2ff : 0xffffff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.shockwaveRing = new THREE.Mesh(ringGeo, ringMat);
    this.explosionGroup.add(this.shockwaveRing);

    // Spark particles
    const particleCount = 45;
    const particlePositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount * 3; i++) {
      particlePositions[i] = (Math.random() - 0.5) * 0.2;
    }
    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    const particleMat = new THREE.PointsMaterial({
      color: isEmp ? 0x80ecff : 0xffdd44,
      size: 0.12,
      transparent: true,
      opacity: 0.9,
    });
    this.sparkParticles = new THREE.Points(particleGeo, particleMat);
    this.explosionGroup.add(this.sparkParticles);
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
      const dt = Math.min(0.1, (now - this.lastTime) / 1000);
      this.lastTime = now;

      if (this.mode === 'flight') {
        this.updateFlightSimulation(dt);
      }

      if (this.controls) {
        this.controls.update();
      }
      if (this.renderer) {
        this.renderer.render(this.scene, this.camera);
      }
    };
    animate();
  }

  private updateFlightSimulation(dt: number): void {
    if (!this.exploding) {
      this.flightZ += this.flightSpeed * dt;
      this.projRoot.position.set(0, 0, this.flightZ);

      this.trailPositions.unshift(this.projRoot.position.clone());
      if (this.trailPositions.length > 20) {
        this.trailPositions.pop();
      }
      this.updateTrailMesh();

      if (this.flightZ >= this.maxDistance) {
        this.flightZ = this.maxDistance;
        this.exploding = true;
        this.explodeTimer = 0;
        this.projRoot.visible = false;
        this.explosionGroup.position.set(0, 0, this.maxDistance);
        this.explosionGroup.visible = true;
      }
    } else {
      this.explodeTimer += dt;
      const progress = Math.min(1.0, this.explodeTimer / this.explodeDuration);

      if (this.explosionSphere) {
        const s = 0.2 + progress * 1.8;
        this.explosionSphere.scale.set(s, s, s);
        (this.explosionSphere.material as THREE.MeshStandardMaterial).opacity = Math.max(0, 0.9 * (1 - progress));
      }

      if (this.shockwaveRing) {
        const s = 0.5 + progress * 4.0;
        this.shockwaveRing.scale.set(s, s, s);
        (this.shockwaveRing.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.8 * (1 - progress));
      }

      if (this.sparkParticles) {
        const pos = this.sparkParticles.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const y = pos.getY(i);
          const z = pos.getZ(i);
          pos.setXYZ(i, x * 1.05, y * 1.05, z * 1.05);
        }
        pos.needsUpdate = true;
        (this.sparkParticles.material as THREE.PointsMaterial).opacity = Math.max(0, 0.9 * (1 - progress));
      }

      if (this.explodeTimer >= this.explodeDuration + 0.3) {
        this.triggerFireAnimation();
      }
    }
  }

  private updateTrailMesh(): void {
    if (!this.trailLine) return;
    const attr = this.trailLine.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < attr.count; i++) {
      const pt = this.trailPositions[i] ?? this.projRoot.position;
      arr[i * 3] = pt.x;
      arr[i * 3 + 1] = pt.y;
      arr[i * 3 + 2] = pt.z;
    }
    attr.needsUpdate = true;
  }

  private disposed = false;

  get isDisposed(): boolean {
    return this.disposed;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.trackLine = null;
    this.refLine = null;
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
    if (this.trailLine) {
      this.scene.remove(this.trailLine);
      this.trailLine.geometry.dispose();
      (this.trailLine.material as THREE.Material).dispose();
      this.trailLine = null;
    }
    disposeThreeScene(this.scene);
    if (this.renderer) {
      disposeRenderer(this.renderer);
      this.renderer = null;
    }
  }
}
