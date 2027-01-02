import { useEffect, useRef, useState } from 'react'
import { addedHere } from '../lib/useChargeJobs'
import type { FiledReceipt } from '../lib/chargeJobs'
import { errorMessage } from '../lib/loadResults'
import { canTakePhoto } from '../lib/nativeApp'
import { isReceiptFile } from '../lib/receiptFile'
import { parseDay } from '../lib/schedule'
import { supabase } from '../lib/supabase'
import ConfirmDialog from './ConfirmDialog'
import TakePhotoButton from './TakePhotoButton'

const hasFiles = (e: DragEvent) => Boolean(e.dataTransfer?.types.includes('Files'))

/** A purchase's receipt: drop it anywhere on the page, or press the button in the middle. */
export default function PurchaseReceipt({ mine, likely, onAdd, onUse, onDrop }: {
  /** the one on this purchase */ mine?: FiledReceipt
  /** one already in Receipts that looks like it */ likely?: FiledReceipt
  onAdd: (file: File) => Promise<void>; onUse: (receipt: FiledReceipt) => Promise<void>; onDrop: (receipt: FiledReceipt) => Promise<void>
}) {
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  async function run(doing: string, work: () => Promise<void>, failed: string) {
    setError(null); setBusy(doing)
    try { await work() } catch (e) { setError(`${failed} ${errorMessage(e)}`) } finally { setBusy(null) }
  }
  function add(files: File[]) {
    if (busy) return
    if (mine) return setError('This purchase already has a receipt. Remove it first to add another.')
    const file = files.find(isReceiptFile)
    if (!file) return setError('Use a photo or a PDF.')
    void run('Uploading…', () => onAdd(file), 'The receipt was not added.')
  }
  const latest = useRef(add)
  latest.current = add
  // A file dropped a little outside the box would otherwise open in place of the page.
  useEffect(() => {
    const move = (e: DragEvent) => { if (hasFiles(e)) { e.preventDefault(); setOver(true) } }
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false) }
    const drop = (e: DragEvent) => { if (hasFiles(e)) { e.preventDefault(); setOver(false); latest.current([...e.dataTransfer!.files]) } }
    document.addEventListener('dragover', move); document.addEventListener('dragleave', leave); document.addEventListener('drop', drop)
    return () => { document.removeEventListener('dragover', move); document.removeEventListener('dragleave', leave); document.removeEventListener('drop', drop) }
  }, [])
  async function view(r: FiledReceipt) {
    const { data, error } = await supabase!.storage.from('receipts').createSignedUrl(r.file_path, 300)
    if (error) setError(`The receipt could not be opened. ${errorMessage(error)}`)
    else window.open(data.signedUrl, '_blank')
  }
  const remove = (r: FiledReceipt) => { setRemoving(false); void run('Removing…', () => onDrop(r), 'The receipt was not removed.') }
  const name = (r: FiledReceipt) => r.file_path.split('/').pop()!.replace(/^[\d.]+_/, '')
  const see = (r: FiledReceipt) => <button type="button" className="index-secondary" onClick={() => void view(r)}>View</button>

  return <section className="purchase-receipt" aria-label="Receipt">
    <h3>Receipt</h3>
    {mine ? <div className="purchase-file"><p>{busy ?? name(mine)}</p><div>{see(mine)}
      <button type="button" className="index-secondary" disabled={!!busy} onClick={() => addedHere(mine) ? setRemoving(true) : remove(mine)}>Remove</button></div></div>
      : <>
        <div className={`purchase-drop${over ? ' is-over' : ''}`}>
          <div><TakePhotoButton onPhoto={file => add([file])} onError={setError} disabled={!!busy} className="index-primary" />
            <label className={`${canTakePhoto ? 'index-secondary' : 'index-primary'}${busy ? ' is-busy' : ''}`}>{busy ?? 'Upload a file'}
              <input type="file" accept="image/*,application/pdf,.heic,.heif" className="file-upload-input" disabled={!!busy} onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) add(files) }} /></label></div>
          <p className="purchase-drop-hint">{over ? 'Drop to add the receipt' : 'or drop a photo or PDF here'}</p>
        </div>
        {likely && <div className="purchase-file"><p>Is it this one from {parseDay(likely.receipt_date!).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, already in Receipts?</p><div>{see(likely)}
          <button type="button" className="index-secondary" disabled={!!busy} onClick={() => void run('Adding…', () => onUse(likely), 'The receipt was not added.')}>Use it</button></div></div>}
      </>}
    {error && <p className="purchase-error" role="alert">{error}</p>}
    {removing && mine && <ConfirmDialog title="Delete receipt" message="Delete this receipt and its file? It goes from Receipts and from the job’s costs too." onConfirm={() => remove(mine)} onCancel={() => setRemoving(false)} />}
  </section>
}
