// M2 browser walkthrough: durable edits (T04) and the reusable template (T05).
// Runs against the production build with a throwaway workspace. Proofs: proofs/m2/.
import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright-core'
import { makePng } from '../png.ts'
import type { CheckResult } from './walkthrough.ts'

export type M2Options = {
  baseUrl: string
  channel: 'msedge' | 'chrome'
  proofDir: string
  workspaceDir: string
  restartService: () => Promise<void>
  headed?: boolean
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
  // Two animation frames, with a timer fallback: background tabs throttle rAF and must never hang the suite.
  await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(() => r(null))); setTimeout(() => r(null), 250) }))
}

async function seek(page: Page, frame: number) {
  const input = page.getByLabel('Current frame')
  await input.fill(String(frame))
  await input.press('Enter')
  await settle(page, frame)
}

async function adHash(page: Page): Promise<string> {
  return page.evaluate((sel) => {
    const c = document.querySelector(sel) as HTMLCanvasElement
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    let h = 0x811c9dc5
    for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i]!, 0x01000193) >>> 0
    return h.toString(16)
  }, AD)
}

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

const saveState = (page: Page) => page.getByTestId('save-state').textContent()
const projectId = (page: Page) => new URL(page.url()).searchParams.get('project')

async function selectElement(page: Page, role: string, id: string) {
  const expand = page.getByRole('button', { name: `Expand ${role}` })
  if (await expand.count()) await expand.click()
  await page.getByRole('button', { name: id, exact: true }).click()
}

async function editCopy(page: Page, text: string) {
  const field = page.getByRole('group', { name: /^Edit / }).getByLabel('Copy', { exact: true })
  await field.fill(text)
  await field.press('Enter')
}

async function api(page: Page, path: string): Promise<any> {
  return page.evaluate(async (p) => (await fetch(p, { cache: 'no-store' })).json(), path)
}

export async function runM2(opts: M2Options): Promise<CheckResult[]> {
  const results: CheckResult[] = []
  const check = (name: string, ok: boolean, detail?: string) => {
    results.push({ name, ok, ...(detail ? { detail } : {}) })
    console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`)
  }
  const browser = await chromium.launch({ channel: opts.channel, headless: !opts.headed })
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const shot = (p: Page, name: string) => p.screenshot({ path: `${opts.proofDir}/${name}.png` })

  try {
    // ---- T04: duplicate the read-only reference and edit it.
    console.log('T04 · duplicate, edit, undo/redo, save')
    await page.goto(`${opts.baseUrl}?autoplay=0`)
    await settle(page)
    check('the reference opens read-only', ((await saveState(page)) ?? '').includes('read-only'))
    await page.getByRole('button', { name: 'Duplicate to edit' }).first().click()
    await page.waitForURL(/project=aurel-golden-copy/)
    await settle(page)
    check('Duplicate to edit opens an editable copy at revision 1', (await saveState(page)) === 'Saved' && (await page.locator('.identity .tag').first().textContent()) === 'r1')
    const golden = projectId(page)!

    await seek(page, 255)
    const before = await adHash(page)
    await selectElement(page, 'Branding', 'headline')
    await editCopy(page, 'Late Light')
    await settle(page, 255)
    check('editing the headline updates the artwork and marks the project unsaved', (await adHash(page)) !== before && (await saveState(page)) === 'Unsaved changes')
    await shot(page, '01-edited-unsaved')
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await settle(page, 255)
    check('Undo restores the saved artwork exactly', (await adHash(page)) === before && (await saveState(page)) === 'Saved')
    await page.getByRole('button', { name: 'Redo', exact: true }).click()
    await settle(page, 255)
    const edited = await adHash(page)
    check('Redo reapplies the edit', edited !== before)
    await page.locator('#wall-canvas').click({ position: { x: 12, y: 12 } })
    await page.keyboard.press('Control+z')
    await settle(page, 255)
    const undoneByKey = (await adHash(page)) === before
    await page.keyboard.press('Control+Shift+z')
    await settle(page, 255)
    check('Ctrl+Z and Ctrl+Shift+Z step through history', undoneByKey && (await adHash(page)) === edited)

    // Invalid edits are refused and leave the draft untouched.
    const size = page.getByRole('group', { name: /^Edit / }).getByLabel('Font size')
    await size.fill('5')
    await size.press('Enter')
    check('an out-of-range font size is refused', (await size.inputValue()) === '0.046' && (await adHash(page)) === edited)
    await page.getByRole('button', { name: /Marker glintExit at frame 180/ }).click()
    await page.locator('#marker-input').fill('300')
    await page.locator('#marker-input').press('Enter')
    const refused = (await page.locator('.inspector-error').textContent()) ?? ''
    check('a marker edit that breaks the timeline is refused with the reason', refused.includes('tracks.progress has two keyframes at frame 300'), refused.slice(0, 120))

    await page.keyboard.press('Control+s')
    await page.getByTestId('save-state').filter({ hasText: /^Saved$/ }).waitFor()
    check('Ctrl+S saves revision 2', (await page.locator('.identity .tag').first().textContent()) === 'r2')

    // ---- Reopen after reload and after a service restart.
    await page.reload()
    await settle(page)
    check('reload reopens the project from the URL at r2', projectId(page) === golden && (await page.locator('.identity .tag').first().textContent()) === 'r2')
    await opts.restartService()
    await page.reload()
    await settle(page)
    await selectElement(page, 'Branding', 'headline')
    const copyAfterRestart = await page.getByRole('group', { name: /^Edit / }).getByLabel('Copy', { exact: true }).inputValue()
    check('after a service restart the saved edit is still there', copyAfterRestart === 'Late Light', copyAfterRestart)

    // ---- Unsaved-change warning.
    await editCopy(page, 'Unsaved words')
    let sawBeforeUnload = false
    page.once('dialog', async (d) => {
      sawBeforeUnload = d.type() === 'beforeunload'
      await d.dismiss()
    })
    await page.close({ runBeforeUnload: true })
    await new Promise((r) => setTimeout(r, 500))
    check('leaving with unsaved work asks first', sawBeforeUnload)

    // ---- Stale second tab.
    console.log('T04 · stale second tab and copies')
    const a = await context.newPage()
    const b = await context.newPage()
    for (const p of [a, b]) {
      p.on('dialog', (d) => void d.accept())
      await p.bringToFront()
      await p.goto(`${opts.baseUrl}?autoplay=0&project=${golden}`)
      await settle(p)
    }
    if (await a.isClosed()) throw new Error('tab closed')
    // The page we closed may still be open if the beforeunload dialog was dismissed.
    if (!page.isClosed()) await page.close()
    // Only the foreground tab animates; bring each one forward before driving it.
    await a.bringToFront()
    await selectElement(a, 'Branding', 'cta')
    await editCopy(a, 'Saved by tab A')
    await a.keyboard.press('Control+s')
    await a.getByTestId('save-state').filter({ hasText: /^Saved$/ }).waitFor()
    await b.bringToFront()
    await selectElement(b, 'Branding', 'wordmark')
    await editCopy(b, 'TAB B')
    await b.getByRole('button', { name: 'Save', exact: true }).click()
    const banner = b.locator('.save-banner.is-conflict')
    await banner.waitFor()
    check('a save from a stale tab is refused, not overwritten', ((await banner.textContent()) ?? '').includes('now revision 3'))
    await shot(b, '02-stale-tab-conflict')
    const server = await api(a, `/api/projects/${golden}`)
    const wordmark = server.documents.scene.elements.find((e: any) => e.id === 'wordmark').content
    check('the newer revision on the service is intact', server.revision === 3 && wordmark === 'AUREL', `r${server.revision} wordmark ${wordmark}`)
    await b.getByRole('button', { name: 'Save my version as a copy' }).click()
    await b.waitForURL((u) => u.searchParams.get('project') !== golden)
    await settle(b)
    const copy = await api(b, `/api/projects/${projectId(b)}`)
    check('Save my version as a copy keeps the stale tab’s work separately', copy.documents.scene.elements.find((e: any) => e.id === 'wordmark').content === 'TAB B')
    await b.close()
    await a.bringToFront()

    // Duplicate through the Projects dialog and change only the copy.
    await a.getByRole('button', { name: 'Projects', exact: true }).click()
    await a.getByRole('button', { name: /^Duplicate AUREL · Golden Hour \(copy\)$/ }).click()
    await a.getByRole('button', { name: /^Open AUREL · Golden Hour \(copy\) \(copy\)$/ }).first().waitFor()
    await shot(a, '03-projects-dialog')
    await a.getByRole('button', { name: /^Open AUREL · Golden Hour \(copy\) \(copy\)$/ }).first().click()
    await settle(a)
    const dupId = projectId(a)!
    await selectElement(a, 'Branding', 'headline')
    await editCopy(a, 'Only the duplicate')
    await a.keyboard.press('Control+s')
    await a.getByTestId('save-state').filter({ hasText: /^Saved$/ }).waitFor()
    const source = await api(a, `/api/projects/${golden}`)
    check('changing the duplicate never changes its source', dupId !== golden && source.revision === 3 && source.documents.scene.elements.find((e: any) => e.id === 'headline').content === 'Late Light')

    // ---- T05: both briefs through one template.
    console.log('T05 · briefs, product replacement and aspect ratio')
    const fromBrief = async (name: string, patch?: (p: Page) => Promise<void>) => {
      const previous = projectId(a)
      await a.getByRole('button', { name: 'Projects', exact: true }).click()
      await a.getByRole('button', { name: `Load ${name}` }).click()
      if (patch) await patch(a)
      await a.getByRole('button', { name: 'Create project' }).click()
      await a.waitForURL((u) => !!u.searchParams.get('project') && u.searchParams.get('project') !== previous)
      await settle(a)
      return projectId(a)!
    }
    const goldenBrief = await fromBrief('golden-hour.json')
    await seek(a, 255)
    const goldenPixels = { body: await adPixel(a, 0.5, 0.6), shoulder: await adPixel(a, 0.27, 0.42), headline: await adHash(a) }
    await a.locator(AD).screenshot({ path: `${opts.proofDir}/04-golden-255.png` })
    const blueId = await fromBrief('blue-hour.json')
    await seek(a, 255)
    const blueBody = await adPixel(a, 0.5, 0.6)
    await a.locator(AD).screenshot({ path: `${opts.proofDir}/05-blue-255.png` })
    check('Golden Hour and Blue Hour come from their briefs', goldenBrief === 'aurel-golden' && blueId === 'aurel-blue', `${goldenBrief}, ${blueId}`)
    check('Blue Hour is cool where Golden Hour is warm', blueBody[2] > blueBody[0] && goldenPixels.body[0] > goldenPixels.body[2], `golden ${goldenPixels.body} · blue ${blueBody}`)
    await selectElement(a, 'Subject', 'hero')
    check('Blue Hour uses the round bottle', (await a.getByRole('group', { name: 'Edit hero' }).getByLabel('Product', { exact: true }).inputValue()) === 'round')
    const goldenSource = await api(a, '/api/projects/aurel-golden')
    const golden255 = goldenSource.documents.scene.elements.find((e: any) => e.id === 'headline').content
    check('the Golden Hour project is unaffected by Blue Hour', golden255 === 'Golden Hour')

    // Palette and light edits through the inspector.
    await seek(a, 255)
    const beforePalette = await adHash(a)
    await a.getByRole('button', { name: 'Campaign settings' }).click()
    await a.getByLabel('Palette type').fill('#ffd700')
    await a.getByTestId('save-state').filter({ hasText: 'Unsaved changes' }).waitFor()
    await settle(a, 255)
    check('changing a palette color recolors the artwork', (await adHash(a)) !== beforePalette)
    await seek(a, 180)
    const rightWall = () =>
      a.evaluate(() => {
        const wall = document.querySelector('#wall-canvas') as HTMLCanvasElement
        const ad = document.querySelector('#ad-canvas')!.getBoundingClientRect()
        const w = wall.getBoundingClientRect()
        const k = wall.width / w.width
        const d = wall.getContext('2d')!.getImageData(Math.round((ad.right - w.left + ad.width * 0.12) * k), Math.round((ad.top + ad.height / 2 - w.top) * k), 1, 1).data
        return (d[0]! + d[1]! + d[2]!) / 3
      })
    const wallBefore = await rightWall()
    const adBefore = await adHash(a)
    await a.getByRole('button', { name: 'Expand Environmental Lighting' }).click()
    await a.getByRole('button', { name: 'bottle-glint-wall', exact: true }).click()
    const intensity = a.getByRole('group', { name: 'Edit cue bottle-glint-wall' }).getByLabel('Intensity')
    await intensity.fill('0.9')
    await intensity.press('Enter')
    await settle(a, 180)
    const wallAfter = await rightWall()
    check('a cue intensity edit brightens the wall and leaves the ad pixels unchanged', wallAfter > wallBefore + 10 && (await adHash(a)) === adBefore, `wall ${wallBefore.toFixed(0)} → ${wallAfter.toFixed(0)}`)
    await a.getByRole('button', { name: 'Undo', exact: true }).click()
    await a.getByRole('button', { name: 'Undo', exact: true }).click()
    await a.getByTestId('save-state').filter({ hasText: /^Saved$/ }).waitFor()
    check('two undos return the project to its saved state', true)
    await selectElement(a, 'Subject', 'hero')

    // Replace the product with a local transparent PNG: no code change.
    const credit = a.getByLabel('Credit')
    await credit.fill('Test fixture · generated ellipse')
    await a.getByLabel('Import product image').setInputFiles({ name: 'cool-bottle.png', mimeType: 'image/png', buffer: Buffer.from(makePng(300, 500)) })
    await a.locator('.product-artwork .ok-note').waitFor()
    await seek(a, 255)
    await a.waitForFunction(() => true)
    await a.waitForTimeout(300)
    await settle(a, 255)
    const inside = await adPixel(a, 0.5, 0.5)
    const corner = await adPixel(a, 0.27, 0.27) // inside the product box, outside the ellipse
    check('an imported transparent PNG replaces the product', Math.abs(inside[0] - 60) < 12 && Math.abs(inside[1] - 120) < 12 && Math.abs(inside[2] - 200) < 12, `center ${inside}`)
    check('transparent pixels show the set behind the new product', corner[2] < 150, `box corner ${corner}`)
    await seek(a, 120)
    const glintOutside = await adPixel(a, 0.27, 0.27)
    check('the glint stays inside the new product’s alpha', glintOutside.join() === corner.join() || glintOutside[0] < 140, `corner at 120 ${glintOutside}`)
    await a.keyboard.press('Control+s')
    await a.getByTestId('save-state').filter({ hasText: /^Saved$/ }).waitFor()
    await seek(a, 255)
    await a.locator(AD).screenshot({ path: `${opts.proofDir}/06-replaced-product-255.png` })
    await a.reload()
    await settle(a)
    await seek(a, 255)
    await a.waitForTimeout(300)
    await settle(a, 255)
    const reloaded = await adPixel(a, 0.5, 0.5)
    check('the replacement survives a reload', Math.abs(reloaded[2] - 200) < 12, `center ${reloaded}`)

    // A file that is not an image is refused, and the project stays open.
    await selectElement(a, 'Subject', 'hero')
    await a.getByLabel('Credit').fill('bad file')
    await a.getByLabel('Import product image').setInputFiles({ name: 'not-an-image.png', mimeType: 'image/png', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') })
    const uploadError = a.locator('.product-artwork .error')
    await uploadError.waitFor()
    check('an invalid upload is refused with a reason', ((await uploadError.textContent()) ?? '').includes('could not be decoded'))

    // A missing asset file is reported, not fatal.
    const assetDir = join(opts.workspaceDir, 'projects', blueId, 'assets')
    for (const f of readdirSync(assetDir)) rmSync(join(assetDir, f))
    await a.reload()
    await settle(a)
    await a.getByText(/path refers to a missing file/).first().waitFor()
    check('a missing asset is reported and the project stays open', await a.locator(AD).isVisible())

    // A second aspect ratio from the same template.
    const wide = await fromBrief('golden-hour.json', async (p) => {
      await p.getByLabel('Project id').fill('aurel-golden-wide')
      await p.getByLabel('Format').selectOption('landscape')
    })
    await seek(a, 255)
    const box = await a.locator(AD).boundingBox()
    check('a landscape project opens at 16:9', wide === 'aurel-golden-wide' && !!box && Math.abs(box.width / box.height - 16 / 9) < 0.02)
    await a.locator(AD).screenshot({ path: `${opts.proofDir}/07-landscape-255.png` })
    await shot(a, '08-landscape-studio')

    // All projects reopen independently.
    const list = await api(a, '/api/projects')
    const ids = list.projects.map((p: any) => p.id)
    check('the original and both variants are independently listed', ['aurel-golden', 'aurel-blue', 'aurel-golden-wide', golden].every((id) => ids.includes(id)), ids.join(', '))
    check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
  } catch (error) {
    const where = ((error as Error).stack ?? '').split('\n').find((l) => l.includes('m2.ts')) ?? ''
    check('M2 walkthrough completed without an exception', false, `${(error as Error).message.split('\n')[0]} ${where.trim()}`)
    for (const p of context.pages()) await p.screenshot({ path: `${opts.proofDir}/99-failure.png` }).catch(() => undefined)
  } finally {
    await browser.close()
  }
  return results
}
