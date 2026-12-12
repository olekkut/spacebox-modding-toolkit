// Builds the full olekkut's MechWorks Spacebox 0.1.6 Extension .zip archive and
// verifies lossless re-import through the toolkit's zip import and schema validation pipeline.
// Usage: npx tsx scripts/export-mechworks-zip.ts <output-zip-path>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DEFAULT_OBJ_SPEC, detectObjSpec } from '../src/core/aeroshapes';
import { MECH_SPECS, buildMechWorksFiles } from '../src/core/mechworks';
import { MECH_MOBS, buildMechWorksMobFiles } from '../src/core/mechworks-mobs';
import { resolveMobAsset } from '../src/core/mobs';
import { buildMemoryFileSourceFromZip } from '../src/core/remote-gamesets';
import { buildWorkspaceZip, importWorkspaceFromFiles } from '../src/core/studio-workspace';
import { validateWorkspaceForVersion } from '../src/schema/validator';

const outZipArg = process.argv[2];
if (!outZipArg || !outZipArg.trim()) {
  throw new Error('Usage: npx tsx scripts/export-mechworks-zip.ts <output-zip-path>');
}
const outZipPath = resolve(outZipArg);
if (!/\.zip$/i.test(outZipPath)) {
  throw new Error(`Refusing to write non-zip path "${outZipPath}": output path must end with .zip`);
}

let spec = DEFAULT_OBJ_SPEC;
const gsEnv = process.env.SPACEBOX_GAMESET_016 || process.env.SPACEBOX_GAMESET;
if (gsEnv) {
  const obj = join(resolve(gsEnv), 'Models', 'Blocks', 'torch.obj');
  const json = join(resolve(gsEnv), 'Blocks', 'Lights', 'light_white', 'light_white.json');
  if (existsSync(obj) && existsSync(json)) {
    spec = detectObjSpec(readFileSync(obj, 'utf8'), readFileSync(json, 'utf8'));
  }
}

const dec = new TextDecoder();
const enc = new TextEncoder();

const blockFiles = buildMechWorksFiles(spec);
const mobFiles = buildMechWorksMobFiles();
const cfg = JSON.parse(dec.decode(blockFiles['config.json']!)) as Record<string, unknown>;
cfg.Version = '0.1.6';
cfg.MinBaseVersion = '0.1.6';

const rawFiles: Record<string, Uint8Array> = {
  ...blockFiles,
  'config.json': enc.encode(JSON.stringify(cfg, null, 2) + '\n'),
  ...mobFiles,
};

const ws = importWorkspaceFromFiles(rawFiles);
const zipBytes = buildWorkspaceZip(ws);
mkdirSync(dirname(outZipPath), { recursive: true });
writeFileSync(outZipPath, zipBytes);

// Re-import the written .zip bytes from disk through the toolkit's zip import code
const diskZipBytes = new Uint8Array(readFileSync(outZipPath));
const unpacked = buildMemoryFileSourceFromZip(diskZipBytes);
const reimported = importWorkspaceFromFiles(unpacked.files);

if (reimported.targetVersion !== '0.1.6') {
  throw new Error(`Expected targetVersion "0.1.6", got "${reimported.targetVersion}"`);
}
if (reimported.projects.length !== MECH_SPECS.length) {
  throw new Error(`Block count mismatch: expected ${MECH_SPECS.length}, got ${reimported.projects.length}`);
}

const mobEntries = Object.entries(reimported.mobs ?? {});
if (mobEntries.length !== MECH_MOBS.length) {
  throw new Error(`Mob count mismatch: expected ${MECH_MOBS.length}, got ${mobEntries.length}`);
}

const lootCount = reimported.lootTables?.size ?? 0;
if (lootCount !== MECH_MOBS.length) {
  throw new Error(`Loot table count mismatch: expected ${MECH_MOBS.length}, got ${lootCount}`);
}

const assets =
  reimported.mobAssets instanceof Map
    ? reimported.mobAssets
    : new Map(Object.entries(reimported.mobAssets ?? {}));

for (const mobSpec of MECH_MOBS) {
  const m = mobSpec.mobJson;
  for (const ref of [
    m.Model,
    m.Texture,
    m.Glow?.EyeModel,
    m.Glow?.ThrusterModel,
    ...(m.Parts ?? []).map((p) => p.Model),
    ...(m.Variants ?? []).map((v) => v.Model),
  ]) {
    if (!ref) continue;
    const bytes = resolveMobAsset(assets, ref);
    if (!bytes || bytes.byteLength === 0) {
      throw new Error(`Missing re-imported mob asset "${ref}" for mob "${mobSpec.id}"`);
    }
  }
}

const blockPatches = Object.entries(unpacked.files)
  .filter(([p]) => /^Blocks\/Patches\/[^/]+\/[^/]+\.json$/i.test(p))
  .map(([p, b]) => {
    const raw = JSON.parse(dec.decode(b)) as Record<string, unknown>;
    const id = String(raw.ID ?? p.split('/').pop()?.replace(/\.json$/i, '') ?? 'block');
    return { id, raw };
  });

const valRes = validateWorkspaceForVersion(
  {
    config: reimported.config,
    blocks: blockPatches,
    mobs: mobEntries.map(([id, raw]) => ({ id, raw: raw as unknown as Record<string, unknown> })),
    lootTables: Array.from(reimported.lootTables?.entries() ?? []).map(([id, entries]) => ({ id, entries })),
  },
  '0.1.6',
);

if (valRes.counts.error > 0) {
  const msg = valRes.diagnostics
    .filter((d) => d.severity === 'error')
    .map((d) => `${d.entityType}:${d.entityId} ${d.code} ${d.message}`)
    .join('\n');
  throw new Error(`Schema validation failed with ${valRes.counts.error} error(s):\n${msg}`);
}

console.log(
  [
    `MechWorks 0.1.6 zip verified:`,
    `  file: ${outZipPath} (${diskZipBytes.byteLength} bytes, ${Object.keys(unpacked.files).length} entries)`,
    `  targetVersion: ${reimported.targetVersion}`,
    `  blocks: ${reimported.projects.length}/${MECH_SPECS.length}`,
    `  mobs: ${mobEntries.length}/${MECH_MOBS.length}`,
    `  lootTables: ${lootCount}/${MECH_MOBS.length}`,
    `  schemaDiagnostics: ${valRes.counts.error} errors, ${valRes.counts.warning} warnings`,
  ].join('\n'),
);
