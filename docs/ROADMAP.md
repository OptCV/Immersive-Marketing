# Delivery sequence

Use [STATUS.md](../STATUS.md) as the only progress register. These are delivery requirements, not claims about existing code. Task IDs are stable. Match each task to the same-numbered verification row in [TESTING.md](TESTING.md). A milestone is complete when every software task in it is verified. The separate field pilot remains open until real evidence exists.

## M1 · A designer can see the effect

**T01 · Local browser entry point.** No dependency. Inspect before creating files. Add or adapt a single TypeScript project, a React and Vite interface, a loopback Bun and Hono service, a health endpoint and PowerShell-friendly scripts. Make one command start the development system and shut down both parts cleanly. Display the actual health result or a recoverable connection error. Include type checks, tests and a production build. Keep the sample data read-only. Avoid spending this task on a landing page.

**T02 · Portable scene.** Requires T01. Validate the three AUREL source files with Zod. Derive types and resolve IDs, keyframes, marker references, dependencies and local generators. Implement direct deterministic evaluation, a fixed particle seed, subject mask binding, an independent lighting cue evaluator and a simple shared clock. Test headlessly before adding controls. Invalid content should identify the offending element and field.

**T03 · Browser proof.** Requires T02. Implement the [reference artwork](AUREL.md) and the [editor layout](PRODUCT.md). Add real playback, frame stepping, scrubbing, inspection, solo, visibility, adjustable marker with reset, and a zone-driven simulated halo. Use authored cinematic light first and mark it as a draft preview. The shipped reference setting for the final build is hybrid. Show a useful frame immediately. Test the six-second moment and a seamless loop. This is the first milestone boundary. FFmpeg and hardware can wait.

## M2 · A designer can create a second campaign

**T04 · Durable edits.** Requires T03. Add a project list, create from template, duplicate, select, local asset import, editable text and transforms, save, reopen, unsaved-change warning, undo and redo. Save a validated revision through the service. Preserve originals and recover from interrupted writes or a second tab with a stale revision. Keep private work outside the tracked examples.

**T05 · Reusable template.** Requires T04. Implement both provided briefs using the same template. Replace the product, fit the new mask, change headline, CTA, palette and lighting. Provide an empty annotated brief in the designer guide and a validated create-from-brief command. Demonstrate a second aspect ratio without stretching the artwork. Leave the original and both variants independently openable.

## M3 · A designer can deliver a campaign

**T06 · Media pipeline.** Requires T05. Capture exact Canvas frames locally, render the silent MP4, preserve a bounded memory footprint and inspect it with ffprobe. Support flattened MP4 input as a separate source kind with explicit crop or contain. Add progress, cancel, useful dependency errors and cleanup. Show the clean video without any simulated light spill.

**T07 · Final lighting and export.** Requires T06. Implement all [lighting modes](LIGHTING.md), cue editing and final sampling from decoded video. Assemble a verified [portable package](AD_FORMAT.md), a clean poster and a separate approval sheet. Keep export revisions immutable. Reuse validated video when only lighting changes. Run the complete reference export and a small fast regression fixture.

## M4 · An operator can play a package offline

**T08 · Review and display.** Requires T07. Serve a locally installed production bundle and imported package without the authoring files, Vite or internet. Implement video ranges for seeking, media-driven light selection, a controller-free kiosk view, restart recovery and fallback. Validate each candidate before switching the active package. Include operator exit and manual Windows startup instructions.

**T09 · Device simulation.** Requires T08. Implement the two reference profiles, orientation preview, offset controls and bounded output. Add a local simulated receiver, corner and travel tests, stop behavior and controlled failure injection. Ensure transport delays cannot create an accumulating queue or block video. Do not send to a controller.

## M5 · Installation software and reuse proof

**T10 · Physical-output adapter.** Requires T09. Add the local, opt-in DDP transport, a loopback test receiver and a calibration guide. Verify actual bytes and multipart reconstruction. Demonstrate stop and failure paths without equipment. Leave physical results to F01.

**T11 · Viewer simulation and handoff.** Requires T08 and T05. Can proceed independently of T10. Introduce optional normalized input in source preview. Show repeatable parallax and a lighting response while paused, then reset. Finish the designer and operator instructions, a clean checkout test and a software readiness report. Record any incomplete M5 checks.

## F01 · Field pilot

Requires the M5 software, a known installation, a person able to observe it and explicit authorization for the trial. Run the physical checklist in [TESTING.md](TESTING.md). Keep F01 deferred until those conditions are met. Treat the result as installation-specific.

## Post-M5 extension (merged 2026-12-20 from `PostM5/`)

The post-M5 kit in `PostM5/` (prompts, guides, two GLB fixtures, a replay trace and an independent checker) extends this roadmap. It is reference input, not application code: the app never imports it, and no campaign may depend on its paths. Product generations map onto milestones as follows: G1 synchronized signage = M1–M5 (+F01); G2 real-time creative work = M6 then M7; G3 responsive installation = M8 then F02; G4 spatial display = optional M9. **The MVP deferral of real-time 3D ends with M6.** Live packages are M7, physical cameras M8, spatial research M9. The kit's task IDs (T12–T22, F02) were free in this project and are used unchanged.

## M6 · Interactive 3D campaign authoring

**T12 · Reconcile and preserve the M5 baseline.** Requires M5. Inventory the project, the v1 reader and the capture path; run the existing checks; keep a known-good v1 package and source copy as a compatibility fixture; list what T11 already provides; merge these directions into the existing instructions. Preserve F01's state.

**T13 · Standard input and behavior on the 2D scene.** Requires T12. A pure, deterministic behavior reducer and an input adapter with explicit mouse, wheel, keyboard and on-screen controls, an event panel and repeatable replay, scoped to a focused source preview ([interaction guide](../PostM5/guides/INTERACTION.md)). Presence, x/y, relative proximity, count, left/right swipe, raise and hard reset. One accepted event changes the product once. Prove it on the existing 2D artwork with time frozen, and against the 18 reference records (test side only).

**T14 · GLB as a subject representation.** Requires T13. An imported model asset and a typed subject representation under the existing six roles; validated, bounded, locally resolved GLB import that preserves the original; an explicit source version; a bounded transparent Three.js pass inside the existing drawing order, shared by preview and capture; a small inspector; shadow and glint bound to the current silhouette; a still fallback and a clear warning when 3D is unavailable ([3D guide](../PostM5/guides/ASSETS_3D.md)).

**T15 · Deliver and validate a reusable campaign.** Requires T14. An interactive AUREL variant using the two supplied GLBs through the real importer, Gold and Blue variants, a simulation toggle, an explicitly saved default variant, export of an ordinary v1 package containing the 3D motion, replay against real 3D, failure and no-WebGL smoke tests, measured performance and proof. Stop before M7.

## M7 · Live edition (prompt in `PostM5/guides/NEXT_PROMPTS.md`)

**T16 · Live package contract.** Requires M6. Two selectable outputs from one saved revision: the unchanged v1 film package, and a live edition with a versioned envelope, closed feature list, validated scene data, behaviors, approved assets, per-variant base light, accent bounds and an independently valid v1 fallback (D41). No executable scene code, Studio files or device data. The strict v1 reader is not weakened.

**T17 · Live player and recovery.** Requires T16. The player installs either edition, preflights capability, and plays the live scene with the Studio's evaluator, renderer, 3D adapter and reducer on a monotonic authored clock. An operator test mode replays traces. GPU loss, model or render failure, sustained overload or a failed preflight hand picture and light to the film together, with no automatic retry and a bounded restart guard (D42).

**T18 · Physical lighting and timing.** Requires T17. A versioned live command; the service mixes the variant's approved base track with a bounded directional accent from the same evaluated state, through the existing mapping, ceiling, epoch, ownership, expiry and blackout (D43). Simulator and loopback only; F01/F02 stay separate. See [playback and vision](../PostM5/guides/PLAYBACK_VISION.md).

## M8 · One camera (not started)

**T19 · Local pose provider** with explicit operator start/stop, local models and no stored media. **T20 · Gestures and multi-viewer behavior** in the same reducer.

## F02 · Supervised responsive-installation pilot

Requires M7, M8, authorized equipment and consenting participants. Kept separate from F01.

## M9 · Optional spatial study

**T21 · Off-axis single-viewpoint prototype.** **T22 · Sensor decision note** (adding cameras only for a measured problem).

## Future work outside this build

The live package, camera and spatial work above replace the earlier open-ended list. Separate commercial work may add remote campaign distribution, R2 storage, multi-location scheduling or client access. Record new requirements before adding scope. No dependency on these features belongs in the local player.
