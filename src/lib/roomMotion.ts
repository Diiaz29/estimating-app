const TIMING: KeyframeAnimationOptions = { duration: 380, easing: 'cubic-bezier(.4, 0, .15, 1)' }
let stop: (() => void) | null = null

const rooms = () => [...document.querySelectorAll<HTMLElement>('.estimate-room')]
const heightOf = (el: HTMLElement) => el.getBoundingClientRect().height

/** Under the bar at the top of the page */
const CLEAR_OF_BAR = 88

/**
 * Closing a tall room can leave the page too short to stay scrolled where it is, and the browser would then pull it up.
 * Keeps enough room below until the person scrolls up by themselves. Call before the page changes.
 */
let release: (() => void) | null = null
function holdScroll(page: HTMLElement, at: number) {
  release?.()
  const root = document.documentElement
  // Measured while very tall, so the page's own smallest height isn't counted
  page.style.minHeight = '100000px'
  const around = root.scrollHeight - heightOf(page)
  let least = Infinity
  const keep = (scroll: number) => {
    least = Math.min(least, Math.ceil(scroll + root.clientHeight - around))
    page.style.minHeight = `${Math.max(0, least)}px`
  }
  const fit = () => page.isConnected ? keep(scrollY) : release?.()
  release = () => {
    removeEventListener('scroll', fit)
    page.style.minHeight = ''
    release = null
  }
  keep(at)
  addEventListener('scroll', fit, { passive: true })
}

/**
 * Folds the open room shut while the pressed one unfolds. `change` must update the page before it returns.
 * The page itself stays where it is, except when the opened room's name would end up off the top.
 */
export function switchRoom(id: string, opening: boolean, change: () => void) {
  const pressed = () => document.getElementById(`room-${id}`)
  const startTop = pressed()?.getBoundingClientRect().top ?? 0
  const startScroll = window.scrollY
  // Read mid-move too, so a quick second press carries on from where things are
  const before = new Map(rooms().map(el => [el, heightOf(el)]))
  stop?.()
  const page = pressed()?.closest<HTMLElement>('.zaid-estimate')
  if (page) holdScroll(page, startScroll)
  change()
  const room = pressed()
  if (!room) return
  room.querySelector<HTMLElement>('.room-toggle')?.focus({ preventScroll: true })

  const scrollTo = (top: number) => window.scrollBy({ top: room.getBoundingClientRect().top - top, behavior: 'instant' })
  window.scrollTo({ top: startScroll, behavior: 'instant' })
  const highest = Math.min(CLEAR_OF_BAR, startTop)
  const offTop = opening && room.getBoundingClientRect().top < highest - 1
  if (offTop) scrollTo(highest)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const endTop = room.getBoundingClientRect().top

  const moving = rooms()
    .map(el => ({ el, from: before.get(el) ?? heightOf(el), to: heightOf(el) }))
    .filter(({ from, to }) => Math.abs(from - to) > 1)
  if (!moving.length) return
  const moves = moving.map(({ el, from, to }) => {
    el.dataset.moving = to > from ? 'open' : 'shut'
    return el.animate({ height: [`${from}px`, `${to}px`] }, TIMING)
  })

  let frame = 0
  let follow = offTop
  const letGo = () => { follow = false }
  const done = () => {
    cancelAnimationFrame(frame)
    moves.forEach(move => move.cancel())
    moving.forEach(({ el }) => delete el.dataset.moving)
    removeEventListener('wheel', letGo)
    removeEventListener('touchmove', letGo)
    stop = null
  }
  const step = () => {
    const progress = moves[0].effect?.getComputedTiming().progress
    if (progress == null || !room.isConnected) {
      done()
      if (follow && room.isConnected) scrollTo(endTop)
      return
    }
    if (follow) scrollTo(startTop + (endTop - startTop) * progress)
    frame = requestAnimationFrame(step)
  }
  // Someone scrolling meanwhile wins
  addEventListener('wheel', letGo, { passive: true })
  addEventListener('touchmove', letGo, { passive: true })
  stop = done
  step()
}
