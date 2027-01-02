/** The blob that carries the highlight from one tab to the next. It drains out of the old tab, crosses as a drop, and
 * fills the new one. Everything here is worked out from the time alone, along one row of tabs. */

/** Where a tab sits along its row. */
export interface Span { left: number; right: number }
/** A rounded bar: the middle of each rounded end, and how far it reaches from that line. */
interface Body { from: number; to: number; r: number }

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const part = (t: number, from: number, to: number) => clamp((t - from) / (to - from))
const inOut = (n: number) => n * n * (3 - 2 * n)
const mix = (a: number, b: number, n: number) => a + (b - a) * n
/** Runs a little past the end and comes back, like something soft settling. */
const settle = (n: number) => n >= 1 ? 1 : 1 - Math.exp(-5 * n) * Math.cos(n * Math.PI * 1.5)

/** A bar between two edges, never thinner than its own rounding. */
function bar(near: number, far: number, r: number, way: number): Body {
  const a = near + way * r, b = way * (far - way * r - a) > 0 ? far - way * r : a
  return { from: Math.min(a, b), to: Math.max(a, b), r }
}

/** The pieces of the blob at a moment, 0 to 1. */
export function bodies(a: Span, b: Span, high: number, t: number): Body[] {
  const full = high / 2, way = b.left + b.right > a.left + a.right ? 1 : -1
  if (t <= 0) return [bar(a.left, a.right, full, 1)]
  if (t >= 1) return [bar(b.left, b.right, full, 1)]
  // The sides of each tab that the drop leaves from and lands on
  const exit = way > 0 ? a.right : a.left, back = way > 0 ? a.left : a.right
  const entry = way > 0 ? b.left : b.right, end = way > 0 ? b.right : b.left
  const drop = full * 0.62, list: Body[] = []

  // It pulls in to a bead before it thins out, so no thread is left lying across the name
  const drained = inOut(part(t, 0, 0.34)), thin = inOut(part(t, 0.1, 0.44))
  if (thin < 1) { const r = mix(full, 0, thin); list.push(bar(exit, mix(back, exit - way * r * 2, drained), r, -way)) }

  const crossed = inOut(part(t, 0.12, 0.64)), size = drop * Math.min(1, part(t, 0.02, 0.2) * 1.2) * (1 - inOut(part(t, 0.66, 0.86)))
  if (size > 0.5) {
    // Longest at full speed, half way over
    const middle = mix(exit - way * full, entry + way * full, crossed), long = drop * 1.3 * Math.sin(Math.PI * crossed)
    list.push({ from: middle - long / 2, to: middle + long / 2, r: size })
  }

  // Swells where the drop lands, then runs out to the far side
  const swell = inOut(part(t, 0.52, 0.76))
  if (swell > 0) list.push(bar(entry, mix(entry + way * full, end, settle(part(t, 0.58, 1))), full * swell, way))
  return list
}

/** How far a point is from a body: below zero is inside. */
const away = ({ from, to, r }: Body, x: number, y: number) => Math.hypot(Math.max(from - x, 0, x - to), y) - r

/** Distance to all of them together, drawn into each other where they come close, like drops of water. */
function together(list: Body[], x: number, y: number, pull: number) {
  return list.map(body => away(body, x, y)).reduce((a, b) => {
    const near = Math.max(pull - Math.abs(a - b), 0) / pull
    return Math.min(a, b) - near * near * pull / 4
  })
}

/** The outline as an SVG path. Two shapes when the blob has pulled apart. */
export function liquidPath(a: Span, b: Span, top: number, high: number, t: number): string {
  const list = bodies(a, b, high, t), full = high / 2, middle = top + full, pull = high * 0.45
  if (!list.length) return ''
  const left = Math.min(...list.map(i => i.from - i.r)) - pull / 4, right = Math.max(...list.map(i => i.to + i.r)) + pull / 4
  const step = 1, runs: [number, number][][] = []
  let run: [number, number][] | null = null
  for (let x = left; x <= right + step; x += step) {
    if (together(list, x, 0, pull) >= 0) { run = null; continue }
    let low = 0, up = full
    if (together(list, x, full, pull) < 0) low = full
    else for (let i = 0; i < 8; i++) { const y = (low + up) / 2; if (together(list, x, y, pull) < 0) low = y; else up = y }
    if (!run) runs.push(run = [])
    run.push([x, low])
  }
  const p = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`
  return runs.filter(points => points.length > 1).map(points =>
    `M${[...points.map(([x, y]) => p(x, middle - y)), ...points.reverse().map(([x, y]) => p(x, middle + y))].join('L')}Z`).join('')
}
