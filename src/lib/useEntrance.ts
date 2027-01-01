import { useLayoutEffect, useRef, type RefObject } from 'react'

const RISE: Keyframe[] = [{ opacity: 0, translate: '0 14px' }, { opacity: 1, translate: '0 0' }]
const EASE = 'cubic-bezier(.16, 1, .3, 1)'
const loading = '.page-loading, p[role="status"]'

const shown = (e: Element) => e instanceof HTMLElement && e.offsetHeight > 1

/** A page's main blocks, top to bottom. Tabs are left out, so the way around never moves. */
function blocksOf(page: Element): Element[] {
  let blocks = [page]
  for (let depth = 0; depth < 5; depth++) {
    const inside = [...blocks[0].children].filter(shown)
    if (blocks.length > 1 || !inside.length || blocks[0].matches('.light-doc, table') || blocks[0].matches(loading)) break
    blocks = inside.filter(e => e.tagName !== 'NAV')
    if (!blocks.length) break
  }
  return blocks
}

/**
 * Fades a page's blocks in one after another when it opens, once its content has loaded. Each block fades once, so nothing
 * replays while someone works. Today has its own version in look.css.
 */
export function useEntrance(main: RefObject<HTMLElement | null>, pathname: string) {
  const lastProject = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    const root = main.current
    const project = /^\/bids\/([^/]+)/.exec(pathname)?.[1]
    const newProject = project !== lastProject.current
    if (!project) lastProject.current = undefined
    if (!root || pathname.endsWith('/plans/room') || matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const running: Animation[] = []
    const played = new Set<Element>()
    const play = (e: Element, index: number) => {
      if (e.getBoundingClientRect().top < innerHeight) running.push(e.animate(RISE, { duration: 480, delay: Math.min(index, 6) * 60, easing: EASE, fill: 'backwards' }))
    }
    let headingDue = !!project && newProject, pageDue = true
    const look = () => {
      if (root.querySelector('.dash')) return watcher.disconnect()
      const layout = root.querySelector('.zaid-bid-layout')
      const heading = layout?.querySelector(':scope > .project-header:not(.is-loading)')
      if (headingDue && heading) {
        headingDue = false
        lastProject.current = project
        ;[...heading.children].forEach((e, i) => play(e, i))
      }
      const page = layout ? layout.lastElementChild : root
      if (pageDue && page) {
        const blocks = blocksOf(page).filter(e => e !== page && !e.matches('.sr-only'))
        const ready = blocks.filter(e => !e.matches(loading))
        // A heading can show before its list has loaded, so keep watching until the list has had its turn too.
        if (ready.length) pageDue = ready.length < blocks.length
        ready.filter(e => !played.has(e)).forEach((e, i) => {
          played.add(e)
          play(e, i + (layout && newProject ? 2 : 0))
        })
      }
      if (!pageDue && (!headingDue || !layout)) watcher.disconnect()
    }
    // Runs before the browser draws, so nothing flashes at full strength first.
    const watcher = new MutationObserver(look)
    watcher.observe(root, { childList: true, subtree: true })
    look()
    return () => { watcher.disconnect(); running.forEach(a => a.cancel()) }
  }, [main, pathname])
}
