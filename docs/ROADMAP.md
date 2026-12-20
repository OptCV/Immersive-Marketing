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

## Future work outside this build

When requested, explore a vetted live-scene package with video fallback, one-camera presence detection with local processing, then optional real-time 3D. Separate commercial work may add remote campaign distribution, R2 storage, multi-location scheduling or client access. Record new requirements before adding scope. No dependency on these features belongs in the local player.
