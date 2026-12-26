import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { distance, fmtFeetInches, type Line } from './planView'

export interface SheetScale { ftPerPt: number; line: Line | null; label: string | null }
export interface Measurement extends Line { id: string; page: number }

interface ScaleRow { page: number; feet_per_unit: number; ax: number | null; ay: number | null; bx: number | null; by: number | null; label: string | null }
interface MeasurementRow { id: string; page: number; ax: number; ay: number; bx: number; by: number }
const line = (r: { ax: number | null; ay: number | null; bx: number | null; by: number | null }): Line =>
  ({ a: { x: Number(r.ax), y: Number(r.ay) }, b: { x: Number(r.bx), y: Number(r.by) } })

/** The scales and measurements saved on one plan file. Points are in the sheet's own units, before
 * any turning or zooming. People who can only look can still measure; theirs just aren't kept. */
export function usePlanMarks(planId: string | null, canSave: boolean, onProblem: (text: string) => void) {
  const [scales, setScales] = useState<Map<number, SheetScale>>(new Map())
  const [measurements, setMeasurements] = useState<Measurement[]>([])
  const open = useRef(planId)
  const removed = useRef(new Set<string>())

  useEffect(() => {
    open.current = planId
    setScales(new Map())
    setMeasurements([])
    if (!planId) return
    let stale = false
    void Promise.all([
      supabase!.from('plan_scales').select('page, feet_per_unit, ax, ay, bx, by, label').eq('plan_id', planId),
      supabase!.from('plan_measurements').select('id, page, ax, ay, bx, by').eq('plan_id', planId).order('created_at'),
    ]).then(([s, m]) => {
      if (stale) return
      const error = s.error ?? m.error
      if (error) onProblem(`Saved scales and measurements could not be loaded. Refresh before measuring. (${error.message})`)
      // Anything added while these were on their way stays.
      setScales(now => new Map([...((s.data ?? []) as ScaleRow[]).map(r => [r.page, { ftPerPt: Number(r.feet_per_unit), line: r.ax != null ? line(r) : null, label: r.label }] as const), ...now]))
      setMeasurements(now => [...((m.data ?? []) as MeasurementRow[]).map(r => ({ id: r.id, page: r.page, ...line(r) })), ...now])
    })
    return () => { stale = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planId])

  async function measure(page: number, { a, b }: Line) {
    if (!planId) return
    // Show it at once, and swap in the saved id when it arrives.
    const temp = `tmp-${crypto.randomUUID()}`
    setMeasurements(all => [...all, { id: temp, page, a, b }])
    if (!canSave) return
    const { data, error } = await supabase!.from('plan_measurements')
      .insert({ plan_id: planId, page, ax: a.x, ay: a.y, bx: b.x, by: b.y }).select('id').single()
    if (data && removed.current.delete(temp)) {
      // Deleted while it was still being saved.
      const undo = await supabase!.from('plan_measurements').delete().eq('id', data.id)
      if (undo.error) onProblem(`That measurement was not deleted. (${undo.error.message})`)
      return
    }
    if (data) setMeasurements(all => all.map(m => m.id === temp ? { ...m, id: data.id } : m))
    if (error) {
      setMeasurements(all => all.filter(m => m.id !== temp))
      onProblem(`That measurement was not saved. (${error.message})`)
    }
  }

  async function removeMeasurements(gone: Measurement[]) {
    const ids = new Set(gone.map(m => m.id))
    setMeasurements(all => all.filter(m => !ids.has(m.id)))
    if (!canSave) return
    const saved = gone.filter(m => !m.id.startsWith('tmp-')).map(m => m.id)
    gone.filter(m => m.id.startsWith('tmp-')).forEach(m => removed.current.add(m.id))
    if (!saved.length) return
    const { error } = await supabase!.from('plan_measurements').delete().in('id', saved)
    if (!error) return
    if (open.current === planId) setMeasurements(all => [...all, ...gone.filter(m => saved.includes(m.id))])
    onProblem(`${gone.length === 1 ? 'That measurement was' : 'Those measurements were'} not deleted. (${error.message})`)
  }

  async function setScale(page: number, scale: SheetScale) {
    if (!planId) return
    setScales(all => new Map(all).set(page, scale))
    if (!canSave) return
    const { a, b } = scale.line ?? { a: null, b: null }
    const { error } = await supabase!.from('plan_scales').upsert({
      plan_id: planId, page, feet_per_unit: scale.ftPerPt, label: scale.label, calibrated_by: null,
      ax: a?.x ?? null, ay: a?.y ?? null, bx: b?.x ?? null, by: b?.y ?? null,
    })
    if (error) onProblem(`This sheet's scale works for now but was not saved. Set it again to keep it. (${error.message})`)
  }

  async function removeScale(page: number) {
    if (!planId) return
    const before = scales.get(page)
    setScales(all => { const next = new Map(all); next.delete(page); return next })
    if (!canSave) return
    const { error } = await supabase!.from('plan_scales').delete().eq('plan_id', planId).eq('page', page)
    if (!error) return
    if (before && open.current === planId) setScales(all => new Map(all).set(page, before))
    onProblem(`This sheet's scale was not removed. (${error.message})`)
  }

  return { scales, measurements, measure, removeMeasurements, setScale, removeScale }
}

/** The scale that makes a drawn line this long. */
export const scaleFromLine = (drawn: Line, feet: number): SheetScale =>
  ({ ftPerPt: feet / distance(drawn.a, drawn.b), line: drawn, label: fmtFeetInches(feet) })
