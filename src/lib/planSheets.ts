import type { PlanDetails, PlanRoom } from '../../supabase/functions/_shared/plan-details'

/** One page of a plan set, as the browser reads it. */
export interface PlanPage { file: string; page: number; pages: number; text: string }
export interface ChosenSheet extends PlanPage { picture: boolean }

// Limits on what is sent to be read. They bound the time and cost of one read.
const TEXT_TOTAL = 120_000
const TEXT_PER_SHEET = 12_000
const PICTURES = 6
const SCANNED_PICTURES = 10
const SHEETS = 60
/** Less text than this and the sheet is a scan, or its lettering is drawn as lines. */
const READABLE = 200

const MILLWORK: [RegExp, number][] = [
  [/millwork|casework/gi, 5],
  [/cabinet|countertop|counter top|reception desk|nurse station/gi, 3],
  [/plastic laminate|p-?lam\b|solid surface|quartz|wood veneer/gi, 3],
  [/finish (schedule|legend)|interior elevation|\bAWI\b/gi, 4],
  [/\balternates?\b|bids? due|instructions to bidders/gi, 2],
]
export function millworkScore(text: string): number {
  // Capped per word, so one long note can't outrank a sheet of elevations.
  return MILLWORK.reduce((sum, [word, weight]) => sum + Math.min(text.match(word)?.length ?? 0, 6) * weight, 0)
}

/** The sheets worth reading: the front of each file, then the ones about millwork. */
export function choosePlanSheets(pages: PlanPage[]): ChosenSheet[] {
  const front = pages.filter(p => p.page <= 3)
  const scored = pages.filter(p => p.page > 3).map(page => ({ page, score: millworkScore(page.text) }))
    .filter(p => p.score > 0).sort((a, b) => b.score - a.score).map(p => p.page)
  const scanned = pages.filter(p => p.text.length < READABLE)
  const mostlyScanned = scanned.length > pages.length / 2

  // Pictures: every cover first, then the best millwork sheets. A scan has nothing else to go on.
  const covers = pages.filter(p => p.page === 1)
  const pictures = new Set((mostlyScanned ? [...covers, ...scored, ...scanned] : [...covers, ...scored, ...front])
    .filter((p, i, all) => all.indexOf(p) === i).slice(0, mostlyScanned ? SCANNED_PICTURES : PICTURES))

  const chosen: ChosenSheet[] = []
  let left = TEXT_TOTAL
  for (const page of new Set([...covers, ...pictures, ...front, ...scored])) {
    if (chosen.length >= SHEETS) break
    const picture = pictures.has(page)
    const text = page.text.slice(0, Math.min(TEXT_PER_SHEET, left))
    if (!text && !picture) continue
    left -= text.length
    chosen.push({ ...page, text, picture })
  }
  return chosen.sort((a, b) => pages.findIndex(p => p.file === a.file && p.page === a.page) - pages.findIndex(p => p.file === b.file && p.page === b.page))
}

const list = (title: string, lines: string[]) => lines.length ? [`${title}:`, ...lines.map(l => `- ${l}`)].join('\n') : null
export const roomLabel = (room: PlanRoom) => room.sheet ? `${room.name} (${room.sheet})` : room.name

/** Everything that has no box of its own on a bid, as notes for the estimator. */
export function planNotes(d: PlanDetails): string {
  const facts = [
    d.drawings_label && `Drawing set: ${d.drawings_label}`,
    d.architect && `Architect: ${d.architect}`,
    d.project_number && `Architect's project no.: ${d.project_number}`,
    d.owner && `Owner: ${d.owner}`,
    d.building_size && `Size: ${d.building_size}`,
  ].filter(Boolean).join('\n')
  const parts = [
    facts,
    list('Millwork shown', d.rooms.map(r => r.scope ? `${roomLabel(r)}: ${r.scope}` : roomLabel(r))),
    list('Finishes called out', d.finishes.map(f => f.code ? `${f.code}: ${f.description}` : f.description)),
    list('Alternates', d.alternates),
    list('Check before pricing', d.watch_outs),
  ].filter(Boolean)
  return parts.length ? ['Read from the plans', ...parts].join('\n\n') : ''
}
