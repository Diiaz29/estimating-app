import { supabase } from './supabase'
import type { BidAward } from './awardedContract'

export async function loadBidAward(bidId: string): Promise<BidAward | null> {
  const { data, error } = await supabase!.from('bid_awards').select('*').eq('bid_id', bidId).maybeSingle()
  // Preview code can be deployed before its schema. Never substitute live pricing.
  if (error && ['PGRST205','42P01'].includes(error.code)) return null
  if (error) throw new Error(error.message)
  return data as BidAward | null
}
