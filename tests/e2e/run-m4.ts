// Runs the M4 walkthrough in its own process (fresh browser and process state)
// and prints the results as one JSON line prefixed with RESULTS.
import { runM4, type M4Options } from './m4.ts'

const opts = JSON.parse(process.argv[2]!) as M4Options
const results = await runM4(opts)
console.log(`RESULTS ${JSON.stringify(results)}`)
process.exit(0)
