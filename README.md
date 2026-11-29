# Modding Toolkit for Spacebox (Epoch 0 - Early Alpha)

An experimental browser-based **Mod & GameSet IDE**, **3D Block Designer & Texture Painter**, and **Ship Blueprint Builder (`.sbs`)** for **Spacebox (`v0.1.5.1`, updating for `v0.1.6`)**.

Unofficial community tool, not affiliated with Spacebox or its developer. Everything runs locally in your browser; no game assets are hosted and no files are ever uploaded.

**Status: Epoch 0 (Early Alpha).** Expect bugs and rough edges as the toolkit evolves toward **Epoch 1 (Spacebox `0.1.6` parity and stability)**. Bug reports and feedback are welcome!

**Open the app: https://olekkut.github.io/spacebox-modding-toolkit/** (Chrome, Edge, or Firefox).
Click **Try Demo Ship (Starter Corvette Mk1)** or open `?demo` to preview an original procedural `.sbs` ship right away, or open any built-in sample Extension from the Start screen.

---

## Workspaces

### 1. Mod IDE (`Mod Pack & Atlas Hub`)
Full browser editor for Spacebox GameSets, Mod Extensions, and Texture Packs:
- **15 specialized editors:** Overview, Player, Blocks, Items, Projectiles, Recipes, Disassembly, Loot, Mobs, Generation (biomes & asteroids), Tutorials, Sounds, Atlases, All Files, and Texture Pack overrides.
- **Built-in procedural sample Extensions:** *ChromaHull* (34 colored composite hull blocks), *AeroShapes* (21 3D slopes/wedges/stairs/catwalks), *Blast Doors* (14 sliding airlocks & hangar gates), and *MechWorks* (26 volumetric 3D industrial blocks), all generated purely from TypeScript code with no external game assets.
- **Multi-document sessions & packaging:** Open multiple mods/GameSets in tabs, validate schemas, rebuild atlases (up to `4096px`), save directly to a local folder, export `.zip` packages, or sync custom blocks live into the Ship Builder.

### 2. 3D Design Studio (`3D Block Modeler & Painter`)
Clean-room volumetric block modeler and 3-layer texture studio:
- **Volumetric modeling:** Boxes, cylinders (6–64 segments), and custom `.obj` meshes; `.bbmodel` / `.obj` / `.png` import and export; dockable/floating tool windows and clickable undo/redo history.
- **1-Face (`All`) & 6-Face Unfolded Cross mapping:** Clean native Spacebox cube export (automatic identical-face PNG deduplication, no redundant `.obj`), plus universal interactive UV editing for boxes, cylinders, and meshes.
- **2D / Split / 3D Pixel Painter:** 11 drawing tools (Brush, Glow, Eraser, Fill, Line, Rect, Circle, Shade, Noise, Eyedropper, Shift), `Active` / `Inactive` / `Emissions` texture layers, HSV color picker, symmetry (`Off` / `H` / `V` / `Quad`), `Lock α`, live 3D surface painting, and resolutions from `16×16` up to `1024×1024`.

### 3. Ship Builder (`.sbs` Converter, Generator & Editor)
- **Minecraft structure import:** Convert `.schem`, `.litematic`, `.schematic`, `.nbt`, and `.mcstructure` files to Spacebox `.sbs` structures with explicit rules, shape rules, and CIELAB color matching.
- **Generate 3D:** Build structures from WorldEdit-style math formulas or presets (gyroid, Schwarz P, orbital ring, torus knot, Menger sponge, Mandelbulb, Dyson shell) with multi-layer material bands.
- **3D editor:** Click-to-remap, per-state filtering, manual Place/Erase with orientation & roll (`R` / `Shift+R`), cross-section crop, hollowing, and direct `.sbs` export.

---

## Command-Line Converter

```bash
npm install
npx tsx scripts/convert.ts model.litematic out.sbs --gameset "<Spacebox>/Mods/GameSets/Default" --crop-min ,1, --report
```

Pick the GameSet folder itself (for example `Mods/GameSets/Default`), not the game's root folder.

Options: `--profile ship|asteroid|file.json`, `--crop-min x,y,z`, `--crop-max x,y,z`, `--hollow [thickness]`, `--no-hollow`, `--flip-z`, `--name`, `--author`, `--description`, `--report`.

---

## Development

```bash
npm install
npm run dev       # local dev server
npm run typecheck # TypeScript type check (tsc --noEmit)
npm test          # unit & component test suite (local-file tests skip automatically when env vars are unset)
npm run build     # production static build in dist/ (emits nucleation.wasm alongside the page)
```

Optional environment variables for local-file integration tests (see `tests/local-paths.ts`):
- `SPACEBOX_GAMESET`: path to a local Spacebox `Mods/GameSets/Default` folder
- `SPACEBOX_STRUCTURES`: path to a local Spacebox `Structures` folder
- `SMT_TEST_LITEMATIC` / `SMT_TEST_SCHEM`: optional local Minecraft schematics for converter tests
- `SPACEBOX_MECHWORKS`: optional exported MechWorks extension folder

```text
src/core/     Pure TypeScript schemas, parsers, converters, 3D geometry & pixel engine (zero DOM / Three.js imports)
src/viewer/   Three.js instanced ship & blueprint viewport
src/ui/       Application shell, Mod IDE panels, 3D Design Studio UI, previews, dock manager & ribbon
src/node/     Node-only filesystem helpers for CLI & tests
data/         Minecraft block metadata generated from Nucleation's block database (MIT)
public/demo/  Original procedural demo ship (starter_corvette.sbs, generated by scripts/generate-demo-ship.ts)
```

No Spacebox textures, models, sounds, or other game files are included in this repository. The built-in fallback block list in `src/core/fallback.ts` holds only default block IDs, categories, sizes, and approximate colors so `.sbs` files can be previewed before you select your own GameSet folder.

---

## Licensing, Trademarks & Third-Party Notices

### Code License (`AGPL-3.0-only`)
Copyright © 2026 olekkut.

The source code of **Modding Toolkit for Spacebox** is licensed exclusively under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)** (see [LICENSE](LICENSE)).
If you modify this software and make it available over a network (including hosting a modified web deployment), you must make the corresponding source code of your modified version available under `AGPL-3.0-only`.

See [CONTRIBUTING.md](CONTRIBUTING.md) regarding bug reports, feature suggestions, and the repository's copyright/CLA policy for external pull requests.

### Branding & Trademarks
The name **"Modding Toolkit for Spacebox"**, associated logos, and visual branding are reserved by the author and are **not** granted under the `AGPL-3.0-only` code license. Forks must use a distinct name and branding so as not to imply official affiliation or endorsement.

Spacebox is the property of its respective developer; this project is an independent, unofficial community tool.

### Third-Party Runtime Dependencies (MIT)
This project bundles the following open-source libraries, each licensed under the **MIT License**:
- **[Three.js](https://threejs.org/)**: 3D WebGL rendering engine (MIT)
- **[fflate](https://github.com/101arrowz/fflate)**: GZIP / ZIP compression and decompression (MIT)
- **[fast-png](https://github.com/image-js/fast-png)**: PNG encoding and decoding (MIT)
- **[Nucleation](https://github.com/Schem-at/Nucleation)**: Minecraft schematic parser (WebAssembly) and block metadata in `data/` (MIT)
- **[FastNoiseLite](https://github.com/Auburn/FastNoiseLite)**: TypeScript noise ports used in procedural world generation previews (MIT)
