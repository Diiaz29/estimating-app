export const BASE_CABINET_LAMINATE = 'CABINET_LAM_BASE'
export const UPPER_CABINET_LAMINATE = 'CABINET_LAM_UPPER'

export function cabinetLaminateSlot(category: string | undefined) {
  if (category?.trim().toLowerCase() === 'base cabinets') return BASE_CABINET_LAMINATE
  if (['wall cabinets', 'upper cabinets'].includes(category?.trim().toLowerCase() ?? '')) return UPPER_CABINET_LAMINATE
  return undefined
}

export function cabinetLaminateLabel(slot: string) {
  if (slot === BASE_CABINET_LAMINATE) return 'Base cabinet laminate'
  if (slot === UPPER_CABINET_LAMINATE) return 'Upper cabinet laminate'
  return undefined
}

/** A finish slot in plain words. */
export function slotLabel(slot: string): string {
  if (slot === 'CABINET_LAM') return 'Cabinet laminate'
  const cabinetLabel = cabinetLaminateLabel(slot)
  if (cabinetLabel) return cabinetLabel
  if (slot.startsWith('PLAM')) return `Countertop laminate ${slot.slice(5)}`
  if (slot.startsWith('SS')) return `Solid surface ${slot.slice(3)}`
  return slot
}

export function resolveLaminateSlot(slot: string, category: string | undefined, areaPicks?: ReadonlyMap<string, unknown>) {
  const cabinetSlot = slot === 'CABINET_LAM' ? cabinetLaminateSlot(category) : undefined
  return cabinetSlot && areaPicks?.has(cabinetSlot) ? cabinetSlot : slot
}
