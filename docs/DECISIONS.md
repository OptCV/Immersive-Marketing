# Decision log

These starting decisions implement the web-first brief. They are design choices, not results of a hardware benchmark. Keep previous entries when a decision changes. Add an ID and mark the old entry superseded.

| ID | Decision | Reason and cost | Reconsider when |
| --- | --- | --- | --- |
| D01 | Build browser views with a local Bun and Hono service. | Designers can work in a familiar browser. Local file storage, media tools and optional network output require a running local process. | A deployment requires a managed desktop shell, or distribution moves online. |
| D02 | Share one pure TypeScript evaluator and one Canvas 2D renderer. | Preview and export use the same scene. Exact capture needs a controlled browser and fonts. | Profiling shows a real rendering bottleneck or a campaign requires 3D. |
| D03 | Keep six creative roles independent of draw order. | Shadows, masks and cues can be reused. The editor must model dependencies explicitly. | A new role has behavior the existing model cannot express. |
| D04 | Keep editable campaign, compiled output and device configuration separate. | A master can be reworked. The small playback package needs no design assets. A live experience needs a separate future variant. | A live scene has verified recovery and resource limits on the target computer. |
| D05 | Compile logical RGB samples offline and map at the venue. | Reuse one approved package across installations. A new edit requires rebuilding its affected tracks. | Viewer-driven scenes require live sampling. |
| D06 | Default to simulation. Use a local DDP bridge for the first physical adapter. | The same service can enforce output limits and keep the controller address out of project data. Direct browser WebSocket output remains an optional experiment. | Measured transport behavior or deployment constraints favor a different adapter. |
| D07 | Keep one repository, one local workspace and one lockfile. | Simple setup for one operator. Revision checks handle stale tabs, without collaborative editing. | Multiple users must coordinate live changes. |
| D08 | Ship an original, silent, 12-second portrait demonstration first. | A visible result exposes timing and layering problems early. Audio and additional display formats need their own proof. | The demonstration succeeds and a customer requests more formats. |
| D09 | 2026-12-19 · M1. Serve the built bundle with a small path-contained handler in `src/server/static.ts`. | Hono 5 no longer ships a Bun static adapter. Our handler serves only regular files under `dist/`, rejects traversal and falls back to `index.html`. Cost: a few lines to maintain. Tested in `tests/integration/server.test.ts`. | A maintained Hono Bun adapter returns or range requests (T08) justify a shared implementation. |
| D10 | 2026-12-19 · M1. Browser tests use `playwright-core` (pinned) driving the installed Microsoft Edge or Google Chrome. | No browser download, works offline on Windows 11, runs under Bun. Cost: the browser version is whatever the machine has; `check` reports SKIPPED when none is installed. | Exact capture (T06) needs a pinned browser binary for byte-stable frames. |
| D11 | 2026-12-19 · M1. Bundle Cormorant Garamond and Jost via `@fontsource` (SIL OFL). | Local, licensed typefaces with no network request; the renderer waits for them (bounded) before relying on metrics. | A client supplies its own licensed typeface. |
| D12 | 2026-12-19 · M1. `bun run dev` hosts Vite in-process and runs the service as a child that a file watcher restarts; the service exits when its launcher disappears (`--parent-pid`). | On Windows an abruptly closed launcher would otherwise orphan a process holding the port, and `bun --watch` can idle after exit. Verified by killing the launcher and re-launching twice. | Bun or Vite gain reliable process-group shutdown on Windows. |
| D13 | 2026-12-19 · M1. Source preview evaluates authored cues (cinematic) and labels it a draft; the wall halo is drawn on its own canvas behind a separate ad canvas. | Clean artwork is untouched by construction, which the browser test checks by hashing the ad canvas with light on and off. Hybrid and ambient need decoded video (T07). | T07 adds ambient sampling; the preview may then offer an estimated hybrid mode. |
| D14 | 2026-12-19 · M1. Source documents are parsed with strict objects and cross-file checks that name file, element and field. | Unknown or script-like fields cannot slip through. Cost: future optional fields require a reader update, recorded in AD_FORMAT reader notes. | A minor format version needs forward-compatible extension fields. |

## New entry template

- ID, date, status and superseded ID if applicable
- Problem observed and relevant user direction
- Decision, alternatives considered and cost
- Affected files, data migration or rollback
- Tests or measurements supporting the change
- Condition for revisiting it

Prefer a short entry for an important change. Routine implementation notes belong in the handoff.
