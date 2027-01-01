import { describe, expect, it } from 'vitest'
import { computerOnlyPage, currentPlace, mainMenu, phoneMenu, phoneProjectTabs, projectTabs, shopDetour, shopMenu, shopPhoneMenu, shopTabs } from './navigation'

const menu = (role: Partial<Parameters<typeof mainMenu>[0]> = {}) => mainMenu({ isAdmin: false, isOffice: false, changeList: false, ...role })
const company = (items: ReturnType<typeof mainMenu>) => items.find(i => i.label === 'Company')!.pages.map(p => p.label)

describe('main menu', () => {
  it('has the same eight items for everyone, plus Accounting for admins only', () => {
    const everyone = ['Dashboard', 'Bids', 'Jobs', 'Calendar', 'Time', 'Receipts', 'Purchasing', 'Company']
    for (const items of [menu(), menu({ isOffice: true })]) expect(items.map(i => i.label)).toEqual(everyone)
    const admin = menu({ isAdmin: true })
    expect(admin.map(i => i.label)).toEqual([...everyone.slice(0, 5), 'Accounting', ...everyone.slice(5)])
    for (const items of [menu(), admin]) expect(items.filter(i => i.group === 'Financials')).toHaveLength(1)
  })
  it('offers Accounting on an admin phone and to nobody else', () => {
    const pages = (isAdmin?: boolean) => phoneMenu({ changeList: false, isAdmin }).flatMap(i => i.pages.map(p => p.to))
    expect(pages(true)).toContain('/finances')
    expect(pages()).not.toContain('/finances')
    expect(shopDetour('/finances')).toBe('/jobs')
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
    expect(at('/')).toEqual(['Dashboard', 'Dashboard'])
    expect(at('/libraries/assemblies/12')).toEqual(['Company', 'Libraries'])
    expect(at('/material-orders', '?job=1')).toEqual(['Purchasing', 'Material orders'])
    expect(at('/material-orders', '?section=inventory')).toEqual(['Purchasing', 'Shop inventory'])
    expect(at('/receipts')).toEqual(['Receipts', 'Receipts'])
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
    expect(labels(at('', { isOffice: true, isJob: true }))).toEqual(['Details', 'Proposal', 'Plans', 'Field', 'Costs'])
  })
  it('keeps every page a role had before, and gives it no new ones', () => {
    const pages = (role: object) => at('', { isJob: true, ...role }).tabs.flatMap(t => t.pages.map(p => p.label))
    expect(pages({})).toEqual(['Details', 'Estimate', 'Proposal', 'Plans', 'Order sheet', 'Field'])
    expect(pages({ isOffice: true })).toEqual(['Details', 'Proposal', 'Plans', 'Field', 'Costs'])
    expect(pages({ isAdmin: true })).toEqual(['Details', 'Estimate', 'Proposal', 'Plans', 'Order sheet', 'Field', 'Costs'])
    expect(at('', { isAdmin: true }).early.map(p => p.label)).toEqual(['Order sheet', 'Field', 'Costs'])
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

describe('phone version', () => {
  const bar = phoneMenu({ changeList: false })
  const at = (pathname: string, isJob = false, isOffice = false) => phoneProjectTabs({ base: '/bids/a', pathname, isJob, isOffice })

  it('has six places, and every page belongs to one', () => {
    expect(bar.map(i => i.label)).toEqual(['Dashboard', 'Jobs', 'Calendar', 'Time', 'Receipts', 'More'])
    expect(currentPlace(bar, '/bids/a')?.page.label).toBe('Bids')
    expect(currentPlace(bar, '/bids/a', '', true)?.page.label).toBe('Jobs')
    expect(currentPlace(bar, '/receipts')?.item.label).toBe('Receipts')
    expect(currentPlace(bar, '/material-orders')?.item.label).toBe('More')
    expect(currentPlace(bar, '/contractors/c')?.page.label).toBe('Contractors')
  })
  it('never offers a page it leaves to the computer', () => {
    for (const page of phoneMenu({ changeList: true }).flatMap(i => i.pages)) expect(computerOnlyPage(page.to)).toBeNull()
    for (const isOffice of [true, false]) for (const tab of at('/bids/a', true, isOffice).tabs) expect(computerOnlyPage(tab.pages[0].to)).toBeNull()
  })
  it('names the pages left to the computer', () => {
    expect(computerOnlyPage('/settings/overhead')).toBe('Settings')
    expect(computerOnlyPage('/libraries/assemblies/a')).toBe('Libraries')
    expect(computerOnlyPage('/material-orders', '?section=inventory')).toBe('Shop inventory')
    expect(computerOnlyPage('/material-orders')).toBeNull()
    expect(computerOnlyPage('/bids/a/order')).toBe('The order sheet')
    expect(computerOnlyPage('/bids/a/plans/room')).toBeNull()
  })
  it('keeps job tabs to what is used on site', () => {
    expect(at('/bids/a').tabs.map(t => t.label)).toEqual(['Details', 'Estimate', 'Proposal', 'Plans'])
    expect(at('/bids/a', true).tabs.map(t => t.label)).toEqual(['Details', 'Estimate', 'Proposal', 'Plans', 'Field'])
    expect(at('/bids/a', true, true).tabs.map(t => t.label)).not.toContain('Estimate')
    expect(at('/bids/a/revisions/r').tab?.label).toBe('Estimate')
    expect(at('/bids/a/plans/room').tab?.label).toBe('Plans')
    expect(at('/bids/a/field').tab?.label).toBe('Field')
  })
})

describe("the shop's phone", () => {
  it('has jobs, hours, deliveries and more', () => {
    expect(shopPhoneMenu().map(i => i.label)).toEqual(['Jobs', 'Hours', 'Deliveries', 'More'])
    expect(currentPlace(shopPhoneMenu(), '/bids/a/plans', '', true)?.item.label).toBe('Jobs')
    expect(currentPlace(shopPhoneMenu(), '/material-orders', '?job=a')?.item.label).toBe('Deliveries')
  })
  it('opens every page it offers', () => {
    for (const page of shopPhoneMenu().flatMap(i => i.pages)) expect(shopDetour(page.to, '', true)).toBeNull()
    for (const tab of shopTabs({ phone: true, base: '/bids/a', pathname: '/bids/a' }).tabs) expect(shopDetour(tab.pages[0].to, '', true)).toBeNull()
    expect(shopDetour('/bids/a/plans/room', '', true)).toBeNull()
  })
  it('skips pages with prices', () => {
    for (const page of ['estimate', 'proposal', 'revisions/r', 'co/c', 'actuals', 'math', 'order', 'field/report/r']) expect(shopDetour(`/bids/a/${page}`, '', true)).toBe('/bids/a')
    for (const page of ['/', '/bids', '/receipts', '/contractors/c', '/libraries', '/reports', '/nowhere']) expect(shopDetour(page, '', true)).toBe('/jobs')
    expect(shopDetour('/material-orders', '?section=inventory', true)).toBe('/material-orders')
  })
  it('knows which job tab is open', () => {
    expect(shopTabs({ phone: true, base: '/bids/a', pathname: '/bids/a/' }).tab?.label).toBe('Job')
    expect(shopTabs({ phone: true, base: '/bids/a', pathname: '/bids/a/plans/room' }).tab?.label).toBe('Plans')
    expect(shopTabs({ phone: true, base: '/bids/a', pathname: '/bids/a/field' }).tab?.label).toBe('Photos')
  })
})

describe("the shop's computer", () => {
  it('opens every page it offers', () => {
    for (const page of shopMenu().flatMap(i => i.pages)) expect(shopDetour(...page.to.split('?') as [string, string])).toBeNull()
    for (const page of ['', '/plans', '/plans/room', '/field', '/field/report/r']) expect(shopDetour(`/bids/a${page}`)).toBeNull()
    expect(shopTabs({ base: '/bids/a', pathname: '/bids/a/field' }).tab?.label).toBe('Field')
  })
  it('skips pages with prices', () => {
    for (const page of ['estimate', 'proposal', 'revisions/r', 'co/c', 'actuals', 'math', 'order']) expect(shopDetour(`/bids/a/${page}`)).toBe('/bids/a')
    for (const page of ['/', '/bids', '/receipts', '/contractors/c', '/libraries', '/libraries/assemblies/a', '/reports', '/settings', '/nowhere']) expect(shopDetour(page)).toBe('/jobs')
  })
})
