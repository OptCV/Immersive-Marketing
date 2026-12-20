// bun run check — noninteractive project-wide check:
//   1. strict type checks (app + portable core boundary)
//   2. unit and integration tests (bun test)
//   3. production build
//   4. browser walkthrough (installed Edge/Chrome), unless --fast
// A missing browser is reported as SKIPPED, never as passed.
import { BUN, TSC, VITE, findBrowser, run } from './lib.ts'

const fast = process.argv.includes('--fast')
type Step = { name: string; cmd?: string[]; skip?: string }
const steps: Step[] = [
  { name: 'typecheck (app)', cmd: [BUN, TSC, '--noEmit', '-p', 'tsconfig.json'] },
  { name: 'typecheck (portable core: no DOM/Bun types)', cmd: [BUN, TSC, '--noEmit', '-p', 'tsconfig.core.json'] },
  { name: 'unit + integration tests', cmd: [BUN, 'test', 'tests/unit', 'tests/integration'] },
  { name: 'production build', cmd: [BUN, VITE, 'build', '--logLevel', 'warn'] },
  fast
    ? { name: 'browser walkthrough', skip: 'skipped by --fast' }
    : findBrowser()
      ? { name: 'browser walkthrough', cmd: [BUN, 'scripts/e2e.ts', '--no-build'] }
      : { name: 'browser walkthrough', skip: 'SKIPPED: no Edge or Chrome installed (browser checks unverified)' },
]

const results: { name: string; status: string; ms: number }[] = []
for (const step of steps) {
  if (step.skip) {
    results.push({ name: step.name, status: step.skip, ms: 0 })
    continue
  }
  console.log(`\n── ${step.name}`)
  const t0 = performance.now()
  const code = await run(step.cmd!)
  results.push({ name: step.name, status: code === 0 ? 'passed' : `FAILED (exit ${code})`, ms: performance.now() - t0 })
}

console.log('\n── summary')
for (const r of results) console.log(`  ${r.status.padEnd(16)} ${r.name}${r.ms ? `  (${(r.ms / 1000).toFixed(1)} s)` : ''}`)
const failed = results.some((r) => r.status.startsWith('FAILED'))
console.log(failed ? '\ncheck FAILED' : '\ncheck passed')
process.exit(failed ? 1 : 0)
