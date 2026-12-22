import type { BidCustomer } from './types'

export function suggestedWinner(links: BidCustomer[]) {
  const winners = links.filter(link => link.won_through)
  return links.length === 1 ? links[0].customer_id : winners.length === 1 ? winners[0].customer_id : ''
}

// Save the entire winner selection in one statement so a failed request
// cannot clear a previous winner without assigning its replacement.
export function winnerRows(bidId: string, links: BidCustomer[], winner: string) {
  if (!winner) throw new Error('Choose a winning contractor.')
  const ids = new Set(links.map(link => link.customer_id))
  ids.add(winner)
  return Array.from(ids, customer_id => ({ bid_id: bidId, customer_id, won_through: customer_id === winner }))
}
