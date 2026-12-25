import { Capacitor } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'
import { inApp } from './nativeApp'
import { supabase } from './supabase'
import type { Role } from './types'

export type AlertKind = 'bid_due' | 'bid_status' | 'follow_ups' | 'materials' | 'reviews' | 'receipts' | 'dates' | 'change_orders'
interface AlertChoice { kind: AlertKind; label: string; detail: string; roles?: Role[] }
const CHOICES: AlertChoice[] = [
  { kind: 'bid_due', label: 'Bids coming due', detail: '3 days before, and the morning it is due', roles: ['admin', 'estimator'] },
  { kind: 'bid_status', label: 'Bid status', detail: 'When a bid is sent, won, lost or moved', roles: ['admin', 'estimator', 'pm', 'office'] },
  { kind: 'follow_ups', label: 'Follow-ups', detail: 'The morning a sent bid is due for a follow-up', roles: ['admin', 'estimator', 'office'] },
  { kind: 'reviews', label: 'Approvals', detail: 'Bids to approve, and answers on yours', roles: ['admin', 'estimator'] },
  { kind: 'materials', label: 'New materials', detail: 'When someone asks for materials', roles: ['admin', 'estimator', 'pm'] },
  { kind: 'change_orders', label: 'Change orders', detail: 'When one is approved', roles: ['admin', 'estimator', 'pm'] },
  { kind: 'dates', label: 'Ship and install dates', detail: 'The day before, and when a date moves' },
  { kind: 'receipts', label: 'Missing receipts', detail: 'When a card charge needs your receipt' },
]
/** Only the alerts this person could get. The database decides who is sent what. */
export const alertChoices = (role: Role | null) => CHOICES.filter(choice => !choice.roles || (role !== null && choice.roles.includes(role)))

/** App versions from 2 on are set up to receive alerts. Asking an older Android one to
 * sign up for them would close it, so the version in its name is checked first. */
export const appVersion = (userAgent: string) => Number(/SpotOnBidApp\/(\d+)/.exec(userAgent)?.[1] ?? 0)
export const canAlert = inApp && Capacitor.isPluginAvailable('PushNotifications') && appVersion(navigator.userAgent) >= 2

const ASKED = 'phone-alerts-asked'
export const askedAboutAlerts = () => localStorage.getItem(ASKED) === 'yes'
export const markAskedAboutAlerts = () => localStorage.setItem(ASKED, 'yes')

export const alertPermission = async () => (await PushNotifications.checkPermissions()).receive
/** Shows the phone's own question. True when alerts are allowed. */
export async function allowAlerts(): Promise<boolean> {
  const { receive } = await PushNotifications.requestPermissions()
  if (receive === 'granted') await PushNotifications.register()
  return receive === 'granted'
}

/** An alert may only open a page of this app. */
export const alertPath = (data: unknown): string | null => {
  const path = (data as { path?: unknown } | null)?.path
  return typeof path === 'string' && /^\/(?![/\\])/.test(path) ? path : null
}

let token: string | null = null
/** Keeps this phone signed up and opens the right page when an alert is tapped. */
export function startAlerts(open: (path: string) => void): () => void {
  const listeners = [
    PushNotifications.addListener('registration', ({ value }) => {
      token = value
      void supabase!.rpc('register_push_device', { p_token: value, p_platform: Capacitor.getPlatform() }).then(({ error }) => { if (error) console.error(error) })
    }),
    PushNotifications.addListener('registrationError', ({ error }) => console.error('Phone alerts:', error)),
    PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
      const path = alertPath(notification.data)
      if (path) open(path)
    }),
  ]
  void (async () => {
    if (Capacitor.getPlatform() === 'android') await PushNotifications.createChannel({ id: 'alerts', name: 'Bids and jobs', importance: 4 })
    // Phones change their address now and then, so it is sent again on every start.
    if (await alertPermission() === 'granted') await PushNotifications.register()
  })().catch(console.error)
  return () => { for (const listener of listeners) void listener.then(handle => handle.remove()) }
}

/** Before signing out, so the next person on this phone doesn't get these alerts. */
export async function stopAlerts() {
  if (!token) return
  const { error } = await supabase!.rpc('remove_push_device', { p_token: token })
  if (error) console.error(error)
  token = null
}

export async function loadMutedAlerts(): Promise<Set<AlertKind>> {
  const { data, error } = await supabase!.from('alert_mutes').select('kind')
  if (error) throw error
  return new Set((data as { kind: AlertKind }[]).map(row => row.kind))
}
export async function setAlertMuted(userId: string, kind: AlertKind, muted: boolean) {
  const table = supabase!.from('alert_mutes')
  const { error } = muted ? await table.upsert({ user_id: userId, kind }, { ignoreDuplicates: true }) : await table.delete().eq('user_id', userId).eq('kind', kind)
  if (error) throw error
}
