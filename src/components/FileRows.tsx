import { useState, type ReactNode } from 'react'
import { fmtDueDate } from '../lib/format'
import { usePhone } from '../lib/phone'
import Panel from './Panel'

interface StoredFile { id: string; file_path: string; uploaded_by: string | null; created_at: string }

/** A card of uploaded files. Files can be dropped anywhere on it. */
export default function FileRows<T extends StoredFile>({ title, files, canEdit, uploading, error, empty, openTitle = 'Open the file', className = '', link, extra, onUpload, onOpen, onRemove, children }: {
  title: string
  files: T[]
  canEdit: boolean
  uploading: boolean
  error: string | null
  empty: string
  openTitle?: string
  className?: string
  /** a button beside Upload */
  link?: ReactNode
  /** something more for each file, such as a download button */
  extra?: (file: T) => ReactNode
  onUpload: (files: File[]) => void
  onOpen: (file: T) => void
  onRemove: (file: T) => void
  children?: ReactNode
}) {
  const phone = usePhone()
  const [dragging, setDragging] = useState(false)
  return <div className={className}
    onDragOver={event => { if (canEdit) { event.preventDefault(); setDragging(true) } }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false) }}
    onDrop={event => { if (canEdit) { event.preventDefault(); setDragging(false); onUpload([...event.dataTransfer.files]) } }}>
    <Panel title={title} note={files.length || undefined} className={dragging ? 'is-dropping' : ''} action={<div className="panel-buttons">
      {link}
      {canEdit && <label className={`index-${files.length ? 'secondary' : 'primary'} file-button`} aria-disabled={uploading}>{uploading ? 'Uploading…' : 'Upload'}
        <input type="file" multiple className="file-upload-input" disabled={uploading} onChange={event => {
          if (event.target.files?.length) onUpload([...event.target.files])
          event.target.value = ''
        }} /></label>}
    </div>}>
      {error && <p role="alert" className="detail-field-error">{error}</p>}
      {files.length === 0 ? <p className="panel-text">{empty}{canEdit && !phone && ' You can drop files anywhere on this card.'}</p> : <div className="panel-rows">
        {files.map(file => {
          const name = file.file_path.split('/').pop()?.replace(/^\d+_/, '')
          return <div key={file.id} className="panel-row">
            <div className="is-main"><button type="button" className="records-quiet file-name" title={openTitle} onClick={() => onOpen(file)}>{name}</button>
              <small>{fmtDueDate(file.created_at).split(' · ')[0]}{file.uploaded_by && `, ${file.uploaded_by.split('@')[0]}`}</small></div>
            {extra?.(file)}
            {canEdit && <button type="button" className="panel-remove" title="Delete" aria-label={`Delete ${name}`} onClick={() => onRemove(file)}>×</button>}
          </div>
        })}
      </div>}
    </Panel>
    {children}
  </div>
}
