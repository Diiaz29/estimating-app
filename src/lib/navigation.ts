export type MenuIcon = 'home' | 'register' | 'briefcase' | 'calendar' | 'clock' | 'cart' | 'building'
export interface MenuPage { to: string; label: string }
export interface MenuItem { label: string; icon: MenuIcon; pages: MenuPage[] }

/** The main menu. An item with several pages opens the first one and shows the rest as tabs. */
export function mainMenu({ isAdmin, isOffice, changeList }: { isAdmin: boolean; isOffice: boolean; changeList: boolean }): MenuItem[] {
  return [
    { label: 'Today', icon: 'home', pages: [{ to: '/', label: 'Today' }] },
    { label: 'Bids', icon: 'register', pages: [{ to: '/bids', label: 'Bids' }] },
    { label: 'Jobs', icon: 'briefcase', pages: [{ to: '/jobs', label: 'Jobs' }] },
    { label: 'Calendar', icon: 'calendar', pages: [{ to: '/schedule', label: 'Calendar' }] },
    { label: 'Time', icon: 'clock', pages: [{ to: '/time', label: 'Time' }] },
    { label: 'Purchasing', icon: 'cart', pages: [
      { to: '/material-orders', label: 'Material orders' },
      { to: '/material-orders?section=inventory', label: 'Shop inventory' },
      { to: '/receipts', label: 'Receipts' },
    ] },
    { label: 'Company', icon: 'building', pages: [
      { to: '/contractors', label: 'Contractors' },
      // office never touches the pricing libraries
      ...(isOffice ? [] : [{ to: '/libraries', label: 'Libraries' }]),
      ...(isAdmin ? [{ to: '/reports', label: 'Reports' }, { to: '/team', label: 'Team' }, { to: '/settings', label: 'Settings' }] : []),
      ...(changeList ? [{ to: '/changes', label: 'Notes & plans' }] : []),
    ] },
  ]
}

function covers(page: string, pathname: string) {
  return page === '/' ? pathname === '/' : pathname === page || pathname.startsWith(`${page}/`)
}

/** Which menu item and page a location belongs to. Won projects count as Jobs. */
export function currentPlace(menu: MenuItem[], pathname: string, search = '', isJob = false) {
  const path = isJob ? '/jobs' : pathname
  const section = new URLSearchParams(search).get('section')
  for (const item of menu) {
    const matches = item.pages.filter(page => covers(page.to.split('?')[0], path))
    if (!matches.length) continue
    const exact = matches.find(page => new URLSearchParams(page.to.split('?')[1] ?? '').get('section') === section)
    return { item, page: exact ?? matches[0] }
  }
  return null
}
