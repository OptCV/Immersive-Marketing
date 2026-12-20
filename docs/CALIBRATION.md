# Calibration guide · physical LED output (T10 software, F01 field work)

This guide describes how an authorized installer maps a real LED strip to the logical light track and arms DDP output to a WLED controller. **Nothing here has been verified on physical hardware yet**: the software has been tested only against a UDP receiver on 127.0.0.1 (`bun run test:transport`). Record every on-site result in the installation's own field record (see [TESTING.md › F01](TESTING.md#field-pilot-f01)). Never claim frame-accurate physical sync from software timing alone.

## Before you start

- The responsible installer has checked the power supply, wiring, fusing and the controller's own current limit. This application cannot know the electrical design; its brightness ceiling is a second safeguard, not the first.
- WLED is reachable on the local network at a fixed IPv4 address. DDP is received on UDP port 4048. WLED ignores DDP timecodes; this sender never sends them.
- You have the package installed and playing in simulation (`bun run play-ad <package> --simulate`).

## 1 · Describe the strip in an installation profile

Create a JSON file (it stays on the display computer, never in a campaign or package):

```json
{
  "version": 1,
  "id": "shop-window-200",
  "transport": "ddp",
  "edgeCounts": [36, 64, 36, 64],
  "physicalZeroSlot": 199,
  "direction": -1,
  "brightnessCap": 0.25,
  "gains": [1, 1, 1],
  "offsetMs": 0
}
```

| Field | Meaning |
| --- | --- |
| `edgeCounts` | LEDs along top, right, bottom, left, seen from the front. |
| `physicalZeroSlot` | The canonical position (clockwise from the upper-left corner, 0 = first LED of the top edge) of the strip's **first** LED. |
| `direction` | `1` if LED numbers increase clockwise from the front, `-1` if counter-clockwise. |
| `brightnessCap` | Ceiling 0–1. Every channel is capped at ⌊255 × cap⌋ (0.25 → 63). Start low. |
| `gains` | Per-channel correction for strip color balance, applied once before the cap. |
| `offsetMs` | Signed timing compensation; positive selects a later light sample. Measure it (step 5). |

Start the player with it and the controller address (configuration only; nothing is sent yet):

```powershell
bun run play-ad --simulate --profile .\shop-window-200.json --ddp-host 192.168.1.50
```

## 2 · Check the mapping in simulation first

On the review page choose **Corners**: top red, right green, bottom blue, left white. The *Simulated receiver* shows the strip in LED order with a ring at LED 0 and an arrow for the wiring direction. Choose **Travel**: one point runs clockwise around the screen. If LED 0 or the direction do not match your real wiring, fix `physicalZeroSlot` / `direction` and restart.

## 3 · Arm, dim

1. Keep the room dim and the brightness slider low.
2. Tick **Power, wiring and brightness ceiling checked**, then **Arm output**. Arming is refused without a `ddp` profile, a valid unicast IPv4 destination, a controlling review window and the confirmation.
3. With **Corners**, identify all four colors from the front. With **Travel**, confirm the point moves clockwise. **Disarm** (or Stop output) sends a blackout; check that the strip goes dark.
4. Output disarms itself when the controlling window closes, when another window takes over, when no frame arrives for 10 s, and when the player stops. Each sends a best-effort blackout; configure WLED's own timeout behavior for the case where the computer disappears.

## 4 · Colour and brightness

Play the ad. Adjust `gains` only if a neutral wall shows a color cast; raise `brightnessCap` in small steps and only within what the installer approved. Note the chosen values.

## 5 · Timing offset

Watch the right-edge event (AUREL: trail exits at 6.0 s) from the viewer position with the strip in view. Estimate lead or lag (e.g. by filming screen and wall together at a known frame rate and counting frames). Set **Offset ms** on the review page, repeat, then copy the value into `offsetMs` in the profile. Record the method and the observed range; a callback timestamp is not a measurement.

## 6 · Failure checks

Unplug the controller's network, then restore it: the video must continue throughout, the review page shows the output state, and **Resume output** restores light. Restart the player and confirm it comes back unarmed.

## Known protocol uncertainty

The DDP specification's bit table gives data type `0x0B` for 8-bit RGB, which this sender uses; the specification's example code uses `0x01`. Neither the specification nor the WLED documentation states which WLED requires. If a controller shows nothing while the loopback test passes, this is the first thing to check on site (decision D32).
