# Current project state

This is the single working handoff. Edit it as work progresses. Keep the task IDs aligned with [the roadmap](docs/ROADMAP.md). Preserve any outstanding failures and the most recent passing evidence.

## Resume here

- **Stage** · M2, a designer can create a second campaign. M1 is complete (T01–T03 verified 2026-12-19).
- **Active task** · None.
- **Next action** · T04. Add the loopback project workspace: an app-owned directory outside `examples/` and `dist/` (e.g. `workspace/`, already in `.gitignore`), `GET/POST /api/projects`, `GET/PUT /api/projects/:id` with expected-revision 409 conflicts, and staged-then-atomic revision writes. Start in `src/server/` with an integration test in `tests/integration/` that saves, restarts the app and reopens a project whose path contains spaces.
- **Current evidence** · `bun run check` passes: two strict type checks, 76 headless tests, production build and 50 browser checks in installed Edge (`tests/e2e/walkthrough.ts`). A clean copy installed with `bun install --frozen-lockfile` into a path with spaces also passes `bun run check`.
- **Last working launch** · `bun run demo` → `http://127.0.0.1:4317/` (production bundle and API, one loopback origin). Development: `bun run dev` → UI `http://127.0.0.1:5173/`, API `http://127.0.0.1:4317/api/health`. Windows 11 Home 10.0.26300, Bun 1.4.0, Node 24.19.0 (not required), Microsoft Edge (installed), FFmpeg/ffprobe absent.
- **Open blockers** · None. FFmpeg and ffprobe are needed from T06; physical hardware is outside the software milestones.
- **Output mode** · Simulation. No device profile, controller address or network output exists. Any physical verification needs separate evidence.

## Task register

Use `queued`, `active`, `blocked`, `verified` or `deferred`. Mark verified only when its acceptance checks pass. For each verified row point to a repeatable command, test name, proof or dated evidence below. Update the active task and next action above at the same time.

| ID | Deliverable | State | Evidence or blocker |
| --- | --- | --- | --- |
| T01 | Browser and local service | verified | `tests/integration/server.test.ts`; browser health chip in walkthrough step 1; dev/demo launch, abrupt-stop and restart cycles (evidence log 2026-12-19) |
| T02 | Validated six-role scene and deterministic evaluation | verified | `tests/unit/validate.test.ts`, `evaluate.test.ts`, `lighting.test.ts`, `time.test.ts`, `boundaries.test.ts` via `bun run test` |
| T03 | AUREL browser preview and simulated halo | verified | `bun run test:e2e` (50 checks, `tests/e2e/walkthrough.ts`); screenshots `proofs/m1/01…14` reviewed |
| T04 | Local editing, saving, duplication and recovery | queued | — |
| T05 | Two campaign variants from one template | queued | Depends on T04. The `round` bottle silhouette already renders (`src/render/bottle.ts`) but has not been reviewed visually. |
| T06 | Rendered ad and flattened-video import | queued | Needs FFmpeg and ffprobe on PATH (`bun run doctor` reports them missing). |
| T07 | Lighting compiler, package and proofs | queued | Cinematic track compiler and byte layout exist and are tested; ambient and hybrid modes are not started. |
| T08 | Offline browser player and media clock | queued | — |
| T09 | Profiles, calibration and simulated transport | queued | — |
| T10 | Local WLED adapter and loopback tests | queued | — |
| T11 | Simulated viewer and software release checks | queued | `ViewerInput` is accepted by the evaluator but has no effect yet. |
| F01 | On-site hardware and business-day pilot | deferred | Requires a configured installation and authorization |

## Last session

- **Date, task and environment** · 2026-12-19. M1: T01, T02 and T03, from an empty kit (no manifest, not a Git repository). Windows 11, PowerShell 7 and Git Bash, Bun 1.4.0, Microsoft Edge.
- **Files changed** · New: `package.json`, `bun.lock`, `tsconfig.json`, `tsconfig.core.json`, `vite.config.ts`, `.gitignore`, `scripts/` (dev, demo, doctor, check, e2e, lib), `src/core/`, `src/lighting/`, `src/render/`, `src/server/`, `src/studio/`, `tests/`. Updated: `README.md` (intro and working commands), `docs/AD_FORMAT.md` (v1.0.0 reader notes), `docs/ARCHITECTURE.md` (`GET /api/reference/:id`), `docs/DECISIONS.md` (D09–D14), this file. `examples/` is untouched.
- **Pinned dependencies** · react/react-dom 19.3.1, hono 5.0.3, zod 4.6.7, vite 8.4.4, @vitejs/plugin-react 6.3.1, typescript 7.1.2, playwright-core 1.66.1, @fontsource/cormorant-garamond and @fontsource/jost 5.3.1, @types/bun 1.5.0.
- **Commands and results** · `bun run doctor`: ready, ffmpeg/ffprobe reported as optional. `bun run check`: passed (type checks, 76 tests / 734 assertions, build, 50/50 browser checks, clean service restart). Clean copy: `bun install --frozen-lockfile` then `bun run check`: passed. Type checking was confirmed real by injecting a deliberate error and a `document` reference into `src/core`; both were rejected, then removed.
- **Visible result and proof locations** · `proofs/m1/` is regenerated by `bun run test:e2e` and is git-ignored. Reviewed by eye: 01 launch, 02 subject hidden at 120 (complete stage, no hole), 05/06 light on and off at 180, 07 marker at 195, 08 hero hold at 255, 09 zone overlay, 10 clean screen, 11 1920 × 1080, 12 narrow drawer, 14 at 125% zoom. Full-resolution frames 0, 120, 180 and 255 were inspected during the session.
- **Remaining failures, skipped checks and constraints** · No failing checks. Not automated: interactive Ctrl+C in a real PowerShell window. Abrupt termination of the launcher was verified, and Windows delivers Ctrl+C to every process in the console. Preview performance was not profiled; playback advanced 36 frames in 1.2 s in the test, which is consistent with 30 fps. Visual quality has only been judged by the agent from screenshots; no human design review yet. The low perimeter hold (frames 210–299) reads fairly bright on the simulated wall; tune it with a person watching. The simulated halo shows spatial intent and timing only.
- **Decisions added or revised** · D09 static handler (Hono 5 has no Bun adapter), D10 playwright-core with the installed Edge/Chrome, D11 locally bundled OFL fonts, D12 dev launcher with parent watchdog, D13 cinematic draft preview on a separate wall canvas, D14 strict parsing.
- **Next file, change and test** · `src/server/workspace.ts` (new) for the project store with staged writes, plus `tests/integration/projects.test.ts` covering create, save, 409 stale revision, interrupted write and a path with spaces.

## Evidence log

- 2026-12-19 · T01 · Procedure run with a throwaway scratch script (not kept in the repo; repeat by hand): started `bun scripts/dev.ts`, saw UI 200 at :5173, `/api/health` 200 directly and through the Vite proxy, terminated the launcher abruptly, and both ports were down 2.5 s later. Repeated twice. `bun run demo`: health ready, `/` and `/?frame=180` served with the CSP header, port released after stop. Host `evil.example` and Origin `https://evil.example` → 403 (`tests/integration/server.test.ts`).
- 2026-12-19 · T02 · `bun run test`: all three AUREL documents validate with 0 warnings. Rejections name file · element · field: bad role, duplicate element, unknown asset, cyclic and self binding, missing marker (keyframe, trail, cue), invalid times (400, 12.5, marker 360), duplicate resolved key at 300, escaping, drive and URL paths, major version 2, non-allowlisted generator, unknown `onload` field. Frame 120 is identical whether evaluated directly, reached by stepping or by seeking backward. A different seed changes only `goldDust` and `stoneStage` ops. Numeric table: 0/4/6/11.99/12 s → 0/120/180/359/0; ±100 ms → 183/177; −100 ms → 357 looping, 0 clamped; 100 loops + 4 s → 120; byte offsets 54,000 / 54,054 / 107,999; track length 108,000.
- 2026-12-19 · T03 · `bun run test:e2e`, 50/50 in Edge at 1366 × 768, 1920 × 1080, 700 × 900 and 1093 × 614. At 180 the trail reaches the right border (edge pixel luma > 120). With light on and off the ad canvas hash is identical (pixel-identical), while the right wall goes from about 167 to 53 mean brightness. With the subject hidden, the hash equals the solo of background, atmosphere and branding. With `glintExit` = 195 the wall and trail reach the reference peak values at 195, not 180, and reset restores the original hash. Stepping wraps 359 → 0. Branding hidden at 255 leaves the product region byte-identical. Keyboard (Space, arrows, Home, Escape) and focus behave as specified. No `getUserMedia` or WebSocket calls and no off-origin requests. Recovery from an unreachable service works through both Retry buttons. Reduced motion opens paused.
