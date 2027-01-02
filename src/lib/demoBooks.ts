import type { Books } from './finances'
import { parseDay, toDay } from './schedule'

/** Made-up QuickBooks figures for the demo, dated around today. Job ids match quickbooks_job_links in supabase/demo/seed.sql. */
export function demoBooks(year: number, today: string): Books {
  const start = parseDay(today)
  const day = (days: number) => toDay(new Date(start.getFullYear(), start.getMonth(), start.getDate() + days))
  const thisYear = Number(today.slice(0, 4))
  const months = [41, 38, 52, 47, 55, 61, 58, 49, 63, 57, 44, 51].slice(0, year < thisYear ? 12 : Number(today.slice(5, 7)))
  const job = (id: string, name: string, customer: string, invoiced: number, paid: number, costs: [string, string, number][]) => ({
    id, name, customer, invoiced, paid, income: invoiced, profit: invoiced - costs.reduce((sum, [, , amount]) => sum + amount, 0),
    costs: costs.map(([vendor, note, amount], n) => ({ id: `${id}-cost-${n + 1}`, date: day(-12 - n * 9), vendor, note, amount, account: 'Supplies & Materials' })),
  })
  return {
    asOf: today, year,
    banks: [{ id: 'demo-operating', name: 'Operating', last4: '0001', amount: 48210.35, operating: true }, { id: 'demo-savings', name: 'Savings', last4: '0002', amount: 25000 }],
    cards: [{ id: 'demo-card', name: 'Amex', last4: '0001', amount: 6384.12 }],
    months: months.map((income, n) => ({ month: `${year}-${String(n + 1).padStart(2, '0')}`, income: income * 1000, profit: Math.round(income * (210 + (n % 4) * 25)) })),
    jobs: [
      job('demo-8', 'Willow Creek Library', 'Brightwater General', 17528, 17528, [['Example Supply', 'Sheet goods', 3240.55], ['Sample Hardware', 'Hinges and slides', 612.4]]),
      job('demo-9', 'Copper Kettle Cafe', 'Cedar & Main Construction', 7755, 0, [['Example Supply', 'Laminate', 1318.2]]),
      job('demo-10', 'Eastfield Fire Station 4', 'Northgate Builders', 28668, 14334, [['Example Supply', 'Sheet goods', 5120.75], ['Mock Freight', 'Delivery', 385]]),
      job('demo-11', 'Parkway Orthodontics', 'Lakeline Dental Group', 17914, 17914, [['Example Supply', 'Sheet goods', 4210]]),
    ],
    quietJobs: [],
    invoices: [
      { number: '1042', job: 'Copper Kettle Cafe', customer: 'Cedar & Main Construction', amount: 7755, due: day(-6) },
      { number: '1045', job: 'Eastfield Fire Station 4', customer: 'Northgate Builders', amount: 14334, due: day(9) },
    ],
    payments: [{ date: day(-5), customer: 'Brightwater General', amount: 17528 }, { date: day(-24), customer: 'Northgate Builders', amount: 14334 }, { date: day(-41), customer: 'Lakeline Dental Group', amount: 17914 }],
    quotes: [{ number: 'Q-311', name: 'Halvorsen Contracting', amount: 4200, sent: day(-38), expired: true }],
    charges: [
      { id: 'demo-charge-1', date: day(-3), vendor: 'Example Supply', note: 'Willow Creek laminate', amount: 842.16, account: 'Supplies & Materials' },
      { id: 'demo-charge-2', date: day(-7), vendor: 'Sample Hardware', note: 'Drawer slides', amount: 231.4, account: 'Supplies & Materials' },
      { id: 'demo-charge-3', date: day(-10), vendor: 'Mock Fuel', note: '', amount: 96.4, account: 'Vehicle Gas & Fuel' },
      { id: 'demo-charge-4', date: day(-15), vendor: 'Sample Software', note: 'Monthly plan', amount: 120, account: 'Memberships & Subscriptions' },
    ],
    spending: [{ name: 'Supplies & Materials', amount: 86420 }, { name: 'Contract Labor', amount: 31250 }, { name: 'Vehicle Gas & Fuel', amount: 9840 }, { name: 'Small Tools & Equipment', amount: 6120 }, { name: 'Repairs & Maintenance', amount: 3475 }, { name: 'Memberships & Subscriptions', amount: 1440 }],
  }
}
