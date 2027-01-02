import { supabase } from './supabase'
import { nextJobNumber } from './format'
import { baseAdderSelection } from './pricing'
import { cents } from './awardedContract'
import { checkedWrite } from './saveQueue'
import type { Bid } from './types'

/** Approving a change order folds its adjustment into the bid's own. The copy leaves change orders behind, so take those back out. */
export function adjustmentWithoutChangeOrders(adjustment: number, approved: { price_adjustment: number | null }[]): number {
  return cents(approved.reduce((sum, co) => sum - Number(co.price_adjustment ?? 0), adjustment))
}

async function rowsOf<T>(request: PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const { data, error } = await request
  if (error) throw new Error(error.message)
  return data ?? []
}

/**
 * Deep-copies a bid into a fresh Received bid: header fields, GC links, finish
 * slots, job hardware/material swaps, every area (incl. per-room swaps and
 * notes) and its line items. Revisions, plans, receipts, time, and change
 * orders are NOT copied — those belong to the original job's history.
 * Only an admin may set a job's own shop rate, so `copyShopRate` is theirs.
 * Returns the new bid's id.
 */
export async function duplicateBid(source: Bid, copyShopRate: boolean): Promise<string> {
  const sb = supabase!

  // Read everything first, so a failed read can't leave half a copy behind.
  const [numbers, approved, gcs, finishes, swaps, areas] = await Promise.all([
    rowsOf(sb.from('bids').select('job_number')),
    rowsOf(sb.from('change_orders').select('price_adjustment').eq('bid_id', source.id).eq('status', 'approved')),
    // won_through resets — nothing is won on a fresh bid
    rowsOf(sb.from('bid_customers').select('customer_id').eq('bid_id', source.id)),
    rowsOf(sb.from('bid_finishes').select('slot, finish_id').eq('bid_id', source.id)),
    rowsOf(sb.from('bid_material_overrides').select('from_material_id, to_material_id').eq('bid_id', source.id)),
    // change-order areas are skipped: those are history
    rowsOf(sb.from('areas').select('*').eq('bid_id', source.id).is('change_order_id', null).order('sort_order')),
  ])
  const areaIds = areas.map((a) => a.id)
  const [lines, roomSwaps, roomFinishes] = await Promise.all([
    rowsOf(sb.from('line_items').select('*').in('area_id', areaIds).order('sort_order')),
    rowsOf(sb.from('area_material_overrides').select('area_id, from_material_id, to_material_id').in('area_id', areaIds)),
    rowsOf(sb.from('area_finish_overrides').select('area_id, slot, finish_id').in('area_id', areaIds)),
  ])

  const job_number = nextJobNumber(numbers.map((r) => r.job_number))
  const { data: newBid, error } = await sb
    .from('bids')
    .insert({
      job_number,
      name: `${source.name} (copy)`,
      status: 'received',
      due_at: null,
      address: source.address,
      distance_miles: source.distance_miles,
      labor_heads: source.labor_heads,
      install_heads: source.install_heads,
      tax_exempt: source.tax_exempt,
      bid_value: source.bid_value,
      drawings_date: source.drawings_date,
      adders: baseAdderSelection(source.adders),
      inclusions: source.inclusions,
      exclusions: source.exclusions,
      notes: source.notes,
      price_adjustment: adjustmentWithoutChangeOrders(Number(source.price_adjustment ?? 0), approved),
      hidden_adjustment: source.hidden_adjustment ?? 0,
      adjustment_note: source.adjustment_note,
      adjustment_visible: source.adjustment_visible ?? true,
      ...(copyShopRate && source.shop_rate_override != null && { shop_rate_override: source.shop_rate_override }),
    })
    .select('id')
    .single()
  if (error) throw new Error(error.message)
  const newId = newBid.id as string

  try {
    if (gcs.length) await checkedWrite(sb.from('bid_customers').insert(gcs.map((g) => ({ ...g, bid_id: newId }))))
    if (finishes.length) await checkedWrite(sb.from('bid_finishes').insert(finishes.map((f) => ({ ...f, bid_id: newId }))))
    if (swaps.length) await checkedWrite(sb.from('bid_material_overrides').insert(swaps.map((s) => ({ ...s, bid_id: newId }))))

    for (const a of areas) {
      const { data: newArea, error: areaError } = await sb
        .from('areas')
        .insert({
          bid_id: newId,
          name: a.name,
          sheet_ref: a.sheet_ref,
          multiplier: a.multiplier,
          is_alternate: a.is_alternate,
          inclusions: a.inclusions,
          exclusions: a.exclusions,
          sort_order: a.sort_order,
        })
        .select('id')
        .single()
      if (areaError) throw new Error(areaError.message)
      const area_id = newArea.id as string
      const inRoom = <T extends { area_id: string }>(rows: T[]) => rows.filter((r) => r.area_id === a.id)

      const roomLines = inRoom(lines).map(({ id: _id, created_at: _c, ...rest }) => ({ ...rest, area_id }))
      if (roomLines.length) await checkedWrite(sb.from('line_items').insert(roomLines))
      const areaSwaps = inRoom(roomSwaps).map((s) => ({ ...s, area_id }))
      if (areaSwaps.length) await checkedWrite(sb.from('area_material_overrides').insert(areaSwaps))
      const areaFinishes = inRoom(roomFinishes).map((f) => ({ ...f, area_id }))
      if (areaFinishes.length) await checkedWrite(sb.from('area_finish_overrides').insert(areaFinishes))
    }
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e)
    // Only admins can delete a bid. Anyone else is told which one to ignore.
    const { data: removed } = await sb.from('bids').delete().eq('id', newId).select('id')
    throw new Error(removed?.length ? `The copy was not made. ${reason}` : `The copy, ${job_number}, is missing rooms or items. Ask an admin to delete it, then try again. ${reason}`)
  }

  return newId
}
