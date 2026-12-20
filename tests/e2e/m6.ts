// M6 browser walkthrough (T13–T15): the focused viewer simulator on the 2D
// reference, then the interactive AUREL with real 3D products built through
// the Studio importer, trace replay against real 3D, an explicitly saved Blue
// default, a v1 export played by the unchanged player, and failure paths.
import { chromium, type Page } from 'playwright-core'
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { CheckResult } from './walkthrough.ts'

export type M6Options = { baseUrl: string; channel: 'msedge' | 'chrome'; proofDir: string; workspaceDir: string; tmpDir: string; playerPort: number; headed?: boolean }

const ROOT = resolve(import.meta.dir, '../..')
const AD = '#ad-canvas'

async function ready(page: Page, frame = 120) {
  await page.waitForFunction(
    ([sel, f]) => {
      const c = document.querySelector(sel as string) as HTMLCanvasElement | null
      return c?.dataset.frame === String(f) && c.dataset.pending === '0'
    },
    [AD, frame] as const,
    { timeout: 30_000 },
  )
  await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(() => r(null))); setTimeout(() => r(null), 250) }))
}

const hash = (page: Page) =>
  page.evaluate((sel) => {
    const c = document.querySelector(sel) as HTMLCanvasElement
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    let h = 0x811c9dc5
    for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i]!, 0x01000193) >>> 0
    return h.toString(16)
  }, AD)

const readout = async (page: Page) => (await page.getByTestId('sim-readout').evaluate((e) => ({ ...(e as HTMLElement).dataset }))) as Record<string, string>
const canvasData = async (page: Page) => (await page.locator(AD).evaluate((e) => ({ ...(e as HTMLElement).dataset }))) as Record<string, string>

export async function runM6(opts: M6Options): Promise<CheckResult[]> {
  const results: CheckResult[] = []
  const check = (name: string, ok: boolean, detail?: string) => {
    results.push({ name, ok, ...(detail ? { detail } : {}) })
    console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`)
  }
  const measures: string[] = []
  const browser = await chromium.launch({ channel: opts.channel, headless: !opts.headed })
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const shot = (name: string) => page.screenshot({ path: `${opts.proofDir}/${name}.png` })
  try {
    // ------------------------------------------------------------ T13 on the 2D reference
    console.log('T13 · focused viewer simulation on the 2D reference at frame 120')
    await page.goto(`${opts.baseUrl}?frame=120`)
    await ready(page)
    const base = await hash(page)
    await page.getByRole('button', { name: 'Simulate viewer' }).click()
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('role'))
    check('activating focuses the stage; a centred visitor leaves the frame unchanged', focused === 'application' && (await hash(page)) === base, `focus ${focused}`)
    const box = (await page.locator(AD).boundingBox())!
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.5)
    await page.waitForTimeout(150)
    const left = await hash(page)
    check('moving the pointer over the screen moves the visitor and the artwork while time stays frozen', (await readout(page)).yaw === '-14.4' && left !== base && (await canvasData(page)).frame === '120')
    await page.keyboard.press('d')
    await page.keyboard.press('d')
    check('A/D step the visitor by 0.05', (await readout(page)).yaw === '-10.8')
    for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -100)
    await page.waitForTimeout(150)
    check('the wheel approaches; crossing 0.65 enters near and reveals the CTA (time frozen)', (await readout(page)).mode === 'near')
    await shot('01-2d-near-cta')
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.52, { steps: 4 })
    await page.mouse.up()
    check('a horizontal drag is one swipe; with one product it is rejected, not counted', (await page.getByTestId('sim-events').innerText()).includes('swipeRight · rejected (only one product)') && (await readout(page)).swaps === '0')
    await page.keyboard.press('h')
    await page.waitForTimeout(100)
    check('H raises one shimmer', (await readout(page)).flare === 'true')
    await page.keyboard.down('h') // a held key repeats: no second raise accepted
    await page.waitForTimeout(80)
    await page.keyboard.up('h')
    {
      await page.getByLabel('Current frame').focus()
      const before = (await readout(page)).yaw
      await page.keyboard.press('a')
      check('keys typed into a text field never move the visitor', (await readout(page)).yaw === before)
      await page.keyboard.press('Escape')
    }
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    const beforeBlur = (await readout(page)).yaw
    await page.keyboard.press('d')
    check('after focus loss the simulator ignores keys', (await readout(page)).yaw === beforeBlur)
    await page.locator('.stage-scroll').focus()
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(250)
    check('transport arrows still step frames while simulating', (await canvasData(page)).frame === '121')
    await page.keyboard.press('ArrowLeft')
    await page.locator('.stage-scroll').focus()
    await page.keyboard.press('r')
    await ready(page)
    check('R resets to the exact authored frame', (await hash(page)) === base && (await readout(page)).mode === 'idle')
    await page.getByRole('button', { name: 'Simulate viewer' }).click()
    await ready(page)
    check('turning the simulator off removes it and restores the frame', (await page.getByTestId('sim-readout').count()) === 0 && (await hash(page)) === base)

    // ------------------------------------------------------------ T14/T15 interactive campaign
    console.log('T14/T15 · interactive AUREL with real 3D products')
    const kit = mkdtempSync(join(opts.tmpDir, 'kit copy '))
    for (const f of ['models/aurel-gold.glb', 'models/aurel-blue.glb', 'examples/interaction.json']) cpSync(join(ROOT, 'PostM5', f), join(kit, f.split('/').pop()!))
    await page.getByRole('button', { name: 'Projects', exact: true }).click()
    await page.getByLabel('Interaction binding').setInputFiles(join(kit, 'interaction.json'))
    await page.getByLabel('Product models (GLB)').setInputFiles([join(kit, 'aurel-gold.glb'), join(kit, 'aurel-blue.glb')])
    const t0 = Date.now()
    await page.getByRole('button', { name: 'Create interactive campaign' }).click()
    await page.waitForURL(/project=/, { timeout: 60_000 })
    measures.push(`create (2 imports + 2 stills + save) ${Date.now() - t0} ms`)
    const projectId = new URL(page.url()).searchParams.get('project')!
    rmSync(kit, { recursive: true, force: true })
    const t1 = Date.now()
    await page.goto(`${opts.baseUrl}?project=${projectId}&frame=120`)
    await ready(page)
    measures.push(`open + first 3D frame ${Date.now() - t1} ms`)
    const data = await canvasData(page)
    check('after deleting the kit copy, the project reloads and draws the real 3D Gold product', data.fallback === '' && data.variant === 'gold' && existsSync(join(opts.workspaceDir, 'projects', projectId)), JSON.stringify(data))
    const project = (await (await page.request.get(`${opts.baseUrl}api/projects/${projectId}`)).json()) as { revision: number; documents: { campaign: Record<string, any>; scene: { elements: Record<string, any>[] } } }
    const camp = project.documents.campaign
    check(
      'models are registered project assets with SHA-256 and still fallbacks; no kit path persisted',
      camp.version === '2.0.0' && camp.assets.filter((a: any) => a.mediaType === 'model/gltf-binary' && /^[0-9a-f]{64}$/.test(a.sha256) && a.fallbackAssetId).length === 2 && !/PostM5|models\/aurel-/.test(JSON.stringify(project.documents)),
    )
    await shot('02-3d-gold-120')
    const gold = await hash(page)

    // Replay the kit trace against real 3D (the expected file is read here, test side only).
    const expected = JSON.parse(readFileSync(join(ROOT, 'PostM5/examples/expected-replay.json'), 'utf8')) as Record<string, unknown>[]
    await page.getByRole('button', { name: 'Simulate viewer' }).click()
    await page.getByLabel('Load viewer trace').setInputFiles(join(ROOT, 'PostM5/examples/viewer-trace.json'))
    const step = async (n: number) => {
      for (let i = 0; i < n; i++) await page.getByRole('button', { name: 'Step', exact: true }).click()
      await ready(page)
    }
    await step(3)
    let r = await readout(page)
    check('trace at 800 ms: near, Gold, −9° viewer yaw on the real model', r.mode === 'near' && r.variant === 'gold' && r.yaw === '-9' && (await canvasData(page)).variant === 'gold')
    await shot('03-replay-800ms-gold-minus9')
    await step(2)
    r = await readout(page)
    check('trace at 1,300–1,390 ms: Blue replaces Gold exactly once', r.variant === 'blue' && r.swaps === '1' && (await canvasData(page)).variant === 'blue')
    await shot('04-replay-1390ms-blue')
    await step(5)
    r = await readout(page)
    check('trace at 2,500 ms: group mode centres Blue and suppresses the swipe', r.mode === 'group' && r.variant === 'blue' && r.yaw === '0')
    await shot('05-replay-2500ms-group')
    await step(6)
    r = await readout(page)
    check('trace at 4,900 ms: departure restores authored Gold (3 swaps counted)', r.mode === 'idle' && r.variant === 'gold' && r.swaps === '3')
    await page.getByRole('button', { name: 'Run all' }).click()
    const rows = await page.getByTestId('replay-table').locator('tbody tr').evaluateAll((trs) => trs.map((tr) => JSON.parse((tr as HTMLElement).dataset.row!)))
    const logical = rows.map((x) => ({ seq: x.seq, state: x.state, variant: x.variant, yawDeg: x.yawDeg, changed: x.changed, flare: x.flare, swaps: x.swaps }))
    check('all 18 replayed states in the Studio equal expected-replay.json', JSON.stringify(logical) === JSON.stringify(expected), `${rows.length} rows`)
    await ready(page)
    check('after the reset row the preview is the exact neutral Gold frame', (await hash(page)) === gold)
    await page.getByRole('button', { name: 'Back to live' }).click()

    // Live 3D interaction: rapid swipes are bounded by the cooldown and the drawn product always matches.
    await page.locator('.stage-scroll').focus()
    for (let i = 0; i < 10; i++) await page.keyboard.press('=')
    await page.waitForTimeout(50)
    await page.keyboard.press('=')
    for (let i = 0; i < 6; i++) await page.keyboard.press(i % 2 ? 'q' : 'e')
    await ready(page)
    r = await readout(page)
    check('six rapid swipes inside the 800 ms cooldown change the product once; the drawn variant matches', r.swaps === '1' && (await canvasData(page)).variant === r.variant, `swaps ${r.swaps} · readout ${r.variant} · canvas ${(await canvasData(page)).variant}`)
    const rendered = Number((await canvasData(page)).renderMs)
    measures.push(`preview render (cached 3D pose) ${rendered.toFixed(1)} ms at ${(await page.locator(AD).evaluate((c) => `${(c as HTMLCanvasElement).width}×${(c as HTMLCanvasElement).height}`))}`)
    const heap = await page.evaluate(() => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0)
    measures.push(`JS heap with both variants loaded ${(heap / 1048576).toFixed(1)} MiB`)
    await page.locator('.stage-scroll').focus()
    await page.keyboard.press('r')
    await page.getByRole('button', { name: 'Simulate viewer' }).click()
    await ready(page)
    check('leaving the simulation returns to the exact saved Gold preview', (await hash(page)) === gold)

    // A separate Gold copy, then an explicitly saved Blue default.
    const dup = (await (await page.request.post(`${opts.baseUrl}api/projects/${projectId}/duplicate`, { headers: { 'x-immersive-client': 'studio', 'content-type': 'application/json' }, data: { title: 'AUREL · Interactive Gold copy' } })).json()) as { id: string }
    await page.getByRole('button', { name: 'Campaign settings' }).click().catch(() => undefined)
    await page.getByRole('button', { name: 'Make Blue Hour the default' }).click()
    check('choosing a default is an unsaved edit, not a silent mutation', ((await page.getByTestId('save-state').textContent()) ?? '').includes('Unsaved'))
    await page.keyboard.press('Control+s')
    await page.getByTestId('save-state').filter({ hasText: /^Saved$/ }).waitFor()
    await page.reload()
    await ready(page)
    check('after saving and reloading, the neutral preview shows the Blue default', (await canvasData(page)).variant === 'blue')
    await shot('06-blue-default-saved')
    const goldCopy = (await (await page.request.get(`${opts.baseUrl}api/projects/${dup.id}`)).json()) as { documents: { campaign: { interaction: { defaultVariant: string } } } }
    check('the separate Gold copy is unchanged', goldCopy.documents.campaign.interaction.defaultVariant === 'gold')

    // Export the saved Blue default (draft quality), then again after simulated input.
    const t2 = Date.now()
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    await page.getByRole('button', { name: 'Export package' }).click()
    await page.getByTestId('export-job').filter({ hasText: 'Exported' }).waitFor({ timeout: 300_000 })
    measures.push(`full 3D export (360 frames 1080×1920, capture + encode + lighting + proof) ${((Date.now() - t2) / 1000).toFixed(1)} s`)
    const job1 = (await page.getByTestId('export-job').textContent()) ?? ''
    await page.getByRole('button', { name: 'Close' }).click()
    await page.getByRole('button', { name: 'Simulate viewer' }).click()
    await page.locator('.stage-scroll').focus()
    for (let i = 0; i < 12; i++) await page.keyboard.press('=')
    await page.waitForTimeout(60)
    await page.keyboard.press('=')
    await page.keyboard.press('e')
    await ready(page)
    check('a simulated selection changes the preview (Blue → Gold)', (await canvasData(page)).variant === 'gold')
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    await page.getByRole('button', { name: 'Export package' }).click()
    await page.getByTestId('export-job').filter({ hasText: 'Exported' }).waitFor({ timeout: 300_000 })
    const job2 = (await page.getByTestId('export-job').textContent()) ?? ''
    check('isolation: exporting after simulated input reuses the identical video (no input leaked)', job2.includes('video reused'), `${job1.slice(0, 60)} | ${job2.slice(0, 60)}`)
    await page.getByRole('button', { name: 'Close' }).click()
    const pkgs = readdirSync(join(opts.workspaceDir, 'packages')).filter((n) => n.startsWith(projectId)).sort()
    const pkg = join(opts.workspaceDir, 'packages', pkgs[0]!)
    const members = readdirSync(pkg).sort()
    const manifest = JSON.parse(readFileSync(join(pkg, 'manifest.json'), 'utf8'))
    check(
      'the export is an ordinary v1 package: exactly four members, 360 frames, 108,000 lighting bytes',
      JSON.stringify(members) === JSON.stringify(['lighting.rgb', 'manifest.json', 'poster.webp', 'video.mp4']) && manifest.version === '1.0.0' && manifest.video.frameCount === 360 && readFileSync(join(pkg, 'lighting.rgb')).length === 108_000,
    )
    // The unchanged v1 player plays it with the working master and models gone.
    const moved = mkdtempSync(join(opts.tmpDir, 'moved package '))
    cpSync(pkg, join(moved, 'pkg'), { recursive: true })
    const player = Bun.spawn([process.execPath, 'scripts/play-ad.ts', join(moved, 'pkg'), '--simulate', '--port', String(opts.playerPort), '--player-root', join(opts.tmpDir, 'm6 player'), '--no-build', '--parent-pid', String(process.pid)], { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' })
    try {
      const p = await browser.newPage({ viewport: { width: 1366, height: 768 } })
      for (let i = 0; i < 100; i++) {
        try {
          if ((await fetch(`http://127.0.0.1:${opts.playerPort}/api/player/state`)).ok) break
        } catch {
          // starting
        }
        await Bun.sleep(100)
      }
      await p.goto(`http://127.0.0.1:${opts.playerPort}/player.html`)
      await p.getByText('Playing').first().waitFor({ timeout: 20_000 })
      await p.waitForTimeout(1500)
      const t = await p.evaluate(() => (document.querySelector('video') as HTMLVideoElement).currentTime)
      await p.screenshot({ path: `${opts.proofDir}/07-v1-player-3d-film.png` })
      check('the unchanged v1 player plays the 3D film offline from a moved copy', t > 0.5, `currentTime ${t.toFixed(2)} s`)
      await p.close()
    } finally {
      player.kill()
      await player.exited
    }

    // ------------------------------------------------------------ failure paths
    console.log('T14 · failure paths')
    await page.getByRole('button', { name: 'Simulate viewer' }).click().catch(() => undefined)
    await page.getByRole('button', { name: /^Expand Subject/ }).click().catch(() => undefined)
    await page.getByRole('button', { name: 'hero', exact: true }).click()
    const before = (await (await page.request.get(`${opts.baseUrl}api/projects/${projectId}`)).json()) as { revision: number }
    const bad = join(opts.tmpDir, 'broken.glb')
    const bytes = readFileSync(join(ROOT, 'PostM5/models/aurel-gold.glb'))
    await Bun.write(bad, bytes.subarray(0, bytes.length - 64))
    await page.getByLabel('Replace 3D model').setInputFiles(bad)
    await page.locator('.model-artwork [role="alert"]').waitFor({ timeout: 15_000 })
    const msg = (await page.locator('.model-artwork [role="alert"]').textContent()) ?? ''
    const after = (await (await page.request.get(`${opts.baseUrl}api/projects/${projectId}`)).json()) as { revision: number }
    check('a corrupt GLB is refused with the exact condition; the project is unchanged', /truncated/.test(msg) && after.revision === before.revision && ((await page.getByTestId('save-state').textContent()) ?? '').includes('Saved'), msg.slice(0, 90))
    await shot('08-corrupt-model-refused')

    const nogl = await browser.newPage({ viewport: { width: 1366, height: 768 } })
    await nogl.goto(`${opts.baseUrl}?project=${projectId}&frame=120&webgl=off`)
    await ready(nogl)
    const ng = (await nogl.locator(AD).evaluate((e) => ({ ...(e as HTMLElement).dataset }))) as Record<string, string>
    await nogl.getByRole('button', { name: 'hero', exact: true }).click().catch(() => undefined)
    const warned = await nogl.getByText(/3D is unavailable here/).count()
    await nogl.screenshot({ path: `${opts.proofDir}/09-no-webgl-still-fallback.png` })
    check('without WebGL the preview draws the still fallback and says so', ng.fallback === 'hero:still' && warned > 0, ng.fallback)
    await nogl.close()
    check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
    console.log(`  · measured: ${measures.join(' · ')}`)
    results.push({ name: `measurements: ${measures.join(' · ')}`, ok: true })
  } catch (error) {
    const where = ((error as Error).stack ?? '').split('\n').find((l) => l.includes('m6.ts')) ?? ''
    check('M6 walkthrough completed without an exception', false, `${(error as Error).message.split('\n')[0]} ${where.trim()}`)
    await shot('99-failure').catch(() => undefined)
  } finally {
    await browser.close()
  }
  return results
}
