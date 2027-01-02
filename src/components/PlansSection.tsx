import UiIcon from './UiIcon'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import ConfirmDialog from './ConfirmDialog'
import FileRows from './FileRows'
import { deleteStoredFile, uploadStoredFiles } from '../lib/storedFiles'
import PlanDownloadButton from './PlanDownloadButton'

interface Plan {
  id: string
  bid_id: string
  file_path: string
  note: string | null
  uploaded_by: string | null
  created_at: string
}

export default function PlansSection({ bidId, kind = 'plan' }: { bidId: string; kind?: 'plan' | 'document' }) {
  const { canEdit, session } = useAuth()
  const navigate = useNavigate()
  const [plans, setPlans] = useState<Plan[]>([])
  const [uploading, setUploading] = useState(false)
  const [removing, setRemoving] = useState<Plan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const isDocs = kind === 'document'

  async function load() {
    const { data, error } = await supabase!
      .from('plans').select('*').eq('bid_id', bidId).eq('kind', kind).order('created_at', { ascending: false })
    if (error) return setError(`These files could not be loaded. Refresh to try again. (${error.message})`)
    setPlans((data ?? []) as Plan[])
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bidId])

  async function uploadFiles(files: File[]) {
    if (!canEdit || files.length === 0) return
    setUploading(true)
    setError(await uploadStoredFiles('plans', 'plans', bidId, files, { bid_id: bidId, kind, uploaded_by: session?.user.email ?? null }))
    setUploading(false)
    void load()
  }

  async function view(p: Plan) {
    if (isDocs) {
      // signed paperwork opens directly in a new tab, not the plan room
      const { data, error } = await supabase!.storage.from('plans').createSignedUrl(p.file_path, 3600)
      if (error) setError(`This file could not be opened. (${error.message})`)
      else if (data) window.open(data.signedUrl, '_blank')
      return
    }
    navigate(`/bids/${bidId}/plans/room?file=${p.id}`)
  }

  async function remove(p: Plan) {
    setRemoving(null)
    setError(null)
    try {
      await deleteStoredFile('plans', 'plans', p)
    } catch (e) {
      setError(`This file was not deleted. (${e instanceof Error ? e.message : String(e)})`)
    }
    void load()
  }

  return (
    <FileRows className={isDocs ? 'award-documents' : ''} title={isDocs ? 'Signed paperwork' : 'Plans and documents'} files={plans} canEdit={canEdit} uploading={uploading} error={error}
      empty={isDocs ? 'No signed proposal or contract yet.' : 'No plans yet.'} openTitle={isDocs ? 'Open the file' : 'Open in the plan room'}
      link={!isDocs && plans.length > 0 && <Link to={`/bids/${bidId}/plans/room`} className="index-primary">Open plan room <UiIcon name="right" /></Link>}
      extra={p => <PlanDownloadButton filePath={p.file_path} />}
      onUpload={files => void uploadFiles(files)} onOpen={p => void view(p)} onRemove={setRemoving}>
      {removing && (
        <ConfirmDialog
          title="Delete plan"
          message={`Delete ${removing.file_path.split('/').pop()?.replace(/^\d+_/, '')}? The file goes too.`}
          onConfirm={() => void remove(removing)}
          onCancel={() => setRemoving(null)}
        />
      )}

    </FileRows>
  )
}
