# One behavior system for simulated and camera input

## Separate state, events and time

A value like x describes where a visitor is now. A swipe describes something that happened once. If you use a boolean held high for a swipe, a 30 fps scene may change products every frame. A simulated visitor should follow exactly the same rules as a camera observation after normalization.

Preserve the existing `present`, `x` and `proximity` API where used. Add a typed envelope in an adapter or extend the existing types compatibly. For the standard demo, use these concepts.

```ts
type ViewerState = {
  present: boolean
  count: number
  x: number
  y: number
  proximity: number
  confidence?: number
}
type Gesture = "swipeLeft" | "swipeRight" | "raise"
type InteractionPacket = {
  session: string
  seq: number
  tMs: number
  state: ViewerState
  gesture?: Gesture
}
```

Use monotonically increasing session-relative milliseconds and a sequence number. Treat the leading edge of a gesture as an event. Reject stale sessions, nonfinite or invalid samples and duplicates. Coalesce continuous position updates. Keep at most a small bounded list of recent one-shot events. Do not re-emit gestures when the scene repeats. A new input owner starts neutral and clears any previous owner's timers.

Use the existing campaign frame for authored animation. Use the interaction clock for dwell, debounce, smoothing and event effects. While paused at frame 120, redraw on interaction without advancing the ad. For a supplied trace, consume explicit times. For clean export, send no viewer input or transient state. Hard reset clears history immediately. Natural departure can ease visuals back over about 400 ms.

## M6 control design

Add a source-preview control labeled **Simulate viewer**. Leave it off initially. When active, focus the preview, show a compact live readout and give the operator a reset button. Allow keyboard-only testing of the same behaviors.

| Input in focused simulation | Normalized meaning | Visual verification |
| --- | --- | --- |
| Pointer moves over the simulated screen | x and y from the fitted content rectangle, clamped to 0–1 | Background and foreground move at separate depths. |
| A / D and W / S | Move left or right and up or down in 0.05 steps | The bottle rotates on x. The highlight follows y. |
| Wheel or + / − | Move nearer or farther in 0.05 steps | Light mix and call to action respond to proximity. |
| P or presence switch | Toggle zero or one visitor | Debounced entry or a return to authored idle. |
| Q / E or horizontal drag | Swipe left or right | Change one complete variant when eligible. |
| H | Hand raise | One soft shimmer, never a repeated flash. |
| G | Toggle one and two visitors | Center the product and suppress personal gestures with two visitors. |
| R or Reset | Clear session state and return to the initial variant | Same scene frame and original neutral appearance. |

A/S/D/W and Q/E apply only in the focused simulator. Do not bind editor transport arrows, Space or Home to viewer motion. Never capture browser zoom gestures. Do not process commands in editable fields, after focus loss or while modifier keys are held. Ignore autorepeat for discrete commands. Show an explicit leave control so moving to a side panel does not accidentally end the demonstration. Preserve ordinary drag placement when simulation is off.

For a pointer drag, use the start and end positions in the fitted screen. As an initial tuning choice, require at least 25% horizontal travel within 600 ms, with horizontal change at least twice vertical change. Register on release, then rearm. Expose accessible buttons as alternatives. Normalize directions from the audience's perspective once. Test a portrait installation with a known point on the right.

## Reference behavior

Use the values in [interaction.json](../examples/interaction.json) for the AUREL fixture. They are product design choices. Clients may use bounded presets. Keep application and campaign data separate.

| State | Rule | Scene reaction |
| --- | --- | --- |
| Idle | Stable count of zero | Authored fallback product, normal timeline, neutral input. |
| Present | One person outside near range | Constrained tracking and subtle parallax. Show a hint if appropriate. |
| Near | One person crosses 0.65, stays near until 0.45 or below | Reveal the CTA without moving the wordmark. Enable swipe and hand raise. |
| Group | At least two stable visitors | Keep the current product, center it, cancel personal effects and suppress gestures. |

Evaluate group and absence before gesture logic. A swipe or raise is eligible only when **both** the previous and current states are near. This prevents a tracking change from selecting a product during entry. Use one shared 800 ms cooldown for both swipe directions, measured from the last accepted swipe. Keep a separate 1,500 ms cooldown for a raise. The shimmer lasts 600 ms on the interaction clock. Do not restart a cooldown for a rejected event. The reference sets group on stable count, which means the sensor adapter must remove raw jitter before sending it.

Gold and blue form a circular list. An accepted right swipe advances one slot. Left goes back one. Preload the next subject and switch model, mask, light tint, palette and CTA as one validated update. If a replacement fails, hold the last complete variant. Use a brief transition once loaded. Avoid changing the underlying saved campaign. Leaving restores the authored default. Reset additionally clears diagnostic counts.

### Mappings for one active visitor

Use normalized x from the audience's left (0) to right (1). Center is 0.5. y starts at the top. Proximity is dimensionless, increasing toward the display. The trace uses logical target values before optional visual smoothing.

- Set `u = 2 × x − 1`. Add `18 × u` degrees of subject yaw to authored motion. Clamp final orientation to the preflighted safe interval, initially ±24°. Convert degrees to radians only at the renderer boundary. At frame 120 keep authored yaw zero so expected total yaw matches the trace.
- For the example, offset the background by `−0.025 × u` canvas widths and nearer dust by `+0.05 × u`. Clip to actual overscan. A vertical displacement may move the specular accent slightly but never detach it from the active mask.
- Drive a restrained wall accent toward the same side using the selected variant color. Maximum blend is `0.25 × proximity` before the final device limits. On group or absence, turn off the directional component. The clean video stays unaffected.
- Let the registered hero asset change on swipe. Keep typography aligned to the safe zone. Let a raise trigger a short light ribbon or particles. Leave audio disabled. If later requested, add an independently muted cue track and single-shot policies.

## Record and replay

[viewer-trace.json](../examples/viewer-trace.json) contains 18 synthetic, post-filtered samples. Rows represent already stabilized input. Missing y is 0.5. Map `count > 0` to presence. The event `none` is empty. The control `reset` is a local simulator action. A replay advances explicit interaction time with the source frame fixed at 120. Do not feed the trace into camera filters a second time.

[expected-replay.json](../examples/expected-replay.json) specifies logical state immediately after each row. Yaw is the viewer contribution in degrees. `changed` counts an accepted swipe on that row. `swaps` is cumulative until reset. Natural return to gold on exit does not count as a swipe. Compare after rounding yaw to three decimal places.

| Time | Expected outcome |
| --- | --- |
| 800 ms | Near, Gold, −9° |
| 1,000 ms | Still near at 0.56, Gold, +9° |
| 1,300 and 1,390 ms | Blue selected exactly once |
| 1,650 and 1,810 ms | One continuous shimmer with no restart |
| 2,500 and 3,000 ms | Retain Blue through group mode and a re-entry swipe |
| 3,500 and 3,950 ms | Switch to Gold once and ignore the quick opposite swipe |
| 4,500 ms | Third accepted switch, returning to Blue |
| 4,900 and 5,550 ms | Authored Gold on departure, then zero diagnostic counts after reset |

Run [the independent fixture check](../examples/check-reference.mjs) before development. Add your own tests against the real Studio reducer, the visible browser result, timeouts, focus loss, threshold noise and repeated loop boundaries. The example script intentionally omits raw detection filters, GPU rendering, live hardware and access to application internals.
