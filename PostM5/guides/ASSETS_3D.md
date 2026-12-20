# A practical 3D production workflow

## Design the reuse boundary

The six roles describe each component's job. The representation says how the renderer draws it. An existing hero can use an image, a procedural bottle or a 3D model while keeping the same stable ID, animation targets and layout. A seventh “3D” role would make every product-specific rule ask two questions.

| Role | First AUREL treatment | Additional support when justified |
| --- | --- | --- |
| Background | Overscanned 2D set behind the hero | Panorama or real room geometry for calibrated perspective |
| Atmosphere | Deterministic foreground and background particles | Batched particles with real depth testing |
| Subject | One local GLB in the existing hero slot | Animated clips, product families, multiple interacting objects |
| Visual effects | Alpha-bound light glint, contact shadow and detached trail | Occluded particles, specular sweeps and material variations |
| Branding | Accurate wordmark, editable headline, CTA in display coordinates | Localized copy and approved offer variants |
| Environmental lighting | Compiled base plus bounded interaction overlay | Venue-specific spatial zones after calibration |

Keep printed packaging attached to the model. A physical label should rotate. A promotional overlay should remain readable. Preserve layers even if the display receives only a rendered MP4.

## Asset intake and art direction

1. **Qualify the request.** Ask what motion exposes unseen sides. A mild background shift needs a clean background and alpha cutout. A controlled multi-angle reveal can use photographed angles. True rotation needs geometry or equivalent authored coverage. Never fabricate unseen portions of a regulated product label.
2. **Request the right source.** Prefer approved CAD or product meshes plus packaging vectors, dimensions, finish references and a color proof. If absent, collect front, side, rear, top and three-quarter photos with a scale reference. Use a controlled modeling pass for reflective bottles. Plan a 2D fallback when only one view is available.
3. **Keep a production master.** Preserve raw material and an editable Blender project. Model the base, body, cap, trim and attached label separately. Remove helpers, hidden geometry, embedded cameras and lights from delivery. Keep the artist's studio rig separately from the runtime assets.
4. **Prepare delivery.** Work in meters, align the base center to the origin, orient the exported asset Y up and front toward +Z. Apply transforms on a copy. Check normals, silhouettes, UV seams, bevels and front-facing label at the smallest display size. Preserve authoritative product colors and validate packaging at the maximum permitted turn.
5. **Produce derivatives.** Begin with a self-contained glTF 2.0 binary GLB and a clean transparent PNG fallback with identical framing, plus thumbnails for inspection. Keep any high-resolution masters out of the display package. An optional web-optimized derivative can use compression once its offline decoders and visual impact have been tested.
6. **Verify.** Run the Khronos validator locally, retain errors and warnings with the asset revision, inspect front and both end orientations, and measure actual device startup time. Register the approved content by immutable hash or revision. Replacing the subject should preserve the campaign anchor, dependent masks and track references.

### First import policy

For the first pilot support static triangle meshes with normals, PBR metallic/roughness materials and embedded PNG/JPEG textures. Allow opaque and cutout rendering. Defer transparent glass, complex transmission, skinning, morphs, arbitrary extension packages, decoder-dependent compression and animation clips until separately tested. A file can be valid glTF and still exceed this product's supported profile. Show the exact failing condition and remediation.

Use proposed starting budgets per product, configurable with measured evidence. Begin with 10 MiB compressed bytes on disk, 100,000 triangles, 24 material primitives, eight textures, 2,048 pixels per side and 64 MiB estimated decoded texture memory including mipmaps. A single 2,048 × 2,048 RGBA8 texture needs 16 MiB before mipmaps. Account for both loaded variants, render targets and browser copies. Publish limits as studio policy, never as universal GLB limits. The bundled models are much smaller and use no texture images.

Before the browser loader runs, validate byte size, actual GLB header/version, chunk lengths, buffer ranges, node count/depth, image dimensions, reference bounds, malformed paths and required extensions. Cap aggregate decoded resources. Explicitly reject unresolved buffers, external URIs, arbitrary data URIs, unrecognized resource extension paths and extras that request execution. GLB can carry external references. Use a constrained resolver and keep any network requests disabled for model subresources. Local review should not upload a client's confidential product.

## Extend the source format carefully

Retain all v1 readers. If the source schema is already strict, use a new source major version or another explicit capability boundary. Migrate via “Save as interactive copy”. A v1 project with no new features should retain its existing structure. A new source may still compile to a valid legacy playback package. Versioning the source and versioning playback are independent decisions.

Illustrative element only. Map fields to the real project and validate them. The registry, not this object, resolves the asset bytes.

```json
{
  "id": "hero",
  "role": "subject",
  "kind": "model3d",
  "assetId": "bottle-gold",
  "fallbackAssetId": "bottle-gold-cutout",
  "anchor": [0.5, 1],
  "position": [0.5, 0.71],
  "box": [0.52, 0.48],
  "fit": "contain",
  "mount": { "pivot": "base-center", "front": "+Z", "up": "+Y" },
  "view": { "projection": "orthographic", "rigId": "soft-product" },
  "yawLimitDeg": 24,
  "z": 30,
  "visible": true
}
```

A creative GLB, a still fallback for one object and the full approved video fallback serve three separate jobs. Generate the still from the neutral model during import if the designer has no approved cutout. A clear preview warning is acceptable if GPU support is absent. Do not approve a still substitution as a successful 3D motion render.

## Compositing without a rewrite

Start with one transparent 3D product pass. Keep the existing engine responsible for evaluating the entire frame. Let a renderer adapter consume its product transform. Use Three.js with GLTFLoader and WebGLRenderer if supported. Lazy-load it for 3D sources. Retain the 2D route when the device has no viable WebGL 2 context.

1. Evaluate the current scene frame, stable IDs, activation, keyframes, neutral or simulated input, variant and lighting intent. The output is serializable drawing instructions. No Three.js objects are required in the pure evaluator.
2. Draw the set, rear particles and shadow in their original z order. Load the product into a parent pivot, preserve its aspect ratio, center its base and measure the largest projected bounds over the allowed turn. Fit once to that envelope. Never auto-fit each frame or the product will pulse.
3. Render the product to an alpha-capable WebGL surface with a stable orthographic camera, soft key and rim plus fill or a locally packaged reflection environment. Use a fixed camera and move the pivot. Draw the 3D surface into the main composition at the subject slot during the same render step. Keep transparency clear around the product. Avoid GPU readback in the normal interactive path.
4. Use its actual visible silhouette for clipping highlights. Keep a contact shadow on the plinth. Use the detached trail separately. Draw foreground particles and marketing copy last. Do not composite the wall halo onto this canvas. A simple 2D stack has no shared depth buffer across passes. Move elements into a common 3D pass only if they need mutual occlusion.
5. Maintain one color conversion from linear rendering to display sRGB. Handle premultiplied alpha consistently. Test against black, white, checkerboard and the approved stage. Verify clean edge pixels and type after the encoder converts to video.
6. Avoid a second animation loop. Resolve the frame pose directly, waiting for assets, fonts, shaders and the render to finish before capture. If clips are added later, set absolute mixer time, validate loop behavior and pin the three.js release. Dispose GPU resources when replacing models or closing projects. Ignore old async completions and manage shared resources with clear ownership.

### Baked authored motion

For a restrained first test, use an authored turn of −6° at frame 0, 0° at 120, +6° at 180, 0° at 255 and −6° at the virtual loop boundary 360. Use eased segments. Frames exported are 0 through 359. The simulation adds at most ±18° before a ±24° final clamp. With the shot paused at 120 the result is easy to compare against replay. Do not use a spring driven by wall-clock time for baked poses.

Render the real model in the exact browser capture environment used by the builder. Compare frames 0, 120, 165, 180, 255 and 359. If physical GPU access differs across headless and interactive sessions, test supported software rendering or a controlled capture process and report render cost. Pin the configuration used for approval. Avoid claims of pixel-identical output across unrelated GPUs.

### Further production references

Use [Khronos glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html), [the Khronos validator](https://github.com/KhronosGroup/glTF-Validator), [Blender export documentation](https://docs.blender.org/manual/en/latest/addons/import_export/scene_gltf2.html), [GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html), [WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html) and [AnimationMixer](https://threejs.org/docs/pages/AnimationMixer.html).
