import type { LoggedHours } from './actualsHours'

// The initial page load supplies the first totals. Only refresh the time ledger here.
export function watchLoggedHours(
  load: () => Promise<LoggedHours>,
  onHours: (hours: LoggedHours) => void,
  onError: (error: unknown) => void,
) {
  let stopped = false
  let pending = false
  async function refresh() {
    if (stopped || pending || document.hidden) return
    pending = true
    try {
      const hours = await load()
      if (!stopped) onHours(hours)
    } catch (error) {
      if (!stopped) onError(error)
    } finally {
      pending = false
    }
  }

  const timer = setInterval(refresh, 30_000)
  window.addEventListener('focus', refresh)
  window.addEventListener('online', refresh)
  document.addEventListener('visibilitychange', refresh)
  return () => {
    stopped = true
    clearInterval(timer)
    window.removeEventListener('focus', refresh)
    window.removeEventListener('online', refresh)
    document.removeEventListener('visibilitychange', refresh)
  }
}
