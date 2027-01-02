import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { readLock } from '../lib/appLock'
import { watchShortcuts } from '../lib/appShortcuts'
import { useAuth } from '../lib/auth'
import { inApp } from '../lib/nativeApp'
import { canSaveJobs, saveJobs, saveJobsLock } from '../lib/savedJobs'
import { addToReceipts, removeSharedFile, waitingFiles, type SharedFile } from '../lib/sharedFiles'
import { useOnReturn } from '../lib/useOnReturn'
import { ReadingQuestion } from './AiReading'
import Modal from './Modal'

const SAVE_EVERY_MS = 10 * 60_000

/** The phone app's own extras: shortcuts on its icon, files shared into it, and jobs kept for when there is no signal. */
export default function PhoneApp() {
  return inApp ? <Extras /> : null
}

function Extras() {
  const navigate = useNavigate()
  const { session, realRole } = useAuth()
  const userId = session?.user.id
  useEffect(() => watchShortcuts(path => void navigate(path)), [navigate])

  const savedAt = useRef(0)
  const save = useCallback(() => {
    if (!canSaveJobs || !userId || !realRole || !navigator.onLine || Date.now() - savedAt.current < SAVE_EVERY_MS) return
    savedAt.current = Date.now()
    // The last copy stays when this fails, and coming back to the app tries again.
    void Promise.all([saveJobsLock(readLock(userId) === 'on'), saveJobs(realRole === 'shop')]).catch(error => { savedAt.current = 0; console.error(error) })
  }, [userId, realRole])
  useEffect(save, [save])
  useOnReturn(save)

  return <><NoSignal /><ReadingQuestion />{realRole && <SharedFiles canAdd={realRole !== 'shop'} />}</>
}

const watchSignal = (tell: () => void) => {
  addEventListener('online', tell); addEventListener('offline', tell)
  return () => { removeEventListener('online', tell); removeEventListener('offline', tell) }
}
function NoSignal() {
  const online = useSyncExternalStore(watchSignal, () => navigator.onLine)
  if (online || !canSaveJobs) return null
  // With no signal, opening the site again lands on the page inside the app that has the saved jobs.
  return <p className="no-signal print:hidden" role="status"><span>No signal. New changes won’t save.</span><button type="button" className="index-secondary" onClick={() => location.assign('/')}>See saved jobs</button></p>
}

function SharedFiles({ canAdd }: { canAdd: boolean }) {
  const navigate = useNavigate()
  const [files, setFiles] = useState<SharedFile[]>([])
  const look = useCallback(() => { void waitingFiles().then(setFiles, console.error) }, [])
  useEffect(look, [look])
  useOnReturn(look)
  if (!files.length) return null
  const one = files.length === 1
  const remove = () => { setFiles([]); void Promise.all(files.map(removeSharedFile)).catch(console.error) }
  if (!canAdd) return <Modal title="This login can’t add receipts" description="Ask someone in the office to add what you shared." onClose={remove} className="confirm-modal">
    <div className="app-modal-actions"><button autoFocus data-modal-autofocus type="button" onClick={remove} className="index-primary">OK</button></div>
  </Modal>
  return <Modal title={one ? 'Add what you shared to Receipts?' : `Add the ${files.length} files you shared to Receipts?`} description="You can check the details before it is saved." onClose={() => setFiles([])} className="confirm-modal">
    <div className="app-modal-actions">
      <button type="button" onClick={remove} className="index-secondary">Don’t add</button>
      <button autoFocus data-modal-autofocus type="button" onClick={() => { addToReceipts(files); setFiles([]); void navigate('/receipts') }} className="index-primary">Add to Receipts</button>
    </div>
  </Modal>
}
