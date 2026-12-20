# Designer guide · M2

How to make a new campaign from the reusable `fragrance-window` template, edit it safely and keep the original intact. Rendering and export arrive in M3; this guide covers the source preview.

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
