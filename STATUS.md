# Current project state

This is the single working handoff. Edit it as work progresses. Keep the task IDs aligned with [the roadmap](docs/ROADMAP.md). Preserve any outstanding failures and the most recent passing evidence.

## Resume here

- **Stage** · **Software complete (M1–M5); field pilot F01 deferred.** M1 (T01–T03), M2 (T04–T05), M3 (T06–T07), M4 (T08–T09) and M5 (T10–T11) are complete and verified (M5 on 2026-12-20). The only remaining roadmap item is F01, which needs a configured installation and separate authorization. Readiness: [docs/RELEASE_READINESS.md](docs/RELEASE_READINESS.md).
- **Active task** · None.
- **Next action** · F01, only with authorization and on site: follow [TESTING.md › Field pilot F01](docs/TESTING.md) and [docs/CALIBRATION.md](docs/CALIBRATION.md). The first field question is whether WLED accepts DDP data type `0x0B` (D32). Before that, the user may commit the M5 work (uncommitted; see Repository). Without authorization, no software task remains. Do not invent a new phase.
- **Current evidence** · Final `bun run check` passed with the finished code, in the repository and again in a clean copy:
  - two strict type checks;
  - 157 headless, media, player and transport tests across 15 files;
  - production build;
  - 129 browser checks: M1 50, M2 31, M5 10, M3 13, M4 24 (with T10 loopback), plus a service restart.
- **Last working launch** ·
  - Studio: `bun run demo` → `http://127.0.0.1:4317/` (Viewer button above the display).
  - Player: `bun run play-ad <package-folder> --simulate` → review `http://127.0.0.1:4320/player.html`, kiosk `…/player.html?kiosk=1` (operator exit Ctrl+Shift+X).
  - DDP rehearsal: `bun run test:transport`.
  - Environment: Windows 11, Bun 1.4.0, Edge 159, FFmpeg 9.1.
- **Open blockers** · None for software. F01 is blocked on authorization and hardware.
- **Output mode** · Simulation by default. Physical DDP output exists but is unarmed at every start, needs a `ddp` profile, a saved destination and explicit confirmation (D33). It has only ever sent to 127.0.0.1 receivers in tests. No destination is configured in this workspace.
- **Repository** · Branch `milestone-4`. Commits: "Initial commit" (M1), "Milestone-2", "Milestone-4" (M3 + M4). All M5 work is uncommitted; nothing has been committed or pushed. `tests/e2e/run-m4.ts` is deleted (replaced by `tests/e2e/run.ts`). `workspace/`, `proofs/`, `dist/`, `.cache/` and `node_modules/` are git-ignored.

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
| T08 | Offline browser player and media clock | verified | `tests/integration/player.test.ts`; M4 walkthrough T08 sections (`tests/e2e/m4.ts`, real `play-ad` process); evidence log 2026-12-20 |
| T09 | Profiles, calibration and simulated transport | verified | `tests/unit/m4.test.ts`; `player.test.ts`; M4 walkthrough T09 section; `proofs/m4/02`, `03` reviewed |
| T10 | Local WLED adapter and loopback tests | verified (loopback only) | `tests/integration/transport.test.ts` (`bun run test:transport`, 7 tests); M4 walkthrough T10 section; `proofs/m4/05-ddp-armed-loopback.png` reviewed; `docs/CALIBRATION.md`. Physical delivery and the data-type byte are F01 items. |
| T11 | Simulated viewer and software release checks | verified | `tests/unit/viewer.test.ts` (6 tests); M5 walkthrough 10/10 (`tests/e2e/m5.ts`); `proofs/m5/01–03` reviewed; guides finished; clean-install check passed; `docs/RELEASE_READINESS.md` |
| F01 | On-site hardware and business-day pilot | deferred | Requires a configured installation and authorization |

## Last session

- **Date, task and environment** · 2026-12-20. M5: T10 and T11.
- **Reconciliation at start** · The working tree was clean after the user's "Milestone-4" commit. The baseline `bun run check` passed: 144 tests and 115 browser checks.
- **What now works** ·
  - **DDP adapter (T10).** `src/devices/ddp.ts` builds and parses packets (D32) and validates unicast IPv4 destinations. `DdpSink` is the only UDP socket in the codebase.
  - **Arming.** `DeviceHub` mirrors the capped bytes to an armed physical sink through its own newest-frame-only sender. The player stores the destination in `output.json` and serves the output and arm routes. Output disarms with a blackout on disarm, owner close, takeover, 10 s without frames, and stop (D33).
  - **Review page.** It has a "Physical output (DDP)" section with a confirmation checkbox and an ARMED/Unarmed status line.
  - **`play-ad`.** `--ddp-host` and `--ddp-port` save the destination only. `bun run test:transport` runs the loopback suite.
  - **Simulated viewer (T11).** Viewer, x and near controls sit above the Studio display, with Reset. The backdrop moves as a separate layer, dust moves with depth, the glint stays within the bottle, and near light is bounded. Product, shadow, plinth and text stay fixed. An absent viewer renders byte-identically, and the viewer is never saved, never shown in the clean screen and never exported (D34).
  - **Browser tests.** Every browser walkthrough now runs in its own process with its own service (`tests/e2e/run.ts`, D35).
- **Bugs found and fixed** ·
  - Playwright `hasText: 'ARMED'` also matched "Unarmed"; it now uses an anchored pattern.
  - With M1–M5 in one process, the M2 walkthrough timed out late in the run (same build-up as D31). Fixed with per-walkthrough processes.
  - The Studio preview canvas is not bit-identical across canvas instances (GPU-backed). Exact comparisons now stay within one instance; across instances a visible-difference threshold is used (D35). Export capture is unaffected and still byte-identical.
  - Letting the stage bar wrap resized the display when Viewer was switched on. The wrap rule was removed; the bar fits at 1366 px with narrow sliders and a short "Reset" label (accessible name "Reset viewer").
- **Files changed (M5)** ·
  - New: `src/devices/ddp.ts`, `scripts/test-transport.ts`, `tests/ddp-receiver.ts`, `tests/integration/transport.test.ts`, `tests/unit/viewer.test.ts`, `tests/e2e/{m5,run}.ts`, `docs/{CALIBRATION,RELEASE_READINESS}.md`.
  - Deleted: `tests/e2e/run-m4.ts`.
  - Updated: `src/core/{profile,evaluate}.ts`, `src/render/{stage,renderer}.ts`, `src/devices/hub.ts`, `src/server/{player-store,player-server}.ts`, `src/player/{main.ts,player.css}`, `src/studio/{player.html,store.ts,api.ts,styles.css}`, `src/studio/components/{Stage,Toolbar}.tsx`, `scripts/{e2e,play-ad}.ts`, `package.json` (`test:transport`), `tests/e2e/m4.ts`, `tests/unit/{boundaries,m4}.test.ts`.
  - Docs: `README.md`, `docs/{AD_FORMAT,ARCHITECTURE,DECISIONS,DESIGNER_GUIDE,LIGHTING,OPERATOR_GUIDE}.md` (D32–D35). `examples/` is unchanged.
- **Remaining failures, skipped checks and constraints** ·
  - No failing checks.
  - Nothing physical is verified: DDP delivery to a WLED controller, the `0x0B` vs `0x01` data type, latency and offset, colour and brightness, power loss, and a business day are all F01.
  - The viewer response values are the implementer's judgement and have no designer review yet.
  - Windows startup is documented, not configured (not authorized).
  - Job records and the player's device state are in memory. Revisions, packages and the video cache are never evicted. Interactive Ctrl+C is not automated.
  - Stability relies on process isolation under Bun 1.4 on Windows (D30, D31, D35).
- **Next file, change and test** · None in software. For F01: on site, follow `docs/CALIBRATION.md` with a real controller and record the results in this file.

## Evidence log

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
