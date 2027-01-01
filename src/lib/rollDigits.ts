/** One character of an amount. A digit has a strip: the digits that pass by, in order, ending on the one that stays. */
export interface Reel { char: string; strip: number[] | null }

const isDigit = (c: string) => c >= '0' && c <= '9'
const digitsOf = (text: string) => [...text].filter(isDigit).map(Number)
const valueOf = (text: string) => Number(digitsOf(text).join('')) * (/^[-\u2212(]/.test(text.trim()) ? -1 : 1)

/** Whether an amount went up, so its digits can turn the same way. */
export const wentUp = (from: string, to: string) => valueOf(to) >= valueOf(from)

/**
 * The reels for an amount. The first time, every digit spins and each one spins longer than the one to its left.
 * After that only the digits that changed turn, matched from the right so cents stay with cents.
 */
export function reelsFor(to: string, from?: string): Reel[] {
  const old = from === undefined ? null : digitsOf(from).reverse()
  const step = old && !wentUp(from!, to) ? -1 : 1
  const count = digitsOf(to).length
  let place = 0
  return [...to].map(char => {
    if (!isDigit(char)) return { char, strip: null }
    const digit = Number(char), i = place++
    if (!old) {
      const turns = 10 + Math.min(i, 7) * 2
      return { char, strip: Array.from({ length: turns + 1 }, (_, n) => (digit - turns + n + 100) % 10) }
    }
    const strip = [old[count - 1 - i] ?? 0]
    while (strip[strip.length - 1] !== digit) strip.push((strip[strip.length - 1] + step + 10) % 10)
    return { char, strip: strip.length > 1 ? strip : null }
  })
}
