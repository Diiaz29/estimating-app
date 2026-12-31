/** The shop from above at an angle, drawn with boxes and stick-jointed people in feet. x runs down to the right, y down to the left, z up. */
export type P3 = [x: number, y: number, z: number]
export interface Look { [name: string]: string }
type Ctx = CanvasRenderingContext2D
/** One thing on the floor: the space it takes up, which decides what is drawn in front, and how to draw it. */
interface Thing { from: P3; to: P3; draw: () => void }

export const LIGHT: Look = {
  floor: '#e9dfd5', zone: '#f3ebe2', tape: '#cf9d62', wallL: '#d9cabb', wallR: '#e2d5c8', wallTop: '#f4ede6', curb: '#c9b8a7', yard: '#ded3c8',
  wood: '#d9b88f', wood2: '#b98f63', wood3: '#8c6b4d', steel: '#a89b90', dark: '#6b5f55', ink: '#3b312b', pale: '#efe7df', truck: '#534741',
  box: '#cfa473', tapeBox: '#efdcc0', red: '#a5583c', glass: '#f7fbfa', bag: '#e0c39c', pants: '#4a4039', shadow: 'rgb(70 50 35 / .13)',
}
const SKIN = ['#e6bd98', '#c18d64', '#8a5c3d'], HAIR = ['#3b2a20', '#6d4930', '#2a211c'], SHIRT = ['#a5673f', '#7d6e60', '#cf8f52', '#534741']

export const project = ([x, y, z]: P3): [number, number] => [(x - y) * 0.866, (x + y) * 0.5 - z]

/** The same color, lighter or darker. */
function shade(hex: string, by: number): string {
  const n = parseInt(hex.slice(1), 16), to = by > 0 ? 255 : 30, k = Math.abs(by)
  return `rgb(${[n >> 16, n >> 8 & 255, n & 255].map(v => Math.round(v + (to - v) * k)).join(' ')})`
}

/** Back to front: whatever is further back, further left or lower than something else is drawn before it. */
export function backToFront<T extends { from: P3; to: P3 }>(things: T[]): T[] {
  const behind = (a: T, b: T) => {
    const e = 0.02, axes = [0, 1, 2]
    const before = axes.some(i => a.to[i] <= b.from[i] + e), after = axes.some(i => b.to[i] <= a.from[i] + e)
    // Apart in both directions: neither can cover the other, so either order will do
    if (before || after) return before && !after
    return a.from[0] + a.from[1] + a.to[0] + a.to[1] < b.from[0] + b.from[1] + b.to[0] + b.to[1]
  }
  const flat = things.map(t => ({ t, l: (t.from[0] - t.to[1]), r: (t.to[0] - t.from[1]) }))
  const out: T[] = [], state = new Map<T, 1 | 2>()
  const visit = (a: (typeof flat)[number]) => {
    if (state.has(a.t)) return
    state.set(a.t, 1)
    for (const b of flat) if (b !== a && b.r > a.l && b.l < a.r && !state.has(b.t) && behind(b.t, a.t)) visit(b)
    state.set(a.t, 2)
    out.push(a.t)
  }
  flat.sort((a, b) => a.t.from[0] + a.t.from[1] - b.t.from[0] - b.t.from[1]).forEach(visit)
  return out
}

interface Person { at: P3; face: number; look: number; hat?: boolean; apron?: boolean; walk?: number; hands?: [P3, P3]; sit?: boolean }
const TALL = 1.18
const CREW_LOOP = 24

/** Where someone is along a closed route, and which way they are heading. */
export function along(route: P3[], share: number): { at: P3; face: number; gone: number } {
  const legs = route.map((a, i) => { const b = route[(i + 1) % route.length]; return { a, b, long: Math.hypot(b[0] - a[0], b[1] - a[1]) } })
  const all = legs.reduce((sum, l) => sum + l.long, 0)
  let left = ((share % 1) + 1) % 1 * all
  const gone = left
  for (const { a, b, long } of legs) {
    if (left <= long) { const p = left / long; return { at: [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p, a[2] + (b[2] - a[2]) * p], face: Math.atan2(b[1] - a[1], b[0] - a[0]), gone } }
    left -= long
  }
  return { at: route[0], face: 0, gone }
}

export function drawShop(ctx: Ctx, t: number, c: Look) {
  const things: Thing[] = []
  const poly = (points: P3[], fill: string) => {
    ctx.beginPath()
    points.forEach((p, i) => { const [x, y] = project(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y) })
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = fill; ctx.lineWidth = 0.09; ctx.lineJoin = 'round'; ctx.stroke()
  }
  const line = (points: P3[], stroke: string, width: number) => {
    ctx.beginPath()
    points.forEach((p, i) => { const [x, y] = project(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y) })
    ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke()
  }
  const dot = (p: P3, r: number, fill: string, squash = 1) => { const [x, y] = project(p); ctx.beginPath(); ctx.ellipse(x, y, r, r * squash, 0, 0, 7); ctx.fillStyle = fill; ctx.fill() }
  const cube = (x: number, y: number, z: number, w: number, d: number, h: number, color: string) => {
    poly([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]], shade(color, -0.1))
    poly([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]], shade(color, -0.26))
    poly([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]], shade(color, 0.1))
  }
  const add = (from: P3, size: P3, draw: () => void) => things.push({ from, to: [from[0] + size[0], from[1] + size[1], from[2] + size[2]], draw })
  const box = (x: number, y: number, z: number, w: number, d: number, h: number, color: string, more?: () => void) => add([x, y, z], [w, d, h], () => { cube(x, y, z, w, d, h, color); more?.() })
  const shadow = (x: number, y: number, w: number, d: number) => poly([[x, y, 0.02], [x + w, y, 0.02], [x + w, y + d, 0.02], [x, y + d, 0.02]], c.shadow)
  /** Marks on the two faces you can see. */
  const onX = (x: number, y: number, z: number, d: number, h: number, fill: string) => poly([[x, y, z], [x, y + d, z], [x, y + d, z + h], [x, y, z + h]], fill)
  const onY = (x: number, y: number, z: number, w: number, h: number, fill: string) => poly([[x, y, z], [x + w, y, z], [x + w, y, z + h], [x, y, z + h]], fill)
  const onTop = (x: number, y: number, z: number, w: number, d: number, fill: string) => poly([[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]], fill)
  const carton = (x: number, y: number, z: number, w = 2.6, d = 2.6, h = 2.4) => { cube(x, y, z, w, d, h, c.box); onTop(x, y + d * 0.4, z + h + 0.01, w, d * 0.2, c.tapeBox); onX(x + w, y + d * 0.4, z + h * 0.55, d * 0.2, h * 0.45, shade(c.tapeBox, -0.14)) }

  function person({ at: [x, y, z], face, look, hat, apron, walk, hands, sit }: Person) {
    const fx = Math.cos(face), fy = Math.sin(face), rx = -fy, ry = fx, k = TALL
    const step = walk === undefined ? 0 : Math.sin(walk), bob = walk === undefined ? 0 : Math.abs(Math.cos(walk)) * 0.12
    /** From forward, side and up to a spot in the shop. */
    const to = (f: number, s: number, u: number): P3 => [x + (fx * f + rx * s) * k, y + (fy * f + ry * s) * k, z + u * k + bob]
    const shirt = SHIRT[look % 4], skin = SKIN[look % 3], hair = HAIR[look % 3]
    const lower = sit ? 1.9 : 0
    const leg = (side: number, swing: number) => {
      const foot = sit ? to(1.5, side * 0.4, 0.1) : to(swing * 0.95, side * 0.38, 0.1 + Math.max(0, -swing * step) * 0.2)
      line(sit ? [to(0, side * 0.4, 1.9), to(1.4, side * 0.4, 1.9), foot] : [to(0, side * 0.36, 2.5), to(swing * 0.5 + 0.12, side * 0.38, 1.3), foot], side * (rx + ry) > 0 ? c.pants : shade(c.pants, -0.3), 0.78 * k)
      const toe = sit ? to(1.9, side * 0.4, 0.08) : to(swing * 0.95 + 0.4, side * 0.38, 0.1)
      line([foot, toe], c.ink, 0.6 * k)
    }
    const arm = (side: number, hand: P3) => {
      const shoulder = to(0, side * 0.82, lower ? 3.9 : 4.4), palm = to(...hand)
      const elbow: P3 = [(shoulder[0] + palm[0]) / 2 + rx * side * 0.25, (shoulder[1] + palm[1]) / 2 + ry * side * 0.25, (shoulder[2] + palm[2]) / 2 - 0.35]
      line([shoulder, elbow], shade(shirt, -0.16), 0.62 * k)
      line([elbow, palm], skin, 0.46 * k)
    }
    const near = rx + ry > 0 ? 1 : -1, ahead = fx + fy
    const rest: [P3, P3] = [[-step * 0.8, 1, 2.6], [step * 0.8, -1, 2.6]]
    const [right, left] = hands ?? rest
    const farArm = () => arm(-near, near > 0 ? left : right), nearArm = () => arm(near, near > 0 ? right : left)
    leg(-near, -near * step); leg(near, near * step)
    farArm()
    if (ahead < 0) nearArm()
    const hip = sit ? 2.1 : 2.6, top = sit ? 3.6 : 4.15
    line([to(0, 0, hip), to(0, 0, top)], shirt, 1.75 * k)
    if (apron && ahead > -0.4) line([to(0.32, 0, hip), to(0.32, 0, top - 0.5)], c.bag, 1.1 * k)
    if (ahead >= 0) nearArm()
    const head = to(0.05, 0, top + 1.62), r = 0.95 * k
    line([to(0, 0, top + 0.5), head], shade(skin, -0.15), 0.6 * k)
    dot(head, r, skin)
    const [hx, hy] = project(head), [gx, gy] = [(fx - fy) * 0.866, (fx + fy) * 0.5]
    ctx.save(); ctx.beginPath(); ctx.arc(hx, hy, r * 1.05, 0, 7); ctx.clip()
    ctx.beginPath(); ctx.arc(hx - gx * r * 0.62, hy - gy * r * 0.45 - r * 0.5, r * 1.08, 0, 7); ctx.fillStyle = hat ? c.ink : hair; ctx.fill(); ctx.restore()
    if (hat) { ctx.beginPath(); ctx.ellipse(hx + gx * r * 0.75, hy + gy * r * 0.6 - r * 0.3, r * 0.62, r * 0.24, Math.atan2(gy, gx), 0, 7); ctx.fillStyle = c.ink; ctx.fill() }
  }
  const worker = (who: Person, carry?: () => void, reach = 0) => {
    const [x, y, z] = who.at
    add([x - 0.6 , y - 0.6, z], [1.2 + Math.max(0, Math.cos(who.face)) * reach, 1.2 + Math.max(0, Math.sin(who.face)) * reach, 7], () => {
      const inFront = Math.cos(who.face) + Math.sin(who.face) > 0
      dot([x, y, z + 0.03], 1.15, c.shadow, 0.55)
      if (carry && !inFront) carry()
      person(who)
      if (carry && inFront) carry()
    })
  }

  // Everyone works to one beat.
  const beat = t * Math.PI * 2 / 1.5, tap = Math.max(0, Math.sin(beat)), sway = Math.sin(beat / 2)
  const E = 0, S = Math.PI / 2, W = Math.PI, N = -Math.PI / 2 // toward +x, +y, -x, -y

  // Ground, floor and the two walls at the back
  poly([[40, 2, -0.6], [71, 2, -0.6], [71, 21, -0.6], [40, 21, -0.6]], c.yard)
  cube(0, 0, -0.8, 42, 56, 0.8, c.floor)
  onTop(8.5, 25, 0.01, 20, 12, c.tape); onTop(8.9, 25.4, 0.02, 19.2, 11.2, c.floor)
  onTop(29, 4.5, 0.01, 0.35, 49, c.zone); onTop(33.8, 17, 0.01, 0.35, 36.5, c.zone); onTop(33.8, 17, 0.01, 8.2, 0.35, c.zone)
  poly([[0, 0, 0], [0, 56, 0], [0, 56, 11], [0, 0, 11]], c.wallL); poly([[0, 0, 0], [42, 0, 0], [42, 0, 11], [0, 0, 11]], c.wallR)
  poly([[-0.8, -0.8, 11], [42, -0.8, 11], [42, 0, 11], [0, 0, 11], [0, 56, 11], [-0.8, 56, 11]], c.wallTop)
  poly([[42, -0.8, 0], [42, 0, 0], [42, 0, 11], [42, -0.8, 11]], c.curb); poly([[-0.8, 56, -0.8], [0, 56, -0.8], [0, 56, 11], [-0.8, 56, 11]], shade(c.wallL, -0.1))
  // Entry door and high windows
  onX(0.02, 23.5, 0, 3.6, 7.4, c.wood3); onX(0.03, 23.9, 0.3, 2.8, 6.7, c.wood2)
  for (const x of [4, 13]) { onY(x, 0.02, 8, 6.5, 1.8, c.glass) }

  // Shadows
  for (const s of [[8, 8, 10, 6.5], [21, 8.5, 7.5, 6], [11, 27, 15, 8], [36, 27.5, 4.8, 11.5], [36.5, 20, 5, 4.6], [17, 46.5, 9.5, 5.5], [47, 7, 21, 11]] as const) shadow(s[0], s[1], s[2], s[3])

  // Cabinets, tool chest and racking along the back wall
  for (let i = 0; i < 6; i++) {
    const x = 1 + i * 3.3
    box(x, 0, 0, 3.2, 2.2, 3, c.wood, () => { onY(x + 0.2, 2.21, 0.4, 1.3, 2.3, shade(c.wood, -0.02)); onY(x + 1.7, 2.21, 0.4, 1.3, 2.3, shade(c.wood, -0.02)) })
    box(x, 0, 5.2, 3.2, 1.3, 2.4, c.wood, () => { onY(x + 0.2, 1.31, 5.5, 1.3, 1.8, shade(c.wood, 0.02)); onY(x + 1.7, 1.31, 5.5, 1.3, 1.8, shade(c.wood, 0.02)) })
  }
  box(1, 0, 3, 19.7, 2.4, 0.3, c.wood3)
  box(21.5, 0, 0, 5, 2.2, 4.2, c.red, () => { for (let i = 0; i < 4; i++) onY(21.9, 2.21, 0.5 + i * 0.95, 4.2, 0.65, shade(c.red, 0.12)) })
  for (const z of [0.6, 4, 7.4]) {
    box(29, 0.2, z, 11.5, 3.4, 0.35, c.wood3)
    box(29.6, 0.5, z + 0.35, 4.8, 2.8, z > 7 ? 0.9 : 1.7, c.wood); box(35.2, 0.5, z + 0.35, 4.6, 2.8, z > 4 ? 1.3 : 0.8, c.wood2)
  }
  for (const x of [28.8, 40.4]) box(x, 3.5, 0, 0.4, 0.4, 9.5, c.dark)

  // Left wall: tool boxes, fridge, bench with lumber above
  box(0, 5, 0, 2.2, 12, 3.4, c.dark, () => { for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) onX(2.21, 5.3 + i * 2.95, 0.4 + k * 1, 2.5, 0.7, shade(c.dark, 0.2)) })
  box(0, 18.5, 0, 2.6, 3, 6, c.pale, () => { onX(2.62, 18.6, 3.9, 2.8, 0.12, c.steel); onX(2.62, 18.9, 2.6, 0.25, 1, c.dark) })
  box(0, 28.5, 2.9, 2.8, 9.5, 0.4, c.wood3); for (const y of [28.7, 37.3]) box(2, y, 0, 0.5, 0.5, 2.9, c.wood3)
  for (let i = 0; i < 3; i++) box(0, 28.5, 6 + i * 1.2, 1.4 - i * 0.15, 9.5, 0.35, [c.wood, c.wood2, c.wood][i])
  box(1, 34.5, 3.3, 1, 1.3, 0.9, c.steel)

  // Two assembly benches in step with each other
  const bench = (x: number, y: number, built: number, who: number) => {
    box(x, y, 2.6, 9, 4.6, 0.45, c.wood2)
    for (const [a, b] of [[0.2, 0.2], [8.3, 0.2], [0.2, 3.9], [8.3, 3.9]]) box(x + a, y + b, 0, 0.5, 0.5, 2.6, c.wood3)
    const X = x + 3, Y = y + 0.9, h = 3.2
    box(X, Y, 3.05, 3.2, 2.6, 0.25, c.wood)
    if (built > 0.2) box(X, Y, 3.3, 0.25, 2.6, h, c.wood)
    if (built > 0.4) add([X + 0.25, Y, 3.3], [2.7, 0.2, h], () => cube(X + 0.25, Y, 3.3, 2.7, 0.2, h, c.wood2))
    if (built > 0.6) box(X + 0.25, Y + 0.2, 4.8, 2.7, 2.2, 0.2, c.wood)
    if (built > 0.5) box(X + 2.95, Y, 3.3, 0.25, 2.6, h, c.wood)
    if (built > 0.8) box(X, Y, 3.3 + h, 3.2, 2.6, 0.25, c.wood)
    worker({ at: [x + 1.4, y + 5.9, 0], face: N, look: who, apron: true, hands: [[1.3, 0.5, 3.6 + tap * 1.4], [1.5, -0.4, 3.4]] })
    worker({ at: [x + 10, y + 2.2, 0], face: W, look: who + 1, hands: [[1.4 + sway * 0.3, 0.5, 3.6], [1.4 + sway * 0.3, -0.5, 3.6]] })
    worker({ at: [x + 6.6, y + 5.9, 0], face: N, look: who + 2, hat: true, hands: [[1.3, 0.5, 3.6 + tap * 1.4], [1.5, -0.4, 3.4]] })
  }
  const build = (t / 12) % 1 * 1.15
  bench(7.5, 7.5, build, 0)

  // Table saw, with a panel going through
  const push = (Math.sin(beat / 4) + 1) / 2
  box(21, 8.5, 2.5, 6.5, 5, 0.4, c.steel); box(22, 9.3, 0, 4.5, 3.5, 2.5, c.dark)
  add([21.6, 9 - push * 1, 2.9], [3, 4, 0.2], () => cube(21.6, 9 - push, 2.9, 3, 4, 0.2, c.wood)); add([25, 8.5, 2.9], [0.3, 5, 0.4], () => cube(25, 8.5, 2.9, 0.3, 5, 0.4, c.ink))
  worker({ at: [23, 15 - push * 0.9, 0], face: N, look: 1, hat: true, hands: [[1.5, 0.6, 3], [1.5, -0.6, 3]] })

  // Forklift bringing sheets to the router
  const drive = 7 + (Math.sin(t * Math.PI * 2 / 12) + 1) / 2 * 8
  add([drive - 3.4, 17.6, 0], [10.4, 3.7, 7.6], () => {
    const x = drive, y = 17.7
    poly([[x - 3.4, y, 0.02], [x + 7, y, 0.02], [x + 7, y + 3.6, 0.02], [x - 3.4, y + 3.6, 0.02]], c.shadow)
    line([[x - 2.8, y + 0.2, 3], [x - 2.4, y + 0.2, 7], [x + 1, y + 0.2, 7], [x + 1.7, y + 0.2, 3]], c.ink, 0.28)
    cube(x - 3.2, y, 0.9, 5.4, 3.4, 1.5, c.truck); cube(x - 3.2, y, 2.4, 1.7, 3.4, 1.2, c.truck)
    person({ at: [x - 0.7, y + 1.7, 1.2], face: E, look: 2, hat: true, sit: true, hands: [[1.4, 0.4, 3.2], [1.4, -0.4, 3.2]] })
    cube(x + 2.3, y + 0.4, 0.3, 0.4, 0.4, 6.4, c.dark); cube(x + 2.3, y + 2.6, 0.3, 0.4, 0.4, 6.4, c.dark)
    cube(x + 2.8, y + 0.1, 1.5, 4, 3.4, 0.7, c.wood)
    line([[x - 2.8, y + 3.4, 3], [x - 2.4, y + 3.4, 7], [x + 1, y + 3.4, 7], [x + 1.7, y + 3.4, 3]], c.ink, 0.28); line([[x + 1, y + 0.2, 7], [x + 1, y + 3.4, 7]], c.ink, 0.28); line([[x - 2.4, y + 0.2, 7], [x - 2.4, y + 3.4, 7]], c.ink, 0.28)
    for (const w of [-2, 1.2]) { dot([x + w, y + 3.5, 0.95], 0.98, c.ink, 1.1); dot([x + w, y + 3.55, 0.95], 0.42, c.steel, 1.1) }
  })

  // The CNC router
  const cut = (t / 12) % 1, gantry = 12.5 + (Math.sin(t * Math.PI * 2 / 6) + 1) / 2 * 9.5
  box(11, 27.5, 0, 14, 6.5, 2.2, c.dark); box(10.6, 27.1, 2.2, 14.8, 7.3, 0.7, c.steel, () => {
    onTop(11.3, 27.9, 2.92, 13.4, 5.7, c.wood)
    for (let i = 0; i < 8; i++) { const x = 11.9 + (i % 4) * 3.2, y = 28.3 + Math.floor(i / 4) * 2.6; if (i / 8 < cut + 0.3) line([[x, y, 2.94], [x + 2.6, y, 2.94], [x + 2.6, y + 2.1, 2.94], [x, y + 2.1, 2.94], [x, y, 2.94]], c.wood3, 0.17) }
  })
  box(gantry, 26.7, 2.9, 1.5, 0.6, 3.4, c.dark); box(gantry, 34.4, 1.8, 1.5, 0.6, 4.5, c.dark); box(gantry, 26.7, 6.3, 1.5, 8.3, 1, c.truck)
  const spindle = 30.3 + Math.sin(t * Math.PI * 2 / 3) * 2
  add([gantry + 1.5, spindle - 0.6, 3], [1, 1.3, 4], () => { line([[gantry + 2, spindle, 3], [gantry + 2, spindle, 4.5]], c.ink, 0.3); cube(gantry + 1.5, spindle - 0.6, 4.4, 1, 1.3, 2.4, c.pale) })
  for (let i = 0; i < 4; i++) { const age = (t * 1.4 + i / 4) % 1; add([gantry + 2, spindle, 3], [0.1, 0.1, 0.1], () => dot([gantry + 2 + Math.cos(i * 2) * age * 1.8, spindle + Math.sin(i * 2) * age * 1.8, 3.1 + age * 1.6 - age * age * 2], 0.2 * (1 - age * 0.6), c.wood2)) }
  box(7, 28, 0, 2, 3.4, 2.2, c.steel, () => dot([8, 29.7, 2.8], 0.8, c.dark, 0.8))
  box(26.4, 32.6, 0, 0.5, 0.5, 3.2, c.dark); box(26, 32, 3.2, 1.2, 1.7, 1.2, c.steel, () => onX(27.21, 32.2, 3.4, 1.3, 0.8, c.glass))
  worker({ at: [21, 37, 0], face: N, look: 0, hands: [[1.4, 0.5, 3 + tap * 0.4], [1.4, -0.5, 3.4 - tap * 0.4]] })
  worker({ at: [14, 37, 0], face: N, look: 2, hat: true, hands: [[1.5, 0.7, 3.2], [1.5, -0.7, 3.2]] })

  // Dust collector and edge bander along the right side
  box(37.5, 20.5, 0, 3, 3, 2.4, c.dark); box(37.7, 20.7, 2.4, 2.6, 2.6, 3 + tap * 0.08, c.bag); box(37.5, 20.5, 5.5, 3, 3, 2.6, c.steel)
  box(37, 28, 0, 3, 10, 2.8, c.dark); box(37, 28, 2.8, 3, 10, 0.4, c.steel); box(38.3, 29, 3.2, 1.7, 7.4, 1.7, c.pale, () => onTop(38.7, 29.4, 4.92, 0.9, 3, c.steel))
  const feed = (t / 3) % 1
  add([36.8, 28.5 + feed * 4, 3.2], [1.4, 4, 0.2], () => cube(36.8, 28.5 + feed * 4, 3.2, 1.4, 4, 0.2, c.wood))
  worker({ at: [36, 27, 0], face: S, look: 1, hands: [[1.5, 0.5, 3.3], [1.5, -0.5, 3.3]] })
  worker({ at: [36, 40.5, 0], face: N, look: 0, hat: true, hands: [[1.5, 0.5, 3.3], [1.5, -0.5, 3.3]] })
  for (let i = 0; i < 3; i++) box(37.6, 42.5, i * 0.5, 3, 4, 0.45, i % 2 ? c.wood2 : c.wood)

  // Packing table and staging
  box(17.5, 46.5, 2.4, 8.5, 4.4, 0.4, c.steel); for (const [a, b] of [[17.7, 46.7], [25.3, 46.7], [17.7, 50.2], [25.3, 50.2]]) box(a, b, 0, 0.5, 0.5, 2.4, c.dark)
  add([20.4, 47.3, 2.8], [2.8, 2.8, 2.4], () => carton(20.4, 47.3, 2.8, 2.8, 2.8))
  worker({ at: [19.2, 52.3, 0], face: N, look: 2, apron: true, hands: [[1.5, 0.6 + sway * 0.5, 4.2], [1.4, -0.5, 3.6]] })
  worker({ at: [24.4, 52.3, 0], face: N, look: 0, hands: [[1.5, 0.5 + sway * 0.5, 4.2], [1.4, -0.6, 3.6]] })
  for (const [x, y, z] of [[36, 49.5, 0], [39, 49.5, 0], [36, 52.5, 0], [39, 52.5, 0], [39, 49.5, 2.4], [39, 52.5, 2.4]]) add([x, y, z], [2.6, 2.6, 2.4], () => carton(x, y, z))

  // The office, behind a half wall
  const rail = (x: number, y: number, w: number, d: number) => { box(x, y, 0, w, d, 3, c.wallR); add([x, y, 3], [w, d, 0.15], () => cube(x, y, 3, w, d, 0.15, c.wood3)) }
  rail(0, 41, 13, 0.5); rail(12.5, 41.5, 0.5, 8)
  add([0, 45, 5], [0.1, 6, 4], () => { onX(0.05, 44, 4.6, 8, 4.6, c.wood2); onX(0.06, 44.4, 5, 3.6, 3.8, '#fffdfa'); line([[0.07, 45, 5.6], [0.07, 47.3, 5.6], [0.07, 47.3, 8], [0.07, 45, 8], [0.07, 45, 5.6]], c.dark, 0.14); for (let i = 0; i < 3; i++) line([[0.07, 48.7, 8 - i], [0.07, 51.2 - i * 0.5, 8 - i]], '#fffdfa', 0.3) })
  box(4, 45, 2.3, 3, 7, 0.35, c.wood2); box(4.2, 45.2, 0, 2.6, 0.4, 2.3, c.wood3); box(4.2, 51.4, 0, 2.6, 0.4, 2.3, c.wood3)
  add([4.6, 47, 2.65], [0.3, 2.8, 2], () => { cube(4.6, 47, 3.1, 0.25, 2.8, 1.7, c.ink); onX(4.87, 47.2, 3.3, 2.4, 1.3, c.glass) })
  box(8.4, 47.5, 0, 1.6, 1.7, 1.9, c.dark)
  worker({ at: [8.8, 48.4, 0.3], face: W, look: 0, sit: true, hands: [[1.7, 0.4, 2.9 + tap * 0.15], [1.7, -0.4, 3.05 - tap * 0.15]] })

  // Truck backed up to the overhead door, with its near side cut away
  box(41.7, 4, 0, 0.6, 1, 11, c.wallR); box(41.7, 17, 0, 0.6, 1, 11, c.wallR); box(41.6, 5, 9.6, 0.8, 12, 1.4, c.steel)
  add([42.3, 8.5, 0], [4.8, 5, 0.3], () => { poly([[42.4, 8.5, 0.05], [47.2, 8.5, 3.2], [47.2, 13.5, 3.2], [42.4, 13.5, 0.05]], c.steel); poly([[42.4, 13.5, 0.05], [47.2, 13.5, 3.2], [47.2, 13.5, 2.7]], c.dark) })
  add([47.2, 6.5, 0], [21, 10, 3.2], () => {
    for (const x of [51, 65]) dot([x, 7.5, 1.3], 1.6, c.ink, 1.1)
    cube(47.2, 6.5, 2.2, 14.8, 9.5, 1, c.truck); onTop(47.4, 6.8, 3.21, 14.4, 9, shade(c.wood2, 0.2))
    for (const x of [51, 54.6]) { dot([x, 16.05, 1.5], 1.6, c.ink, 1.1); dot([x, 16.1, 1.5], 0.7, c.steel, 1.1) }
  })
  add([47.2, 6.5, 3.2], [14.8, 0.3, 8], () => cube(47.2, 6.5, 3.2, 14.8, 0.3, 8, c.pale)); box(61.7, 6.8, 3.2, 0.3, 9.2, 2.4, c.pale)
  box(47.2, 15.7, 3.2, 14.5, 0.3, 1.2, c.truck)
  for (const [x, y, z] of [[58.6, 7.1, 3.2], [58.6, 9.9, 3.2], [58.6, 12.7, 3.2], [58.6, 7.1, 5.6], [58.6, 9.9, 5.6], [55.8, 7.1, 3.2], [55.8, 9.9, 3.2], [55.8, 12.7, 3.2], [55.8, 7.1, 5.6]]) add([x, y, z], [2.6, 2.6, 2.4], () => carton(x, y, z))
  add([62.4, 6.7, 0], [6, 9.2, 8.6], () => {
    cube(62.4, 6.8, 1.4, 6, 9, 3.4, c.truck); cube(62.4, 6.8, 4.8, 4.6, 9, 3.6, c.truck)
    onX(67.02, 7.4, 5.2, 7.8, 2.7, c.glass); onY(63.4, 15.82, 5.2, 2.8, 2.6, c.glass); onX(68.42, 7.3, 2.2, 1.3, 0.9, c.bag); onX(68.42, 14, 2.2, 1.3, 0.9, c.bag)
    dot([65.4, 15.85, 1.5], 1.6, c.ink, 1.1); dot([65.4, 15.9, 1.5], 0.7, c.steel, 1.1)
  })

  // The loading line: evenly spaced, in step, full on the way out and empty on the way back
  const route: P3[] = [[30.3, 47, 0], [30.3, 12.4, 0], [42.4, 12.4, 0], [47.2, 12.4, 3.2], [52, 12.4, 3.2], [52, 10, 3.2], [47.2, 10, 3.2], [42.4, 10, 0], [32.7, 10, 0], [32.7, 47, 0]]
  const crew = 6
  for (let i = 0; i < crew; i++) {
    const { at, face, gone } = along(route, t / CREW_LOOP + i / crew)
    const full = gone < 56.5, fx = Math.cos(face), fy = Math.sin(face)
    worker({ at, face, look: i, hat: i % 2 === 0, walk: gone * 1.05, hands: full ? [[1.3, 0.8, 3], [1.3, -0.8, 3]] : undefined },
      full ? () => carton(at[0] + fx * 2.1 - 1.2, at[1] + fy * 2.1 - 1.2, at[2] + 3.2, 2.4, 2.4, 2.1) : undefined, full ? 2.6 : 0)
  }
  // Someone sanding at the bench
  worker({ at: [4, 31.5, 0], face: W, look: 1, apron: true, hands: [[1.5, 0.5 + sway * 0.8, 3.1], [1.4, -0.4 + sway * 0.8, 3.1]] })

  for (const thing of backToFront(things)) thing.draw()
}
