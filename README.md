# Immersive Studio

**Velazquez Dev · Web application for producing illuminated digital signage**

A creator prepares a layered ad in a browser. A local builder renders it and calculates the light for the wall around the monitor. The display runs the approved package offline. The editable layers stay available for new products, new campaigns and future interactive scenes.

The repository holds the implementation instructions, the reference data and the application code (`src/`, `tests/`, `scripts/`). The AUREL artwork is generated procedurally; no photos, video or remote assets are used. [STATUS.md](STATUS.md) tracks what has actually been built and verified. As the application grows, keep this page current with working commands and prerequisites.

## Start a new project

1. Extract the ZIP. Open the inner `Immersive_Studio` directory as the project root in Codex or another coding agent with file and terminal access. Use the directory containing [AGENTS.md](AGENTS.md). You can rename the directory.
2. For an existing project, merge the instructions and files deliberately. Preserve the current README, agent rules, code, work in progress and assets. Keep the older desktop-first concept outside the active instructions.
3. Give the agent this message. The prompt and supporting files stay in the project.

```text
Read AGENTS.md, MASTER_PROMPT.md and STATUS.md in this repository. Implement the first unfinished milestone, starting with M1 in a fresh project. Work through its tests, inspect the running result and update STATUS.md before finishing. Keep physical output disabled. Show me the launch command and the next task.
```

The first result should be a working browser preview of AUREL. A six-second seek should put a gold glow on the right wall. Turning the glow off should leave the bottle reflection intact. No controller or camera is needed.

## Resume in any later session

Keep the source, assets, documentation and state file together in version control. Open the latest copy in the next session. Give it this instruction even if chat history is gone.

```text
Read AGENTS.md and STATUS.md. Reconcile them with the current repository and resume the first unfinished eligible task. Finish the active milestone, test it and leave a usable handoff. Preserve existing work. Report what changed, what passed and anything still unverified.
```

To work for longer, replace “Finish the active milestone” with “Continue through M5's software tasks, verifying and updating the handoff after each milestone”. To narrow scope, name a task such as `T04`. A new session still needs to be started by you or your chosen runner. These files carry context between runs.

## When a session is interrupted

```text
Inspect the working tree and STATUS.md. Recover any partial work before adding features. Reproduce the last result or failure, finish the smallest incomplete task and run its acceptance checks. Reconcile the status, then continue the current milestone. Do not discard changes or scaffold over the project.
```

## Where things live

| Question | Read |
| --- | --- |
| What should the AI build? | [Master prompt](MASTER_PROMPT.md) |
| How should each session work? | [Agent instructions](AGENTS.md) |
| What works now and what comes next? | [Current state](STATUS.md) and [task sequence](docs/ROADMAP.md) |
| What will a designer see? | [Product and editor](docs/PRODUCT.md) and [sample campaign](docs/AUREL.md) |
| Where does code belong? | [Architecture](docs/ARCHITECTURE.md) and [decisions](docs/DECISIONS.md) |
| What does the data mean? | [Ad format](docs/AD_FORMAT.md) and [lighting](docs/LIGHTING.md) |
| What counts as a passing result? | [Tests and installation checks](docs/TESTING.md) |

## Included reference data

The [AUREL project](examples/aurel/campaign.json), [scene](examples/aurel/scene.json) and [cues](examples/aurel/cues.json) define the first build target. The built-in artwork generators still need implementation. The two [warm](examples/briefs/golden-hour.json) and [cool](examples/briefs/blue-hour.json) briefs test reuse. Both [100-zone](examples/profiles/virtual-100.json) and [reversed 200-LED](examples/profiles/reversed-200.json) profiles are simulated. No network destination is included.

## Working commands (verified on Windows 11 · Bun 1.4.0 · Edge 159 · FFmpeg 9.1, 2026-12-20, M1–M7 software)

Seven software milestones are implemented:
- the AUREL browser demonstration runs from a local loopback service;
- designers duplicate, create from a brief, edit, replace the product, save and reopen campaigns;
- saved revisions export to verified offline playback packages (video, lighting track, poster) with a separate approval proof, and finished MP4s import as flattened projects;
- a local player installs and plays packages offline with simulated LEDs, and can drive a WLED controller over DDP after explicit arming (tested on loopback only);
- the Studio simulates a viewer with mouse, wheel, drag and keyboard (presence, position, approach, two viewers, swipe, raise, reset) and replays recorded traces through one behavior reducer (M6);
- interactive campaigns put real 3D products (local GLB files, checked on import) in the subject slot, switch Gold and Blue variants as one update, and export the saved default, including its 3D motion, as an ordinary package (M6);
- the same saved revision can also be exported as a live edition, which the local player runs in real time with the Studio's evaluator, 3D pass and behavior reducer, falling back to the approved film on any failure, with per-product light and a bounded viewer accent (M7).

Preview needs no FFmpeg. Export and import need FFmpeg and ffprobe (`winget install --id Gyan.FFmpeg`, then open a new terminal). The player needs neither. No cloud account, WSL, Docker, camera or internet is needed. The [release readiness report](docs/RELEASE_READINESS.md) lists what is verified and what remains for the field pilot.

```powershell
bun install            # dependencies from bun.lock
bun run doctor         # toolchain, ports, workspace, reference validity, optional tools
bun run demo           # build, then open http://127.0.0.1:4317/ (Ctrl+C stops)
bun run dev            # Vite UI http://127.0.0.1:5173/ + service :4317 (Ctrl+C stops both)
bun run check          # type checks, headless + media + transport tests, build, M1–M7 browser walkthroughs
bun run build          # production bundle in dist/
bun run validate-ad ./examples/aurel                     # validate a source directory or workspace project
bun run create-ad ./examples/briefs/blue-hour.json       # new project from a brief (add --canvas 1920x1080)
bun run build-ad ./examples/aurel --lighting hybrid      # export a package (about 80 s at 1080 × 1920; --quality draft, --lighting cinematic|ambient)
bun run inspect-ad .\workspace\packages\<package-id>    # verify a package (file set, SHA-256, video, poster)
bun run play-ad .\workspace\packages\<package-id> --simulate   # offline player: http://127.0.0.1:4320/player.html (?kiosk=1)
bun run test:transport # DDP adapter against a UDP receiver on 127.0.0.1 only
bun run build-ad <project-or-source> --edition live      # film package + live edition (workspace/live/<id>)
bun run inspect-ad .\workspace\live\<live-id>           # verify a live edition (and its fallback film)
bun run play-ad .\workspace\live\<live-id> --simulate  # live player; the film plays if preflight fails
bun run perf-live .\workspace\live\<live-id> --minutes 10   # performance sample at 1080 × 1920
```

Other commands:
- `bun run test`: headless, media, player and transport tests. Media tests skip with a notice if FFmpeg or a browser is missing.
- `bun run test:e2e`: browser walkthroughs, one process each; screenshots in `proofs/m1/` to `proofs/m7/`. Add `-- --skip-media` to skip export, player and the M6/M7 3D walkthroughs.
- `bun run check -- --fast`: skip the browser walkthroughs.
- `bun run demo -- --no-build --open`.

Change the port with `$env:IMMERSIVE_PORT=4318`. Browser tests drive the installed Microsoft Edge or Google Chrome through `playwright-core`; with neither installed they are reported as skipped.

**In the Studio.**
- Space plays or pauses, ← and → step one frame, Home returns to frame 0.
- The left panel hides or solos roles and elements for inspection only.
- **Wall light**, **Zones** and **Simulate viewer** sit above the display. While simulating, the stage takes A/D W/S, +/−, P, G, Q/E, H and R (see the designer guide).
- **Projects → New interactive campaign** builds the 3D AUREL from an interaction binding and two GLBs (for example the files in `PostM5/`). `?webgl=off` previews the no-3D fallback.
- Select the `glintExit` marker chip to move the shared marker temporarily; **Reset to 180** restores it.
- **Clean screen** shows the bare advertisement fullscreen; Escape returns.
- `?frame=180` opens paused on a frame; `?project=<id>` opens a workspace project.

**Playback** on a display computer needs only the built app and the package folder. The [operator guide](docs/OPERATOR_GUIDE.md) covers transfer, kiosk, profiles, calibration patterns, recovery, physical output and manual Windows startup; the [calibration guide](docs/CALIBRATION.md) covers the on-site LED setup.

**Exports** go to `workspace\packages\<package-id>\` (exactly `manifest.json`, `video.mp4`, `lighting.rgb`, `poster.webp`; never overwritten) with the approval sheet and clean frames in `workspace\proofs\<package-id>\`. In the Studio use **Export**; to import a finished video use **Projects → Import finished video**. FFmpeg is found on PATH, on the saved Windows PATH (so a fresh install works without restarting the service), or through `$env:IMMERSIVE_FFMPEG` / `$env:IMMERSIVE_FFPROBE`.

**Your campaigns** live in `workspace\projects\<id>\` (git-ignored; set `$env:IMMERSIVE_WORKSPACE` to move it). Each save is an immutable revision. Open **Projects** to duplicate the read-only reference, open your projects or create one from a brief. See the [designer guide](docs/DESIGNER_GUIDE.md) for the annotated brief, editing, product replacement and conflicts.

Keep private campaigns, generated exports, local controller settings and secrets out of version control. Keep the reference project, tests, lockfile and handoff in it.
