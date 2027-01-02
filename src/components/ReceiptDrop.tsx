import '../receipt-drop.css'
import { canTakePhoto } from '../lib/nativeApp'
import TakePhotoButton from './TakePhotoButton'

/** The dashed box for a receipt, with its button in the middle. The page around it listens for the drop, so a near miss still counts. */
export default function ReceiptDrop({ over, busy, hint, multiple, onFiles, onError }: {
  over: boolean; /** what it is doing right now */ busy: string | null; hint: string; multiple?: boolean
  onFiles: (files: File[]) => void; onError: (message: string) => void
}) {
  return <div className={`receipt-drop${over ? ' is-over' : ''}`}>
    <div><TakePhotoButton onPhoto={file => onFiles([file])} onError={onError} disabled={!!busy} className="index-primary" />
      <label className={`${canTakePhoto ? 'index-secondary' : 'index-primary'}${busy ? ' is-busy' : ''}`}>{busy ?? 'Upload a file'}
        <input type="file" accept="image/*,application/pdf,.heic,.heif" multiple={multiple} className="file-upload-input" disabled={!!busy} onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) onFiles(files) }} /></label></div>
    <p>{hint}</p>
  </div>
}
