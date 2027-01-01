/** Small scenes the menu icons play when clicked. Each is drawn from the time alone, in the icon's own 24 by 24 grid, using
 * the named parts in UiIcon. Whatever a scene changes or adds is put back when it ends. */

type Attrs = Record<string, string | number>
interface Stage {
  /** Change one of the icon's own parts for now. */
  set: (part: string, attrs: Attrs) => void
  /** Draw something extra that is gone when the scene ends. */
  extra: (name: string, tag: string, attrs: Attrs) => void
}
interface Scene { ms: number; draw: (t: number, stage: Stage) => void }

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const smooth = (n: number) => n * n * (3 - 2 * n)
/** How far t is between two moments, 0 to 1, easing at both ends. */
const between = (t: number, from: number, to: number) => smooth(clamp((t - from) / (to - from)))
/** Follows [moment, value] stops, easing between them. */
function follow(t: number, ...stops: [number, number][]) {
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) return stops[i - 1][1] + (stops[i][1] - stops[i - 1][1]) * between(t, stops[i - 1][0], stops[i][0])
  }
  return stops[stops.length - 1][1]
}
const n = (value: number) => +value.toFixed(2)
const turn = (degrees: number, x: number, y: number) => `rotate(${n(degrees)} ${x} ${y})`
const stretch = (x: number, y: number, atX: number, atY: number) => `translate(${atX} ${atY}) scale(${x.toFixed(3)} ${y.toFixed(3)}) translate(${-atX} ${-atY})`

/** A handwritten line, written as far as `written` and as wavy as `wave`. */
export function scribble(x: number, y: number, length: number, written: number, wave: number) {
  const points: string[] = []
  for (let at = 0; at <= length * written + .001; at += .25) points.push(`${n(x + at)} ${n(y - Math.sin(at * 2.1) * wave * (1 + .3 * Math.sin(at * 1.3)))}`)
  return `M${points.join('L')}`
}

const debris = [[4, -5, 9], [6, -3, 13], [8, -1.5, 10], [11, .8, 14], [14, 2, 11], [16, 3.2, 13.5], [18, 4.5, 10], [20, 6, 8]]
const tornEdge = 'l3-2 2 2 2-2 2 2 2-2 3 2'

const scenes: Record<string, Scene> = {
  // The house hops and lands.
  home: { ms: 520, draw: (t, { set }) => {
    const squash = follow(t, [0, 1], [.2, .84], [.5, 1.07], [.78, .93], [1, 1])
    set('all', { transform: `translate(0 ${n(follow(t, [0, 0], [.2, 0], [.5, -5], [.78, 0], [1, 0]))}) ${stretch(2 - squash, squash, 12, 20)}` })
  } },
  // Three lines are written by hand, then settle into the printed ones.
  register: { ms: 1300, draw: (t, { set }) => {
    const settle = 1 - between(t, .8, 1)
    ;[[8, 8], [12, 8], [16, 5]].forEach(([y, length], i) => {
      const start = .02 + i * .25
      const written = clamp((t - start) / (length === 5 ? .16 : .23))
      set(`line${i + 1}`, { d: scribble(8, y, length, Math.max(written, .01), 1.15 * settle), opacity: written ? 1 : 0, 'stroke-width': n(1.7 - .55 * settle) })
    })
  } },
  // The lid, closed along its bottom edge, opens on its hinge, then shuts with a little bounce.
  briefcase: { ms: 950, draw: (t, { set }) => {
    set('lid', { d: 'M4 13V8h16v5H4ZM9 8V4h6v4', transform: turn(follow(t, [0, 0], [.32, -30], [.55, -26], [.78, 0], [.87, -5], [1, 0]), 4, 13) })
    set('base', { transform: `translate(0 ${n(follow(t, [0, 0], [.74, 0], [.8, .8], [1, 0]))})` })
  } },
  // Today's page folds up over the rings and tomorrow's is underneath.
  calendar: { ms: 1250, draw: (t, { extra }) => {
    const lift = between(t, .2, .62)
    const bottom = 21 - 19 * lift, lean = Math.sin(lift * Math.PI) * 2.4
    const shrink = (bottom - 10) / 11
    const pen = { fill: 'none' }
    extra('today', 'path', { ...pen, d: 'M10.6 14.2l1.7-1.2v5.4', opacity: n(between(t, 0, .1) * (1 - between(lift, .3, .5))), transform: stretch(1, Math.max(shrink, .01), 12, 10) })
    extra('tomorrow', 'path', { ...pen, d: 'M10 14.6a2 2 0 0 1 4 0c0 1.5-4 2.2-4 3.8h4', opacity: n(between(lift, .25, .55) * (1 - between(t, .86, 1))) })
    extra('page', 'path', { ...pen, d: `M4 10L${n(4 - lean)} ${n(bottom)}H${n(20 + lean)}L20 10`, opacity: lift > 0 && lift < 1 ? n(1 - between(lift, .8, 1)) : 0 })
  } },
  // The minute hand races round three times while the hour hand goes once.
  clock: { ms: 1500, draw: (t, { set }) => {
    const spin = follow(t, [0, 0], [1, 1])
    set('minute', { transform: turn(spin * 1080, 12, 12) })
    set('hour', { transform: turn(spin * 360, 12, 12) })
  } },
  // The bars drop flat, then climb one after another, each overshooting a little.
  chart: { ms: 1150, draw: (t, { set }) => {
    ;[6.5, 12, 17.5].forEach((x, i) => {
      const at = .18 + i * .17
      set(`bar${i + 1}`, { transform: stretch(1, follow(t, [0, 1], [.16, .05], [at, .05], [at + .26, 1.18], [at + .37, .94], [at + .46, 1]), x, 20) })
    })
  } },
  // More paper feeds out, tears across from the left, and the scrap drops.
  receipt: { ms: 1300, draw: (t, { set, extra }) => {
    const out = 5.5 * between(t, 0, .2), torn = clamp((t - .26) / .26), fall = clamp((t - .52) / .4)
    set('edge', { pathLength: 1, 'stroke-dasharray': `${n(torn)} 2`, opacity: torn ? 1 : 0 })
    extra('scrap', 'path', {
      fill: 'none', d: `M5 21v${n(out)}h14v${n(-out)}${torn ? `M5 21${tornEdge}` : ''}`,
      ...(torn ? { opacity: n(1 - between(fall, .45, 1)) } : { opacity: 1 }),
      transform: `translate(${n(-2.5 * fall)} ${n(9 * fall * fall)}) ${turn(-13 * between(torn, .1, 1) - 24 * fall, 19, 21)}`,
    })
  } },
  // Off it goes: front wheel up, wind streaming behind.
  cart: { ms: 1200, draw: (t, { set, extra }) => {
    const speed = between(t, .06, .25) * (1 - between(t, .7, .92))
    const rumble = Math.sin(t * 95) * .28 * speed
    set('all', { transform: `translate(${n(follow(t, [0, 0], [.12, -1.5], [.35, 3], [.7, 3], [.92, -.5], [1, 0]))} ${n(rumble)}) ${turn(follow(t, [0, 0], [.12, 2], [.36, -23], [.62, -19], [.8, 0], [.87, -4], [1, 0]), 9, 19)}` })
    ;[[7, 5.5, 0], [11.5, 7.5, .45], [16, 5, .75]].forEach(([y, length, late], i) => {
      const run = (t * 4.2 + late) % 1
      const head = 2.5 - run * 8
      extra(`wind${i}`, 'path', { fill: 'none', d: `M${n(head)} ${y}h${n(-length * Math.sin(run * Math.PI))}`, opacity: n(speed * Math.sin(run * Math.PI)) })
    })
  } },
  // The ground shakes, the building pushes up through it and throws off rubble.
  building: { ms: 1400, draw: (t, { set, extra }) => {
    const quake = between(t, 0, .08) * (1 - between(t, .55, .82))
    set('all', { transform: `translate(${n(Math.sin(t * 88) * 1.1 * quake)} ${n(Math.cos(t * 117) * .45 * quake)})` })
    set('body', { transform: `translate(0 ${n(follow(t, [0, 17], [.1, 17], [.66, -1], [.8, .4], [1, 0]))})` })
    debris.forEach(([x, across, up], i) => {
      const life = clamp((t - .1 - (i * 3 % 8) * .035) / .46)
      const size = i % 3 ? 1.7 : 2.3
      extra(`bit${i}`, 'rect', {
        width: size, height: size, fill: 'currentColor', stroke: 'none', opacity: life > 0 && life < 1 ? n(1 - between(life, .75, 1)) : 0,
        transform: `translate(${n(x + across * life - size / 2)} ${n(19 - up * 4 * life * (1 - life) * 1.05)}) rotate(${n(life * 200 * Math.sign(across))})`,
      })
    })
  } },
  gear: { ms: 600, draw: (t, { set }) => set('all', { transform: turn(180 * between(t, 0, 1), 12, 12) }) },
}
/** For any icon added later without a scene of its own. */
const pop: Scene = { ms: 420, draw: (t, { set }) => { const size = follow(t, [0, 1], [.3, .8], [.7, 1.12], [1, 1]); set('all', { transform: stretch(size, size, 12, 12) }) } }

const playing = new WeakMap<SVGElement, () => void>()
let clips = 0

/** Sets the stage for an icon's scene. `draw` shows one moment, `end` puts everything back. */
export function stageIcon(icon: SVGElement) {
  playing.get(icon)?.()
  const scene = scenes[icon.dataset.icon ?? ''] ?? pop
  const before = new Map<Element, Map<string, string | null>>()
  const extras = new Map<string, SVGElement>()
  const all = icon.querySelector('[data-part=all]')!
  const make = (tag: string) => document.createElementNS('http://www.w3.org/2000/svg', tag)
  const write = (e: Element, attrs: Attrs) => { for (const key in attrs) e.setAttribute(key, String(attrs[key])) }
  const change = (e: Element, attrs: Attrs) => {
    const kept = before.get(e) ?? new Map<string, string | null>()
    before.set(e, kept)
    for (const key in attrs) if (!kept.has(key)) kept.set(key, e.getAttribute(key))
    write(e, attrs)
  }
  const stage: Stage = {
    set: (part, attrs) => { const e = part === 'all' ? all : icon.querySelector(`[data-part=${part}]`); if (e) change(e, attrs) },
    extra: (name, tag, attrs) => {
      let e = extras.get(name)
      if (!e) { e = make(tag); extras.set(name, e); icon.append(e) }
      write(e, attrs)
    },
  }
  change(icon, { style: 'overflow:visible' })
  // What is still underground stays hidden.
  const above = icon.querySelector('[data-part=above]')
  if (above) {
    const clip = make('clipPath'), box = make('rect')
    clip.id = `icon-ground-${++clips}`
    write(box, { x: -10, y: -20, width: 44, height: 40 })
    clip.append(box)
    icon.append(clip)
    extras.set('clip', clip)
    change(above, { 'clip-path': `url(#${clip.id})` })
  }
  let frame = 0
  const end = () => {
    cancelAnimationFrame(frame)
    extras.forEach(e => e.remove())
    before.forEach((kept, e) => kept.forEach((value, key) => { if (value === null) e.removeAttribute(key); else e.setAttribute(key, value) }))
    playing.delete(icon)
  }
  playing.set(icon, end)
  return {
    draw: (t: number) => scene.draw(t, stage),
    end,
    play: () => {
      let began: number | undefined
      const step = (now: number) => {
        began ??= now
        const t = (now - began) / scene.ms
        if (t >= 1) return end()
        scene.draw(t, stage)
        frame = requestAnimationFrame(step)
      }
      scene.draw(0, stage)
      frame = requestAnimationFrame(step)
    },
  }
}

/** Plays the clicked item's icon once. */
export function playIcon(item: Element) {
  const icon = item.querySelector<SVGElement>('.ui-icon')
  if (icon && !matchMedia('(prefers-reduced-motion: reduce)').matches) stageIcon(icon).play()
}
