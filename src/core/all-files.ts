// Pure TypeScript Hierarchical File Tree, classification, path validation, and protection guards.
// Milestone 4 — Feature 14 / 19. Strictly pure TypeScript (0 DOM, 0 Three.js).

export interface FileTreeNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  children?: FileTreeNode[];
  isBinary?: boolean;
}

export function classifyFileType(filePath: string): { isBinary: boolean; isText: boolean; extension: string } {
  const match = filePath.match(/\.([a-zA-Z0-9_-]+)$/);
  const ext = match ? match[1]!.toLowerCase() : '';
  const binaryExtensions = new Set(['png', 'jpg', 'jpeg', 'ogg', 'wav', 'mp3', 'obj', 'sbs', 'bin', 'zip']);
  const isBinary = binaryExtensions.has(ext);
  return {
    isBinary,
    isText: !isBinary,
    extension: ext,
  };
}

export function buildFileTree(paths: string[]): FileTreeNode {
  const root: FileTreeNode = { name: '', path: '', type: 'directory', children: [] };

  for (const rawPath of paths) {
    const clean = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!clean) continue;
    const segments = clean.split('/');
    let current = root;

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      const isLast = i === segments.length - 1;
      const currentPath = segments.slice(0, i + 1).join('/');

      if (isLast) {
        const { isBinary } = classifyFileType(clean);
        current.children = current.children ?? [];
        current.children.push({
          name: seg,
          path: currentPath,
          type: 'file',
          isBinary,
        });
      } else {
        current.children = current.children ?? [];
        let dir = current.children.find((c) => c.name === seg && c.type === 'directory');
        if (!dir) {
          dir = {
            name: seg,
            path: currentPath,
            type: 'directory',
            children: [],
          };
          current.children.push(dir);
        }
        current = dir;
      }
    }
  }

  function sortNode(n: FileTreeNode) {
    if (n.children) {
      n.children.sort((a, b) => {
        if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      for (const c of n.children) sortNode(c);
    }
  }
  sortNode(root);

  return root;
}

export function validateFilePath(filePath: string): { valid: boolean; error?: string } {
  if (!filePath || filePath.trim() === '') {
    return { valid: false, error: 'File path cannot be empty' };
  }
  if (filePath.includes('\0') || /[\x00]/.test(filePath)) {
    return { valid: false, error: 'Path cannot contain null bytes' };
  }
  if (/[\x01-\x1f\x7f]/.test(filePath)) {
    return { valid: false, error: 'Path cannot contain control characters' };
  }
  if (/^[a-zA-Z]:/.test(filePath)) {
    return { valid: false, error: 'Path cannot contain Windows drive letters' };
  }
  if (filePath.includes(':')) {
    return { valid: false, error: 'Path cannot contain colons or NTFS alternate data streams' };
  }
  if (/(?:%2e|%2f|%5c|%00)/i.test(filePath)) {
    return { valid: false, error: 'Path cannot contain percent-encoded traversals or separators' };
  }
  try {
    const decoded = decodeURIComponent(filePath);
    if (decoded !== filePath) {
      if (
        decoded.includes('..') ||
        decoded.includes('/') ||
        decoded.includes('\\') ||
        /[\x00-\x1f\x7f]/.test(decoded) ||
        decoded.includes(':')
      ) {
        return { valid: false, error: 'Path cannot contain percent-encoded traversals or separators' };
      }
    }
  } catch {
    return { valid: false, error: 'Path contains invalid percent-encoding' };
  }

  const clean = filePath.replace(/\\/g, '/');
  if (clean.startsWith('/') || clean.endsWith('/')) {
    return { valid: false, error: 'Path cannot have leading or trailing slashes' };
  }
  if (clean.includes('//')) {
    return { valid: false, error: 'Path cannot contain consecutive slashes' };
  }
  const segments = clean.split('/');
  if (segments.some((seg) => seg === '..' || seg === '.' || seg.startsWith('.'))) {
    return { valid: false, error: 'Path cannot contain directory traversal segments (.. or .)' };
  }
  if (segments.some((seg) => seg.endsWith('.') || seg.endsWith(' '))) {
    return { valid: false, error: 'Path segments cannot end with dots or spaces' };
  }
  const dosDeviceRegex = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;
  if (segments.some((seg) => dosDeviceRegex.test(seg))) {
    return { valid: false, error: 'Path contains DOS reserved device name (CON, PRN, AUX, NUL, COM1-9, LPT1-9)' };
  }
  if (/[*?"<>|]/.test(clean)) {
    return { valid: false, error: 'Path contains illegal characters (* ? " < > |)' };
  }
  return { valid: true };
}

export function isProtectedGameSetFile(filePath: string): boolean {
  const norm = filePath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  return norm === 'config.json';
}
