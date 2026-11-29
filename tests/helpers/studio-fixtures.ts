// Small re-exports so tests can build projects without reaching into UI code.
export { autoUnwrapProject, createPresetProject } from '../../src/core/model-studio';
export { cloneStudioProject as cloneStudioProjectForTest } from '../../src/ui/studio-store';
