# AUREL · Reference campaign

**Creative brief.** Sell an original fictional fragrance in a premium retail window. A passerby has only a few seconds. Make the bottle recognizable immediately, strong enough to stand on its own at the darkest point. Let one sweep of light lead the viewer from product to display edge to wall. Finish with a quiet, legible offer.

## Reference inputs

- [Project](../examples/aurel/campaign.json), [scene](../examples/aurel/scene.json) and [lighting](../examples/aurel/cues.json) describe the expected warm campaign. The generator names are implementation requirements. The kit includes no rendered photos or video.
- The [Golden Hour brief](../examples/briefs/golden-hour.json) should produce an equivalent composition after normalization. The [Blue Hour brief](../examples/briefs/blue-hour.json) deliberately changes the silhouette, copy and color.
- For an original demo, implement a small set of local illustration generators with transparent layers. Use a layered vector drawing or detailed Canvas paths, clipped gradients, asymmetric reflections, a readable cap, a softly grounded contact shadow and sparse deterministic texture. Keep approved client artwork unaltered. Never fetch artwork at playback.

## Art direction

Use a plum gradient over a dark stone stage with a soft horizon. Let the bottle's base touch the plinth at 71% of canvas height. The bottle is the sharpest object. Its glass should show beveled edges, amber liquid, thickness at the base and a controlled brass reflection. Keep the actual moving glint and contact shadow separate. Clip the glint against the active bottle alpha. The detached trail travels outside the bottle toward the right edge.

Reserve enough overscan to move the backdrop without revealing an empty strip. Motes behind the bottle are smaller and slower than a few soft foreground particles. Give them a periodic trajectory driven by frame number. Keep dust out of the wordmark. Use embedded or locally available fonts with clear usage rights, generous letter spacing and ivory copy. During the hero hold, keep the wordmark, headline and CTA readable at fit-to-screen scale.

The alternate campaign uses a rounded cool blue bottle, silvery cap, deeper navy set and pale light. Match its anchor and framing to the original while changing the outline enough to expose an incorrect mask. Prove both briefs run through one scene template. Use the brief's light color for cue tints and its intensity for the peak. Derive base colors and other levels consistently, keeping the sample warm values as the reference.

## Timeline for the default 30 fps campaign

Frame spans in this table include both displayed endpoints. Data intervals use an exclusive end. The 12-second loop has 360 distinct positions.

| Frames | Screen | Simulated wall | Inspection |
| --- | --- | --- | --- |
| 0–59 | Silhouette and name visible. A highlight forms. | Left side warms gradually. | At 0 the product and wordmark read even without light. |
| 60–149 | Highlight slides over the glass. Dust drifts. | A band moves across the top edge. | Pause at 120. Hide the bottle and check the stage. |
| 150–209 | The glint exits the glass. A separate trail reaches the right border at 180. | Right bloom peaks at 180. | Toggle the halo at 180. The on-screen trail stays visible. At 165 inspect the still-visible glass glint. |
| 210–299 | Hold “Golden Hour” and “Discover the collection”. | Low amber perimeter light. | At 255 compare both product variants and check text margins. |
| 300–359 | Ease back into the first composition. | Settle into the starting glow. | Inspect 345, 359 and 0 for a discontinuity. |

The source's `glintExit` marker controls the reflection endpoint, trail peak and right-side lighting peak. Shift it from 180 to 195 for the linking test. A delayed release may overlap the hero halo. Resolve by cue priority. Reset the timing afterward. All time references come from project data.

## Design review before delivery

At frames 0, 120, 180, 255 and 359 produce a labeled contact sheet with mock wall, revision and time outside the ad. Also inspect clean frames, especially the seam and the two silhouettes. Look for clipping, softened type, banding, false bloom in the video, stray shadows, backward light travel and marks left by the previous product. Record observations and changes. A contact sheet alone cannot establish smooth playback.

## Future interaction proof

At frame 120, hold time fixed. Sweep the simulated viewer from far left to far right. Move the backdrop slightly against the viewer, use a different speed for the foreground dust and shift the highlight within its mask. Keep the base and typography fixed. Increase simulated light gently with proximity. Clamp travel to available artwork. Reset to neutral and compare with the saved baseline. Do not alter the editable files or compiled video.
