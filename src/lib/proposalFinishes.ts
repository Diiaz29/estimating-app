/** Describe only slots used by this area's assemblies, without changing pricing. */
export function proposalFinishes(
  lines: readonly { assembly_id: string | null }[],
  bom: ReadonlyMap<string, readonly { slot: string | null }[]>,
  assignments: readonly { slot: string; finish?: { name: string; color_code: string | null } }[],
  overrides: readonly { slot: string; finish?: { name: string; color_code: string | null } }[],
): { slot: string; name: string }[] {
  const used = new Set(lines.flatMap(line => line.assembly_id
    ? (bom.get(line.assembly_id) ?? []).flatMap(row => row.slot ? [row.slot] : []) : []))
  const picks = new Map(assignments.map(pick => [pick.slot, pick.finish]))
  for (const pick of overrides) if (pick.finish) picks.set(pick.slot, pick.finish)
  return [...picks].filter(([slot]) => used.has(slot)).map(([slot, finish]) => ({
    slot,
    name: (finish?.name ?? '') + (finish?.color_code ? ' ' + finish.color_code : ''),
  }))
}
