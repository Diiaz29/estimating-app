import { resolveFinish, type PricingContext, type Warning } from './pricing'
import type { Area, LineItem } from './types'

/** Finish slots that at least one room uses without a pick, for the room or for the job. */
export function missingFinishSlots(areas: Area[], linesByArea: Map<string, LineItem[]>, ctx: PricingContext): Set<string> {
  const missing = new Set<string>()
  for (const area of areas) {
    for (const line of linesByArea.get(area.id) ?? []) {
      if (!line.assembly_id) continue
      const category = ctx.assemblies.get(line.assembly_id)?.category
      for (const { slot } of ctx.bomByAssembly.get(line.assembly_id) ?? []) {
        if (slot && !resolveFinish(ctx, area.id, slot, category)) missing.add(slot)
      }
    }
  }
  return missing
}

/** Rooms with something unpriced. Old prices still count toward the total, so they don't flag a room. */
export function roomsMissingPrices(warnings: Warning[]): Set<string> {
  return new Set(warnings.flatMap(w => w.kind !== 'stale' && w.location ? [w.location.areaId] : []))
}
