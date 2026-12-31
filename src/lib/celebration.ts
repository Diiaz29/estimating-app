/** The moment a bid is won: confetti over the whole screen, and the crew in the shop cheers. */
const WON = 'job-won'
/** How long the crew stops to cheer, in seconds. */
export const CHEER = 5.2
/** The last piece is gone by now, in seconds. */
export const CONFETTI = 7

let wonAt: number | null = null

/** Call once, after the win is saved. */
export function celebrateWin() {
  wonAt = performance.now()
  window.dispatchEvent(new Event(WON))
}
export function onWin(run: () => void) {
  window.addEventListener(WON, run)
  return () => window.removeEventListener(WON, run)
}
/** True once per win. The shop asks when it turns to Won, which can be a moment after the save. */
export function takeCheer(now = performance.now()) {
  const fresh = wonAt !== null && now - wonAt < 4000
  wonAt = null
  return fresh
}

export interface Piece { x: number; start: number; fall: number; sway: number; phase: number; size: number; spin: number; color: number; round: boolean }

/** A light scatter: evenly spread from side to side, so no part of the screen is bare or crowded. */
export function confetti(width: number, random: () => number = Math.random): Piece[] {
  const count = Math.round(Math.min(84, Math.max(30, width / 18)))
  return Array.from({ length: count }, (_, i) => ({
    x: (i + random()) / count, start: random() * 2.2, fall: 3.4 + random() * 1.3, sway: 14 + random() * 26, phase: random() * Math.PI * 2,
    size: 7 + random() * 5, spin: (random() < 0.5 ? -1 : 1) * (1.4 + random() * 2.2), color: Math.floor(random() * 5), round: random() < 0.25,
  }))
}

/** Where a piece is `time` seconds in, or null when it isn't on screen. `flip` is how much of its face shows. */
export function pieceAt(piece: Piece, time: number, width: number, height: number) {
  const p = (time - piece.start) / piece.fall
  if (p <= 0 || p >= 1) return null
  const turn = piece.phase + (time - piece.start) * piece.spin
  return {
    x: piece.x * width + Math.sin(turn * 0.9) * piece.sway, y: -20 + p * (height + 40), angle: turn * 0.7, flip: Math.cos(turn * 1.9),
    // Fades over the last fifth so nothing snaps off at the bottom
    alpha: Math.min(1, (1 - p) * 5),
  }
}
