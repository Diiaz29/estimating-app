import { useEffect, useRef, useState } from 'react'
import { confetti, CONFETTI, onWin, pieceAt } from '../lib/celebration'

const LIGHT = ['#a5673f', '#cf8f52', '#c7a77f', '#534741', '#fffaf2'], DARK = ['#cf8f52', '#e6c69a', '#c7b299', '#a5673f', '#f3ebe2']

/** A light fall of confetti over the whole screen when a bid is won. It never takes a click, and doesn't run for people who have motion turned off. */
export default function Confetti() {
  const [win, setWin] = useState(0)
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => onWin(() => { if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setWin(n => n + 1) }), [])

  useEffect(() => {
    const el = canvas.current, ctx = el?.getContext('2d')
    if (!win || !el || !ctx) return
    const wide = el.clientWidth, high = el.clientHeight, scale = Math.min(1.5, devicePixelRatio)
    el.width = Math.round(wide * scale); el.height = Math.round(high * scale)
    const pieces = confetti(wide), colors = el.closest('.dark') ? DARK : LIGHT
    let frame = 0, begun = 0
    const step = (now: number) => {
      begun ||= now
      const time = (now - begun) / 1000
      if (time > CONFETTI) { setWin(0); return }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, el.width, el.height)
      for (const piece of pieces) {
        const at = pieceAt(piece, time, wide, high)
        if (!at) continue
        const cos = Math.cos(at.angle) * scale, sin = Math.sin(at.angle) * scale, flip = Math.abs(at.flip) < 0.12 ? 0.12 : at.flip
        ctx.setTransform(cos, sin, -sin * flip, cos * flip, at.x * scale, at.y * scale)
        ctx.globalAlpha = at.alpha
        ctx.fillStyle = colors[piece.color]
        if (piece.round) { ctx.beginPath(); ctx.arc(0, 0, piece.size * 0.45, 0, 7); ctx.fill() }
        else ctx.fillRect(-piece.size / 2, -piece.size * 0.32, piece.size, piece.size * 0.64)
      }
      ctx.globalAlpha = 1
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [win])

  return win ? <canvas ref={canvas} className="win-confetti print:hidden" aria-hidden="true" /> : null
}
