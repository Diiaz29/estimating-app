import { useEffect, type RefObject } from 'react'
import { liquidPath } from './liquid'

/** Rows of tabs whose open one is filled in. Rows with an underline are left alone. */
const ROWS = '.workspace-project-primary, .workspace-section-tabs, .open-list > .index-tabs'
const isOpen = (tab: Element) => tab.getAttribute('aria-current') === 'page' || tab.getAttribute('aria-pressed') === 'true'

/** Draws the blob over a row, with a copy of the labels in the open tab's color that shows only where the blob is. */
function flow(row: HTMLElement, from: HTMLElement, to: HTMLElement): () => void {
  // Read the colors with transitions off, or they would still be on their way
  row.classList.add('is-settling')
  const look = getComputedStyle(to), filled = look.backgroundColor, ink = look.color
  row.style.setProperty('--tab-idle', getComputedStyle(from).color)
  row.classList.replace('is-settling', 'is-flowing')
  const tabs = [...row.children].filter((e): e is HTMLElement => e instanceof HTMLElement && e.matches('a, button'))
  const box = row.getBoundingClientRect()
  const place = (e: HTMLElement) => {
    const r = e.getBoundingClientRect()
    return { left: r.left - box.left - row.clientLeft + row.scrollLeft, top: r.top - box.top - row.clientTop + row.scrollTop, width: r.width, height: r.height }
  }
  const blob = document.createElement('div')
  blob.className = 'tab-blob'
  blob.inert = true
  blob.setAttribute('aria-hidden', 'true')
  Object.assign(blob.style, { width: `${row.scrollWidth}px`, height: `${row.scrollHeight}px`, background: filled })
  for (const tab of tabs) {
    const copy = tab.cloneNode(true) as HTMLElement, { left, top, width, height } = place(tab)
    for (const name of ['aria-current', 'aria-pressed', 'href', 'id']) copy.removeAttribute(name)
    Object.assign(copy.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, color: ink, fontWeight: getComputedStyle(tab).fontWeight })
    blob.append(copy)
  }
  const a = place(from), b = place(to)
  const spanA = { left: a.left, right: a.left + a.width }, spanB = { left: b.left, right: b.left + b.width }
  const long = 520 + Math.min(180, Math.abs(a.left - b.left) * 0.4)
  let passed = 0, before = 0, frame = 0
  const draw = () => { blob.style.clipPath = `path("${liquidPath(spanA, spanB, b.top, b.height, passed / long)}")` }
  const finish = () => {
    cancelAnimationFrame(frame)
    // The tab's own color comes back at once, under the blob, before the blob goes.
    row.classList.replace('is-flowing', 'is-settling')
    void row.offsetWidth
    blob.remove()
    row.classList.remove('is-settling')
  }
  const step = (now: number) => {
    // A page that is slow to open holds the blob back instead of skipping part of it.
    passed += before ? Math.min(34, now - before) : 0
    before = now
    if (passed >= long) return finish()
    draw()
    frame = requestAnimationFrame(step)
  }
  draw()
  row.append(blob)
  frame = requestAnimationFrame(step)
  return finish
}

/** When another tab opens, its highlight flows over from the last one. Watches every row of tabs on the page. */
export function useLiquidTabs(main: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = main.current
    if (!root) return
    const running = new Map<HTMLElement, () => void>()
    const watcher = new MutationObserver(records => {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const left = new Map<HTMLElement, HTMLElement>()
      for (const { target, oldValue } of records) {
        const tab = target as HTMLElement, row = tab.parentElement
        if (row?.matches(ROWS) && (oldValue === 'page' || oldValue === 'true') && !isOpen(tab) && !left.has(row)) left.set(row, tab)
      }
      left.forEach((from, row) => {
        running.get(row)?.()
        running.delete(row)
        const to = [...row.children].find(isOpen) as HTMLElement | undefined
        // Not across a row that has wrapped onto two lines
        if (to && to.offsetWidth && Math.abs(to.offsetTop - from.offsetTop) < 2) running.set(row, flow(row, from, to))
      })
    })
    watcher.observe(root, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['aria-current', 'aria-pressed'] })
    return () => { watcher.disconnect(); running.forEach(finish => finish()) }
  }, [main])
}
