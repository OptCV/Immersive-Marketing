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

### As implemented (M3, `src/lighting/ambient.ts`, `src/lighting/cues.ts`)

- **Sampling input.** The package video is decoded with FFmpeg as BT.709 limited → full-range sRGB RGB24, so ambient light reflects the final encoded colors.
- **Band.** For each zone, the slice of the active image's edge it faces, `sampleDepth` (0.04) deep measured along the normal dimension of the active image; stride 2 px.
- **Robust mean.** Pixels go into a 64-bin luma histogram that also accumulates linear RGB; 10 % is trimmed from each end (partial bins prorated) and the rest averaged in linear light. A lone hot pixel has no effect; pure black yields exactly 0.
- **Smoothing.** `(prev + 2·cur + next) / 4` per zone in linear light over the whole track, wrapped for loops and clamped otherwise. It is computed once from the track, never from playback history.
- **Modes.** `ambient` = the smoothed sample. `cinematic` = cues over `baseColor`. `hybrid` = the same cue math starting from the smoothed sample instead of `baseColor`. One sRGB conversion and rounding into RGB8 at the end.
- **Asymmetric peaks in hybrid.** In the AUREL hybrid track the two central right-edge zones at frame 180 differ slightly (ambient includes the asymmetric trail end). The bloom envelope is verified separately in cinematic mode, where they agree.
- **Preview.** Layered sources preview the authored cinematic light (draft). Flattened sources preview an *estimated hybrid*: the same sampler on the displayed frame, without temporal smoothing.

## Physical mapping

Use this order for both a calibrated simulator and a physical adapter.

1. Interpolate within each edge from its logical centers to the installation's physical centers. Clamp to the first and last zone of that edge. Never smear across a corner.
2. Concatenate the resampled edges in canonical order. Denote the total slot count by N. For hardware LED index i, read canonical slot `positiveMod(physicalZeroSlot + direction × i, N)`. The 200-LED reversed sample starts at slot 199 and ends at 0. Use this convention for all wiring orientations.
3. Apply any per-channel gains once, clamp, then scale by the operator brightness fraction times the device ceiling. Cap each output channel at the integer floor of 255 times the ceiling. No effect, override or calibration command bypasses the cap. Keep gains and alternative color orders in the local device profile or controller configuration, without double correction.
4. Send one mapped frame to the selected sink. Never send real packets during preview by default. Keep the same package when changing installations. The screen orientation and physical wiring direction are distinct settings.

### As implemented (M4, `src/lighting/mapping.ts`, `src/player/media-clock.ts`, `src/devices/`)

- **Resampling** per edge in linear light between the two nearest logical zone centers, clamped to the edge; corners never blend.
- **Order:** LED *i* shows canonical slot `positiveMod(physicalZeroSlot + direction × i, N)` (reversed-200: LED 0 = slot 199, LED 199 = slot 0).
- **Output level:** `min(floor(255 × cap), round(clamp(byte × gain, 0, 255) × brightness × cap))` per channel; at a 0.25 ceiling nothing exceeds 63, whatever the gains.
- **Calibration patterns** (`testPattern`): *edges* (top red, right green, bottom blue, left white) and *travel* (one white point stepping clockwise).
- **Media clock:** frame = `frameAtSeconds(mediaTime, timing, offsetMs)` from `requestVideoFrameCallback` (fallback: `currentTime` on animation frames). The epoch advances on seek, loop wrap, offset or source change and after a stall; the device hub drops older epochs and old sequence numbers.
- **Stall** = playing with no presented frame for 1.5 s: the light dims to 30 % of the held frame, never flashes; it resynchronizes when frames resume. **Pause** holds the frame (a 1 s heartbeat repeats it; it never steps). **Stop** or closing the controlling window sends a best-effort blackout.
- **Transport:** one frame in flight, at most one waiting; a newer frame replaces the waiting one. Five consecutive failures stop sending and raise *Light output failed*; the video is never involved. Simulation uses an in-process receiver (`src/devices/simulator.ts`) with injectable delay and failure.

## Three clocks with clear authority

- **Editable preview.** Use one local monotonic playback origin and explicit seek frame. Draw and evaluate the halo for the same derived integer frame. On pause keep a stable frame and allow inspection. Offline rendering evaluates a requested frame directly.
- **Package review and kiosk.** Use the video frame's presentation timestamp. Prefer `requestVideoFrameCallback` and `mediaTime`. If unavailable, use the video's current media time on repaint. For the normalized constant-frame-rate video, use `floor((seconds + offsetMs / 1000) × fps + epsilon)` with a small tolerance for timestamp quantization, such as 0.0001 frame. Wrap using positive modulo for a loop. Otherwise clamp. The video itself stays on its own timeline. A positive offset selects a later lighting sample.
- **Controller.** The local service sends the newest selected frame. Ignore outdated playback epochs and old sequence numbers. The adapter must never advance an independent animation clock. A heartbeat may repeat a stable state when required. It may not step the timeline.

Invalidate stale callbacks and messages on seek, loop, source switch or restart. Skip missed frames. Resync after a stall. During physical pause or prolonged stall use a conservative idle or dim state with a bounded timeout. On stop or disconnect, send a best-effort blackout and document controller-side fallback. A failed controller must not stop the video.

## Transport boundaries

Use simulation until the hardware task. A local Bun adapter may send unicast DDP to a configured WLED controller on UDP port 4048. WLED does not act on optional DDP timecodes, so schedule output at the sender. Implement packet sizing, channel-byte offsets, correct ordering, sequence and final push using the published specification. Verify multipart reassembly with an independently checked local receiver. Do not infer real delivery from a successful socket write.

Direct binary WebSocket output to a compatible WLED build is an optional experiment. Avoid maintaining two network adapters unless the deployment calls for it. Verify firmware and browser constraints on the target system. Keep the optional path out of the MVP acceptance criteria.

Keep output unarmed at startup. Configure one operator-owned destination, exclusive session ownership, brightness limit, an always-available stop action and expiry on connection loss. Avoid rapid flashes. The simulated cap is a demonstration setting. Actual permissible brightness and electrical design depend on the installation.

### As implemented (M5, DDP)

- **Header:** 10 bytes. `0x40` (version 1), with `| 0x01` PUSH on the last packet of a frame only.
- **Sequence:** 1–15, incremented per packet, never 0.
- **Data:** type `0x0B` (RGB, 8 bits per channel; see D32 about `0x01`), ID 1, big-endian byte offset and length, at most 1440 data bytes per packet, unicast UDP 4048, no timecode.
- **Order:** LED bytes are R, G, B in LED order after mapping; alternative channel orders belong in the controller configuration.
- **Verification:** loopback only (`bun run test:transport`). The multipart test uses a 1000-LED strip, 3000 bytes in three packets, and reassembles byte-exact against an independent mapping. A successful socket write is not taken as delivery.

## Technical references

Consult [WLED DDP and its linked protocol specification](https://kno.wled.ge/interfaces/ddp/), [WLED WebSocket input](https://kno.wled.ge/interfaces/websocket/) and [video frame callbacks](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback) when implementing the adapters. Verify physical latency by measurement.
