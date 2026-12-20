// T11 browser check: simulated viewer at a held frame in the Studio preview.
import { chromium, type Page } from 'playwright-core'
import type { CheckResult } from './walkthrough.ts'

export type M5Options = { baseUrl: string; channel: 'msedge' | 'chrome'; proofDir: string; headed?: boolean }

const AD = '#ad-canvas'

async function settle(page: Page) {
  await page.waitForFunction((sel) => (document.querySelector(sel) as HTMLCanvasElement | null)?.dataset.frame === '120', AD, { timeout: 15_000 })
  await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(() => r(null))); setTimeout(() => r(null), 250) }))
}

const pixels = (page: Page, sel = AD) =>
  page.evaluate((sel) => {
    const c = document.querySelector(sel) as HTMLCanvasElement
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    let h = 0x811c9dc5
    for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i]!, 0x01000193) >>> 0
    // Wordmark: centroid of bright pixels in the top band (letters), robust to the moving backdrop behind them.
    let sx = 0
    let sy = 0
    let n = 0
    for (let y = Math.floor(c.height * 0.07); y < c.height * 0.15; y++)
      for (let x = 0; x < c.width; x++) {
        const o = (y * c.width + x) * 4
        if (d[o]! + d[o + 1]! + d[o + 2]! > 600) (sx += x), (sy += y), n++
      }
    // Darkest pixel on the outer columns: an exposed edge would be pure black.
    let edgeMin = 765
    for (let y = 0; y < c.height; y++)
      for (const x of [0, c.width - 1]) {
        const o = (y * c.width + x) * 4
        edgeMin = Math.min(edgeMin, d[o]! + d[o + 1]! + d[o + 2]!)
      }
    const region = (u0: number, v0: number, u1: number, v1: number) => {
      let s = 0
      for (let y = Math.floor(v0 * c.height); y < v1 * c.height; y++) for (let x = Math.floor(u0 * c.width); x < u1 * c.width; x++) s += d[(y * c.width + x) * 4]!
      return s
    }
    return { size: `${c.width}x${c.height}`, hash: h.toString(16), word: [sx / n, sy / n], edgeMin, backdrop: region(0.02, 0.3, 0.2, 0.5), plinth: region(0.35, 0.8, 0.65, 0.9) }
  }, sel)

const rightWall = (page: Page) =>
  page.evaluate(() => {
    const wall = document.querySelector('#wall-canvas') as HTMLCanvasElement
    const ad = document.querySelector('#ad-canvas')!.getBoundingClientRect()
    const w = wall.getBoundingClientRect()
    const k = wall.width / w.width
    const d = wall.getContext('2d')!.getImageData(Math.round((ad.right - w.left + ad.width * 0.12) * k), Math.round((ad.top + ad.height * 0.5 - w.top) * k), 1, 1).data
    return d[0]! + d[1]! + d[2]!
  })

export async function runM5(opts: M5Options): Promise<CheckResult[]> {
  const results: CheckResult[] = []
  const check = (name: string, ok: boolean, detail?: string) => {
    results.push({ name, ok, ...(detail ? { detail } : {}) })
    console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`)
  }
  const browser = await chromium.launch({ channel: opts.channel, headless: !opts.headed })
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const setRange = (label: string, v: number) => page.getByLabel(label).fill(String(v))
  try {
    console.log('T11 · simulated viewer at frame 120')
    await page.goto(`${opts.baseUrl}?frame=120`)
    await settle(page)
    const sourceBefore = await page.evaluate(async () => JSON.stringify((await (await fetch('/api/reference/aurel')).json()).documents))
    const base = await pixels(page)
    const wallBase = await rightWall(page)
    await page.getByRole('button', { name: 'Simulate viewer', exact: true }).click()
    await settle(page)
    check('a centred viewer leaves the frame byte-identical', (await pixels(page)).hash === base.hash)

    await setRange('Viewer position', 0)
    await settle(page)
    const left = await pixels(page)
    await page.screenshot({ path: `${opts.proofDir}/01-viewer-left.png` })
    await setRange('Viewer position', 1)
    await settle(page)
    const right = await pixels(page)
    await page.screenshot({ path: `${opts.proofDir}/02-viewer-right.png` })
    check('moving the viewer moves the backdrop (relative travel)', left.backdrop !== right.backdrop && left.hash !== right.hash)
    check('the wordmark stays fixed', Math.abs(left.word[0]! - base.word[0]!) < 0.5 && Math.abs(right.word[0]! - base.word[0]!) < 0.5 && Math.abs(right.word[1]! - base.word[1]!) < 0.5, `centroid x ${base.word[0]!.toFixed(1)} / ${left.word[0]!.toFixed(1)} / ${right.word[0]!.toFixed(1)}`)
    check('the plinth under the product stays put', Math.abs(left.plinth - right.plinth) / base.plinth < 0.02, `plinth ${base.plinth} / ${left.plinth} / ${right.plinth}`)
    check('no exposed edges at the extremes', left.edgeMin > 0 && right.edgeMin > 0, `darkest edge pixel ${left.edgeMin} / ${right.edgeMin}`)

    await setRange('Viewer proximity', 1)
    await settle(page)
    const wallNear = await rightWall(page)
    check('a nearer viewer gets gently more wall light', wallNear > wallBase && wallNear < wallBase * 1.6 + 30, `wall ${wallBase} → ${wallNear}`)
    await page.screenshot({ path: `${opts.proofDir}/03-viewer-near.png` })

    // Reset, compared within the same canvas instance: exact.
    await page.getByRole('button', { name: 'Reset viewer' }).click()
    await settle(page)
    const reset = await pixels(page)
    check('reset reproduces the authored frame exactly', reset.hash === base.hash, `${base.size} ${base.hash} → ${reset.size} ${reset.hash}`)

    // The clean screen never shows viewer effects. Two clean-screen visits are two
    // GPU-backed canvases (not bit-identical across instances), so compare visible
    // differences: no pixel may differ by more than 12 levels.
    const cleanSnapshot = async () => {
      await page.getByRole('button', { name: 'Clean screen' }).click()
      await page.waitForFunction(() => (document.querySelector('#clean-canvas') as HTMLCanvasElement | null)?.dataset.frame === '120')
      await page.waitForTimeout(250)
      // Keep pixels inside the page; only counts cross the test connection.
      const data = await page.evaluate(() => {
        const c = document.querySelector('#clean-canvas') as HTMLCanvasElement
        const now = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
        const w = window as unknown as { __clean?: Uint8ClampedArray }
        const prev = w.__clean
        w.__clean = now
        if (!prev) return { first: true, visible: 0, same: true }
        let visible = 0
        for (let i = 0; i < now.length; i += 4) if (Math.abs(now[i]! - prev[i]!) + Math.abs(now[i + 1]! - prev[i + 1]!) + Math.abs(now[i + 2]! - prev[i + 2]!) > 12) visible++
        return { first: false, visible, same: now.length === prev.length }
      })
      await page.keyboard.press('Escape')
      await page.locator('.toolbar').waitFor()
      return data
    }
    await cleanSnapshot()
    // Reset clears the session but keeps the simulator on (M6); switch it on only if needed.
    const toggle = page.getByRole('button', { name: 'Simulate viewer', exact: true })
    if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
    await setRange('Viewer position', 0)
    await setRange('Viewer proximity', 1)
    const cmp = await cleanSnapshot()
    check('the clean screen ignores the simulated viewer', cmp.same && cmp.visible === 0, `${cmp.visible} visibly different pixels`)
    await page.getByRole('button', { name: 'Reset viewer' }).click()
    const sourceAfter = await page.evaluate(async () => JSON.stringify((await (await fetch('/api/reference/aurel')).json()).documents))
    check('source documents are unchanged and nothing was marked unsaved', sourceAfter === sourceBefore && ((await page.getByTestId('save-state').textContent()) ?? '').includes('read-only'))
    check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
  } catch (error) {
    const where = ((error as Error).stack ?? '').split('\n').find((l) => l.includes('m5.ts')) ?? ''
    check('T11 walkthrough completed without an exception', false, `${(error as Error).message.split('\n')[0]} ${where.trim()}`)
  } finally {
    await browser.close()
  }
  return results
}
