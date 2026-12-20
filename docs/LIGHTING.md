# Environmental light and playback

## One track for multiple devices

Produce one RGB triplet per logical zone per video frame. The wall preview and hardware output should share the same evaluated colors. Draw the halo on an independent background canvas or overlay masked outside the display. Keep all environmental light, fixture outlines and calibration labels out of video capture. Simulate a diffuse wall reflection with smooth falloff. Add a switch to reveal the exact zone colors.

Use the viewer's perspective facing the display. Follow the perimeter clockwise from upper left. Define edge membership by zone center to avoid double sampling corners.

| Edge | Travel | Logical slots | Count | First byte in a frame |
| --- | --- | --- | --- | --- |
| Top | Left to right | 0–17 | 18 | 0 |
| Right | Top to bottom | 18–49 | 32 | 54 |
| Bottom | Right to left | 50–67 | 18 | 150 |
| Left | Bottom to top | 68–99 | 32 | 204 |

The portrait example uses 100 logical zones. Store uncompressed frame-major RGB8 without a header or padding. Frame stride is 300 bytes. At frame 180 the first triplet starts at byte 54,000. The first right-edge zone starts at byte 54,054. Frame 359 ends at byte 107,999. Reject tracks that differ from 360 × 100 × 3 = 108,000 bytes. Compute these quantities from the manifest for other campaigns.

## Generation rules

1. **Ambient.** Use the final decoded video after its color conversion. Sample an inward band of the active image along each edge. The reference depth is 0.04 of the dimension normal to that edge. Exclude known padding. Take a robust mean in linear light, preserving black instead of forcing a minimum level. Avoid pulling isolated hot pixels across the wall. Smooth with a repeatable short filter such as 1, 2, 1 divided by 4 across adjacent frames. Wrap the filter at the loop and clamp for a non-looping source. Never make direct seeking depend on playback history.
2. **Cinematic.** Begin with the authored base color. Evaluate time and spatial weights for each active cue in [cues.json](../examples/aurel/cues.json). A cue targets an edge or all edges over a normalized range in traversal order. Use zone centers, 0 ≤ from < to ≤ 1. Limit intensity to [0, 1].
3. **Hybrid.** Start with ambient instead of the authored base. Apply the same cue math. Sort by ascending priority, then ID, so higher priorities apply last. Use linear-light interpolation with weight equal to intensity × temporal envelope × spatial weight. Use `mix` and `smoothstep` by default. Convert to sRGB, clamp, then round once into RGB8. Keep device corrections out of the compiled track.

For fixed intervals, include `start` and exclude `end`. For a normalized, clamped progress value u, smoothstep is u² × (3 − 2u). Define a single testable cue vocabulary.

| Cue | Reference behavior |
| --- | --- |
| `fade` | Smoothly rise and fall over the reference interval, peaking midway. |
| `sweep` | Move the center along the edge from the start to the end of the target range. Give it a soft width and fade the leading and trailing ends in time. |
| `bloom` | Ramp from zero at peak minus attack to full at the marker, then return to zero by peak plus release. Feather spatial edges, keeping the central band at full weight. |
| `hold` | Fade in for the specified frame count, hold the level, then fade out over the final specified frames. |

At the reference right-edge peak, the two center zones should agree. Check the bloom envelope independently from the ambient image. The brightest pixel in other frames can legitimately exceed a cue. Validate all cue references and ranges. Never let smoothing shift the authored peak. Changing a light intensity alone must not change visual frame bytes.

## Physical mapping

Use this order for both a calibrated simulator and a physical adapter.

1. Interpolate within each edge from its logical centers to the installation's physical centers. Clamp to the first and last zone of that edge. Never smear across a corner.
2. Concatenate the resampled edges in canonical order. Denote the total slot count by N. For hardware LED index i, read canonical slot `positiveMod(physicalZeroSlot + direction × i, N)`. The 200-LED reversed sample starts at slot 199 and ends at 0. Use this convention for all wiring orientations.
3. Apply any per-channel gains once, clamp, then scale by the operator brightness fraction times the device ceiling. Cap each output channel at the integer floor of 255 times the ceiling. No effect, override or calibration command bypasses the cap. Keep gains and alternative color orders in the local device profile or controller configuration, without double correction.
4. Send one mapped frame to the selected sink. Never send real packets during preview by default. Keep the same package when changing installations. The screen orientation and physical wiring direction are distinct settings.

## Three clocks with clear authority

- **Editable preview.** Use one local monotonic playback origin and explicit seek frame. Draw and evaluate the halo for the same derived integer frame. On pause keep a stable frame and allow inspection. Offline rendering evaluates a requested frame directly.
- **Package review and kiosk.** Use the video frame's presentation timestamp. Prefer `requestVideoFrameCallback` and `mediaTime`. If unavailable, use the video's current media time on repaint. For the normalized constant-frame-rate video, use `floor((seconds + offsetMs / 1000) × fps + epsilon)` with a small tolerance for timestamp quantization, such as 0.0001 frame. Wrap using positive modulo for a loop. Otherwise clamp. The video itself stays on its own timeline. A positive offset selects a later lighting sample.
- **Controller.** The local service sends the newest selected frame. Ignore outdated playback epochs and old sequence numbers. The adapter must never advance an independent animation clock. A heartbeat may repeat a stable state when required. It may not step the timeline.

Invalidate stale callbacks and messages on seek, loop, source switch or restart. Skip missed frames. Resync after a stall. During physical pause or prolonged stall use a conservative idle or dim state with a bounded timeout. On stop or disconnect, send a best-effort blackout and document controller-side fallback. A failed controller must not stop the video.

## Transport boundaries

Use simulation until the hardware task. A local Bun adapter may send unicast DDP to a configured WLED controller on UDP port 4048. WLED does not act on optional DDP timecodes, so schedule output at the sender. Implement packet sizing, channel-byte offsets, correct ordering, sequence and final push using the published specification. Verify multipart reassembly with an independently checked local receiver. Do not infer real delivery from a successful socket write.

Direct binary WebSocket output to a compatible WLED build is an optional experiment. Avoid maintaining two network adapters unless the deployment calls for it. Verify firmware and browser constraints on the target system. Keep the optional path out of the MVP acceptance criteria.

Keep output unarmed at startup. Configure one operator-owned destination, exclusive session ownership, brightness limit, an always-available stop action and expiry on connection loss. Avoid rapid flashes. The simulated cap is a demonstration setting. Actual permissible brightness and electrical design depend on the installation.

## Technical references

Consult [WLED DDP and its linked protocol specification](https://kno.wled.ge/interfaces/ddp/), [WLED WebSocket input](https://kno.wled.ge/interfaces/websocket/) and [video frame callbacks](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback) when implementing the adapters. Verify physical latency by measurement.
