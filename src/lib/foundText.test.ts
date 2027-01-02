import { describe, expect, it } from 'vitest'
import { foundParts } from './foundText'

const marked = (...a: Parameters<typeof foundParts>) => foundParts(...a).map(p => p.hit ? `[${p.text}]` : p.text).join('')

describe('foundParts', () => {
  it('marks nothing until something is typed', () => {
    expect(foundParts('Maple plywood', '  ')).toEqual([{ text: 'Maple plywood', hit: false }])
  })
  it('ignores upper and lower case and keeps the name as written', () => {
    expect(marked('Maple plywood', 'maple')).toBe('[Maple] plywood')
    expect(marked('Banana', 'an')).toBe('B[an][an]a')
  })
  it('marks each word only for searches that look for words', () => {
    expect(marked('Maple plywood 3/4', '3/4 maple', true)).toBe('[Maple] plywood [3/4]')
    expect(marked('Maple plywood 3/4', '3/4 maple')).toBe('Maple plywood 3/4')
  })
  it('prefers everything typed over its parts', () => {
    expect(marked('Oak Hill', 'oak hill', true)).toBe('[Oak Hill]')
  })
  it('treats symbols as plain text', () => {
    expect(marked('Trim (1.5")', '(1.5')).toBe('Trim [(1.5]")')
    expect(marked('Trim', '.*')).toBe('Trim')
  })
})
