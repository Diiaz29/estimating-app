export interface FoundPart { text: string; hit: boolean }

/** Splits a name into the parts that match what was typed and the parts that don't. Searches that look for each word
 * on its own pass `words`; the others look for everything typed as one piece. */
export function foundParts(text: string, query: string, words = false): FoundPart[] {
  const typed = query.trim()
  const terms = [...new Set([typed, ...(words ? typed.split(/\s+/) : [])])].filter(Boolean).sort((a, b) => b.length - a.length)
  if (!terms.length) return [{ text, hit: false }]
  const any = new RegExp(`(${terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
  // Splitting on a captured group puts every match at an odd place.
  return text.split(any).map((part, i) => ({ text: part, hit: i % 2 === 1 })).filter(p => p.text)
}
