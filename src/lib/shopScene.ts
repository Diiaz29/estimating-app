import { CHEER } from './celebration'

/** The shop from above at an angle, drawn from its real floor plan. Everything is in feet: x runs down to the right, y down to the left, z up. */
/** What the project is up to, which decides what the office does and which part stands out. */
export type Act = 'received' | 'pricing' | 'review' | 'sent' | 'won' | 'complete' | 'lost'
const ACTS: Act[] = ['received', 'pricing', 'review', 'sent', 'won', 'complete']
export const shopAct = (stage: number, lost: boolean): Act => lost ? 'lost' : ACTS[stage] ?? 'won'

/** The drawing's size in feet, and where the back corner of the shop sits in it. */
export const FRAME = { wide: 118, high: 64, left: 50, top: 12.5 }
/** One box from the packing table to the truck, in seconds. Everything else fits into it a whole number of times. */
export const ROUND = 24
/** Boxes on the truck before it leaves. */
export const LOAD = 5

export type P3 = [x: number, y: number, z: number]
export interface Look { [name: string]: string }
/** How strongly each part stands out, 0 to 1. */
export interface Focus { office: number; shop: number; dock: number }
export const focusOf = (act: Act): Focus => act === 'won' ? { office: 1, shop: 1, dock: 1 } : { office: act === 'lost' || act === 'complete' ? 0 : 1, shop: 0, dock: act === 'complete' ? 1 : 0 }
type Ctx = CanvasRenderingContext2D
/** One thing on the floor: the space it takes up, which decides what is drawn in front, and how to draw it. */
interface Thing { from: P3; to: P3; draw: () => void; part?: keyof Focus }

export const LIGHT: Look = {
  floor: '#e9dfd5', zone: '#f3ebe2', tape: '#cf9d62', wallL: '#d9cabb', wallR: '#e2d5c8', wallTop: '#f4ede6', curb: '#c9b8a7', yard: '#ded3c8',
  wood: '#d9b88f', wood2: '#b98f63', wood3: '#8c6b4d', steel: '#a89b90', dark: '#6b5f55', ink: '#3b312b', pale: '#efe7df', truck: '#534741',
  box: '#cfa473', tapeBox: '#efdcc0', red: '#a5583c', glass: '#f7fbfa', bag: '#e0c39c', pants: '#4a4039', shadow: 'rgb(70 50 35 / .13)',
}
export const DARK: Look = {
  floor: '#4b4036', zone: '#5b5147', tape: '#a97a45', wallL: '#352f29', wallR: '#3c352f', wallTop: '#62574c', curb: '#2c2722', yard: '#2f2a25',
  wood: '#c9a67e', wood2: '#a37d55', wood3: '#765a41', steel: '#94887d', dark: '#665b52', ink: '#1f1a17', pale: '#d5cbc2', truck: '#8a7866',
  box: '#c1956a', tapeBox: '#e3d0b0', red: '#9a5238', glass: '#e9d9b4', bag: '#d0b28a', pants: '#2b2521', shadow: 'rgb(0 0 0 / .2)',
}
const PAPER = '#fffdfa'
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

interface Person { at: P3; face: number; look: number; hat?: boolean; apron?: boolean; walk?: number; size?: number; hands?: [P3, P3]; sit?: boolean; holding?: boolean }
const TALL = 1.18

const clamp = (v: number) => Math.min(1, Math.max(0, v))
/** How far through a stretch of time, 0 to 1, easing in and out. */
export const ease = (t: number, from: number, to: number) => { const p = clamp((t - from) / (to - from)); return p * p * (3 - 2 * p) }
const between = (a: P3, b: P3, p: number): P3 => [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p, a[2] + (b[2] - a[2]) * p]

const length = (route: P3[]) => route.reduce((sum, p, i) => i ? sum + Math.hypot(p[0] - route[i - 1][0], p[1] - route[i - 1][1]) : 0, 0)
function spot(route: P3[], gone: number): P3 {
  let left = Math.max(0, gone)
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i], long = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (left <= long) return between(a, b, left / long)
    left -= long
  }
  return route[route.length - 1]
}
/** Where someone is after walking this far, and which way they face. They round corners instead of snapping to a new direction. */
export function along(route: P3[], gone: number): { at: P3; face: number } {
  const a = spot(route, gone - 1), b = spot(route, gone + 1)
  return { at: between(a, b, 0.5), face: Math.atan2(b[1] - a[1], b[0] - a[0]) }
}

/** Packing table, up the aisle, into the truck, and back. */
const LOADING: P3[] = [[31.6, 48.6, 0], [30, 48.6, 0], [30, 12.4, 0], [42.4, 12.4, 0], [47.2, 12.4, 3.2], [52.6, 12.4, 3.2], [52.6, 10, 3.2], [47.2, 10, 3.2], [42.4, 10, 0], [32.6, 10, 0], [32.6, 48.6, 0], [31.6, 48.6, 0]]
const TO_TRUCK = length(LOADING.slice(0, 6)) - 1.2, THERE_AND_BACK = length(LOADING)
/** Where boxes go on the truck, first to last. */
const SLOTS: P3[] = [[58.6, 7.1, 3.2], [58.6, 9.9, 3.2], [58.6, 12.7, 3.2], [58.6, 7.1, 5.6], [58.6, 9.9, 5.6]]
/** Walking pace: even all the way, with a soft start and stop. */
const steady = (t: number, from: number, to: number) => { const p = clamp((t - from) / (to - from)), s = 0.08, all = 1 - s; return (p < s ? p * p / (2 * s) : p > 1 - s ? all - (1 - p) ** 2 / (2 * s) : p - s / 2) / all }
/** From the entry door round to the office. */
const VISIT: P3[] = [[0.4, 25.3, 0], [5, 25.3, 0], [5, 39, 0], [15, 39, 0], [15, 52.6, 0], [10.6, 52.6, 0]]

const looks = new Map<string, string>()
/** Moves a color toward the floor, so a part that isn't the point right now steps back without going see-through. */
function mute(fill: string, floor: string, strength: number): string {
  if (strength > 0.99 || fill.includes('/')) return fill
  const key = `${fill}${floor}${strength.toFixed(2)}`
  let out = looks.get(key)
  if (!out) {
    const rgb = (v: string) => v[0] === '#' ? [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16)) : v.match(/\d+/g)!.map(Number)
    const a = rgb(fill), b = rgb(floor), k = (1 - strength) * 0.62
    looks.set(key, out = `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(' ')})`)
  }
  return out
}

/** Draws the shop `time` seconds in and says how many people are in it. `cheer` is how many seconds into celebrating a win they are. */
export function drawShop(ctx: Ctx, time: number, c: Look, act: Act = 'won', focus: Focus = focusOf(act), cheer = 0): number {
  const t = time % ROUND, round = Math.floor(time / ROUND) % LOAD
  const things: Thing[] = []
  let people = 0, strength = 1
  // Arms up and hopping together, then back to what they were doing
  const joy = ease(cheer, 0, 0.45) - ease(cheer, CHEER - 0.6, CHEER), hop = Math.abs(Math.sin(cheer * Math.PI / 0.62)) * joy, wave = Math.sin(cheer * Math.PI * 2 / 0.62) * 0.3
  const tone = (fill: string) => mute(fill, c.floor, strength)
  const poly = (points: P3[], fill: string) => {
    ctx.beginPath()
    points.forEach((p, i) => { const [x, y] = project(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y) })
    ctx.closePath(); ctx.fillStyle = ctx.strokeStyle = tone(fill); ctx.fill(); ctx.lineWidth = 0.09; ctx.lineJoin = 'round'; ctx.stroke()
  }
  const line = (points: P3[], stroke: string, width: number) => {
    ctx.beginPath()
    points.forEach((p, i) => { const [x, y] = project(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y) })
    ctx.strokeStyle = tone(stroke); ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke()
  }
  const dot = (p: P3, r: number, fill: string, squash = 1) => { const [x, y] = project(p); ctx.beginPath(); ctx.ellipse(x, y, r, r * squash, 0, 0, 7); ctx.fillStyle = tone(fill); ctx.fill() }
  const cube = (x: number, y: number, z: number, w: number, d: number, h: number, color: string) => {
    poly([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]], shade(color, -0.1))
    poly([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]], shade(color, -0.26))
    poly([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]], shade(color, 0.1))
  }
  const add = (from: P3, size: P3, draw: () => void, part?: keyof Focus) => { things.push({ from, to: [from[0] + size[0], from[1] + size[1], from[2] + size[2]], draw, part }) }
  const box = (x: number, y: number, z: number, w: number, d: number, h: number, color: string, more?: () => void, part?: keyof Focus) => add([x, y, z], [w, d, h], () => { cube(x, y, z, w, d, h, color); more?.() }, part)
  const shadow = (x: number, y: number, w: number, d: number) => poly([[x, y, 0.02], [x + w, y, 0.02], [x + w, y + d, 0.02], [x, y + d, 0.02]], c.shadow)
  /** Marks on the two faces you can see. */
  const onX = (x: number, y: number, z: number, d: number, h: number, fill: string) => poly([[x, y, z], [x, y + d, z], [x, y + d, z + h], [x, y, z + h]], fill)
  const onY = (x: number, y: number, z: number, w: number, h: number, fill: string) => poly([[x, y, z], [x + w, y, z], [x + w, y, z + h], [x, y, z + h]], fill)
  const onTop = (x: number, y: number, z: number, w: number, d: number, fill: string) => poly([[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]], fill)
  /** A packed box; `taped` runs the tape across the top. */
  const carton = (x: number, y: number, z: number, taped = 1, w = 2.6, d = 2.6, h = 2.4) => { cube(x, y, z, w, d, h, c.box); if (taped <= 0) return; onTop(x, y + d * 0.4, z + h + 0.01, w * taped, d * 0.2, c.tapeBox); if (taped === 1) onX(x + w, y + d * 0.4, z + h * 0.55, d * 0.2, h * 0.45, shade(c.tapeBox, -0.14)) }

  function person({ at: [x, y, z], face, look, hat, apron, walk, hands, sit, holding, size = 1 }: Person) {
    people++
    const fx = Math.cos(face), fy = Math.sin(face), rx = -fy, ry = fx, k = TALL * size
    const step = walk === undefined ? 0 : Math.sin(walk) * (1 - joy), bob = (walk === undefined ? 0 : Math.abs(Math.cos(walk)) * 0.12) + (sit ? 0 : hop * 1.1)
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
    const raise = (hand: P3, s: number): P3 => joy > 0 ? between(hand, holding ? [1.5, s * 0.8, 6.3] : [0.35, s * (1.5 + wave * s), sit ? 6.1 : 6.9], joy) : hand
    const right = raise((hands ?? rest)[0], 1), left = raise((hands ?? rest)[1], -1)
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
    ctx.beginPath(); ctx.arc(hx - gx * r * 0.62, hy - gy * r * 0.45 - r * 0.5, r * 1.08, 0, 7); ctx.fillStyle = tone(hat ? c.ink : hair); ctx.fill(); ctx.restore()
    if (hat) { ctx.beginPath(); ctx.ellipse(hx + gx * r * 0.75, hy + gy * r * 0.6 - r * 0.3, r * 0.62, r * 0.24, Math.atan2(gy, gx), 0, 7); ctx.fillStyle = tone(c.ink); ctx.fill() }
  }
  const worker = (doing: Person, carry?: () => void, reach = 0, part?: keyof Focus) => {
    // They turn to us for a cheer, unless they have a box in their hands
    const turn = Math.atan2(Math.sin(Math.PI / 4 - doing.face), Math.cos(Math.PI / 4 - doing.face))
    const who = joy > 0 && !carry && !doing.sit ? { ...doing, face: doing.face + turn * joy } : { ...doing, holding: !!carry }
    const [x, y, z] = who.at
    add([x - 0.6 , y - 0.6, z], [1.2 + Math.max(0, Math.cos(who.face)) * reach, 1.2 + Math.max(0, Math.sin(who.face)) * reach, 7], () => {
      const inFront = Math.cos(who.face) + Math.sin(who.face) > 0
      dot([x, y, z + 0.03], 1.15, c.shadow, 0.55)
      if (carry && !inFront) carry()
      person(who)
      if (carry && inFront) carry()
    }, part)
  }

  // Everyone works to one beat.
  const beat = t * Math.PI * 2 / 1.5, tap = Math.max(0, Math.sin(beat)), sway = Math.sin(beat / 2)
  const E = 0, S = Math.PI / 2, W = Math.PI, N = -Math.PI / 2 // toward +x, +y, -x, -y

  // Ground, floor and the two walls at the back
  if (act !== 'complete') poly([[40, 2, -0.6], [71, 2, -0.6], [71, 21, -0.6], [40, 21, -0.6]], c.yard)
  cube(0, 0, -0.8, 42, 56, 0.8, c.floor)
  strength = focus.shop
  onTop(8.5, 25, 0.01, 20, 12, c.tape); strength = 1; onTop(8.9, 25.4, 0.02, 19.2, 11.2, c.floor)
  onTop(29, 4.5, 0.01, 0.35, 49, c.zone); onTop(33.8, 17, 0.01, 0.35, 36.5, c.zone); onTop(33.8, 17, 0.01, 8.2, 0.35, c.zone)
  poly([[0, 0, 0], [0, 56, 0], [0, 56, 11], [0, 0, 11]], c.wallL); poly([[0, 0, 0], [42, 0, 0], [42, 0, 11], [0, 0, 11]], c.wallR)
  poly([[-0.8, -0.8, 11], [42, -0.8, 11], [42, 0, 11], [0, 0, 11], [0, 56, 11], [-0.8, 56, 11]], c.wallTop)
  poly([[42, -0.8, 0], [42, 0, 0], [42, 0, 11], [42, -0.8, 11]], c.curb); poly([[-0.8, 56, -0.8], [0, 56, -0.8], [0, 56, 11], [-0.8, 56, 11]], shade(c.wallL, -0.1))
  // Entry door and high windows
  strength = act === 'received' ? 1 : focus.shop
  onX(0.02, 23.5, 0, 3.6, 7.4, c.wood3); onX(0.03, 23.9, 0.3, 2.8, 6.7, c.wood2)
  strength = 1
  for (const x of [4, 13]) { onY(x, 0.02, 8, 6.5, 1.8, c.glass) }

  // Shadows
  for (const s of [[8, 8, 10, 6.5], [21, 8.5, 7.5, 6], [11, 27, 15, 8], [36, 27.5, 4.8, 11.5], [36.5, 20, 5, 4.6], [17, 46.5, 9.5, 5.5]] as const) shadow(s[0], s[1], s[2], s[3])
  const onShadow = (x: number) => poly([[x, 7, -0.58], [x + 21, 7, -0.58], [x + 21, 18, -0.58], [x, 18, -0.58]], c.shadow)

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

  // Two people build a cabinet on the assembly table, a side at a time. When it's done it goes on to finishing.
  box(7.5, 7.5, 2.6, 9, 4.6, 0.45, c.wood2)
  for (const [x, y] of [[7.7, 7.7], [15.8, 7.7], [7.7, 11.4], [15.8, 11.4]]) box(x, y, 0, 0.5, 0.5, 2.6, c.wood3)
  const made = t % 12, gone = ease(made, 11.2, 11.95)
  const side = (at: number, x: number, y: number, z: number, w: number, d: number, h: number, color: string) => {
    const p = ease(made, at, at + 0.7), k = 1 - gone
    if (p <= 0 || k <= 0.02) return
    // Shrinks away around the middle of its base once finished
    const X = 11.6 + (x - 1.6) * k, Y = 9.7 + (y - 1.3) * k, Z = 3.05 + z * k + (1 - p) * 2.5
    add([X, Y, Z], [w * k, d * k, h * k], () => cube(X, Y, Z, w * k, d * k, h * k, color))
  }
  side(0.2, 0, 0, 0, 3.2, 2.6, 0.25, c.wood); side(1.7, 0, 0, 0.25, 0.25, 2.6, 3.2, c.wood); side(3.2, 0.25, 0, 0.25, 2.7, 0.2, 3.2, c.wood2)
  side(4.7, 2.95, 0, 0.25, 0.25, 2.6, 3.2, c.wood); side(6.2, 0.25, 0.2, 1.75, 2.7, 2.2, 0.2, c.wood); side(7.7, 0, 0, 3.45, 3.2, 2.6, 0.25, c.wood)
  worker({ at: [10.6, 13.4, 0], face: N, look: 0, apron: true, hands: [[1.3, 0.5, 3.6 + tap * 1.4], [1.5, -0.4, 3.4]] })
  worker({ at: [17.5, 9.7, 0], face: W, look: 2, hat: true, hands: [[1.3, 0.5, 3.6 + tap * 1.4], [1.5, -0.4, 3.4]] })

  // Table saw
  box(21, 8.5, 2.5, 6.5, 5, 0.4, c.steel); box(22, 9.3, 0, 4.5, 3.5, 2.5, c.dark)
  box(21.6, 8.9, 2.9, 3, 4, 0.2, c.wood); box(25, 8.5, 2.9, 0.3, 5, 0.4, c.ink)

  // The forklift sets sheets down by the router and backs off for more
  const trip = t % 12, drive = 5 + (ease(trip, 0.4, 4.6) - ease(trip, 6.4, 10.8)) * 8.5
  const loaded = trip < 5.6, forks = 1.5 - ease(trip, 4.8, 5.5) * 0.9 + ease(trip, 6.6, 7.6) * 0.9
  box(16.3, 17.8, 0, 4, 3.4, trip < 5.6 ? 0.6 : 1.3 - ease(trip, 8, 10) * 0.7, c.wood)
  add([drive - 3.4, 17.6, 0], [10.4, 3.7, 7.6], () => {
    const x = drive, y = 17.7
    poly([[x - 3.4, y, 0.02], [x + 7, y, 0.02], [x + 7, y + 3.6, 0.02], [x - 3.4, y + 3.6, 0.02]], c.shadow)
    line([[x - 2.8, y + 0.2, 3], [x - 2.4, y + 0.2, 7], [x + 1, y + 0.2, 7], [x + 1.7, y + 0.2, 3]], c.ink, 0.28)
    cube(x - 3.2, y, 0.9, 5.4, 3.4, 1.5, c.truck); cube(x - 3.2, y, 2.4, 1.7, 3.4, 1.2, c.truck)
    person({ at: [x - 0.7, y + 1.7, 1.2], face: E, look: 2, hat: true, sit: true, hands: [[1.4, 0.4, 3.2], [1.4, -0.4, 3.2]] })
    cube(x + 2.3, y + 0.4, 0.3, 0.4, 0.4, 6.4, c.dark); cube(x + 2.3, y + 2.6, 0.3, 0.4, 0.4, 6.4, c.dark)
    line([[x + 2.8, y + 0.7, forks], [x + 6.4, y + 0.7, forks]], c.ink, 0.3); line([[x + 2.8, y + 2.8, forks], [x + 6.4, y + 2.8, forks]], c.ink, 0.3)
    if (loaded) cube(x + 2.8, y + 0.1, forks, 4, 3.4, 0.7, c.wood)
    line([[x - 2.8, y + 3.4, 3], [x - 2.4, y + 3.4, 7], [x + 1, y + 3.4, 7], [x + 1.7, y + 3.4, 3]], c.ink, 0.28); line([[x + 1, y + 0.2, 7], [x + 1, y + 3.4, 7]], c.ink, 0.28); line([[x - 2.4, y + 0.2, 7], [x - 2.4, y + 3.4, 7]], c.ink, 0.28)
    for (const w of [-2, 1.2]) { dot([x + w, y + 3.5, 0.95], 0.98, c.ink, 1.1); dot([x + w, y + 3.55, 0.95], 0.42, c.steel, 1.1) }
  })

  // The CNC router
  const cut = t % 12, cutting = ease(cut, 1.2, 1.8) - ease(cut, 9.8, 10.4)
  const gantry = 12 + cutting * (1 - Math.cos((cut - 1.2) * Math.PI * 2 / 4.6)) / 2 * 10
  const on = ease(cut, 0, 1) * 13.4, off = ease(cut, 10.6, 11.8) * 13.4
  box(11, 27.5, 0, 14, 6.5, 2.2, c.dark); box(10.6, 27.1, 2.2, 14.8, 7.3, 0.7, c.steel, () => {
    if (on - off > 0.1) onTop(11.3 + off, 27.9, 2.92, on - off, 5.7, c.wood)
    for (let i = 0; i < 8; i++) { const x = 11.9 + (i % 4) * 3.2, y = 28.3 + Math.floor(i / 4) * 2.6; if (cut > 1.8 + i && off < (i % 4) * 3.2) line([[x, y, 2.94], [x + 2.6, y, 2.94], [x + 2.6, y + 2.1, 2.94], [x, y + 2.1, 2.94], [x, y, 2.94]], c.wood3, 0.17) }
  })
  box(gantry, 26.7, 2.9, 1.5, 0.6, 3.4, c.dark); box(gantry, 34.4, 1.8, 1.5, 0.6, 4.5, c.dark); box(gantry, 26.7, 6.3, 1.5, 8.3, 1, c.truck)
  const spindle = 30.3 + Math.sin(t * Math.PI * 2 / 3) * 2 * cutting
  add([gantry + 1.5, spindle - 0.6, 3], [1, 1.3, 4], () => { line([[gantry + 2, spindle, 3], [gantry + 2, spindle, 4.5]], c.ink, 0.3); cube(gantry + 1.5, spindle - 0.6, 4.4, 1, 1.3, 2.4, c.pale) })
  for (let i = 0; i < 4; i++) { const age = (t * 1.25 + i / 4) % 1; add([gantry + 2, spindle, 3], [0.1, 0.1, 0.1], () => dot([gantry + 2 + Math.cos(i * 2) * age * 1.8, spindle + Math.sin(i * 2) * age * 1.8, 3.1 + age * 1.6 - age * age * 2], 0.2 * (1 - age * 0.6) * cutting, c.wood2)) }
  box(7, 28, 0, 2, 3.4, 2.2, c.steel, () => dot([8, 29.7, 2.8], 0.8, c.dark, 0.8))
  box(26.4, 32.6, 0, 0.5, 0.5, 3.2, c.dark); box(26, 32, 3.2, 1.2, 1.7, 1.2, c.steel, () => onX(27.21, 32.2, 3.4, 1.3, 0.8, c.glass))
  worker({ at: [19, 37, 0], face: N, look: 1, hands: [[1.4, 0.5, 3 + tap * 0.4], [1.4, -0.5, 3.4 - tap * 0.4]] })

  // Dust collector and edge bander along the right side
  box(37.5, 20.5, 0, 3, 3, 2.4, c.dark); box(37.7, 20.7, 2.4, 2.6, 2.6, 3 + tap * 0.08, c.bag); box(37.5, 20.5, 5.5, 3, 3, 2.6, c.steel)
  box(37, 28, 0, 3, 10, 2.8, c.dark); box(37, 28, 2.8, 3, 10, 0.4, c.steel); box(38.3, 29, 3.2, 1.7, 7.4, 1.7, c.pale, () => onTop(38.7, 29.4, 4.92, 0.9, 3, c.steel))
  const band = t % 6, fed = ease(band, 0.6, 5.2), panel: P3 = [36.8 + ease(band, 5, 5.6) * 0.8, 27.8 + fed * 14.7, 3.2 - ease(band, 5, 5.6) * 1.75]
  add(panel, [1.4, 4, 0.2], () => cube(...panel, 1.4, 4, 0.2, c.wood))
  const reach = 1.2 + ease(band, 0.4, 1.6) * 0.7 - ease(band, 1.8, 2.8) * 0.7
  if (act !== 'received' && act !== 'review') worker({ at: [36.2, 26, 0], face: S, look: 2, hands: [[reach, 0.5, 3.3], [reach, -0.5, 3.3]] })
  for (let i = 0; i < 3; i++) box(37.6, 42.5, i * 0.5, 3, 4, 0.45, i % 2 ? c.wood2 : c.wood)

  // The packing table: a box goes up around the cabinet, gets its tape, and slides to the end for the loader
  box(18.5, 46.5, 2.4, 9, 4.4, 0.4, c.steel); for (const [a, b] of [[18.7, 46.7], [26.8, 46.7], [18.7, 50.2], [26.8, 50.2]]) box(a, b, 0, 0.5, 0.5, 2.4, c.dark)
  const loading = act !== 'complete'
  const up = ease(t, 1.5, 4), slid = ease(t, 21.5, 23), packed: P3 = [21 + slid * 3.6, 47.3, 2.8]
  const kept = loading ? 1 : 1 - ease(t, 22.5, 23.8)
  if (up > 0 && kept > 0.02) add(packed, [2.6, 2.6, 2.4], () => carton(...packed, ease(t, 6, 9), 2.6 * kept, 2.6 * kept, Math.max(0.1, 2.4 * up * kept)))
  worker({ at: [22.4, 52.6, 0], face: N, look: 0, hat: true, hands: [[1.6, 0.6 + (t > 5.5 && t < 9.5 ? Math.sin(t * Math.PI * 2 / 1.5) * 0.6 : 0), 4.2 + tap * 0.3], [1.5, -0.6, 3.8]] })
  for (const [x, y, z] of [[36, 49.5, 0], [39, 49.5, 0], [36, 52.5, 0], [39, 52.5, 0], [39, 49.5, 2.4], [39, 52.5, 2.4]]) add([x, y, z], [2.6, 2.6, 2.4], () => carton(x, y, z))

  // The office, behind a half wall
  const rail = (x: number, y: number, w: number, d: number) => { box(x, y, 0, w, d, 3, c.wallR); add([x, y, 3], [w, d, 0.15], () => cube(x, y, 3, w, d, 0.15, c.wood3)) }
  rail(0, 41, 13, 0.5); rail(12.5, 41.5, 0.5, 8)
  add([0, 45, 5], [0.1, 6, 4], () => { onX(0.05, 44, 4.6, 8, 4.6, c.wood2); onX(0.06, 48, 5, 3.6, 3.8, PAPER); line([[0.07, 48.6, 5.6], [0.07, 50.9, 5.6], [0.07, 50.9, 8], [0.07, 48.6, 8], [0.07, 48.6, 5.6]], c.dark, 0.14)
    // Prices fill in while the job is being priced, and a check mark lands once it's reviewed
    for (let i = 0; i < 3; i++) { const p = act === 'received' ? 0 : act === 'pricing' ? ease(t % 12, 1 + i * 2.4, 2.4 + i * 2.4) - ease(t % 12, 11.2, 11.9) : 1; if (p > 0.02) line([[0.07, 47.2, 8 - i], [0.07, 47.2 - (2.5 - i * 0.4) * p, 8 - i]], PAPER, 0.34) }
    const ok = act === 'received' || act === 'pricing' ? 0 : act === 'review' ? ease(t % 12, 4, 4.6) - ease(t % 12, 11.3, 11.9) : 1
    if (ok > 0.02) { dot([0.1, 51.7, 5.3], 1.15 * ok, c.truck); line([[0.12, 52.2, 5.4], [0.12, 51.8, 4.9], [0.12, 51.1, 5.9]], PAPER, 0.3 * ok) }
  })
  box(4, 45, 2.3, 3, 7, 0.35, c.wood2); box(4.2, 45.2, 0, 2.6, 0.4, 2.3, c.wood3); box(4.2, 51.4, 0, 2.6, 0.4, 2.3, c.wood3)
  add([4.6, 47, 2.65], [0.3, 2.8, 2], () => { cube(4.6, 47, 3.1, 0.25, 2.8, 1.7, c.ink); onX(4.87, 47.2, 3.3, 2.4, 1.3, c.glass) })
  box(8.4, 47.5, 0, 1.6, 1.7, 1.9, c.dark)
  if (act !== 'lost') worker({ at: [8.8, 48.4, 0.3], face: W, look: 0, sit: true, hands: [[1.7, 0.4, 2.9 + tap * 0.15], [1.7, -0.4, 3.05 - tap * 0.15]] })

  if (act === 'received') {
    // Someone brings the plans in from the entry door
    const far = length(VISIT) * (ease(t, 0.5, 10) - ease(t, 14, 23.2)), back = t > 13.4, size = clamp(ease(t, 0.3, 0.9) - ease(t, 22.9, 23.5))
    const { at, face } = along(VISIT, far), moving = (t > 0.5 && t < 10) || (t > 14 && t < 23.2)
    if (size > 0.05) worker({ at, face: back ? face + Math.PI * ease(t, 13.4, 14) : face, look: 1, size, walk: moving ? far * 1.05 : 0, hands: t < 11 ? [[1.3, 0.4, 3.5], [1.3, -0.4, 3.5]] : undefined }, undefined, 0, 'office')
    const held: P3 = [at[0] + Math.cos(face) * 1.7, at[1] + Math.sin(face) * 1.7, 4.2], given = ease(t, 10.4, 11.2), roll = between(held, [5.6, 50.4, 2.9], given)
    if (size > 0.9 && t < 21) add([roll[0] - 0.3, roll[1] - 0.3, roll[2]], [0.6, 0.6, 0.5], () => { line([[roll[0] + 0.9, roll[1] - 0.7, roll[2]], [roll[0] - 0.9, roll[1] + 0.7, roll[2]]], c.wood3, 0.75); line([[roll[0] + 0.9, roll[1] - 0.7, roll[2]], [roll[0] - 0.9, roll[1] + 0.7, roll[2]]], PAPER, 0.55) }, 'office')
  }
  // A second pair of eyes, going down the page
  if (act === 'review') worker({ at: [8.6, 53.2, 0], face: Math.atan2(-2.6, -3), look: 2, hands: [[1.8, 0.4 + Math.sin(t * Math.PI * 2 / 3) * 0.4, 3.2 + tap * 0.3], [1, -0.7, 3]] }, undefined, 0, 'office')

  // The overhead door
  box(41.7, 4, 0, 0.6, 1, 11, c.wallR); box(41.7, 17, 0, 0.6, 1, 11, c.wallR); box(41.6, 5, 9.6, 0.8, 12, 1.4, c.steel)
  if (loading) {
    // A truck with its near side cut away. It leaves once it's full and an empty one backs in.
    const off = round === LOAD - 1 ? ease(t, 15.5, 21) : round === 0 ? 1 - ease(t, 0, 6) : 0, m = off * 34
    if (off === 0) add([42.3, 8.5, 0], [4.8, 5, 0.3], () => { poly([[42.4, 8.5, 0.05], [47.2, 8.5, 3.2], [47.2, 13.5, 3.2], [42.4, 13.5, 0.05]], c.steel); poly([[42.4, 13.5, 0.05], [47.2, 13.5, 3.2], [47.2, 13.5, 2.7]], c.dark) })
    if (off < 1) {
      const x = 47.2 + m
      onShadow(x)
      const wheel = (at: number, y: number) => { dot([at, y, 1.5], 1.6, c.ink, 1.1); dot([at, y + 0.05, 1.5], 0.7, c.steel, 1.1); line([[at + Math.cos(-m / 1.5) * 0.45, y + 0.1, 1.5 + Math.sin(-m / 1.5) * 0.45], [at - Math.cos(-m / 1.5) * 0.45, y + 0.1, 1.5 - Math.sin(-m / 1.5) * 0.45]], c.dark, 0.18) }
      add([x, 6.5, 0], [21, 10, 3.2], () => {
        cube(x, 6.5, 2.2, 14.8, 9.5, 1, c.truck); onTop(x + 0.2, 6.8, 3.21, 14.4, 9, shade(c.wood2, 0.2))
        wheel(x + 3.8, 16.05); wheel(x + 7.4, 16.05)
      })
      box(x, 6.5, 3.2, 14.8, 0.3, 8, c.pale); box(x + 14.5, 6.8, 3.2, 0.3, 9.2, 2.4, c.pale); box(x, 15.7, 3.2, 14.5, 0.3, 1.2, c.truck)
      const aboard = round + (t > 12.4 ? 1 : 0)
      for (const [bx, y, z] of SLOTS.slice(0, aboard)) add([bx + m, y, z], [2.6, 2.6, 2.4], () => carton(bx + m, y, z))
      add([x + 15.2, 6.7, 0], [6, 9.2, 8.6], () => {
        cube(x + 15.2, 6.8, 1.4, 6, 9, 3.4, c.truck); cube(x + 15.2, 6.8, 4.8, 4.6, 9, 3.6, c.truck)
        onX(x + 19.82, 7.4, 5.2, 7.8, 2.7, c.glass); onY(x + 16.2, 15.82, 5.2, 2.8, 2.6, c.glass); onX(x + 21.22, 7.3, 2.2, 1.3, 0.9, c.bag); onX(x + 21.22, 14, 2.2, 1.3, 0.9, c.bag)
        wheel(x + 18.2, 15.85)
      })
    }

    // One loader walks the box from the packing table to its place on the truck
    const walked = TO_TRUCK * steady(t, 1, 11) + (THERE_AND_BACK - TO_TRUCK) * steady(t, 12.6, 23.2)
    const { at, face } = along(LOADING, walked), full = t > 0.6 && t < 11.6, out = ease(t, 0, 0.6) - ease(t, 11.6, 12.2)
    const inHands: P3 = [at[0] + Math.cos(face) * 2.1 - 1.3, at[1] + Math.sin(face) * 2.1 - 1.3, at[2] + 3.1 + joy * 3.6 + hop * 1.1]
    const moving = (t > 1 && t < 11) || (t > 12.6 && t < 23.2)
    worker({ at, face, look: 1, apron: true, walk: moving ? walked * 1.05 : 0, hands: out > 0.02 ? [[1.3 * out, 1 - 0.2 * out, 2.6 + 0.4 * out], [1.3 * out, -1 + 0.2 * out, 2.6 + 0.4 * out]] : undefined },
      full ? () => carton(...inHands) : undefined, full ? 2.6 : 0)
    const passing = t <= 0.6 ? between([24.6, 47.3, 2.8], inHands, ease(t, 0, 0.6)) : t >= 11.6 && t <= 12.4 ? between(inHands, SLOTS[round], ease(t, 11.6, 12.4)) : null
    if (passing) add(passing, [2.6, 2.6, 2.4], () => carton(...passing))
  } else {
    // The job is finished: the kitchen, in place, with someone giving it a last wipe
    cube(46, 2, -0.6, 21, 15, 0.8, c.wood2)
    for (let i = 1; i < 5; i++) onTop(46, 2 + i * 3, 0.21, 21, 0.12, c.wood3)
    poly([[46, 2, 0.2], [67, 2, 0.2], [67, 2, 10], [46, 2, 10]], c.wallR); poly([[46, 2, 0.2], [46, 17, 0.2], [46, 17, 10], [46, 2, 10]], c.wallL)
    poly([[45.4, 1.4, 10], [67, 1.4, 10], [67, 2, 10], [46, 2, 10], [46, 17, 10], [45.4, 17, 10]], c.wallTop); poly([[67, 1.4, -0.6], [67, 2, -0.6], [67, 2, 10], [67, 1.4, 10]], c.curb); poly([[45.4, 17, -0.6], [46, 17, -0.6], [46, 17, 10], [45.4, 17, 10]], shade(c.wallL, -0.1))
    onY(55, 2.02, 5.4, 4.6, 3.4, c.glass)
    for (const x of [46.2, 49.6, 53, 56.4, 59.8, 63.2]) box(x, 2, 0.2, 3.3, 2.4, 3, c.wood, () => { onY(x + 0.2, 4.41, 0.6, 1.35, 2.3, shade(c.wood, 0.05)); onY(x + 1.75, 4.41, 0.6, 1.35, 2.3, shade(c.wood, 0.05)) }, 'dock')
    box(46.2, 2, 3.2, 20.4, 2.6, 0.3, c.pale, undefined, 'dock')
    for (const x of [46.2, 49.6, 60.2, 63.6]) box(x, 2, 6, 3.2, 1.4, 2.8, c.wood, () => { onY(x + 0.2, 3.41, 6.3, 1.3, 2.2, shade(c.wood, 0.05)); onY(x + 1.7, 3.41, 6.3, 1.3, 2.2, shade(c.wood, 0.05)) }, 'dock')
    add([57, 2.8, 3.5], [0.4, 0.8, 1.6], () => line([[57.3, 2.9, 3.5], [57.3, 2.9, 5], [57.3, 3.8, 5], [57.3, 3.8, 4.6]], c.dark, 0.26), 'dock')
    box(52, 10, 0.2, 9, 3.6, 3, c.wood2, () => { for (let i = 0; i < 3; i++) onY(52.3 + i * 2.95, 13.61, 0.7, 2.5, 2.1, shade(c.wood2, 0.08)) }, 'dock'); box(51.6, 9.6, 3.2, 9.8, 4.4, 0.3, c.pale, undefined, 'dock')
    add([53, 11, 3.5], [1, 1, 1.6], () => { dot([53.5, 11.5, 3.9], 0.55, c.red); for (const a of [-0.7, 0, 0.7]) line([[53.5, 11.5, 4.2], [53.5 + a, 11.5 - a, 5.3]], '#8a7a55', 0.34) }, 'dock')
    const wipe = 57.4 + Math.sin(t * Math.PI * 2 / 6) * 2.4
    worker({ at: [wipe, 15.7, 0.2], face: N, look: 1, apron: true, walk: wipe * 1.6, hands: [[1.7, 0.5 + sway * 0.6, 3.1], [1, -0.7, 2.9]] }, undefined, 0, 'dock')
  }

  for (const thing of backToFront(things)) {
    const { from, part } = thing
    strength = focus[part ?? (from[0] < 13.2 && from[1] > 40.5 ? 'office' : from[0] > 42 ? 'dock' : 'shop')]
    thing.draw()
  }
  strength = 1

  if (act === 'sent') {
    // The proposal leaves the desk as a paper plane, twice a round
    const p = ease(t % 12, 1, 9)
    if (p > 0 && p < 1) {
      const way = (q: number): P3 => between([6, 49, 5], [60, -2, 27], q).map((v, i) => v + (i === 2 ? Math.sin(q * Math.PI) * 9 + Math.sin(q * 12) * 1.2 : 0)) as P3
      const [x, y] = project(way(p)), [nx, ny] = project(way(p + 0.01)), size = 2.6 * Math.min(1, p * 14, (1 - p) * 14)
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(ny - y, nx - x)); ctx.scale(size, size)
      for (const [fill, points] of [[PAPER, [[1, 0], [-0.9, -0.75], [-0.5, 0]]], [c.tapeBox, [[1, 0], [-0.5, 0], [-0.55, 0.42]]], [PAPER, [[1, 0], [-0.55, 0.12], [-0.9, 0.6]]]] as [string, number[][]][]) {
        ctx.beginPath(); points.forEach(([a, b], i) => i ? ctx.lineTo(a, b) : ctx.moveTo(a, b)); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = c.wood3; ctx.lineWidth = 0.05; ctx.lineJoin = 'round'; ctx.stroke()
      }
      ctx.restore()
    }
  }
  return people
}
