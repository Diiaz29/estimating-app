/** Where one drawn piece is at a moment. Missing values mean "as drawn". */
export interface Pose { x?: number; y?: number; r?: number; sx?: number; sy?: number; o?: number }
export type Frame = Record<string, Pose>
/** What the project is up to, which decides what the office does and which part stands out. */
export type Act = 'received' | 'pricing' | 'review' | 'sent' | 'won' | 'complete' | 'lost'
const ACTS: Act[] = ['received', 'pricing', 'review', 'sent', 'won', 'complete']
export const shopAct = (stage: number, lost: boolean): Act => lost ? 'lost' : ACTS[stage] ?? 'won'

/** One round of work, in seconds: a sheet is cut, a cabinet built, a box packed and loaded. */
export const LOOP = 16
/** Boxes on the truck before it leaves. */
export const LOAD = 3
const FLOOR = 168
const BENCH = 134
/** Where the loader waits, just inside the overhead door. */
const DOOR = 888
const SLOTS = [{ x: 1038, y: 150 }, { x: 1038, y: 111 }, { x: 994, y: 150 }]

type Key = [time: number, value: number]
type Span = [from: number, to: number]
const smooth = (p: number) => p * p * (3 - 2 * p)

/** A value that eases from key to key and holds before the first and after the last. */
export function track(t: number, keys: Key[]): number {
  if (t <= keys[0][0]) return keys[0][1]
  for (let i = 1; i < keys.length; i++) {
    const [end, to] = keys[i]
    if (t < end) {
      const [start, from] = keys[i - 1]
      return from + (to - from) * smooth((t - start) / (end - start))
    }
  }
  return keys[keys.length - 1][1]
}

/** Someone walking along a path. Legs swing with the ground they cover, so feet don't slide, and stand still when they do. */
function person(id: string, path: (t: number) => number, t: number, { faces = 1, lift = () => 0, arms = [6, -6] }: { faces?: 1 | -1; lift?: (x: number) => number; arms?: [number, number] } = {}): Frame {
  const x = path(t)
  const speed = (path(t + 0.06) - path(t - 0.06)) / 0.12
  const going = Math.min(1, Math.abs(speed) / 14)
  const step = Math.sin(x / 5.2)
  return {
    [id]: { x, y: FLOOR + lift(x) - Math.abs(step) * going * 1.4, sx: going > 0.05 ? Math.sign(speed) : faces },
    [`${id}.legA`]: { r: step * 27 * going },
    [`${id}.legB`]: { r: -step * 27 * going },
    [`${id}.armA`]: { r: arms[0] - step * 12 * going },
    [`${id}.armB`]: { r: arms[1] + step * 12 * going },
  }
}

/** One slow wave per round, so anything built on whole multiples of it meets itself when the round starts over. */
const WAVE = Math.PI * 2 / LOOP
const wave = (t: number, times: number) => Math.sin(t * WAVE * times)
/** 0 to 1 and back around each span of work, so arms ease in and out of it. */
const busy = (t: number, spans: Span[]) => Math.max(...spans.map(([a, b]) => track(t, [[a - 0.3, 0], [a, 1], [b, 1], [b + 0.3, 0]])))
const mix = (rest: number, work: number, how: number) => rest + (work - rest) * how
const buzz = (t: number, how: number, size = 2.4) => Math.sin(t * 46) * size * how

/** The forklift brings a sheet from the rack to the router, which cuts it. The cut part then goes through the edge bander. */
function cutting(t: number): Frame {
  const lift = track(t, [[2.4, 306], [3.4, 332], [4.6, 332], [6, 306]])
  const forks = track(t, [[0, 160], [1.3, 101], [1.6, 101], [2.6, 131], [4.4, 131], [6.6, 160]])
  const walk = (at: number) => track(at, [[12.4, 549], [13.2, 536], [13.8, 536], [14.8, 549]])
  const x = walk(t)
  const gantry = track(t, [[4.4, 388], [5.5, 470], [6.5, 404], [7.7, 500], [8.9, 418], [10.1, 506], [11.5, 388]])
  const running = busy(t, [[4.8, 11.2]])
  const holding = track(t, [[0.6, 1], [1.2, 0], [13.2, 0], [13.7, 1]])
  const frame: Frame = {
    forklift: { x: lift, y: FLOOR + buzz(t, busy(t, [[2.6, 3.2], [4.8, 5.8]]), 0.3) },
    forks: { y: forks - FLOOR },
    liftA: { r: lift * 9 }, liftB: { r: lift * 9 },
    stock: { o: track(t, [[1.5, 1], [1.6, 0], [8, 0], [9, 1]]) },
    carried: { x: lift + 37, y: forks, o: t > 1.55 && t < 3.6 ? 1 : 0 },
    lying: { x: track(t, [[3.4, -78], [4.3, 0], [12, 0], [13.2, 30]]), o: track(t, [[3.4, 0], [3.6, 1], [12.2, 1], [13.1, 0]]) },
    gantry: { x: gantry },
    spindle: { x: 7 + wave(t, 5) * 6, y: -8 - wave(t, 5) * 6.8 + running * 3 },
    ...person('cutter', walk, t, { faces: t < 12.4 && t > 1 ? -1 : 1, arms: [mix(-62 + buzz(t, wave(t, 4) > 0.6 ? 1 : 0, 4), -70, holding), mix(-20, -64, holding)] }),
    panel: { x: t > 12 ? x + 16 : track(t, [[0.8, 565], [5.6, 652]]), y: 129, o: track(t, [[5.2, 1], [5.9, 0], [13.3, 0], [13.7, 1]]) },
    bag: { sx: 1 + wave(t, 12) * 0.02 },
  }
  for (let i = 0; i < 4; i++) frame[`cut${i}`] = { o: track(t, [[5.2 + i * 1.5, 0], [5.8 + i * 1.5, 1]]) }
  for (let i = 0; i < 4; i++) {
    const age = (t * 1.875 + i / 4) % 1
    frame[`dust${i}`] = { x: gantry + 7 + (i % 2 ? 1 : -1) * age * (9 + i * 2), y: 116 - age * 15 + age * age * 16, o: running * 0.8 * (1 - age) }
  }
  return frame
}

/** When each side of the cabinet goes on: floor, left, right, top, shelf, doors. */
const PARTS = [0.8, 2.2, 3.6, 5, 6.4, 8.4]
const TABLE = 720
const STAGING = 838

function assembly(t: number): Frame {
  const drilling = busy(t, [[1.6, 2.1], [3, 3.5], [5.8, 6.3], [7.2, 7.7], [9.5, 10.4]])
  const hammering = busy(t, [[4.4, 5], [10.8, 11.6]])
  const frame: Frame = {
    ...person('builder', () => 678, t, { arms: [mix(-62 + wave(t, 6) * 8, -82, drilling) + buzz(t, drilling), -58 + buzz(t, drilling, 1.4)] }),
    ...person('helper', () => 766, t, { faces: -1, arms: [mix(-50 + wave(t, 3) * 10, -96 + Math.abs(wave(t, 20)) * 40, hammering), -44] }),
    cabinet: { x: track(t, [[12.6, TABLE], [15.6, STAGING]]), y: BENCH, o: t < 0.5 ? 0 : 1 },
  }
  const come = (at: number, from: number) => track(t, [[at, from], [at + 0.7, 0]])
  PARTS.forEach((at, i) => {
    frame[`part${i}`] = { x: i === 1 ? come(at, -22) : i === 2 || i === 5 ? come(at, 24) : 0, y: i === 0 || i === 3 || i === 4 ? come(at, -22) : 0, o: track(t, [[at, 0], [at + 0.35, 1]]) }
  })
  return frame
}

/** Packing the cabinet the bench finished last round, then carrying it to the truck. */
function shipping(t: number, round: number, truckHere: boolean): Frame {
  const slot = SLOTS[round % LOAD]
  const stop = slot.x - 27
  const climb = (x: number) => -Math.min(18, Math.max(0, (x - 908) / 44 * 18))
  const walk = (at: number) => truckHere ? track(at, [[9.7, DOOR], [12, stop], [12.8, stop], [15.2, DOOR]]) : DOOR
  const x = walk(t)
  const taping = busy(t, [[2, 6.4]])
  const holding = track(t, [[8.3, 0], [8.7, 1], [12.4, 1], [12.8, 0]])
  const taken = track(t, [[8.6, 0], [9.2, 1]])
  const carried = { x: x + track(t, [[9.1, -26], [9.7, 27]]), y: 156 + climb(x) - Math.sin(Math.min(1, Math.max(0, (t - 9.1) / 0.6)) * Math.PI) * 10 }
  const down = track(t, [[12, 0], [12.7, 1]])
  const staged = { x: STAGING, y: BENCH }
  const box = {
    x: staged.x + (carried.x - staged.x) * taken + (slot.x - carried.x) * down * taken,
    y: staged.y + (carried.y - staged.y) * taken + (slot.y - carried.y) * down * taken,
  }
  const frame: Frame = {
    ...person('packer', () => 812, t, { arms: [mix(-30, -96 + wave(t, 13) * 22, taping), mix(-20, -80 + wave(t, 11) * 14, taping)] }),
    ...person('loader', walk, t, { faces: t < 9.4 || t > 15 ? -1 : 1, lift: climb, arms: [mix(6, -72, holding), mix(-6, -72, holding)] }),
    packed: { x: staged.x, y: BENCH, o: t < 3.4 ? 1 : 0 },
    box: { ...box, o: truckHere ? track(t, [[1, 0], [1.2, 1]]) : track(t, [[1, 0], [1.2, 1], [8.4, 1], [9, 0]]) },
    boxSides: { sy: track(t, [[1, 0.05], [3, 1]]) },
    tape: { sx: track(t, [[4, 0], [5.6, 1]]) },
  }
  frame.loader.o = truckHere ? 1 : 0
  // The truck pulls away full and an empty one backs in.
  const n = round % LOAD
  const away = n === LOAD - 1 ? track(t, [[13.8, 0], [15.9, 1]]) : n === 0 ? track(t, [[0, 1], [2.8, 0]]) : 0
  frame.truck = { x: away * 250, y: busy(t, [[12.6, 12.8]]), o: !truckHere ? 0 : 1 - Math.max(0, away - 0.45) / 0.55 }
  frame.wheelA = { r: away * 250 * 5.7 }
  frame.wheelB = { r: away * 250 * 5.7 }
  frame.ramp = { r: away > 0 ? Math.min(1, away * 9) * 82 : 0, o: truckHere ? 1 - Math.min(1, away * 6) : 0 }
  for (let i = 0; i < LOAD; i++) frame[`load${i}`] = { o: i < n || (i === n && t > 12.75) ? 1 : 0 }
  if (t > 12.75 && truckHere) frame.box.o = 0
  return frame
}

/** What the office is doing: this is the part that follows a bid from plans in to proposal out. */
function office(t: number, act: Act): Frame {
  const typing = act === 'pricing' || act === 'won' || act === 'complete' || (act === 'received' && t > 9)
  const tap = typing && wave(t, 2) > -0.7 ? 1 : 0
  const visits = act === 'received' || act === 'review'
  const visit = (at: number) => act === 'received'
    ? track(at, [[0.6, 14], [3.4, 98], [5.2, 98], [8, 14]])
    : track(at, [[0.4, 40], [2, 98], [13.4, 98], [15, 40]])
  const shut = act === 'received' ? track(t, [[5.6, 0], [7.2, 1], [15, 1], [15.8, 0]]) : 1
  const frame: Frame = {
    ...person('visitor', visit, t, { arms: act === 'received' ? [track(t, [[3.2, -58], [3.7, -80], [4.6, -80], [5.1, 6], [15, 6], [15.9, -58]]), -6] : [track(t, [[2, 6], [2.6, -84], [12, -84], [12.8, 6]]) + wave(t, 5) * 3, track(t, [[6, -6], [6.4, -120], [7.4, -120], [8, -6]])] }),
    roll: act === 'received' ? { x: visit(t) + track(t, [[3.4, 15], [4.3, 52]]), y: track(t, [[3.4, 130], [4.3, 135]]), r: track(t, [[3.4, -24], [4.3, 0]]), o: t < 5.8 ? 1 : 0 } : { o: 0 },
    note: { x: visit(t) + 20, y: 122, o: act === 'review' ? track(t, [[2.2, 0], [2.6, 1], [12, 1], [12.4, 0]]) : 0 },
    'estimator.armA': { r: -66 + buzz(t, tap, 5) },
    'estimator.armB': { r: -58 - buzz(t + 0.07, tap, 5) },
    'estimator.head': { r: act === 'received' || act === 'review' ? track(t, [[1.6, 0], [2.4, -9], [6, -9], [7, 0]]) : wave(t, 2) * 3 },
    plan: { sy: shut },
    check: { sx: act === 'review' ? track(t, [[7, 0], [7.35, 1.25], [7.6, 1], [14.6, 1], [15, 0]]) : act === 'sent' || act === 'won' || act === 'complete' ? 1 : 0 },
  }
  frame.check.sy = frame.check.sx
  frame.visitor.o = visits ? 1 : 0
  if (act === 'received') frame.visitor.o = track(t, [[0.5, 0], [1.1, 1], [7.3, 1], [7.9, 0]])
  frame.estimator = { o: act === 'lost' ? 0 : 1 }
  for (let i = 0; i < 4; i++) {
    const at = 1 + i * 2.6
    frame[`price${i}`] = { sx: act === 'pricing' ? track(t, [[at, 0], [at + 1.2, 1], [14.8, 1], [15.5, 0]]) : act === 'received' ? 0 : 1 }
  }
  // The proposal leaves as a paper plane, twice a round.
  const flight = track(t % 8, [[1, 0], [6.4, 1]])
  const along = (p: number) => ({ x: 196 + p * 940, y: 116 - Math.sin(p * Math.PI * 0.86) * 92 + Math.sin(p * 11) * 5 })
  const here = along(flight), next = along(flight + 0.01)
  frame.plane = { ...here, r: Math.atan2(next.y - here.y, next.x - here.x) * 180 / Math.PI, o: act === 'sent' ? track(t % 8, [[0.8, 0], [1.2, 1], [5.4, 1], [6.1, 0]]) : 0 }
  if (act === 'sent' && t % 8 < 1.8) frame['estimator.armA'] = { r: track(t % 8, [[0.3, -66], [0.9, -30], [1.3, -118], [1.8, -66]]) }
  return frame
}

/** The finished kitchen, once a job is complete. */
function kitchen(t: number, shown: boolean): Frame {
  const walk = (at: number) => track(at, [[1, 962], [4, 1046], [8, 1046], [11, 962]])
  const frame: Frame = { kitchen: { o: shown ? 1 : 0 }, ...person('installer', walk, t, { arms: [-74 + wave(t, 15) * 12, 8] }) }
  frame.installer.o = shown ? 1 : 0
  for (let i = 0; i < 3; i++) { const s = Math.max(0, Math.sin(t * WAVE * 4 + i * 2.1)); frame[`shine${i}`] = { sx: s, sy: s } }
  return frame
}

/** Everything in the picture `time` seconds in, for a project at this point. */
export function shopFrame(time: number, act: Act): Frame {
  const t = time % LOOP
  const round = Math.floor(time / LOOP)
  const done = act === 'complete'
  return { ...cutting(t), ...assembly(t), ...shipping(t, round, !done), ...office(t, act), ...kitchen(t, done) }
}

export function transform({ x = 0, y = 0, r = 0, sx = 1, sy = 1 }: Pose): string {
  const n = (v: number) => Math.round(v * 100) / 100
  return `translate(${n(x)} ${n(y)})${r ? ` rotate(${n(r)})` : ''}${sx !== 1 || sy !== 1 ? ` scale(${n(sx)} ${n(sy)})` : ''}`
}
