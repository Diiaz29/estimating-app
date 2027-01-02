import { useState, useSyncExternalStore } from 'react'
import { answerQuestion, questionIsOpen, readingChoice, saveReadingChoice, watchQuestion } from '../lib/aiReading'
import { inApp } from '../lib/nativeApp'
import Modal from './Modal'

/** Asked the first time someone adds a receipt or plans in the phone app, before anything is sent. */
export function ReadingQuestion() {
  const open = useSyncExternalStore(watchQuestion, questionIsOpen)
  if (!open) return null
  return <Modal title="Let AI read your receipts and plans?" onClose={() => answerQuestion('closed')} className="confirm-modal"
    description="SpotOn Bid can fill in the details for you. To do that, it sends the file to Anthropic, an outside AI company, including any names, addresses or card digits on it. If you say no, you fill them in yourself.">
    <p className="reading-policy"><a href="/privacy.html" target="_blank" rel="noopener">Privacy policy</a></p>
    <div className="app-modal-actions">
      <button type="button" onClick={() => answerQuestion('off')} className="index-secondary">Don’t allow</button>
      <button autoFocus data-modal-autofocus type="button" onClick={() => answerQuestion('on')} className="index-primary">Allow</button>
    </div>
  </Modal>
}

/** The switch on My profile. Shows nothing in a browser. */
export function ReadingSetting({ userId }: { userId: string }) {
  const [on, setOn] = useState(() => readingChoice(userId) === 'on')
  if (!inApp) return null
  return <section className="app-setting">
    <label>
      <span><strong>Let AI read receipts and plans</strong><small>Sends the files you add to Anthropic, an outside AI company, to fill in the details.</small></span>
      <input type="checkbox" role="switch" checked={on} onChange={event => { setOn(event.target.checked); saveReadingChoice(userId, event.target.checked ? 'on' : 'off') }} />
    </label>
  </section>
}
