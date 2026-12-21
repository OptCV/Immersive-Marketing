// Architecture boundary checks: the scene evaluator and lighting math stay
// portable; the renderer does not reach into storage, the server or the UI.
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const SRC = resolve(import.meta.dir, '../../src')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : []
  })
}

function imports(path: string): string[] {
  return [...readFileSync(path, 'utf8').matchAll(/(?:import|export)[^'"]*from\s+['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]/g)].map((m) => m[1] ?? m[2]!)
}

describe('module boundaries', () => {
  test('core and lighting import nothing platform-specific', () => {
    for (const dir of ['core', 'lighting']) {
      for (const file of files(join(SRC, dir))) {
        for (const spec of imports(file)) {
          expect(spec === 'zod' || spec.startsWith('./') || spec.startsWith('../core/') || spec.startsWith('../lighting/')).toBe(true)
        }
        const text = readFileSync(file, 'utf8')
        expect(text).not.toMatch(/\b(document|window|navigator|Bun|process|fetch|localStorage)\b\s*[.(]/)
      }
    }
  })

  test('render depends only on core, lighting and local fonts', () => {
    for (const file of files(join(SRC, 'render'))) {
      for (const spec of imports(file)) {
        expect(spec.startsWith('./') || spec.startsWith('../core/') || spec.startsWith('../lighting/') || spec.startsWith('@fontsource/')).toBe(true)
      }
    }
  })

  test('only the 3D adapter imports three.js (lazy-loaded by Studio, capture and the live player; never by core, render or server)', () => {
    for (const file of files(SRC)) {
      const usesThree = imports(file).some((spec) => spec === 'three' || spec.startsWith('three/'))
      if (usesThree) expect(file.replaceAll('\\', '/')).toMatch(/src\/render3d\//)
      const text = readFileSync(file, 'utf8')
      if (/render3d\/three-models/.test(text) && !file.replaceAll('\\', '/').includes('/render3d/')) expect(text).toMatch(/import\('\.\.\/render3d\/three-models\.ts'\)|import type/)
    }
  })

  test('no source file references remote resources or device APIs', () => {
    for (const file of files(SRC)) {
      const text = readFileSync(file, 'utf8')
      expect(text).not.toMatch(/getUserMedia|\bdgram\b|createSocket/)
      // Only the device boundary may open a UDP socket, and only in the DDP adapter.
      if (/udpSocket/.test(text)) expect(file.replaceAll('\\', '/')).toEndWith('src/devices/ddp.ts')
      // The only socket is the player page's same-origin link to its local service.
      if (/new WebSocket/.test(text)) {
        expect(file.replaceAll('\\', '/')).toEndWith('src/player/main.ts')
        expect(text).toMatch(/new WebSocket\(`\$\{location\.protocol === 'https:' \? 'wss' : 'ws'\}:\/\/\$\{location\.host\}\/api\/player\/ws`\)/)
      }
      // Code may not reference remote resources; citations in comments are fine.
      const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
      expect(code).not.toMatch(/https?:\/\/(?!127\.0\.0\.1|localhost)[a-z]/i)
    }
  })
})
