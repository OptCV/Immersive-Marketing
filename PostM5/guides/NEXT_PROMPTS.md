# Prompts for later development sessions

Run only the prompt that matches the current project state. Always start from the existing working repository. Use the first prompt in [START_HERE.md](../START_HERE.md) for M6. If your project uses different IDs, retain the mapping recorded during T12.

## Resume after interruption

```text
Read the root agent instructions, current handoff and PostM5/START_HERE.md. Inspect the actual worktree, current branch and tests. Identify the last verified post-M5 task and any partial implementation. Reproduce the last result. Continue the first unfinished eligible task in the active milestone, without regenerating the application or replacing the original handoff. Compare any claimed pass with the matching PostM5/guides/ACCEPTANCE.md case. Keep live hardware off unless I explicitly authorize that part. Finish the active milestone, update the existing status file and show the next action.
```

## M7 · T16 through T18 · Offline live player

```text
Implement M7 in my existing Immersive Studio repository. Read the agent instructions, current status, M6 evidence, PostM5/guides/PLAYBACK_VISION.md and ACCEPTANCE.md. Inspect the actual package validator, export process, player clock, device ownership and safe output path. Complete T16–T18 and stop before camera work.

For T16 deliver two selectable outputs from the same saved campaign. The existing v1 film package remains fully compatible with current devices. The new live package has a versioned envelope, validated operations, minimal embedded runtime assets, behavior bindings, base light tracks, an independently valid v1 fallback and no executable scene code. Keep the source files and application runtime separate. Do not weaken the legacy reader to accept random new members.

For T17 load the new edition offline with the source folder unavailable. Use the same timeline evaluation, renderer, subject mask and input reducer in Studio and Player. Play an autonomous ad without viewers. Feed the M6 trace through an operator test mode in Player. Compare the logical state and key frames to Studio. Handle a failed model load, invalid package, GPU context loss, performance degradation and fallback. Keep one active clock and one lighting owner through every transition. A sensor failure should have a neutral authored behavior.

For T18 extend the existing safe device path to mix the per-variant approved lighting base with bounded viewer accents. Preserve physical profile mapping, disarmed startup, session expiry, blackout and last-known-good recovery. Use a simulator and loopback receiver. Do not contact real devices.

Run regression and real browser tests. Include a package transfer test to a clean directory, stale input, restart, legacy compatibility, forced fallback and a ten-minute performance sample where possible. Record browser, equipment and resolution. Update the existing roadmap, decision log and status handoff. Show commands to build, review and play both editions. Distinguish measured results from untested hardware goals.
```

## M8 · T19 · First camera provider

```text
Implement T19 only in my current Immersive Studio application. Read the active instructions, M6 input contract and M7 playback handoff. Inspect PostM5/guides/PLAYBACK_VISION.md and ACCEPTANCE.md. Preserve simulator, replay, purely offline playback and the existing fallback.

Introduce a locally processed camera provider with explicit operator start and stop. Start with one webcam and MediaPipe Pose Landmarker or a documented equivalent. Keep capture and inference outside the scene evaluator, isolate inference from the UI, load approved models locally and never build a queue of stale video frames. Do not request audio, store raw visitor data, identify people, create remote analytics or change campaign data based on sensor hardware.

Implement screen-space calibration, confidence filtering, count, presence, horizontal and vertical position and a relative near/far estimate. Use normalized events with the same direction and semantics as the simulator. Keep a simple operator view for calibration and local health. Stop tracks on exit. Permission denial, missing model, dropped device or low confidence should leave a functioning autonomous ad. Start no real camera without my explicit operator action.

First test with synthetic landmarks and mocked device failures. Compare stable normalized samples to the same M6 response tests. Document a supervised physical check if no device is available. Record changes, evidence and limits. Stop after T19 so the primary input can be evaluated before adding gestures.
```

## M8 · T20 · Gestures and multi-viewer behavior

```text
With T19 verified or its remaining physical checks clearly marked, implement T20 against the existing adapter. Add an intentional hand raise, left and right swipe, a cooldown, return-to-neutral rearming, confidence rejection and group suppression. Start with wrist and shoulder landmarks. Introduce a separate hand model only if measured precision requires it. Use a single-person active zone and stable group mode. Keep the creative rules in the common behavior reducer. A camera-specific UI must not control individual models or lights directly.

Prove one swipe selects exactly one variant, a held hand triggers one shimmer, a walk-by produces no swipe, a track change cancels an incomplete gesture and the scene returns to its default after departure. Include synthetic timing and occlusion tests, real browser recovery tests and a documented physical pilot procedure. Never report mocked tests as camera results. Preserve the worktree and update the normal project handoff. Stop before M9.
```

## F02 · Supervised installation readiness

```text
Prepare the F02 field checklist for this venue using the M7 and M8 results. Inspect the existing F01 status and keep it separate. Record the monitor orientation, display dimensions, test browser, GPU, controller profile and camera placement without credentials or personal data. Compare autonomous, simulated, camera-driven and fallback playback. Include near/far calibration, side motion, two visitors, occlusion, denied permission, device disconnect, local service loss, offline restart, timing and resource drift over a full operating day. Record observed results only. Do not activate physical devices, change startup settings or begin a public deployment without explicit operator authorization.
```

## M9 · Spatial research only when requested

```text
Run T21 as an isolated, reversible prototype in the existing repository. Read the current renderer boundaries and PostM5/guides/PLAYBACK_VISION.md. Build an off-axis virtual-window scene using measured screen dimensions and synthetic eye coordinates. Show a near and a far marker and compare their parallax to a centered camera. Keep the original approved ad, single-viewer behavior, group fallback and regular 2D route intact.

Measure error, latency and the useful viewing region. Document what cannot be measured without a physical display. Stop after the single-viewpoint proof. For T22 write a decision note comparing improved placement, a depth source and a second calibrated camera against the measured weakness. Do not assume four cameras are necessary.
```

## Regression review for any milestone

```text
Review the current changes against the existing product contracts and the applicable acceptance rows in PostM5. Check backward compatibility, hidden coupling to input or GPU, unsafe model loading, wrong timebase, stale gestures, wrong layer order, lost shadow registration, duplicated brightness correction, data loss, and fallback recovery. Run the most relevant tests you can execute. Report concrete findings with paths, reproduction steps, impact and narrowly scoped fixes. Separate observed failures from risks. For this review do not edit project files.
```
