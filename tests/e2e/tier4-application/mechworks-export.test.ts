import { describe, it, expect } from 'vitest';
import { unzipSync } from 'fflate';
import { decode as decodePng } from 'fast-png';
import {
  createMechWorksDemoWorkspace,
  buildWorkspaceFiles,
  buildWorkspaceZip,
  importWorkspaceFromFiles,
  summarizeWorkspace,
} from '../../../src/core/studio-workspace';
import { MECHWORKS_FOLDER_NAME, MECH_SPECS, MECH_SPECS_015, buildMechWorksFiles } from '../../../src/core/mechworks';
import { parseLooseJson } from '../../../src/core/gameset';
import { validateBlockJson, type BlockJSON } from '../helpers/fixtures';

describe('Tier 4: Volumetric Mod Pack Export Parity (MechWorks)', () => {
  it('Test 1: Volumetric mod compilation: exports MechWorks 26-block demo workspace, models, textures, and config with structural parity', () => {
    // 1. Create native MechWorks 26-block Studio demo workspace
    const ws = createMechWorksDemoWorkspace();
    expect(ws.projects).toHaveLength(26);
    expect(MECH_SPECS_015).toHaveLength(26);
    expect(ws.modId).toBe('mechworks');
    expect(ws.extendsMod).toBe('default');

    // 2. Compile workspace to file entries
    const files = buildWorkspaceFiles(ws);
    const fileKeys = Object.keys(files);

    // Verify root files
    expect(fileKeys).toContain('config.json');
    expect(fileKeys).toContain('icon.png');
    expect(files['icon.png']!.length).toBeGreaterThan(0);

    const config = parseLooseJson(new TextDecoder().decode(files['config.json']!)) as Record<string, unknown>;
    expect(config.ModId).toBe('mechworks');
    expect(config.Extends).toBe('default');

    // 3. Verify every one of the 26 baseline MechWorks demo blocks is properly exported
    for (const spec of MECH_SPECS_015) {
      // 3.1 3D OBJ Model verification
      const objPath = `Models/Blocks/${spec.modelName}.obj`;
      expect(fileKeys).toContain(objPath);
      const objText = new TextDecoder().decode(files[objPath]!);
      expect(objText).toContain(`o ${spec.id}`);
      expect(objText).toContain('v ');
      expect(objText).toContain('vt ');
      expect(objText).toContain('vn ');
      expect(objText).toContain('f ');

      // 3.2 Block JSON verification
      const jsonPath = `Blocks/Patches/${spec.id}/${spec.id}.json`;
      expect(fileKeys).toContain(jsonPath);
      const blockJson = parseLooseJson(new TextDecoder().decode(files[jsonPath]!)) as BlockJSON;
      const vBlock = validateBlockJson(blockJson);
      expect(vBlock.valid).toBe(true);
      expect(blockJson.ID).toBe(spec.id);
      expect(blockJson.Model).toBe(spec.modelName);
      expect(blockJson.FrontDirection).toBeDefined();

      // 3.3 Texture PNG verification
      const texPath = `Blocks/Patches/${spec.id}/${spec.texName}.png`;
      expect(fileKeys).toContain(texPath);
      const texBytes = files[texPath]!;
      expect(texBytes.length).toBeGreaterThan(0);

      // Verify PNG header signature (89 50 4E 47 0D 0A 1A 0A)
      expect(texBytes[0]).toBe(0x89);
      expect(texBytes[1]).toBe(0x50);
      expect(texBytes[2]).toBe(0x4e);
      expect(texBytes[3]).toBe(0x47);

      const decodedPng = decodePng(texBytes);
      expect(decodedPng.width).toBe(128);
      expect(decodedPng.height).toBe(128);
    }

    // 4. Summarize workspace integrity
    const summary = summarizeWorkspace(ws);
    expect(summary.blockCount).toBe(26);
    expect(summary.patchCount).toBe(26);
    expect(summary.modelCount).toBe(26);
    expect(summary.issueCount).toBe(0);
  });

  it('Test 2: Export zip archive packaging and 100% roundtrip parity via importWorkspaceFromFiles', () => {
    const originalWs = createMechWorksDemoWorkspace();

    // 1. Compile into zip archive byte buffer
    const zipBytes = buildWorkspaceZip(originalWs);
    expect(zipBytes.length).toBeGreaterThan(50000);

    // 2. Unpack zip using fflate
    const unzipped = unzipSync(zipBytes);
    const unzippedPaths = Object.keys(unzipped);
    expect(unzippedPaths.length).toBeGreaterThan(50);

    // 3. Re-import workspace from unzipped file dictionary
    const reimportedWs = importWorkspaceFromFiles(unzipped);

    // 4. Validate roundtrip parity across all 26 demo projects
    expect(reimportedWs.modId).toBe('mechworks');
    expect(reimportedWs.extendsMod).toBe('default');
    expect(reimportedWs.projects).toHaveLength(26);

    for (let i = 0; i < 26; i++) {
      const orig = originalWs.projects[i]!;
      const reimp = reimportedWs.projects.find((p) => p.meta.blockId === orig.meta.blockId);
      expect(reimp).toBeDefined();
      expect(reimp?.meta.blockId).toBe(orig.meta.blockId);
      expect(reimp?.meta.modelName).toBe(orig.meta.modelName);
      expect(reimp?.texture.width).toBe(orig.texture.width);
      expect(reimp?.texture.height).toBe(orig.texture.height);
      expect(reimp?.elements.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('Test 3: Full 70-block 0.1.6 MechWorks mod pack import, zip export, and lossless re-import parity', () => {
    expect(MECH_SPECS).toHaveLength(70);
    const rawFiles = buildMechWorksFiles();
    const importedWs = importWorkspaceFromFiles(rawFiles);
    expect(importedWs.projects).toHaveLength(70);

    const summary = summarizeWorkspace(importedWs);
    expect(summary.blockCount).toBe(70);
    expect(summary.patchCount).toBe(70);
    expect(summary.modelCount).toBe(70);
    expect(summary.issueCount).toBe(0);

    const zipBytes = buildWorkspaceZip(importedWs);
    expect(zipBytes.length).toBeGreaterThan(150000);

    const unzipped = unzipSync(zipBytes);
    const rootPrefix = Object.keys(unzipped).some((k) => k === `${MECHWORKS_FOLDER_NAME}/config.json`)
      ? `${MECHWORKS_FOLDER_NAME}/`
      : '';
    const config = parseLooseJson(new TextDecoder().decode(unzipped[`${rootPrefix}config.json`]!)) as Record<string, unknown>;
    expect(config.ModId).toBe('mechworks');
    expect(config.Version).toBe('0.1.6');
    expect(config.MinBaseVersion).toBe('0.1.6');

    const reimportedWs = importWorkspaceFromFiles(unzipped);
    expect(reimportedWs.projects).toHaveLength(70);

    for (const spec of MECH_SPECS) {
      expect(unzipped[`${rootPrefix}Models/Blocks/${spec.modelName}.obj`]).toBeDefined();
      expect(unzipped[`${rootPrefix}Blocks/Patches/${spec.id}/${spec.id}.json`]).toBeDefined();
      expect(unzipped[`${rootPrefix}Blocks/Patches/${spec.id}/${spec.texName}.png`]).toBeDefined();
      const proj = reimportedWs.projects.find((p) => p.meta.blockId === spec.id);
      expect(proj).toBeDefined();
      expect(proj?.elements.length).toBeGreaterThanOrEqual(6);
    }
  });
});
