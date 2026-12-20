// M3 browser walkthrough: export (T06/T07) and flattened import, through the UI.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium, type Page } from 'playwright-core'
import { run } from '../../src/build/ffmpeg.ts'
import { resolveTool } from '../../src/server/tools.ts'
import type { CheckResult } from './walkthrough.ts'

export type M3Options = { baseUrl: string; channel: 'msedge' | 'chrome'; proofDir: string; workspaceDir: string; tmpDir: string; headed?: boolean }

const ROOT = resolve(import.meta.dir, '../..')
const AD = '#ad-canvas'

async function settle(page: Page, frame?: number) {
  await page.waitForFunction(
    ({ sel, frame }) => {
      const c = document.querySelector(sel) as HTMLCanvasElement | null
      return !!c && c.dataset.frame !== undefined && (frame === undefined || c.dataset.frame === String(frame))
    },
    { sel: AD, frame },
    { timeout: 15_000 },
  )
  // Two animation frames, with a timer fallback: background tabs throttle rAF and must never hang the suite.
  await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(() => r(null))); setTimeout(() => r(null), 250) }))
}

async function seek(page: Page, frame: number) {
  const input = page.getByLabel('Current frame')
  await input.fill(String(frame))
  await input.press('Enter')
  await settle(page, frame)
}

const jobText = (page: Page) => page.getByTestId('export-job').textContent()

export async function runM3(opts: M3Options): Promise<CheckResult[]> {
  const results: CheckResult[] = []
  const check = (name: string, ok: boolean, detail?: string) => {
    results.push({ name, ok, ...(detail ? { detail } : {}) })
    console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`)
  }
  const browser = await chromium.launch({ channel: opts.channel, headless: !opts.headed })
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  page.on('dialog', (d) => void d.accept())
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const shot = (name: string) => page.screenshot({ path: `${opts.proofDir}/${name}.png` })

  try {
    // ---- Export a workspace project (the fast fixture) through the UI.
    console.log('T06/T07 · export through the Studio')
    const read = (f: string) => JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/mini', f), 'utf8'))
    await page.goto(`${opts.baseUrl}?autoplay=0`)
    await settle(page)
    const created = await page.evaluate(async (documents) => {
      const res = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json', 'x-immersive-client': 'studio' }, body: JSON.stringify({ documents }) })
      return (await res.json()) as { id: string }
    }, { campaign: read('campaign.json'), scene: read('scene.json'), cues: read('cues.json') })
    await page.goto(`${opts.baseUrl}?autoplay=0&project=${created.id}`)
    await settle(page)
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    check('Export states that the saved revision is used', ((await page.locator('#preflight-head + p').textContent()) ?? '').includes('saved revision r1'))
    await page.getByRole('button', { name: 'Export package' }).click()
    await page.getByTestId('export-job').filter({ hasText: 'Exported' }).waitFor({ timeout: 120_000 })
    await page.getByTestId('package-review').locator('.ok-note').waitFor({ timeout: 30_000 })
    check('the exported package is verified in the Studio', ((await page.getByTestId('package-review').textContent()) ?? '').includes('Verified'))
    const media = await page.evaluate(async () => {
      const video = document.querySelector('video[aria-label="Exported clean video"]') as HTMLVideoElement
      if (video.readyState < 2) await new Promise((r) => video.addEventListener('loadeddata', r, { once: true }))
      video.currentTime = 15.5 / 30
      await new Promise((r) => video.addEventListener('seeked', r, { once: true }))
      // Wait until the seeked frame is actually presented before reading pixels.
      await new Promise((r) => { video.requestVideoFrameCallback(() => r(null)); setTimeout(r, 1000) })
      const c = document.createElement('canvas')
      c.width = video.videoWidth
      c.height = video.videoHeight
      const ctx = c.getContext('2d')!
      ctx.drawImage(video, 0, 0)
      const at = (u: number, v: number) => [...ctx.getImageData(Math.floor(u * c.width), Math.floor(v * c.height), 1, 1).data].slice(0, 3)
      const poster = document.querySelector('img[alt^="Poster"]') as HTMLImageElement
      const sheet = document.querySelector('img[alt^="Approval sheet"]') as HTMLImageElement
      await Promise.all([poster, sheet].map((i) => (i.complete ? null : new Promise((r) => i.addEventListener('load', r, { once: true })))))
      return { w: video.videoWidth, h: video.videoHeight, frames: video.duration * 30, edgeTop: at(0.99, 0.12), trailEnd: at(0.99, 0.5), posterW: poster.naturalWidth, sheetW: sheet.naturalWidth }
    })
    check('the exported video plays in the review: 216 × 384, 1 s', media.w === 216 && media.h === 384 && Math.round(media.frames) === 30, JSON.stringify({ w: media.w, h: media.h, frames: media.frames }))
    const luma = (p: number[]) => 0.2126 * p[0]! + 0.7152 * p[1]! + 0.0722 * p[2]!
    check('the exported video is clean: the trail is in it, the simulated wall light is not', luma(media.trailEnd) > 120 && luma(media.edgeTop) < 70, `edge ${media.edgeTop} · trail ${media.trailEnd}`)
    check('poster and approval sheet load', media.posterW === 216 && media.sheetW > 1000, `poster ${media.posterW}px · sheet ${media.sheetW}px`)
    await shot('01-export-result')

    // Cue-only edit → re-export reuses the video.
    await page.getByRole('button', { name: 'Close' }).click()
    await page.getByRole('button', { name: 'Expand Environmental Lighting' }).click()
    await page.getByRole('button', { name: 'bottle-glint-wall', exact: true }).click()
    const intensity = page.getByRole('group', { name: 'Edit cue bottle-glint-wall' }).getByLabel('Intensity')
    await intensity.fill('0.8')
    await intensity.press('Enter')
    await page.keyboard.press('Control+s')
    await page.getByTestId('save-state').filter({ hasText: /^Saved$/ }).waitFor()
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    await page.getByRole('button', { name: 'Export package' }).click()
    await page.getByTestId('export-job').filter({ hasText: 'Exported' }).waitFor({ timeout: 120_000 })
    check('after a cue-only edit the export reuses the validated video', ((await jobText(page)) ?? '').includes('video reused'), (await jobText(page)) ?? '')
    const builds = await page.locator('select[aria-label="Package"] option').count()
    check('earlier packages stay listed (immutable revisions)', builds === 2, `${builds} packages`)
    await page.getByRole('button', { name: 'Close' }).click()

    // ---- Cancel a long export (the full reference) while frames are being captured.
    console.log('T06 · cancel a running export')
    await page.goto(`${opts.baseUrl}?autoplay=0`)
    await settle(page)
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    await page.getByRole('button', { name: 'Export package' }).click()
    await page.getByTestId('export-job').filter({ hasText: 'Captured frame' }).waitFor({ timeout: 60_000 })
    await page.getByRole('button', { name: 'Cancel export' }).click()
    await page.getByTestId('export-job').filter({ hasText: 'Cancelled' }).waitFor({ timeout: 30_000 })
    check('a running export can be cancelled; nothing is published', (await page.locator('select[aria-label="Package"]').count()) === 0)
    await shot('02-export-cancelled')
    await page.getByRole('button', { name: 'Close' }).click()

    // ---- Import a finished MP4 as a flattened project.
    console.log('T06 · flattened video import')
    const ffmpeg = await resolveTool('ffmpeg')
    if ('error' in ffmpeg) throw new Error(ffmpeg.error)
    const clip = join(opts.tmpDir, 'clip.mp4')
    await run(ffmpeg.path, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=960x540:r=30:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', clip], { what: 'test clip' })
    await page.getByRole('button', { name: 'Projects', exact: true }).click()
    await page.getByLabel('Video file').setInputFiles(clip)
    await page.getByLabel('Video title').fill('Test pattern clip')
    await page.getByLabel('Video credit').fill('Generated by FFmpeg testsrc2')
    await page.getByLabel('Video screen').selectOption('portrait')
    await page.getByRole('button', { name: 'Import video' }).click()
    await page.waitForURL(/project=test-pattern-clip/, { timeout: 60_000 })
    await settle(page)
    check('the imported video opens as a flattened project', await page.locator('.flattened-note').isVisible())
    await seek(page, 45)
    await page.waitForTimeout(600)
    await settle(page, 45)
    const pixels = await page.evaluate((sel) => {
      const c = document.querySelector(sel) as HTMLCanvasElement
      const ctx = c.getContext('2d')!
      const at = (u: number, v: number) => [...ctx.getImageData(Math.floor(u * c.width), Math.floor(v * c.height), 1, 1).data].slice(0, 3)
      return { pad: at(0.5, 0.05), picture: at(0.3, 0.5) }
    }, AD)
    check('the source preview shows the video frame, letterboxed with black padding', pixels.pad.every((v) => v < 12) && pixels.picture.some((v) => v > 40), JSON.stringify(pixels))
    const wall = async () =>
      page.evaluate(() => {
        const w = document.querySelector('#wall-canvas') as HTMLCanvasElement
        const ad = document.querySelector('#ad-canvas')!.getBoundingClientRect()
        const r = w.getBoundingClientRect()
        const k = w.width / r.width
        const d = w.getContext('2d')!.getImageData(Math.round((ad.right - r.left + ad.width * 0.12) * k), Math.round((ad.top + ad.height / 2 - r.top) * k), 1, 1).data
        return (d[0]! + d[1]! + d[2]!) / 3
      })
    const lit = await wall()
    await page.getByRole('button', { name: /Wall light on/ }).click()
    await settle(page, 45)
    const dark = await wall()
    await page.getByRole('button', { name: /Wall light off/ }).click()
    check('the flattened preview estimates wall light from the video edges', lit > dark + 15, `wall ${lit.toFixed(0)} vs off ${dark.toFixed(0)}`)
    await settle(page, 45)
    await shot('03-flattened-preview')
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    await page.getByLabel(/Ambient/).check()
    await page.getByRole('button', { name: 'Export package' }).click()
    await page.getByTestId('export-job').filter({ hasText: 'Exported' }).waitFor({ timeout: 120_000 })
    await page.getByTestId('package-review').locator('.ok-note').waitFor({ timeout: 30_000 })
    check('the flattened project exports a verified package with ambient light', ((await page.getByTestId('package-review').textContent()) ?? '').includes('Verified'))
    await shot('04-flattened-export')
    check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
  } catch (error) {
    check('M3 walkthrough completed without an exception', false, (error as Error).message.split('\n')[0])
    await page.screenshot({ path: `${opts.proofDir}/99-failure.png` }).catch(() => undefined)
  } finally {
    await browser.close()
  }
  return results
}
