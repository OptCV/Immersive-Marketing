# Designer guide · M2–M3

How to make a new campaign from the reusable `fragrance-window` template, edit it safely, keep the original intact, and export it for playback.

## Start the Studio

```powershell
bun run demo            # http://127.0.0.1:4317/
```

The Studio opens the read-only **AUREL · Golden Hour** reference. Nothing you do to the reference can change it: hide, solo and the marker experiment are temporary.

## Three ways to get an editable project

| Want | Do |
| --- | --- |
| Rework the reference | **Duplicate to edit** in the inspector, or **Projects → Duplicate to edit**. |
| A new campaign from a brief | **Projects → New from template**. Load a sample brief, change the fields, choose portrait or landscape, **Create project**. |
| A brief from a script | `bun run create-ad .\examples\briefs\blue-hour.json` (add `--canvas 1920x1080` for landscape). It validates first and creates nothing if the brief is wrong. |

Projects live in `workspace\projects\<id>\` next to the app, outside `examples\` and outside version control. Each save is a new immutable revision. Set `$env:IMMERSIVE_WORKSPACE` to keep them elsewhere.

## The brief

Copy this, fill it in and save it as a `.json` file. Comments are not allowed in JSON; the notes below the block explain each field.

```json
{
  "template": { "id": "fragrance-window", "version": 1 },
  "title": "",
  "id": "",
  "artwork": "faceted",
  "wordmark": "",
  "headline": "",
  "cta": "",
  "palette": { "back": "#000000", "glass": "#000000", "metal": "#000000", "light": "#000000", "type": "#FFFFFF" },
  "lightIntensity": 0.5,
  "glintExit": 180
}
```

| Field | Meaning and limits |
| --- | --- |
| `template` | Must be `fragrance-window` version `1`. Unknown templates are refused. |
| `title` | Display name, 1–120 characters. |
| `id` | Project id: lowercase letters, digits and hyphens. If taken, `-2`, `-3`… is added. |
| `artwork` | Built-in product silhouette: `faceted` or `round`. Replace it with your own image later (below). |
| `wordmark`, `headline`, `cta` | Literal copy (40, 80 and 120 characters max). Shown as typed; never interpreted. |
| `palette.back` | Set and background tone. |
| `palette.glass`, `palette.metal` | Product glass/liquid and cap colors (built-in bottles). |
| `palette.light` | Light color: glint, trail and every wall-light cue. |
| `palette.type` | Lettering color. Keep strong contrast against `back`. |
| `lightIntensity` | Peak strength of the right-wall bloom, 0–1. Other light levels scale from the AUREL reference (0.55). |
| `glintExit` | Frame (151–299) where the glint leaves the glass, the trail reaches the right edge and the wall peaks. 30 frames = 1 s. |
| `canvas` *(optional)* | `{ "width": 1920, "height": 1080 }` gives the landscape layout. Omit for portrait 1080 × 1920. |

The two samples in `examples\briefs\` are the reference: Golden Hour reproduces the AUREL source exactly; Blue Hour changes the silhouette, copy and colors through the same template.

## Editing

Select a role or element on the left, then change values in the inspector on the right. Each change is validated before it is applied: an impossible value (for example a font size of 5, or a marker that would put two keyframes on one frame) is refused with the reason, and nothing changes.

- **Copy and layout** · Branding elements: copy, font size, typeface, color slot, position. Product: position, anchor, box, scale, rotation.
- **Colors** · Select **Campaign settings** at the top of the roles list to edit the title and palette.
- **Light** · Select a cue under Environmental Lighting to change its color, intensity, priority, timing or range.
- **Timing** · Select the `glintExit` marker chip. One value moves the glint exit, the trail and the wall peak together.
- **In saved output** · Unticking it removes an element from the saved ad. The eye and solo buttons on the left are only for inspection and are never saved.
- **Undo / Redo** · Buttons or Ctrl+Z / Ctrl+Shift+Z (Ctrl+Y). Text fields keep their own undo while you type.
- **Save** · Button or Ctrl+S. The toolbar shows *Unsaved changes* until you save; closing the tab asks first. **Revert … to saved** restores one element.

## Replacing the product

Select **hero** (Subject), type a **Credit** (source or license), then choose a file under **Import product image**.

- PNG with transparency works best; JPEG and WebP are accepted. Up to 20 MB and 8192 px per side. SVG, GIF and other formats are refused.
- The image is fitted inside the product box without stretching and stands on the same base point, so the shadow, glint and trail follow the new outline. An image without transparency is accepted with a warning: it shows as a rectangle.
- The unchanged original is kept in `originals\` with a note (credit, original name, checksum); the project uses a separate working copy in `assets\`.
- To go back, choose a built-in bottle in the **Product** list, or Undo.

## When two windows edit the same project

Saving never overwrites newer work. If another window saved first, you will see **Not saved. This project was saved elsewhere.** Choose **Save my version as a copy** (keeps your edits as a new project) or **Open the latest revision** (discards them).

## Checking a source from the command line

```powershell
bun run validate-ad .\examples\aurel
bun run validate-ad .\workspace\projects\aurel-blue
```

Errors name the file, element and field, for example `scene.json · reflection · subjectId refers to missing element hero`.

## Exporting a package

Save first: an export always uses the **saved revision** shown in the Export dialog, never unsaved edits.

1. **Export** in the toolbar. Choose the lighting: **Hybrid** (recommended: light sampled from the rendered video plus your cues), **Cinematic** (only your cues) or **Ambient** (only the video's edges). **Final** quality for delivery, **Draft** for quick checks.
2. **Export package**. Progress shows each step (capture, verify, sampling, poster, proofs). **Cancel export** stops it; nothing is published and earlier packages are untouched. AUREL takes about 80 s at 1080 × 1920. After a cue-only change the video is reused and an export takes a few seconds.
3. Review the result in the dialog: the **clean exported video** (no simulated wall light), the poster, the **approval sheet** (the simulated wall at 0, 4, 6, 8.5 and 11.97 s, labels outside the ad), the files with their checksums and the **location** (Copy path). Every package stays listed and is never overwritten.

From PowerShell: `bun run build-ad .\workspace\projects\<id> --lighting hybrid` and `bun run inspect-ad <package folder>`. A package is exactly `manifest.json`, `video.mp4` (silent, 30 fps), `lighting.rgb` and `poster.webp`; the approval sheet is in `workspace\proofs\<package-id>\`.

## Importing a finished video

**Projects → Import finished video**: choose an MP4 or MOV (up to 120 s, 500 MB), a title and a credit, and how to fit it:

- **Contain** shows the whole picture with black padding. The padding is never sampled for light.
- **Crop** fills the screen and cuts the edges.

The result is a **flattened** project. Its layers cannot be separated, so the product, text and effects cannot be hidden or replaced, and nothing behind the product is reconstructed. You can add wall-light cues, preview the estimated light (taken from the video's edges) and export. The original file is kept unchanged and the audio is dropped (playback is silent).

## Previewing a viewer (interaction preview)

**Simulate viewer** in the bar above the display (see *Simulating a viewer* below) simulates a person in front of the screen, for planning a later camera-driven edition. Pause on a frame (AUREL: frame 120), then move **x** (left ↔ right) and **near** (distance).

- The far backdrop shifts slightly against the viewer, the front dust moves more than the back dust, and the glint slides within the bottle's outline. The product, its shadow, the plinth and all text stay fixed, and the backdrop never moves far enough to show an edge.
- Coming nearer raises the wall light gently (at most +35 %; device brightness caps still apply).
- **Reset** (next to the sliders) returns exactly to the authored frame. The viewer is preview-only: it is never saved, never marks the project as changed, never appears in the clean screen and never reaches an export.

## Simulating a viewer (M6)

**Simulate viewer** (above the display) starts a simulated visitor. Focus moves to the stage, and a panel with a live readout appears above the Inspector. Time stays frozen while you work: pause on a frame (AUREL: 120) first.

- **Over the screen**: move the pointer for position; use the wheel to come nearer or step back; drag sideways quickly (at least a quarter of the width within 0.6 s) to swipe.
- **Keys, while the stage has focus**:

  | Key | Action |
  | --- | --- |
  | A / D | move left / right |
  | W / S | move up / down |
  | + / − | nearer / farther |
  | P | visitor present or absent |
  | G | one or two visitors |
  | Q / E | swipe left / right |
  | H | raise a hand (one shimmer) |
  | R | reset |

  Space, the arrows and Home keep their transport meaning, and typing in a field never moves the visitor.
- **Buttons**: the panel has the same actions plus **Leave**, so moving to a side panel never ends the demonstration.
- **Near**: crossing 0.65 reveals the call to action; you stay near until 0.45.
- **Gestures**: a swipe or raise only counts when the visitor was already near. With two visitors the product is centred and gestures are ignored. **Reset** returns exactly to the authored frame.
- **Replay trace…** loads a recorded trace (JSON) and steps through it with its own times. The table shows the state after each row.

The simulation is never saved and never reaches an export.

## Interactive campaigns with 3D products (M6)

**Projects → New interactive campaign** takes an interaction binding (for example `PostM5/examples/interaction.json`) and one GLB per variant (`aurel-gold.glb`, `aurel-blue.glb`). Each model is checked, hashed and copied into the project with a neutral still for computers without 3D. The original files are not needed afterwards. The hero becomes a 3D subject. Gold and Blue become variants: each switches the model, palette, headline, CTA and light colors together.

- **Select the hero** to see the model facts and its still fallback. You can set the initial orientation, the turn range (±24° by default) and the authored turn (−6° → +6°), replace the model, or reset the transform.
- **Campaign settings → Variants** shows each variant. **Make default** chooses the one that exports and the neutral preview show; it counts as an edit until you save.
- **Exports** are ordinary packages (video, lighting, poster) that include the real 3D motion of the saved default. They play in any existing player.
- **Film + live edition** (Export → Edition) also publishes a live edition: the scene, both products, their light and the interaction rules, with this film inside as its fallback. The live player runs it in real time and reacts to viewers; the saved default is what plays with nobody in front of the screen. It takes longer, because each extra product's light is sampled from its own frames (about 2.5 min for AUREL in hybrid mode).
- **Model policy**: GLB 2.0, self-contained, static meshes with normals, opaque or cut-out materials, at most 10 MB and 100,000 triangles. Files that break it are refused with the reason. Without WebGL the preview shows the still with a notice, and exporting needs WebGL.
- **Existing 2D projects** stay version 1. Use **Save as interactive copy** in campaign settings to start using these features on a copy.
