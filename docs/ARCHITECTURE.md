# Architecture and implementation boundaries

## Runtime model

The workstation runs the authoring service and browser. The production export uses the same renderer in a controlled local capture process. Each monitor installation runs a small local playback service and fullscreen browser. The operator copies a validated package to that machine. A disconnected internet cable must have no effect on playback. If a network controller is in use, its local link is still required.

```mermaid
flowchart TD
    A["Studio in browser"] --> B["Editable revision"]
    B --> C["Shared scene evaluator"]
    C --> D["Canvas preview"]
    C --> E["Frame capture"]
    D --> F["Wall simulation"]
    E --> G["FFmpeg and lighting compiler"]
    G --> H["Portable playback package"]
    H --> I["Local browser player"]
    I --> J["Monitor"]
    I --> K["Media time and logical RGB"]
    K --> L["Device mapping"]
    L --> M["Simulator"]
    L --> N["Local WLED adapter"]
```

## Repository layout

Use one root package, TypeScript strict mode, one Bun lockfile, common tooling and no workspace manager. Existing equivalent paths are fine. Introduce directories as they become necessary.

| Suggested path | Responsibility | Boundary |
| --- | --- | --- |
| `src/core/` | Zod contracts, timeline, interpolation, normalized input and scene evaluation | Portable TypeScript. No React, browser, process, transport or disk dependencies. |
| `src/render/` | Canvas drawing, asset loading, text layout and mask handling | Uses evaluated drawing operations. No storage or lighting I/O. |
| `src/lighting/` | Edge sampling math, cue envelopes, mixing, track I/O on byte arrays and mapping | Pure logic shared by browser, builder and service. |
| `src/studio/` | React routes, editor state, selection, inspector, timeline and wall preview | Keep transient controls out of project data. |
| `src/player/` | Local package review, kiosk, media clock, stale-event handling | Should not need the source project or editor. |
| `src/server/` | Hono application, local workspace, job state, validation and range responses | Own filesystem operations and local permissions. |
| `src/build/` | Preflight, frame capture, FFmpeg, ffprobe, publishing and CLI | Local trusted process. No encoder binaries in browser code. |
| `src/devices/` | Session ownership, calibration, pacing, DDP and simulated sinks | Only this boundary can address a controller. |
| `tests/` | Units, fixtures, integration, browser and recovery tests | Temporary workspaces. No real network devices by default. |

Use a reproducible browser automation tool for end-to-end tests and capture if appropriate. Pin versions in the lockfile. Share the drawing functions between Studio, capture and any later live scene player. Preview scale can change the backing resolution, never the normalized layout. Avoid putting per-frame pixel data in React state.

## Suggested interfaces

```ts
type ViewerInput = {
  present: boolean
  x: number
  proximity: number
}

type SceneEvaluator = (
  project: ValidatedProject,
  frame: number,
  viewer?: ViewerInput
) => EvaluatedScene

type LightSink = {
  submit(frame: number, rgb: Uint8Array): void
  stop(): Promise<void>
}
```

Treat these as boundary sketches. Derive the concrete project and output types from validated data. Both x and proximity range from 0 to 1. Default viewer state is absent with x = 0.5 and proximity = 0. A sink accepts the newest mapped frame and never stalls the clock. Imported campaign data cannot choose a renderer executable or a network destination.

## Local service contract

Expose only operations needed by the current milestone. Serve the built web bundle and local API from one origin in production. In development proxy the API through Vite. Default to loopback, choose one documented URL, detect conflicts clearly and serve assets without internet dependencies.

| Operations | Expected behavior |
| --- | --- |
| `GET /api/health` | Service and format versions, capability flags and missing optional tools. No secrets or absolute paths. |
| `GET /api/briefs` | M2: the sample briefs in `examples/briefs/` with their validation result, and the installed templates. Read-only. |
| `GET /api/projects/:id/assets/:file` | M2: serve one working asset (PNG, JPEG or WebP) from the project's `assets/` folder by exact name; nothing else is reachable. |
| `GET /api/reference/:id` | M1 only: the read-only trusted reference source (`aurel`), validated by the server with the shared core loader and returned as raw documents for the browser to validate again. Superseded for user work by the project routes in T04. |
| `GET /api/projects` and `POST /api/projects` | List project summaries or create a new ID from a validated template brief. |
| `GET /api/projects/:id` and `PUT /api/projects/:id` | Load or save with expected revision. Return the new revision or a 409 conflict. Never silently overwrite a newer draft. |
| `POST /api/projects/:id/duplicate` and `POST /api/projects/:id/assets` | Create a separate working copy or stage a validated upload with a server-generated ID. |
| `POST /api/projects/:id/builds` | Snapshot a saved revision, lighting mode and quality preset. Return a job ID. Do not accept raw shell flags. |
| `GET /api/jobs/:id` and `POST /api/jobs/:id/cancel` | Phase, progress, recoverable warnings, failure reason, cancellation and resulting package ID. |
| `GET /api/packages/:id` and `GET /api/packages/:id/files/:file` | Validate manifest and serve only named members, supporting range requests for media. |
| `POST /api/player/activate` | Validate an installed package and switch the local active pointer. Retain the last working selection. |

For hardware mode, use a short-lived local session tied to the current package, player and profile. A same-origin WebSocket can carry playback epoch, frame index and explicit state transitions to the local service. The service reads the validated track and maps it to the authorized device. Drop late or previous-session messages. A second browser tab must not take over active output silently.

Implemented in M2 (`src/server/app.ts`, `src/server/workspace.ts`): `GET/POST /api/projects` (POST takes a `brief`, `fromReference` or `documents` with optional `assetsFrom`), `GET/PUT /api/projects/:id` with `expectedRevision` and 409 `currentRevision`, `POST /api/projects/:id/duplicate` and `POST /api/projects/:id/assets` (raw image body, `x-asset-credit` and `x-file-name` headers, 20 MB). Every non-GET request must carry `x-immersive-client: studio`; a foreign page cannot add it without a CORS preflight, which is never granted. JSON bodies are limited to 2 MB.

Implemented in M3 (`src/server/media-routes.ts`, `src/build/`): `POST /api/projects/:id/builds` and `POST /api/reference/:id/builds` (`{ lighting, quality }`; snapshot of the saved revision; 409 while another job runs), `GET /api/jobs/:id`, `POST /api/jobs/:id/cancel`, `GET /api/projects/:id/builds`, `GET /api/packages/:id` (verification report), `GET /api/packages/:id/files/:file` (the four named members only, single byte ranges), `GET /api/packages/:id/proof/:file` and `POST /api/projects/import-video` (raw body streamed to disk with a 500 MB cap; `x-title`, `x-asset-credit`, `x-file-name`, `x-fit`, `x-canvas`). Project assets are served with byte ranges for video seeking.

### Frame capture (M3)

`src/build/capture.ts` starts a loopback server on an ephemeral port that serves a separate capture page (`src/studio/capture.html` → `src/capture/main.ts`) plus a job API protected by a random per-run token. The page runs the same `loadProject`, `evaluateScene`, `SceneRenderer` and `drawWall` as the Studio. It waits for fonts and preloads every image, renders integer frames at full resolution, and POSTs raw RGBA one frame at a time. The builder writes each frame to FFmpeg's stdin and answers only after the pipe drains, so one frame is in flight. The browser is the installed Edge or Chrome, launched headless through `playwright-core` with GPU off and an sRGB color profile. The capture bundle is rebuilt into `.cache/capture-bundle` only when renderer sources change; their hash is the *renderer version*. The approval sheet is composed by the same page from decoded package frames and the compiled track.

### Build pipeline and cache (M3)

The Studio service runs each build in a short-lived worker process (`src/build/worker.ts`, newline-delimited JSON over stdin and stdout; D31). The `build-ad` CLI is itself a separate process.


`buildPackage` (`src/build/pipeline.ts`): preflight → video → verify (ffprobe frame count, size, rate, zero start, silence) → decode and sample → compile → poster (clean, from the encoded video) → proofs → manifest → verify the staged package → publish by renaming staging into `packages/` and `proofs/`. A failure or cancel removes only its staging folder; a published id is never overwritten. The video cache (`workspace/cache/video/<key>.mp4`) key covers the renderer version, browser version, FFmpeg version, encoder settings, all visual campaign fields (canvas, timing, seed, markers, palette, assets) except id, revision and title, `scene.json`, and the SHA-256 of every file asset. `cues.json` is deliberately excluded, so a cue-only edit reuses the video while a marker edit re-renders it. Encoding: libx264, CRF 18 (final) or 23 (draft), no B-frames, GOP 30, yuv420p, BT.709 limited tags, `+faststart`, bit-exact muxing, no metadata.

### Player service and device boundary (M4)

`bun run play-ad` (`scripts/play-ad.ts` → `src/server/player-server.ts`) is a separate loopback service for the display computer, default `http://127.0.0.1:4320`. It serves the built `player.html` (`src/player/main.ts`), the installed packages and a same-origin WebSocket, and it reuses the Studio's guards (loopback Host and Origin, the write header, no CORS, a CSP in production). WebSocket upgrades also need a loopback Origin.

- **Store** (`src/server/player-store.ts`): `packages/<id>/` (verified copies), `active.json` (active package plus a history of known-good ones, replaced atomically), `profiles/`, `device.json` (selected profile), `staging/`. Startup verifies the active package and falls back through the history.
- **Routes:** `GET /api/player/state`, `POST /api/player/activate` (verify, then switch; 422 keeps the current package), `POST /api/player/profile`, `POST /api/player/inject` (simulation only: delay or failure), `GET /api/player/simulator`, `GET /api/player/packages/:id/files/:file` (the four members, byte ranges).
- **WebSocket `/api/player/ws`:**
  - Client → service: `claim` (optional `takeover`), `frame { epoch, seq, frame, state: playing|paused|stalled }`, `pattern { epoch, seq, pattern: edges|travel, step }`, `settings { brightness }`, `stop`, `resume`. Messages are validated strictly with Zod.
  - Service → client: `hello`, `owner` / `busy` / `owner-changed`, `status` (every 0.5 s while not running, or when status changes), `sim` (newest received LED bytes, at most about 15 per second).
- **Devices** (`src/devices/`): `DeviceHub` (one owning window, epoch gate, track or pattern selection, mapping, stall dimming, blackout on stop or release; a new owner starts a running session), `LatestFrameSender` (one in flight, one waiting, newest wins, stops after five consecutive failures), `SimulatedReceiver`. Only this boundary may address light output; T10 adds the DDP sink here.

### Physical output and viewer (M5)

- **DDP adapter.** `src/devices/ddp.ts` holds the packetizer and parser (D32), strict destination validation and `DdpSink` (`Bun.udpSocket`, unicast). It is the only module allowed to open a UDP socket; the boundary test enforces this.
- **Arming.** `DeviceHub` sends the same capped bytes to the simulator and, when armed, to the physical sink, each through its own newest-frame-only sender.
- **Routes.** `GET/POST /api/player/output` (destination, refused while armed), `POST /api/player/output/arm { confirm: true }` and `POST /api/player/output/disarm`. Arming rules and automatic disarm are in D33.
- **Loopback receiver.** `tests/ddp-receiver.ts` parses and reassembles frames for `bun run test:transport` and the M4 walkthrough.
- **Simulated viewer.** `evaluateScene(project, frame, viewer)` answers a present viewer with the bounded responses in `VIEWER_RESPONSE` (D34). The Studio keeps the viewer in transient state. The capture page and the clean screen never pass one.

### Interaction and 3D (M6)

- **`src/core/interaction.ts`**: the pure behavior reducer (D37). Packets carry `{ session, seq, tMs, state: { present, count, x, y, proximity }, gesture?, control? }`, and `interactionView(state, tMs)` gives mode, variant, yaw, eased position and shimmer. **`interaction-trace.ts`** validates recorded traces (data only).
- **`src/core/variants.ts`**: `applyVariant`, `variantProject` (memoized, validated) and `exportDocuments` (the saved default). **`src/core/interactive.ts`** builds a v2 campaign from a binding, imported models and briefs.
- **`src/studio/simulator.ts`**: the input adapter (focused stage, letters only, pointer, wheel, drag-swipe) with one rAF loop that runs only while a shimmer or departure eases. **`components/SimulatorPanel.tsx`** holds the readout, controls, replay and event list.
- **`src/render3d/three-models.ts`**: the Three.js `ModelSource` (D38), lazily imported by `src/studio/models.ts` and by the capture page. **`src/server/models.ts`**: the GLB intake check (D39); `POST /api/projects/:id/assets` detects GLB by magic bytes.
- **Evaluator additions**: `ViewerInput` gains the optional `y`, `yawDeg`, `near`, `single`, `flare` and `flarePhase`. A v1 project keeps the exact T11 response, while a v2 project uses its rules (backdrop −0.025·u, near dust +0.05·u, and a wall accent of at most peakLedMix·proximity toward the viewer's side, off for groups). The capture page never passes a viewer.

### Live edition and live player (M7)

- **Contract** (`src/core/live.ts`, pure): the envelope schema, `checkLiveManifest`, the runtime document schemas, `liveDocuments` and `checkLiveRuntime` (D41). **Build** (`src/build/live.ts`): `buildLiveEdition` runs `buildPackage`, then assembles and verifies the envelope in staging and publishes it to `workspace/live/`. The build worker takes `edition: 'live'`. **Verify** (`src/build/verify-live.ts`).
- **Studio:** Export offers *Standard film* or *Film + live edition* and lists verified live editions. The routes are `POST /api/projects/:id/builds { edition }`, `GET /api/projects/:id/live` and `GET /api/live/:id`.
- **Player store:** installs either edition by its contents, and `filePath` maps a live edition's film files to `fallback/`. `runtimePath` serves only listed runtime members, through `GET /api/player/packages/:id/runtime/*`. `live-health.json` counts unfinished live starts (`POST /api/player/live/report`, `POST /api/player/live/retry`). `POST /api/player/inject-assets` delays or fails runtime asset requests (operator test).
- **Player page:** `src/player/live.ts` (`LivePlayer`: preflight, monotonic authored clock, reducer, render loop, light commands, operator trace replay, test hooks) and `src/player/live-state.ts` (`liveTransition`, `RenderBudget`). They are driven by `src/player/main.ts`, whose ordinary v1 path is the fallback. The shared glue between the reducer and the evaluator is in `src/core/viewer.ts` (`viewerFromView`, `replayRow`, `isInputStale`), used by the Studio simulator too. Three.js is still imported only by `src/render3d/`, lazily.
- **Device path:** `DeviceHub` gains `setLive`, the `live` v1 command and `tick` (expiry dim); `src/lighting/accent.ts` holds `zoneColumns`, `accentMix` and `applyAccent`, shared with the evaluator's wall preview (D43).

## File safety and failure recovery

- Keep trusted examples read-only. Use a configurable, app-owned local working directory for campaigns, staging, package revisions, profiles and logs. Keep it out of version control and outside the static web root. Avoid absolute source paths in portable files.
- Validate request origin and host, authorize state changes with a local session or equivalent safeguard, and reject foreign WebSocket origins. Keep the API private to the machine. No arbitrary URL fetches, remote fonts, live credentials, permissive cross-origin policy or directory listing.
- Use opaque IDs and canonical path containment. Reject traversal, absolute or drive paths, escaping symlinks or junctions, shell input, scriptable content and executable templates. Use safe filenames on Windows. Verify content type by decoding. Set bounded sizes, dimensions and job concurrency. Document chosen limits.
- Use trusted built-ins for illustrations. Treat imported text as literal content. Prefer raster uploads. Support SVG only through a safe offline rasterization path that rejects active content and external references. Passing arguments directly to FFmpeg avoids shell interpretation. Limit local media inputs to approved formats and protocols.
- Save a complete immutable revision in staging, validate it, then publish its directory and atomically update a pointer on the same volume. Preserve the prior pointer on errors. Recheck the expected base revision at publish time. Ensure a canceled process ends its child jobs. Remove only its own temporary files.
- An invalid manifest or corrupt video blocks activation. Continue the last valid package. If a previously verified light track later fails during playback, disable lighting, show an operator warning and keep healthy video going. Never show debug traces to customers.

## Rendering and publishing

Use one controlled renderer to capture the clean layers by integer frame. Wait for fonts, images and local generators. Stream frames with backpressure to FFmpeg. Remove audio, specify constant fps and a compatible pixel format such as yuv420p. Verify zero-based timestamps, orientation, dimensions, frame count and decoding before computing final lighting. Do not rely on elapsed wall time or canvas screen recording for export.

A build cache may reuse validated media only when all visual inputs match. Include referenced assets, fonts, dimensions, seed, visual marker values, renderer and encoder settings. A cue color edit should reuse video. A shared marker edit must invalidate video and light. Keep preview proofs separate from the playback directory.

## Commands to deliver by milestone

| Available by | Commands |
| --- | --- |
| M1 | `bun run dev`, `bun run demo`, `bun run doctor`, `bun run check`, `bun run build` |
| M2 | `bun run validate-ad ./examples/aurel`, `bun run create-ad ./examples/briefs/blue-hour.json` |
| M3 | `bun run build-ad ./examples/aurel --lighting hybrid` and `bun run inspect-ad <package-directory>` |
| M4 | `bun run play-ad <package-directory> --simulate` using the locally built application |
| M5 | `bun run test:transport` with a local receiver only |
| M7 | `bun run build-ad <source> --edition live`, `bun run inspect-ad <live-edition-directory>`, `bun run play-ad <live-edition-directory> --simulate`, `bun run perf-live <live-edition-directory> --minutes 10` |

The bracketed path is a placeholder. Replace it in the actual README with a real exported example. Make `check` noninteractive and add fast tests as features land. Keep full-resolution, physical and long-duration checks explicit. A missing optional tool should disable only the affected capability. Log tool versions and actionable remedies. Never silently report a missing capability as verified.

## Documentation for implementers

Check [Bun](https://bun.com/docs), [Hono on Bun](https://hono.dev/docs/getting-started/bun), [Vite](https://vite.dev/guide/), [FFmpeg](https://ffmpeg.org/ffmpeg.html) and [ffprobe](https://ffmpeg.org/ffprobe.html) against installed versions when implementing the relevant task. Record version-sensitive choices in the repository.
