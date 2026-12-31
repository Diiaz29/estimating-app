import { useEffect, useRef, useState } from 'react'
import { DARK, drawShop, focusOf, FRAME, LIGHT, ROUND, type Act } from '../lib/shopScene'
import { CHEER, takeCheer } from '../lib/celebration'
import UiIcon from './UiIcon'
import '../shop.css'

/** A busy moment with boxes already on the truck, for the first picture and for anyone who has motion turned off. */
const START = ROUND * 3 + 7.9
const PAUSED = 'shop-scene-paused'

/** The shop at work above a project. The part that matches the project's status stands out; the rest carries on behind it. */
export default function ShopScene({ act }: { act: Act }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const time = useRef(START)
  const focus = useRef(focusOf(act))
  /** Seconds into celebrating a win; 0 when at work */
  const cheer = useRef(0)
  const [paused, setPaused] = useState(() => { try { return localStorage.getItem(PAUSED) === 'yes' } catch { return false } })
  const [still] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)

  useEffect(() => {
    const el = canvas.current!, ctx = el.getContext('2d')
    if (!ctx) return
    const goal = focusOf(act), shell = el.closest('.zaid-app')
    const draw = () => {
      const wide = Math.round(el.clientWidth * Math.min(2, devicePixelRatio)), scale = wide / FRAME.wide
      if (!wide) return
      if (el.width !== wide) { el.width = wide; el.height = Math.round(scale * FRAME.high) }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, el.width, el.height)
      ctx.setTransform(scale, 0, 0, scale, FRAME.left * scale, FRAME.top * scale)
      drawShop(ctx, time.current, shell?.classList.contains('dark') ? DARK : LIGHT, act, focus.current, cheer.current)
    }
    if (paused || still) {
      focus.current = goal
      draw()
      // Nothing is running, so redraw when the size or the light and dark setting changes
      const size = new ResizeObserver(draw), look = new MutationObserver(draw)
      size.observe(el)
      if (shell) look.observe(shell, { attributeFilter: ['class'] })
      return () => { size.disconnect(); look.disconnect() }
    }
    draw()
    let frame = 0, before = 0
    const step = (now: number) => {
      const passed = Math.min(0.1, before ? (now - before) / 1000 : 0)
      before = now
      // Work stops while they cheer, and picks up where it left off
      if (act === 'won' && !cheer.current && takeCheer()) cheer.current = 0.001
      if (cheer.current) cheer.current = act === 'won' && cheer.current + passed < CHEER ? cheer.current + passed : 0
      else time.current += passed
      // When the status changes, the parts trade places over about half a second
      const move = (from: number, to: number) => from + Math.sign(to - from) * Math.min(Math.abs(to - from), passed * 2)
      const { office, shop, dock } = focus.current
      focus.current = { office: move(office, goal.office), shop: move(shop, goal.shop), dock: move(dock, goal.dock) }
      draw()
      frame = requestAnimationFrame(step)
    }
    // Nothing to animate while it is scrolled away
    const seen = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame)
      before = 0
      if (entry.isIntersecting) frame = requestAnimationFrame(step)
    })
    seen.observe(el)
    return () => { cancelAnimationFrame(frame); seen.disconnect() }
  }, [act, paused, still])

  function toggle() {
    setPaused(!paused)
    try { localStorage.setItem(PAUSED, paused ? 'no' : 'yes') } catch { /* private browsing: lasts until the page reloads */ }
  }

  return <div className="shop-scene">
    <canvas ref={canvas} aria-hidden="true" />
    {!still && <button type="button" className="index-secondary shop-pause" aria-label={paused ? 'Play the shop animation' : 'Pause the shop animation'} title={paused ? 'Play' : 'Pause'} onClick={toggle}><UiIcon name={paused ? 'play' : 'pause'} /></button>}
  </div>
}
