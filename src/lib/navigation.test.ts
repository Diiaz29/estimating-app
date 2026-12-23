import { describe, expect, it } from 'vitest'
import { currentPlace, mainMenu } from './navigation'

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
