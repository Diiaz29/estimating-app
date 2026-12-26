import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import LoadError from '../components/LoadError'
import Loading from '../components/Loading'
import { ShopDates, ShopDeliveries } from '../components/ShopBits'
import UiIcon from '../components/UiIcon'
import { slotLabel } from '../lib/cabinetLaminate'
import { errorMessage } from '../lib/loadResults'
import { loadProductionScope } from '../lib/loadProductionScope'
import { productionScope } from '../lib/productionScope'
import { proposalFinishes } from '../lib/proposalFinishes'
import { readAll } from '../lib/readAll'
import { toDay } from '../lib/schedule'
import { buildItem, comingDates, roomSwaps, shopJobList, type ShopAssembly, type ShopDate, type ShopLine, type ShopOrder } from '../lib/shopJobs'
import { supabase } from '../lib/supabase'
import type { Area } from '../lib/types'
import { useOnReturn } from '../lib/useOnReturn'
import '../shop-phone.css'
import { usePhone } from '../lib/phone'
import { priceFree } from '../lib/priceFree'

interface JobRow { id: string; job_number: string; name: string; status: string; completed_at: string | null; address: string | null }
interface BomRow { assembly_id: string; slot: string | null; material_id: string | null }
interface FinishRow { slot: string; finish?: { name: string; color_code: string | null } }
interface SwapRow { from_material_id: string; to_material_id: string }

// Every column is named, so no price or cost is ever sent to the shop for this page.
const AREA = 'id,bid_id,name,sheet_ref,multiplier,is_alternate,inclusions,exclusions,change_order_id,sort_order'
async function loadShopJob(id: string) {
  const today = toDay(new Date())
  const [job, areas, dates, orders, finishes, swaps] = await Promise.all([
    supabase!.from(priceFree('bids')).select('id,job_number,name,status,completed_at,address').eq('id', id).single().then(({ data, error }) => { if (error) throw new Error(error.message); return data as JobRow }),
    readAll<Area>((a, b) => supabase!.from('areas').select(AREA).eq('bid_id', id).order('sort_order').order('id').range(a, b)),
    readAll<ShopDate>((a, b) => supabase!.from('calendar_events').select('bid_id,kind,event_date,end_date').eq('bid_id', id).is('deleted_at', null).gte('end_date', today).order('event_date').order('id').range(a, b)),
    readAll<ShopOrder>((a, b) => supabase!.from('material_requests').select('bid_id,status,expected_on').eq('bid_id', id).eq('status', 'ordered').order('id').range(a, b)),
    readAll<FinishRow>((a, b) => supabase!.from('bid_finishes').select(`slot,finish:${priceFree('finishes')}(name,color_code)`).eq('bid_id', id).order('slot').range(a, b)),
    readAll<SwapRow>((a, b) => supabase!.from('bid_material_overrides').select('from_material_id,to_material_id').eq('bid_id', id).order('from_material_id').range(a, b)),
  ])
  // The same rooms the order sheet buys for: accepted options and approved changes count, the rest don't.
  const { award, changes } = await loadProductionScope(id, job.status === 'won')
  const scope = productionScope(areas, award, changes)
  const rooms = scope.included.map(a => a.id)
  const [lines, roomFinishes, roomPicks] = rooms.length ? await Promise.all([
    readAll<ShopLine>((a, b) => supabase!.from(priceFree('line_items')).select('id,area_id,kind,assembly_id,name,quantity,entry_mode,entry_value,sort_order').in('area_id', rooms).order('sort_order').order('id').range(a, b)),
    readAll<FinishRow & { area_id: string }>((a, b) => supabase!.from('area_finish_overrides').select(`area_id,slot,finish:${priceFree('finishes')}(name,color_code)`).in('area_id', rooms).order('area_id').order('slot').range(a, b)),
    readAll<SwapRow & { area_id: string }>((a, b) => supabase!.from('area_material_overrides').select('area_id,from_material_id,to_material_id').in('area_id', rooms).order('area_id').order('from_material_id').range(a, b)),
  ]) : [[], [], []]
  const used = [...new Set(lines.flatMap(l => l.assembly_id ?? []))]
  const swapped = [...new Set([...swaps, ...roomPicks].flatMap(s => [s.from_material_id, s.to_material_id]))]
  const [assemblies, bom, materials] = await Promise.all([
    used.length ? readAll<ShopAssembly>((a, b) => supabase!.from('assemblies').select('id,name,category,pricing_unit').in('id', used).order('id').range(a, b)) : [],
    used.length ? readAll<BomRow>((a, b) => supabase!.from('assembly_materials').select('assembly_id,slot,material_id').in('assembly_id', used).order('id').range(a, b)) : [],
    swapped.length ? readAll<{ id: string; name: string }>((a, b) => supabase!.from(priceFree('materials')).select('id,name').in('id', swapped).order('id').range(a, b)) : [],
  ])
  return { today, job, scope, dates, orders, finishes, swaps, lines, roomFinishes, roomPicks, assemblies, bom, materials }
}

/** One job for the shop: when, where, what is arriving and what to build. */
export default function ShopJob() {
  const phone = usePhone()
  const { id } = useParams<{ id: string }>()
  const [data, setData] = useState<Awaited<ReturnType<typeof loadShopJob>> | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    void loadShopJob(id!).then(loaded => { setData(loaded); setError('') }).catch(e => setError(errorMessage(e)))
  }, [id])
  useEffect(load, [load])
  useOnReturn(load)
  if (error && !data) return <LoadError subject="this job" error={error} retry={load} />
  if (!data) return <Loading label="Loading the job" />

  const { today, job, scope } = data
  const active = job.status === 'won' && !job.completed_at
  const [{ coming, late }] = shopJobList([job], [], data.orders, today)
  const dates = comingDates(data.dates, today)
  const assemblies = new Map(data.assemblies.map(a => [a.id, a]))
  const materials = new Map(data.materials.map(m => [m.id, m.name]))
  const bom = group(data.bom)

  return <div className="shop shop-job">
    {error && <p className="shop-warn" role="status">Couldn’t refresh, so this may be out of date. <button type="button" onClick={load}>Try again</button></p>}
    <section className="shop-card" aria-label="Dates and place">
      {!active && <p className="shop-muted">{job.completed_at ? 'This job is complete.' : 'This job isn’t won yet.'}</p>}
      {(active || dates.length > 0) && <ShopDates dates={dates} today={today} />}
      {job.address?.trim() && <a className="shop-row" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(job.address.trim())}`} target="_blank" rel="noreferrer"><span>{job.address}<small>Open in Maps</small></span><UiIcon name="right" /></a>}
      <Link className="shop-row" to={`/material-orders?job=${job.id}&status=ordered`}><span>Deliveries<small><ShopDeliveries coming={coming} late={late} /></small></span><UiIcon name="right" /></Link>
      {active && <Link className="index-primary" to={`/time?job=${job.id}`}>Log hours</Link>}
    </section>

    <section aria-labelledby="shop-build">
      <h2 id="shop-build">What to build</h2>
      {scope.issues.length > 0 && <p className="shop-warn" role="alert">This list may be missing a room. Check with the office before you build from it.</p>}
      {!scope.included.length ? <p className="shop-empty">No rooms are listed for this job. Check the plans.</p> : scope.included.map(area => {
        const lines = data.lines.filter(l => l.area_id === area.id)
        const finishes = proposalFinishes(lines, bom, data.finishes, data.roomFinishes.filter(f => f.area_id === area.id), assemblies)
        const swaps = roomSwaps(lines, data.bom, data.swaps, data.roomPicks.filter(p => p.area_id === area.id))
        const copies = Number(area.multiplier)
        return <details key={area.id} className="phone-room" open={!phone}>
          <summary><span><strong>{area.name || 'Room without a name'}</strong><small>{[`${lines.length} ${lines.length === 1 ? 'item' : 'items'}`, copies !== 1 && `build ${copies} of this room`, area.sheet_ref && `sheet ${area.sheet_ref}`].filter(Boolean).join(', ')}</small></span></summary>
          {lines.length > 0 && <ul>{lines.map(line => {
            const { name, quantity } = buildItem(line, assemblies)
            return <li key={line.id}><span>{name}</span><span>{quantity}{copies !== 1 && <small>in each</small>}</span></li>
          })}</ul>}
          {finishes.length > 0 && <dl className="shop-finishes">{finishes.map(f => <div key={f.slot}><dt>{slotLabel(f.slot)}</dt><dd>{f.name}</dd></div>)}</dl>}
          {swaps.map(s => <p key={s.from_material_id}>Use {materials.get(s.to_material_id) ?? 'another material'} instead of {materials.get(s.from_material_id) ?? 'the usual one'}.</p>)}
          {area.inclusions && <p>Also includes: {area.inclusions}</p>}
          {area.exclusions && <p>Not included: {area.exclusions}</p>}
        </details>
      })}
    </section>
  </div>
}

/** Bill of materials rows by assembly. */
function group(rows: BomRow[]) {
  const map = new Map<string, BomRow[]>()
  for (const row of rows) map.set(row.assembly_id, [...map.get(row.assembly_id) ?? [], row])
  return map
}
