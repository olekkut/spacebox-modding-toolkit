// Clean-room 3D Model & Pixel-Art Texture Studio public barrel (re-exporting cohesive pure modules under ./studio/*).
// Zero DOM / Three.js imports.
export {
  AUTO_UV_DENSITY,
  CUBE_CROSS_LAYOUT,
  SPACEBOX_FACE_TO_STUDIO,
  STUDIO_BLOCK_TYPES,
  STUDIO_TEX_ROOT,
  STUDIO_TEX_SIZES,
  STUDIO_TO_SPACEBOX_FACE,
  base64ToBytes,
  bbToBlock,
  blockToBb,
  blockToPx,
  bytesToBase64,
  createBoxElement,
  createCylinderElement,
  duplicateElement,
  nextElementId,
  nextTextureSlotId,
  pxToBlock,
  snapBlock,
} from "./studio/types";
export type {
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
} from "./studio/types";

export {
  activeTextureSlotId,
  addTextureSlot,
  blitIntoRect,
  cloneStudioTexture,
  cloneTextureSlots,
  createStudioTexture,
  createTextureSlot,
  decodePngToRgba,
  dimGlowColor,
  drawLine,
  drawRect,
  encodeLayerPng,
  ensureTextureSlots,
  findTextureSlot,
  flattenTextureSlots,
  floodFill,
  layerHasPixels,
  paintPixel,
  readPixel,
  resizeProjectTexture,
  setActiveTextureSlot,
  stampBevel,
  stampHazardStripes,
  stampRivets,
} from "./studio/texture-io";

export {
  bakeElementRotation,
  compileProjectMeshData,
  compileProjectToObj,
  getElementBounds,
  getElementWorldCenter,
  mirrorElementAxis,
  parseObjToStudioMesh,
  rotatePointDeg,
  setElementPivot,
  setElementPosition,
  setElementSize,
  translateElementBy,
} from "./studio/mesh-compiler";
export { boxFaceDensities, referenceDensity, type FaceDensity } from "./studio/texel-density";
export {
  DEFAULT_GRID_STEPS,
  GRID_STEP_OPTIONS,
  ROTATION_SNAP_DEG,
  getElementWorldMin,
  gridStepLabel,
  isGridSteps,
  isSnapActive,
  snapAngleDeg,
  snapBoundsToGrid,
  snapResizedBounds,
  snapToGrid,
  snapTranslationDelta,
} from "./studio/grid-snap";
export type { GridStepsPerBlock } from "./studio/grid-snap";

export {
  applyBoxNetUnwrap,
  applyBoxUv,
  applyCrossBufferToSlots,
  boxFaceDims,
  composeCubeCross,
  cubeCrossCellAt,
  cubeCrossTexelAt,
  detectCubeMapping,
  faceNativeSize,
  faceTexelAt,
  facesDifferingFromForward,
  cubeFaceTargets,
  isUnitCubicBox,
  packFaceRects,
  planBoxNet,
  planCubeCross,
  scaleCubeFaceTextures,
  switchCubeMapping,
  unwrapSingleBoxNet,
} from "./studio/cube-mapping";
export type { CubeCrossCellRect, CubeCrossLayout } from "./studio/cube-mapping";

export {
  allocateElementUv,
  autoUnwrapProject,
  computeElementUvSegments,
  elementUvRects,
} from "./studio/uv-packing";

export {
  exportBbmodel,
  importBbmodel,
} from "./studio/bbmodel";

export {
  buildCustomBlockJsonPayload,
  buildCustomBlockModFiles,
  buildCustomBlockModZip,
  buildObjPngExport,
  emitNativeCubeBlockFiles,
  isPlainCubeProject,
  isProjectGlass,
  registerCustomBlockInGameSet,
  renderStudioModIcon,
  shouldExportAsNativeCube,
  typeSectionFor,
  validateStudioProject,
} from "./studio/mod-export";

export {
  STUDIO_PRESETS,
  createPresetProject,
} from "./studio/presets";
export type {
  StudioPresetInfo,
  StudioPresetKey,
} from "./studio/presets";
