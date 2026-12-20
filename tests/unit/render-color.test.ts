import { describe, expect, test } from 'bun:test'
import { mix, rgbOf } from '../../src/render/color.ts'

describe('render color helpers', () => {
  test('parse hex and rgb strings, including chained mixes', () => {
    expect(rgbOf('#FFC276')).toEqual([255, 194, 118])
    expect(rgbOf('rgb(68,53,72)')).toEqual([68, 53, 72])
    expect(rgbOf('rgba(1, 2, 3, 0.5)')).toEqual([1, 2, 3])
    const stone = mix('#291332', '#6A6366', 0.42)
    expect(mix(stone, '#FFFFFF', 0.5)).toMatch(/^rgb\(\d+,\d+,\d+\)$/)
  })

  test('reject unparseable colors instead of producing NaN', () => {
    expect(() => rgbOf('gold')).toThrow('Unsupported color')
    expect(() => rgbOf('rgb(NaN,NaN,NaN)')).toThrow()
  })
})
