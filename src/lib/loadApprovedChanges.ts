import { supabase } from './supabase'
import type { ChangeOrder } from './types'

export async function loadApprovedChanges(bidId: string): Promise<Pick<ChangeOrder, 'id' | 'status' | 'amount'>[]> {
  const changes: Pick<ChangeOrder, 'id' | 'status' | 'amount'>[] = []
  for (let start = 0; ; start += 500) {
    const response = await supabase!.from('change_orders').select('id, status, amount').eq('bid_id', bidId).eq('status','approved').order('id').range(start,start+499)
    if (response.error) throw new Error(response.error.message)
    const page = (response.data ?? []) as typeof changes
    changes.push(...page)
    if (page.length < 500) return changes
  }
}
