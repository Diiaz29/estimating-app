/** Saves edits by itself: keeps typed values, sends only what changed, and never loses an edit when a write fails. */
export type Draft = Record<string, unknown>
export type AutosaveStatus = 'idle' | 'waiting' | 'saving' | 'saved' | 'invalid' | 'failed'

export interface AutosaveState {
  status: AutosaveStatus
  error: string | null
  /** Why a typed value is not being saved, by field. */
  invalid: Record<string, string>
}

export interface AutosaveOptions {
  /** What this saves, shown if it fails: "Project details". */
  label: string
  /** Must be safe to repeat: it receives only the changed fields. */
  write: (fields: Draft) => Promise<void>
  /** Return a message for a value that must not be saved yet. */
  check?: (field: string, value: unknown) => string | null
  /** Wait this long after the last keystroke. null waits until the person leaves the field. */
  delay: number | null
  /** Put the last saved values back on screen. */
  onDiscard?: () => void
}

const IDLE: AutosaveState = { status: 'idle', error: null, invalid: {} }

export class Autosave {
  private pending: Draft = {}
  private state: AutosaveState = IDLE
  private listeners = new Set<() => void>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private running: Promise<boolean> | null = null
  options: AutosaveOptions
  constructor(options: AutosaveOptions) { this.options = options }

  getSnapshot = () => this.state
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  /** Edits that the server has not confirmed. */
  drafts = () => this.pending
  hasDrafts = () => Object.keys(this.pending).length > 0

  private publish(status: AutosaveStatus, error: string | null = null, invalid = this.invalid()) {
    this.state = { status, error, invalid }
    this.listeners.forEach(listener => listener())
  }
  private invalid() {
    const found: Record<string, string> = {}
    for (const [field, value] of Object.entries(this.pending)) {
      const message = this.options.check?.(field, value)
      if (message) found[field] = message
    }
    return found
  }

  edit(fields: Draft) {
    this.pending = { ...this.pending, ...fields }
    // While typing, clear a message that no longer applies but don't raise a new one yet.
    const shown = this.state.invalid
    const invalid = Object.fromEntries(Object.entries(this.invalid()).filter(([field]) => field in shown))
    this.publish(this.running ? 'saving' : 'waiting', null, invalid)
    clearTimeout(this.timer)
    if (this.options.delay !== null) this.timer = setTimeout(() => void this.flush(), this.options.delay)
  }

  /** Save now. Resolves true once nothing is left to save. */
  flush = (): Promise<boolean> => {
    clearTimeout(this.timer)
    this.running ??= this.drain().finally(() => { this.running = null })
    return this.running
  }

  /** For leaving a field. After a failure it waits for "Try again" or a new edit, so the choice stays on screen. */
  leave = () => { if (this.state.status !== 'failed') void this.flush() }

  private async drain(): Promise<boolean> {
    for (;;) {
      const invalid = this.invalid()
      const sent = Object.fromEntries(Object.entries(this.pending).filter(([field]) => !invalid[field]))
      if (!Object.keys(sent).length) {
        if (this.hasDrafts()) this.publish('invalid')
        else if (this.state.status !== 'idle') this.publish('saved')
        return !this.hasDrafts()
      }
      this.publish('saving')
      try { await this.options.write(sent) }
      catch (error) {
        if (!this.hasDrafts()) return true // discarded while saving
        this.publish('failed', error instanceof Error ? error.message : 'The server did not confirm this change.')
        return false
      }
      // Keep anything typed again while this write was on its way.
      this.pending = Object.fromEntries(Object.entries(this.pending).filter(([field, value]) => !(field in sent) || !Object.is(sent[field], value)))
    }
  }

  discard = () => {
    clearTimeout(this.timer)
    this.pending = {}
    this.publish('idle')
    this.options.onDiscard?.()
  }
}

// Every autosave in use, so one indicator can speak for all of them and edits outlive the page they were typed on.
const active = new Map<string, { saver: Autosave; users: number; stop: () => void }>()
const listeners = new Set<() => void>()
let summary: { status: AutosaveStatus; failed: Autosave[] } = { status: 'idle', failed: [] }
const URGENCY: AutosaveStatus[] = ['failed', 'invalid', 'saving', 'waiting', 'saved', 'idle']

function summarize() {
  const savers = [...active.values()].map(entry => entry.saver)
  const statuses = savers.map(saver => saver.getSnapshot().status)
  summary = {
    status: URGENCY.find(status => statuses.includes(status)) ?? (summary.status === 'idle' ? 'idle' : 'saved'),
    failed: savers.filter(saver => saver.getSnapshot().status === 'failed'),
  }
  listeners.forEach(listener => listener())
}

export const autosaveSummary = () => summary
export function subscribeAutosaves(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The saver already holding unsaved edits for this record, if someone left before they saved. */
export const findAutosave = (key: string) => active.get(key)?.saver

export function openAutosave(key: string, saver: Autosave) {
  const entry = active.get(key) ?? { saver, users: 0, stop: saver.subscribe(summarize) }
  entry.users += 1
  active.set(key, entry)
  return () => {
    entry.users -= 1
    void entry.saver.flush().finally(() => close(key))
  }
}

function close(key: string) {
  const entry = active.get(key)
  if (!entry || entry.users > 0) return
  if (entry.saver.getSnapshot().status === 'failed') {
    // Kept so the edit can still be retried from another page.
    const stop = entry.saver.subscribe(() => {
      const { status } = entry.saver.getSnapshot()
      if (status === 'saved' || status === 'idle') { stop(); close(key) }
    })
    return
  }
  entry.stop()
  active.delete(key)
  summarize()
}

export const saveEverything = () => Promise.all([...active.values()].map(entry => entry.saver.flush()))
/** Wait for edits made on the previous page, so the next one never reads old values. */
export const savesSettled = async () => { await saveEverything() }
export const hasUnsavedEdits = () => [...active.values()].some(entry => entry.saver.hasDrafts())
