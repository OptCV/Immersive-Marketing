// Run with Node or Bun from any directory. This checks the kit, not the installed app.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const read = file => readFileSync(new URL(file, import.meta.url))
const json = file => JSON.parse(read(file).toString('utf8'))
const config = json('./interaction.json')
const trace = json('./viewer-trace.json')
const expected = json('./expected-replay.json')
const inventory = json('./model-inventory.json')
const rules = config.viewer
assert.equal(inventory.length, 2)
for (const entry of inventory) {
  assert.ok(config.variants.some(v => v.source === entry.path))
  const bytes = read('../' + entry.path)
  assert.equal(bytes.length, entry.bytes)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256)
  assert.equal(bytes.readUInt32LE(0), 0x46546c67)
  assert.equal(bytes.readUInt32LE(4), 2)
  assert.equal(bytes.readUInt32LE(8), bytes.length)
  assert.equal(bytes.readUInt32LE(16), 0x4e4f534a)
  const end = 20 + bytes.readUInt32LE(12)
  const gltf = JSON.parse(bytes.subarray(20, end).toString('utf8'))
  assert.equal(gltf.asset.version, '2.0')
  assert.equal(bytes.readUInt32LE(end + 4), 0x004e4942)
  assert.equal(end + 8 + bytes.readUInt32LE(end), bytes.length)
  assert.equal(gltf.buffers.length, 1)
  assert.equal(gltf.buffers[0].uri, undefined)
  assert.equal(gltf.images?.length ?? 0, 0)
  assert.equal(gltf.animations?.length ?? 0, 0)
  const ps = gltf.meshes.flatMap(m => m.primitives)
  assert.equal(ps.length, entry.primitives)
  assert.equal(ps.reduce((n, p) => n + gltf.accessors[p.indices].count / 3, 0), entry.triangles)
  console.log(entry.path, entry.triangles, 'triangles, verified bytes')
}

// Small independent test oracle. Trace rows already passed raw tracking filters.
let mode='idle', index=0, changes=0, lastSwipe=-Infinity, lastRaise=-Infinity
let lastTime=-1, lastSeq=-1
function step({seq,tMs,count,x,proximity,event}) {
  assert.ok(seq > lastSeq && tMs > lastTime)
  lastTime=tMs
  lastSeq=seq
  const prev=mode
  let changed=false
  if (event==='reset' || count===0) {
    mode='idle'
    if (rules.resetVariantOnLeave || event==='reset') index=0
    lastSwipe=lastRaise=-Infinity
    if (event==='reset') changes=0
  } else if (count>1) {
    mode='group'
    lastRaise=-Infinity
  } else {
    const near = prev==='near' ? proximity > rules.exitNear : proximity >= rules.enterNear
    mode = near ? 'near' : 'present'
    const canAct = near && prev==='near'
    if (canAct && ['swipeLeft','swipeRight'].includes(event) && tMs-lastSwipe >= rules.swipeCooldownMs) {
      const n=config.variants.length
      index=(index+(event==='swipeRight'?1:-1)+n)%n
      lastSwipe=tMs
      changes++
      changed=true
    }
    if (canAct && event==='raise' && tMs-lastRaise >= rules.raiseCooldownMs) lastRaise=tMs
  }
  const yawDeg = count===1 && mode!=='idle' ? Number(((2*x-1)*rules.fullYawDeg).toFixed(3)) : 0
  return {seq,state:mode,variant:config.variants[index].key,yawDeg,changed,
    flare:mode==='near' && tMs-lastRaise<rules.flareDurationMs,swaps:changes}
}
assert.equal(trace.frame, config.shot.neutralFrame)
const actual=trace.rows.map(step)
assert.deepEqual(actual, expected)
console.table(actual)
console.log('PASS', actual.length, 'reference states. The application must still pass its own integration tests.')
