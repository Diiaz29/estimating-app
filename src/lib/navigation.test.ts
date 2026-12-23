import { describe, expect, it } from 'vitest'
import { currentPlace, mainMenu, projectTabs } from './navigation'

const menu = (role: Partial<Parameters<typeof mainMenu>[0]> = {}) => mainMenu({ isAdmin: false, isOffice: false, changeList: false, ...role })
const company = (items: ReturnType<typeof mainMenu>) => items.find(i => i.label === 'Company')!.pages.map(p => p.label)

describe('main menu', () => {
  it('has the same seven items for everyone', () => {
    for (const items of [menu(), menu({ isAdmin: true }), menu({ isOffice: true })]) {
      expect(items.map(i => i.label)).toEqual(['Today', 'Bids', 'Jobs', 'Calendar', 'Time', 'Purchasing', 'Company'])
    }
  })
  it('keeps admin pages and libraries limited to the same roles as before', () => {
    expect(company(menu())).toEqual(['Contractors', 'Libraries'])
    expect(company(menu({ isOffice: true }))).toEqual(['Contractors'])
    expect(company(menu({ isAdmin: true }))).toEqual(['Contractors', 'Libraries', 'Reports', 'Team', 'Settings'])
    expect(company(menu({ changeList: true }))).toContain('Notes & plans')
  })
  it('finds the item for nested pages, query sections and won projects', () => {
    const items = menu({ isAdmin: true })
    const at = (...args: [string, string?, boolean?]) => { const p = currentPlace(items, ...args); return p && [p.item.label, p.page.label] }
    expect(at('/')).toEqual(['Today', 'Today'])
    expect(at('/libraries/assemblies/12')).toEqual(['Company', 'Libraries'])
    expect(at('/material-orders', '?job=1')).toEqual(['Purchasing', 'Material orders'])
    expect(at('/material-orders', '?section=inventory')).toEqual(['Purchasing', 'Shop inventory'])
    expect(at('/bids/9/estimate')).toEqual(['Bids', 'Bids'])
    expect(at('/bids/9/estimate', '', true)).toEqual(['Jobs', 'Jobs'])
    expect(at('/account')).toBeNull()
  })
})

describe('project tabs', () => {
  const at = (path: string, role: Partial<Parameters<typeof projectTabs>[0]> = {}) => projectTabs({ base: '/bids/9', pathname: `/bids/9${path}`, isJob: false, isAdmin: false, isOffice: false, ...role })
  const labels = (result: ReturnType<typeof at>) => result.tabs.map(t => t.label)
  it('shows four tabs while bidding and adds production and costs once won', () => {
    expect(labels(at('', { isAdmin: true }))).toEqual(['Details', 'Estimate', 'Proposal', 'Plans'])
    expect(labels(at('', { isAdmin: true, isJob: true }))).toEqual(['Details', 'Estimate', 'Proposal', 'Plans', 'Production', 'Costs'])
  })
  it('names a group after its only page', () => {
    expect(labels(at('', { isOffice: true, isJob: true }))).toEqual(['Details', 'Proposal', 'Plans', 'Field', 'Actuals'])
  })
  it('keeps every page a role had before, and gives it no new ones', () => {
    const pages = (role: object) => at('', { isJob: true, ...role }).tabs.flatMap(t => t.pages.map(p => p.label))
    expect(pages({})).toEqual(['Details', 'Estimate', 'Proposal', 'Plans', 'Schedule', 'Order sheet', 'Field'])
    expect(pages({ isOffice: true })).toEqual(['Details', 'Proposal', 'Plans', 'Field', 'Actuals'])
    expect(pages({ isAdmin: true })).toEqual(['Details', 'Estimate', 'Proposal', 'Plans', 'Schedule', 'Order sheet', 'Field', 'Budget', 'Actuals'])
    expect(at('', { isAdmin: true }).early.map(p => p.label)).toEqual(['Schedule', 'Order sheet', 'Field', 'Budget', 'Actuals'])
  })
  it('shows a hidden group while someone is on one of its pages', () => {
    const result = at('/field/report/3')
    expect(labels(result)).toEqual(['Details', 'Estimate', 'Proposal', 'Plans', 'Production'])
    expect(result.page?.label).toBe('Field')
  })
  it('highlights the estimate for its math, revisions and change orders', () => {
    for (const path of ['/math', '/revisions/4', '/co/2', '/estimate']) expect(at(path).tab?.label).toBe('Estimate')
    expect(at('/').tab?.label).toBe('Details')
    expect(at('/plans/room').tab?.label).toBe('Plans')
  })
})
