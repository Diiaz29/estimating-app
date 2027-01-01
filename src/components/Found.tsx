import { foundParts } from '../lib/foundText'
import '../text-effects.css'

/** A name in a list, with the letters someone searched for highlighted. */
export default function Found({ query, words, children }: { query: string; words?: boolean; children: string | null | undefined }) {
  if (!children || !query.trim()) return children
  return foundParts(children, query, words).map((part, i) => part.hit ? <mark key={i} className="found">{part.text}</mark> : part.text)
}
