import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { StudioStore } from '../studio-store';
import type { ModHubCallbacks } from '../mod-hub-types';
import {
  buildFileTree,
  classifyFileType,
  validateFilePath,
  isProtectedGameSetFile,
  type FileTreeNode,
} from '../../core/all-files';
import { parseLooseJson } from '../../core/gameset';
import { parseObjToStudioMesh } from '../../core/model-studio';
import { escapeHtml, highlightJsonHtml, highlightWikitextHtml } from '../../core/syntax-highlight';
import { safeCreateRenderer, disposeThreeScene, createDefaultLights, disposeRenderer, trackPreview, untrackPreview } from '../preview/preview-utils';
import { iconSvg, iconForExtension } from '../components/icons';
import { Splitter } from '../components/splitter';

export class AllFilesPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private callbacks?: ModHubCallbacks;
  private unsub: (() => void) | null = null;
  private selectedPath: string | null = 'config.json';
  private isRawEditor = false;
  private objWireframe = false;
  private objectUrls: string[] = [];
  private leftSplitter: Splitter | null = null;

  // Live 3D .obj preview state
  private objRenderer: THREE.WebGLRenderer | null = null;
  private objScene: THREE.Scene | null = null;
  private objControls: OrbitControls | null = null;
  private objResizeObserver: ResizeObserver | null = null;
  private objRafId = 0;

  constructor(container: HTMLElement, store: StudioStore, callbacks?: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    this.callbacks = callbacks;
    this.ensureDefaultFiles();
    this.unsub = this.store.subscribe((kind) => {
      if (this.container.dataset?.hubHidden === '1') return;
      if (kind !== 'block' && this.container.children.length > 0) {
        this.render();
      }
    });
  }

  private ensureDefaultFiles(): void {
    const rawFiles = this.store.entities.rawFiles;
    if (!rawFiles.has('config.json')) {
      const configStr = JSON.stringify(
        {
          modId: this.store.workspace.modId || 'default_mod',
          modName: this.store.workspace.modName || 'Default Mod',
          version: this.store.workspace.version || '0.1.0',
          author: this.store.workspace.author || 'Unknown',
        },
        null,
        2,
      );
      this.store.setRawFile('config.json', new TextEncoder().encode(configStr), { markDirty: false });
    }
  }

  private getAllFilePaths(): string[] {
    const paths = new Set<string>();
    paths.add('config.json');

    for (const k of this.store.entities.rawFiles.keys()) {
      paths.add(k);
    }
    // The files the workspace really produces (real paths and bytes), instead of guessed paths.
    for (const k of Object.keys(this.store.getGeneratedFiles())) paths.add(k);
    for (const [id] of this.store.entities.items) {
      paths.add(`Items/${id}.json`);
    }
    for (const [id] of this.store.entities.projectiles) {
      paths.add(`Projectiles/${id}.json`);
    }
    for (const [id] of this.store.entities.mobs) {
      paths.add(`Mobs/${id}.json`);
    }
    for (const snd of this.store.entities.soundFiles.keys()) {
      paths.add(snd);
    }

    return Array.from(paths).sort();
  }

  private readFileBytes(path: string): Uint8Array {
    const found = this.store.getFileBytes(path);
    if (found && found.byteLength > 0) return found;
    if (this.store.entities.rawFiles.has(path)) {
      return this.store.entities.rawFiles.get(path)!;
    }
    if (path.toLowerCase() === 'config.json') {
      const str = JSON.stringify(
        {
          modId: this.store.workspace.modId,
          modName: this.store.workspace.modName,
          version: this.store.workspace.version,
          author: this.store.workspace.author,
          description: this.store.workspace.description,
        },
        null,
        2,
      );
      return new TextEncoder().encode(str);
    }
    if (path.toLowerCase().endsWith('.obj')) {
      const baseName = path.split('/').pop()?.replace(/\.obj$/i, '') || 'block';
      const objStr = [
        `# Spacebox Studio OBJ Mesh: ${baseName}`,
        `o ${baseName}`,
        'v -0.5 -0.5  0.5',
        'v  0.5 -0.5  0.5',
        'v  0.5  0.5  0.5',
        'v -0.5  0.5  0.5',
        'v -0.5 -0.5 -0.5',
        'v  0.5 -0.5 -0.5',
        'v  0.5  0.5 -0.5',
        'v -0.5  0.5 -0.5',
        'vn  0  0  1',
        'vn  0  0 -1',
        'vn  0  1  0',
        'vn  0 -1  0',
        'vn  1  0  0',
        'vn -1  0  0',
        'f 1//1 2//1 3//1 4//1',
        'f 6//2 5//2 8//2 7//2',
        'f 4//3 3//3 7//3 8//3',
        'f 5//4 6//4 2//4 1//4',
        'f 2//5 6//5 7//5 3//5',
        'f 5//6 1//6 4//6 8//6',
      ].join('\n');
      return new TextEncoder().encode(objStr);
    }
    if (path.endsWith('.json')) {
      return new TextEncoder().encode(JSON.stringify({ path, note: 'Virtual entity file' }, null, 2));
    }
    return new Uint8Array(0);
  }

  private objTrack = { dispose: () => this.cleanupObjPreview() };

  private cleanupObjPreview(): void {
    if (this.objRafId) {
      cancelAnimationFrame(this.objRafId);
      this.objRafId = 0;
    }
    if (this.objResizeObserver) {
      this.objResizeObserver.disconnect();
      this.objResizeObserver = null;
    }
    if (this.objControls) {
      this.objControls.dispose();
      this.objControls = null;
    }
    if (this.objScene) {
      disposeThreeScene(this.objScene);
      this.objScene = null;
    }
    if (this.objRenderer) {
      disposeRenderer(this.objRenderer);
      this.objRenderer = null;
    }
    untrackPreview(this.objTrack);
  }

  mount(): void {
    this.render();
  }

  render(): void {
    this.cleanupObjectUrls();
    this.cleanupObjPreview();
    if (this.container.dataset?.hubHidden === '1') {
      return;
    }
    if (this.leftSplitter) {
      this.leftSplitter.destroy();
      this.leftSplitter = null;
    }

    const allPaths = this.getAllFilePaths();
    if (!this.selectedPath || !allPaths.includes(this.selectedPath)) {
      this.selectedPath = allPaths[0] || 'config.json';
    }

    const tree = buildFileTree(allPaths);
    const fileType = classifyFileType(this.selectedPath);
    const isObjFile = fileType.extension === 'obj';
    const canToggleRaw = fileType.isText || isObjFile;
    const isProtected = isProtectedGameSetFile(this.selectedPath);
    const selectedBytes = this.readFileBytes(this.selectedPath);

    this.container.innerHTML = `
      <div id="fil-layout-root" class="all-files-panel" style="display:grid;grid-template-columns:var(--fil-left, 280px) minmax(0, 1fr);height:100%;width:100%;min-height:0;overflow:hidden;background:var(--bg);">
        <!-- LEFT PANE: File Tree Outliner -->
        <aside id="fil-left-pane" class="dcc-pane" style="border-right:1px solid var(--line);position:relative;">
          <div class="dcc-pane-hdr">
            <span>GameSet Files <small style="color:var(--dim);font-weight:400;">(${allPaths.length})</small></span>
          </div>
          <div class="dcc-subbar" style="flex-direction:column;align-items:stretch;gap:4px;padding:4px 8px;">
            <div style="display:flex;gap:4px;">
              <input type="text" id="fil-new-path" class="dcc-input" placeholder="folder/new_file.json" />
              <button type="button" id="fil-create-btn" class="dcc-icon-btn" style="flex-shrink:0;">${iconSvg('plus', 11)} New</button>
            </div>
            <div id="fil-path-error" style="display:none;color:var(--bad);font-size:10.5px;"></div>
          </div>
          <div id="fil-tree-container" class="dcc-outliner" style="padding:4px 0;">
            ${this.renderTreeNodes(tree.children || [], 0)}
          </div>
        </aside>

        <!-- RIGHT PANE: File Inspector / 3D OBJ Preview / Raw Text Editor -->
        <section class="dcc-pane" style="background:var(--bg);display:flex;flex-direction:column;">
          <div class="dcc-pane-hdr" style="background:var(--panel);">
            <div style="display:flex;align-items:center;gap:6px;min-width:0;">
              ${iconForExtension(fileType.extension)}
              <code id="fil-selected-path" style="font-size:11.5px;color:var(--text);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(this.selectedPath)}</code>
              <span class="mono" style="font-size:10px;padding:1px 5px;background:var(--panel2);border:1px solid var(--line2);border-radius:2px;color:var(--dim);">
                ${isObjFile ? '3D MESH (OBJ)' : fileType.isBinary ? `BINARY (${escapeHtml(fileType.extension.toUpperCase())})` : `TEXT (${escapeHtml(fileType.extension.toUpperCase())})`}
              </span>
              ${
                isProtected
                  ? `<span class="mono" style="font-size:10px;padding:1px 5px;background:#261e12;color:var(--warn);border:1px solid #5c451e;border-radius:2px;">${iconSvg('lock', 10)} PROTECTED</span>`
                  : ''
              }
            </div>

            <div style="display:flex;align-items:center;gap:4px;">
              ${
                canToggleRaw
                  ? `
                <button type="button" id="fil-raw-toggle" class="dcc-icon-btn ${this.isRawEditor ? 'on' : ''}">
                  ${this.isRawEditor ? (isObjFile ? '3D Mesh Preview' : 'Structured View') : 'Raw Text Editor'}
                </button>
              `
                  : ''
              }
              <button type="button" id="fil-delete-btn" class="dcc-icon-btn btn-danger" ${isProtected ? 'disabled title="Protected root file cannot be deleted"' : ''}>
                ${iconSvg('trash', 12)} Delete
              </button>
            </div>
          </div>

          <div id="fil-editor-error" style="display:none;padding:4px 8px;background:#2a1618;border-bottom:1px solid var(--bad);color:var(--bad);font-size:11px;"></div>

          <div id="fil-content-area" style="flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;">
            ${this.renderContentArea(this.selectedPath, fileType, selectedBytes)}
          </div>
        </section>
      </div>
    `;

    const layoutRoot = this.container.querySelector('#fil-layout-root') as HTMLElement | null;
    const leftPane = this.container.querySelector('#fil-left-pane') as HTMLElement | null;
    if (layoutRoot && leftPane) {
      this.leftSplitter = new Splitter({
        id: 'fil-left',
        container: layoutRoot,
        targetPanel: leftPane,
        cssVar: '--fil-left',
        defaultPx: 280,
        minPx: 180,
        maxPx: 480,
        direction: 'left',
      });
    }

    if (isObjFile && !this.isRawEditor) {
      const objText = new TextDecoder().decode(selectedBytes);
      this.mountObj3dPreview(objText);
    }

    this.attachEvents(this.selectedPath, fileType);
  }

  private renderTreeNodes(nodes: FileTreeNode[], depth: number): string {
    return nodes
      .map((node) => {
        const padLeft = 8 + depth * 12;
        if (node.type === 'directory') {
          return `
            <div class="fil-tree-dir" data-path="${escapeHtml(node.path)}">
              <div style="padding:2px 8px 2px ${padLeft}px;font-size:11px;font-weight:600;color:var(--dim);display:flex;align-items:center;gap:5px;user-select:none;">
                ${iconSvg('folder', 12)}
                <span>${escapeHtml(node.name)}</span>
              </div>
              <div>
                ${this.renderTreeNodes(node.children || [], depth + 1)}
              </div>
            </div>
          `;
        } else {
          const isSelected = node.path === this.selectedPath;
          const ext = node.path.split('.').pop() || '';
          return `
            <div class="fil-tree-file dcc-outliner-row ${isSelected ? 'sel' : ''}" data-path="${escapeHtml(node.path)}" style="padding-left:${padLeft}px;">
              ${iconForExtension(ext)}
              <span class="mono" style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(node.name)}</span>
            </div>
          `;
        }
      })
      .join('');
  }

  private renderContentArea(
    path: string,
    fileType: { isBinary: boolean; isText: boolean; extension: string },
    bytes: Uint8Array,
  ): string {
    if (fileType.extension === 'obj' && !this.isRawEditor) {
      const text = new TextDecoder().decode(bytes);
      const parsed = parseObjToStudioMesh(text);
      const vCount = parsed.positions.length / 3;
      const triCount = parsed.indices.length / 3;
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (let i = 0; i < parsed.positions.length; i += 3) {
        const vx = parsed.positions[i]!;
        const vy = parsed.positions[i + 1]!;
        const vz = parsed.positions[i + 2]!;
        if (vx < minX) minX = vx;
        if (vy < minY) minY = vy;
        if (vz < minZ) minZ = vz;
        if (vx > maxX) maxX = vx;
        if (vy > maxY) maxY = vy;
        if (vz > maxZ) maxZ = vz;
      }
      const boundsStr =
        vCount > 0
          ? `[${minX.toFixed(2)}, ${minY.toFixed(2)}, ${minZ.toFixed(2)}] .. [${maxX.toFixed(2)}, ${maxY.toFixed(2)}, ${maxZ.toFixed(2)}]`
          : '[0, 0, 0]';

      return `
        <div style="display:flex;flex-direction:column;flex:1;min-height:0;background:var(--bg);">
          <div class="dcc-subbar" style="justify-content:space-between;background:var(--panel2);">
            <div style="display:flex;align-items:center;gap:12px;font-size:11px;">
              <span class="mono"><b>Vertices:</b> ${vCount}</span>
              <span class="mono"><b>Triangles:</b> ${triCount}</span>
              <span class="mono"><b>Bounds:</b> ${boundsStr}</span>
              <span class="mono" style="color:var(--dim);">${bytes.byteLength} bytes</span>
            </div>
            <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--dim);cursor:pointer;">
              <input type="checkbox" id="fil-obj-wire-toggle" ${this.objWireframe ? 'checked' : ''} />
              Wireframe Overlay
            </label>
          </div>
          <div id="fil-obj-preview-vp" style="flex:1;min-height:240px;position:relative;overflow:hidden;background:var(--bg);"></div>
        </div>
      `;
    }

    if (fileType.isBinary && !(fileType.extension === 'obj' && this.isRawEditor)) {
      if (fileType.extension === 'png' || fileType.extension === 'jpg' || fileType.extension === 'jpeg') {
        let imgUrl = '';
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && bytes.byteLength > 0) {
          try {
            const imgMime = fileType.extension === 'png' ? 'image/png' : 'image/jpeg';
            const blob = new Blob([bytes as unknown as BlobPart], { type: imgMime });
            imgUrl = URL.createObjectURL(blob);
            this.objectUrls.push(imgUrl);
          } catch {
            imgUrl = '';
          }
        }
        return `
          <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;flex:1;padding:20px;gap:10px;background:var(--bg);">
            ${
              imgUrl
                ? `<img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(path)}" style="max-width:256px;max-height:256px;image-rendering:pixelated;border:1px solid var(--line2);background:#141416;" />`
                : `<div style="width:128px;height:128px;border:1px solid var(--line2);background:var(--panel);display:flex;align-items:center;justify-content:center;color:var(--dim);">Image Preview (${escapeHtml(fileType.extension.toUpperCase())})</div>`
            }
            <div class="mono" style="font-size:11px;color:var(--dim);">Size: ${bytes.byteLength} bytes</div>
          </div>
        `;
      }

      if (fileType.extension === 'ogg' || fileType.extension === 'wav' || fileType.extension === 'mp3') {
        let audioUrl = '';
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && bytes.byteLength > 0) {
          try {
            const mime = fileType.extension === 'wav' ? 'audio/wav' : fileType.extension === 'mp3' ? 'audio/mpeg' : 'audio/ogg';
            audioUrl = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: mime }));
            this.objectUrls.push(audioUrl);
          } catch {
            audioUrl = '';
          }
        }
        return `
          <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;flex:1;padding:20px;gap:10px;background:var(--bg);">
            <div style="color:var(--accent);">${iconSvg('fileAudio', 28)}</div>
            <div style="font-size:12px;font-weight:600;color:var(--text);">Audio Clip (${escapeHtml(fileType.extension.toUpperCase())})</div>
            <div class="mono" style="font-size:11px;color:var(--dim);">Size: ${bytes.byteLength} bytes</div>
            <audio controls${audioUrl ? ` src="${escapeHtml(audioUrl)}"` : ''} style="width:280px;"></audio>
          </div>
        `;
      }

      return `
        <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;flex:1;padding:20px;gap:8px;background:var(--bg);">
          <div style="color:var(--dim);">${iconSvg('cube', 28)}</div>
          <div style="font-size:12px;font-weight:600;color:var(--text);">Binary Asset (${escapeHtml(fileType.extension.toUpperCase())})</div>
          <div class="mono" style="font-size:11px;color:var(--dim);">Size: ${bytes.byteLength} bytes</div>
        </div>
      `;
    }

    const text = new TextDecoder().decode(bytes);
    if (this.isRawEditor) {
      return `
        <div style="display:flex;flex-direction:column;flex:1;min-height:0;background:var(--panel);">
          <div class="dcc-subbar" style="justify-content:space-between;background:var(--panel2);">
            <span style="font-size:11px;color:var(--dim);">Editing raw file text (${bytes.byteLength} bytes)</span>
            <button type="button" id="fil-save-text-btn" class="dcc-icon-btn">${iconSvg('save', 11)} Save Changes</button>
          </div>
          <textarea id="fil-text-editor" class="mono" style="flex:1;width:100%;background:#141417;border:0;padding:8px 10px;color:var(--text);font-size:11.5px;line-height:1.45;resize:none;">${escapeHtml(text)}</textarea>
        </div>
      `;
    }

    const renderedCode =
      fileType.extension === 'json'
        ? highlightJsonHtml(text)
        : fileType.extension === 'wikitext' || fileType.extension === 'wiki'
        ? highlightWikitextHtml(text)
        : escapeHtml(text);

    return `
      <div style="flex:1;display:flex;flex-direction:column;min-height:0;background:var(--panel);">
        <div class="dcc-subbar" style="justify-content:space-between;background:var(--panel2);">
          <span style="font-size:11px;color:var(--dim);">Structured File View (${bytes.byteLength} bytes)</span>
        </div>
        <pre id="fil-structured-view" class="mono" style="margin:0;padding:8px 10px;font-size:11.5px;line-height:1.45;color:var(--text);overflow:auto;flex:1;background:#0a0d13;">${renderedCode}</pre>
      </div>
    `;
  }

  private mountObj3dPreview(objText: string): void {
    const vp = this.container.querySelector('#fil-obj-preview-vp') as HTMLElement | null;
    if (!vp) return;

    const renderer = safeCreateRenderer();
    if (!renderer) {
      const stub = document.createElement('div');
      stub.className = 'preview-stub obj-preview-stub';
      stub.style.cssText = 'display:flex;align-items:center;justify-content:center;width:100%;height:100%;color:var(--dim);font-size:11.5px;';
      stub.textContent = '3D Mesh Viewport (WebGL fallback)';
      vp.appendChild(stub);
      return;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x141416);
    createDefaultLights(scene);

    const grid = new THREE.GridHelper(4, 16, 0x383842, 0x222227);
    grid.position.y = -0.501;
    scene.add(grid);

    const parsed = parseObjToStudioMesh(objText);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(parsed.positions), 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(parsed.normals), 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(parsed.uvs), 2));
    geom.setIndex(new THREE.BufferAttribute(new Uint32Array(parsed.indices), 1));
    geom.computeBoundingSphere();

    const mat = new THREE.MeshStandardMaterial({
      color: 0xdcdce0,
      roughness: 0.65,
      metalness: 0.18,
      side: THREE.DoubleSide,
      wireframe: this.objWireframe,
    });
    const mesh = new THREE.Mesh(geom, mat);
    scene.add(mesh);

    const w = Math.max(10, vp.clientWidth || 400);
    const h = Math.max(10, vp.clientHeight || 300);
    const camera = new THREE.PerspectiveCamera(40, w / h, 0.05, 50);
    const radius = Math.max(0.75, geom.boundingSphere?.radius || 0.85);
    camera.position.set(radius * 2.2, radius * 1.6, radius * 2.4);

    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2));
    vp.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.5;

    if (typeof ResizeObserver !== 'undefined') {
      this.objResizeObserver = new ResizeObserver(() => {
        const nw = Math.max(10, vp.clientWidth || 400);
        const nh = Math.max(10, vp.clientHeight || 300);
        camera.aspect = nw / nh;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh);
      });
      this.objResizeObserver.observe(vp);
    }

    this.objRenderer = renderer;
    trackPreview(this.objTrack, () => vp);
    this.objScene = scene;
    this.objControls = controls;

    const tick = () => {
      this.objRafId = requestAnimationFrame(tick);
      controls.update();
      renderer.render(scene, camera);
    };
    tick();

    const wireToggle = this.container.querySelector('#fil-obj-wire-toggle') as HTMLInputElement | null;
    wireToggle?.addEventListener('change', () => {
      this.objWireframe = wireToggle.checked;
      mat.wireframe = this.objWireframe;
    });
  }

  private attachEvents(
    selectedPath: string,
    fileType: { isBinary: boolean; isText: boolean; extension: string },
  ): void {
    // Select file in tree
    this.container.querySelectorAll<HTMLElement>('.fil-tree-file').forEach((el) => {
      el.addEventListener('click', () => {
        const p = el.dataset.path;
        if (p) {
          this.selectedPath = p;
          this.isRawEditor = false;
          this.render();
        }
      });
    });

    // Create new file
    const newPathInput = this.container.querySelector('#fil-new-path') as HTMLInputElement | null;
    const createBtn = this.container.querySelector('#fil-create-btn') as HTMLButtonElement | null;
    const pathError = this.container.querySelector('#fil-path-error') as HTMLElement | null;

    createBtn?.addEventListener('click', () => {
      const rawPath = (newPathInput?.value || '').trim();
      const validation = validateFilePath(rawPath);
      if (!validation.valid) {
        if (pathError) {
          pathError.textContent = validation.error || 'Invalid file path';
          pathError.style.display = 'block';
        }
        this.callbacks?.onError(validation.error || 'Invalid file path');
        return;
      }

      if (pathError) pathError.style.display = 'none';
      const defaultContent = rawPath.endsWith('.json') ? '{\n  \n}\n' : '';
      this.selectedPath = rawPath;
      this.store.setRawFile(rawPath, new TextEncoder().encode(defaultContent), { notifyKind: 'workspace' });
      this.callbacks?.onStatus(`Created file ${rawPath}`);
    });

    // Raw editor toggle
    const rawToggle = this.container.querySelector('#fil-raw-toggle') as HTMLButtonElement | null;
    rawToggle?.addEventListener('click', () => {
      this.isRawEditor = !this.isRawEditor;
      this.render();
    });

    // Save text button
    const saveTextBtn = this.container.querySelector('#fil-save-text-btn') as HTMLButtonElement | null;
    const textEditor = this.container.querySelector('#fil-text-editor') as HTMLTextAreaElement | null;
    const editorError = this.container.querySelector('#fil-editor-error') as HTMLElement | null;

    saveTextBtn?.addEventListener('click', () => {
      if (!textEditor) return;
      const content = textEditor.value;

      if (fileType.extension === 'json') {
        try {
          const parsed = parseLooseJson(content) as Record<string, unknown>;
          if (selectedPath.toLowerCase() === 'config.json' && parsed && typeof parsed === 'object') {
            if (typeof parsed.modId === 'string') this.store.workspace.modId = parsed.modId;
            if (typeof parsed.ModId === 'string') this.store.workspace.modId = parsed.ModId;
            if (typeof parsed.modName === 'string') this.store.workspace.modName = parsed.modName;
            if (typeof parsed.ModName === 'string') this.store.workspace.modName = parsed.ModName;
            if (typeof parsed.version === 'string') this.store.workspace.version = parsed.version;
            if (typeof parsed.Version === 'string') this.store.workspace.version = parsed.Version;
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'JSON Syntax Error';
          if (editorError) {
            editorError.textContent = `JSON Parse Error: ${msg}`;
            editorError.style.display = 'block';
          }
          this.callbacks?.onError(`JSON Parse Error: ${msg}`);
          return;
        }
      }

      if (editorError) editorError.style.display = 'none';
      this.store.setRawFile(selectedPath, new TextEncoder().encode(content), { notifyKind: 'meta' });
      this.callbacks?.onStatus(`Saved ${selectedPath}`);
    });

    // Delete file button
    const deleteBtn = this.container.querySelector('#fil-delete-btn') as HTMLButtonElement | null;
    deleteBtn?.addEventListener('click', () => {
      if (isProtectedGameSetFile(selectedPath)) {
        this.callbacks?.onError(`Cannot delete protected root file: ${selectedPath}`);
        return;
      }
      this.selectedPath = 'config.json';
      if (!this.store.deleteRawFile(selectedPath, 'workspace')) {
        this.store.markDirty(selectedPath, 'workspace');
      }
      this.callbacks?.onStatus(`Deleted ${selectedPath}`);
    });
  }

  private cleanupObjectUrls(): void {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      for (const u of this.objectUrls) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      }
    }
    this.objectUrls = [];
  }

  unmount(): void {
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    if (this.leftSplitter) {
      this.leftSplitter.destroy();
      this.leftSplitter = null;
    }
    this.cleanupObjPreview();
    this.cleanupObjectUrls();
    this.container.innerHTML = '';
  }

  destroy(): void {
    this.unmount();
  }
}
