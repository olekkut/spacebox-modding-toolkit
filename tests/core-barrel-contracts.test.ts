import { describe, expect, it } from 'vitest';
import { decode as decodePng } from 'fast-png';
import { unzipSync } from 'fflate';
import * as modelStudio from '../src/core/model-studio';
import * as modelStudioPresets from '../src/core/model-studio-presets';
import * as studioWorkspace from '../src/core/studio-workspace';
import type {
  AxisName,
  CompiledMeshData,
  CubeCrossCell,
  CubeMappingMode,
  ElementBounds,
  NetFaceRequest,
  PaintMode,
  RGBA,
  RegisteredStudioBlock,
  SpaceboxFaceKey,
  StudioBlockMeta,
  StudioBlockType,
  StudioBox,
  StudioCylinder,
  StudioElement,
  StudioFaceName,
  StudioFaceUv,
  StudioGroup,
  StudioIngredient,
  StudioMesh,
  StudioPresetInfo,
  StudioPresetKey,
  StudioProject,
  StudioTexSize,
  StudioTexture,
  StudioTextureSlot,
  StudioUvRegion,
  StudioValidationResult,
  TextureLayer,
  UVRectPx,
  UvSegmentPx,
  V3,
} from '../src/core/model-studio';
import type {
  StudioPresetInfo as DirectPresetInfo,
  StudioPresetKey as DirectPresetKey,
} from '../src/core/model-studio-presets';
import type {
  AtlasTileEntry,
  DirectoryWritable,
  StudioWorkspace,
  TileLabel,
  WorkspaceAtlas,
  WorkspaceFileEntry,
  WorkspaceRegistrationResult,
  WorkspaceSummary,
} from '../src/core/studio-workspace';

// Compile-time verification that all public TypeScript types remain exported from their barrels.
export type _BarrelTypeContractCheck = [
  AxisName,
  CompiledMeshData,
  CubeCrossCell,
  CubeMappingMode,
  ElementBounds,
  NetFaceRequest,
  PaintMode,
  RGBA,
  RegisteredStudioBlock,
  SpaceboxFaceKey,
  StudioBlockMeta,
  StudioBlockType,
  StudioBox,
  StudioCylinder,
  StudioElement,
  StudioFaceName,
  StudioFaceUv,
  StudioGroup,
  StudioIngredient,
  StudioMesh,
  StudioPresetInfo,
  StudioPresetKey,
  DirectPresetInfo,
  DirectPresetKey,
  StudioProject,
  StudioTexSize,
  StudioTexture,
  StudioTextureSlot,
  StudioUvRegion,
  StudioValidationResult,
  TextureLayer,
  UVRectPx,
  UvSegmentPx,
  V3,
  AtlasTileEntry,
  DirectoryWritable,
  StudioWorkspace,
  TileLabel,
  WorkspaceAtlas,
  WorkspaceFileEntry,
  WorkspaceRegistrationResult,
  WorkspaceSummary,
];

const EXPECTED_MODEL_STUDIO_EXPORTS = [
  'AUTO_UV_DENSITY',
  'CUBE_CROSS_LAYOUT',
  'SPACEBOX_FACE_TO_STUDIO',
  'STUDIO_BLOCK_TYPES',
  'STUDIO_PRESETS',
  'STUDIO_TEX_ROOT',
  'STUDIO_TEX_SIZES',
  'STUDIO_TO_SPACEBOX_FACE',
  'activeTextureSlotId',
  'addTextureSlot',
  'removeTextureSlot',
  'renameTextureSlot',
  'repairDuplicateSlotIds',
  'textureSlotUses',
  'allocateElementUv',
  'boxFaceDensities',
  'referenceDensity',
  'applyBoxNetUnwrap',
  'applyBoxUv',
  'applyCrossBufferToSlots',
  'autoUnwrapProject',
  'bakeElementRotation',
  'base64ToBytes',
  'bbToBlock',
  'blitIntoRect',
  'blockToBb',
  'blockToPx',
  'boxFaceDims',
  'buildCustomBlockJsonPayload',
  'buildCustomBlockModFiles',
  'buildCustomBlockModZip',
  'buildObjPngExport',
  'bytesToBase64',
  'cloneStudioTexture',
  'cloneTextureSlots',
  'compileProjectMeshData',
  'compileProjectToObj',
  'composeCubeCross',
  'computeElementUvSegments',
  'createBoxElement',
  'createCylinderElement',
  'createPresetProject',
  'createStudioTexture',
  'createTextureSlot',
  'cubeCrossCellAt',
  'cubeCrossTexelAt',
  'decodePngToRgba',
  'detectCubeMapping',
  'dimGlowColor',
  'drawLine',
  'drawRect',
  'duplicateElement',
  'elementUvRects',
  'emitNativeCubeBlockFiles',
  'encodeLayerPng',
  'ensureTextureSlots',
  'exportBbmodel',
  'faceNativeSize',
  'faceTexelAt',
  'facesDifferingFromForward',
  'cubeFaceTargets',
  'findTextureSlot',
  'flattenTextureSlots',
  'floodFill',
  'getElementBounds',
  'getElementWorldCenter',
  'importBbmodel',
  'isPlainCubeProject',
  'isProjectGlass',
  'isUnitCubicBox',
  'layerHasPixels',
  'mirrorElementAxis',
  'nextElementId',
  'nextTextureSlotId',
  'packFaceRects',
  'paintPixel',
  'parseObjToStudioMesh',
  'planBoxNet',
  'planCubeCross',
  'pxToBlock',
  'readPixel',
  'registerCustomBlockInGameSet',
  'renderStudioModIcon',
  'resizeProjectTexture',
  'scaleCubeFaceTextures',
  'rotatePointDeg',
  'setActiveTextureSlot',
  'setElementPivot',
  'setElementPosition',
  'setElementSize',
  'shouldExportAsNativeCube',
  'snapBlock',
  'stampBevel',
  'stampHazardStripes',
  'stampRivets',
  'switchCubeMapping',
  'translateElementBy',
  'typeSectionFor',
  'unwrapSingleBoxNet',
  'validateStudioProject',
  // grid snapping (3D Design viewport)
  'DEFAULT_GRID_STEPS',
  'GRID_STEP_OPTIONS',
  'ROTATION_SNAP_DEG',
  'getElementWorldMin',
  'gridStepLabel',
  'isGridSteps',
  'isSnapActive',
  'snapAngleDeg',
  'snapBoundsToGrid',
  'snapResizedBounds',
  'snapToGrid',
  'snapTranslationDelta',
].sort();

const EXPECTED_PRESETS_EXPORTS = ['STUDIO_PRESETS', 'createPresetProject'].sort();

const EXPECTED_WORKSPACE_EXPORTS = [
  'MECHWORKS_UV_TILES',
  'buildWorkspaceAtlas',
  'buildWorkspaceAtlasAsync',
  'buildWorkspaceFileEntries',
  'buildWorkspaceFiles',
  'buildWorkspaceZip',
  'buildWorkspaceZipAsync',
  'createBlankWorkspace',
  'createMechWorksDemoWorkspace',
  'encodeWorkspaceAtlasPng',
  'importWorkspaceFromFiles',
  'registerWorkspaceInGameSet',
  'splitMeshComponents',
  'summarizeWorkspace',
  'writeWorkspaceFilesToDirectory',
].sort();

describe('Barrel Export & Characterization Contracts — model-studio & studio-workspace', () => {
  it('preserves the exact runtime symbol surface of model-studio, model-studio-presets, and studio-workspace', () => {
    expect(Object.keys(modelStudio).sort()).toEqual(EXPECTED_MODEL_STUDIO_EXPORTS);
    expect(Object.keys(modelStudioPresets).sort()).toEqual(EXPECTED_PRESETS_EXPORTS);
    expect(Object.keys(studioWorkspace).sort()).toEqual(EXPECTED_WORKSPACE_EXPORTS);

    expect(modelStudio.STUDIO_PRESETS).toBe(modelStudioPresets.STUDIO_PRESETS);
    expect(modelStudio.createPresetProject).toBe(modelStudioPresets.createPresetProject);
  });

  it('characterizes preset generation, mesh compilation, OBJ, .bbmodel, UV packing, and cube-cross switching', () => {
    for (const info of modelStudio.STUDIO_PRESETS) {
      const proj = modelStudio.createPresetProject(info.key);
      expect(modelStudio.validateStudioProject(proj).valid).toBe(true);
      const compiled = modelStudio.compileProjectMeshData(proj);
      expect(compiled.positions.length).toBeGreaterThan(0);
      expect(compiled.positions.length % 9).toBe(0);
    }

    const thruster = modelStudio.createPresetProject('bell_thruster');
    const obj = modelStudio.compileProjectToObj(thruster);
    const parsedMesh = modelStudio.parseObjToStudioMesh(obj, 'bell', false);
    expect(parsedMesh.indices.length).toBeGreaterThan(0);

    const bb = modelStudio.exportBbmodel(thruster);
    const reimported = modelStudio.importBbmodel(bb);
    expect(reimported.elements.length).toBe(thruster.elements.length);
    expect(reimported.meta.blockId).toBe(thruster.meta.blockId);

    // 6-face cube cross characterization
    const cubeProj = modelStudio.createPresetProject('furnace_core');
    cubeProj.elements = [modelStudio.createBoxElement({ from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] })];
    expect(modelStudio.switchCubeMapping(cubeProj, 'six_face', 16)).toBe(true);
    expect(modelStudio.detectCubeMapping(cubeProj)).toBe('six_face');
    const cross = modelStudio.composeCubeCross(cubeProj, 'on');
    expect(cross.rgba.length).toBe(cross.width * cross.height * 4);
    cross.rgba[0] = 255;
    cross.rgba[3] = 255;
    modelStudio.applyCrossBufferToSlots(cubeProj, 'on', cross.rgba, cross.layout);
    expect(cubeProj.textures?.length).toBe(6);

    // Multi-slot flatten + UV segments characterization
    modelStudio.autoUnwrapProject(thruster, { preservePixels: true });
    expect(modelStudio.computeElementUvSegments(thruster).length).toBeGreaterThan(0);
    expect(modelStudio.elementUvRects(thruster).length).toBeGreaterThan(0);
  });

  it('characterizes workspace import/export/zip, file entries, summary, and texture atlas compilation', () => {
    const ws = studioWorkspace.createBlankWorkspace('Barrel Check Pack');
    ws.modId = 'barrel_check';
    const p1 = modelStudio.createPresetProject('furnace_core');
    p1.elements = [modelStudio.createBoxElement({ from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] })];
    p1.meta.cubeMapping = 'single';
    p1.meta.blockId = 'cube_alpha';
    p1.meta.name = 'Cube Alpha';
    modelStudio.paintPixel(p1.texture, 1, 1, [40, 180, 220, 255], 'on');

    const p2 = modelStudio.createPresetProject('hull_wedge');
    p2.meta.blockId = 'wedge_beta';
    p2.meta.name = 'Wedge Beta';
    modelStudio.paintPixel(p2.texture, 2, 2, [220, 120, 40, 255], 'glow');
    ws.projects = [p1, p2];

    const builtFiles = studioWorkspace.buildWorkspaceFiles(ws);
    expect(builtFiles['config.json']).toBeDefined();
    expect(builtFiles['Blocks/Custom/cube_alpha/cube_alpha.json']).toBeDefined();
    expect(builtFiles['Blocks/Custom/wedge_beta/wedge_beta.json']).toBeDefined();
    expect(builtFiles['Models/Blocks/wedge_beta.obj']).toBeDefined();

    const summary = studioWorkspace.summarizeWorkspace(ws);
    expect(summary.customCount).toBe(2);
    expect(summary.patchCount).toBe(0);

    const entries = studioWorkspace.buildWorkspaceFileEntries(ws);
    expect(entries.some((e) => e.path === 'config.json')).toBe(true);

    const zipped = studioWorkspace.buildWorkspaceZip(ws);
    const unzipped = unzipSync(zipped);
    const reimported = studioWorkspace.importWorkspaceFromFiles(unzipped);
    expect(reimported.modId).toBe('barrel_check');
    expect(reimported.projects.map((p) => p.meta.blockId).sort()).toEqual(['cube_alpha', 'wedge_beta']);

    const atlas = studioWorkspace.buildWorkspaceAtlas(ws, 'on');
    expect(atlas.tiles.length).toBe(2);
    const atlasPng = studioWorkspace.encodeWorkspaceAtlasPng(atlas);
    const decoded = decodePng(atlasPng);
    expect(decoded.width).toBe(atlas.width);
    expect(decoded.height).toBe(atlas.height);
  });
});
