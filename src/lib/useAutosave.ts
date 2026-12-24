import { useEffect, useState, useSyncExternalStore } from 'react'
import { Autosave, findAutosave, openAutosave, type AutosaveOptions } from './autosave'

/** Autosave for one record. `key` names the record, such as `bid:<id>`. */
export function useAutosave(key: string, options: AutosaveOptions) {
  const [held, setHeld] = useState(() => ({ key, saver: findAutosave(key) ?? new Autosave(options) }))
  let current = held
  if (held.key !== key) {
    current = { key, saver: findAutosave(key) ?? new Autosave(options) }
    setHeld(current)
  }
  const { saver } = current
  const state = useSyncExternalStore(saver.subscribe, saver.getSnapshot)
  // Callbacks close over the latest render.
  useEffect(() => { saver.options = options })
  useEffect(() => openAutosave(key, saver), [key, saver])
  return { saver, ...state }
}
