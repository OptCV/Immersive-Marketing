# Software release readiness · M1–M5

**Status (2026-12-20): software tasks T01–T11 complete and verified on one Windows 11 workstation, simulated and loopback-only light output. Not yet verified: anything physical (F01).** This report separates what the software has proven from what only an installation can prove. Evidence details and exact commands are in [STATUS.md](../STATUS.md).

## Environment used

Windows 11 Home 10.0.26300 · Bun 1.4.0 · Microsoft Edge 159.0.4402.55 (capture and browser tests) · FFmpeg/ffprobe 9.1 (gyan.dev full build) · single workstation, one monitor. Dependencies pinned in `bun.lock` (React 19.3.1, Hono 5.0.3, Zod 4.6.7, Vite 8.4.4, TypeScript 7.1.2, playwright-core 1.66.1).

## How to reproduce the verification

```powershell
bun install --frozen-lockfile
bun run doctor
bun run check            # type checks, all headless/media/player/transport tests, build, five browser walkthroughs
bun run test:transport   # DDP on loopback only
bun run build-ad ./examples/aurel --lighting hybrid   # full-resolution reference export (~80 s)
bun run inspect-ad .\workspace\packages\<package-id>
```

A clean copy of the Git-visible files, in a folder whose path contains spaces, passes `bun run check` after `bun install --frozen-lockfile` (see STATUS evidence log).

## Verified in software

| Area | What was demonstrated | Where |
| --- | --- | --- |
| Scene and timing (T01–T03) | Six independent roles; strict validation naming file · element · field; deterministic evaluation; exact time/frame table; marker moves screen and wall together by exactly 0.5 s; light toggle leaves the clean canvas pixel-identical; loop seam | `tests/unit/*`, M1 walkthrough |
| Editing (T04–T05) | Revisions with atomic publish, 409 on stale saves, crash recovery, duplicates independent, undo/redo, product replacement by transparent PNG; Golden Hour brief reproduces the reference exactly; Blue Hour and landscape from the same template | `projects.test.ts`, `template.test.ts`, M2 walkthrough |
| Export (T06–T07) | Exact capture with the shared renderer; silent CFR H.264 BT.709; 360 frames, 108,000 lighting bytes, four members, SHA-256; byte-identical video across separate captures; three lighting modes; cue-only edits reuse the video, marker edits re-render; flattened MP4 import; approval proofs; cancel and failure paths | `media.test.ts`, M3 walkthrough, reference export |
| Playback (T08) | Package moved to a folder without sources plays offline; verified activation, atomic switch, recovery to the last valid package; byte ranges; media-time light with epochs; kiosk with operator exit | `player.test.ts`, M4 walkthrough |
| Device simulation (T09) | Both reference profiles from one track (300/600 bytes), reversed LED 0 = slot 199, cap 63 at 0.25, corner and travel patterns, offsets, newest-frame-only transport under delay and failure, stop and stale-message handling | `m4.test.ts`, `player.test.ts`, M4 walkthrough |
| DDP adapter (T10) | Header, channel order, byte offsets, chunk order, per-packet sequence and final PUSH captured on a loopback UDP receiver, including a 1000-LED strip in three packets; unarmed start, confirmation and profile gates, invalid destinations, second client, session expiry, stop, disarm with blackout | `transport.test.ts` (`bun run test:transport`), M4 walkthrough — **loopback only** |
| Viewer simulation (T11) | At frame 120: backdrop and dust parallax with relative speeds, glint within its mask, fixed product/shadow/typography, bounded wall-light rise, no exposed edges, exact reset; source and compiled bytes unchanged; clean screen and export path ignore the viewer | `viewer.test.ts`, M5 walkthrough |
| Safety boundaries | Loopback-only services (Host/Origin checks, write header, CSP); no camera, microphone, analytics or remote requests; only `src/devices/ddp.ts` may open a UDP socket; device addresses never in campaigns or packages | `boundaries.test.ts`, integration tests |

## Not verified (needs the field pilot F01 or a human)

- **Any physical light output.** No WLED controller has received a packet from this software. The DDP data-type byte (`0x0B`, specification bit table; the specification's example uses `0x01`) is unconfirmed against WLED (D32).
- **Latency and sync on real hardware:** monitor, controller and LED latency; the signed offset must be measured on site ([calibration guide](CALIBRATION.md)).
- **Colour and brightness on a real wall**; the simulated halo shows spatial intent and timing only.
- **Unattended operation:** a full business day, power loss, Windows startup tasks (documented in the operator guide, not configured), long-run resource trends.
- **Human reviews:** no designer or operator has reviewed the artwork, the Studio or the player yet; landscape type sizes and the perimeter hold brightness are the implementer's judgement.
- **Other machines:** byte-identical exports are proven on this machine and Edge version only (browser and FFmpeg versions are part of the cache key and provenance).

## Known limitations

- Workspace revisions, packages and the video cache are never pruned.
- Job records (Studio) and the player's device state are in memory; published packages and selections persist.
- The kiosk relies on the browser's fullscreen or Edge `--kiosk`.
- Replacing the input video of an existing flattened project is not offered (re-import).
- Under Bun 1.4 on Windows, long-lived processes that spawn many browsers/FFmpeg processes degraded; mitigated by worker processes for exports and per-walkthrough test processes (D30, D31, D35).

## Outstanding field checklist (F01)

Follow [TESTING.md › Field pilot F01](TESTING.md#field-pilot-f01) with separate authorization: installer power check, dim start, corner identification, slow sweep, stop control, right-edge timing measurement and offset, controller loss and recovery, internet loss, player restart, power restoration, a full business day, and a dated installation record. Treat every result as installation-specific.

## Addendum · M6 (2026-12-20)

**Verified in software:**
- The viewer simulator (mouse, wheel, drag, keyboard, replay) runs on one pure reducer that reproduces the kit's 18 reference states.
- GLB import is checked and hashed, and the original is kept.
- Real 3D products render in the subject slot, in preview and in export; two separate captures were byte-identical on this workstation.
- Gold and Blue variants switch as one validated update, and an explicitly saved default is what exports.
- Exports are ordinary v1 packages that the unchanged v1 player plays.
- Without WebGL the preview shows a still fallback; capture refuses to substitute it.
- Evidence: STATUS.md (T12–T15) and `proofs/m6/`.

**Not verified:**
- 3D output on other GPUs or browsers.
- GPU memory, and long-run frame-time percentiles on a display PC (M7).
- A designer review of the interaction values and the product light rig.
- The Khronos validator run on new production assets.
- Everything physical (F01) and any camera (M8, not started).
