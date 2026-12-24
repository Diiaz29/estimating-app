import { useSyncExternalStore } from 'react'

// Phones get a shorter app: checking things and quick jobs. "Open full version"
// turns that off until the tab closes, so nobody is locked out of a page.
const FULL_VERSION = 'full-version'

/** A narrow window, or a phone on its side. The screen's own size is used for the
 * second case, because an open keyboard shrinks the window on some tablets. */
export function isPhoneScreen(windowWidth: number, screenWidth: number, screenHeight: number, touch: boolean) {
  return windowWidth <= 640 || (touch && Math.min(screenWidth, screenHeight) <= 500)
}

function phoneScreen() {
  return isPhoneScreen(window.innerWidth, screen.width, screen.height, matchMedia('(pointer: coarse)').matches)
}
function wantsFull() {
  try { return sessionStorage.getItem(FULL_VERSION) === 'yes' } catch { return fullWithoutStorage }
}
let fullWithoutStorage = false

type Version = 'computer' | 'phone' | 'full-on-phone'
const read = (): Version => !phoneScreen() ? 'computer' : wantsFull() ? 'full-on-phone' : 'phone'

let shown: Version | null = null
const listeners = new Set<() => void>()
function check() {
  const next = read()
  if (next === shown) return
  // Boxes save when you leave them. Leave this one before the page it is on changes.
  if (shown !== null && document.activeElement instanceof HTMLElement) document.activeElement.blur()
  shown = next
  listeners.forEach(tell => tell())
}
function subscribe(tell: () => void) {
  if (!listeners.size) window.addEventListener('resize', check)
  listeners.add(tell)
  return () => {
    listeners.delete(tell)
    if (!listeners.size) window.removeEventListener('resize', check)
  }
}

export function setFullVersion(on: boolean) {
  fullWithoutStorage = on
  try {
    if (on) sessionStorage.setItem(FULL_VERSION, 'yes')
    else sessionStorage.removeItem(FULL_VERSION)
  } catch { /* private browsing: remembered until the page reloads */ }
  check()
  window.scrollTo(0, 0)
}

export function useVersion(): Version {
  return useSyncExternalStore(subscribe, () => (shown ??= read()))
}
/** True when the simpler phone version is on screen. */
export const usePhone = () => useVersion() === 'phone'
