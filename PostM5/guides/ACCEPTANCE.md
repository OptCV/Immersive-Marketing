# Acceptance matrix and handoff

Map these IDs onto your current repository if they conflict. Keep the existing status register authoritative. Do not mark a row complete from a design document, test oracle or screenshot. For each newly completed task record a command or reproducible procedure, observed result, evidence path, environment and known gaps.

## M6 · Interactive authoring and standard delivery

| Task | Evidence required before closing |
| --- | --- |
| T12 | Inventory current project, v1 reader and capture path. Run existing checks. Demonstrate a working 2D source and approved v1 package. List T11 capabilities already present and preserve the F01 state. Record inherited failures separately. |
| T13 | In the 2D preview at frame 120, move and approach by mouse and keyboard. Check focus, drag, repeat filtering and explicit leave/reset. Compare all 18 logical states against the reference. Add stale-sequence, lost-focus, session reset and hysteresis tests. Verify ordinary shortcuts outside the simulator. |
| T14 | Import both GLBs through the local service. Load either without the kit directory, internet or a CDN after import. Verify front orientation, baseline, aspect, texture limits, alpha, role visibility, correct highlight masking and shadow at all permitted angles. Reject an external reference, unsupported feature, wrong header and oversized asset safely. Stress rapid replacements and check that late loads cannot replace a newer choice. |
| T15 | Demonstrate the same trace against real 3D. At 800 ms Gold has −9° viewer yaw. At 1,300 ms Blue replaces Gold once. At 2,500 ms group mode centers Blue. Departure restores Gold. Reset returns exact neutral source state. Save a Blue default explicitly, reload and export. A separate Gold copy must stay unchanged. |

### M6 release checks

- **Source fidelity.** Rendering frame 120 from a direct seek and a sequential pass yields identical computed transforms. On the same pinned renderer compare clean pixels with a documented small tolerance. Verify the base at approximately [0.5, 0.71] and no pumping during rotation. Hide the hero and confirm no attached label, shadow or clipped glint remains. The background is complete.
- **Separation.** Compare the clean frame at 180 with the wall preview enabled and disabled. The screen pixels stay unchanged. Hide the visible highlight without canceling the authored light cue. Confirm glint clipping at 165. Confirm foreground dust passes in front and background dust behind.
- **Isolation.** In the same saved revision, export once before viewer movement and again after a simulated selection. Compare decoded frame probes, logical lighting bytes and normalized source. Exclude expected metadata such as build IDs. A deliberate saved change must alter the proper output. Never silently bake an operator test into a client's film.
- **Portability.** Reopen the standard package without the working master or GLBs. Exercise the legacy v1 reader. Check 360 decoded frames at 30 fps, 1080 × 1920 dimensions and the original 100-zone RGB8 lighting length of 108,000 bytes. Confirm the approved 180 marker's cue contribution and inspect the 359-to-0 seam.
- **Failure.** Corrupt the new asset only in a temporary copy. An import or 3D export failure must preserve the previous working project and approved package. Simulate unavailable WebGL, cancellation, repeated replacement, missing font and stale asset response. Verify the existing flat-video conversion path separately.
- **Measurement.** Record browser and rendering backend, startup, model import latency, peak memory during two loaded variants, performance at the intended display size and full export time. State what was measured and what remains a target.

## M7 · Live edition

| Task | Required evidence |
| --- | --- |
| T16 | Build independent v1 and live outputs. Validate all declared file sizes, hashes and references. Transfer to a different local folder. Reject an unsupported version, missing asset, unexpected file, path escape and invalid fallback before activation. Show that old readers can still consume the separate v1 result. |
| T17 | With source and internet unavailable, compare Studio and live playback at matched input and frame. Test simulated GPU loss, delayed load, inadequate device, restart and reactivation. Show that autonomous animation continues with no camera. Demonstrate fallback without an infinite retry or a blank screen. |
| T18 | Verify directional light on left and right with the two installation profiles. Use the same state for the screen and lights. Confirm one brightness ceiling, old-epoch rejection, expiry, one authorized owner and simulated blackout. Capture a forced Blue-to-Gold fallback without stale reactive color. Recheck DDP loopback and measure full-load playback. |

## M8 and F02 · One-camera trial

| Task | Required evidence |
| --- | --- |
| T19 | Synthetic landmark jitter, mirrored input, crop, insufficient landmarks, invalid calibration, blocked permission, model missing, device removal and restart. No backlog. Stop releases tracks. Check the network and storage for unintended media. Log aggregate timing only. |
| T20 | Single raise, repeated hold, quick opposite swipe, slow pass-by, partial occlusion, two visitors, exit and re-entry. The simulator and the adapter yield the same outcomes for equivalent stabilized samples. Count false activations and missed events separately. |
| F02 | Only with authorized physical equipment and test participants, record the full pilot conditions, actual light timing, camera recovery, fallbacks and a business-day run. Show F01 evidence separately. A mocked sensor or a test receiver cannot close a physical task. |

A useful pilot script is 20 planned approaches, ten swipes per direction, ten raises, 20 pass-bys with no intended gesture, five group entries and five exits during tracking loss. Report the observed counts and failures under each light condition. Tune thresholds against these results. Do not infer broad deployment reliability from one venue.

## M9 · Optional spatial study

- T21 measures viewpoint error with known near/far marks, stable single-viewer coverage, head motion delay and centered fallback. Preserve a flat control for comparison.
- T22 documents whether a different mount, depth source or additional camera achieves a measured improvement worth calibration and operating cost. A no-additional-hardware result is valid.

## Handoff format to merge into the existing project

```text
Active milestone and task
Repository baseline and changes preserved
Last successful command and visible result
Checks run and failures reproduced
Proof locations and measured hardware
Skipped checks and conditions needed
Format and compatibility decisions
One concrete next action
```

Record sensitivities and setbacks honestly. A passing reference checker establishes the quality of its own data only. The installed application still needs independent tests.
