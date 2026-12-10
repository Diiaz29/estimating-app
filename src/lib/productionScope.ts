import type { Area, ChangeOrder } from './types'

export interface AwardedScope {
  accepted_option_ids: string[]
  excluded_option_ids: string[]
  unresolved_options: string[]
}
export interface ProductionScope {
  areas: Area[]
  included: Area[]
  acceptedCount: number
  approvedCount: number
  issues: string[]
  confirmed: boolean
}

/** Production uses effective copies; never flip saved option flags or alter
 * a proposal. CO status takes precedence over potentially stale area flags. */
export function productionScope(areas: Area[], award: AwardedScope | null, changes: Pick<ChangeOrder,'id'|'status'>[]): ProductionScope {
  const accepted = new Set(award?.accepted_option_ids ?? [])
  const excluded = new Set(award?.excluded_option_ids ?? [])
  const statuses = new Map(changes.map(c => [c.id,c.status]))
  const issues = (award?.unresolved_options ?? []).map(label => `Accepted option “${label}” could not be matched to its saved proposal room.`)
  for (const id of accepted) {
    if (!areas.some(a => a.id === id && !a.change_order_id)) issues.push('An accepted option room is missing from the working estimate. Restore its room before completing production calculations.')
  }
  for (const area of areas) {
    if (area.change_order_id && !statuses.has(area.change_order_id)) issues.push(`Room “${area.name}” has no matching change order and is excluded.`)
  }
  const effective = areas.map(area => {
    const alternate = area.change_order_id
      ? statuses.get(area.change_order_id) !== 'approved'
      : accepted.has(area.id) ? false : excluded.has(area.id) ? true : area.is_alternate
    return alternate === area.is_alternate ? area : { ...area, is_alternate: alternate }
  })
  const included = effective.filter(a => !a.is_alternate)
  return {
    areas: effective, included,
    acceptedCount: included.filter(a => !a.change_order_id && accepted.has(a.id)).length,
    approvedCount: changes.filter(c => c.status === 'approved').length,
    issues: [...new Set(issues)], confirmed: award !== null,
  }
}
