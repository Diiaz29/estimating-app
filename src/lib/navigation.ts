export type MenuIcon = 'more' | 'home' | 'register' | 'briefcase' | 'calendar' | 'clock' | 'receipt' | 'cart' | 'building' | 'truck' | 'chart'
export interface MenuPage { to: string; label: string }
/** `group` starts a titled section of the side menu. */
export interface MenuItem { label: string; icon: MenuIcon; pages: MenuPage[]; group?: string }

/** The main menu. An item with several pages opens the first one and shows the rest as tabs. */
export function mainMenu({ isAdmin, isOffice, changeList }: { isAdmin: boolean; isOffice: boolean; changeList: boolean }): MenuItem[] {
  return [
    { label: 'Dashboard', icon: 'home', pages: [{ to: '/', label: 'Dashboard' }] },
    { label: 'Bids', group: 'Work', icon: 'register', pages: [{ to: '/bids', label: 'Bids' }] },
    { label: 'Jobs', icon: 'briefcase', pages: [{ to: '/jobs', label: 'Jobs' }] },
    { label: 'Calendar', icon: 'calendar', pages: [{ to: '/schedule', label: 'Calendar' }] },
    { label: 'Time', icon: 'clock', pages: [{ to: '/time', label: 'Time' }] },
    // Cash, profit and what customers owe are for admins only.
    ...(isAdmin ? [{ label: 'Accounting', group: 'Financials', icon: 'chart' as const, pages: [{ to: '/finances', label: 'Accounting' }] }] : []),
    { label: 'Receipts', ...(isAdmin ? {} : { group: 'Financials' }), icon: 'receipt', pages: [{ to: '/receipts', label: 'Receipts' }] },
    { label: 'Purchasing', icon: 'cart', pages: [
      { to: '/material-orders', label: 'Material orders' },
      { to: '/material-orders?section=inventory', label: 'Shop inventory' },
    ] },
    { label: 'Company', group: 'Office', icon: 'building', pages: [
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

export interface ProjectTab { label: string; pages: MenuPage[] }

/** Tabs inside one bid or job. Production and Costs join once the work is won,
 * and stay reachable earlier through `early` for anyone who needs them. */
export function projectTabs({ base, pathname, isJob, isAdmin, isOffice }: { base: string; pathname: string; isJob: boolean; isAdmin: boolean; isOffice: boolean }) {
  // office sets up bids and handles paperwork — no estimating, ordering, or scheduling tabs
  const single = (label: string, to: string): ProjectTab => ({ label, pages: [{ to, label }] })
  const bidding = [
    single('Details', base),
    ...(isOffice ? [] : [single('Estimate', `${base}/estimate`)]),
    single('Proposal', `${base}/proposal`),
    single('Plans', `${base}/plans`),
  ]
  // a group of one is just that page
  const group = (label: string, pages: MenuPage[]): ProjectTab => ({ label: pages.length === 1 ? pages[0].label : label, pages })
  const building: ProjectTab[] = [
    group('Production', [
      ...(isOffice ? [] : [{ to: `${base}/order`, label: 'Order sheet' }]),
      { to: `${base}/field`, label: 'Field' },
    ]),
    ...(isAdmin || isOffice ? [single('Costs', `${base}/actuals`)] : []),
  ]
  const early = isJob ? [] : building.flatMap(tab => tab.pages)
  const tabs = [...bidding, ...building.filter(tab => isJob || tab.pages.some(page => covers(page.to, pathname)))]
  // Pages without a tab of their own belong to the estimate they came from.
  const path = /\/(math|revisions|co)(\/|$)/.test(pathname.slice(base.length)) ? `${base}/estimate` : pathname.replace(/\/$/, '')
  const inside = (page: MenuPage) => page.to === base ? path === base : covers(page.to, path)
  const tab = tabs.find(t => t.pages.some(inside)) ?? null
  return { tabs, tab, page: tab?.pages.find(inside) ?? null, early }
}

/** The phone's bottom bar. Everything else someone needs on the go is under More. */
export function phoneMenu({ changeList, isAdmin = false }: { changeList: boolean; isAdmin?: boolean }): MenuItem[] {
  return [
    { label: 'Dashboard', icon: 'home', pages: [{ to: '/', label: 'Dashboard' }] },
    { label: 'Jobs', icon: 'briefcase', pages: [{ to: '/jobs', label: 'Jobs' }, { to: '/bids', label: 'Bids' }] },
    { label: 'Calendar', icon: 'calendar', pages: [{ to: '/schedule', label: 'Calendar' }] },
    { label: 'Time', icon: 'clock', pages: [{ to: '/time', label: 'Time' }] },
    { label: 'Receipts', icon: 'receipt', pages: [{ to: '/receipts', label: 'Receipts' }] },
    { label: 'More', icon: 'more', pages: [
      { to: '/more', label: 'More' },
      ...(isAdmin ? [{ to: '/finances', label: 'Accounting' }] : []),
      { to: '/material-orders', label: 'Material orders' },
      { to: '/contractors', label: 'Contractors' },
      ...(changeList ? [{ to: '/changes', label: 'Notes & plans' }] : []),
      { to: '/account', label: 'My profile' },
    ] },
  ]
}

/** The shop's phone: what to build, hours and what is arriving. Nothing with a price on it. */
export function shopPhoneMenu(): MenuItem[] {
  return [
    { label: 'Jobs', icon: 'briefcase', pages: [{ to: '/jobs', label: 'Jobs' }] },
    { label: 'Hours', icon: 'clock', pages: [{ to: '/time', label: 'Hours' }] },
    { label: 'Deliveries', icon: 'truck', pages: [{ to: '/material-orders', label: 'Deliveries' }] },
    { label: 'More', icon: 'more', pages: [
      { to: '/more', label: 'More' },
      { to: '/schedule', label: 'Calendar' },
      { to: '/account', label: 'My profile' },
    ] },
  ]
}

/** The shop's menu on a computer. Nothing with a price on it. */
export function shopMenu(): MenuItem[] {
  return [
    { label: 'Jobs', icon: 'briefcase', pages: [{ to: '/jobs', label: 'Jobs' }] },
    { label: 'Calendar', icon: 'calendar', pages: [{ to: '/schedule', label: 'Calendar' }] },
    { label: 'Time', icon: 'clock', pages: [{ to: '/time', label: 'Time' }] },
    { label: 'Purchasing', icon: 'cart', pages: [
      { to: '/material-orders', label: 'Material orders' },
      { to: '/material-orders?section=inventory', label: 'Shop inventory' },
    ] },
  ]
}

/** Where the shop goes instead of a page with prices, or one its phone leaves out. Null when the page is fine.
 * This keeps the screens simple. It is not what protects a price: the database does that. */
export function shopDetour(pathname: string, search = '', phone = false): string | null {
  const path = pathname.replace(/\/$/, '') || '/'
  const job = path.match(/^\/bids\/[^/]+/)?.[0]
  if (job) {
    if (!phone && path.startsWith(`${job}/field/report/`)) return null
    return [job, `${job}/plans`, `${job}/plans/room`, `${job}/field`].includes(path) ? null : job
  }
  if (phone && path === '/material-orders' && new URLSearchParams(search).get('section') === 'inventory') return path
  const pages = (phone ? shopPhoneMenu() : shopMenu()).flatMap(item => item.pages.map(page => page.to))
  return path === '/account' || pages.includes(path) ? null : '/jobs'
}

/** Tabs inside one job for the shop. Its phone shows only the photos of the Field page. */
export function shopTabs({ base, pathname, phone = false }: { base: string; pathname: string; phone?: boolean }) {
  const tabs: ProjectTab[] = [['Job', base], ['Plans', `${base}/plans`], [phone ? 'Photos' : 'Field', `${base}/field`]].map(([label, to]) => ({ label, pages: [{ to, label }] }))
  const path = pathname.replace(/\/$/, '')
  return { tabs, tab: tabs.find(t => t.pages[0].to === base ? path === base : covers(t.pages[0].to, path)) ?? null }
}

/** The name of a page the phone version leaves to the computer, or null when it is on the phone. */
export function computerOnlyPage(pathname: string, search = ''): string | null {
  const inside = pathname.match(/^\/bids\/[^/]+\/(order|actuals|math)(\/|$)/)
  if (inside) return { order: 'The order sheet', actuals: 'Job costs', math: 'The pricing math' }[inside[1]]!
  if (covers('/material-orders', pathname) && new URLSearchParams(search).get('section') === 'inventory') return 'Shop inventory'
  const page = [['/libraries', 'Libraries'], ['/reports', 'Reports'], ['/team', 'Team'], ['/settings', 'Settings']].find(([to]) => covers(to, pathname))
  return page?.[1] ?? null
}

/** Tabs inside one bid or job on a phone. */
export function phoneProjectTabs({ base, pathname, isJob, isOffice }: { base: string; pathname: string; isJob: boolean; isOffice: boolean }) {
  const { tabs } = projectTabs({ base, pathname: base, isJob: false, isAdmin: false, isOffice })
  if (isJob || covers(`${base}/field`, pathname)) tabs.push({ label: 'Field', pages: [{ to: `${base}/field`, label: 'Field' }] })
  const path = /\/(revisions|co)(\/|$)/.test(pathname.slice(base.length)) ? `${base}/estimate` : pathname.replace(/\/$/, '')
  const tab = tabs.find(t => t.pages[0].to === base ? path === base : covers(t.pages[0].to, path)) ?? null
  return { tabs, tab }
}
