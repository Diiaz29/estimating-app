import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { reelsFor, wentUp } from '../lib/rollDigits'
import '../rolling-money.css'

/**
 * A large amount whose digits roll into place like a slot machine the first time it is seen. When the amount changes, only
 * the digits that changed roll. Before and after, it is plain text, so it prints, copies and reads aloud as usual.
 */
export default function RollingMoney({ children: text }: { children: string }) {
  const box = useRef<HTMLSpanElement>(null)
  const shown = useRef<string | undefined>(undefined)
  const [roll, setRoll] = useState<{ from?: string; to: string } | null>(null)

  useLayoutEffect(() => {
    const from = shown.current
    if (from === text || !/\d/.test(text) || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const start = () => { shown.current = text; setRoll({ from, to: text }) }
    const { top, bottom, height } = box.current!.getBoundingClientRect()
    if (from !== undefined || (height > 0 && bottom > 0 && top < innerHeight)) return start()
    // Further down the page or in a closed room: wait until it comes into view.
    const watcher = new IntersectionObserver(seen => { if (seen.some(e => e.isIntersecting)) { watcher.disconnect(); start() } })
    watcher.observe(box.current!)
    return () => watcher.disconnect()
  }, [text])

  return <span className="roll" ref={box}>{roll?.to === text ? <Reels key={`${roll.from}>${text}`} {...roll} onDone={() => setRoll(null)} /> : text}</span>
}

function Reels({ from, to, onDone }: { from?: string; to: string; onDone: () => void }) {
  const face = useRef<HTMLSpanElement>(null)
  const done = useRef(onDone)
  useEffect(() => { done.current = onDone })
  const first = from === undefined, up = first || wentUp(from, to)
  useLayoutEffect(() => {
    const rolls = [...face.current!.querySelectorAll<HTMLElement>('.roll-strip')].map((strip, i) => {
      const travel = `translateY(-${100 - 100 / Number(strip.dataset.length)}%)`
      return strip.animate({ transform: first || !up ? [travel, 'none'] : ['none', travel] },
        { duration: first ? 1000 + Math.min(i, 7) * 100 : 520, easing: first ? 'cubic-bezier(.12, .7, .2, 1)' : 'cubic-bezier(.3, .7, .2, 1)', fill: 'both' })
    })
    let current = true
    void Promise.all(rolls.map(r => r.finished)).then(() => { if (current) done.current() }, () => undefined)
    return () => { current = false; rolls.forEach(r => r.cancel()) }
  }, [first, up])

  return <>
    <span className="sr-only">{to}</span>
    <span className="roll-face" aria-hidden="true" ref={face}>{reelsFor(to, from).map(({ char, strip }, i) => strip
      ? <span key={i} className="roll-digit">{char}<span className="roll-window"><span className="roll-strip" data-length={strip.length}>{(first || !up ? [...strip].reverse() : strip).join('\n')}</span></span></span>
      : <span key={i}>{char}</span>)}</span>
  </>
}
