import { useEffect, useRef, useState } from 'react'
import { searchSheets, type PlanIndex, type PlanSource, type SheetThumbs } from '../lib/planFile'
import UiIcon from './UiIcon'

/** Every sheet in the open file, with a small picture, its name and a search. */
export default function PlanSheetList({ source, index, thumbs, page, query, onQuery, onPick }: {
  source: PlanSource
  index: PlanIndex
  thumbs: SheetThumbs | null
  page: number
  query: string
  onQuery: (query: string) => void
  onPick: (page: number) => void
}) {
  const list = useRef<HTMLOListElement>(null)
  const sheets = searchSheets(index, source.pages, query)
  const reading = source.kind === 'pdf' && index.read < source.pages
  const searching = query.trim() !== ''
  // A scan has no lettering to search, so say that instead of "not found".
  const unreadable = !reading && source.kind === 'pdf' && !index.texts.some(t => t.trim())

  const name = index.names.get(page)
  // Again once the name arrives, because it makes the card taller.
  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.closest('li')?.scrollIntoView({ block: 'nearest' })
  }, [page, name])

  return <>
    {source.kind === 'pdf' && <div className="pdf-search">
      <label className="index-search"><UiIcon name="search" /><span className="sr-only">Search the sheets</span>
        <input type="search" value={query} placeholder="Search the sheets" onChange={e => onQuery(e.target.value)} />
      </label>
      {searching && <p role="status">
        {unreadable ? "This file is a scan, so its words can't be searched."
          : reading ? `Found on ${sheets.length} so far. Reading sheet ${index.read + 1} of ${source.pages}`
            : sheets.length ? `Found on ${sheets.length} of ${source.pages} sheets` : 'Not found on any sheet'}
      </p>}
    </div>}
    <ol ref={list} className="pdf-sheets">
      {sheets.map(({ page: number, hits }) => <li key={number}>
        <button type="button" aria-current={number === page ? 'page' : undefined} onClick={() => onPick(number)}>
          <Thumb source={source} thumbs={thumbs} page={number} />
          <span className="pdf-sheet-name">
            {index.names.get(number) && <strong>{index.names.get(number)}</strong>}
            <small>Sheet {number}{searching && hits > 0 ? `, found ${hits === 1 ? 'once' : `${hits} times`}` : ''}</small>
          </span>
        </button>
      </li>)}
    </ol>
  </>
}

function Thumb({ source, thumbs, page }: { source: PlanSource; thumbs: SheetThumbs | null; page: number }) {
  const holder = useRef<HTMLSpanElement>(null)
  const [url, setUrl] = useState(() => source.kind === 'image' ? source.url : thumbs?.get(page))
  useEffect(() => {
    if (url || !thumbs) return
    let cancel: (() => void) | null = null
    const watch = new IntersectionObserver(([entry]) => {
      cancel?.()
      cancel = entry.isIntersecting ? thumbs.want(page, setUrl) : null
    }, { rootMargin: '200px' })
    watch.observe(holder.current!)
    return () => { watch.disconnect(); cancel?.() }
  }, [url, thumbs, page])
  return <span ref={holder} className="pdf-thumb">{url && <img src={url} alt="" draggable={false} />}</span>
}
