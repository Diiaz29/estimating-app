const TIMING: KeyframeAnimationOptions = { duration: 380, easing: 'cubic-bezier(.4, 0, .15, 1)' }
let stop: (() => void) | null = null

const rooms = () => [...document.querySelectorAll<HTMLElement>('.estimate-room')]
const heightOf = (el: HTMLElement) => el.getBoundingClientRect().height

/**
 * Folds the open room shut while the pressed one unfolds. `change` must update the page before it returns.
 * The pressed room holds its place on screen, except to bring an opened room into view.
 */
export function switchRoom(id: string, opening: boolean, change: () => void) {
  const pressed = () => document.getElementById(`room-${id}`)
  const startTop = pressed()?.getBoundingClientRect().top ?? 0
  // Read mid-move too, so a quick second press carries on from where things are
  const before = new Map(rooms().map(el => [el, heightOf(el)]))
  stop?.()
  change()
  const room = pressed()
  if (!room) return
  room.querySelector<HTMLElement>('.room-toggle')?.focus({ preventScroll: true })

  const scrollTo = (top: number) => window.scrollBy({ top: room.getBoundingClientRect().top - top, behavior: 'instant' })
  scrollTo(startTop)
  if (opening) {
    const { top, bottom } = room.getBoundingClientRect()
    const down = Math.min(bottom - innerHeight + 20, top - 84)
    if (down > 0) scrollTo(top - down)
  }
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
  let follow = true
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
