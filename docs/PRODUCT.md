# What the creator and operator should experience

## The product promise

A designer can turn approved product artwork into a silent motion ad and synchronized wall light, show a client an accurate timing preview, replace assets without rebuilding the composition, and give an installer a compact set of local files. Viewers should understand the advertised product even if the lighting is disabled.

Start with a single designer on a Windows 11 computer. A separate display computer may run only the local player. Both use a browser. The monitor can be vertical or horizontal. The first campaign is vertical. Project data must survive browser closure and a machine restart.

## Four journeys

1. Launch the demonstration, preview the reflection, pause on the right-side peak, compare lighting on and off, inspect the isolated product and restore the original state. No file configuration should be necessary.
2. Start from a template or import a finished video. Bring in local artwork, replace the product, update copy, check contrast, move a cue, inspect the animation and save a new revision. Undo a mistake. Reopen and verify the change survived.
3. Preflight the saved revision. Review any warnings. Render a candidate, inspect its actual frames and wall timing, compare against the original, then download or copy the approved version. Show the operator the revision and the concrete export location.
4. Load the package in the local Player, pick a simulator profile, inspect the corners and timing, then use fullscreen. A trained operator may later enable an explicitly configured device. Preserve a working fallback.

## Editor composition

Build a focused creative tool. Use an understated graphite workspace with readable light text. Give active controls a consistent restrained accent distinct from the amber campaign. Use aligned edges, compact type and one primary action per view. Avoid generic analytics panels or large decorative headers. Put the creative work in view on initial launch.

| Region | Purpose and behavior |
| --- | --- |
| Toolbar | Campaign name, revision, dirty or saved indicator, view selector, save and export when implemented. Warn before leaving with unsaved work. |
| Layers | Six labeled rows with role icons and counts. Expand to select named elements. Provide accessible hide, solo and reset. Distinguish temporary inspection from stored visibility. |
| Center | Fit the entire monitor inside the available space. Preserve its aspect ratio. Show enough neutral wall to see all four light edges. Provide fit and actual-size viewing. Offer a diagnostic overlay without changing the source. |
| Inspector | Show properties for the selection. Surface only relevant controls such as anchor, position, scale, opacity, copy or cue color. Support numeric entry with bounds. A reset returns to the last saved value. |
| Timeline | Play, pause, step, loop, frame number, time display, seek slider and named markers. Include a narrow lighting lane. Show the linked visual and lighting events together when selecting a marker. |

On a 1366 × 768 laptop, the full display, transport and common controls should be visible at once. Collapse the inspector or move it to a drawer on narrower screens. Support a 1920 × 1080 workstation and a narrow review window. Preserve usable keyboard navigation at 125% zoom. On touch screens prioritize fit, playback, seek and approval review over precise motion editing.

Use real buttons and accessible labels. Space toggles play. Left and right arrows step one frame while paused. Home returns to zero. Escape exits fullscreen or dismisses the focused overlay. Suppress transport shortcuts during text input and respect native controls. Provide clear focus rings, status text in addition to color, and a paused starting state when reduced motion is requested.

## Behaviors worth getting right

- **Show the difference.** For the same paused frame, toggling environmental light removes only the wall halo. Toggling highlights changes the glass. A cinematic cue remains on its authored timeline. An ambient track recomputed from new pixels can legitimately change.
- **Keep inspection reversible.** Hide, solo, preview scale, zone overlay, simulated viewer and marker experiment are temporary unless the operator explicitly applies an edit. Never allow these controls to leak into a production export. Exports use a saved revision.
- **Explain the result.** Label source preview, estimated lighting and final package review. A simulated glow shows spatial intent and timing. It cannot predict a specific wall's reflectivity or physical brightness.
- **Recover clearly.** During a failed import, leave the current project open. If a job fails, show the relevant step and how to retry. If lighting fails during playback, keep the video moving. Show diagnosis outside the audience view.
- **Respect flattened video.** Indicate which operations are unavailable and why. Offer ambient extraction, authored cues and replacement of the input video. Avoid fake layer controls.
- **Use appropriate limits.** Keep version one to a reusable template and a few timed properties. Defer arbitrary animations, node graphs, audio mixing, accounts, cloud dashboards, marketplaces, live cameras and general-purpose video editing.

## Release deliverables

As implementation proceeds, update the root README for verified setup. Add a short designer guide covering source preparation, the two briefs, editing, proofing and export. Add an operator guide covering package transfer, local startup, exit, simulation, recovery, optional device configuration and the field checklist. Use PowerShell examples verified in the project. Identify any step tested only on another operating system.
