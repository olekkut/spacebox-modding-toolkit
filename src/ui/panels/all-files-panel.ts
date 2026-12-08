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
import {
  compileProjectToObj,
  encodeLayerPng,
  flattenTextureSlots,
  isUnitCubicBox,
  layerHasPixels,
  parseObjToStudioMesh,
} from '../../core/model-studio';
import { escapeHtml, highlightJsonHtml, highlightWikitextHtml } from '../../core/syntax-highlight';
import {
  safeCreateRenderer,
  disposeThreeScene,
  createDefaultLights,
  disposeRenderer,
  findTextureBytes,
  trackPreview,
  untrackPreview,
} from '../preview/preview-utils';
import { iconSvg, iconForExtension } from '../components/icons';
import {
  mountInlineProgress,
  runProgressiveBatches,
  uiFrameScheduler,
  type ProgressiveBatchHandle,
} from '../components/progress-bar';
import { Splitter } from '../components/splitter';

const HEAVY_FILE_TREE_THRESHOLD = 140;
const INITIAL_FILE_BATCH = 64;
const FILE_CHUNK_SIZE = 80;

interface FlatFileEntry {
  node: FileTreeNode;
  depth: number;
  parentDirPath: string;
}

interface DirMetaEntry {
  node: FileTreeNode;
  depth: number;
  parentDirPath: string;
}

function isResourcePath(p: string): boolean {
  const norm = p.replace(/\\/g, '/').replace(/^\/+/, '');
  return /^Resources(\/|$)/i.test(norm);
}

type M3AllFilesStore = StudioStore & {
  setStructure?: (relPath: string, data: Record<string, unknown>) => void;
  deleteStructure?: (relPath: string) => void;
  setShipPhysics?: (data: Record<string, unknown> | null) => void;
  setPreset?: (id: string, data: Record<string, unknown>) => void;
  setLanguageFile?: (relPath: string, data: Record<string, unknown>) => void;
  entities: StudioStore['entities'] & {
    structures?: Map<string, Record<string, unknown>>;
    shipPhysics?: Record<string, unknown> | null;
    presets?: Map<string, Record<string, unknown>>;
    languages?: Map<string, Record<string, unknown>>;
  };
  workspace: StudioStore['workspace'] & {
    structures?: Map<string, Record<string, unknown>>;
    shipPhysics?: Record<string, unknown> | null;
    presets?: Map<string, Record<string, unknown>>;
    languages?: Map<string, Record<string, unknown>>;
  };
};

export class AllFilesPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private callbacks?: ModHubCallbacks;
  private unsub: (() => void) | null = null;
  private unsubProgress: (() => void) | null = null;
  private progressiveHandle: ProgressiveBatchHandle | null = null;
  private selectedPath: string | null = 'config.json';
  private isRawEditor = false;
  private objWireframe = false;
  private objectUrls: string[] = [];
  private leftSplitter: Splitter | null = null;

  private storeRev = 0;
  private cachedPathsKey = '';
  private cachedPaths: string[] = [];
  private cachedPathSet = new Set<string>();
  private cachedTree: FileTreeNode | null = null;
  private cachedFlatFiles: FlatFileEntry[] = [];
  private cachedDirMeta = new Map<string, DirMetaEntry>();
  private renderedDomKey = '';
  private progressiveComplete = true;
  private destroyed = false;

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
    this.unsub = this.store.subscribe((kind, detail) => {
      if (kind === 'saved' || (kind === 'block' && detail?.action === 'select')) {
        return;
      }
      this.storeRev++;
      if (this.container.dataset?.hubHidden === '1') {
        if (kind !== 'block') {
          this.renderedDomKey = '';
        }
        return;
      }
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

  private computePathsKey(): string {
    const ws = this.store.workspace;
    const ent = this.store.entities;
    const firstProj = ws.projects[0]?.meta.blockId ?? '';
    const lastProj = ws.projects[ws.projects.length - 1]?.meta.blockId ?? '';
    const extraCount = ws.extraFiles
      ? ws.extraFiles instanceof Map
        ? ws.extraFiles.size
        : Object.keys(ws.extraFiles).length
      : 0;
    return [
      this.storeRev,
      ws.modId,
      ws.projects.length,
      firstProj,
      lastProj,
      ent.rawFiles.size,
      extraCount,
      ent.items.size,
      ent.itemSprites.size,
      ent.projectiles.size,
      ent.mobs.size,
      ent.mobAssets.size,
      ent.soundFiles.size,
      ent.machineRecipes.size,
      ent.blueprints.size,
      ent.lootTables.size,
      ent.tutorials.size,
      ent.asteroids.size,
      ent.biomes.size,
      ent.generatorSettings ? 1 : 0,
      ent.player ? 1 : 0,
      ent.gameModes?.length ?? 0,
      ent.categories ? 1 : 0,
      ent.disassemblyConfig ? 1 : 0,
      ent.disassemblyItems.size,
      (this.store as M3AllFilesStore).entities.structures?.size ?? (this.store as M3AllFilesStore).workspace.structures?.size ?? 0,
      (this.store as M3AllFilesStore).entities.shipPhysics || (this.store as M3AllFilesStore).workspace.shipPhysics ? 1 : 0,
      (this.store as M3AllFilesStore).entities.presets?.size ?? (this.store as M3AllFilesStore).workspace.presets?.size ?? 0,
      (this.store as M3AllFilesStore).entities.languages?.size ?? (this.store as M3AllFilesStore).workspace.languages?.size ?? 0,
    ].join('|');
  }

  /** Fast O(N) path + tree cache keyed by workspace/entity revision (zero PNG encoding or OBJ compilation). */
  private ensureTreeCache(): {
    paths: string[];
    pathSet: Set<string>;
    tree: FileTreeNode;
    flatFiles: FlatFileEntry[];
    dirMeta: Map<string, DirMetaEntry>;
  } {
    const key = this.computePathsKey();
    if (this.cachedTree && this.cachedPathsKey === key) {
      return {
        paths: this.cachedPaths,
        pathSet: this.cachedPathSet,
        tree: this.cachedTree,
        flatFiles: this.cachedFlatFiles,
        dirMeta: this.cachedDirMeta,
      };
    }

    const paths = new Set<string>();
    const addSafe = (rawPath: string): void => {
      const clean = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
      if (clean && !isResourcePath(clean)) paths.add(clean);
    };

    addSafe('config.json');
    addSafe('icon.png');

    const ws = this.store.workspace;
    const ent = this.store.entities;

    for (const k of ent.rawFiles.keys()) addSafe(k);
    if (ws.extraFiles) {
      if (ws.extraFiles instanceof Map) {
        for (const k of ws.extraFiles.keys()) addSafe(k);
      } else {
        for (const k of Object.keys(ws.extraFiles)) addSafe(k);
      }
    }

    let hasCustomBlock = false;
    for (const proj of ws.projects) {
      const id = proj.meta.blockId;
      if (!id) continue;
      const dir = proj.meta.isPatch ? `Blocks/Patches/${id}` : `Blocks/Custom/${id}`;
      const texName = proj.meta.texName || `${id}Tex`;
      const modelName = proj.meta.modelName || id;
      addSafe(`${dir}/${id}.json`);
      if (!proj.meta.isPatch) {
        addSafe(`${dir}/blueprint.json`);
        hasCustomBlock = true;
      }
      if (!isUnitCubicBox(proj)) {
        addSafe(`Models/Blocks/${modelName}.obj`);
      }
      addSafe(`${dir}/${texName}.png`);
    }
    if (hasCustomBlock) addSafe('Blocks/order.json');

    if (ent.player) addSafe('Player/spawn_parameters.json');
    if (ent.gameModes && ent.gameModes.length > 0) addSafe('GameModes/game_modes.json');

    for (const [id, item] of ent.items) {
      addSafe(`Items/${id}.json`);
      const cat = item?.Category || 'Materials';
      addSafe(`Items/${cat}/${id}/${id}.json`);
    }
    if (ent.items.size > 0 || ent.itemOrder.length > 0) addSafe('Items/order.json');
    for (const [id] of ent.itemSprites) {
      const matched = ent.items.get(id);
      const cat = matched?.Category || 'Materials';
      addSafe(`Items/${cat}/${id}/${id}.png`);
    }

    for (const [id] of ent.projectiles) addSafe(`Projectiles/${id}.json`);
    for (const [id] of ent.mobs) addSafe(`Mobs/${id}.json`);
    for (const [relPath] of ent.mobAssets) {
      if (!isResourcePath(relPath)) {
        const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
        if (clean) addSafe(clean.startsWith('Mobs/') ? clean : `Mobs/${clean}`);
      }
    }

    if (ent.disassemblyConfig || ent.disassemblyItems.size > 0) addSafe('disassembly.json');
    for (const [type] of ent.machineRecipes) addSafe(`Recipes/${type}.json`);
    if (ent.categories) addSafe('Crafting/categories.json');
    for (const [id] of ent.blueprints) addSafe(`Crafting/${id}.json`);
    for (const [id] of ent.lootTables) addSafe(`Generation/Loot/${id}.json`);
    for (const [id] of ent.tutorials) addSafe(`Tutorials/${id}.json`);
    for (const [id] of ent.asteroids) addSafe(`Generation/Asteroids/${id}.json`);
    for (const [id] of ent.biomes) addSafe(`Generation/Biomes/${id}.json`);
    if (ent.generatorSettings) addSafe('Generation/generator.json');

    const m3 = this.store as M3AllFilesStore;
    const shipPhys = m3.entities.shipPhysics ?? m3.workspace.shipPhysics;
    if (shipPhys) addSafe('ships.json');

    const structs = m3.entities.structures ?? m3.workspace.structures;
    if (structs) {
      for (const [rel] of structs) {
        const cleanRel = rel.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^Structures\//i, '');
        if (cleanRel) addSafe(`Structures/${cleanRel}`);
      }
    }

    const presets = m3.entities.presets ?? m3.workspace.presets;
    if (presets) {
      for (const [id, rec] of presets) {
        addSafe(`Presets/${id}/${id}.json`);
        if (rec && typeof rec.Icon === 'string' && rec.Icon.trim()) {
          const iconPath = `Presets/${id}/${rec.Icon.trim()}`;
          if (ent.rawFiles.has(iconPath) || this.store.getFileBytes(iconPath)) {
            addSafe(iconPath);
          }
        }
      }
    }

    const langs = m3.entities.languages ?? m3.workspace.languages;
    if (langs) {
      for (const [rel] of langs) {
        const cleanRel = rel.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^Languages\//i, '');
        if (cleanRel) addSafe(`Languages/${cleanRel}`);
      }
    }

    for (const snd of ent.soundFiles.keys()) addSafe(snd);

    const sorted = Array.from(paths).sort();
    const tree = buildFileTree(sorted);
    const flatFiles: FlatFileEntry[] = [];
    const dirMeta = new Map<string, DirMetaEntry>();

    const walk = (nodes: FileTreeNode[], depth: number, parentDirPath: string): void => {
      for (const node of nodes) {
        if (node.type === 'directory') {
          dirMeta.set(node.path, { node, depth, parentDirPath });
          walk(node.children || [], depth + 1, node.path);
        } else {
          flatFiles.push({ node, depth, parentDirPath });
        }
      }
    };
    walk(tree.children || [], 0, '');

    this.cachedPathsKey = key;
    this.cachedPaths = sorted;
    this.cachedPathSet = new Set(sorted);
    this.cachedTree = tree;
    this.cachedFlatFiles = flatFiles;
    this.cachedDirMeta = dirMeta;

    return {
      paths: sorted,
      pathSet: this.cachedPathSet,
      tree,
      flatFiles,
      dirMeta,
    };
  }

  getFileCount(): number {
    return this.ensureTreeCache().paths.length;
  }

  private getAllFilePaths(): string[] {
    return this.ensureTreeCache().paths;
  }

  private readFileBytes(path: string): Uint8Array {
    const norm = path.replace(/\\/g, '/').replace(/^\/+/, '');
    const ws = this.store.workspace;
    const ent = this.store.entities;
    const enc = new TextEncoder();

    const extraHit = ws.extraFiles
      ? ws.extraFiles instanceof Map
        ? ws.extraFiles.get(norm)
        : ws.extraFiles[norm]
      : undefined;
    const direct =
      ent.rawFiles.get(norm) ??
      ent.soundFiles.get(norm) ??
      ent.mobAssets.get(norm) ??
      extraHit;
    if (direct && direct.byteLength > 0) return direct;

    if (norm.toLowerCase() === 'icon.png' && ws.iconPng && ws.iconPng.byteLength > 0) {
      return ws.iconPng;
    }

    if (/\.png$/i.test(norm)) {
      const fromStore = this.store.getFileBytes(norm);
      if (fromStore && fromStore.byteLength > 0) return fromStore;
      const stem = (norm.split('/').pop() ?? '').replace(/\.png$/i, '');
      const inEm = /(^|\/)Emissions\//i.test(norm);
      const texBytes =
        (inEm ? findTextureBytes(ent.emissionTextures, stem) : null) ??
        (norm.startsWith('Items/') ? findTextureBytes(ent.itemSprites, stem) : null) ??
        findTextureBytes(ent.blockTextures, stem);
      if (texBytes && texBytes.byteLength > 0) return texBytes;

      const blockMatch = /^Blocks\/(?:Custom|Patches)\/([^/]+)\//i.exec(norm);
      if (blockMatch) {
        const proj = ws.projects.find((p) => p.meta.blockId === blockMatch[1]);
        if (proj) {
          const flat = flattenTextureSlots(proj);
          const layer = inEm ? 'em' : /off\.png$/i.test(norm) && layerHasPixels(flat.texture, 'off') ? 'off' : 'on';
          return encodeLayerPng(flat.texture, layer);
        }
      }
    }

    if (norm.toLowerCase() === 'config.json') {
      const str = JSON.stringify(
        {
          ModId: ws.modId,
          ModName: ws.modName,
          Version: ws.version,
          Author: ws.author,
          Description: ws.description,
          ...(ws.config && typeof ws.config === 'object' ? ws.config : {}),
        },
        null,
        2,
      );
      return enc.encode(str);
    }

    if (norm.toLowerCase().endsWith('.obj')) {
      const baseName = norm.split('/').pop()?.replace(/\.obj$/i, '') || 'block';
      const proj = ws.projects.find((p) => (p.meta.modelName || p.meta.blockId) === baseName);
      if (proj) {
        return enc.encode(compileProjectToObj(flattenTextureSlots(proj), { yOffset: proj.meta.isPatch ? 0.5 : 0 }));
      }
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
      return enc.encode(objStr);
    }

    if (norm.endsWith('.json')) {
      const blockJsonMatch = /^Blocks\/(?:Custom|Patches)\/([^/]+)\/([^/]+)\.json$/i.exec(norm);
      if (blockJsonMatch) {
        const proj = ws.projects.find((p) => p.meta.blockId === blockJsonMatch[1]);
        if (proj) {
          if (blockJsonMatch[2]!.toLowerCase() === 'blueprint') {
            return enc.encode(
              JSON.stringify(
                {
                  Product: { Item: proj.meta.blockId, Quantity: proj.meta.makes || 1 },
                  Ingredients: proj.meta.ingredients.map((i) => ({ Item: i.item, Quantity: i.qty })),
                },
                null,
                2,
              ),
            );
          }
          return enc.encode(
            JSON.stringify(
              proj.meta.rawBlockJson ?? {
                ID: proj.meta.blockId,
                Name: proj.meta.name,
                Category: proj.meta.category,
                Type: proj.meta.rawType || proj.meta.type || 'block',
                Mass: proj.meta.mass,
                Durability: proj.meta.durability,
              },
              null,
              2,
            ),
          );
        }
      }
      if (norm === 'Blocks/order.json') {
        return enc.encode(JSON.stringify(ws.projects.filter((p) => !p.meta.isPatch).map((p) => p.meta.blockId), null, 2));
      }
      if (norm === 'Items/order.json') {
        return enc.encode(JSON.stringify(ent.itemOrder.length > 0 ? ent.itemOrder : Array.from(ent.items.keys()), null, 2));
      }
      const itemMatch = /^Items\/(?:[^/]+\/)?([^/]+)(?:\/\1)?\.json$/i.exec(norm);
      if (itemMatch) {
        const item = ent.items.get(itemMatch[1]!);
        if (item) return enc.encode(JSON.stringify(item, null, 2));
      }
      const projMatch = /^Projectiles\/([^/]+)\.json$/i.exec(norm);
      if (projMatch && ent.projectiles.has(projMatch[1]!)) {
        return enc.encode(JSON.stringify(ent.projectiles.get(projMatch[1]!), null, 2));
      }
      const mobMatch = /^Mobs\/([^/]+)\.json$/i.exec(norm);
      if (mobMatch && ent.mobs.has(mobMatch[1]!)) {
        return enc.encode(JSON.stringify(ent.mobs.get(mobMatch[1]!), null, 2));
      }
      const rcpMatch = /^Recipes\/([^/]+)\.json$/i.exec(norm);
      if (rcpMatch && ent.machineRecipes.has(rcpMatch[1]!)) {
        return enc.encode(JSON.stringify(ent.machineRecipes.get(rcpMatch[1]!), null, 2));
      }
      const bpMatch = /^Crafting\/([^/]+)\.json$/i.exec(norm);
      if (bpMatch) {
        if (bpMatch[1] === 'categories' && ent.categories) {
          return enc.encode(JSON.stringify(ent.categories, null, 2));
        }
        if (ent.blueprints.has(bpMatch[1]!)) {
          return enc.encode(JSON.stringify(ent.blueprints.get(bpMatch[1]!), null, 2));
        }
      }
      const astMatch = /^Generation\/Asteroids\/([^/]+)\.json$/i.exec(norm);
      if (astMatch && ent.asteroids.has(astMatch[1]!)) {
        return enc.encode(JSON.stringify(ent.asteroids.get(astMatch[1]!), null, 2));
      }
      const bioMatch = /^Generation\/Biomes\/([^/]+)\.json$/i.exec(norm);
      if (bioMatch && ent.biomes.has(bioMatch[1]!)) {
        return enc.encode(JSON.stringify(ent.biomes.get(bioMatch[1]!), null, 2));
      }
      if (norm === 'Generation/generator.json' && ent.generatorSettings) {
        return enc.encode(JSON.stringify(ent.generatorSettings, null, 2));
      }
      const lootMatch = /^Generation\/Loot\/([^/]+)\.json$/i.exec(norm);
      if (lootMatch && ent.lootTables.has(lootMatch[1]!)) {
        return enc.encode(JSON.stringify(ent.lootTables.get(lootMatch[1]!), null, 2));
      }
      const tutMatch = /^Tutorials\/([^/]+)\.json$/i.exec(norm);
      if (tutMatch && ent.tutorials.has(tutMatch[1]!)) {
        return enc.encode(JSON.stringify(ent.tutorials.get(tutMatch[1]!), null, 2));
      }
      if (norm === 'Player/spawn_parameters.json' && ent.player) {
        return enc.encode(JSON.stringify(ent.player, null, 2));
      }
      if (norm === 'GameModes/game_modes.json' && ent.gameModes) {
        return enc.encode(JSON.stringify(ent.gameModes, null, 2));
      }
      if (norm === 'disassembly.json' && (ent.disassemblyConfig || ent.disassemblyItems.size > 0)) {
        return enc.encode(
          JSON.stringify(
            {
              ...(ent.disassemblyConfig ?? {}),
              Items: Array.from(ent.disassemblyItems.values()),
            },
            null,
            2,
          ),
        );
      }
      const m3 = this.store as M3AllFilesStore;
      if (norm.toLowerCase() === 'ships.json') {
        const sp = m3.entities.shipPhysics ?? m3.workspace.shipPhysics;
        if (sp) return enc.encode(JSON.stringify(sp, null, 2));
      }
      const structMatch = /^Structures\/(.+\.json)$/i.exec(norm);
      if (structMatch) {
        const structs = m3.entities.structures ?? m3.workspace.structures;
        const hit = structs?.get(structMatch[1]!);
        if (hit) return enc.encode(JSON.stringify(hit, null, 2));
      }
      const presetMatch = /^Presets\/([^/]+)\/([^/]+)\.json$/i.exec(norm);
      if (presetMatch) {
        const presets = m3.entities.presets ?? m3.workspace.presets;
        const hit = presets?.get(presetMatch[1]!);
        if (hit) return enc.encode(JSON.stringify(hit, null, 2));
      }
      const langMatch = /^Languages\/(.+\.json)$/i.exec(norm);
      if (langMatch) {
        const langs = m3.entities.languages ?? m3.workspace.languages;
        const hit = langs?.get(langMatch[1]!);
        if (hit) return enc.encode(JSON.stringify(hit, null, 2));
      }
      return enc.encode(JSON.stringify({ path: norm, note: 'Virtual entity file' }, null, 2));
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
    this.destroyed = false;
    this.render();
  }

  private computeDomKey(): string {
    const cache = this.ensureTreeCache();
    return `${this.cachedPathsKey}|${cache.paths.length}|${this.selectedPath ?? ''}|${this.isRawEditor ? 1 : 0}|${this.objWireframe ? 1 : 0}`;
  }

  /** Near-instant (<2 ms) revisit when file tree & selection have not changed since last render. */
  activateCached(): boolean {
    if (this.destroyed || this.container.children.length === 0 || !this.progressiveComplete) {
      return false;
    }
    if (this.renderedDomKey !== this.computeDomKey()) {
      return false;
    }
    if (this.selectedPath && classifyFileType(this.selectedPath).extension === 'obj' && !this.isRawEditor && !this.objRenderer) {
      const selected = this.selectedPath;
      uiFrameScheduler(() => {
        if (this.destroyed || this.container.dataset?.hubHidden === '1') return;
        const objText = new TextDecoder().decode(this.readFileBytes(selected));
        this.mountObj3dPreview(objText);
      });
    }
    return true;
  }

  private appendFileEntryToTree(
    entry: FlatFileEntry,
    treeRoot: HTMLElement,
    dirContainers: Map<string, HTMLElement>,
    dirMeta: Map<string, DirMetaEntry>,
  ): void {
    const ensureDirChildren = (dirPath: string): HTMLElement => {
      if (!dirPath) return treeRoot;
      const hit = dirContainers.get(dirPath);
      if (hit) return hit;
      const meta = dirMeta.get(dirPath);
      const parentEl = meta ? ensureDirChildren(meta.parentDirPath) : treeRoot;
      const padLeft = 8 + (meta?.depth ?? 0) * 12;
      const name = meta?.node.name ?? (dirPath.split('/').pop() || dirPath);

      const dirWrap = document.createElement('div');
      dirWrap.className = 'fil-tree-dir';
      dirWrap.dataset.path = dirPath;

      const hdr = document.createElement('div');
      hdr.style.cssText = `padding:2px 8px 2px ${padLeft}px;font-size:11px;font-weight:600;color:var(--dim);display:flex;align-items:center;gap:5px;user-select:none;`;
      hdr.innerHTML = `${iconSvg('folder', 12)}<span>${escapeHtml(name)}</span>`;

      const childrenWrap = document.createElement('div');
      childrenWrap.className = 'fil-tree-children';
      dirWrap.appendChild(hdr);
      dirWrap.appendChild(childrenWrap);
      parentEl.appendChild(dirWrap);

      dirContainers.set(dirPath, childrenWrap);
      return childrenWrap;
    };

    const parent = ensureDirChildren(entry.parentDirPath);
    const isSelected = entry.node.path === this.selectedPath;
    const ext = entry.node.path.split('.').pop() || '';
    const padLeft = 8 + entry.depth * 12;

    const row = document.createElement('div');
    row.className = `fil-tree-file dcc-outliner-row${isSelected ? ' sel' : ''}`;
    row.dataset.path = entry.node.path;
    row.style.paddingLeft = `${padLeft}px`;
    row.innerHTML = `${iconForExtension(ext)}<span class="mono" style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(entry.node.name)}</span>`;
    parent.appendChild(row);
  }

  private renderRightPaneHtml(
    selectedPath: string,
    fileType: { isBinary: boolean; isText: boolean; extension: string },
    selectedBytes: Uint8Array,
  ): string {
    const isObjFile = fileType.extension === 'obj';
    const canToggleRaw = fileType.isText || isObjFile;
    const isProtected = isProtectedGameSetFile(selectedPath);
    return `
      <div class="dcc-pane-hdr" style="background:var(--panel);">
        <div style="display:flex;align-items:center;gap:6px;min-width:0;">
          ${iconForExtension(fileType.extension)}
          <code id="fil-selected-path" style="font-size:11.5px;color:var(--text);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(selectedPath)}</code>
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
        ${this.renderContentArea(selectedPath, fileType, selectedBytes)}
      </div>
    `;
  }

  private refreshRightPaneInPlace(nextPath: string): void {
    this.cleanupObjectUrls();
    this.cleanupObjPreview();
    this.selectedPath = nextPath;

    this.container.querySelectorAll<HTMLElement>('.fil-tree-file').forEach((row) => {
      row.classList.toggle('sel', row.dataset.path === nextPath);
    });

    const rightPane = this.container.querySelector('#fil-right-pane') as HTMLElement | null;
    if (!rightPane) {
      this.render();
      return;
    }

    const fileType = classifyFileType(nextPath);
    const selectedBytes = this.readFileBytes(nextPath);
    rightPane.innerHTML = this.renderRightPaneHtml(nextPath, fileType, selectedBytes);

    if (fileType.extension === 'obj' && !this.isRawEditor) {
      const objText = new TextDecoder().decode(selectedBytes);
      this.mountObj3dPreview(objText);
    }

    this.attachRightPaneEvents(nextPath, fileType);
    if (this.progressiveComplete) {
      this.renderedDomKey = this.computeDomKey();
    }
  }

  render(): void {
    this.progressiveHandle?.cancel();
    this.progressiveHandle = null;
    this.cleanupObjectUrls();
    this.cleanupObjPreview();
    if (this.container.dataset?.hubHidden === '1') {
      return;
    }
    if (this.leftSplitter) {
      this.leftSplitter.destroy();
      this.leftSplitter = null;
    }

    const { paths: allPaths, pathSet, tree, flatFiles, dirMeta } = this.ensureTreeCache();
    if (!this.selectedPath || !pathSet.has(this.selectedPath)) {
      this.selectedPath = allPaths[0] || 'config.json';
    }

    const fileType = classifyFileType(this.selectedPath);
    const isObjFile = fileType.extension === 'obj';
    const selectedBytes = this.readFileBytes(this.selectedPath);
    const needsChunking = flatFiles.length > HEAVY_FILE_TREE_THRESHOLD;

    this.container.innerHTML = `
      <div id="fil-layout-root" class="all-files-panel" style="display:grid;grid-template-columns:var(--fil-left, 280px) minmax(0, 1fr);height:100%;width:100%;min-height:0;overflow:hidden;background:var(--bg);">
        <!-- LEFT PANE: File Tree Outliner -->
        <aside id="fil-left-pane" class="dcc-pane" style="border-right:1px solid var(--line);position:relative;">
          <div class="dcc-pane-hdr">
            <span>GameSet Files <small style="color:var(--dim);font-weight:400;">(${escapeHtml(allPaths.length)})</small></span>
          </div>
          <div class="dcc-subbar" style="flex-direction:column;align-items:stretch;gap:4px;padding:4px 8px;">
            <div style="display:flex;gap:4px;">
              <input type="text" id="fil-new-path" class="dcc-input" placeholder="folder/new_file.json" />
              <button type="button" id="fil-create-btn" class="dcc-icon-btn" style="flex-shrink:0;">${iconSvg('plus', 11)} New</button>
            </div>
            <div id="fil-path-error" style="display:none;color:var(--bad);font-size:10.5px;"></div>
          </div>
          <div id="fil-tree-container" class="dcc-outliner" style="padding:4px 0;">
            ${needsChunking ? '' : this.renderTreeNodes(tree.children || [], 0)}
          </div>
        </aside>

        <!-- RIGHT PANE: File Inspector / 3D OBJ Preview / Raw Text Editor -->
        <section id="fil-right-pane" class="dcc-pane" style="background:var(--bg);display:flex;flex-direction:column;">
          ${this.renderRightPaneHtml(this.selectedPath, fileType, selectedBytes)}
        </section>
      </div>
    `;

    this.unsubProgress?.();
    this.unsubProgress = mountInlineProgress(this.container, 'mh-sec-files');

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

    if (needsChunking) {
      const treeContainer = this.container.querySelector('#fil-tree-container') as HTMLElement | null;
      if (treeContainer) {
        this.progressiveComplete = false;
        const dirContainers = new Map<string, HTMLElement>();
        const initialBatch = flatFiles.slice(0, INITIAL_FILE_BATCH);
        let extraSelected: FlatFileEntry | null = null;
        if (!initialBatch.some((f) => f.node.path === this.selectedPath)) {
          extraSelected = flatFiles.find((f) => f.node.path === this.selectedPath) ?? null;
        }
        for (const entry of initialBatch) {
          this.appendFileEntryToTree(entry, treeContainer, dirContainers, dirMeta);
        }
        if (extraSelected) {
          this.appendFileEntryToTree(extraSelected, treeContainer, dirContainers, dirMeta);
        }
        const skipPath = extraSelected?.node.path ?? null;

        this.progressiveHandle = runProgressiveBatches({
          items: flatFiles,
          startIndex: INITIAL_FILE_BATCH,
          chunkSize: FILE_CHUNK_SIZE,
          taskId: 'panel-load-files',
          label: 'Loading workspace files',
          unitLabel: 'files',
          targetId: 'mh-sec-files',
          onBatch: (slice) => {
            if (this.destroyed) return;
            const host = this.container.querySelector('#fil-tree-container') as HTMLElement | null;
            if (!host) return;
            for (const entry of slice) {
              if (skipPath && entry.node.path === skipPath) continue;
              this.appendFileEntryToTree(entry, host, dirContainers, dirMeta);
            }
          },
          onComplete: (completedAll) => {
            this.progressiveHandle = null;
            if (completedAll && !this.destroyed) {
              this.progressiveComplete = true;
              this.renderedDomKey = this.computeDomKey();
            }
          },
        });
      }
    } else {
      this.progressiveComplete = true;
      this.renderedDomKey = this.computeDomKey();
    }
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
              <span class="mono" style="color:var(--dim);">${escapeHtml(bytes.byteLength)} bytes</span>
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
            <div class="mono" style="font-size:11px;color:var(--dim);">Size: ${escapeHtml(bytes.byteLength)} bytes</div>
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
            <div class="mono" style="font-size:11px;color:var(--dim);">Size: ${escapeHtml(bytes.byteLength)} bytes</div>
            <audio controls${audioUrl ? ` src="${escapeHtml(audioUrl)}"` : ''} style="width:280px;"></audio>
          </div>
        `;
      }

      return `
        <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;flex:1;padding:20px;gap:8px;background:var(--bg);">
          <div style="color:var(--dim);">${iconSvg('cube', 28)}</div>
          <div style="font-size:12px;font-weight:600;color:var(--text);">Binary Asset (${escapeHtml(fileType.extension.toUpperCase())})</div>
          <div class="mono" style="font-size:11px;color:var(--dim);">Size: ${escapeHtml(bytes.byteLength)} bytes</div>
        </div>
      `;
    }

    const text = new TextDecoder().decode(bytes);
    if (this.isRawEditor) {
      return `
        <div style="display:flex;flex-direction:column;flex:1;min-height:0;background:var(--panel);">
          <div class="dcc-subbar" style="justify-content:space-between;background:var(--panel2);">
            <span style="font-size:11px;color:var(--dim);">Editing raw file text (${escapeHtml(bytes.byteLength)} bytes)</span>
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
          <span style="font-size:11px;color:var(--dim);">Structured File View (${escapeHtml(bytes.byteLength)} bytes)</span>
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
    // Delegated click handler on file tree (covers both initial and progressively appended nodes)
    const treeContainer = this.container.querySelector('#fil-tree-container') as HTMLElement | null;
    treeContainer?.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      const row = target?.closest?.('.fil-tree-file') as HTMLElement | null;
      const p = row?.dataset.path;
      if (p) {
        this.isRawEditor = false;
        this.refreshRightPaneInPlace(p);
      }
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
      this.storeRev++;
      this.store.setRawFile(rawPath, new TextEncoder().encode(defaultContent), { notifyKind: 'workspace' });
      this.callbacks?.onStatus(`Created file ${rawPath}`);
    });

    this.attachRightPaneEvents(selectedPath, fileType);
  }

  private attachRightPaneEvents(
    selectedPath: string,
    fileType: { isBinary: boolean; isText: boolean; extension: string },
  ): void {
    // Raw editor toggle
    const rawToggle = this.container.querySelector('#fil-raw-toggle') as HTMLButtonElement | null;
    rawToggle?.addEventListener('click', () => {
      this.isRawEditor = !this.isRawEditor;
      this.refreshRightPaneInPlace(selectedPath);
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
      this.storeRev++;
      const m3 = this.store as M3AllFilesStore;
      if (fileType.extension === 'json') {
        const parsedObj = parseLooseJson<Record<string, unknown>>(content);
        if (parsedObj && typeof parsedObj === 'object' && !Array.isArray(parsedObj)) {
          if (selectedPath.toLowerCase() === 'ships.json' && typeof m3.setShipPhysics === 'function') {
            m3.setShipPhysics(parsedObj);
            this.callbacks?.onStatus(`Saved ${selectedPath}`);
            return;
          }
          const structMatch = /^Structures\/(.+\.json)$/i.exec(selectedPath);
          if (structMatch && typeof m3.setStructure === 'function') {
            m3.setStructure(structMatch[1]!, parsedObj);
            this.callbacks?.onStatus(`Saved ${selectedPath}`);
            return;
          }
          const presetMatch = /^Presets\/([^/]+)\/([^/]+)\.json$/i.exec(selectedPath);
          if (presetMatch && typeof m3.setPreset === 'function') {
            m3.setPreset(presetMatch[1]!, parsedObj);
            this.callbacks?.onStatus(`Saved ${selectedPath}`);
            return;
          }
          const langMatch = /^Languages\/(.+\.json)$/i.exec(selectedPath);
          if (langMatch && typeof m3.setLanguageFile === 'function') {
            m3.setLanguageFile(langMatch[1]!, parsedObj);
            this.callbacks?.onStatus(`Saved ${selectedPath}`);
            return;
          }
        }
      }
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
      this.storeRev++;
      const m3 = this.store as M3AllFilesStore;
      if (selectedPath.toLowerCase() === 'ships.json' && typeof m3.setShipPhysics === 'function') {
        m3.setShipPhysics(null);
        this.callbacks?.onStatus(`Deleted ${selectedPath}`);
        return;
      }
      const structMatch = /^Structures\/(.+\.json)$/i.exec(selectedPath);
      if (structMatch && typeof m3.deleteStructure === 'function') {
        m3.deleteStructure(structMatch[1]!);
        this.callbacks?.onStatus(`Deleted ${selectedPath}`);
        return;
      }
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
    this.destroyed = true;
    this.renderedDomKey = '';
    this.progressiveHandle?.cancel();
    this.progressiveHandle = null;
    if (this.unsubProgress) {
      this.unsubProgress();
      this.unsubProgress = null;
    }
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
