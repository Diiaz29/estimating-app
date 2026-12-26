import { useEffect } from 'react'

/** Runs when someone comes back to the app, because a phone keeps it open in a pocket for days. */
export function useOnReturn(run: () => void) {
  useEffect(() => {
    const check = () => { if (document.visibilityState === 'visible') run() }
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [run])
}
