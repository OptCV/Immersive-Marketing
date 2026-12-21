# Operator guide · M4 (simulation)

How to install an approved package on a display computer, play it offline, check the light around the screen in simulation, and recover from problems. Physical LED output (WLED/DDP) arrives in T10; until then **no network packets are ever sent**. The field checklist is in [TESTING.md](TESTING.md#field-pilot-f01) and needs separate authorization.

## What the display computer needs

- Windows 11, [Bun](https://bun.com/docs), Microsoft Edge (or Chrome), and a copy of this application folder with `node_modules` installed and the player page built (`bun run build`).
- **Not needed:** campaign sources, the Studio, Vite, FFmpeg, internet. If ffprobe is present, activation also decodes-checks the video; otherwise it relies on the SHA-256 digests in the manifest.

## Transfer a package

A package is one folder from the workstation's `workspace\packages\<package-id>\` containing exactly `manifest.json`, `video.mp4`, `lighting.rgb` and `poster.webp`. Copy the whole folder (USB stick or network share). Check it on either computer:

```powershell
bun run inspect-ad "E:\transfer\aurel-golden-r1-hybrid-20261220-013836-1c74"
```

## Install and play

```powershell
bun run play-ad "E:\transfer\aurel-golden-r1-hybrid-20261220-013836-1c74" --simulate
```

`play-ad` verifies the package (file set, manifest, sizes, SHA-256), copies it into the player folder (`workspace\player\packages\`, or `--player-root <dir>` / `$env:IMMERSIVE_PLAYER_ROOT`), verifies the copy, and switches the active package atomically. **If verification fails, nothing changes:** the previous package keeps playing. On first start it installs the two reference simulation profiles (`virtual-100` selected, `reversed-200` available); use `--profile <file>` for your own.

Then open:

| Page | URL | For |
| --- | --- | --- |
| Review | `http://127.0.0.1:4320/player.html` | operator checks: wall simulation, LED strip, profiles, patterns, offset, failure tests |
| Kiosk | `http://127.0.0.1:4320/player.html?kiosk=1` | the screen customers see: the clean ad only |

Restarting without a package (`bun run play-ad --simulate`) plays the last active package. If that package is missing or damaged, the player falls back to the most recent package that still verifies, or waits with a black kiosk screen (never an error message for customers). Ctrl+C stops the player and blacks out the output.

## Kiosk and operator exit

- The kiosk shows only the video: no controls, wall, cursor or diagnostics.
- **Operator exit: Ctrl+Shift+X** returns to the review page. Escape only leaves browser fullscreen.
- For a true fullscreen kiosk window: `& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --kiosk "http://127.0.0.1:4320/player.html?kiosk=1" --edge-kiosk-type=fullscreen --no-first-run`. Leave Edge kiosk mode with Alt+F4.

## Review page

- **Playback:** play/pause (Space), ±1 frame, seek. The frame readout shows the *epoch*, which advances at every seek, loop or resync so late light messages are ignored.
- **Installed packages:** pick one and **Activate**; a package that fails verification is refused with the reason and the current one keeps playing.
- **Installation (simulated):** profile (LED counts, LED 0 position and wiring direction, brightness ceiling, gains), brightness, and the timing **offset** in ms (positive = later light sample; for lead/lag correction measured on site).
- **Calibration patterns:** *Corners* lights top red, right green, bottom blue, left white; *Travel* runs one point clockwise around the screen. On the simulated strip the ring marks LED 0 and the arrow the wiring direction; on site, compare them with the real strip from the front.
- **Simulated receiver:** the mapped bytes the controller would receive (shown ×(255÷cap) so dim values are visible), with sent / replaced / failed counters. *Replaced* counts frames skipped because a newer one arrived: light never queues behind the video.
- **Output and failure injection:** add transport delay or force failures to rehearse. A failed transport shows *Light output failed* and the video keeps playing; fix the cause and press **Resume output**. **Stop output** blacks out the strip.
- Only one window controls the light. A second window shows **Take over the lights**; nothing switches silently.

## Start automatically with Windows (manual, optional)

The application never changes startup settings itself. If the installation is authorized for unattended use, an administrator can:

1. Create `C:\ImmersivePlayer\start-player.ps1`:
   ```powershell
   Set-Location "D:\ImmersiveStudio"          # the application folder
   bun run play-ad --simulate --no-build
   ```
2. Task Scheduler → *Create Task* → trigger **At log on** of the display account → action `pwsh.exe -NoProfile -WindowStyle Hidden -File C:\ImmersivePlayer\start-player.ps1`; enable *Restart if the task fails*.
3. A second task (or a Startup-folder shortcut), delayed 15 s, opening Edge in kiosk mode with the URL above.
4. Test by signing out and in. Record what was configured in the installation's field record.

## Recovery

| Symptom | What happens | What to do |
| --- | --- | --- |
| New package damaged in transfer | Activation refused; previous package keeps playing | Copy it again, `inspect-ad`, retry |
| Active package deleted or corrupted | On start, last valid package plays; otherwise black kiosk | Reinstall with `play-ad <folder> --simulate` |
| Lighting track unreadable | Video plays, light off, warning on the review page | Reinstall the package |
| Light transport slow | Frames are replaced, never queued; video unaffected | Check the link |
| Light transport failing | *Light output failed*; video unaffected | Fix, then **Resume output** |
| Port 4320 in use | `play-ad` explains and exits | Stop the other player or use `--port` |

## Physical LED output (WLED over DDP)

Physical output is **opt-in and starts unarmed every time**. It has been tested only against a receiver on this computer (`bun run test:transport`); results on a real strip belong to the field pilot (F01). Follow the [calibration guide](CALIBRATION.md) before arming anything on site.

1. Install a profile whose `transport` is `"ddp"` (`--profile <file>`), and save the controller's IPv4 address, on the review page or with `play-ad … --ddp-host 192.168.1.50`. Names, broadcast and multicast addresses are refused. The address stays in this player's `output.json`, never in a package.
2. On the review page, tick **Power, wiring and brightness ceiling checked**, then **Arm output**. The status line shows **ARMED → address**, and *(loopback rehearsal)* for 127.x addresses.
3. **Disarm** (or Stop output) sends a blackout. Output also disarms itself when the review window closes, when another window takes over, when no frame reaches it for 10 seconds, and when the player stops. The kiosk never shows any of this.
4. A successful send is not proof of delivery: confirm by looking at the strip.

## Packages from interactive (3D) campaigns

Campaigns with real 3D products and viewer variants (M6) still export ordinary packages: the same four files, with the 3D motion already rendered into `video.mp4`. Install and play them exactly like any other package. The player needs no GPU features, model files or project sources, and it never shows the Studio's viewer simulation.

## Live editions (M7)

A live edition folder (it contains `live-manifest.json`, `runtime/` and `fallback/`) plays the campaign's scene in real time, with the approved film inside it as a fallback. Install it the same way: `bun run inspect-ad <folder>`, then `bun run play-ad <folder> --simulate`. Players from before M7 refuse this folder; give them the separate standard package or the `fallback/` folder.

- **Start.** The review page shows a *Live edition* panel. Before switching, the player checks the scene, fonts, artwork, WebGL 2, the models, the light tracks, the film's readiness and a few warm frames at the display size. The poster stays on screen meanwhile, and the film plays instead if any check fails. The panel lists each check.
- **No camera yet.** Without input the ad plays its authored animation with the saved default product. *Operator test input* replays a recorded viewer trace: **Step** and **Run all** hold the trace's frame, as in the Studio; **Play in real time** feeds it while the ad runs. Input that stops arriving returns the ad to neutral after 1.5 s.
- **Fallback.** A lost GPU, a model failure, repeated render errors or rendering that stays slow (after the player has lowered its internal resolution twice) switch to the approved film at the same moment. Picture and light switch together; a non-default product fades to a dim neutral first. The player never retries by itself: press **Retry live** after fixing the cause. If three starts in a row do not reach a healthy 20 s run (for example a kiosk that keeps crashing), later starts open the film directly until someone presses **Retry live**.
- **Failure tests** (review page only): *Simulate GPU loss*, *Slow rendering*, *Asset delay* and *Fail asset loads*. The last two apply to the next start or retry. `?webgl=off` forces the no-WebGL path.
- **Light.** The strip shows the active product's approved light plus a small accent toward a single visitor's side, never above the profile's ceiling; it has no accent for groups. Disarmed start, arming and blackout are unchanged.
- **Performance sample.** `bun run perf-live <folder> --minutes 10` runs the kiosk at 1080 × 1920 and writes a report to `proofs/m7/`. A result from the studio workstation does not certify a display computer: run it on the display itself.

| Symptom | What happens | What to do |
| --- | --- | --- |
| Live panel shows *Approved film (fallback)* | The film plays with its light | Read the reason; fix; **Retry live** |
| *live start did not complete 3 times* | Film opens directly at every start | Check the GPU and driver; **Retry live** |
| Live edition refused at install | Previous selection keeps playing | `inspect-ad` names the file; copy it again |
