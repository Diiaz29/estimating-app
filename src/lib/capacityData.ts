import { buildContext, changeOrderAdderSelection, priceLine } from './pricing'
import { productionScope, type AwardedScope } from './productionScope'
import type { JobTask } from './schedule'
import { supabase } from './supabase'
import type { Area, Assembly, Bid, ChangeOrder, LineItem } from './types'

export type CrewHours = { shop: number; install: number }
export interface CapacityEstimate extends CrewHours {
  confirmed: boolean
  issues: string[]
  rooms: { name: string; shop: number }[]
}
export interface CapacityData {
  jobs: Bid[]
  holidays: Set<string>
  estimates: Map<string, CapacityEstimate>
  tasks: JobTask[]
}

type ScopeRow = AwardedScope & { bid_id: string }
type Change = Pick<ChangeOrder, 'id' | 'bid_id' | 'status'>
type EstimateRows = {
  areas: Area[]
  lines: LineItem[]
  assemblies: Assembly[]
  scopes: ScopeRow[]
  changes: Change[]
}

// Production hours use the same assembly minutes, quantity and room multiplier as
// Estimate. The material recipe, unit prices and labor *rates* have no part here.
export function calculateCapacityEstimates(jobs: Bid[], rows: EstimateRows) {
  const estimates = new Map<string, CapacityEstimate>()
  const context = buildContext([], rows.assemblies, [], [], [])
  const byArea = new Map<string, LineItem[]>()
  for (const line of rows.lines) {
    if (line.kind !== 'assembly') continue
    const list = byArea.get(line.area_id) ?? []
    list.push(line)
    byArea.set(line.area_id, list)
  }
  for (const job of jobs) {
    const changes = rows.changes.filter(c => c.bid_id === job.id)
    const scope = productionScope(rows.areas.filter(a => a.bid_id === job.id),
      rows.scopes.find(s => s.bid_id === job.id) ?? null, changes)
    const issues = new Set(scope.issues)
    const rooms = scope.included.map(area => {
      let shop = 0, install = 0
      for (const line of byArea.get(area.id) ?? []) {
        const p = priceLine(line, area, context)
        if (p.warnings.some(w => w.kind === 'no-assembly') || !Number.isFinite(p.shopHours + p.installHours)
            || p.shopHours < 0 || p.installHours < 0) {
          issues.add('Check the assembly and labor estimate for ' + area.name + '. Some hours were excluded.')
          continue
        }
        shop += p.shopHours
        install += p.installHours
      }
      return { name: area.name, changeId: area.change_order_id, shop, install }
    })
    const base = rooms.filter(r => !r.changeId)
    const shopRooms = base.map(({ name, shop }) => ({ name, shop }))
    let install = job.adders.install ? base.reduce((n, r) => n + r.install, 0) : 0
    for (const change of changes) {
      if (change.status !== 'approved') continue
      const co = rooms.filter(r => r.changeId === change.id)
      // Use the recorded approval hours once. Older changes only have lines.
      const saved = job.adders.change_orders?.[change.id]?.approved
      const enabled = saved?.adders?.find(a => a.key === 'install')?.enabled ?? changeOrderAdderSelection(job, change.id).install
      if (enabled) install += Number(saved?.installHours ?? co.reduce((n, r) => n + r.install, 0))
      const current = co.reduce((n, r) => n + r.shop, 0)
      const shop = Number(saved?.shopHours ?? current)
      if (current) {
        for (const room of co) shopRooms.push({ name: room.name, shop: shop * (room.shop / current) })
      } else if (shop > 0) {
        shopRooms.push({ name: 'Approved change', shop })
      }
    }
    const shop = shopRooms.reduce((n, r) => n + r.shop, 0)
    if (!(shop > 0 || install > 0)) issues.add('No production hours estimated. Check the job estimate.')
    estimates.set(job.id, { shop, install, confirmed: scope.confirmed, issues: [...issues], rooms: shopRooms })
  }
  return estimates
}

// Bound both the number of IDs per URL and rows per response so a large estimate
// cannot silently lose the tail of its line items.
async function read<T>(table: string, columns: string, order: string, filter?: { column: string; ids: string[] }) {
  const result: T[] = []
  const length = filter ? filter.ids.length : 1
  for (let i = 0; i < length; i += 60) {
    const ids = filter?.ids.slice(i, i + 60)
    for (let start = 0; ; start += 500) {
      let query = supabase!.from(table).select(columns).order(order)
      if (filter && ids) query = query.in(filter.column, ids)
      const { data, error } = await query.range(start, start + 499)
      if (error) throw new Error(error.message)
      if (!Array.isArray(data)) throw new Error('Could not load all job planning data.')
      result.push(...(data as T[]))
      if (data.length < 500) break
    }
  }
  return result
}

export async function loadCapacity(bids: Bid[]): Promise<CapacityData> {
  const jobs = bids.filter(bid => bid.status === 'won' && !bid.completed_at)
  const active = { column: 'bid_id', ids: jobs.map(b => b.id) }
  const [holidayRows, tasks, areas, scopes, changes] = await Promise.all([
    read<{ day: string }>('holidays', 'day', 'day'),
    read<JobTask>('job_tasks', 'id,bid_id,name,start_date,business_days,done,sort_order', 'id', active),
    read<Area>('areas', 'id,bid_id,name,multiplier,is_alternate,change_order_id,sort_order', 'id', active),
    read<ScopeRow>('bid_production_scope', 'bid_id,accepted_option_ids,excluded_option_ids,unresolved_options', 'bid_id', active),
    read<Change>('change_orders', 'id,bid_id,status', 'id', active),
  ])
  const lines = await read<LineItem>('line_items', 'id,area_id,kind,assembly_id,quantity', 'id',
    { column: 'area_id', ids: areas.map(a => a.id) })
  const assemblies = await read<Assembly>('assemblies', 'id,pricing_unit,typical_width_in,build_minutes,install_minutes', 'id',
    { column: 'id', ids: [...new Set(lines.flatMap(l => l.assembly_id ? [l.assembly_id] : []))] })
  const estimates = calculateCapacityEstimates(jobs, { areas, lines, assemblies, scopes, changes })
  return { jobs, holidays: new Set(holidayRows.map(h => h.day)), tasks, estimates }
}
