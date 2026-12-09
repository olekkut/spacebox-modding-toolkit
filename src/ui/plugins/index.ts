// Public barrel for the UI Plugin Host & built-in MediaWiki Exporter plugin (`src/ui/plugins/*`).

export {
  MEDIAWIKI_PLUGIN,
  MEDIAWIKI_PLUGIN_ID,
  bindMediaWikiRegistryBridge,
  pluginStateToWikiPrefs,
  reconcileMediaWikiExternalStorage,
  wikiPrefsToPluginDraft,
} from './mediawiki-plugin';

export {
  TEXTURE_HELPERS_PLUGIN,
  TEXTURE_HELPERS_PLUGIN_ID,
  mirrorRgbaHorizontally,
} from './texture-helpers-plugin';

export {
  ToolkitPluginHost,
  bindEntityPluginActions,
  createPluginRuntimeContext,
  ensureBuiltinPluginsRegistered,
  globalPluginHost,
  renderEntityPluginActionsHtml,
  syncRegistryWithStore,
  type BindEntityPluginActionsOptions,
  type PluginHostCallbacks,
  type RenderEntityPluginActionsOptions,
} from './plugin-host';
