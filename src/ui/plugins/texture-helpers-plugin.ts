// Example plugin for the 3D Design workspace (docs/EXTENSIONS.md, section 4.6). Off by default; turn it on in
// Preferences > Add-ons. It shows two things a 3D Design plugin can add:
// - a command with a button on the texture toolbar (Paint mode): Mirror layer, which flips the layer being painted;
// - a layout preset: Layout: Paint focus, in the command search.
// Brush settings have their own built-in window (src/ui/studio/panels/brush-panel.ts).

import type { PluginRuntimeContext, ToolkitPlugin } from '../../core/plugins';
import type { StudioStore } from '../studio-store';

export const TEXTURE_HELPERS_PLUGIN_ID = 'toolkit.texture-helpers';

/** Flips an RGBA image left to right, in place. */
export function mirrorRgbaHorizontally(px: Uint8Array, width: number, height: number): void {
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width >> 1; x++) {
      const a = row + x * 4;
      const b = row + (width - 1 - x) * 4;
      for (let c = 0; c < 4; c++) {
        const t = px[a + c]!;
        px[a + c] = px[b + c]!;
        px[b + c] = t;
      }
    }
  }
}

export const TEXTURE_HELPERS_PLUGIN: ToolkitPlugin = {
  manifest: {
    id: TEXTURE_HELPERS_PLUGIN_ID,
    name: 'Texture Helpers (example)',
    version: '1.0.0',
    description: 'Example 3D Design plugin: a Mirror layer toolbar button and a Paint focus layout.',
    author: 'olekkut',
    category: 'tool',
    scope: 'all',
    defaultEnabled: false,
    builtIn: true,
    capabilities: { commands: true, layoutPresets: true },
  },
  activate(ctx) {
    ctx.registerCommand({
      id: 'texture-helpers.mirror',
      label: 'Mirror layer',
      hint: 'Mirror layer: flip the texture layer being painted left to right',
      category: 'Texture',
      icon: 'mirror',
      workspace: 'studio',
      toolbar: ['studio.texture.paint'],
      run: (env: PluginRuntimeContext) => {
        const studio = env.studio;
        const store = env.store as StudioStore | undefined;
        if (!studio || !store) return;
        const tex = store.project.texture;
        const layer = studio.tool.get().layer as 'on' | 'off' | 'em';
        studio.pushUndo();
        mirrorRgbaHorizontally(tex[layer], tex.width, tex.height);
        studio.projectChanged('paint');
        env.status?.('Mirrored the texture layer');
      },
    });
    ctx.registerLayoutPreset({
      id: 'texture-helpers.paint-focus',
      label: 'Paint focus',
      workspace: 'studio',
      center: 'balanced',
      uvShare: 0.65,
      left: 'folded',
    });
  },
};
