# spritesheet-maker

Sculpts chunky 3D characters in code, poses them with a skinned skeleton in three.js and captures them as layered, outlined 2D isometric spritesheets that a game stacks and tints at runtime.

## Usage

- `pnpm generate [outDir]` — starts a Vite server, renders every part sheet in headless Chromium (Playwright, on the GPU on macOS and in software elsewhere) and writes them plus `manifest.json` to `out/` (or `outDir`).
- `pnpm dev` — opens the scene page in a browser and shows every rendered sheet.
- `pnpm dev` then open `/preview.html` — composites a reseedable grid of 120 random characters from `out/manifest.json` (or `?manifest=<url>`), picking a variant per category, skin and hair tints, and one coordinated outfit of cloth tints from `src/core/compose.ts`, stacked in the manifest draw order.
- `assist verify` — typecheck, lint, knip and tests.

If Playwright's Chromium is missing, run `pnpm exec playwright install chromium`.

## Parts

- Categories and variants are listed in `src/core/catalog.ts`: `body` (skin), `hair` (hair), `top`, `bottom`, `shoes`, `hat` (cloth). `hair` and `hat` are optional.
- Each variant names a procedural `kind` plus params. Kinds are defined in `src/scene/parts/` as signed distance fields: shapes blend into one surface, and clothes are inflated, trimmed copies of the body beneath. `src/scene/sculpt/mesher.ts` turns a field into a mesh, and each piece says which bones it follows. Adding a variant with an existing kind only needs a catalog entry; a new shape needs a new `definePart` definition.
- Seeded randomness (e.g. spike placement) comes from `CaptureConfig.seed`, hashed per part, so output is deterministic.

## Sheets

- Body sheets are `body/<variant>.png`. Every other part is rendered once per body as `<category>/<variant>.<body>.png`, so clothing fits each build.
- When rendering a non-body part, the body is drawn depth-only (`colorWrite: false`) minus the skin that part covers, so body parts in front of clothing (e.g. an arm in front of the torso) cut holes in that layer.
- Everything renders in near-neutral greys with baked shading and crease lines on a transparent background, ready for a multiply tint. Frames are rendered at 4× and averaged down.
- The right half of each sheet repeats every frame as a dark outline, with the ground shadow on body sheets. Draw every layer's outline frame untinted first, then the tinted layers on top, and the whole character gets a single outline.
- One row per direction, in `N`, `NE`, `E`, `SE`, `S`, `SW`, `W`, `NW` order (clockwise from screen-up); one column per animation frame. Every frame is the same size, with the character's feet at the manifest's `anchor` pixel.
- Orthographic camera at 30° elevation and 45° yaw.

## Manifest

- `categories.<id>`: `tintGroup`, `optional` and `variants`, where each variant's `files` maps a body variant id to its sheet.
- `outlineOffset`: add it to a frame index to get that frame's outline.
- `drawOrder.<direction>`: the category stacking order (bottom first). Hair goes under the top when facing the camera and over it when facing away.
