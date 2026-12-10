import { supabase } from './supabase'

export interface RestoreBackup {
  id: string
  source_label: string
  created_at: string
}

export const restoreMessage = 'The current working estimate will be saved as a backup first. The selected version’s base rooms and line items will replace the working estimate. Existing change orders and locked client revisions stay intact. Shared job settings are kept if change orders exist. Older revisions may not contain every room-specific finish or hardware selection. Prices recalculate using current libraries, and the estimate may need internal re-review.'

export function isRestorableSnapshot(snapshot: unknown, bidId: string): boolean {
  if (!snapshot || typeof snapshot !== 'object') return false
  const s = snapshot as { bid?: { id?: string }; areas?: unknown; lines?: unknown }
  return s.bid?.id === bidId && Array.isArray(s.areas) && Array.isArray(s.lines)
}

export async function restoreEstimateVersion(bidId: string, sourceId: string, kind: 'revision' | 'backup'): Promise<string> {
  const { data, error } = await supabase!.rpc('restore_estimate_version', {
    p_bid_id: bidId, p_source_id: sourceId, p_source_kind: kind,
  })
  if (error) throw new Error(['PGRST202', '42883'].includes(error.code)
    ? 'Revision restoration is not enabled on this database yet.' : error.message)
  return `Restored ${data.source_label}: ${data.restored_rooms} rooms, ${data.restored_lines} line items. Your previous working estimate is saved under Revisions → Working backups.${data.scope_only ? ' Shared job settings were kept to protect change orders.' : ''}${data.legacy_room_picks ? ' Older room selections may need checking.' : ''}`
}

export async function loadRestoreBackups(bidId: string): Promise<RestoreBackup[]> {
  const { data, error } = await supabase!.from('estimate_restore_backups')
    .select('id, source_label, created_at').eq('bid_id', bidId).order('created_at', { ascending: false })
  if (error && !['PGRST205', '42P01'].includes(error.code)) throw new Error(error.message)
  return (data ?? []) as RestoreBackup[]
}
