import { buildTimeRow, type BuildTimeRow, type LoggedTime, type TimedAssembly, type TypedHours } from './buildTimes'
import type { AwardedScope } from './productionScope'
import { readAll } from './readAll'
import { supabase } from './supabase'
import type { Area, Bid, ChangeOrder, LineItem } from './types'

/** Every won job's recorded hours next to today's build times. Reads only, and no money. */
export async function loadBuildTimes(): Promise<BuildTimeRow[]> {
  const db = supabase!
  const [bids, assemblies] = await Promise.all([
    readAll<Bid>((a, b) => db.from('bids').select('id,job_number,name,completed_at,adders').eq('status', 'won')
      .order('completed_at', { ascending: false, nullsFirst: false }).order('job_number', { ascending: false }).order('id').range(a, b)),
    readAll<TimedAssembly>((a, b) => db.from('assemblies').select('id,name,category,pricing_unit,build_minutes,install_minutes').order('id').range(a, b)),
  ])
  const library = new Map(assemblies.map(assembly => [assembly.id, assembly]))
  const result: BuildTimeRow[] = []
  for (let start = 0; start < bids.length; start += 40) {
    const batch = bids.slice(start, start + 40)
    const ids = batch.map(bid => bid.id)
    const [areas, entries, typed, awards, changes] = await Promise.all([
      readAll<Area>((a, b) => db.from('areas').select('id,bid_id,name,multiplier,is_alternate,change_order_id').in('bid_id', ids).order('id').range(a, b)),
      readAll<LoggedTime>((a, b) => db.from('time_entries').select('bid_id,kind,hours,note').in('bid_id', ids).order('id').range(a, b)),
      readAll<TypedHours>((a, b) => db.from('job_actuals').select('bid_id,shop_hours,install_hours').in('bid_id', ids).order('bid_id').range(a, b)),
      readAll<AwardedScope & { bid_id: string }>((a, b) => db.from('bid_production_scope').select('bid_id,accepted_option_ids,excluded_option_ids,unresolved_options').in('bid_id', ids).order('bid_id').range(a, b)),
      readAll<Pick<ChangeOrder, 'id' | 'bid_id' | 'status'>>((a, b) => db.from('change_orders').select('id,bid_id,status').in('bid_id', ids).order('id').range(a, b)),
    ])
    const lines: LineItem[] = []
    for (let offset = 0; offset < areas.length; offset += 40) {
      const areaIds = areas.slice(offset, offset + 40).map(area => area.id)
      lines.push(...await readAll<LineItem>((a, b) => db.from('line_items').select('id,area_id,kind,assembly_id,name,quantity').in('area_id', areaIds).order('id').range(a, b)))
    }
    for (const bid of batch) {
      const rooms = areas.filter(area => area.bid_id === bid.id)
      const roomIds = new Set(rooms.map(area => area.id))
      result.push(buildTimeRow({
        bid, areas: rooms, lines: lines.filter(line => roomIds.has(line.area_id)),
        award: awards.find(award => award.bid_id === bid.id) ?? null,
        changes: changes.filter(change => change.bid_id === bid.id),
        entries: entries.filter(entry => entry.bid_id === bid.id),
        typed: typed.find(total => total.bid_id === bid.id) ?? null,
      }, library))
    }
  }
  return result
}
