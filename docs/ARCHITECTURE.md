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

The bracketed path is a placeholder. Replace it in the actual README with a real exported example. Make `check` noninteractive and add fast tests as features land. Keep full-resolution, physical and long-duration checks explicit. A missing optional tool should disable only the affected capability. Log tool versions and actionable remedies. Never silently report a missing capability as verified.

## Documentation for implementers

Check [Bun](https://bun.com/docs), [Hono on Bun](https://hono.dev/docs/getting-started/bun), [Vite](https://vite.dev/guide/), [FFmpeg](https://ffmpeg.org/ffmpeg.html) and [ffprobe](https://ffmpeg.org/ffprobe.html) against installed versions when implementing the relevant task. Record version-sensitive choices in the repository.
