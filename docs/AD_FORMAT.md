# Immersive Ad Package · v1 contract

A **source** is editable. A **playback package** contains the approved result. A **device profile** adapts that result to one installation. Keep all three portable within their intended context. The sample JSON files are reference inputs for implementation. They are data, never scripts.

## Editable source

Use the [AUREL campaign](../examples/aurel/campaign.json), [scene](../examples/aurel/scene.json) and [cue definitions](../examples/aurel/cues.json) as the minimum compatible example. A generated demo may have no external artwork. A client project should retain `originals/` with unchanged source files and usage notes, and `assets/` with working copies referenced by relative path.

| Field in campaign.json | Contract |
| --- | --- |
| `format`, `version` | Literal `immersive-source` and semantic format version, starting at `1.0.0`. |
| `id`, `revision`, `title` | Stable lowercase slug, positive integer revision, human display name. A duplicate gets a new ID. Saving edits increments the revision. |
| `template`, `kind` | Template ID and positive integer template version for layered work. Source kind is `layered` or `flattened`. |
| `canvas` | Positive even integer width and height in pixels and `colorSpace` of `srgb`. Default 1080 × 1920. Support a smaller preview. Benchmark 4K separately. |
| `fps`, `frameCount`, `loop` | Positive integer frames per second, positive integer count and boolean. Duration comes from count divided by fps. |
| `seed`, `markers` | Unsigned 32-bit seed and a map of unique marker names to integer frames in the interval [0, frameCount). |
| `scene`, `lighting` | Relative JSON members. Each layered source resolves both files within the current revision. |
| `palette` | Named six-digit sRGB hex colors. A color-slot reference must exist. |
| `assets` | Registry with unique IDs. Each entry selects exactly one allowlisted built-in generator or one project-local file with a supported type. |

For file assets include stable ID, relative path, media type and original credit or source note. Check real bytes and bounds. Imported files must not resolve outside the campaign, even through path aliases. Support PNG with transparency, JPEG and WebP. Optional source-only files may include 3D models, depth maps and original design files. Never execute a generator named by a path. Dispatch built-ins from a fixed local registry.

For `flattened` sources require one primary video asset ID and a crop or contain policy. Permit absence of a layered scene and template. After normalization the decoded output defines the frame count. Provide lighting and proofing. Do not expose imaginary independent product assets.

## Six semantic roles

| Key | Data location | Rendering rule |
| --- | --- | --- |
| `background` | Scene elements | Complete set extending beyond crop |
| `atmosphere` | Scene elements | Seeded haze or dust, may straddle other layers |
| `subject` | Scene elements | Artwork with independent geometry, alpha and anchor |
| `visualEffects` | Scene elements | Independent glints, shadows and trails with explicit subject bindings |
| `branding` | Scene elements | Editable overlays and local text |
| `environmentalLighting` | Cue document | Timed output, no pixels on the visual canvas |

Allow multiple elements or zero elements for visual roles. AUREL exercises all six. Preserve an empty cue track when lighting is disabled. Do not encode a specific LED count into the artwork.

## Scene semantics

The scene lists `elements`. Every element has a unique `id`, `role`, explicit numeric `z`, `kind` and boolean `visible`. Sort by z, then ID in a deterministic ascending order. Evaluate dependencies independently of draw order. Draw the contact shadow below its subject even when the subject appears later in the array.

- **Coordinates.** The top left is [0, 0]. The center is [0.5, 0.5]. Position is the location of the anchor in canvas units. Anchor is measured in local object fractions. Box width and height are fractions of canvas dimensions. AUREL uses a bottom-center anchor at [0.5, 0.71] on the stage. Use position and anchor [0.5, 0.5], box [1, 1], opacity 1, scale 1 and clockwise rotation 0 degrees as defaults. Non-text assets preserve aspect ratio. Allow intentional overscan, warn on accidental clipping.
- **Asset kind.** Resolve `assetId` against the registry. Apply `contain` or `cover`. Implement `stoneStage` with overscan, `perfumeBottle` with `faceted` and `round` silhouettes, and `goldDust` with count and a deterministic back or front plane. Use a seed derived from the project and element ID so toggling one element leaves the others stable.
- **Text kind.** Use `content` as literal text, a local typeface, center alignment by default, `fontSize` as a fraction of canvas height and `colorSlot` from the palette. Warn if a longer title exceeds safe margins. Do not silently clip the offer.
- **Attached effects.** Resolve `subjectId` to a subject. A `shadow` follows the base anchor. A `glint` is masked by the active alpha. A `trail` starts at the product and can leave its outline. For subject inspection, hiding a subject suppresses its dependent effects. When inspecting only effects, compute required transforms and masks offscreen. Never draw the missing subject as a mask substitute.
- **Time.** Default element interval is [0, frameCount). Frame 0 is first. When looping, frame 360 maps to 0 in the sample. Use integer authored keyframes with `at` set to a frame or an object containing `marker` and integer `offset`. Resolve markers before sorting. Reject duplicate resolved times on a property. Hold outside the track and interpolate linearly between adjacent keys unless an explicit easing is provided. Animatable opacity and progress range from 0 to 1.
- **Visibility.** Saved element and role visibility determines production output. Inspection overrides, solo, simulated viewer and software brightness preview stay outside the source. A committed marker edit affects every linked event.

### Reader notes for v1.0.0 (implemented in `src/core/`)

- Every object is parsed strictly. Unknown fields are errors, so a typo or a script-like hook (for example `onload`) is rejected rather than ignored. Compatible additions require a reader update.
- Optional text fields, all backward compatible with the reference scene: `typeface` (`serif` or `sans`; default `serif` when `fontSize` ≥ 0.03, otherwise `sans`), `letterSpacing` in em (default 0.32 for all-caps copy, 0.14 for sans, 0.03 for serif) and `align` (default `center`). Bundled typefaces are Cormorant Garamond and Jost (SIL OFL, served locally).
- Optional element fields `start` and `end` set the active interval [start, end). Animatable track keys are `opacity`, `progress`, `x`, `y`, `scale` and `rotation`; a keyframe may set `easing` to `linear` (default) or `smoothstep` for the segment it starts.
- An `asset` element may carry `subjectId` to attach packaging to a subject. Bindings are checked for existence and cycles before role rules. Effects (`shadow`, `glint`, `trail`) must bind to an artwork element in the `subject` role.
- A `trail` element carries its own `edge`, `peakMarker`, `attackFrames` and `releaseFrames`. Its head reaches the named display edge at the marker frame.
- Cues accept optional `easing` (default `smoothstep`) and `blend` (`mix` default, or `add`). `hold` defaults `fadeInFrames` and `fadeOutFrames` to 0.
- File assets carry `id`, `path`, `mediaType`, `credit` and the decoded `width` and `height` (required since M2, recorded by the service at import) so the pure evaluator can fit artwork without stretching. Paths are relative to the project root (`assets/<file>`). An imported subject's own alpha is its mask for the glint; its box contain-fit and base anchor keep the shadow and baseline. `flattened` sources are rejected by the layered loader until T06.
- The `stoneStage` set centers its plinth and key light under the first subject's saved position, and sizes the plinth from the canvas, never from the product, so replacing the product never moves the stage.

### Workspace projects (M2)

A saved project is `projects/<id>/current.json` (pointer to the published revision), `revisions/<n>/` (immutable `campaign.json`, `scene.json`, `cues.json`), `assets/` (working copies) and `originals/` (unchanged uploads with a credit note and SHA-256). The service owns `id` and `revision` inside `campaign.json`. `bun run validate-ad` accepts a project directory and checks its current revision.

### Briefs and template v1 rules

A brief may add an optional `canvas` (even pixel width and height). Wider than tall selects the landscape layout (product left, copy right, zone layout 32/18/32/18); otherwise the portrait reference layout is used. `fragrance-window` v1 reproduces the AUREL source exactly from the Golden Hour brief. For other briefs: every cue uses `palette.light`; the bloom uses `lightIntensity`; the dawn, sweep and hold intensities are the reference values (0.18, 0.42, 0.16) scaled by `lightIntensity / 0.55`; `baseColor` is the reference `#160B08` scaled channel-wise in linear light by `light / #FFC276`. `glintExit` must be in 151–299 so the glint keys stay ordered.

### Flattened sources (M3)

A flattened project keeps the three members, with `scene.json` = `{ "elements": [] }` (layers are refused: the artwork cannot be separated). `campaign.json` adds `video: { assetId, fit: "contain" | "crop", activeRect: [x, y, w, h], original? }`. The asset is a project-local `video/mp4` whose `width`/`height` equal the canvas. Import validates the input with ffprobe over the local file protocol only (MP4/MOV family; H.264, HEVC, VP9, AV1, MPEG-4 or ProRes; at most 4096 px per side, 120 s and 500 MB), then normalizes it to 1080 × 1920 or 1920 × 1080 at 30 fps CFR, silent, H.264 yuv420p BT.709 limited. `contain` letterboxes and records the picture area in `activeRect` (inset by one pixel); ambient sampling never reads outside it. `crop` fills the canvas. The decoded output defines `frameCount`. The untouched input is kept in `originals/` with a note. Audio is always dropped. Nothing behind the picture is reconstructed.

## Briefs and validation

Both [warm](../examples/briefs/golden-hour.json) and [cool](../examples/briefs/blue-hour.json) briefs instantiate template `fragrance-window` version 1. Bind template ID, title, product shape or supplied replacement, copy, palette, bloom intensity and marker value. Parameterize optional background and logo overrides through validated asset IDs. A new campaign must never require editing source code. Keep generated projects separate from the reference fixtures.

Validate structure with Zod at every import boundary. Derive TypeScript types. Then validate cross-file semantics. Check resource limits, finite numbers, duplicate IDs, unresolved colors or bindings, cycles, marker positions, bounds, alpha expectations, decoded dimensions, timing and file containment. Return a precise error such as “scene.json · reflection · subjectId refers to missing element hero”. Use warnings for issues a designer can intentionally accept. Block invalid or unsafe inputs.

## Interactive source v2 (M6)

Source version **2.0.0** (D36) adds the following. A 1.x source that uses any of it is refused; convert with **Save as interactive copy**, which works on a copy.

- **Model asset**: `{ id, path: "assets/<name>.glb", mediaType: "model/gltf-binary", credit, sha256, bytes, triangles, bounds: { min: [x,y,z], max: [x,y,z] } (meters, Y up, front +Z), fallbackAssetId? }`. It is written by the local importer only (D39). The bytes resolve by path inside the project, never by URL.
- **`model3d` element**: a subject drawn from a model asset. It keeps the subject's stable id, anchor, `position`, `box` (`fit: "contain"`), z, visibility and dependants (shadow, glint, trail). Optional fields are `yaw` (initial orientation, degrees), `yawLimitDeg` (0–45, default 24), `mount` (`base-center`, `+Z`, `+Y`) and a `tracks.yaw` authored turn. The final yaw is the authored yaw plus the viewer yaw, clamped to ±yawLimitDeg. Framing is fixed to the largest silhouette over that range.
- **`campaign.interaction`**: `rules` (`enterNear`, `exitNear`, `swipeCooldownMs`, `raiseCooldownMs`, `flareDurationMs`, `fullYawDeg`, `parallaxWidth`, `dustWidth`, `peakLedMix`, `resetVariantOnLeave`), `subjectId`, `reveal` (element ids shown while near), `defaultVariant` (the explicitly saved variant that exports render) and `variants[]`. Each variant has `{ key, name, tint, assetId, palette?, text?: { elementId: copy }, cueColors?: { cueId: hex }, baseColor? }`.

A v2 source still compiles to an ordinary **v1 package** below: the export renders the saved default variant with no viewer input.

## Compiled playback v1

A published directory contains exactly `manifest.json`, `video.mp4`, `lighting.rgb` and `poster.webp`. A separate proof directory holds the annotated contact sheet and any diagnostics. A player installation must not require campaign sources or FFmpeg for normal playback. Give each export its own package ID even if the same source revision is compiled with different lighting modes.

| Manifest member | Required meaning |
| --- | --- |
| `format`, `version`, `mode` | `immersive-ad`, `1.0.0` and `prerendered` |
| `packageId`, `sourceId`, `sourceRevision`, `builderVersion` | Immutable identity and build provenance |
| `video` | Relative path, codec, width, height, integer fps, frameCount, loop, zero first presentation timestamp and declared color handling |
| `lighting` | Relative path, mode, `rgb8` encoding, frame-major order, four logical edge counts, sample frames equal to video frame count and one sample set per frame |
| `poster` | Path to clean WebP still and source frame number |
| `files` | For each of the three payloads, path, exact length in bytes and SHA-256 digest. Do not hash the manifest into itself. |

Implemented manifest (v1.0.0, `src/core/package.ts`) also records `sourceKind`, `title`, `builtAt`, `video.audio = "none"`, `video.pixelFormat = "yuv420p"`, `video.color` (`bt709` matrix, primaries and transfer, `limited` range), `lighting.encoding/order/traversal`, `lighting.edges` (top, right, bottom, left), `lighting.frames` and `lighting.zonesPerFrame`. `builderVersion` names the app, renderer source hash, capture browser and FFmpeg versions and the quality preset. Unknown fields are rejected. The poster defaults to frame round(255 × frameCount / 360) (255 for AUREL). The approval proof (`approval-sheet.png`, five clean `frame-NNNN.png` stills decoded from the package video, `report.json` with their SHA-256) lives in `workspace/proofs/<package-id>/`, never in the package. Package ids are `<source>-r<revision>-<mode>-<UTC stamp>-<random>`.

Check the declared file set, lengths, hashes, playable media and frame/time correspondence before activation. Integrity checks detect damaged transfers. They do not establish publisher identity. Reject unknown major versions. Accept only understood compatible changes. Preserve the original if migration is needed and test a round trip on a copy. Keep device addresses, host paths, credentials, source-only artwork and executable code out of the export.

The v1 player must reject unsupported modes rather than silently run the wrong experience. Live scenes are a separate edition (below), never a v1 mode.

## Live edition v1 (M7)

An optional second output from the same saved revision (D41), built by **Export → Film + live edition** or `bun run build-ad <source> --edition live`. It is published to `workspace/live/<live-id>/`, beside the ordinary v1 package in `workspace/packages/`. Give old players the v1 package (or the edition's `fallback/` folder), never the outer folder: the unchanged v1 reader refuses it.

```text
live-manifest.json             envelope (never hashed into itself)
runtime/scene.json             { format: "immersive-live-scene", version: 1, campaign, scene, cues }
runtime/behaviors.json         { format: "immersive-live-behaviors", version: 1, interaction | null, input: { staleMs, sensorLoss: "neutral" } }
runtime/lighting/accent.json   { format: "immersive-live-accent", version: 1, maxMix ≤ 0.5, falloff, singleViewerOnly: true, colors: { variant: hex } }
runtime/lighting/<variant>.rgb base light per variant: rgb8, frame-major, same layout and length as the film's track
runtime/assets/<asset-id>.glb|png|jpg|webp   approved models and artwork referenced by the scene
fallback/                      manifest.json, video.mp4, lighting.rgb, poster.webp — a byte copy of the v1 package
```

| `live-manifest.json` member | Meaning |
| --- | --- |
| `format`, `version`, `edition`, `reader` | `immersive-live`, `1.0.0`, `live`, `immersive-live-player/1`. A reader refuses another major. |
| `packageId`, `sourceId`, `sourceRevision`, `title`, `builderVersion`, `builtAt` | Identity and provenance. Live ids are `<source>-r<revision>-live-<UTC stamp>-<random>`. |
| `requiredFeatures` | From the closed list `scene-v2`, `model3d`, `raster-assets`, `interaction`, `lighting-accent`. Anything else is refused, never partially granted. |
| `canvas`, `timebase` | Size and `{ fps, frameCount, loop }`; must equal the scene and the fallback. |
| `defaultVariant`, `variants[]` | The saved default and `{ key, name }` for each variant (`authored` for a plain campaign). |
| `budgets` | `modelBytes`, `triangles`, `textureBytes`, `renderMsP95` (30), `warmupMs` (15000), `minTextureSize` (2048). |
| `runtime`, `lighting` | Fixed runtime paths; lighting mode, rgb8 frame-major, edges, frames, zones and `tracks: { variant: path }`. |
| `fallback` | `{ path: "fallback", packageId, manifestSha256 }`. |
| `files[]` | Every other member: `{ path, type, bytes, sha256 }`. The type fixes where the path may live (scene, behaviors, accent, lighting, model, image, fallback). |

**Reader rules** (`src/build/verify-live.ts`). The root holds exactly `live-manifest.json`, `runtime/` and `fallback/`. Every file on disk must be listed, every listed file must exist, and links are refused. Paths are lowercase, relative, without traversal, and placed by type. Sizes and SHA-256 digests must match. Models pass the D39 intake policy again and stay within the budgets. The runtime documents must load with the Studio validator and reference exactly the listed assets, and the variants, default and accent colours must agree. The fallback must verify as a v1 package of the same source revision, timebase and lighting layout, and the default variant's track must equal `fallback/lighting.rgb`. The default track is the film's own bytes. Other variants are compiled in the same lighting mode; their ambient part is sampled from capture frames before encoding.

## Installation profile

Use [virtual-100](../examples/profiles/virtual-100.json) and [reversed-200](../examples/profiles/reversed-200.json). Both are simulation-only. Implemented in `src/core/profile.ts` (strict: unknown fields such as an address are refused; `transport` is `simulator` until T10; `offsetMs` within ±2000; `gains` 0–4; `physicalZeroSlot` below the LED count). Since M5, `transport` may be `ddp` (a profile for a physical WLED controller); the controller address is never part of a profile but lives in the player's `output.json` ({ host: IPv4 unicast, port }), set by the operator, and output must still be armed explicitly (D33). On a player the profiles live in `<player-root>/profiles/` and the selection in `device.json`, kept apart from the package pointer `active.json` so a damaged package pointer can never change the brightness ceiling in use. The profile is local. Its `version` is a positive integer independent of the campaign version. Validate four positive edge counts, zero-based slot, direction of 1 or −1, finite three-channel gains, cap from 0 to 1 and signed millisecond compensation. Use the [lighting rules](LIGHTING.md) for physical mapping. A real profile adds a trusted operator-configured destination outside the campaign and requires explicit arming.
