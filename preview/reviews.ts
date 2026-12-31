// The review steps of the stand-in database: submit, approve, send back, sign, mark as sent. They follow the same rules
// as transition_bid_review, on made-up bids, and last until the page reloads.
type Row = Record<string, unknown>
type Saved = Map<string, { s: number; b: unknown }>
export type Reply = { body: unknown; status: number } | null

const SIGNATURE = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 70" width="240" height="70"><path d="M34 16C18 8 8 22 24 31s18 24-4 22c-8-1-10-7-6-10M50 42c-8-6-16 8-8 11 6 2 10-6 11-12-1 6 0 12 5 10 6-2 6-10 9-11 3 0-1 12 2 11 4-2 6-11 10-10 3 1-2 11 2 11 6 0 9-6 13-10M112 54c4-14 8-28 13-40 16-4 27 4 18 14-5 5-14 7-20 7 8 4 14 14 24 17 8 2 12-6 15-12-2 6-2 13 3 11 6-3 9-9 11-13 0 6 1 13 4 13 5-1 8-9 12-13 8-2 7 5 1 7-5 3-4 8 3 7 12-2 18-9 30-14" fill="none" stroke="#2b211b" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>')

const reviews = new Map<string, Row>()
const revisions: Row[] = []
const notes: Row[] = []
const followups: Row[] = []
const awards = new Map<string, Row>()
const assigned = new Map<string, string>()
const now = () => new Date().toISOString()
const rowsOf = (body: unknown) => (Array.isArray(body) ? body : body ? [body] : []) as Row[]
const fail = (message: string): Reply => ({ body: { message }, status: 400 })

function find(saved: Saved, table: string, id: unknown) {
  let best: Row | undefined
  for (const [key, entry] of saved) if (key.split('|')[1] === table)
    for (const row of rowsOf(entry.b)) if (row.id === id) best = { ...best, ...row }
  return best
}
const savedRevisions = (saved: Saved, bidId: unknown) => {
  const found = new Map<unknown, Row>()
  for (const [key, entry] of saved) if (key.split('|')[1] === 'revision_records')
    for (const row of rowsOf(entry.b)) if (row.bid_id === bidId && row.id) found.set(row.id, { ...found.get(row.id), ...row })
  for (const row of revisions) if (row.bid_id === bidId) found.set(row.id, row)
  return [...found.values()]
}

function context(saved: Saved, bidId: string) {
  const key = [...saved.keys()].find(k => k.startsWith('POST|rpc/get_bid_review_context|') && k.includes(bidId))
  const base = key ? saved.get(key)!.b as Row : { review: null, history: [], estimators: [], fingerprint: 'preview', internal_review_submissions: true, approve_existing_revision: true }
  return { ...base, review: reviews.get(bidId) ?? null, history: notes.filter(n => n.bid_id === bidId).reverse(),
    assigned_estimator_id: assigned.get(bidId) ?? base.assigned_estimator_id ?? null }
}

const UNSIGNED = { signed_by: null, signed_at: null, signature_data: null, signer_name: null, signer_title: null }
function transition(saved: Saved, me: string, action: string, sent: Row): Reply {
  const bidId = sent.p_bid_id as string
  const review = reviews.get(bidId)
  const version = Number(review?.version ?? 0)
  const stage = review?.stage as string | undefined
  if (sent.p_expected_version !== version) return fail('This review changed. Reload its status and try again.')
  const save = (changes: Row) => {
    reviews.set(bidId, { bid_id: bidId, submitted_by: me, submitted_at: now(), reviewed_by: null, reviewed_at: null, note: null, ...UNSIGNED, ...review, ...changes, version: version + 1, updated_at: now() })
    return { body: context(saved, bidId), status: 200 }
  }
  const revision = savedRevisions(saved, bidId).find(r => r.id === sent.p_revision_id)
  if (action === 'submit') {
    if (stage && stage !== 'changes_requested') return fail('This bid is already submitted. Reload its review status.')
    if (!revision) return fail('Save a current internal review copy before submitting.')
    return save({ revision_id: revision.id, stage: 'ready', submitted_by: me, submitted_at: now(), reviewed_by: null, reviewed_at: null, note: null, ...UNSIGNED })
  }
  if (action === 'approve_existing') {
    if (!(revision?.snapshot as Row | undefined)?.display) return fail('This revision does not contain a printable saved estimate.')
    return save({ revision_id: revision!.id, stage: 'approved', submitted_by: me, submitted_at: now(), reviewed_by: me, reviewed_at: now(), note: null, ...UNSIGNED })
  }
  if (!review || review.revision_id !== sent.p_revision_id) return fail('The submitted revision changed. Reload its review status.')
  if (action === 'return') {
    const note = String(sent.p_note ?? '').trim()
    if (!note) return fail('Enter a note explaining what needs to change (up to 4,000 characters).')
    const by = find(saved, 'profiles', me)
    notes.push({ bid_id: bidId, review_version: version + 1, revision_id: review.revision_id, revision_number: revision?.rev_number ?? null, reviewer_id: me,
      reviewer_name: `${by?.first_name ?? ''} ${by?.last_name ?? ''}`.trim(), reviewed_at: now(), note })
    if (sent.p_estimator_id) assigned.set(bidId, sent.p_estimator_id as string)
    return save({ stage: 'changes_requested', reviewed_by: me, reviewed_at: now(), note, ...UNSIGNED })
  }
  if (action === 'approve' && stage === 'ready') return save({ stage: 'approved', reviewed_by: me, reviewed_at: now(), note: null })
  if (action === 'sign' && stage === 'approved' && revision) {
    let client = revision
    if (revision.rev_number == null) {
      const last = Math.max(0, ...savedRevisions(saved, bidId).map(r => Number(r.rev_number ?? 0)))
      client = { ...revision, id: crypto.randomUUID(), rev_number: last + 1, created_at: now() }
      revisions.push(client)
    }
    const by = find(saved, 'profiles', me)
    return save({ revision_id: client.id, stage: 'signed', signed_by: me, signed_at: now(), signature_data: by?.signature_data ?? null, signer_name: by?.signer_name ?? null, signer_title: by?.signer_title ?? null })
  }
  return fail('This action is not available at the current review stage.')
}

function followUp(saved: Saved, me: string, sent: Row): Reply {
  const bidId = sent.p_bid_id, kind = sent.p_kind, at = now(), review = reviews.get(bidId as string)
  const revision = savedRevisions(saved, bidId).find(r => r.id === sent.p_revision_id)
  if (kind === 'sent') {
    if (review?.stage !== 'signed' || !revision || review.revision_id !== revision.id) return fail('Select the current signed proposal revision.')
    for (const [key, entry] of saved) if (key.split('|')[1] === 'bids')
      for (const row of rowsOf(entry.b)) if (row.id === bidId) Object.assign(row, { status: 'sent', sent_at: at })
  }
  const entry = { id: sent.p_id, bid_id: bidId, kind, note: sent.p_note ?? null, next_on: sent.p_next_on ?? null, revision_number: kind === 'sent' ? revision!.rev_number : null, created_at: at, created_by: me }
  followups.push(entry)
  return { body: { entry, sent_at: kind === 'sent' ? at : sent.p_expected_sent_at }, status: 200 }
}

/** What the pricing depends on. Changing any of it after submitting sends the bid back to Pricing. */
const PRICED = new Set(['areas', 'line_items', 'bid_finishes', 'bid_material_overrides', 'area_material_overrides', 'area_finish_overrides'])
const PRICED_BID = ['name', 'address', 'labor_heads', 'install_heads', 'adders', 'price_adjustment', 'hidden_adjustment', 'adjustment_note', 'adjustment_visible', 'shop_rate_override', 'tax_exempt', 'distance_miles', 'inclusions', 'exclusions']
function noticeEdit(saved: Saved, path: string, query: URLSearchParams, sent: Row[]) {
  const id = query.get('id')?.replace(/^eq\./, '')
  const row = { ...(id ? find(saved, path, id) : {}), ...sent[0] } as Row
  const bidId = path === 'bids' ? sent.some(s => PRICED_BID.some(k => k in s)) && id
    : PRICED.has(path) && (row.bid_id ?? query.get('bid_id')?.replace(/^eq\./, '') ?? find(saved, 'areas', row.area_id ?? query.get('area_id')?.replace(/^eq\./, ''))?.bid_id)
  const review = bidId ? reviews.get(bidId as string) : undefined
  if (review && review.stage !== 'changes_requested') Object.assign(review, { ...UNSIGNED, stage: 'changes_requested', reviewed_by: null, reviewed_at: null,
    note: 'Estimate inputs changed. Check the saved estimate and resubmit for internal review.', version: Number(review.version) + 1, updated_at: now() })
}

/** Gives the made-up person a made-up signature, so signing can be tried. */
export function addSignature(saved: Saved, me: string) {
  for (const [key, entry] of saved) if (key.split('|')[1] === 'profiles')
    for (const row of rowsOf(entry.b)) if ('signature_data' in row && (row.id === me || key.includes(me))) Object.assign(row, { signature_data: SIGNATURE, signer_name: 'Sam Rivera', signer_title: 'Owner' })
}

/** Answers what belongs to the review steps, or null to leave the call to the recorded answers. */
export function reviewReply(saved: Saved, me: string, method: string, path: string, query: URLSearchParams, text: string, single: boolean, recorded: unknown): Reply {
  const eq = (name: string) => query.get(name)?.replace(/^eq\./, '')
  const reading = method === 'GET' || method === 'HEAD'
  const list = (rows: Row[]): Reply => single
    ? rows[0] ? { body: rows[0], status: 200 } : { body: { code: 'PGRST116', message: 'Not in the preview', details: '0 rows' }, status: 406 }
    : { body: rows, status: 200 }
  if (reading) {
    if (path === 'bid_reviews') return list([...reviews.values()].filter(r => !eq('bid_id') || r.bid_id === eq('bid_id')).map(r => {
      const bid = find(saved, 'bids', r.bid_id), by = find(saved, 'profiles', r.submitted_by), revision = savedRevisions(saved, r.bid_id).find(v => v.id === r.revision_id)
      return { ...r, bid: bid && { id: bid.id, job_number: bid.job_number, name: bid.name, status: bid.status, completed_at: bid.completed_at ?? null, assignment: { estimator_id: context(saved, r.bid_id as string).assigned_estimator_id } },
        submitter: by && { first_name: by.first_name, last_name: by.last_name, email: by.email }, revision: revision && { rev_number: revision.rev_number, contract_amount: revision.contract_amount } }
    }))
    if (path === 'revision_records' && revisions.length) {
      const mine = revisions.filter(r => (!eq('bid_id') || r.bid_id === eq('bid_id')) && (!eq('id') || r.id === eq('id')) && (query.get('rev_number') !== 'not.is.null' || r.rev_number != null))
      return mine.length ? list([...mine, ...rowsOf(recorded)].sort((a, b) => Number(b.rev_number ?? 0) - Number(a.rev_number ?? 0))) : null
    }
    if (path === 'bid_awards' && awards.size) {
      const wanted = query.get('bid_id')
      return list([...[...awards.values()].filter(a => !wanted || wanted.includes(a.bid_id as string)), ...rowsOf(recorded).filter(r => !awards.has(r.bid_id as string))])
    }
    if (path === 'bid_followups' && followups.length) {
      const wanted = query.get('bid_id') ?? ''
      return list([...followups.filter(f => wanted.includes(f.bid_id as string)).reverse(), ...rowsOf(recorded)])
    }
    if (path === 'bid_estimator_assignments' && assigned.size) {
      const rows = rowsOf(recorded).filter(r => !r.bid_id || !assigned.has(r.bid_id as string))
      if (eq('bid_id')) return assigned.has(eq('bid_id')!) ? list([{ bid_id: eq('bid_id'), estimator_id: assigned.get(eq('bid_id')!) }]) : null
      return list([...rows, ...[...assigned].map(([bid_id, estimator_id]) => ({ bid_id, estimator_id }))])
    }
    return null
  }
  const sent = text ? JSON.parse(text) as Row | Row[] : {}
  const first = rowsOf(sent)[0] ?? {}
  if (path === 'rpc/get_bid_review_context') return { body: context(saved, first.p_bid_id as string), status: 200 }
  if (path === 'rpc/transition_bid_review') return transition(saved, me, first.p_action as string, first)
  if (path === 'rpc/return_bid_review_to_estimator') return transition(saved, me, 'return', first)
  if (path === 'rpc/record_bid_followup') return followUp(saved, me, first)
  if (path === 'bid_awards' && method === 'POST') {
    const row = { created_at: now(), updated_at: now(), ...first }
    awards.set(first.bid_id as string, row)
    return { body: single ? row : [row], status: 201 }
  }
  if (path === 'revisions' && method === 'POST') {
    const row = { id: crypto.randomUUID(), note: null, created_at: now(), ...first }
    revisions.push(row)
    return { body: single ? row : [row], status: 201 }
  }
  noticeEdit(saved, path, query, rowsOf(sent))
  return null
}
