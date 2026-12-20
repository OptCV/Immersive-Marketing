# Immersive Studio after Milestone 5

**Next deliverable · One AUREL scene that responds to a viewer, includes real 3D products, and can still ship to an existing display.**

You have reported M5 complete. This extension was prepared against the original project specifications. Your current repository determines what is implemented, where code lives and which checks are passing. This kit contains two original test models, implementation directions, test data and an independent reference check. It does not replace the application.

## Install the instructions without resetting progress

1. Open your existing M5 repository. Keep its source, work in progress, package scripts, original examples and project history.
2. Extract the ZIP and place the single `PostM5` folder beside your current `AGENTS.md` and `STATUS.md`. Do not copy the original starter kit over your working project. If the folder already exists, compare revisions before merging.
3. Optional input check from your repository root in PowerShell. Use Node if installed, or run the same script with Bun.

```powershell
node .\PostM5\examples\check-reference.mjs
```

4. Give Codex the following message. The extension prompt has one job, M6. The later prompts are separate and deliberately gated.

```text
Work in the current Immersive Studio repository. Read the applicable AGENTS.md, the current STATUS.md and PostM5/M6_PROMPT.md. Treat M1–M5 as existing work, preserve it, and implement M6 through its acceptance checks. Begin with T12 and continue through T15. Use the supplied GLBs and replay trace. Keep the camera, microphone and physical LED output off. Update the existing project handoff and show the actual run commands and proof. Do not start M7 yet.
```

If your current project uses an agent other than Codex, explicitly give it the same files. Keep the evidence in the repository. The current project state is the authority on progress.

## How the work fits the original four generations

| Product generation | Engineering work | What you can demonstrate |
| --- | --- | --- |
| G1 · Synchronized signage | Existing M1–M5, independent F01 field check | Video and compiled perimeter lighting run offline. |
| G2 · Real-time creative work | M6 source preview and baked 3D, then M7 live player | Replace and rotate a product, simulate the audience and publish a self-contained live edition with a fallback. |
| G3 · Responsive installation | M8 one-camera input, then F02 field evaluation | The same design responds to an actual visitor with local inference. |
| G4 · Spatial display | Conditional M9 investigation | A calibrated viewpoint changes the perspective of a dimensional scene. Add sensors only for measured limitations. |

The earlier idea called camera work “phase 6”. Product generations and repository milestones serve different purposes. The campaign should become interactive in software before camera noise and venue conditions enter the test.

## The route through the kit

- [M6 prompt](M6_PROMPT.md) defines the next four implementation tasks and the instructions to merge into the existing project.
- [Interaction and replay](guides/INTERACTION.md) defines input controls, gesture semantics, state, timing and regression tests.
- [3D production](guides/ASSETS_3D.md) covers import boundaries, materials, mounting, Canvas composition, exact capture and a reusable creative brief.
- [Playback and cameras](guides/PLAYBACK_VISION.md) covers M7–M9 architecture, offline recovery, lighting and a one-camera pilot.
- [Later prompts](guides/NEXT_PROMPTS.md) gives copy-ready prompts for M7, M8, F02, M9 and resuming interrupted work.
- [Campaign playbook](guides/CAMPAIGNS.md) maps the three customer service tiers to the same assets and includes production prompts.
- [Acceptance](guides/ACCEPTANCE.md) defines evidence for every proposed task. [Model notes](models/README.md) explain the included assets.

## What is already checked in this kit

The two GLBs were reimported and rendered in Blender. [AUREL_Model_Proof.png](models/AUREL_Model_Proof.png) is a Blender proof under separate studio lights. The GLBs contain only the bottles. The reference script verifies both files against the inventory and compares 18 synthetic input records with independently specified expected states. Run the real Studio tests separately. Neither an image nor these checks verify a client GPU, an installed camera or hardware LED latency.
