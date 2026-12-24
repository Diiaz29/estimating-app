import { describe, expect, it } from 'vitest'
import { isPhoneScreen } from './phone'

describe('phone screens', () => {
  it('covers a phone upright and on its side', () => {
    expect(isPhoneScreen(390, 390, 844, true)).toBe(true)
    expect(isPhoneScreen(844, 390, 844, true)).toBe(true)
  })
  it('leaves tablets and computers on the full version', () => {
    expect(isPhoneScreen(820, 820, 1180, true)).toBe(false)
    expect(isPhoneScreen(1366, 1366, 768, false)).toBe(false)
    expect(isPhoneScreen(1000, 1920, 480, false)).toBe(false)
  })
  it('treats a narrow computer window as a phone', () => {
    expect(isPhoneScreen(500, 1920, 1080, false)).toBe(true)
  })
})
