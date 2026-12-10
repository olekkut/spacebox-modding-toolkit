/**
 * Lightweight 14x14 monochrome inline SVG icons for DCC / CAD Studio UI.
 * Uses `currentColor` so icons inherit button/label text color seamlessly.
 */

export type StudioIconName =
  | 'folder'
  | 'folderOpen'
  | 'fileJson'
  | 'fileImage'
  | 'fileMesh'
  | 'fileAudio'
  | 'file'
  | 'plus'
  | 'copy'
  | 'trash'
  | 'eye'
  | 'lock'
  | 'cube'
  | 'search'
  | 'chevronUp'
  | 'chevronDown'
  | 'chevronRight'
  | 'play'
  | 'pause'
  | 'stop'
  | 'refresh'
  | 'undo'
  | 'redo'
  | 'save'
  | 'download'
  | 'upload'
  | 'grid'
  | 'wireframe'
  | 'warning'
  | 'dice'
  | 'sliders'
  | 'overview'
  | 'player'
  | 'items'
  | 'projectile'
  | 'mob'
  | 'recipe'
  | 'disassembly'
  | 'loot'
  | 'generation'
  | 'tutorial'
  | 'sound'
  | 'atlas'
  | 'texturePack'
  | 'brush'
  | 'glow'
  | 'eraser'
  | 'fill'
  | 'lineTool'
  | 'rectTool'
  | 'circleTool'
  | 'shade'
  | 'noise'
  | 'eyedropper'
  | 'shift'
  | 'symmetry'
  | 'compare'
  | 'splitView'
  | 'view2d'
  | 'view3d'
  | 'palette';

const ICON_PATHS: Record<StudioIconName, string> = {
  folder:
    '<path d="M1.5 3A1.5 1.5 0 0 1 3 1.5h2.38a1.5 1.5 0 0 1 1.06.44l1.12 1.12H11A1.5 1.5 0 0 1 12.5 4.5v6.5A1.5 1.5 0 0 1 11 12.5H3A1.5 1.5 0 0 1 1.5 11V3Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>',
  folderOpen:
    '<path d="M1.5 3.5A1.5 1.5 0 0 1 3 2h2.2l1.2 1.2H11A1.5 1.5 0 0 1 12.5 4.7v1.3H3.2L1.5 11V3.5Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M1.5 11 3.2 6h9.8l-1.5 5H1.5Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>',
  fileJson:
    '<path d="M3 1.5h5.5L11.5 4.5v8H3v-11Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M8.5 1.5v3h3" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M5.5 6.5c-.6 0-.8.3-.8.8v.5c0 .4-.2.7-.6.7.4 0 .6.3.6.7v.5c0 .5.2.8.8.8M8.5 6.5c.6 0 .8.3.8.8v.5c0 .4.2.7.6.7-.4 0-.6.3-.6.7v.5c0 .5-.2.8-.8.8" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>',
  fileImage:
    '<rect x="2" y="2" width="10" height="10" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="5" cy="5" r="1" fill="currentColor"/><path d="m2.5 10.5 3-3 2 2 2-2.5 2 3.5" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>',
  fileMesh:
    '<path d="M7 1.5 12 4.2v5.6L7 12.5 2 9.8V4.2L7 1.5Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M2 4.2 7 7l5-2.8M7 7v5.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>',
  fileAudio:
    '<path d="M2.5 5.5h2.2L8 2.8v8.4L4.7 8.5H2.5v-3Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M10 4.8a2.8 2.8 0 0 1 0 4.4M11.5 3.3a5 5 0 0 1 0 7.4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  file:
    '<path d="M3 1.5h5.5L11.5 4.5v8H3v-11Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M8.5 1.5v3h3" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  plus:
    '<path d="M7 2.5v9M2.5 7h9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  copy:
    '<rect x="4.5" y="4.5" width="7.5" height="7.5" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M2.5 9.5H2A1 1 0 0 1 1 8.5V2a1 1 0 0 1 1-1h6.5a1 1 0 0 1 1 1v.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  trash:
    '<path d="M2.5 4h9M5 4V2.5h4V4M3.5 4l.6 8h5.8l.6-8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>',
  eye:
    '<path d="M1.2 7S3.5 3.2 7 3.2 12.8 7 12.8 7 10.5 10.8 7 10.8 1.2 7 1.2 7Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><circle cx="7" cy="7" r="1.8" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  lock:
    '<rect x="3" y="6.2" width="8" height="5.8" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M4.8 6.2V4.5a2.2 2.2 0 0 1 4.4 0v1.7" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  cube:
    '<path d="M7 1.5 12 4.2v5.6L7 12.5 2 9.8V4.2L7 1.5Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M2 4.2 7 7l5-2.8M7 7v5.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>',
  search:
    '<circle cx="6.2" cy="6.2" r="4" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="m9.2 9.2 3 3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
  chevronUp:
    '<path d="m3.5 8.5 3.5-3.5 3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
  chevronDown:
    '<path d="m3.5 5.5 3.5 3.5 3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
  chevronRight:
    '<path d="m5.5 3.5 3.5 3.5-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
  play:
    '<path d="M4 2.8 11 7l-7 4.2V2.8Z" fill="currentColor"/>',
  pause:
    '<rect x="3.5" y="2.8" width="2.4" height="8.4" rx="0.5" fill="currentColor"/><rect x="8.1" y="2.8" width="2.4" height="8.4" rx="0.5" fill="currentColor"/>',
  stop:
    '<rect x="3.2" y="3.2" width="7.6" height="7.6" rx="0.8" fill="currentColor"/>',
  refresh:
    '<path d="M11.5 7a4.5 4.5 0 1 1-1.3-3.2M11.5 2v2.2H9.3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>',
  undo:
    '<path d="M5 4 2 7l3 3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.2 7h6.3a3.5 3.5 0 1 1 0 7H6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
  redo:
    '<path d="m9 4 3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.8 7H5.5a3.5 3.5 0 1 0 0 7H8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
  save:
    '<path d="M2.5 2h7.3L12 4.2v7.3a.5.5 0 0 1-.5.5h-9a.5.5 0 0 1-.5-.5v-9A.5.5 0 0 1 2.5 2Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M4.5 2v3.2h4.5V2M4.2 12V8.2h5.6V12" fill="none" stroke="currentColor" stroke-width="1.1"/>',
  download:
    '<path d="M7 2v7M4.2 6.5 7 9.3l2.8-2.8M2.5 11.8h9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>',
  upload:
    '<path d="M7 9.3V2.3M4.2 4.8 7 2l2.8 2.8M2.5 11.8h9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>',
  grid:
    '<rect x="2" y="2" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M2 5.3h10M2 8.7h10M5.3 2v10M8.7 2v10" fill="none" stroke="currentColor" stroke-width="1"/>',
  wireframe:
    '<circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" stroke-width="1.2"/><ellipse cx="7" cy="7" rx="2.3" ry="5" fill="none" stroke="currentColor" stroke-width="1"/><path d="M2.2 7h9.6" fill="none" stroke="currentColor" stroke-width="1"/>',
  warning:
    '<path d="M7 2 12.5 11.8H1.5L7 2Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M7 5.5v3M7 10.2h.01" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
  dice:
    '<rect x="2" y="2" width="10" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="4.8" cy="4.8" r="0.9" fill="currentColor"/><circle cx="9.2" cy="4.8" r="0.9" fill="currentColor"/><circle cx="7" cy="7" r="0.9" fill="currentColor"/><circle cx="4.8" cy="9.2" r="0.9" fill="currentColor"/><circle cx="9.2" cy="9.2" r="0.9" fill="currentColor"/>',
  sliders:
    '<path d="M2 4h10M2 7h10M2 10h10" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><circle cx="5" cy="4" r="1.4" fill="var(--panel, #1e1e22)" stroke="currentColor" stroke-width="1.2"/><circle cx="9" cy="7" r="1.4" fill="var(--panel, #1e1e22)" stroke="currentColor" stroke-width="1.2"/><circle cx="6" cy="10" r="1.4" fill="var(--panel, #1e1e22)" stroke="currentColor" stroke-width="1.2"/>',
  overview:
    '<rect x="1.8" y="1.8" width="4.4" height="4.4" fill="none" stroke="currentColor" stroke-width="1.2"/><rect x="7.8" y="1.8" width="4.4" height="4.4" fill="none" stroke="currentColor" stroke-width="1.2"/><rect x="1.8" y="7.8" width="4.4" height="4.4" fill="none" stroke="currentColor" stroke-width="1.2"/><rect x="7.8" y="7.8" width="4.4" height="4.4" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  player:
    '<circle cx="7" cy="4.6" r="2.4" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M2.5 12.3c0-2.6 2-4 4.5-4s4.5 1.4 4.5 4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  items:
    '<path d="M7 1.8 12 4.2v5.6L7 12.2 2 9.8V4.2L7 1.8Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M2 4.2 7 6.8l5-2.6M7 6.8v5.4" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  projectile:
    '<path d="M2 12 8.5 5.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><path d="M8 3.2 10.8 6l1.2-4.2L8 3.2Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M4.2 9.8 3 11" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  mob:
    '<path d="M3 6.2C3 3.6 4.8 2 7 2s4 1.6 4 4.2V9H3V6.2Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><circle cx="5.3" cy="6" r=".8" fill="currentColor"/><circle cx="8.7" cy="6" r=".8" fill="currentColor"/><path d="M4.5 9v2.5M7 9v2.5M9.5 9v2.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  recipe:
    '<path d="M5.5 1.8h3M6 1.8v4L2.6 11.2a1 1 0 0 0 .9 1.5h7a1 1 0 0 0 .9-1.5L8 5.8v-4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M4.2 9h5.6" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  disassembly:
    '<circle cx="7" cy="7" r="2" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M7 1.6v2M7 10.4v2M1.6 7h2M10.4 7h2M3.2 3.2l1.4 1.4M9.4 9.4l1.4 1.4M10.8 3.2 9.4 4.6M4.6 9.4 3.2 10.8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  loot:
    '<path d="M2 6h10v6H2V6Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M1.5 3.5h11V6h-11V3.5ZM7 3.5V12" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M7 3.5C5.5 3.5 4.4 1.6 5.6 1.6S7 3 7 3.5Zm0 0c1.5 0 2.6-1.9 1.4-1.9S7 3 7 3.5Z" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  generation:
    '<circle cx="7" cy="7" r="3" fill="none" stroke="currentColor" stroke-width="1.2"/><ellipse cx="7" cy="7" rx="6" ry="2" transform="rotate(-25 7 7)" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  tutorial:
    '<path d="M2 2.5C4 1.8 5.8 2 7 3c1.2-1 3-1.2 5-.5v8.7c-2-.7-3.8-.5-5 .5-1.2-1-3-1.2-5-.5V2.5Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M7 3v8.7" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  sound:
    '<path d="M2 5.5h2.4L7.5 3v8L4.4 8.5H2v-3Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M9.4 5.2c.9.9.9 2.7 0 3.6M11 3.8c1.7 1.9 1.7 4.5 0 6.4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  atlas:
    '<rect x="1.8" y="1.8" width="10.4" height="10.4" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M1.8 5.3h10.4M1.8 8.7h10.4M5.3 1.8v10.4M8.7 1.8v10.4" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  texturePack:
    '<rect x="1.8" y="2.8" width="10.4" height="8.4" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="5" cy="6" r="1.1" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M2.4 10.5 6 7.6l2.2 1.8 1.6-1.4 2.2 2.2" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>',
  brush:
    '<path d="M9.8 2.2 11.8 4.2 5.4 10.6 2.2 11.8l1.2-3.2L9.8 2.2Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="m8.2 3.8 2 2" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  glow:
    '<circle cx="7" cy="7" r="2.4" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M7 1.5v1.8M7 10.7v1.8M1.5 7h1.8M10.7 7h1.8M3.1 3.1l1.3 1.3M9.6 9.6l1.3 1.3M10.9 3.1 9.6 4.4M4.4 9.6 3.1 10.9" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  eraser:
    '<path d="m6.5 2.5 5 5-4.3 4.3H3.5l-1.5-1.5a1 1 0 0 1 0-1.4L6.5 2.5Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="m4.5 6.8 3.6 3.6" fill="none" stroke="currentColor" stroke-width="1.1"/>',
  fill:
    '<path d="m3.2 6.8 4.6-4.6 3.5 3.5-4.6 4.6-3.5-3.5Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M11.6 8.6c0 1 .9 2 .9 2.7a.9.9 0 0 1-1.8 0c0-.7.9-1.7.9-2.7Z" fill="currentColor"/>',
  lineTool:
    '<path d="M2.5 11.5 11.5 2.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="2.5" cy="11.5" r="1.1" fill="currentColor"/><circle cx="11.5" cy="2.5" r="1.1" fill="currentColor"/>',
  rectTool:
    '<rect x="2.2" y="2.8" width="9.6" height="8.4" rx="0.5" fill="none" stroke="currentColor" stroke-width="1.3"/>',
  circleTool:
    '<circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.3"/>',
  shade:
    '<circle cx="7" cy="7" r="4.8" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M7 2.2a4.8 4.8 0 0 1 0 9.6V2.2Z" fill="currentColor"/>',
  noise:
    '<rect x="2" y="2" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.1"/><circle cx="4.5" cy="4.5" r=".8" fill="currentColor"/><circle cx="9.2" cy="4.8" r=".8" fill="currentColor"/><circle cx="6.8" cy="7.2" r=".9" fill="currentColor"/><circle cx="4.4" cy="9.5" r=".8" fill="currentColor"/><circle cx="9.5" cy="9.2" r=".8" fill="currentColor"/>',
  eyedropper:
    '<path d="M8.5 2.2a1.8 1.8 0 0 1 2.5 2.5L9.4 6.3 7.7 4.6 8.5 2.2Z" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="m7.7 4.6-4.8 4.8-.9 2.6 2.6-.9 4.8-4.8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>',
  shift:
    '<path d="M7 1.8v10.4M1.8 7h10.4M5 3.6 7 1.8l2 1.8M5 10.4 7 12.2l2-1.8M3.6 5 1.8 7l1.8 2M10.4 5l1.8 2-1.8 2" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>',
  symmetry:
    '<path d="M7 1.8v10.4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="1.6 1.2"/><path d="M5 4 2 7l3 3V4ZM9 4l3 3-3 3V4Z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>',
  compare:
    '<rect x="2" y="2.5" width="10" height="9" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M7 2.5v9M4 6h1.6M8.4 6H10M8.4 8.2H10" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  splitView:
    '<rect x="1.8" y="2.2" width="10.4" height="9.6" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M7 2.2v9.6" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  view2d:
    '<rect x="2.2" y="2.2" width="9.6" height="9.6" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M2.2 7h9.6M7 2.2v9.6" fill="none" stroke="currentColor" stroke-width="1"/>',
  view3d:
    '<path d="M7 1.5 12 4.2v5.6L7 12.5 2 9.8V4.2L7 1.5Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M2 4.2 7 7l5-2.8M7 7v5.5" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  palette:
    '<path d="M7 2a5 5 0 1 0 0 10c.7 0 1.2-.5 1.2-1.1 0-.4-.2-.8-.2-1.2 0-.6.5-1 1.1-1h.9A2 2 0 0 0 12 6.7C12 4.1 9.8 2 7 2Z" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="4.8" cy="6" r=".8" fill="currentColor"/><circle cx="7" cy="4.4" r=".8" fill="currentColor"/><circle cx="9.3" cy="6" r=".8" fill="currentColor"/>',
};

export function iconSvg(name: StudioIconName, size = 13, className = 'dcc-icon'): string {
  const path = ICON_PATHS[name] ?? ICON_PATHS.file;
  return `<svg class="${className}" width="${size}" height="${size}" viewBox="0 0 14 14" aria-hidden="true" style="display:inline-block;vertical-align:-2px;flex-shrink:0;">${path}</svg>`;
}

export function iconForExtension(ext: string): string {
  const clean = ext.toLowerCase().replace(/^\./, '');
  if (clean === 'json' || clean === 'txt' || clean === 'md' || clean === 'xml') return iconSvg('fileJson');
  if (clean === 'png' || clean === 'jpg' || clean === 'jpeg' || clean === 'webp') return iconSvg('fileImage');
  if (clean === 'obj' || clean === 'bbmodel' || clean === 'sbs') return iconSvg('fileMesh');
  if (clean === 'ogg' || clean === 'wav' || clean === 'mp3') return iconSvg('fileAudio');
  return iconSvg('file');
}

// ---------------------------------------------------------------------------------------------------------------
// 24x24 ribbon icons (CAD-style line art; `currentColor` strokes with accent details via `var(--accent)`).
// ---------------------------------------------------------------------------------------------------------------

const A = 'var(--accent)';
const RIBBON_ICONS: Record<string, string> = {
  home: '<path d="M4 11 12 4l8 7M6 9.5V20h4.5v-5h3v5H18V9.5"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
  folderOpen: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1H7l-4 9z"/><path d="M3 19 7 10h15l-3.5 9z"/>',
  gameset: '<path d="M12 3 21 7.5 12 12 3 7.5z"/><path d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5"/>',
  save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
  exportZip: '<path d="M4 8h16v12H4z"/><path d="M4 8l2-4h12l2 4M12 11v6M9.5 14.5 12 17l2.5-2.5"/>',
  plus: `<path d="M12 5v14M5 12h14" stroke="${A}"/>`,
  duplicate: '<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M16 5V4H4v12h1"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  moveUp: `<path d="M12 19V6M7 11l5-5 5 5" stroke="${A}"/><path d="M5 21h14"/>`,
  moveDown: `<path d="M12 5v13M7 13l5 5 5-5" stroke="${A}"/><path d="M5 3h14"/>`,
  json: '<path d="M8 4c-2 0-2 1.5-2 3v2.5C6 11 5 12 4 12c1 0 2 1 2 2.5V17c0 1.5 0 3 2 3M16 4c2 0 2 1.5 2 3v2.5c0 1.5 1 2.5 2 2.5-1 0-2 1-2 2.5V17c0 1.5 0 3-2 3"/>',
  reset: '<path d="M5 12a7 7 0 1 0 2-5"/><path d="M4 4v4h4"/>',
  mesh3d: `<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M12 12 20 7.5M12 12 4 7.5M12 12v9" stroke="${A}"/>`,
  power: '<path d="M12 3v8"/><path d="M7 6.5a7 7 0 1 0 10 0"/>',
  wireframe: '<path d="M4 7h16v12H4z"/><path d="M4 13h16M10 7v12M15 7v12"/>',
  turntable: `<ellipse cx="12" cy="17" rx="8" ry="3"/><path d="M12 4v9M9 6.5l3-2.5 3 2.5" stroke="${A}"/>`,
  door: `<path d="M5 3h14v18H5z"/><path d="M12 3v18M9 12h1M14 12h1"/><path d="M19 9h3M20.5 7.5 22 9l-1.5 1.5" stroke="${A}"/>`,
  editMode: `<path d="M4 4h10v10H4z"/><path d="m13 13 7 3-3 1-1 3z" stroke="${A}"/>`,
  paintMode: `<path d="M14 4l6 6-7 7-6-6z"/><path d="M7 11c-3 0-3 4-4 7 3-1 7-1 7-4" stroke="${A}"/>`,
  cube: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  cylinder: '<ellipse cx="12" cy="6" rx="7" ry="2.5"/><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6"/>',
  importObj: `<path d="M12 3v9M8.5 8.5 12 12l3.5-3.5" stroke="${A}"/><path d="M4 13.5 12 18l8-4.5M4 13.5v4L12 22l8-4.5v-4"/>`,
  importBb: `<path d="M5 5h14v14H5z"/><path d="M12 8v6M9 11.5 12 14.5 15 11.5" stroke="${A}"/>`,
  move: '<path d="M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/>',
  resize: `<path d="M4 9V4h5M20 15v5h-5M4 4l7 7M20 20l-7-7"/><rect x="9" y="9" width="6" height="6" stroke="${A}"/>`,
  rotate: `<path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19 4v4h-4" stroke="${A}"/>`,
  pivot: `<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2" stroke="${A}"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>`,
  mirror: `<path d="M12 3v18" stroke="${A}" stroke-dasharray="2 2"/><path d="M9 7 4 17h5zM15 7l5 10h-5z"/>`,
  floor: `<path d="M3 20h18"/><path d="M8 6h8v8H8z"/><path d="M12 15v3" stroke="${A}"/>`,
  bake: `<path d="M12 3a9 9 0 1 0 9 9"/><path d="m8 12 3 3 6-7" stroke="${A}"/>`,
  autoUv: `<path d="M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3z"/><path d="M15 15h4v4h-4z" stroke="${A}"/>`,
  boxNet: `<path d="M9 3h6v6H9zM3 9h18v6H3zM9 15h6v6H9z"/><path d="M9 9v6M15 9v6" stroke="${A}"/>`,
  bevel: '<path d="M7 4h10l3 3v10l-3 3H7l-3-3V7z"/><path d="M8 8h8v8H8z"/>',
  rivets: `<rect x="3" y="4" width="18" height="16" rx="1"/><circle cx="7" cy="8" r="1" stroke="${A}"/><circle cx="17" cy="8" r="1" stroke="${A}"/><circle cx="7" cy="16" r="1" stroke="${A}"/><circle cx="17" cy="16" r="1" stroke="${A}"/>`,
  hazard: `<rect x="3" y="7" width="18" height="10"/><path d="M6 17l6-10M11 17l6-10M16 17l4-7" stroke="${A}"/>`,
  genInactive: '<path d="M18 15A7 7 0 0 1 9 6a7 7 0 1 0 9 9z"/>',
  layerActive: `<circle cx="12" cy="12" r="4" stroke="${A}"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>`,
  layerInactive: '<circle cx="12" cy="12" r="7"/><path d="M8 8l8 8"/>',
  layerEmissions: `<path d="M12 3c3 4 5 6 5 10a5 5 0 0 1-10 0c0-4 2-6 5-10z"/><path d="M12 12c1.5 1.5 2 2.5 2 3.5a2 2 0 0 1-4 0c0-1 .5-2 2-3.5z" stroke="${A}"/>`,
  exportObj: `<path d="M4 9.5 12 5l8 4.5v9L12 23l-8-4.5z"/><path d="M12 1v8M9 6.5 12 9.5 15 6.5" stroke="${A}"/>`,
  exportBb: `<path d="M5 6h14v14H5z"/><path d="M12 2v9M9 8l3 3 3-3" stroke="${A}"/>`,
  exportMod: `<path d="M12 3 20 7v10l-8 4-8-4V7z"/><path d="M12 8v7M9 12.5l3 3 3-3" stroke="${A}"/>`,
  openStructure: `<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 12h6v5H9z" stroke="${A}"/>`,
  generate: `<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" stroke="${A}"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>`,
  ship: `<path d="M3 13h18l-3 6H6z"/><path d="M8 13V8h8v5M12 4v4" stroke="${A}"/>`,
  remap: '<path d="M4 8h13M14 5l3 3-3 3M20 16H7M10 13l-3 3 3 3"/>',
  place: `<path d="M12 9 18 12v6l-6 3-6-3v-6z"/><path d="M12 2v5M9.5 4.5h5" stroke="${A}"/>`,
  erase: `<path d="M9 20h11"/><path d="M4 15 13 6l5 5-7 7H7z"/><path d="M8 11l5 5" stroke="${A}"/>`,
  fit: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><rect x="8" y="8" width="8" height="8"/>',
  viewFront: `<rect x="5" y="5" width="14" height="14"/><path d="M5 5h14v14" stroke="${A}"/>`,
  viewTop: `<path d="M12 4 20 8l-8 4-8-4z" stroke="${A}"/><path d="M4 8v8l8 4 8-4V8"/>`,
  viewSide: `<path d="M8 4 16 8v12l-8-4z" stroke="${A}"/><path d="M16 8l4-2v12l-4 2"/>`,
  viewIso: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  hollow: `<rect x="4" y="4" width="16" height="16"/><rect x="8" y="8" width="8" height="8" stroke="${A}" stroke-dasharray="2 2"/>`,
  resetCrop: '<path d="M6 2v16h16"/><path d="M2 6h16v16"/>',
  saveProfile: `<path d="M5 3h11l3 3v15H5z"/><path d="M8 14h8M8 17h5" stroke="${A}"/>`,
  loadProfile: `<path d="M5 3h9l5 5v13H5z"/><path d="M12 10v7M9 14l3 3 3-3" stroke="${A}"/>`,
  exportSbs: `<path d="M3 14h18l-3 6H6z"/><path d="M12 3v8M9 8l3 3 3-3" stroke="${A}"/>`,
  balancedSplit: `<rect x="3" y="4" width="18" height="16"/><path d="M12 4v16"/><path d="M5.5 12h4M14.5 12h4M7 10.5 5.5 12 7 13.5M17 10.5l1.5 1.5-1.5 1.5" stroke="${A}"/>`,
  panelLeft: `<rect x="3" y="4" width="18" height="16"/><path d="M8 4v16" stroke="${A}"/><path d="M5 8h1M5 11h1M5 14h1"/>`,
  panelRight: `<rect x="3" y="4" width="18" height="16"/><path d="M16 4v16" stroke="${A}"/><path d="M18 8h1M18 11h1M18 14h1"/>`,
  uvPane: `<rect x="3" y="4" width="18" height="16"/><path d="M12 4v16"/><path d="M5 7h5v5H5z" stroke="${A}"/>`,
  grid: '<path d="M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  layoutReset: `<rect x="3" y="4" width="18" height="16"/><path d="M9 4v16M9 11h12"/><path d="M14 15.5a2.5 2.5 0 1 0 2.5-2.5" stroke="${A}"/>`,
  scaleDown: '<path d="M4 18 9 6l5 12M5.8 14h6.4"/><path d="M16 12h5"/>',
  scaleUp: '<path d="M4 18 9 6l5 12M5.8 14h6.4"/><path d="M16 12h5M18.5 9.5v5"/>',
  sync: `<path d="M4 12a8 8 0 0 1 13.7-5.6L20 9M20 4v5h-5"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15M4 20v-5h5" stroke="${A}"/>`,
  atlas: `<rect x="3" y="3" width="18" height="18"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/><path d="M9 9h6v6H9z" fill="currentColor" fill-opacity="0.35" stroke="${A}"/>`,
  check: `<path d="M12 3 20 6v6c0 4.5-3.4 7.8-8 9-4.6-1.2-8-4.5-8-9V6z"/><path d="m8.5 12 2.5 2.5 4.5-5" stroke="${A}"/>`,
  undo: '<path d="M9 6 4 11l5 5"/><path d="M4.5 11H15a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="m15 6 5 5-5 5"/><path d="M19.5 11H9a5 5 0 0 0 0 10h3"/>',
  camera: '<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.5"/>',
  cellBounds: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z" stroke-dasharray="2 2"/>',
  studio: `<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M14 4l6 6-5 5" stroke="${A}"/>`,
  modIde: `<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M8 4v16M11 9h7M11 13h7M11 17h4" stroke="${A}"/>`,
  recover: `<path d="M5 12a7 7 0 1 0 2.1-5"/><path d="M4 4v4h4M12 8v4l3 2" stroke="${A}"/>`,
  sample: `<path d="M4 7l8-4 8 4v10l-8 4-8-4z"/><path d="M8 9l4 2 4-2" stroke="${A}"/>`,
  addons: `<path d="M9 4.5a2 2 0 1 1 4 0V6h4a1 1 0 0 1 1 1v4h1.5a2 2 0 1 1 0 4H18v4a1 1 0 0 1-1 1h-4v-1.5a2 2 0 1 0-4 0V20H5a1 1 0 0 1-1-1v-4h1.5a2 2 0 1 0 0-4H4V7a1 1 0 0 1 1-1h4V4.5z" stroke="${A}"/>`,
};

/** A 24x24 ribbon icon (stroke art). Unknown names fall back to a cube. */
/** Coloured 14px icons for the IDE tree (Parts Outliner): the colour tells the node type at a glance. */
export type TreeIconName = 'assembly' | 'settings' | 'origin' | 'textures' | 'box' | 'cylinder' | 'mesh' | 'group';

const TREE_ICONS: Record<TreeIconName, [string, string]> = {
  assembly: ['#58a6ff', '<path d="M8 1.5 13.5 4.5v7L8 14.5 2.5 11.5v-7z" fill="currentColor" fill-opacity="0.25"/><path d="M8 1.5 13.5 4.5v7L8 14.5 2.5 11.5v-7zM2.5 4.5 8 7.5l5.5-3M8 7.5v7"/><path d="M5 3l5.5 3" stroke-opacity="0.6"/>'],
  settings: ['#8c8c96', '<g transform="scale(0.6667)" stroke-width="1.9"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></g>'],
  origin: ['#d9822b', '<path d="M3 13V3M3 13h10M3 13l6.5-4.5"/><circle cx="3" cy="13" r="1.2" fill="currentColor"/>'],
  textures: ['#68b86a', '<rect x="2" y="2.5" width="12" height="11" rx="1"/><circle cx="5.5" cy="6" r="1.3" fill="currentColor"/><path d="m2.5 12 4-4 3 3 1.8-1.8 2.2 2.3"/>'],
  box: ['#4da3ff', '<path d="M8 2 13.5 5v6L8 14 2.5 11V5z" fill="currentColor" fill-opacity="0.22"/><path d="M8 2 13.5 5v6L8 14 2.5 11V5zM2.5 5 8 8l5.5-3M8 8v6"/>'],
  cylinder: ['#3fb950', '<ellipse cx="8" cy="4" rx="5" ry="2" fill="currentColor" fill-opacity="0.22"/><path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4"/><ellipse cx="8" cy="4" rx="5" ry="2"/>'],
  mesh: ['#bc8cff', '<path d="M2 12 6 3l4 4 4-3-1 9z"/><path d="M6 3 2 12l8-5 3 6M10 7l4-3" stroke-opacity="0.75"/>'],
  group: ['#c9a227', '<path d="M1.8 4.5A1 1 0 0 1 2.8 3.5h3.4l1.3 1.3h5.7a1 1 0 0 1 1 1v6.4a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1z" fill="currentColor" fill-opacity="0.25"/>'],
};

export function treeIconSvg(name: TreeIconName, size = 14): string {
  const [color, body] = TREE_ICONS[name];
  return `<svg class="tree-icon tree-icon-${name}" width="${size}" height="${size}" style="width:${size}px;height:${size}px;flex:none;color:${color}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function ribbonIconSvg(name: string, size = 24): string {
  const body = RIBBON_ICONS[name] ?? RIBBON_ICONS.cube!;
  return `<svg class="rb-icon" width="${size}" height="${size}" style="width:${size}px;height:${size}px;flex:none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export const RIBBON_ICON_NAMES = Object.keys(RIBBON_ICONS);

/** Icon for a command button: a studio icon, or a ribbon icon (plugins may name either). */
export function commandIconSvg(name: string, size = 13): string {
  if (name in ICON_PATHS) return iconSvg(name as StudioIconName, size);
  if (RIBBON_ICON_NAMES.includes(name)) return ribbonIconSvg(name, size);
  return iconSvg('file', size);
}
