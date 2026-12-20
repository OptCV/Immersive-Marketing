# M7–M9 · From the editor to the installation

## M7 · A live edition that can fail gracefully

The v1 playback directory remains a supported commercial deliverable. A screen with no camera or a modest GPU can show the approved film and synchronized lights. Keep v1's strict reader and exact file set. M6 renders the actual model into that film. M7 adds a second optional distribution format for live interpretation. Preserve one content master.

### T16 · Package and capability contract

Build a versioned live envelope with a unique ID and a manifest that cannot be mistaken for v1. Use a portable, closed list of allowed scene operations. Avoid serializing renderer classes or importing executable JavaScript. Include these contents in the live edition.

| Member | Use |
| --- | --- |
| `live-manifest.json` | Format major and minor, compatible reader, required features, default variant, dimensions, timebase, budgets and integrity list |
| `runtime/scene.json` | Validated scene operations, named markers and active template IDs |
| `runtime/behaviors.json` | Declarative, bounded input bindings and gesture policies referencing known IDs |
| `runtime/assets/` | Approved GLBs, optimized backgrounds, local fonts, transparent assets, thumbnails as needed |
| `runtime/lighting/` | Per-variant base tracks plus approved parameters for live accents |
| `fallback/` | Independently valid, unchanged four-member v1 directory including manifest, MP4, lighting track and poster |

Include sizes, types and content hashes for members and validate relative paths before activation. Retain a separately transferable v1 export for old players. Never give an old player the outer directory. Keep original design files, raw camera frames, device locations, secrets, AI instructions and service code out of the package. The two editions must be built from the same saved revision. Verify that the source directory and internet can both be unavailable afterward.

### T17 · Live player and recovery

Stage an incoming package beside the last working one. Validate file integrity, runtime version, WebGL capability, known effects, shader readiness, memory limits, supported video decoding and fallback readiness before switching. If a new transfer is corrupt, retain the last active package. If a valid package is too demanding, select its validated fallback. Do not silently grant capabilities for an unsupported version.

The live player reuses the same pure evaluator, 3D adapter and compositing order as Studio. Advance an authored frame from a monotonic start. Use input timestamps independently. The fallback player uses actual presented video time. On a transition, switch visual and lighting ownership together. Cancel the old epoch, clear queued frames and map the current authored time when possible. If the live scene has selected a different variant, make a short neutral fade into the approved default fallback. Do not carry Blue accents onto a Gold film.

Implement an explicit state sequence such as `preflight → live → fallback → operator retry`. An absent or denied camera can return the ad to autonomous animation. A lost GL context, recurring resource error or sustained render failure sends it to video. A failed LED adapter leaves visual playback intact. Stale inputs must expire. Prevent a broken device from triggering an infinite restart loop. Keep diagnostics outside the audience view.

### T18 · Physical lighting and timing

Use the current frame's approved base track for the active variant. Apply a bounded directional accent using the **same evaluated state** as the visuals. Convert to linear light before mixing. Then resample for the device and apply its gains and ceiling exactly once. Keep the visual product's studio lighting independent of the physical strip.

If M5's server accepts only package and frame IDs, preserve that design. Add a versioned command for active package, epoch, sequence, frame index, allowlisted variant, normalized accent position and bounded mix. Let the local service validate and calculate the final colors using the shared pure function and local limits. Keep a single authorized sink. Never allow the browser to pick an arbitrary destination or bypass output bounds. Choose a dim expiry action, avoid rapid flashes and time out abandoned leases. Test using loopback first. F01 remains independent of software checks.

For the first live deployment, prefer the precomputed base plus this overlay to full-resolution per-frame image reads. If future scenes change the entire environment, profile low-resolution GPU edge sampling separately. Keep the video clock, runtime behavior and sensor cadence decoupled.

### Suggested measured targets

These are initial engineering goals, subject to the actual player and installation. At 30 fps a frame is about 33.3 ms. Start with 1080 × 1920. Measure p50/p95 frame time, missed presentations, peak memory, warm-up, input-to-display response and failover time. Target p95 render work below 30 ms and under 1% missed presentations over a ten-minute controlled run. Aim for a warm camera-to-screen p95 under 150 ms and fallback within two seconds. Measure visible response separately from software timestamps. A development workstation cannot certify a customer's mini PC.

If overloaded, prioritize legible text and playback. Lower internal 3D resolution, reduce particles, cap pixel ratio or choose a lighter material preset. Then use the approved fallback. Attempt 4K only after profiling an actual target. Record hardware, browser, resolution, duration and percentiles.

## M8 · One camera and no campaign rewrite

### T19 · Pose first

Add one opt-in local camera provider behind the already-tested adapter. Require operator action in an appropriate secure context. Request video only. Show explicit start, stop, permission denied, disconnected, warming and tracking states in the operator UI. Stop tracks and release buffers when disabled. Store calibration, not raw visitor images. Do not infer identity, demographics, attention or emotions. Keep model, WebAssembly and runtime paths local and versioned. Verify model and asset licensing before commercial distribution.

Use MediaPipe Pose Landmarker as a starting point for upper-body presence and lateral position. Begin around 640 × 480 at 12–15 inference attempts per second and measure. Video inference can run synchronously. Prefer a worker and at most one inference in flight, discard stale frames and release transferred objects. Keep the latest stable state available to playback. Test on the specific browser, GPU and camera. If a worker integration is infeasible on a target, document and measure the alternative before release.

Calibrate in the installation, aiming the camera at the walk-up region. Record capture orientation, mirror convention, usable crop and display rotation. Prefer a shoulder midpoint, using only confident observations. Transform x and y into the screen coordinate system exactly once. Determine whether a physical step to audience-right should produce product movement toward that viewer and test it at the venue.

Relative proximity can use apparent shoulder width divided by frame width. Calibrate a far and near sample. Compute `clamp((observed − far) / (near − far), 0, 1)` only with a sufficient denominator. If calibration is invalid, hide this behavior or use a simpler presence trigger. Body size, turning and occlusion affect this estimate. Treat it as a coarse control rather than meters, eye gaze or a safety signal.

Suggested tunable filters include 250 ms stable presence, 500 ms stable group count, a short hold for missed detections and neutral return within about 800 ms of lost confidence. Smooth continuous positions with a time-based filter. Keep stale detection from leaving the product stuck. Configure a detector capable of at least two poses if group mode is enabled. A one-person configuration cannot establish that the scene is empty of other people.

### T20 · Gestures after stable presence

Start with a wrist raise and one deliberate horizontal swipe. Use elbow, wrist and shoulder landmarks before adding a hand model. Require continuity, minimum confidence, a deliberate displacement relative to the shoulder span and a clear rearm condition. Tune with natural walk-bys. Use Hand Landmarker for fingertip or palm-level effects after measuring its added load. Specify hand direction from audience coordinates. A slow walk across the frame must not count as a swipe.

Keep all meaningful reactions in the same reducer tested at M6. Pass gestures once, keep personal gestures disabled in group mode and choose neutral behavior for ambiguous tracking. An optional future head orientation value can influence a virtual spotlight or parallax. It cannot establish what object a person looked at. No gaze, identity or permanent visitor identifier is needed.

Run synthetic tests first. Physical approval includes controlled lighting changes, passersby, occlusion, two people, seated and standing viewers, stopping and unplugging the camera, denial and restart. Use consented operator testing. Keep venue-specific privacy, permission, notices and accessibility review separate from the software checklist. Avoid recording identifiable test subjects.

## M9 · A spatial feasibility study

### T21 · Perspective before sensor count

Start with an internally rendered virtual window and a manually controlled head position. Measure the visible display width and height. Establish a display-centered coordinate frame, the location of the observer relative to the screen and the transform from any tracking sensor into that frame. Use an off-axis perspective camera tied to the screen corners. A background pan, bottle yaw and viewer-relative perspective are three different effects.

Test a rendered near object and a far object against physical calibration marks. Walk laterally and in depth. Record edge alignment drift, latency, valid viewing volume and loss behavior. Use an ordinary centered projection in group mode. One conventional flat screen generally offers one geometrically correct tracked viewpoint at a time.

### T22 · Only add cameras for a measured problem

If a single sensor fails due to occlusion, field of view or depth error, compare revised placement, an appropriate depth sensor and a second calibrated camera. Record the improvement per added device. Multi-camera work requires calibration, alignment in time, common coordinates, confidence handling and maintenance. A four-camera arrangement is an experiment after evidence, never a dependency of a standard campaign.

## Primary implementation references

- [Three.js renderer capabilities](https://threejs.org/docs/pages/WebGLRenderer.html)
- [MDN video frame callbacks](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback)
- [WLED DDP](https://kno.wled.ge/interfaces/ddp/)
- [MDN camera permissions and secure contexts](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
- [Pose Landmarker web guide](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker/web_js) and [synchronous JavaScript API](https://developers.google.com/edge/mediapipe/api/solutions/js/tasks-vision.poselandmarker)
- [Hand Landmarker web guide](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js)
