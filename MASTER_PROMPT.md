# Build Immersive Studio for Velazquez Dev

Act as a senior full-stack engineer, graphics programmer and creative technologist. Implement a web application in this repository for a signage studio that makes silent marketing ads for a monitor surrounded by addressable LED lighting. A designer should be able to prepare a reusable campaign, preview the light around the screen, replace the advertised product, and deliver a reliable offline experience. Keep the assets ready for a later camera-driven edition.

**Start by building a working browser demonstration.** Inspect the repository, give me a short implementation plan, then write, run and test the code in this session. Show the result when possible. Planning, static screens, pseudocode and a file tree alone do not satisfy the request.

## How to use the project instructions

Read `AGENTS.md` and `STATUS.md` first. The supporting specifications live in `docs/`. Use `ROADMAP.md` for task boundaries, `PRODUCT.md` and `AUREL.md` for the experience, `ARCHITECTURE.md` for module boundaries, `AD_FORMAT.md` and `LIGHTING.md` for contracts, `TESTING.md` for evidence and `DECISIONS.md` for rationale. The files in `examples/` are test inputs. Preserve existing work.

A new project starts at M1. A subsequent run continues the latest unfinished milestone. Complete the current milestone unless I specify a different scope. Within the requested scope, work through verification and update the handoff as you go. Do not stop after a scaffold. If I give you only this prompt, create concise equivalents of the missing project instructions, status, roadmap, decisions, contract references and test plan from the requirements below. Then proceed to implementation. Never reset an existing project because an instruction file is missing.

## The moment that must work

Open **AUREL · Golden Hour**, an original perfume advertisement. At six seconds a gold reflection has run off a glass bottle and its trail reaches the right edge of a portrait monitor. The light continues onto the surrounding wall. Pause there. Turn the environmental light off. The trail on the screen must stay visible. Turn the light back on. Hide the product. You should see a complete background, without a bottle-shaped hole, floating shadow or detached label.

Move the shared `glintExit` marker from frame 180 to 195. The highlight exit and lighting peak must move together by exactly half a second. This should require one data change. Restore the reference timing afterward.

By the end of the production workflow, duplicate the ad and replace the amber bottle with a differently shaped, cool-toned product. Change the headline and light palette. Keep the original intact. Produce both versions without writing new application logic. A customer should be able to play the approved ad even if the production workstation and internet are unavailable.

## Product design

Build **Studio** for creators and **Player** for the display. They share a scene engine, the timing rules, the data contracts and the lighting math. Start with local browser views. Serve the app from a local process. A future cloud service can distribute completed packages. Playback must never depend on an internet connection.

Give the creator a practical editing workspace. Open directly into the demo at first. Use the center for a large proportionally accurate monitor on a neutral wall. Draw a smooth, localized halo outside the artwork and optionally reveal the individual edge zones. Put the six named roles and selection controls on the left, the selected object's editable properties on the right, and a frame-accurate transport and timeline below. Use a compact toolbar for project identity, save state, preview and export as those capabilities become available. Show useful errors and recovery actions. Every displayed control should work. Preserve keyboard focus, legible labels and the creative hierarchy at laptop sizes.

Keep three contexts visibly distinct. Source preview reflects editable assets, package review plays actual exported files, and fullscreen playback shows the ad without controls, wall mockups or debug text. Provide a documented way out. The creator may inspect the glow, while the installed monitor should show only the clean advertisement.

## Standardized six-role model

Give every element a permanent ID, explicit drawing order, timing, anchor and transform. Keep roles independent of stacking order. A role may contain multiple elements. The sample must show all six.

| Role | Required behavior |
| --- | --- |
| Background | Preserve a complete environment with extra artwork beyond the crop for future parallax. |
| Atmosphere | Keep transparent haze or deterministic particles independent of the subject. Support depth through drawing order. |
| Subject | Isolate the product with alpha and a base anchor. Keep physical packaging attached. Fit replacement silhouettes without stretching. |
| Visual Effects | Separate a contact shadow, glint and light trail. Use the current product mask or transform where appropriate. |
| Branding | Keep the wordmark, headline and call to action editable, legible, inside safe margins and independent of scenery movement. |
| Environmental Lighting | Define cues on the same timeline. Output a separate perimeter color track. Never paint this track into the clean ad. |

Retain the high-resolution original assets, source credits, masks and optional depth or model files. Make working derivatives separately. An imported finished MP4 may receive lighting immediately. Label that project as flattened and explain the missing layer capabilities. Do not claim to reconstruct the artwork behind a product.

## First campaign

Create an original, premium retail composition using a plum environment, dark stone plinth, faceted amber bottle, brass cap, drifting gold dust and ivory lettering. Make the silhouette and name legible from a distance. Use original procedural artwork or authorized local assets. Preserve visual separation even when working with generated artwork. Avoid generic placeholder rectangles, external image URLs and decorative dashboard content.

Use a 1080 × 1920 portrait canvas at 30 fps for 12 seconds. A reduced-resolution preview is fine. In frames 0–59 establish the bottle. In 60–149 sweep a glint across it and a soft band across the upper wall. In 150–209 let the trail exit on the right with the wall peak at 180. In 210–299 hold “Golden Hour” and “Discover the collection”. In 300–359 return smoothly to the opening. Keep the loop free of flashes or a repeated end frame.

## Architecture and production

- Use a single repository, strict TypeScript, Bun, React, Vite, Hono, Zod and Canvas 2D. Target Windows 11 and PowerShell 7, with cross-platform scripts where practical. Keep one package manifest and lockfile. Use a lightweight state store only if useful.
- Isolate a pure TypeScript scene evaluator. Its inputs are a validated project, frame and optional normalized viewer values. Its outputs are drawing instructions and lighting intent. Keep UI state, drawing, file access and network operations outside it. Use the same renderer for preview and offline capture.
- Store campaigns on the local filesystem through a loopback-only service. Keep device configuration outside campaigns. Save revisions safely. Use conflict detection, bounded imports and recoverable writes. Treat all campaign data as untrusted. Reject code, remote references, path escapes and unsupported formats. Avoid exposing shell commands or arbitrary filesystem operations to the browser.
- Keep editable sources, compiled playback output and local installation profiles independent. Use a versioned project with `campaign.json`, `scene.json`, `cues.json` and local assets. Build an immutable playback directory with `manifest.json`, `video.mp4`, `lighting.rgb` and `poster.webp`. Preserve approved builds if a later job fails.
- Render locally with FFmpeg and inspect with ffprobe. Capture exact frames using a pinned local browser renderer, wait for fonts and images, stream with bounded memory, and produce silent constant-frame-rate H.264 video. Derive final ambient colors from the approved video. Generate separate review proofs with the wall visible. Validate files before publishing.
- Use three lighting modes. Ambient samples the visible edges. Cinematic evaluates authored cues. Hybrid blends them. For the portrait reference, traverse clockwise from upper left with 18 top, 32 right, 18 bottom and 32 left samples. The 360 frames of 100 RGB8 samples occupy 108,000 bytes. Reuse that track for different installations.
- Default to simulation. Keep calibration, physical LED count, wiring direction, brightness ceiling and timing offset in the device profile. Use a local service adapter for WLED and DDP when the hardware task is reached. Rehearse with a receiver on loopback. Live output needs a configured destination and explicit operator action.
- During video playback, derive light samples from the presented media timestamp. Recover correctly across dropped frames, loops, pauses, seeks and stalled playback. Do not queue missed light frames. Allow video to continue if the LEDs fail. Retain the last validated package for restart.
- Preserve a path to future interaction through typed position, presence and proximity inputs. Later, at frame 120, demonstrate independent response to a simulated viewer while paused. Reset must reproduce the authored frame exactly. Keep the camera and microphone unused. A future real-time package may include vetted scene data and the video fallback.

## Delivery order

| Milestone | User-visible outcome |
| --- | --- |
| M1 | Open the working AUREL browser demo, inspect each role, scrub, loop and compare the simulated glow with clean artwork. |
| M2 | Save, reopen, duplicate and customize the campaign with a different product and branding through the UI. |
| M3 | Render a portable ad, import a flat video, compile three lighting modes and produce approval proofs. |
| M4 | Play and seek the verified package offline, recover from failure and test different LED layouts in simulation. |
| M5 | Exercise a local WLED adapter against a test receiver, simulate viewer motion and document installation readiness. |
| Field pilot | With separately authorized hardware, measure timing, verify calibration and document a full unattended business day. |

Keep physical verification separate from software readiness. Defer cloud hosting, login, billing, AI generation, computer vision, multi-display scheduling, real-time 3D and any desktop wrapper until requested. Do not build two separate rendering engines.

## Verification and ongoing work

For M1 provide `bun install`, `bun run dev`, `bun run doctor`, `bun run demo` and `bun run check`. Make the first demo work without FFmpeg, custom hardware or external services once development dependencies are installed. Keep command documentation current as later milestones introduce rendering and playback tools.

For every task run targeted tests, verify the actual browser experience where applicable and inspect the diff. Record exact commands and outcomes. Cover timing boundaries, invalid inputs, layer independence, deterministic seeking, clean export, offline playback and failure recovery as each feature arrives. Report unverified hardware, performance and visual checks honestly.

Keep a concise `STATUS.md` in the repository. Update the active task, verified work, modified files, test evidence, blockers, last working launch command and next concrete action. Record material architecture decisions and their consequences. A new coding session with no chat history should be able to verify the last result and continue safely.

**Start now.** Tell me which task you found, implement the requested scope and finish with a brief handoff I can use from PowerShell.
