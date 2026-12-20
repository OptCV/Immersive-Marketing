// bun run test:transport — DDP adapter checks against a UDP receiver on LOOPBACK
// only (127.0.0.1). No physical controller is addressed. Physical results belong
// to the field pilot (F01).
import { BUN, run } from './lib.ts'

console.log('\nDDP transport test · LOOPBACK ONLY (127.0.0.1) · no controller is contacted\n')
const code = await run([BUN, 'test', './tests/integration/transport.test.ts'])
console.log(code === 0 ? '\nLoopback transport checks passed. Physical delivery is NOT verified (F01).\n' : '\nLoopback transport checks FAILED.\n')
process.exit(code)
