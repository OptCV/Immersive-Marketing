# Current project state

This is the single working handoff. Edit it as work progresses. Keep the task IDs aligned with [the roadmap](docs/ROADMAP.md). Preserve any outstanding failures and the most recent passing evidence.

## Resume here

- **Stage** · **M7 in progress (started 2026-12-20 on the user's request).** M6 complete (T12–T15 verified). M1–M5 remain verified. Post-M5 directions from `PostM5/` are merged into the [roadmap](docs/ROADMAP.md), [acceptance checks](docs/TESTING.md) and `AGENTS.md`. The kit's IDs T12–T22 and F02 were free and are used unchanged.
- **Active task** · T16 `active`: live-package contract beside an unchanged v1 fallback.
- **Next action** · When asked to start M7, begin with T16: a versioned live-package envelope beside an unchanged v1 fallback. Use `PostM5/guides/NEXT_PROMPTS.md` (M7) and `PLAYBACK_VISION.md`. First read `src/build/pipeline.ts` (`exportDocuments`), `src/core/variants.ts`, `src/render3d/three-models.ts` and `src/server/player-store.ts`.
- **Current evidence** · Two consecutive `bun run check` runs passed with the final code: two strict type checks; 204 tests across 20 files (unit, integration, media, player, transport, models, compatibility); production build; 161 browser checks (M1 50, M2 31, M5 10, M3 13, M4 24, M6 32, plus restart). A clean copy of the Git-visible files (189, path with spaces), installed with `bun install --frozen-lockfile` (43 packages), also passed the full check.
- **Last working launch** ·
  - Studio: `bun run demo` → `http://127.0.0.1:4317/`. **Simulate viewer** above the display; **Projects → New interactive campaign** with `PostM5/examples/interaction.json` + `PostM5/models/aurel-gold.glb` + `aurel-blue.glb`.
  - Player: `bun run play-ad <package-folder> --simulate` → `http://127.0.0.1:4320/player.html`.
  - Environment: Windows 11, Bun 1.4.0, Edge 159, FFmpeg 9.1, three.js 0.187.0.
- **Open blockers** · None for software. F01 (and the future F02) needs authorization and hardware.
- **Output mode** · Simulation by default. DDP output is unarmed at every start (D33). No camera or microphone code exists (boundary test).
- **Repository** · Branch `milestone-6`. Commits: "Initial commit", "Milestone-2", "Milestone-4", "Milestone-5", "Milestone-6" (made by the user). M7 work is uncommitted. `PostM5/` (the user's kit) is untracked and unmodified. New tracked fixture `tests/fixtures/v1-package-m5/` (48 KB, `-text` in `.gitattributes`). `workspace/`, `proofs/`, `dist/`, `.cache/` and `node_modules/` are git-ignored.

## Task register

| ID | Deliverable | State | Evidence or blocker |
| --- | --- | --- | --- |
| T01 | Browser and local service | verified | `tests/integration/server.test.ts`; walkthrough step 1 |
| T02 | Validated six-role scene and deterministic evaluation | verified | `tests/unit/{validate,evaluate,lighting,time,boundaries}.test.ts` |
| T03 | AUREL browser preview and simulated halo | verified | M1 walkthrough 50/50 |
| T04 | Local editing, saving, duplication and recovery | verified | `projects.test.ts`; M2 walkthrough |
| T05 | Two campaign variants from one template | verified | `template.test.ts`; M2 walkthrough |
| T06 | Rendered ad and flattened-video import | verified | `media.test.ts`; M3 walkthrough |
| T07 | Lighting compiler, package and proofs | verified | `media.test.ts`, `m3.test.ts`; full reference export in three modes |
| T08 | Offline browser player and media clock | verified | `tests/integration/player.test.ts`; M4 walkthrough T08 sections |
| T09 | Profiles, calibration and simulated transport | verified | `tests/unit/m4.test.ts`; `player.test.ts`; M4 walkthrough T09 section |
| T10 | Local WLED adapter and loopback tests | verified (loopback only) | `tests/integration/transport.test.ts`; M4 walkthrough T10 section; `docs/CALIBRATION.md`. Physical delivery is F01. |
| T11 | Simulated viewer and software release checks | verified | `tests/unit/viewer.test.ts`; M5 walkthrough 10/10 (now driven through the M6 simulator panel); `docs/RELEASE_READINESS.md` |
| T12 | Reconcile and preserve the M5 baseline | verified | Baseline `bun run check` before any edit: 157 tests, 129 browser checks, passed. The kit checker passes 18/18. M5 v1 package fixture `tests/fixtures/v1-package-m5` + `tests/integration/compat.test.ts`. Docs merged (ROADMAP, TESTING, AGENTS). |
| T13 | Standard input and behavior on the 2D scene | verified | `tests/unit/interaction.test.ts` (13 tests; all 18 kit records equal `expected-replay.json`); M6 walkthrough T13 section (11 checks on the 2D reference at frame 120); `proofs/m6/01` |
| T14 | GLB as a subject representation | verified | `tests/unit/models.test.ts` (17), `tests/integration/models.test.ts` (2), `tests/unit/interactive.test.ts` (12); M6 walkthrough 3D sections; `proofs/m6/02–05, 08, 09` reviewed |
| T15 | Deliver and validate a reusable campaign | verified | M6 walkthrough: trace on real 3D, Blue default saved, Gold copy unchanged, v1 export played by the unchanged player, isolation; two separate full 3D captures byte-identical; `proofs/m6/06–07` |
| T16 | Live package contract | active | Started 2026-12-20 on the user's request. |
| T17 | Live player and recovery | not started | Requires T16. |
| T18 | Physical lighting and timing (simulated) | not started | Requires T17. |
| T19–T20 | M8 one camera | not started | Requires M7. |
| F01 | On-site hardware and business-day pilot | deferred | Requires a configured installation and authorization |
| F02 | Responsive-installation pilot | deferred | Requires M7, M8, authorized equipment and consenting participants |
| T21–T22 | Optional M9 spatial study | not started | Only on request. |

## Last session

- **Date, task and environment** · 2026-12-20. M6: T12–T15. Windows 11, Bun 1.4.0, Edge 159.0.4402.72 (headless for tests and capture), FFmpeg 9.1, three.js 0.187.0 (new, pinned).
- **Reconciliation at start** ·
  - The tree was clean after the user's "Milestone-5" commit, on branch `milestone-5`; only `PostM5/` was new.
  - Baseline check passed (157 tests, 129 browser checks); the kit checker passed 18/18.
  - T11 already had a centred-viewer identity, x/proximity sliders, backdrop and dust parallax, a masked glint and an exact reset. It had no mouse or keyboard input, no y, count or gestures, no replay, no variants and no 3D. T13–T15 added these and kept T11's v1 behavior byte-for-byte.
- **What now works** ·
  - **Behavior reducer (T13, D37).** `src/core/interaction.ts` is pure, with explicit times. It covers hysteresis, group-first rules, near → near gestures, shared and separate cooldowns, the shimmer, leave easing and hard reset. It rejects stale, duplicate and invalid input and bounds the event list. Traces are validated as data (`interaction-trace.ts`).
  - **Simulator (T13).** **Simulate viewer** focuses the stage. Pointer, wheel and drag-swipe act over the screen; letter keys act only while the stage has focus, never in text fields, after focus loss or with modifiers, and repeats are ignored for discrete commands. The panel has buttons, a readout, an event list and trace replay (Step / Run all / Back to live). Transport keys are unchanged.
  - **Source v2 (D36).** `model3d` subjects, model assets, yaw tracks and interaction variants. 1.x files using them are refused; "Save as interactive copy" converts on a copy.
  - **GLB import (T14, D39).** The local service checks every GLB before it is stored: structure, ranges, URIs, extensions, budgets and features. It keeps the original and registers it by SHA-256 with measured bounds.
  - **3D pass (T14, D38).** Three.js renders the product transparently in the subject slot, lazy-loaded, shared by preview and capture, with fixed envelope framing, base-centre pivot, a clamped yaw, and mask and shadow following the silhouette. The still fallback is used without WebGL (D40).
  - **Interactive campaign (T15).** **Projects → New interactive campaign** imports both GLBs through the importer, renders the stills and builds Gold and Blue from the briefs plus the kit binding, saving revision 2. The Inspector shows model facts, replace, turn range, authored turn and reset, plus the variant list with **Make default**. Exports render the saved default only (`exportDocuments`) into an ordinary v1 package.
- **Bugs found and fixed** ·
  - `pruneUnusedAssets` would have dropped variant models and still fallbacks on any product edit; it now keeps them (unit test).
  - A swipe on a one-product project was "accepted" and counted as a swap; it is now rejected ("only one product").
  - The simulator panel's replay table overflowed the Inspector; it is now contained with scrolling.
  - The M5 walkthrough assumed Reset also switched the viewer off; it now checks the toggle state.
- **Files changed (M6)** ·
  - New: `src/core/{interaction,interaction-trace,variants,interactive}.ts`, `src/render3d/three-models.ts`, `src/server/models.ts`, `src/studio/{simulator,models}.ts`, `src/studio/components/{SimulatorPanel,ModelInspector}.tsx`, `tests/unit/{interaction,models,interactive}.test.ts`, `tests/integration/{models,compat}.test.ts`, `tests/e2e/m6.ts`, `tests/interactive-fixture.ts`, `tests/fixtures/v1-package-m5/*`, `.gitattributes`.
  - Updated: `src/core/{schema,validate,evaluate,edits}.ts`, `src/render/{renderer,effects}.ts`, `src/build/pipeline.ts`, `src/capture/main.ts`, `src/server/{app,workspace}.ts`, `src/studio/{api,store,styles.css}`, `src/studio/components/{Stage,Toolbar,Inspector,ProjectsDialog}.tsx`, `scripts/e2e.ts`, `tests/e2e/{run,m5}.ts`, `tests/unit/{boundaries,validate}.test.ts`, `vite.config.ts`, `package.json` + `bun.lock` (three, @types/three).
  - Docs: `AGENTS.md`, `README.md`, `docs/{ROADMAP,TESTING,DECISIONS (D36–D40),AD_FORMAT,ARCHITECTURE,DESIGNER_GUIDE,OPERATOR_GUIDE}.md`. `examples/` and `PostM5/` are unchanged.
- **Measured (this workstation, Edge 159, 1366 × 768)** ·
  - Interactive campaign creation (2 GLB imports + 2 stills + save): 381–459 ms.
  - Reopen to first 3D frame: 154 ms.
  - Preview render: 7–8 ms with a new 3D pose (245 × 436 preview), 0.3–0.4 ms with a cached pose.
  - JS heap with both variants loaded: 28.9–35.4 MiB.
  - Full 3D export (360 frames 1080 × 1920, capture + encode + lighting + proof): 78–86 s, close to the 2D reference's ~80 s.
  - Not measured: GPU memory, a 10-minute frame-time percentile run, or any target display PC (those are M7 measurements).
- **Remaining failures, skipped checks and constraints** ·
  - No failing checks in the final three full runs (2 in the repository, 1 clean copy). One earlier full run failed **once** on an M2 check ("a cue intensity edit … leaves the ad pixels unchanged": the wall brightened as expected, but the 2D ad hash differed). It did not reproduce in 2 standalone M2 runs or 3 later full runs, and no M6 code runs in that 2D path. It is recorded as an unexplained intermittent: if it recurs, compare the ad hash before and after the cue edit within the same canvas instance.
  - The Khronos glTF validator is not bundled. Intake uses this project's own structural policy (D39); running the validator stays a production step.
  - Byte-identical 3D capture is proven on this machine and Edge build only. No claim is made across GPUs or browsers.
  - Interaction values (the kit's reference rules) and the 3D studio light rig are the implementer's judgement; no designer has reviewed them yet.
  - Transparent glass, animation clips, compression and textures beyond the bundled models' use are deferred by policy. The kit models have no textures, so texture paths are covered only by the intake tests.
  - Still fallbacks are generated only where WebGL works at import.
  - Everything physical (F01) and all camera work (M8) remain unverified, as before.
- **Next file, change and test** · Only on request: M7 T16. Add a live-package builder beside `src/build/pipeline.ts` that emits `live-manifest.json` + `runtime/` + an unchanged `fallback/` v1 directory. Test it with `tests/integration/compat.test.ts`-style checks: the v1 fallback must verify alone.

## Evidence log

- 2026-12-20 · T12 · Before any M6 edit: `bun run check` passed (157 tests across 15 files, 129 browser checks). `bun PostM5/examples/check-reference.mjs` → "PASS 18 reference states" and both GLB checksums verified. The `bun run build-ad ./tests/fixtures/mini --quality draft` package (M5 code) was stored as `tests/fixtures/v1-package-m5`; `inspect-ad` → "Valid package."
- 2026-12-20 · T13 · `bun test ./tests/unit/interaction.test.ts` → 13 pass. The real reducer's 18 states equal `expected-replay.json` exactly. Also covered: stale session / duplicate / out-of-order / non-advancing / NaN / negative-count rejection; hysteresis without flapping; no gesture during entry; one swipe = one change across 30 repeated frames; cooldown from the last accepted swipe; group suppression and centring; bounded events; new owner neutral; 400 ms leave ease; immediate reset; non-zero default; single-product rejection.
- 2026-12-20 · T13 · M6 walkthrough on the 2D reference at frame 120:
  - focus moves to the stage; the centred visitor is byte-identical;
  - pointer → yaw −14.4 with the frame still 120; D D → −10.8; the wheel enters near and reveals the CTA (`proofs/m6/01`);
  - the drag is one swipe, rejected with one product; H → shimmer;
  - typing in the frame field and keys after blur are ignored; ArrowRight still steps to 121;
  - R gives the exact baseline hash; turning the simulator off restores the frame.
- 2026-12-20 · T14 · `models.test.ts` 17 pass. Both kit GLBs: bytes, triangles, primitives, vertices and bounds equal the inventory (±0.1 mm), with no warnings. Refused: PNG header, container v1, truncated, >10 MiB, external buffer/image URI, required Draco, transmission extension, BLEND, animation, skins, `javascript:` extras, an accessor past its view, a node cycle, the triangle budget. `integration/models.test.ts` 2 pass: HTTP import with SHA-256, original kept byte-exact, name-only note, served as `model/gltf-binary`; refusals leave no file and a missing write header gives 403.
- 2026-12-20 · T14/T15 · `interactive.test.ts` 12 pass:
  - the kit binding becomes a valid v2 campaign with no kit paths;
  - base at [540, 1363.2]; rect constant over frames 0–359 (no pumping); authored yaw −6 / 0 / +6 / ≈−6 at the seam;
  - direct seek equals sequential; viewer yaw adds and clamps to 24°; the envelope covers every angle; the shadow footprint changes with yaw;
  - hiding the hero removes shadow, glint and trail;
  - Blue swaps model, palette, headline, CTA and cues together, with a wider footprint; the wall accent is directional and off for groups; exports use only the saved default; the Gold source is unchanged;
  - v1 files with v2 features are refused; pruning keeps variant models and stills.
- 2026-12-20 · T15 · M6 walkthrough, 3D part (real Studio flow, kit files copied to a temporary folder and deleted before reload):
  - the project reloads with the real Gold 3D at frame 120 (`proofs/m6/02`); models are registered with SHA-256 and stills;
  - trace replay: 800 ms near/Gold/−9 (`03`), 1,390 ms Blue once (`04`), 2,500 ms group centred Blue (`05`), 4,900 ms Gold with 3 swaps; all 18 Studio rows equal the expected file; the reset row restores the exact neutral hash;
  - six rapid swipes → one change and the drawn variant matches; leaving restores the exact Gold preview;
  - Make default (unsaved) → Ctrl+S → reload shows Blue (`06`); the duplicated Gold copy stays Gold;
  - export (78.1 s), then a simulated Blue→Gold selection, then export again → "video reused" (isolation); the package has exactly 4 members, v1.0.0, 360 frames, 108,000 lighting bytes;
  - moved to another folder, the unchanged v1 player plays it (`07`, currentTime 1.55 s);
  - a truncated GLB is refused with "…truncated…", the revision is unchanged and the state is Saved (`08`); `?webgl=off` draws `hero:still` with the notice (`09`); no page errors.
- 2026-12-20 · T15 · CLI export of the interactive project (Gold default): `build-ad` 79.2 s; `inspect-ad` valid; ffprobe 1080 × 1920, yuv420p, BT.709, 30/1, 360 frames. The cache was cleared and the capture repeated (85.9 s): the video SHA-256 `dc7a956764a021cc…` is identical and `lighting.rgb` is identical. The approval sheet shows the real 3D bottle at 0/120/180/255/359 with the trail peak at 180.
- 2026-12-20 · T12 · `tests/integration/compat.test.ts` 2 pass: the M5-built v1 fixture verifies with the current reader and installs and activates in the current player from a moved copy.
- 2026-12-20 · M6 final · Full check 1 (before the last fixes): 204 tests, 160/161 browser checks; failures were one TS strictness error in the new `models.test.ts` (fixed) and the intermittent M2 check above. Full checks 2 and 3 (final code): 204 pass, 161/161 browser checks, "check passed". Clean copy: 43 packages, 204 pass, 161/161, "check passed".
- 2026-12-20 · T10 · `bun run test:transport` → 7 pass. Cases:
  - Header `[0x41, seq, 0x0B, 1, offset BE, length BE]`.
  - A 3000-byte frame splits as 1440 / 1440 / 120 bytes at offsets 0, 1440 and 2880, PUSH on the last packet only, sequence wrapping 14 → 15 → 1.
  - Destination validation refuses names, broadcast, multicast, `0.0.0.0` and bad ports.
  - Through the player service: unarmed start sends nothing. Arm gates are checked: no confirmation → 400; simulator profile, no destination or no owner → 409; missing write header → 403. Armed frames equal `mapFrame` (LED 0 = 63,63,63, max 63). Stop sends a blackout. A takeover disarms with a blackout and no further sends. A 700 ms expiry disarms. Closing the window disarms.
  - M4 walkthrough T10 section (real `play-ad` with `--ddp-host 127.0.0.1`): unarmed at start; refused without confirmation; ARMED; capped 300-byte frames received; Disarm blacks out, then silence.
- 2026-12-20 · T11 · `tests/unit/viewer.test.ts` → 6 pass at frame 120:
  - Absent and centred viewers equal the baseline.
  - The backdrop moves against the viewer within the overscan.
  - Front dust moves about 3.3× further than back dust.
  - The glint shifts and stays masked.
  - Hero, base shadow, wordmark, headline and CTA are unchanged.
  - Near light is bounded.
  - Reset is exact, and source and compiled bytes are unchanged.
  - The capture page never passes a viewer.
- 2026-12-20 · T11 · M5 browser walkthrough 10/10:
  - The centred viewer is byte-identical.
  - The backdrop moves; the wordmark centroid stays at 123.2 for x = 0 and 1.
  - Plinth sum within 0.01 %; darkest edge pixel 18 (no exposed edge).
  - Wall light 188 → 196 when near.
  - Reset is exact; the clean screen shows 0 visibly different pixels; source unchanged; no page errors.
  - Screenshots at 1366 × 768 reviewed: all controls on one row.
- 2026-12-20 · M5 final · `bun run check` in the repository: 157 pass, 129 browser checks, passed. Clean copy (150 Git-visible files, path with spaces, `bun install --frozen-lockfile` → 35 packages): 157 pass, 129 browser checks, passed. Two earlier full runs, before the final stage-bar CSS fix, failed only the 3 M5 pixel checks caused by that CSS.
- 2026-12-19/20 · T01–T07 · See earlier entries reflected in the task register; their tests still pass in every check below. Reference export: 360 frames, 108,000 lighting bytes, byte-identical video across two separate captures.
- 2026-12-20 · Reconciliation · Baseline flake reproduced (1 failure and 1 hang across about 8 runs), caused by background-tab rAF in M2's two-page step; after the fix, 4/4 full browser runs at 95/95.
- 2026-12-20 · T09 · `tests/unit/m4.test.ts` (19 tests):
  - Both profiles validate; an address field or a zero slot ≥ N is refused.
  - One track gives 300 or 600 bytes per frame.
  - reversed-200: LED 0 → slot 199, LED 199 → slot 0.
  - Full white with gains up to 4 never exceeds 63 at a 0.25 cap.
  - Corners keep their colors (LED 0 white in reversed-200, red in virtual-100).
  - The travel point moves forward in one profile and backward in the reversed one.
  - The media clock: 6 s → 180, ±100 ms → 183/177, 100 loops + 4 s → 120; epochs advance on loop, seek and offset.
  - The epoch gate drops stale messages.
  - With a 30 ms sink, 100 submits return in under 50 ms and send only the first and the newest (98 replaced).
  - A failing sink stops after three attempts and recovers on reset.
  - The hub: ownership and takeover, stale and invalid drops, stall dims, stop blacks out, resume, release blacks out, a reloaded window gets light again.
- 2026-12-20 · T08 · `tests/integration/player.test.ts` (7 tests), on two packages built, copied to a separate folder, with the studio workspace deleted:
  - install and activate from the copy; state shows 30 frames and virtual-100;
  - a range request returns 206 with 10 bytes; traversal and unknown files → 404; a write without the header → 403;
  - a corrupt `video.mp4` → 422 ("does not match its SHA-256"), a truncated `lighting.rgb` → 422, the active package unchanged; after restoring, activation → 200;
  - restart keeps the active package; a deleted active package recovers to the previous one; a damaged `active.json` starts with none and keeps the virtual-100 profile;
  - over the WebSocket: one owner and one busy; frames map to 300 then 600 bytes (cap ≤ 63); stale and not-owner messages are dropped; closing blacks out; a foreign or missing Origin is refused;
  - a 250 ms transport delay with 60 frames keeps max waiting at 1, the newest (seq 60) wins, health answers in under 150 ms; a failing transport → `failed`, then resume → running.
- 2026-12-20 · T08/T09 · M4 browser walkthrough (20 checks, real `play-ad` on a moved package):
  - plays without sources; seek and pause hold frame 15 with the light on 15; +100 ms offset → 18; loops;
  - reversed-200 gives 600 bytes, max 31; corners show LED 0 = 63,63,63; travel runs 178 → 154 (backward);
  - a 1 s delay keeps playback running (click in under 500 ms, max waiting 1); a failed transport shows the warning while the video continues; resume; stop blacks out;
  - a second window needs a takeover;
  - the kiosk hides the bar, panel and wall; Ctrl+Shift+X exits;
  - restart replays the active package; a missing package shows no broken selection and a kiosk with no text; reinstalling restores playback;
  - only loopback requests; no page errors.
- 2026-12-20 · Stability · After D30, D31 and verified ports: `bun run check` passed 3/3 consecutively (144 tests, 115 browser checks each). Before the worker isolation it was 1/3 (capture stall, closed browser).
- 2026-12-20 · Clean install · Git-visible files copied to a path with spaces; `bun install --frozen-lockfile` (35 packages) then `bun run check`: 144 pass, 115 browser checks, check passed.

