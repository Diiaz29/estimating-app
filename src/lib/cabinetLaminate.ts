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

export function resolveLaminateSlot(slot: string, category: string | undefined, areaPicks?: ReadonlyMap<string, unknown>) {
  const cabinetSlot = slot === 'CABINET_LAM' ? cabinetLaminateSlot(category) : undefined
  return cabinetSlot && areaPicks?.has(cabinetSlot) ? cabinetSlot : slot
}
