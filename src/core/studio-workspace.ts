// Multi-block Spacebox Extension Workspace public barrel (re-exporting cohesive pure modules under ./workspace/*).
// Zero DOM / Three.js imports.
export {
  MECHWORKS_UV_TILES,
  splitMeshComponents,
} from "./workspace/workspace-types";
export type {
  AtlasTileEntry,
  DirectoryWritable,
  StudioWorkspace,
  TileLabel,
  WorkspaceAtlas,
  WorkspaceFileEntry,
  WorkspaceRegistrationResult,
  WorkspaceSummary,
} from "./workspace/workspace-types";

export {
  importWorkspaceFromFiles,
} from "./workspace/workspace-import";

export {
  buildWorkspaceFileEntries,
  buildWorkspaceFiles,
  buildWorkspaceZip,
  writeWorkspaceFilesToDirectory,
} from "./workspace/workspace-export";

export {
  buildWorkspaceAtlas,
  createBlankWorkspace,
  createMechWorksDemoWorkspace,
  encodeWorkspaceAtlasPng,
  registerWorkspaceInGameSet,
  summarizeWorkspace,
} from "./workspace/workspace-atlas";
