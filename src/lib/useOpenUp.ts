import { useLayoutEffect, useRef, type RefObject } from 'react'
import '../text-effects.css'

const EASE = 'cubic-bezier(.3, .9, .3, 1)'
const GROW = 200, OPEN = 620, FADE = 260
/** Space between the text and a bar, and the bar's own width */
const GAP = 8, BAR = 4

/**
 * Opens the largest text on a page once, when it first shows: a bar stands up in the middle, splits in two and the halves
 * slide apart to uncover the words, then fade. The words themselves never change, so they read aloud as usual.
 * `ready` can hold it for a moment while the words are still loading. Only for text at --size-huge.
 */
export function useOpenUp(text: RefObject<HTMLElement | null>, ready = true) {
  const played = useRef(false)
  useLayoutEffect(() => {
    const el = text.current, home = el?.parentElement
    if (!el || !home || played.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    el.style.clipPath = 'inset(0 50%)'
    const running: Animation[] = [], bars: HTMLElement[] = []
    const clear = () => { running.forEach(a => a.cancel()); bars.forEach(b => b.remove()); el.style.clipPath = '' }
    const start = () => {
      played.current = true
      // The words can be narrower than the box they sit in.
      const words = document.createRange()
      words.selectNodeContents(el)
      const box = el.getBoundingClientRect(), ink = words.getBoundingClientRect(), from = home.getBoundingClientRect()
      const middle = (ink.left + ink.right) / 2
      const clip = (left: number, right: number) => `inset(-12px ${box.right - right}px -12px ${left - box.left}px)`
      running.push(el.animate({ clipPath: [clip(middle, middle), clip(ink.left - GAP, ink.right + GAP)] }, { duration: OPEN, delay: GROW, easing: EASE, fill: 'both' }))
      for (const end of [ink.left - GAP - BAR, ink.right + GAP]) {
        const bar = document.createElement('i')
        bar.className = 'open-bar'
        bar.setAttribute('aria-hidden', 'true')
        Object.assign(bar.style, { left: `${end - from.left - home.clientLeft}px`, top: `${ink.top - from.top - home.clientTop}px`, height: `${ink.height}px` })
        home.append(bar)
        bars.push(bar)
        const back = `${middle - BAR / 2 - end}px 0`
        running.push(
          bar.animate({ scale: ['1 0', '1 1'] }, { duration: GROW, easing: EASE, fill: 'both' }),
          bar.animate({ translate: [back, '0 0'] }, { duration: OPEN, delay: GROW, easing: EASE, fill: 'both' }),
          bar.animate({ opacity: [1, 0] }, { duration: FADE, delay: GROW + OPEN, easing: 'ease-out', fill: 'both' }),
        )
      }
      void Promise.all(running.map(a => a.finished)).then(clear, () => undefined)
    }
    const wait = ready ? 0 : window.setTimeout(start, 700)
    if (ready) start()
    return () => { window.clearTimeout(wait); clear() }
  }, [text, ready])
}
