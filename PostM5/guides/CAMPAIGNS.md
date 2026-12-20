# Creative production and client workflow

## Separate the production tier from the display capability

A client buying a bespoke 3D ad may have an ordinary display. Another may have an interactive installation and a simple image campaign. Track two independent selections on a job ticket.

| Production tier | Minimum client material | Studio workflow | Approval |
| --- | --- | --- | --- |
| 1 · Convert an existing ad | Authorized final film, intended orientation and usage | Normalize, identify visible edges, extract ambient color, add one or two intentional cues and deliver v1. Optional separate interactive overlay only if supplied and approved. | Check crop, timing, black bars and spill. No promise of lifting individual objects out of video. |
| 2 · Template campaign | Approved product artwork, backdrop, logo, copy, colors, optional GLB | Replace template slots. Bind animated layers and a cue palette. Configure optional behaviors. Produce v1 and, after M7, a compatible live edition. | Verify alternate products, editability, brand lockup, reset and reuse. |
| 3 · Bespoke experience | Custom art direction, model or reference views, venue dimensions, intended viewer action | Build an original stage, 3D subject, material rig, motion, lighting choreography and optional sensor-driven behavior. | Review a clean film, wall proof, deterministic interaction replay and on-site experience separately. |

| Display capability | Default experience | Upgrade |
| --- | --- | --- |
| G1 | Approved video with light track | New film using the same template, potentially rendered from 3D |
| G2 | Autonomous live scene with a film fallback | Add input binding without remaking the product |
| G3 | Visitor-responsive variant using one local camera | Refine interaction tuning or add one deliberate gesture |
| G4 | Calibrated viewpoint experience | Additional sensors only where one source fails measured goals |

## Brief to copy for the next client

- Campaign and product name, approval owner, rights for all supplied assets
- One desired action from a passing viewer and one reason to stop
- Physical location, distance, orientation, display dimensions, lighting, wall color
- Production tier and installation capability, desired duration and primary language
- Approved files for each of the five visual roles, plus references for the wall
- Product views required and available geometry, acceptable camera angles and label constraints
- Idle loop, approach, engagement, group and departure behavior
- One allowed interaction, bounded accent color and maximum output from the installer
- Neutral fallback and the content that must stay readable during all transitions
- Actual device for the final measurement, approval proofs, launch and rollback owner

## Prompt for creative direction

```text
Act as a signage creative director. Use the supplied brief and approved product materials. Produce three concepts for the same campaign, one for each production tier. Explain the first two seconds, what a passerby sees halfway through, the offer, the call to action and the loop seam. Choose the least expensive treatment that achieves the desired viewer action.

For the selected concept, provide a six-role asset plan. For each role identify the original asset, editable derivative, masking or anchor needs, movement range, neutral fallback and viewer response. Separate virtual studio lighting, on-screen visual effects and real wall lighting. Specify what can be derived from supplied artwork and identify any unseen surfaces requiring client source material. Do not invent copy, branding, physical claims or product details.
```

## Prompt for product modeling and preparation

```text
Build a 3D product brief from the approved references and dimensions. Identify the visible silhouettes, pivot, label artwork, material boundaries, allowed viewing angles and level of detail. Preserve exact product geometry and marks where evidenced. Flag missing views for approval or limit rotation accordingly. Prepare an editable production master, one compact self-contained static GLB, a matching transparent fallback, and front and end-angle proof views. Document provenance and validate scale, materials, textures, memory, normals, geometry and clipping against the current Studio profile. Preserve the client's original files. If the modeling tool is available, create and verify the supported outputs. Otherwise describe precisely what remains.
```

## Prompt for a new campaign inside Studio

```text
Use the existing campaign templates, project schema, asset importer and current runtime capabilities. Create a separate local project from the approved brief. Keep original source and the last approved revision unchanged. Produce the strongest autonomous ad first. Keep the product fully legible during a stable hold and make one visual event extend beyond the bezel on a linked wall cue.

Add one behavior at a time using existing bindings. Demonstrate approach, side movement, one gesture, loss of tracking and return to idle in the simulator. Keep the same wordmark and CTA geometry across variants. Export the legacy package for approval and a separate live edition only if supported by this installation. Provide an editable asset inventory, clean frames, separate simulated-wall proofs, a replay result and a list of unverified physical conditions. Do not deploy to a client machine.
```

## AUREL pilot cue sheet

For the 12-second portrait loop, show the product and mark immediately. From 2 to 5 seconds, sweep the highlight over the bottle. At 6 seconds the trail meets the right wall. Use 7 to 10 seconds for the hero hold, then ease back to the opening. Visitor responses can occur at any point. A close visitor can reveal the offer early. A swipe swaps model, copy, and tint without restarting the whole loop. Give the CTA one stable screen position. Leaving restores the default variant without sending a lighting spike.

The first paid offering can be a Tier 2 template with a 3D hero baked into a G1 film. Quote model creation separately from display installation and interactive commissioning. Track production time for the first approved campaign, time to create a second variant, number of revisions and physical calibration time. These measurements help price the work without collecting visitor data.
