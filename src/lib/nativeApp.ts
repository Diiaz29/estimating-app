import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core'
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera'
import { Printer } from '@capgo/capacitor-printer'

/** True inside the iPhone or Android app, false in any browser. The app opens
 * this same site, so everything it adds has to check this first. */
export const inApp = Capacitor.isNativePlatform()

/** Older installed apps may not have a feature the site knows about yet. */
const appHas = (plugin: string) => inApp && Capacitor.isPluginAvailable(plugin)

export const canTakePhoto = appHas('Camera')

export function setUpNativeApp() {
  if (!inApp) return
  document.documentElement.classList.add('native-app')
  // The app draws behind the status bar, so the page has to be told how much room to leave.
  // Only here: the browser and home screen versions are laid out without it.
  document.querySelector('meta[name=viewport]')?.setAttribute('content', 'width=device-width, initial-scale=1.0, viewport-fit=cover')
  matchStatusBar(localStorage.getItem('theme') === 'dark')
  // Web views ignore window.print(), which every Print button in the app calls.
  if (appHas('Printer')) window.print = () => { void Printer.printWebView({ name: document.title }).catch(console.error) }
}

/** Keeps the clock and battery readable: the app has its own dark mode, separate from the phone's. */
export function matchStatusBar(dark: boolean) {
  if (appHas('SystemBars')) void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(console.error)
}

/** Closing the camera is not a problem worth reporting; anything else is. */
export const cameraWasClosed = (error: unknown) => /cancel/i.test(error instanceof Error ? error.message : String(error))

export function photoFile(base64: string, format: string, now = new Date()) {
  const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0))
  const stamp = now.toISOString().slice(0, 19).replace(/[:T]/g, '-')
  const type = format === 'jpg' ? 'jpeg' : format
  return new File([bytes], `photo-${stamp}.${type === 'jpeg' ? 'jpg' : type}`, { type: `image/${type}` })
}

/** Opens the camera. Gives back null when the person closes it without a photo. */
export async function takePhoto(): Promise<File | null> {
  try {
    // The newer takePhoto returns a file address that a page loaded from the site
    // cannot read on iPhone, so the picture itself is asked for.
    const photo = await Camera.getPhoto({
      source: CameraSource.Camera, resultType: CameraResultType.Base64, quality: 85, width: 2000, height: 2000, correctOrientation: true,
    })
    return photo.base64String ? photoFile(photo.base64String, photo.format) : null
  } catch (error) {
    if (cameraWasClosed(error)) return null
    throw error
  }
}
