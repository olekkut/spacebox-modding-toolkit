import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { decode as decodePng } from 'fast-png';
import type { MobJSON } from '../../core/mobs';
import { decodePngToRgba } from '../../core/model-studio';
import { safeCreateRenderer, disposeThreeScene, createDefaultLights, makePixelDataTexture, disposeRenderer, trackPreview, untrackPreview } from './preview-utils';
import { trackRenderer } from '../components/graphics-prefs';

export type MobAnimationState = 'Idle' | 'Walk' | 'Eating' | 'Bite' | 'Hurt';

export class MobPreview {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private rafId = 0;

  private currentMob: MobJSON | null = null;
  private animState: MobAnimationState = 'Idle';

  // Hierarchical Rigging
  private rootGroup = new THREE.Group();
  private bodyGroup = new THREE.Group();
  private headGroup = new THREE.Group();
  private limbsGroup = new THREE.Group();
  private mandibles: THREE.Mesh[] = [];
  /** Loaded game model (single mesh): animated as a whole body since it has no separate limbs. */
  private modelRoot: THREE.Object3D | null = null;
  private legs: THREE.Group[] = [];
  private mobMaterials: THREE.MeshStandardMaterial[] = [];

  // Range Spheres & Overlays
  private rangesGroup = new THREE.Group();
  private modelMinY = 0;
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

  constructor(container: HTMLElement) {
    this.container = container;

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
      stub.textContent = '3D Mob Viewport (WebGL fallback)';
      this.container.appendChild(stub);
    }
  }

  public setMob(mob: MobJSON, modelObjText?: string, textureBytes?: Uint8Array): void {
    this.currentMob = mob;
    this.rebuildMobHierarchy(modelObjText, textureBytes);
    this.updateRangeSpheres();
  }

  /** Moves the live viewport into a freshly rendered container instead of creating another WebGL context. */
  public attachTo(container: HTMLElement): void {
    const self = this as unknown as { container: HTMLElement; renderer: THREE.WebGLRenderer | null; resizeObserver: ResizeObserver | null; resize?: () => void };
    if (self.container === container) return;
    self.resizeObserver?.disconnect();
    self.container = container;
    const el = self.renderer?.domElement;
    if (el) container.appendChild(el);
    if (self.resizeObserver && typeof ResizeObserver !== 'undefined') self.resizeObserver.observe(container);
    self.resize?.();
  }

  public setAnimationState(state: MobAnimationState): void {
    this.animState = state;
    this.animTimer = 0;
    if (state === 'Hurt') {
      this.hurtFlashTimer = 0.35;
      this.spawnHurtParticles();
    }
  }

  public setRangesVisible(visible: boolean): void {
    this.rangesVisible = visible;
    this.rangesGroup.visible = visible;
  }

  public setBlockReferenceVisible(visible: boolean): void {
    this.blockRefVisible = visible;
    this.blockRefGroup.visible = visible;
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

      // Frame the mob cleanly in an isometric 3/4 pose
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

      this.updateAnimation(dt);

      if (this.controls) {
        this.controls.update();
      }
      if (this.renderer) {
        this.renderer.render(this.scene, this.camera);
      }
    };
    animate();
  }

  private updateAnimation(dt: number): void {
    this.animTimer += dt;
    const time = this.animTimer;
    const scale = this.currentMob?.Scale ?? 1.0;

    // Reset base positions before applying state
    this.bodyGroup.position.set(0, this.restBodyY(), 0);
    this.bodyGroup.rotation.set(0, 0, 0);
    this.headGroup.position.set(0, 0.1 * scale, 0.45 * scale);
    this.headGroup.rotation.set(0, 0, 0);

    // Leg walk cycle baseline
    this.legs.forEach((leg, idx) => {
      const side = idx % 2 === 0 ? 1 : -1;
      const legPhase = (idx * Math.PI) / 3;
      leg.rotation.x = Math.sin(time * 3 + legPhase) * 0.15;
    });

    switch (this.animState) {
      case 'Walk': {
        // Skittering gait: quick vertical hops, side-to-side rock, slight yaw sway.
        this.bodyGroup.position.y += Math.abs(Math.sin(time * 7)) * 0.06 * scale;
        this.bodyGroup.rotation.z = Math.sin(time * 7) * 0.1;
        this.bodyGroup.rotation.y = Math.sin(time * 3.5) * 0.12;
        this.legs.forEach((leg, idx) => { leg.rotation.x = Math.sin(time * 9 + (idx * Math.PI) / 3) * 0.5; });
        break;
      }
      case 'Idle': {
        // Vertical breathing bob
        this.bodyGroup.position.y += Math.sin(time * 2.5) * 0.02 * scale;
        // Head slight turn
        this.headGroup.rotation.y = Math.sin(time * 1.5) * 0.08;
        this.bodyGroup.rotation.y = Math.sin(time * 0.9) * 0.1;
        break;
      }
      case 'Eating': {
        // Body crouch
        this.bodyGroup.position.y -= 0.06 * scale;
        // Head tilted down toward ground
        this.headGroup.rotation.x = 0.45;
        this.headGroup.position.y += Math.sin(time * 14.0) * 0.02;
        // Mandibles pinching
        const pinch = Math.sin(time * 18.0) * 0.15;
        if (this.mandibles[0]) this.mandibles[0].rotation.y = 0.2 + pinch;
        if (this.mandibles[1]) this.mandibles[1].rotation.y = -0.2 - pinch;
        break;
      }
      case 'Bite': {
        const period = Math.max(0.4, this.currentMob?.AttackCooldown ?? 1.2);
        const cycle = (time % period) / period; // 0..1
        if (cycle < 0.3) {
          // Windup: coil backward
          const t = cycle / 0.3;
          this.bodyGroup.position.z -= 0.15 * t * scale;
          this.headGroup.rotation.x = -0.2 * t;
          if (this.mandibles[0]) this.mandibles[0].rotation.y = 0.4 * t;
          if (this.mandibles[1]) this.mandibles[1].rotation.y = -0.4 * t;
        } else if (cycle < 0.5) {
          // Strike lunge forward
          const t = (cycle - 0.3) / 0.2;
          this.bodyGroup.position.z = (-0.15 + 0.5 * t) * scale;
          this.headGroup.rotation.x = 0.2 * t;
          // Clamp shut
          if (this.mandibles[0]) this.mandibles[0].rotation.y = -0.3 * t;
          if (this.mandibles[1]) this.mandibles[1].rotation.y = 0.3 * t;
        } else {
          // Recovery
          const t = (cycle - 0.5) / 0.5;
          this.bodyGroup.position.z = 0.35 * (1 - t) * scale;
        }
        break;
      }
      case 'Hurt': {
        // Flinch recoil
        this.bodyGroup.position.z -= 0.2 * scale;
        this.bodyGroup.rotation.z = Math.sin(time * 25.0) * 0.12;
        break;
      }
    }

    if (this.modelRoot) {
      // Breathing / gait squash-and-stretch on the loaded model (1.0 = resting).
      const rate = this.animState === 'Walk' ? 7 : this.animState === 'Bite' ? 10 : 2.5;
      const amp = this.animState === 'Walk' ? 0.05 : this.animState === 'Hurt' ? 0.08 : 0.03;
      const k = Math.sin(time * rate) * amp;
      this.modelRoot.scale.set(1 - k * 0.5, 1 + k, 1 - k * 0.5);
      // Keep the feet on the floor while squashing: the baseline stays at y = 0 (hops only go up).
      this.modelRoot.position.y = -this.modelRoot.scale.y * this.modelMinY;
      this.bodyGroup.position.y = Math.max(0, this.bodyGroup.position.y - this.restBodyY());
    }

    // Hurt flash handling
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

    // Update hurt particles
    if (this.hurtParticleGroup.children.length > 0) {
      this.hurtParticleGroup.children.forEach((p) => {
        const vel = (p as unknown as { velocity: THREE.Vector3 }).velocity;
        if (vel) {
          p.position.addScaledVector(vel, dt);
          vel.y -= 9.8 * dt; // gravity
        }
        p.scale.multiplyScalar(0.96);
      });
    }
  }

  private rebuildMobHierarchy(objText?: string, textureBytes?: Uint8Array): void {
    // Clear old children and keep headGroup / limbsGroup attached to bodyGroup for procedural rigs.
    this.clearGroup(this.bodyGroup);
    this.clearGroup(this.headGroup);
    this.clearGroup(this.limbsGroup);
    this.bodyGroup.add(this.headGroup);
    this.bodyGroup.add(this.limbsGroup);
    this.mandibles = [];
    this.legs = [];
    this.modelRoot = null;
    this.mobMaterials = [];

    const scale = typeof this.currentMob?.Scale === 'number' && this.currentMob.Scale > 0 ? this.currentMob.Scale : 1.0;
    this.rootGroup.scale.set(scale, scale, scale);

    if (objText && objText.trim().length > 0) {
      try {
        const loader = new OBJLoader();
        const obj = loader.parse(objText);

        let texture: THREE.DataTexture | null = null;
        if (textureBytes && textureBytes.length > 0) {
          try {
            const dec = decodePng(textureBytes);
            texture = makePixelDataTexture(decodePngToRgba(textureBytes, dec.width, dec.height), dec.width, dec.height);
          } catch {
            texture = null;
          }
        }

        const bbox = new THREE.Box3().setFromObject(obj);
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

        // Guard against empty / malformed OBJ (e.g. HTML error page parsed silently by OBJLoader).
        if (meshCount > 0 && !bbox.isEmpty()) {
          const center = new THREE.Vector3();
          bbox.getCenter(center);
          // Centred on x/z, lowest point exactly on the floor (y = 0), same floor as the 1m reference cube.
          obj.position.set(-center.x, -bbox.min.y, -center.z);
          this.modelMinY = bbox.min.y;
          this.modelHeight = bbox.max.y - bbox.min.y;
          this.mobMaterials.push(...mats);
          this.bodyGroup.add(obj);
          this.modelRoot = obj;
          return;
        }
        mats.forEach((m) => m.dispose());
        texture?.dispose();
      } catch {
        // Fall back to procedural insectoid rig
      }
    }

    // Procedural Alien Insectoid Rig
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x6d28d9, // purple chitin
      roughness: 0.5,
      metalness: 0.2,
    });
    this.mobMaterials.push(bodyMat);

    // Torso / Abdomen segments
    const torsoGeo = new THREE.SphereGeometry(0.35, 16, 16);
    torsoGeo.scale(1.0, 0.75, 1.4);
    const torsoMesh = new THREE.Mesh(torsoGeo, bodyMat);
    this.bodyGroup.add(torsoMesh);

    // Head
    const headGeo = new THREE.SphereGeometry(0.22, 16, 16);
    headGeo.scale(1.0, 0.8, 1.0);
    const headMesh = new THREE.Mesh(headGeo, bodyMat);
    this.headGroup.add(headMesh);

    // Glowing Eyes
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

    // Mandibles
    const mandibleGeo = new THREE.ConeGeometry(0.04, 0.2, 8);
    mandibleGeo.rotateX(Math.PI / 2);
    const mandibleMat = new THREE.MeshStandardMaterial({ color: 0x1f2937 });
    const leftMandible = new THREE.Mesh(mandibleGeo, mandibleMat);
    leftMandible.position.set(0.08, -0.06, 0.22);
    const rightMandible = new THREE.Mesh(mandibleGeo, mandibleMat);
    rightMandible.position.set(-0.08, -0.06, 0.22);
    this.headGroup.add(leftMandible, rightMandible);
    this.mandibles = [leftMandible, rightMandible];

    // 6 Articulated Legs
    const legGeo = new THREE.CylinderGeometry(0.03, 0.02, 0.45, 8);
    legGeo.translate(0, -0.225, 0);

    for (let i = 0; i < 6; i++) {
      const legGroup = new THREE.Group();
      const legMesh = new THREE.Mesh(legGeo, bodyMat);
      legGroup.add(legMesh);

      const side = i % 2 === 0 ? 1 : -1;
      const row = Math.floor(i / 2) - 1; // -1, 0, 1
      legGroup.position.set(side * 0.3, 0, row * 0.25);
      legGroup.rotation.z = side * -0.55;
      this.limbsGroup.add(legGroup);
      this.legs.push(legGroup);
    }
  }

  /** Rest height of the body: the loaded model stands on the floor, the procedural rig on its legs. */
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

    // Sight Sphere (Cyan)
    const sightGeo = new THREE.WireframeGeometry(new THREE.SphereGeometry(sightR, 20, 14));
    this.sightSphere = new THREE.LineSegments(
      sightGeo,
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35 })
    );
    this.rangesGroup.add(this.sightSphere);

    // Hearing Sphere (Amber)
    const hearingGeo = new THREE.WireframeGeometry(new THREE.SphereGeometry(hearingR, 18, 12));
    this.hearingSphere = new THREE.LineSegments(
      hearingGeo,
      new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.45 })
    );
    this.rangesGroup.add(this.hearingSphere);

    // Attack Sphere (Crimson)
    const attackGeo = new THREE.WireframeGeometry(new THREE.SphereGeometry(attackR, 16, 10));
    this.attackSphere = new THREE.LineSegments(
      attackGeo,
      new THREE.LineBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.65 })
    );
    this.rangesGroup.add(this.attackSphere);

    // FOV Cone wireframe
    const fovHalfRad = ((fovDeg / 2) * Math.PI) / 180;
    const coneRadius = Math.sin(fovHalfRad) * sightR;
    const coneHeight = Math.cos(fovHalfRad) * sightR;
    const coneGeo = new THREE.WireframeGeometry(new THREE.ConeGeometry(coneRadius, coneHeight, 16));
    coneGeo.rotateX(-Math.PI / 2);
    coneGeo.translate(0, 0, coneHeight / 2);
    this.fovCone = new THREE.LineSegments(
      coneGeo,
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.25 })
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
        (Math.random() - 0.5) * 2.5
      );
      (p as unknown as { velocity: THREE.Vector3 }).velocity = vel;
      this.hurtParticleGroup.add(p);
    }
  }

  private clearGroup(g: THREE.Group): void {
    while (g.children.length > 0) {
      const c = g.children[0]!;
      g.remove(c);
      c.traverse((obj) => {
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
    disposeThreeScene(this.scene);
    if (this.renderer) {
      disposeRenderer(this.renderer);
      this.renderer = null;
    }
  }
}
