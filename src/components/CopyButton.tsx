import { useEffect, useState } from 'react'
import UiIcon from './UiIcon'
import '../text-effects.css'

/** Copies some text and says so on the button itself for a moment. It keeps its width, so nothing beside it moves. */
export default function CopyButton({ text, label, className = 'index-secondary', done, failed, onFail, disabled }: {
  text: string; label: string; className?: string
  /** what happened, in words, for screen readers and under the button when it fails */
  done: string; failed: string
  onFail?: () => void; disabled?: boolean
}) {
  const [state, setState] = useState<'ready' | 'copied' | 'failed'>('ready')
  useEffect(() => { setState('ready') }, [text])
  useEffect(() => {
    if (state === 'ready') return
    const timer = window.setTimeout(() => setState('ready'), state === 'copied' ? 2000 : 6000)
    return () => window.clearTimeout(timer)
  }, [state])
  async function copy() {
    try { await navigator.clipboard.writeText(text); setState('copied') }
    catch { setState('failed'); onFail?.() }
  }
  return <>
    <button type="button" className={`${className} copy-button ${state === 'copied' ? 'is-copied' : ''}`} disabled={disabled} onClick={() => void copy()}>
      <span>{label}</span><span aria-hidden="true"><UiIcon name="check" /> Copied</span>
    </button>
    <span role="status" className={state === 'failed' ? 'copy-failed' : 'sr-only'}>{state === 'copied' ? done : state === 'failed' ? failed : ''}</span>
  </>
}
