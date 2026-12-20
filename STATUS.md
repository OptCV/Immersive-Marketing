# Current project state

This is the single working handoff. Edit it as work progresses. Keep the task IDs aligned with [the roadmap](docs/ROADMAP.md). Preserve any outstanding failures and the most recent passing evidence.

## Resume here

- **Stage** · M5, installation software and reuse proof. M1 (T01–T03), M2 (T04–T05), M3 (T06–T07) and M4 (T08–T09) are complete and verified (M4 on 2026-12-20).
- **Active task** · None.
- **Next action** · T10. Add a DDP sink in `src/devices/ddp.ts`: DDP header, 1440-byte chunks with byte offsets, ordering, sequence and the push flag on the last packet, per the specification linked in LIGHTING.md. Plug it into `DeviceHub` beside `SimulatedReceiver`. It must be unarmed at start, with one operator-configured destination kept outside campaigns and packages, and expiry on connection loss. Add a loopback test receiver in `tests/` that reassembles multipart frames and checks the bytes, plus `bun run test:transport`. Loopback only: send nothing to a real controller.
- **Current evidence** · `bun run check` passed three times in a row after the final changes: two strict type checks; 144 headless and media tests across 13 files (including `media.test.ts` and `player.test.ts` against real FFmpeg, Edge and the player service); production build; 115 browser checks (M1 50, M2 31, M3 13, M4 20, plus a service restart). A clean copy of the Git-visible files in a path with spaces, installed from the lockfile, also passes the full check.
- **Last working launch** · Studio: `bun run demo` → `http://127.0.0.1:4317/`. Player: `bun run play-ad <package-folder> --simulate` → review `http://127.0.0.1:4320/player.html`, kiosk `…/player.html?kiosk=1` (operator exit Ctrl+Shift+X). Windows 11, Bun 1.4.0, Edge 159, FFmpeg 9.1.
- **Open blockers** · None.
- **Output mode** · Simulation. No network destination is configured anywhere. The device boundary (`src/devices/`) sends only to the in-process simulated receiver.
- **Repository** · `main` has commits "Initial commit" (M1) and "Milestone-2". The M3 and M4 work is uncommitted; nothing has been committed or pushed. `workspace/` (including `workspace/player/`), `proofs/`, `dist/`, `.cache/` and `node_modules/` are git-ignored.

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
| T10 | Local WLED adapter and loopback tests | queued | — |
| T11 | Simulated viewer and software release checks | queued | Requires T08 (done) and T05 (done); can proceed independently of T10. `ViewerInput` is accepted by the evaluator but has no effect yet. |
| F01 | On-site hardware and business-day pilot | deferred | Requires a configured installation and authorization |

## Last session

- **Date, task and environment** · 2026-12-20. M4: T08 and T09.
- **Reconciliation at start** · The code matched STATUS (M3 uncommitted). The baseline `bun run check` **failed intermittently**: one M2 browser check, and one run that hung. Cause: the stale-tab step drives two pages, background tabs throttle `requestAnimationFrame`, and the test helper and canvas waited on it. Fixed in the tests (bring each tab to the front; rAF waits have a timer fallback). Four consecutive runs then passed.
- **What now works** ·
  - **Player service and page.** `bun run play-ad [<package>] --simulate` with its own install folder:
    - activation is verified, switches atomically and keeps a history of known-good packages;
    - restart recovers to the last valid package;
    - the installation profile is kept in a separate `device.json`;
    - byte-range media; light follows the presented media time (rVFC) with epochs;
    - stall dimming, pause hold with heartbeat, blackout on stop or close;
    - review page: wall simulation, LED-order strip with LED 0 and direction, profiles, brightness, offset, corner and travel patterns, delay and failure injection, stop and resume, takeover;
    - controller-free kiosk with operator exit.
  - **Device boundary.** Pure physical mapping (per-edge resampling, LED order, gains, cap) and a newest-frame-only sender.
  - **Exports in workers.** Studio exports now run in short-lived worker processes.
  - **Docs.** The operator guide covers manual Windows startup.
- **Bugs found and fixed** ·
  - A reloaded kiosk window never got its lights back (a new owner now starts a running session, D29).
  - A damaged package pointer could switch the installation profile, and with it the brightness cap (D28).
  - Device status reached the page only alongside successful frames, so a failed transport was invisible.
  - The review wall stayed lit while output had failed.
  - The raw-frame encoder's Node stdin pipe ended or stalled under Bun on Windows after many child processes (D30).
  - Capture and player servers could report port 0, or bind into the ephemeral range and collide; they now prove the port with a token.
  - Late-process capture stalls and closed browser connections, fixed by worker isolation (D31).
  - The flattened warning and preview fixes listed in M3 still hold.
- **Files changed (M4)** ·
  - New: `src/core/profile.ts`, `src/lighting/mapping.ts`, `src/player/{media-clock,main}.ts`, `src/player/player.css`, `src/studio/player.html`, `src/devices/{sender,simulator,hub}.ts`, `src/server/{player-store,player-server,loopback}.ts`, `src/build/{worker,run-worker}.ts`, `scripts/play-ad.ts`, `tests/unit/m4.test.ts`, `tests/integration/player.test.ts`, `tests/e2e/{m4,run-m4}.ts`, `docs/OPERATOR_GUIDE.md`.
  - Updated: `src/build/{ffmpeg,capture,pipeline}.ts`, `src/server/{app,media-routes}.ts`, `vite.config.ts` (third page), `package.json` (`play-ad`), `scripts/e2e.ts`, `tests/e2e/{walkthrough,m2,m3}.ts`, `tests/unit/boundaries.test.ts` (only the player's same-origin WebSocket is allowed).
  - Docs: `README.md`, `docs/{AD_FORMAT,LIGHTING,ARCHITECTURE,DECISIONS}.md` (D26–D31). `examples/` is unchanged.
- **Remaining failures, skipped checks and constraints** ·
  - No failing checks.
  - Light-to-video timing was verified only as frame selection in the browser; on-screen latency, controller latency and LED latency are physical measurements for F01.
  - The kiosk relies on the browser's own fullscreen or Edge `--kiosk`; Windows startup is documented, not configured (not authorized).
  - Job records (Studio) and the player's device state are in memory.
  - Interactive Ctrl+C is not automated.
  - Revisions, packages and the video cache are never evicted.
  - No human design or operator review yet.
  - The stability fixes rest on observed Bun 1.4 Windows behavior (D30, D31); repeat-run evidence is below.
- **Next file, change and test** · `src/devices/ddp.ts` and `tests/integration/transport.test.ts` with a UDP loopback receiver (T10).

## Evidence log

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
