import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

/** Where the person is, so a change of colors doesn't send them back to the start. */
export const here = { path: '/' }
export function KeepPath() {
  const { pathname, search } = useLocation()
  const last = useRef('')
  useEffect(() => {
    here.path = pathname + search
    // Switching tabs inside one project stays where it is, like the real app
    const project = /^\/bids\/[^/]+/.exec(pathname)?.[0] ?? ''
    const tabs = document.querySelector('.workspace-project-nav')
    const held = project && project === last.current && tabs && tabs.getBoundingClientRect().bottom > 0
    last.current = project
    if (!held) window.scrollTo(0, 0)
  }, [pathname, search])
  return null
}
