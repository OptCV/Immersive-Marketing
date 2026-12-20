# M6 implementation prompt · Interactive 3D campaign authoring

Act as the lead developer on my existing Immersive Studio project. I have completed milestone 5. Implement M6 in place. Keep the existing video, 2D authoring, package review, player and LED workflows working. Make a running change in my repository, test it and leave a resumable handoff. Give a short plan and proceed. Do not create a separate application or initialize a new project.

## The demonstration I want

Duplicate AUREL · Golden Hour. Put an original faceted 3D bottle in its existing subject slot. Pause the timeline at frame 120. Activate a clearly labeled viewer simulation. Move the mouse left and right. The real bottle should rotate about its base, the background and particles should shift by different amounts, the label should stay attached, and the overlay wordmark should stay fixed.

Approach using the wheel or keyboard. Reveal the offer. Simulate one swipe to change to Blue Hour. Its round silhouette, shadow, color palette, headline and accent light must change together. A raised hand produces one gentle shimmer. A second viewer returns the product to a centered presentation and suppresses private gestures. Leaving settles back to the authored scene. Reset must restore the exact initial preview at the same frame. No input may leak into the production master.

Save and reopen an explicitly authored variant, then export a silent 12-second, 1080 × 1920, 30 fps ad that includes the 3D product motion and plays in the existing v1 player without a GPU-dependent 3D scene. Maintain the reference right-edge light peak at frame 180 and the current package format. No camera, microphone, real controller, new service, cloud account, network asset dependency or desktop wrapper is needed for this milestone.

## T12 · Reconcile and preserve the M5 baseline

1. Inspect applicable instructions, git status, current STATUS, roadmap, decision log, source schema, T11 viewer inputs, capture flow, renderer, tests, package loader, clock and hardware arming path. Discover real paths and scripts. Do not assume the original instructions perfectly describe today's code.
2. Reproduce the current checks and launch the working demo. Save or identify a known-good v1 package and source copy in a temporary test workspace. Record any baseline issues before edits. Leave prior evidence and F01 state intact. Verify whether T11 already supports mouse, keyboard, controls while paused, reset, independent parallax and light. Reuse working parts.
3. Append the new tasks and scoped decisions to existing project directions. The old MVP deferral of 3D now ends for M6. Live package support is M7, physical cameras are M8 and spatial research is optional M9. Add a pointer in the existing agent instructions. Add tasks to the existing roadmap, acceptance to existing tests and progress to the existing status register. Preserve prior IDs. If any proposed ID is already used, record a mapping once. Keep one active handoff.
4. Keep the current technology choices when they meet the work. Identify dependencies and risks. Record evidence for T12 and continue through T15. Do not rewrite working infrastructure to match a diagram.

## T13 · Standardize input and prove it on the existing 2D scene

Read PostM5/guides/INTERACTION.md. Implement or extend an input adapter and a deterministic behavior reducer. Retain compatibility with the existing viewer contract. Add the explicit mouse, wheel, keyboard and on-screen controls, event panel and repeatable replay. A slider-only result is incomplete. Keep the simulator scoped to a focused preview. Do not steal playback shortcuts or text entry. Separate temporary inspection, interaction state and saved project configuration.

Support presence, horizontal and vertical motion, relative proximity, count, left/right swipe, raise and hard reset. One accepted event changes the product once. Use the 18 records under PostM5/examples as cross-implementation acceptance inputs. Test the real reducer against expected-replay.json. Do not import the test oracle into the app or hardcode the expected sequence.

Before adding 3D, demonstrate that the current artwork responds to a simulated visitor while time stays frozen. If the existing T11 already provides this behavior, preserve and verify it. Use a copy for all experiments. Keep the production editor's normal keyboard and pointer behavior unchanged outside simulation.

## T14 · Introduce GLB as a subject representation

Read PostM5/guides/ASSETS_3D.md and the supplied model inventory. Add an imported model asset and a typed subject representation. Retain all six roles. A 3D asset is a way to draw an element. Validate and stage assets through the existing local service. Preserve the original file, enforce resource bounds and block external resource resolution. Version new source fields explicitly. Keep v1 sources readable and never migrate in place without a copy.

Prefer Three.js WebGLRenderer with GLTFLoader if the current stack has no equivalent. Keep WebGL scene objects out of the data model and React state. Add a bounded transparent 3D pass inside the existing drawing order. Share it across preview and capture. Maintain one time authority, one input state, one final composition and one route to lighting output. Keep Canvas for existing 2D work.

Provide a useful small inspector for import, replacement, fit, base pivot, scale, initial orientation, constrained turn range, authored turn and reset. Offer a preview of the fallback. Bind shadow and glint to the current silhouette. Separate virtual studio lights, visible effects and environmental LEDs. Notify the operator if 3D is unsupported. Keep pure 2D projects usable.

## T15 · Deliver and validate a reusable campaign

Build a template variant from the existing AUREL project. Use PostM5/models/aurel-gold.glb and aurel-blue.glb as local sample assets. Load through the real importer. Adapt PostM5/examples/interaction.json by resolving the actual IDs in a duplicate. Track model references through the app's local registry. Do not persist paths into the instruction folder. Deleting the kit must not break the imported working campaign.

Provide a normal source preview, a simulation toggle and an explicit way to save an authored default variant. Export uses the saved neutral timeline, independent of the last simulated input. Verify that clean video includes the model and omits the simulated wall. Build an ordinary v1 package through the existing builder. Do not add any new files to the legacy package. Test the output with an unchanged reader or a compatibility fixture from T12.

Run the M6 cases in PostM5/guides/ACCEPTANCE.md. Capture real proof of the paused turn, replacement, corrected mask, clean exported frame and original 2D regression. Include a smoke test for unavailable WebGL and failed asset import. Report measured performance in the actual environment and distinguish unavailable tests. Update the existing README, decision log, tests and status with commands, evidence, remaining issues and the next action. Stop before M7.

## Working rules

Keep reset reversible and prevent stale loads, silent project mutation, event queues accumulating on dropped frames, duplicate animation loops and lingering GPU resources. Use healthy existing APIs. Prefer small typed changes and test fixtures over new frameworks. Any campaign format is data only. Do not allow scripts, plugins, network URLs or controller addresses in creative assets.

If a tool or hardware capability is absent, complete independent work and report the evidence gap. Do not mark simulated results as real hardware passes. Keep credentials, private visitor data and local device settings outside source control. Respect user changes and avoid destructive Git operations. End with the launch command, a concise demonstration checklist, observed results, limitations and where the next agent should resume.
