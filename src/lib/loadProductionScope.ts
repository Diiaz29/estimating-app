import { priceFree } from './priceFree'
import { supabase } from './supabase'
import type { ChangeOrder } from './types'
import type { AwardedScope } from './productionScope'

/** This projection is readable by production roles and contains no money. */
export async function loadProductionScope(bidId: string, awarded: boolean) {
  const [scopeRes, changeRes] = await Promise.all([
    awarded ? supabase!.from('bid_production_scope').select('accepted_option_ids, excluded_option_ids, unresolved_options').eq('bid_id',bidId).maybeSingle() : Promise.resolve({data:null,error:null}),
    supabase!.from(priceFree('change_orders')).select('id,status').eq('bid_id',bidId),
  ])
  if (scopeRes.error) {
    if ('code' in scopeRes.error && ['PGRST205','42P01'].includes(String(scopeRes.error.code))) throw new Error('The awarded production scope database update has not been released yet.')
    throw new Error(scopeRes.error.message)
  }
  if (changeRes.error) throw new Error(changeRes.error.message)
  return { award: scopeRes.data as AwardedScope | null, changes: (changeRes.data ?? []) as Pick<ChangeOrder,'id'|'status'>[] }
}
