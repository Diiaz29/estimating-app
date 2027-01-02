import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import ConfirmDialog from './ConfirmDialog'
import FileRows from './FileRows'
import { deleteStoredFile, uploadStoredFiles } from '../lib/storedFiles'

interface CustomerDoc {
  id: string
  customer_id: string
  file_path: string
  uploaded_by: string | null
  created_at: string
}

/** Company-wide paperwork for one contractor — tax exemption certificates,
 *  insurance COIs, master agreements. Lives here, not on any one job. */
export default function CustomerDocs({ customerId }: { customerId: string }) {
  const { canManageBids: canEdit, session } = useAuth()
  const [docs, setDocs] = useState<CustomerDoc[]>([])
  const [uploading, setUploading] = useState(false)
  const [removing, setRemoving] = useState<CustomerDoc | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    const { data, error } = await supabase!
      .from('customer_documents').select('*').eq('customer_id', customerId).order('created_at', { ascending: false })
    if (error) return setError(`These files could not be loaded. Refresh to try again. (${error.message})`)
    setDocs((data ?? []) as CustomerDoc[])
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId])

  async function uploadFiles(files: File[]) {
    if (!canEdit || files.length === 0) return
    setUploading(true)
    setError(await uploadStoredFiles('customer-docs', 'customer_documents', customerId, files, { customer_id: customerId, uploaded_by: session?.user.email ?? null }))
    setUploading(false)
    void load()
  }

  async function view(d: CustomerDoc) {
    const { data, error } = await supabase!.storage.from('customer-docs').createSignedUrl(d.file_path, 3600)
    if (error) setError(error.message)
    else if (data) window.open(data.signedUrl, '_blank')
  }

  async function remove(d: CustomerDoc) {
    setRemoving(null)
    setError(null)
    try {
      await deleteStoredFile('customer-docs', 'customer_documents', d)
    } catch (e) {
      setError(`This file was not deleted. (${e instanceof Error ? e.message : String(e)})`)
    }
    void load()
  }

  return (
    <FileRows title="Company documents" files={docs} canEdit={canEdit} uploading={uploading} error={error} empty="Keep their tax exemption form, insurance and agreements here."
      onUpload={files => void uploadFiles(files)} onOpen={d => void view(d)} onRemove={setRemoving}>
      {removing && (
        <ConfirmDialog
          title="Delete document"
          message={`Delete ${removing.file_path.split('/').pop()?.replace(/^\d+_/, '')}? The file goes too.`}
          onConfirm={() => void remove(removing)}
          onCancel={() => setRemoving(null)}
        />
      )}
    </FileRows>
  )
}
