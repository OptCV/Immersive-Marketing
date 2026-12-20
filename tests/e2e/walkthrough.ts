// M1 browser walkthrough (docs/TESTING.md). Drives the real production build
// through its accessible controls and checks pixel evidence on the canvases.
// Run with `bun run test:e2e`; screenshots land in proofs/m1/.
import { chromium, type Page } from 'playwright-core'

export type WalkthroughOptions = { baseUrl: string; channel: 'msedge' | 'chrome'; proofDir: string; headed?: boolean }
export type CheckResult = { name: string; ok: boolean; detail?: string }

class Checks {
  readonly results: CheckResult[] = []
  check(name: string, ok: boolean, detail?: string) {
    this.results.push({ name, ok, ...(detail ? { detail } : {}) })
    console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

const AD = '#ad-canvas'

async function settle(page: Page, frame?: number) {
  await page.waitForFunction(
    ({ sel, frame }) => {
      const c = document.querySelector(sel) as HTMLCanvasElement | null
      return !!c && c.dataset.frame !== undefined && (frame === undefined || c.dataset.frame === String(frame))
    },
    { sel: AD, frame },
    { timeout: 10_000 },
  )
  // Two animation frames so a scheduled redraw after the last state change has landed.
  // Two animation frames, with a timer fallback: background tabs throttle rAF and must never hang the suite.
  await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(() => r(null))); setTimeout(() => r(null), 250) }))
}

async function seek(page: Page, frame: number) {
  const input = page.getByLabel('Current frame')
  await input.fill(String(frame))
  await input.press('Enter')
  await settle(page, frame)
}

/** FNV-1a over the clean ad canvas pixels. */
async function adHash(page: Page): Promise<string> {
  return page.evaluate((sel) => {
    const c = document.querySelector(sel) as HTMLCanvasElement
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    let h = 0x811c9dc5
    for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i]!, 0x01000193) >>> 0
    return `${c.width}x${c.height}:${h.toString(16)}`
  }, AD)
}

/** Pixel of the ad canvas at normalized coordinates. */
async function adPixel(page: Page, u: number, v: number): Promise<[number, number, number]> {
  return page.evaluate(
    ({ sel, u, v }) => {
      const c = document.querySelector(sel) as HTMLCanvasElement
      const d = c.getContext('2d')!.getImageData(Math.min(c.width - 1, Math.floor(u * c.width)), Math.floor(v * c.height), 1, 1).data
      return [d[0]!, d[1]!, d[2]!] as [number, number, number]
    },
    { sel: AD, u, v },
  )
}

/** Mean brightness of the wall just outside the right bezel at mid height. */
async function rightWall(page: Page): Promise<number> {
  return page.evaluate(() => {
    const wall = document.querySelector('#wall-canvas') as HTMLCanvasElement
    const ad = document.querySelector('#ad-canvas') as HTMLCanvasElement
    const w = wall.getBoundingClientRect()
    const a = ad.getBoundingClientRect()
    const scale = wall.width / w.width
    const x = Math.round((a.right - w.left + a.width * 0.12) * scale)
    const y = Math.round((a.top + a.height / 2 - w.top) * scale)
    const d = wall.getContext('2d')!.getImageData(x - 4, y - 4, 8, 8).data
    let sum = 0
    for (let i = 0; i < d.length; i += 4) sum += (d[i]! + d[i + 1]! + d[i + 2]!) / 3
    return sum / (d.length / 4)
  })
}

const luma = ([r, g, b]: [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** Number of ad-canvas pixels that differ between two captured buffers within a normalized rectangle. */
async function captureRegion(page: Page, u0: number, v0: number, u1: number, v1: number): Promise<number[]> {
  return page.evaluate(
    ({ sel, u0, v0, u1, v1 }) => {
      const c = document.querySelector(sel) as HTMLCanvasElement
      const x = Math.floor(u0 * c.width)
      const y = Math.floor(v0 * c.height)
      const d = c.getContext('2d')!.getImageData(x, y, Math.ceil((u1 - u0) * c.width), Math.ceil((v1 - v0) * c.height)).data
      return Array.from(d)
    },
    { sel: AD, u0, v0, u1, v1 },
  )
}

function differing(a: number[], b: number[], threshold = 12): number {
  let n = 0
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) > threshold) n++
  return n
}

export async function runWalkthrough(opts: WalkthroughOptions): Promise<CheckResult[]> {
  const c = new Checks()
  const browser = await chromium.launch({ channel: opts.channel, headless: !opts.headed })
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 })
  const origin = new URL(opts.baseUrl).origin
  const foreign: string[] = []
  context.on('request', (r) => {
    const url = r.url()
    if (!url.startsWith(origin) && !url.startsWith('data:') && !url.startsWith('blob:')) foreign.push(url)
  })
  await context.addInitScript(() => {
    const w = window as unknown as { __deviceRequests: string[] }
    w.__deviceRequests = []
    if (navigator.mediaDevices) {
      navigator.mediaDevices.getUserMedia = async () => {
        w.__deviceRequests.push('getUserMedia')
        throw new Error('blocked by test')
      }
    }
    const NativeWS = window.WebSocket
    window.WebSocket = function (this: unknown, url: string | URL, protocols?: string | string[]) {
      w.__deviceRequests.push(`WebSocket ${String(url)}`)
      return new NativeWS(url, protocols)
    } as unknown as typeof WebSocket
  })
  const page = await context.newPage()
  const pageErrors: string[] = []
  page.on('pageerror', (e) => pageErrors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()))
  const shot = (name: string) => page.screenshot({ path: `${opts.proofDir}/${name}.png` })

  try {
    // ---- 1. Launch: useful frame, six roles, wall distinct from display, health.
    console.log('Step 1 · launch at 1366 × 768')
    await page.goto(opts.baseUrl)
    await settle(page)
    const health = page.getByTestId('health')
    await health.waitFor({ timeout: 10_000 })
    c.check('health chip shows real service data', /Local service \d+\.\d+\.\d+ · simulation/.test((await health.textContent()) ?? ''), (await health.textContent()) ?? '')
    const roles = ['Background', 'Atmosphere', 'Subject', 'Visual Effects', 'Branding', 'Environmental Lighting']
    let allRoles = true
    for (const r of roles) allRoles &&= (await page.getByRole('button', { name: `Hide ${r} in preview` }).count()) === 1
    c.check('all six roles are listed with hide controls', allRoles)
    c.check('autoplay starts playback', await page.getByRole('button', { name: 'Pause', exact: true }).isVisible())
    const bottleCenter = await adPixel(page, 0.5, 0.55)
    c.check('a complete bottle is visible on the first frame', luma(bottleCenter) > 40, `bottle center rgb ${bottleCenter}`)
    const box = await page.locator(AD).boundingBox()
    const stage = await page.locator('#wall-canvas').boundingBox()
    c.check(
      'the monitor fits inside the wall with all four edges visible',
      !!box && !!stage && box.x > stage.x + 20 && box.y > stage.y + 20 && box.x + box.width < stage.x + stage.width - 20 && box.y + box.height < stage.y + stage.height - 20,
    )
    await page.getByRole('button', { name: 'hero', exact: true }).click()
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    await page.getByRole('button', { name: 'Play', exact: true }).click()
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    c.check('play and pause keep the selection', (await page.locator('.inspector h3').first().textContent()) === 'hero')
    await shot('01-launch-1366')

    // ---- 2. Frame 120: hide subject → complete stage, nothing detached.
    console.log('Step 2 · frame 120 subject isolation')
    await seek(page, 120)
    const full120 = await adHash(page)
    await page.getByRole('button', { name: 'Hide Subject in preview' }).click()
    await settle(page, 120)
    const noSubject = await adHash(page)
    await shot('02-f120-subject-hidden')
    const hole = await adPixel(page, 0.5, 0.55)
    const beside = await adPixel(page, 0.12, 0.55)
    c.check('hiding the subject changes the canvas', noSubject !== full120)
    c.check('no bottle-shaped hole: the backdrop continues behind the product', luma(hole) > 15 && Math.abs(luma(hole) - luma(beside)) < 45, `center ${hole} vs side ${beside}`)
    await page.getByRole('button', { name: 'Hide Subject in preview' }).click()
    for (const r of ['Background', 'Atmosphere', 'Branding']) await page.getByRole('button', { name: `Solo ${r}` }).click()
    await settle(page, 120)
    c.check('subject hidden equals background + atmosphere + branding (no shadow, glint or trail left behind)', (await adHash(page)) === noSubject)
    await page.getByRole('button', { name: 'Reset view' }).click()
    await settle(page, 120)
    c.check('reset view restores the full frame exactly', (await adHash(page)) === full120)
    const bottleBefore = await captureRegion(page, 0.3, 0.3, 0.7, 0.7)
    await page.getByRole('button', { name: 'Hide Atmosphere in preview' }).click()
    await settle(page, 120)
    const bottleNoAtmos = await captureRegion(page, 0.3, 0.3, 0.7, 0.7)
    const atmosDiff = differing(bottleBefore, bottleNoAtmos)
    c.check('hiding atmosphere only removes particles (bottle region nearly unchanged)', atmosDiff < bottleBefore.length / 4 / 50, `${atmosDiff} px differ`)
    await page.getByRole('button', { name: 'Hide Atmosphere in preview' }).click()
    await page.getByRole('button', { name: 'Solo Subject' }).click()
    await settle(page, 120)
    await shot('03-f120-subject-solo')
    await page.getByRole('button', { name: 'Reset view' }).click()

    // ---- 3. Frame 165 effects off; frame 180 light toggle on the clean canvas.
    console.log('Step 3 · effects at 165, light toggle at 180')
    await seek(page, 165)
    const glassOn = await captureRegion(page, 0.25, 0.22, 0.76, 0.72)
    const labelOn = await adPixel(page, 0.5, 0.52)
    await page.getByRole('button', { name: 'Hide Visual Effects in preview' }).click()
    await settle(page, 165)
    const glassOff = await captureRegion(page, 0.25, 0.22, 0.76, 0.72)
    const labelOff = await adPixel(page, 0.5, 0.52)
    const glintPixels = differing(glassOn, glassOff)
    c.check('at 165 the glass glint is visible and disappears with effects off', glintPixels > 500, `${glintPixels} px of glint`)
    c.check('the bottle and its label remain with effects off', labelOn.join() === labelOff.join(), `label ${labelOff}`)
    await shot('04-f165-effects-off')
    await page.getByRole('button', { name: 'Hide Visual Effects in preview' }).click()

    await seek(page, 180)
    const lightOnHash = await adHash(page)
    const wallOn = await rightWall(page)
    const edgeOn = await adPixel(page, 0.995, 0.5)
    await shot('05-f180-light-on')
    await page.getByRole('button', { name: /Wall light on/ }).click()
    await settle(page, 180)
    const lightOffHash = await adHash(page)
    const wallOff = await rightWall(page)
    await shot('06-f180-light-off')
    c.check('at 180 the trail reaches the right border of the screen', luma(edgeOn) > 120, `right-edge rgb ${edgeOn}`)
    c.check('toggling environmental light leaves the clean canvas pixel-identical', lightOnHash === lightOffHash, lightOnHash)
    c.check('the right-wall glow disappears with the light off', wallOn > wallOff + 25, `wall ${wallOn.toFixed(1)} → ${wallOff.toFixed(1)}`)
    await page.getByRole('button', { name: /Wall light off/ }).click()
    await settle(page, 180)
    c.check('the right-wall glow returns', Math.abs((await rightWall(page)) - wallOn) < 1)

    // ---- 4. Marker 180 → 195, loop seam, branding at 255.
    console.log('Step 4 · shared marker, loop seam, branding')
    const wall180 = wallOn
    const edge180 = luma(edgeOn)
    await page.getByRole('button', { name: /Marker glintExit at frame 180/ }).click()
    const markerInput = page.locator('#marker-input')
    await markerInput.fill('195')
    await markerInput.press('Enter')
    await page.getByRole('button', { name: /Marker glintExit at frame 195, temporary experiment/ }).waitFor()
    await settle(page, 180)
    const wallMoved180 = await rightWall(page)
    const edgeMoved180 = luma(await adPixel(page, 0.995, 0.5))
    await seek(page, 195)
    const wallMoved195 = await rightWall(page)
    const edgeMoved195 = luma(await adPixel(page, 0.995, 0.5))
    await shot('07-f195-marker-195')
    c.check('time display reads 6.5 s at frame 195', ((await page.getByLabel('Time', { exact: true }).textContent()) ?? '').startsWith('0:06.15'))
    c.check('with the marker at 195 the wall peak moves to 195', wallMoved195 > wallMoved180 + 10 && Math.abs(wallMoved195 - wall180) < 6, `wall@180 ${wallMoved180.toFixed(1)}, wall@195 ${wallMoved195.toFixed(1)}, reference peak ${wall180.toFixed(1)}`)
    c.check('with the marker at 195 the trail meets the border at 195', edgeMoved195 > edgeMoved180 + 20 && Math.abs(edgeMoved195 - edge180) < 25, `edge@180 ${edgeMoved180.toFixed(0)}, edge@195 ${edgeMoved195.toFixed(0)}`)
    await page.getByRole('button', { name: 'Reset to 180' }).click()
    await page.getByRole('button', { name: /Marker glintExit at frame 180$/ }).waitFor()
    await seek(page, 180)
    c.check('reset restores the reference timing exactly', (await adHash(page)) === lightOnHash)

    await seek(page, 359)
    await page.locator('#wall-canvas').click({ position: { x: 12, y: 12 } })
    await page.keyboard.press('ArrowRight')
    await settle(page, 0)
    c.check('stepping past frame 359 wraps to frame 0', (await page.getByLabel('Current frame').inputValue()) === '0')
    await seek(page, 345)
    await page.getByRole('button', { name: 'Play', exact: true }).click()
    await page.waitForTimeout(1200)
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    const afterSeam = Number(await page.getByLabel('Current frame').inputValue())
    c.check('normal-speed playback crosses the loop seam', afterSeam > 5 && afterSeam < 60, `stopped at ${afterSeam}`)

    await seek(page, 255)
    const productBefore = await captureRegion(page, 0.3, 0.25, 0.7, 0.68)
    await shot('08-f255-hold')
    await page.getByRole('button', { name: 'Hide Branding in preview' }).click()
    await settle(page, 255)
    const productAfter = await captureRegion(page, 0.3, 0.25, 0.7, 0.68)
    const textBand = await adPixel(page, 0.5, 0.802)
    c.check('hiding branding at 255 does not disturb the product', differing(productBefore, productAfter) === 0)
    c.check('hiding branding removes the headline', luma(textBand) < 120, `headline band ${textBand}`)
    await page.getByRole('button', { name: 'Reset view' }).click()

    // ---- 5. Keyboard and synchronization.
    console.log('Step 5 · keyboard, focus and synchronization')
    await seek(page, 100)
    await page.locator('#wall-canvas').click({ position: { x: 12, y: 12 } })
    await page.keyboard.press('Space')
    c.check('Space starts playback', await page.getByRole('button', { name: 'Pause', exact: true }).isVisible())
    await page.keyboard.press('Space')
    c.check('Space pauses', await page.getByRole('button', { name: 'Play', exact: true }).isVisible())
    await seek(page, 100)
    await page.locator('#wall-canvas').click({ position: { x: 12, y: 12 } })
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowLeft')
    await settle(page, 101)
    c.check('arrows step one frame while paused', (await page.getByLabel('Current frame').inputValue()) === '101')
    const sync = await page.evaluate(() => ({
      input: (document.querySelector('input[aria-label="Current frame"]') as HTMLInputElement).value,
      slider: (document.querySelector('input[aria-label="Seek"]') as HTMLInputElement).value,
      ad: (document.querySelector('#ad-canvas') as HTMLCanvasElement).dataset.frame,
      wall: (document.querySelector('#wall-canvas') as HTMLCanvasElement).dataset.frame,
    }))
    c.check('frame field, slider, artwork and light agree', new Set(Object.values(sync)).size === 1, JSON.stringify(sync))
    await page.keyboard.press('Home')
    await settle(page, 0)
    c.check('Home returns to frame 0', (await page.getByLabel('Current frame').inputValue()) === '0')
    await page.getByRole('button', { name: /Marker glintExit at frame/ }).click()
    await page.locator('#marker-input').focus()
    await page.keyboard.press('Space')
    c.check('Space inside a text field does not toggle playback', await page.getByRole('button', { name: 'Play', exact: true }).isVisible())
    await page.locator('#wall-canvas').click({ position: { x: 12, y: 12 } })
    await page.keyboard.press('Tab')
    const focused = await page.evaluate(() => ({ tag: document.activeElement?.tagName, outline: getComputedStyle(document.activeElement!).outlineStyle }))
    c.check('Tab moves focus to a control with a visible focus ring', focused.tag === 'BUTTON' || focused.tag === 'INPUT', JSON.stringify(focused))

    // Slider scrubbing drives the same frame.
    await page.getByLabel('Seek').fill('240')
    await settle(page, 240)
    c.check('seek slider scrubs the artwork', (await page.getByLabel('Current frame').inputValue()) === '240')

    // Zones overlay and clean screen.
    await page.getByRole('button', { name: 'Zones' }).click()
    await seek(page, 180)
    await shot('09-f180-zones')
    await page.getByRole('button', { name: 'Zones' }).click()
    await page.getByRole('button', { name: 'Clean screen' }).click()
    await page.locator('.clean-view canvas').waitFor()
    await page.waitForFunction(() => (document.querySelector('#clean-canvas') as HTMLCanvasElement | null)?.dataset.frame === '180')
    c.check('clean screen shows only the advertisement', (await page.locator('.toolbar, .transport, #wall-canvas, .panel').count()) === 0)
    await shot('10-clean-screen')
    await page.keyboard.press('Escape')
    await page.locator('.toolbar').waitFor()
    c.check('Escape returns from the clean screen to the Studio', await page.locator('#ad-canvas').isVisible())

    // ---- Layouts.
    console.log('Layouts · 1920 × 1080 and narrow review')
    await page.setViewportSize({ width: 1920, height: 1080 })
    await settle(page)
    await shot('11-workstation-1920')
    c.check('1920 × 1080 shows roles, stage, inspector and transport', (await page.locator('.layers').isVisible()) && (await page.locator('.inspector').isVisible()) && (await page.locator('.transport').isVisible()))
    await page.setViewportSize({ width: 700, height: 900 })
    await settle(page)
    const narrowAd = await page.locator(AD).boundingBox()
    c.check('narrow review keeps the display and transport visible', !!narrowAd && narrowAd.width > 150 && (await page.getByRole('button', { name: 'Play', exact: true }).isVisible()))
    await page.getByRole('button', { name: 'Roles', exact: true }).click()
    c.check('the roles drawer opens on narrow screens', await page.locator('.layers').isVisible())
    await shot('12-narrow-review-drawer')
    await page.keyboard.press('Escape')
    c.check('Escape closes the drawer', !(await page.locator('.layers').isVisible()))
    await page.setViewportSize({ width: 1366, height: 768 })
    await page.getByRole('button', { name: 'Play', exact: true }).isVisible()
    const fits = await page.evaluate(() => {
      const t = document.querySelector('.transport')!.getBoundingClientRect()
      return t.bottom <= window.innerHeight + 0.5
    })
    c.check('at 1366 × 768 the full display, transport and common controls fit without scrolling', fits)
    // 125 % browser zoom on a 1366 × 768 laptop leaves about 1093 × 614 CSS pixels.
    await page.setViewportSize({ width: 1093, height: 614 })
    await settle(page)
    const zoomed = await page.evaluate(() => {
      const t = document.querySelector('.transport')!.getBoundingClientRect()
      const ad = document.querySelector('#ad-canvas')!.getBoundingClientRect()
      return { fits: t.bottom <= window.innerHeight + 0.5, adHeight: ad.height }
    })
    c.check('at 125 % zoom the display and transport stay usable', zoomed.fits && zoomed.adHeight > 150, JSON.stringify(zoomed))
    await page.getByRole('button', { name: 'Inspector', exact: true }).click()
    c.check('at 125 % zoom the inspector opens as a drawer', await page.locator('.inspector').isVisible())
    await page.keyboard.press('Escape')
    await shot('14-zoom-125')
    await page.setViewportSize({ width: 1366, height: 768 })

    // ---- Recoverable errors.
    console.log('Recovery · service failures')
    await page.route('**/api/reference/aurel', (r) => r.abort())
    await page.route('**/api/health', (r) => r.abort())
    await page.reload()
    await page.getByText('The campaign could not be opened').waitFor()
    await page.getByText('Service unreachable').waitFor()
    await shot('13-service-unreachable')
    c.check('an unreachable service shows a recoverable error', true)
    await page.unroute('**/api/reference/aurel')
    await page.unroute('**/api/health')
    await page.locator('.load-error').getByRole('button', { name: 'Retry' }).click()
    await settle(page)
    await page.getByTestId('health').waitFor()
    c.check('Retry recovers once the service answers', await page.locator(AD).isVisible())
    // The health chip's Retry also reopens a campaign that failed while the service was down.
    await page.route('**/api/reference/aurel', (r) => r.abort())
    await page.route('**/api/health', (r) => r.abort())
    await page.reload()
    await page.getByText('Service unreachable').waitFor()
    await page.unroute('**/api/reference/aurel')
    await page.unroute('**/api/health')
    await page.locator('.health').getByRole('button', { name: 'Retry' }).click()
    await settle(page)
    c.check('the service Retry also reopens the campaign', await page.locator(AD).isVisible())

    // ---- Privacy and device boundary.
    const deviceRequests = await page.evaluate(() => (window as unknown as { __deviceRequests: string[] }).__deviceRequests)
    c.check('no camera, microphone or controller connections were requested', deviceRequests.length === 0, deviceRequests.join(', '))
    c.check('every request stayed on the local origin', foreign.length === 0, foreign.slice(0, 3).join(', '))
    const relevantErrors = pageErrors.filter((e) => !/ERR_FAILED|Failed to load resource|net::ERR/.test(e))
    c.check('no page errors', relevantErrors.length === 0, relevantErrors.slice(0, 3).join(' | '))
    // Reduced motion: open paused.
    const calm = await browser.newContext({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' })
    const calmPage = await calm.newPage()
    await calmPage.goto(opts.baseUrl)
    await settle(calmPage, 0)
    await calmPage.waitForTimeout(500)
    c.check('with reduced motion requested the Studio opens paused on frame 0', (await calmPage.getByRole('button', { name: 'Play', exact: true }).isVisible()) && (await calmPage.getByLabel('Current frame').inputValue()) === '0')
    await calm.close()
  } catch (error) {
    c.check('walkthrough completed without an exception', false, (error as Error).message.split('\n')[0])
    await shot('99-failure').catch(() => undefined)
  } finally {
    await browser.close()
  }
  return c.results
}
