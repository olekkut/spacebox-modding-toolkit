// Writes the ChromaHull Extension (an original Spacebox v0.1.5 mod) into a Spacebox install.
// Usage: npx tsx scripts/build-chromahull-mod.ts [target-folder]
// Default target: <Spacebox>/Mods/Extensions/<CHROMA_FOLDER_NAME>, derived from SPACEBOX_GAMESET (Mods/GameSets/Default).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { CHROMA_FOLDER_NAME, buildChromaHullFiles } from '../src/core/chromahull';

let target = process.argv[2];
if (!target) {
  const gs = process.env.SPACEBOX_GAMESET;
  if (!gs) throw new Error('Pass a target folder or set SPACEBOX_GAMESET (…/Mods/GameSets/Default)');
  target = join(resolve(gs), '..', '..', 'Extensions', CHROMA_FOLDER_NAME);
}
target = resolve(target);
if (!/chromahull$/i.test(target)) throw new Error(`Refusing to write to "${target}": the folder name must end with ChromaHull`);
// The first release used the plain folder name; two folders with the same ModId would both be loaded.
const old = join(dirname(target), 'ChromaHull');
try { if (JSON.parse(readFileSync(join(old, 'config.json'), 'utf8')).ModId === 'chromahull') rmSync(old, { recursive: true, force: true }); } catch { /* no old folder */ }

rmSync(target, { recursive: true, force: true });
const files = buildChromaHullFiles();
for (const [rel, bytes] of Object.entries(files)) {
  const p = join(target, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, bytes);
}
console.log(`ChromaHull: wrote ${Object.keys(files).length} files to ${target}`);
