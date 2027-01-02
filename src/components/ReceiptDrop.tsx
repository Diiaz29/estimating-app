import '../receipt-drop.css'
import { canTakePhoto } from '../lib/nativeApp'
import TakePhotoButton from './TakePhotoButton'
import UiIcon from './UiIcon'

/** Where a receipt is dropped: a dashed box with its button in the middle, or with a title, a card like the others on a page. The page around it listens for the drop, so a near miss still counts. */
export default function ReceiptDrop({ title, over, busy, hint, multiple, onFiles, onError }: {
  title?: string; over: boolean; /** what it is doing right now */ busy: string | null; hint: string; multiple?: boolean
  onFiles: (files: File[]) => void; onError: (message: string) => void
}) {
  return <div className={`receipt-drop${title ? ' is-card' : ''}${over ? ' is-over' : ''}`}>
    {title && <><span className="receipt-drop-icon"><UiIcon name="receipt" /></span><div className="receipt-drop-words"><h2>{title}</h2><p>{hint}</p></div></>}
    <div className="receipt-drop-buttons"><TakePhotoButton onPhoto={file => onFiles([file])} onError={onError} disabled={!!busy} className="index-primary" />
      <label className={`${canTakePhoto ? 'index-secondary' : 'index-primary'}${busy ? ' is-busy' : ''}`}>{busy ?? 'Upload a file'}
        <input type="file" accept="image/*,application/pdf,.heic,.heif" multiple={multiple} className="file-upload-input" disabled={!!busy} onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) onFiles(files) }} /></label></div>
    {!title && <p>{hint}</p>}
  </div>
}
