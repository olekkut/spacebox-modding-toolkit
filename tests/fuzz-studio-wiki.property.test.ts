import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { decode as decodePng, encode as encodePng } from 'fast-png';
import {
  base64ToBytes,
  bytesToBase64,
  compileProjectMeshData,
  createBoxElement,
  createCylinderElement,
  createPresetProject,
  exportBbmodel,
  importBbmodel,
  paintPixel,
  type AxisName,
  type V3,
} from '../src/core/model-studio';
import { escapeHtml, highlightJsonHtml, highlightWikitextHtml } from '../src/core/syntax-highlight';
import { buildMediaWikiImportXml, upscalePixelPngNearest, wikiImageFilename, wikiPageSlug } from '../src/core/wiki-export';

const SEED = 20261130;

function unescapeHtmlEntities(html: string): string {
  return html
    .replace(/<span class="hl-[a-z]+" style="[^"]*">/g, '')
    .replace(/<\/span>/g, '')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

describe('Property & Fuzz Suite — 3D Studio Geometry/.bbmodel/Base64, Syntax Highlight & Wiki Export', () => {
  it('round-trips arbitrary Uint8Array buffers through bytesToBase64 <-> base64ToBytes (standard & URL-safe unpadded)', () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 0, maxLength: 128 }), (bytes) => {
        const b64 = bytesToBase64(bytes);
        expect(Array.from(base64ToBytes(b64))).toEqual(Array.from(bytes));

        const urlSafeUnpadded = b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        expect(Array.from(base64ToBytes(urlSafeUnpadded))).toEqual(Array.from(bytes));
      }),
      { seed: SEED, numRuns: 100 },
    );
  });

  it('compiles finite outward-facing meshes across arbitrary boxes and X/Y/Z cylinders and round-trips .bbmodel', () => {
    const axisArb = fc.constantFrom<AxisName>('x', 'y', 'z');
    const coordArb = fc.integer({ min: -8, max: 8 }).map((n) => n / 16);
    const radiusArb = fc.integer({ min: 2, max: 6 }).map((n) => n / 16);
    const heightArb = fc.integer({ min: 2, max: 12 }).map((n) => n / 16);

    fc.assert(
      fc.property(
        axisArb,
        fc.tuple(coordArb, coordArb, coordArb),
        radiusArb,
        radiusArb,
        heightArb,
        fc.integer({ min: 6, max: 20 }),
        (axis, center, rTop, rBot, height, segments) => {
          const proj = createPresetProject();
          paintPixel(proj.texture, 2, 2, [210, 90, 40, 255], 'on');
          const cyl = createCylinderElement({
            name: 'fuzz_cyl',
            axis,
            center: center as V3,
            radiusTop: rTop,
            radiusBottom: rBot,
            height,
            segments,
          });
          const box = createBoxElement({
            name: 'fuzz_box',
            from: [-0.25, -0.25, -0.25],
            to: [0.25, 0.25, 0.25],
          });
          proj.elements = [cyl, box];

          const compiled = compileProjectMeshData(proj);
          expect(compiled.positions.every((v) => Number.isFinite(v))).toBe(true);
          expect(compiled.uvs.every((v) => Number.isFinite(v))).toBe(true);
          expect(compiled.normals.every((v) => Number.isFinite(v))).toBe(true);

          // Check cylinder triangles (all triangles belonging to cyl.id) point strictly outward from cyl.center
          const triCount = compiled.triElementIds.length;
          for (let t = 0; t < triCount; t++) {
            if (compiled.triElementIds[t] !== cyl.id) continue;
            const b = t * 9;
            const cx = (compiled.positions[b]! + compiled.positions[b + 3]! + compiled.positions[b + 6]!) / 3 - center[0];
            const cy = (compiled.positions[b + 1]! + compiled.positions[b + 4]! + compiled.positions[b + 7]!) / 3 - center[1];
            const cz = (compiled.positions[b + 2]! + compiled.positions[b + 5]! + compiled.positions[b + 8]!) / 3 - center[2];
            const nx = compiled.normals[b]!, ny = compiled.normals[b + 1]!, nz = compiled.normals[b + 2]!;
            expect(cx * nx + cy * ny + cz * nz).toBeGreaterThan(0);
          }

          const roundTripped = importBbmodel(exportBbmodel(proj));
          expect(roundTripped.elements.length).toBe(2);
          expect(roundTripped.elements[0]!.kind).toBe('cylinder');
          expect(roundTripped.elements[1]!.kind).toBe('box');
        },
      ),
      { seed: SEED, numRuns: 30 },
    );
  });

  it('preserves exact source text and escapes all raw HTML tags/quotes in highlightJsonHtml and highlightWikitextHtml', () => {
    const adversarialArb = fc.oneof(
      fc.string({ maxLength: 80 }),
      fc.array(
        fc.constantFrom(
          '{"k": "v\\u12", "x": 1}\r\n',
          '/* comment ',
          '// line <script>alert(1)</script>\r\n',
          "| Param = [[Link]] '''bold'''\r\n",
          "* Bullet <img src=x onerror='x'>\r\n",
          `'single' & "double" <tag>`,
        ),
        { minLength: 1, maxLength: 5 },
      ).map((parts) => parts.join('')),
    );

    fc.assert(
      fc.property(adversarialArb, (input) => {
        const escaped = escapeHtml(input);
        expect(escaped.includes('<')).toBe(false);
        expect(escaped.includes('>')).toBe(false);
        expect(escaped.includes('"')).toBe(false);
        expect(escaped.includes("'")).toBe(false);

        const jHtml = highlightJsonHtml(input);
        const strippedJ = jHtml
          .replace(/<span class="hl-[a-z]+" style="[^"]*">/g, '')
          .replace(/<\/span>/g, '');
        expect(strippedJ.includes('<')).toBe(false);
        expect(strippedJ.includes('>')).toBe(false);
        expect(unescapeHtmlEntities(jHtml)).toBe(input);

        const wHtml = highlightWikitextHtml(input);
        const strippedW = wHtml
          .replace(/<span class="hl-[a-z]+" style="[^"]*">/g, '')
          .replace(/<\/span>/g, '');
        expect(strippedW.includes('<')).toBe(false);
        expect(strippedW.includes('>')).toBe(false);
        expect(unescapeHtmlEntities(wHtml)).toBe(input);
      }),
      { seed: SEED, numRuns: 100 },
    );
  });

  it('emits valid XML 1.0 with exact UTF-8 byte counts, non-empty wiki filenames, and exact nearest-neighbor PNG upscaling', () => {
    const enc = new TextEncoder();
    fc.assert(
      fc.property(
        fc.string({ maxLength: 40 }),
        fc.string({ maxLength: 100 }),
        (title, wikitext) => {
          const imgName = wikiImageFilename(title);
          expect(imgName.endsWith('.png')).toBe(true);
          expect(imgName.length).toBeGreaterThan(4);

          const slug = wikiPageSlug(title);
          expect(/[<>:"/\\|?*#[\]{}\x00-\x1f\x7f]/.test(slug)).toBe(false);

          const xml = buildMediaWikiImportXml([{ title, wikitext }]);
          expect(/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(xml)).toBe(false);
          const match = /<text bytes="(\d+)" xml:space="preserve">([\s\S]*?)<\/text>/.exec(xml);
          expect(match).not.toBeNull();
          const unescapedBody = match![2]!
            .replace(/&apos;/g, "'")
            .replace(/&quot;/g, '"')
            .replace(/&gt;/g, '>')
            .replace(/&lt;/g, '<')
            .replace(/&amp;/g, '&');
          expect(enc.encode(unescapedBody).length).toBe(Number(match![1]));
        },
      ),
      { seed: SEED, numRuns: 80 },
    );

    // Nearest-neighbor PNG pixel replication check
    fc.assert(
      fc.property(
        fc.tuple(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 })),
        fc.integer({ min: 8, max: 32 }),
        ([r, g, b], targetSize) => {
          const src = new Uint8Array([
            r, g, b, 255,  10, 20, 30, 255,
            40, 50, 60, 255,  70, 80, 90, 0,
          ]);
          const png = new Uint8Array(encodePng({ width: 2, height: 2, data: src, channels: 4, depth: 8 }));
          const upscaled = upscalePixelPngNearest(png, targetSize);
          const decoded = decodePng(upscaled);
          const scale = Math.floor(targetSize / 2);
          expect(decoded.width).toBe(2 * scale);
          expect(decoded.height).toBe(2 * scale);
          const px = decoded.data as Uint8Array;
          // Top-left replicated block must equal exact [r, g, b, 255]
          expect([px[0], px[1], px[2], px[3]]).toEqual([r, g, b, 255]);
        },
      ),
      { seed: SEED, numRuns: 25 },
    );
  });
});
