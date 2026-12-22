import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { ReviewNotifications } from '../lib/reviewNotificationsContext'
import type { Bid } from '../lib/types'
import { MarkProposalSent } from './FollowUps'

vi.mock('../lib/useProposalFollowUps', () => ({
  useProposalFollowUps: () => ({ history: new Map(), loading: false, error: false }),
}))

const revision = { id: 'rev1', number: 1, signedAt: '2026-12-10T12:00:00Z' }
function renderAction(archivedIds: Set<string> | null, sentAt: string | null = null) {
  const bid = { id: 'bid1', status: sentAt ? 'sent' : 'working', sent_at: sentAt, followup_days: null } as Bid
  const state = { archivedIds, items: [], loading: false, error: null, reload: vi.fn() }
  return renderToStaticMarkup(<MemoryRouter>
    <ReviewNotifications.Provider value={state}>
      <MarkProposalSent bid={bid} revision={revision} defaultDays={7} onSent={vi.fn()} />
    </ReviewNotifications.Provider>
  </MemoryRouter>)
}

describe('Mark as sent on signed proposals', () => {
  it('hides the action until the archive status is known and while this bid is archived', () => {
    expect(renderAction(null)).toBe('')
    expect(renderAction(new Set(['bid1']))).toBe('')
    expect(renderAction(new Set(['bid1']), '2026-12-01T12:00:00Z')).toBe('')
  })
  it('shows the action again when the bid is restored, even with other bids archived', () => {
    expect(renderAction(new Set(['bid2']))).toContain('Mark as sent')
  })
  it('keeps the read-only sent history link on an archived bid', () => {
    const html = renderAction(new Set(['bid1']), '2026-12-11T12:00:00Z')
    expect(html).toContain('/bids/bid1#follow-ups')
    expect(html).not.toContain('Mark as sent')
  })
})
