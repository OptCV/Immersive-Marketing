# Acceptance and evidence

Use the [roadmap](ROADMAP.md) IDs. Record results in [STATUS.md](../STATUS.md), including command, environment, outcome and one reproducible check. A passing type check alone cannot establish visual quality or synchronization. A local receiver cannot establish output on a physical wall.

## Test levels

- Fast tests should run offline against temporary data. Cover schema parsing, deterministic scene evaluation, time conversion, cue math, byte layout and device mapping. Do not write into tracked examples.
- Integration tests should exercise the real local HTTP service, fixture uploads, revision conflicts, render jobs, cancellation, package validation, local range requests and simulated receivers as features land.
- Browser tests should select controls by role or label, exercise actual interactions and inspect frame or pixel evidence. Run one clean install smoke test for each milestone. Keep media and browser tooling pinned. Distinguish browser setup from the normal operator launch.
- Visual reviews should examine the initial portrait framing, layer isolation, peak timing, light direction, alternate silhouette and loop. Capture comparable frames using the same renderer, dimensions, fonts and seed. Explain any pixel tolerance for encoded output. Never hide regressions by replacing reference images without reviewing them.

## Task acceptance

| Task | Required demonstration or test |
| --- | --- |
| T01 | Install from the root. Start the app with one command, fetch real health data and exercise the browser view. Stop and restart cleanly. Missing optional FFmpeg or physical hardware must not block M1. Record actual URL, tool versions and working commands. |
| T02 | Load all reference documents. Reject a bad role, duplicate element, unknown asset, cyclic binding, missing marker, invalid time, escaping path and unknown major version. Compare evaluating frame 120 directly with stepping to it and seeking backward. Verify a different seed changes only seed-dependent artwork. |
| T03 | Work through the browser walkthrough below. Inspect 1366 × 768 and 1920 × 1080 layouts, keyboard operation, narrow review mode and the loop seam. Confirm there are no controller packets or camera requests. |
| T04 | Create, save, reopen after server restart, duplicate and edit a project. Exercise undo/redo and a stale second-tab save. Interrupt a write and verify the last revision is intact. Test a missing asset, invalid upload and a project path containing spaces. |
| T05 | Produce Golden Hour and Blue Hour using their separate briefs and the same template. Compare masks, shadows, baseline, headline and colors. Replace a local transparent product without code changes. Verify changing the duplicate never changes its source. Inspect portrait and landscape fit. |
| T06 | Run a small real encode and inspect timebase, zero start, frame count, dimensions, silent audio policy and successful decode. Normalize a flat MP4 and keep it labeled flattened. Cancel a running job. Reopen the previous output. Test unavailable encoder and damaged input. |
| T07 | Run the 1080 × 1920 portrait build at 30 fps. Verify 360 video frames, 108,000 lighting bytes and the four declared members. Compile all modes, compare repeated builds, check all edges and compare clean video to proofs. A cue-only edit preserves the video. A marker edit moves both outputs. Reject a modified payload. |
| T08 | Move the package to a separate temporary workspace with no campaign sources, internet or development server. Verify local activation, media ranges, seek, pause, loop, restart and operator exit. Test corrupt video, truncated lighting, dropped callbacks, stale epochs and a missing active package. Keep the last valid selection. |
| T09 | Apply both sample profiles to one track. Check corner order, motion, offsets, physical byte count, output cap, pause, stop and stale messages. Inject slow and failed transport. The player must remain responsive. |
| T10 | Capture real DDP bytes on a loopback receiver only. Inspect channel order, offsets, order of chunks, sequence and final push. Use an additional long synthetic strip that forces more than one packet. Test unarmed startup, a second client, invalid destination, session expiry and stop. Label the result as loopback. |
| T11 | At frame 120, change simulated x and proximity. Verify relative travel, masked highlight, stable wordmark, bounded glow and no exposed edges. Reset to the baseline. Compare source and compiled bytes before and after. Complete fresh setup, documented launch, smoke tests and a software release summary. |
| T12 | Inventory the project, v1 reader and capture path. Run the existing checks. Demonstrate a working 2D source and an approved v1 package kept as a compatibility fixture. List the T11 capabilities already present and preserve the F01 state. Record inherited failures separately. |
| T13 | In the 2D preview at frame 120, move and approach by mouse and keyboard. Check focus, drag, repeat filtering and explicit leave/reset. Compare all 18 logical states in `PostM5/examples/expected-replay.json` against the real reducer (test side only). Add stale-sequence, lost-focus, session-reset and hysteresis tests. Verify ordinary shortcuts outside the simulator. |
| T14 | Import both GLBs through the local service. Load either without the kit directory, internet or a CDN after import. Verify front orientation, baseline, aspect, texture limits, alpha, role visibility, correct highlight masking and shadow at all permitted angles. Reject an external reference, unsupported feature, wrong header and oversized asset safely. Stress rapid replacements; late loads cannot replace a newer choice. |
| T15 | Run the trace against real 3D: at 800 ms Gold has −9° viewer yaw, at 1,300 ms Blue replaces Gold once, at 2,500 ms group mode centres Blue, departure restores Gold, reset returns the exact neutral source state. Save a Blue default explicitly, reload and export. A separate Gold copy stays unchanged. Then run the M6 release checks below. |
| T16 | Build the v1 package and the live edition from one saved revision. Validate every declared size, hash and reference. Transfer to another folder with the workspace removed. Refuse an unsupported version or feature, a missing asset or track, an unexpected file, a path escape or misplaced member, damaged bytes, unknown ids in the runtime documents and an invalid fallback (even when re-declared), all before activation. The unchanged v1 reader refuses the outer folder and accepts the separate v1 result and `fallback/`. (`tests/integration/live.test.ts`, M7 walkthrough.) |
| T17 | With the source project, the workspace copy and the internet unavailable, play the transferred edition in the real player. Compare all 18 logical states with the Studio and `expected-replay.json`, and the key frames at 800, 1,390 and 2,500 ms with the Studio at the same pixel size (±2 per channel). Run the autonomous ad without input; expire stale input to neutral. Test GPU loss, delayed asset load, slow rendering (degrade, then fall back), no WebGL, a damaged copy at activation, the restart guard after three unfinished starts, operator retry and a player restart. The film must take over without a blank screen or an automatic retry. Record a ten-minute sample with `bun run perf-live`. |
| T18 | With virtual-100 and reversed-200, the device bytes for a viewer at x 0.25 and 0.75 equal the variant base track plus `applyAccent` from the drawn state, mapped once, with the accent on the correct side and never above the cap. Group: no accent. Refuse unknown variants, other packages, out-of-range frames, extra fields and older epochs; clamp the mix; dim on expiry; blackout when the owner closes. Force a Blue → Gold fallback and confirm the strip shows the film track in a newer epoch. Re-check armed DDP loopback during live playback. (`tests/integration/live-player.test.ts`, M7 walkthrough.) |
| T19–T20, F02 | M8 camera input and its supervised pilot. Evidence rows in `PostM5/guides/ACCEPTANCE.md` (M8). Not started; F02 needs authorized equipment and consenting participants. |
| T21–T22 | Optional M9 spatial study. Not started. |

## Browser walkthrough for the first milestone

1. Start `bun run demo` after dependency setup. A complete original bottle appears against a plum stage. The workspace lists all six roles. The wall is distinct from the display. Play and pause without losing selection.
2. Seek to frame 120. Hide the subject. The complete stage should remain with no bottle, detached shadow, reflection or trail. Restore it. Hide only atmosphere and confirm bottle geometry is unchanged. Solo the subject and reset.
3. Pause at frame 165. Disable visual effects and check that the glass highlight disappears while the bottle and authentic label remain. Restore effects. At frame 180 toggle environmental lighting and compare **only the clean canvas**. The on-screen trail must remain pixel-identical, while the right-wall glow disappears and returns.
4. Move the shared exit marker to 195. Check the cue peak and trail at 6.5 seconds. Reset to 180. Step across the end of the loop, then inspect the motion at normal speed. At 255 hide branding without disturbing the product.
5. Test Space, arrows, Home and focus handling. Check that the current frame, slider, artwork and light stay synchronized. Note visible defects and verify fixes after refresh.

## Exact numerical checks

| Input | Expected result |
| --- | --- |
| 30 fps, 360 frames, 0 ms offset, loop enabled | 0 s → 0, 4 s → 120, 6 s → 180, 11.99 s → 359, 12 s → 0 |
| 6 s with +100 ms or −100 ms | 183 or 177 respectively |
| 0 s with −100 ms | 357 when looping, 0 when clamped |
| Frame 180, first right-edge sample | Byte offset 54,054 from the start of the RGB track |
| 100 simulated loops plus 4 seconds | Frame 120 with no accumulated drift |
| Four solid test edges | Top red, right green, bottom blue and left white. Add a traveling point to distinguish forward and reverse order. |
| 100 and 200 simulated RGB LEDs | 300 and 600 mapped bytes per frame. In the reversed profile LED 0 reads canonical slot 199. |
| Full white, unit gain and brightness with 0.25 ceiling | Each output channel is at most 63. |

## M6 release checks

From `PostM5/guides/ACCEPTANCE.md`, adapted to this repository:

- **Source fidelity.** Frame 120 from a direct seek and a sequential pass gives identical computed transforms. Clean pixels compared on the same pinned renderer with a documented tolerance. The base sits at about [0.5, 0.71] and does not pump while rotating. Hiding the hero leaves no attached label, shadow or clipped glint, and the background is complete.
- **Separation.** At frame 180 the clean frame is unchanged with the wall preview on or off. Hiding the visible highlight leaves the authored light cue. The glint is clipped at 165. Front dust passes in front of the product and back dust behind it.
- **Isolation.** Export the same saved revision once before viewer movement and once after a simulated selection, then compare decoded frame probes, lighting bytes and the normalized source. A deliberate saved change must alter the output.
- **Portability.** The standard package reopens without the working master or GLBs, in the unchanged v1 reader: 360 frames at 30 fps, 1080 × 1920, 108,000 lighting bytes, the cue at 180, and the 359-to-0 seam.
- **Failure.** Corrupt the new asset only in a temporary copy. A failed import or 3D export keeps the previous project and package. Cover unavailable WebGL, cancellation, repeated replacement, a missing font and a stale asset response. Recheck the flat-video path separately.
- **Measurement.** Record the browser and rendering backend, startup, model import latency, peak memory with two variants loaded, preview cost at the display size and full export time. Separate what was measured from what remains a target.

## Field pilot F01

After the software checks, arrange an authorized installation test. Keep a separate dated record with display model, OS/browser, controller firmware, strip arrangement, chosen ceiling and measured timing. Keep private addresses and credentials out of shared records.

- Confirm the installation and power arrangements have been checked by the responsible installer. Start dim. Identify all four corners from the front. Verify a slow sweep and stop control before playing the ad.
- Compare the right-edge event to the monitor. Measure visible lead or lag, adjust the signed offset and repeat. Record the method and range observed. Never claim frame-accurate physical sync based on an API callback.
- Test controlled controller loss and recovery, loss of internet, player restart and approved power restoration. Confirm fallback behavior and startup state. Ensure the screen never exposes debug controls.
- Run a full business day and record playback interruptions, drift, resource trends, operator interventions and field observations. Assess wall color and spill in actual ambient conditions. Report results by installation and identify what remains unverified.

## Handoff rule

Mark each software task verified only with observable evidence. A missing browser, codec, Windows host or device is a specific verification gap. Keep the affected check open and proceed with independent work. Preserve the last known working launch command and give a single next action.
