import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

/** Where the person is, so a change of colors doesn't send them back to the start. */
export const here = { path: '/' }
export function KeepPath() {
  const { pathname, search } = useLocation()
  useEffect(() => { here.path = pathname + search; window.scrollTo(0, 0) }, [pathname, search])
  return null
}
