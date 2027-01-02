import { App } from '@capacitor/app'
import { inApp } from './nativeApp'

/** The shortcuts on the app's icon, as the phone sends them: spotonbid://open/receipts.
 * The phone's own lists are in ios/App/App/Info.plist and android .../res/xml/shortcuts.xml. */
const PAGES: Record<string, string> = { today: '/', calendar: '/schedule', receipts: '/receipts' }
export function shortcutPath(url: string): string | null {
  const page = /^spotonbid:\/\/open\/([a-z]+)$/.exec(url)?.[1]
  return page && Object.hasOwn(PAGES, page) ? PAGES[page] : null
}

/** Opens the page a shortcut is for, also when the shortcut is what started the app. */
export function watchShortcuts(open: (path: string) => void): () => void {
  if (!inApp) return () => {}
  const listener = App.addListener('appUrlOpen', ({ url }) => { const path = shortcutPath(url); if (path) open(path) })
  return () => { void listener.then(handle => handle.remove()) }
}
