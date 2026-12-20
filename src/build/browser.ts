// Installed Chromium-family browser used for exact frame capture and browser
// tests (no browser download). Its version is part of the build provenance and
// the video cache key, so a browser update never silently reuses old frames.
import { existsSync } from 'node:fs'

export type BrowserChoice = { channel: 'msedge' | 'chrome'; path: string }

export function findBrowser(): BrowserChoice | undefined {
  const candidates: BrowserChoice[] =
    process.platform === 'win32'
      ? [
          { channel: 'msedge', path: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
          { channel: 'msedge', path: 'C:/Program Files/Microsoft/Edge/Application/msedge.exe' },
          { channel: 'chrome', path: 'C:/Program Files/Google/Chrome/Application/chrome.exe' },
        ]
      : process.platform === 'darwin'
        ? [
            { channel: 'chrome', path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
            { channel: 'msedge', path: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' },
          ]
        : [
            { channel: 'chrome', path: '/usr/bin/google-chrome' },
            { channel: 'msedge', path: '/usr/bin/microsoft-edge' },
          ]
  return candidates.find((c) => existsSync(c.path))
}

/** Flags for deterministic, software-rendered Canvas 2D capture. */
export const CAPTURE_BROWSER_ARGS = ['--disable-gpu', '--disable-gpu-compositing', '--force-device-scale-factor=1', '--force-color-profile=srgb', '--disable-lcd-text', '--disable-background-timer-throttling', '--disable-renderer-backgrounding']
