// Node-only FileSource over a directory. Used by tests and the CLI; the browser build uses its own source.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { FileSource } from '../core/gameset';

export function dirSource(root: string): FileSource {
  const resolvedRoot = resolve(root);
  return {
    list() {
      const out: string[] = [];
      const walk = (rel: string) => {
        for (const name of readdirSync(join(resolvedRoot, rel))) {
          const r = rel ? `${rel}/${name}` : name;
          if (statSync(join(resolvedRoot, r)).isDirectory()) walk(r);
          else out.push(r);
        }
      };
      walk('');
      return out;
    },
    read: (filePath) => {
      if (
        typeof filePath !== 'string' ||
        !filePath ||
        filePath.includes('\0') ||
        /^([\\/]|[a-zA-Z]:)/.test(filePath)
      ) {
        throw new Error(`Refusing to read invalid or outside-root path: ${String(filePath)}`);
      }
      const target = resolve(resolvedRoot, filePath);
      const rel = relative(resolvedRoot, target);
      if (!rel || rel === '..' || rel.startsWith('..') && (rel[2] === '/' || rel[2] === '\\') || isAbsolute(rel)) {
        throw new Error(`Refusing to read path outside root: ${filePath}`);
      }
      return new Uint8Array(readFileSync(target));
    },
  };
}
