import { describe, expect, it } from 'vitest'
import { confetti, CONFETTI, pieceAt } from './celebration'

describe('confetti', () => {
  it('is light, and spread across the whole width', () => {
    for (const width of [390, 1440, 3840]) {
      const pieces = confetti(width)
      expect(pieces.length).toBeGreaterThanOrEqual(30)
      expect(pieces.length).toBeLessThanOrEqual(84)
      for (let part = 0; part < 10; part++) expect(pieces.some(p => p.x >= part / 10 && p.x < (part + 1) / 10)).toBe(true)
    }
  })
  it('falls from above the top to below the bottom, then is gone', () => {
    for (const piece of confetti(1440)) {
      expect(pieceAt(piece, piece.start + 0.01, 1440, 900)!.y).toBeLessThan(0)
      expect(pieceAt(piece, piece.start + piece.fall * 0.999, 1440, 900)!.y).toBeGreaterThan(900)
      expect(pieceAt(piece, CONFETTI, 1440, 900)).toBeNull()
    }
  })
})
