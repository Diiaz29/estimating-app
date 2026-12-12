import { cabinetLaminateLabel, cabinetLaminateSlot, resolveLaminateSlot } from './cabinetLaminate'

type FinishPick = { name: string; color_code: string | null }

/** Describe the finishes used by this area's assemblies. */
export function proposalFinishes(
  lines: readonly { assembly_id: string | null }[],
  bom: ReadonlyMap<string, readonly { slot: string | null }[]>,
  assignments: readonly { slot: string; finish?: FinishPick }[],
  overrides: readonly { slot: string; finish?: FinishPick }[],
  assemblies?: ReadonlyMap<string, { category: string }>,
): { slot: string; name: string }[] {
  const areaPicks = new Map(overrides.flatMap(({ slot, finish }) => finish ? [[slot, finish] as const] : []))
  const picks = new Map(assignments.map(pick => [pick.slot, pick.finish]))
  for (const [slot, finish] of areaPicks) picks.set(slot, finish)

  const used = new Set<string>()
  const cabinetSlots = new Set<string>()
  let hasCabinetGroupOverride = false
  for (const line of lines) {
    if (!line.assembly_id) continue
    const category = assemblies?.get(line.assembly_id)?.category
    for (const row of bom.get(line.assembly_id) ?? []) {
      if (!row.slot) continue
      const cabinetSlot = row.slot === 'CABINET_LAM' ? cabinetLaminateSlot(category) : undefined
      if (cabinetSlot) {
        cabinetSlots.add(cabinetSlot)
        if (resolveLaminateSlot(row.slot, category, areaPicks) === cabinetSlot) hasCabinetGroupOverride = true
      } else {
        used.add(row.slot)
      }
    }
  }
  if (hasCabinetGroupOverride) {
    for (const slot of cabinetSlots) {
      used.add(slot)
      if (!picks.has(slot)) picks.set(slot, picks.get('CABINET_LAM'))
    }
  } else if (cabinetSlots.size > 0) {
    used.add('CABINET_LAM')
  }
  return [...picks].flatMap(([slot, finish]) => used.has(slot) && finish ? [{
    slot: cabinetLaminateLabel(slot) ?? slot,
    name: finish.name + (finish.color_code ? ' ' + finish.color_code : ''),
  }] : [])
}
