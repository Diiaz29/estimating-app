// Which SpotOn job each made-up QuickBooks job is. Some start out matched; changes last until the page reloads.
import type { Reply } from './reviews'

const bid = (n: number) => `00000000-0000-4000-8002-0000000000${String(n).padStart(2, '0')}`
let links: { quickbooks_job_id: string; bid_id: string | null }[] = [
  { quickbooks_job_id: '0', bid_id: bid(8) }, { quickbooks_job_id: '1', bid_id: bid(9) },
  { quickbooks_job_id: '3', bid_id: bid(21) }, { quickbooks_job_id: '6', bid_id: bid(23) },
]

export function linkReply(method: string, path: string, query: URLSearchParams, text: string, single: boolean): Reply {
  // The recording was made without this view: every made-up award has no options left open.
  if (path === 'bid_production_scope') { const row = { accepted_option_ids: [], excluded_option_ids: [], unresolved_options: [] }; return { body: single ? row : [row], status: 200 } }
  if (path !== 'quickbooks_job_links') return null
  if (method === 'GET') return { body: links, status: 200 }
  if (method === 'DELETE') {
    const job = query.get('quickbooks_job_id') ?? '', on = query.get('bid_id')
    links = links.filter(l => on ? `eq.${l.bid_id}` !== on || job === `neq.${l.quickbooks_job_id}` : `eq.${l.quickbooks_job_id}` !== job)
  } else {
    const sent = JSON.parse(text) as (typeof links)[number]
    links = [...links.filter(l => l.quickbooks_job_id !== sent.quickbooks_job_id), { quickbooks_job_id: sent.quickbooks_job_id, bid_id: sent.bid_id }]
  }
  return { body: null, status: 204 }
}
