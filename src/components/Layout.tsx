import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom'
import { signOut, useAuth } from '../lib/auth'
import { LOGO_URL } from '../lib/branding'
import { supabase } from '../lib/supabase'
import { inDemo } from '../lib/demo'
import type { Role } from '../lib/types'
import { useMenuCounts } from '../lib/useMenuCounts'
import UiIcon from './UiIcon'
import SaveStatus, { SaveFailed } from './SaveStatus'
import { profileName } from '../lib/profileName'
import { canUseChangeList } from '../lib/changeListAccess'
import { computerOnlyPage, currentPlace, mainMenu, phoneMenu, shopDetour, shopMenu, shopPhoneMenu } from '../lib/navigation'
import { setFullVersion, useVersion } from '../lib/phone'
import { matchStatusBar } from '../lib/nativeApp'
import { playIcon } from '../lib/iconMotion'
import { useEntrance } from '../lib/useEntrance'
import { useLiquidTabs } from '../lib/useLiquidTabs'
import ComputerOnly from './ComputerOnly'
import '../phone.css'
import '../today.css'
import Confetti from './Confetti'
import PhoneApp from './PhoneApp'
import { BidReviewNotificationsProvider, ReviewNotificationBadge } from './BidReviewNotifications'
import { ProjectNavigationProvider, useProjectNavigation } from './ProjectNavigation'

const pageTitles: Record<string, string> = {
  '/': 'Dashboard',
  '/bids': 'Your bids',
  '/jobs': 'Jobs',
  '/schedule': 'Calendar',
  '/time': 'Time',
  '/receipts': 'Receipts',
  '/material-orders': 'Material orders',
  '/contractors': 'Contractors & clients',
  '/libraries': 'Libraries',
  '/libraries/hardware': 'Libraries',
  '/libraries/finishes': 'Libraries',
  '/libraries/assemblies': 'Libraries',
  '/finances': 'Accounting',
  '/quickbooks': 'Accounting',
  '/reports': 'Reports',
  '/settings': 'Settings',
  '/team': 'Team',
  '/account': 'My profile',
  '/changes': 'Notes & plans',
  '/more': 'More',
}

export interface ShellContext { dark: boolean; toggleTheme: () => void }

export default function Layout() {
  return <BidReviewNotificationsProvider><ProjectNavigationProvider><WorkspaceLayout /></ProjectNavigationProvider></BidReviewNotificationsProvider>
}

function WorkspaceLayout() {
  const { session, profile, isAdmin, isOffice, isShop, realRole, viewAs, setViewAs } = useAuth()
  const version = useVersion()
  const phone = version === 'phone'
  const changeList = canUseChangeList(session?.user.id)
  const shopPhone = phone && isShop
  const menu = isShop ? phone ? shopPhoneMenu() : shopMenu() : phone ? phoneMenu({ changeList, isAdmin }) : mainMenu({ isAdmin, isOffice, changeList })
  const { pathname, search } = useLocation()
  const counts = useMenuCounts(!phone && !isShop, pathname)
  const { isJob } = useProjectNavigation()
  const place = currentPlace(menu, pathname, search, isJob)
  const detour = isShop ? shopDetour(pathname, search, phone) : null
  const computerOnly = phone ? computerOnlyPage(pathname, search) : null
  const [menuIsOpen, setMenuOpen] = useState(false)
  const menuOpen = menuIsOpen && !phone
  const [accountOpen, setAccountOpen] = useState(false)
  const accountArea = useRef<HTMLDivElement>(null)
  const accountButton = useRef<HTMLButtonElement>(null)
  useEffect(() => { setAccountOpen(false) }, [pathname])
  useEffect(() => {
    if (!accountOpen) return
    function dismiss(event: PointerEvent) {
      if (!accountArea.current?.contains(event.target as Node)) setAccountOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [accountOpen])
  const drawer = useRef<HTMLElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const wasDrawerOpen = useRef(false)
  useEffect(() => {
    if (menuOpen) {
      drawer.current?.querySelector<HTMLElement>('a[aria-current="page"], button')?.focus()
    } else if (wasDrawerOpen.current) {
      menuButton.current?.focus()
    }
    wasDrawerOpen.current = menuOpen
  }, [menuOpen])
  function handleDrawerKey(event: KeyboardEvent<HTMLElement>) {
    if (!menuOpen) return
    if (event.key === 'Escape') {
      event.preventDefault()
      setMenuOpen(false)
    } else if (event.key === 'Tab') {
      const controls = Array.from(drawer.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), select:not(:disabled)') ?? []).filter(control => control.getClientRects().length > 0)
      if (!controls?.length) return
      const first = controls[0], last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
  }
  // The plan viewer needs the whole screen, so its menu folds away. The calendar only needs the width beside the menu.
  const fullWidth = pathname.endsWith('/plans/room')
  const wide = fullWidth || pathname === '/schedule'

  const main = useRef<HTMLElement>(null)
  useEntrance(main, pathname)
  useLiquidTabs(main)

  // phone tab strip: keep the active tab in view
  const tabStrip = useRef<HTMLElement>(null)
  useEffect(() => {
    tabStrip.current?.querySelector('a[aria-current="page"]')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [pathname])

  // logo replaces the text name when one is uploaded; onError falls back to text
  const [logoOk, setLogoOk] = useState(true)
  const [companyName, setCompanyName] = useState('')
  useEffect(() => {
    supabase
      ?.from('text_settings')
      .select('value')
      .eq('key', 'company_name')
      .single()
      .then(({ data }) => {
        if (data) setCompanyName(data.value)
      })
  }, [])

  const [theme, setTheme] = useState<'light' | 'dark'>(
    () => (localStorage.getItem('theme') === 'dark' ? 'dark' : 'light'),
  )
  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    localStorage.setItem('theme', next)
  }
  const dark = theme === 'dark'
  useEffect(() => { matchStatusBar(dark) }, [dark])

  const currentPage = place?.page.label ?? 'Project workspace'
  const pageTitle = place?.page.label === 'Shop inventory' ? 'Shop inventory' : shopPhone && !pathname.startsWith('/bids/') ? place?.page.label : pageTitles[pathname.replace(/\/$/, '') || '/']
  const accountName = profile ? profileName(profile) : session?.user.email ?? 'My profile'
  const initials = [profile?.first_name?.[0], profile?.last_name?.[0]].filter(Boolean).join('').toUpperCase() || accountName[0]?.toUpperCase()

  return (
    <div className={`zaid-app workspace-shell min-h-svh bg-slate-100 print:bg-white ${phone ? pageTitle ? 'phone-mode' : 'phone-mode phone-untitled' : ''} ${pageTitle ? 'workspace-title-in-header' : ''} ${dark ? 'dark' : ''} ${menuOpen ? 'workspace-menu-open' : ''} ${pathname === '/' ? 'is-today' : ''} ${pathname.startsWith('/bids/') ? 'is-project' : ''} ${fullWidth ? 'workspace-plan-room' : ''} ${pathname.endsWith('/plans/room') ? 'workspace-edge-to-edge' : ''}`}>
      <Confetti />
      <PhoneApp />
      {menuOpen && <button className="workspace-backdrop print:hidden" tabIndex={-1} aria-label="Close workspace navigation" onClick={() => setMenuOpen(false)} />}
      <aside id="workspace-navigation" ref={drawer} role={menuOpen ? 'dialog' : undefined} aria-modal={menuOpen || undefined} onKeyDown={handleDrawerKey} className="workspace-sidebar print:hidden" aria-label="Workspace navigation">
        <button className="workspace-drawer-close" aria-label="Close workspace navigation" onClick={() => setMenuOpen(false)}>Close</button>
        <NavLink to="/" title={menu[0].label} className="workspace-brand" onClick={() => setMenuOpen(false)}>
          {logoOk && LOGO_URL ? <img src={LOGO_URL} alt={companyName || 'Company logo'} onError={() => setLogoOk(false)} /> : <span>{companyName}</span>}
        </NavLink>
        <nav ref={tabStrip} aria-label="Workspace pages">
          {menu.map(item => {
            const isActive = place?.item === item
            const count = counts[item.label]
            return <Fragment key={item.label}>
              {item.group && <p className="workspace-menu-group">{item.group}</p>}
              <Link to={item.pages[0].to} aria-current={isActive ? 'page' : undefined} onClick={event => { playIcon(event.currentTarget); setMenuOpen(false) }}><UiIcon name={item.icon} /><span>{item.label}</span>{item.label === 'Dashboard' && <ReviewNotificationBadge />}{count && count.n > 0 && <span className="workspace-menu-count" title={count.what} aria-label={count.what}>{count.n}</span>}</Link>
            </Fragment>
          })}
        </nav>
        <div ref={accountArea} className="workspace-account" onKeyDown={event => {
          if (event.key === 'Escape' && accountOpen) {
            event.preventDefault()
            event.stopPropagation()
            setAccountOpen(false)
            accountButton.current?.focus()
          }
        }}>
          {accountOpen && <div id="workspace-account-options" className="workspace-account-options" aria-label="Account options">
            <NavLink to="/account" onClick={() => setMenuOpen(false)}>My profile</NavLink>
            <button onClick={toggleTheme}><UiIcon name="contrast" />{dark ? 'Switch to light mode' : 'Switch to dark mode'}</button>
            <button onClick={() => void signOut()}>Sign out</button>
          </div>}
          <NavLink to="/account" className="workspace-account-identity" title="My profile" onClick={() => setMenuOpen(false)}>
            <span className="workspace-account-avatar" aria-hidden="true">{initials}</span>
            <span className="workspace-account-name"><strong>{accountName}</strong><small>{realRole}</small></span>
          </NavLink>
          <button ref={accountButton} className="workspace-account-toggle" aria-label="Account options" aria-expanded={accountOpen} aria-controls="workspace-account-options" onClick={event => { playIcon(event.currentTarget); setAccountOpen(!accountOpen) }}><UiIcon name="gear" /></button>
        </div>
      </aside>
      <header inert={menuOpen} className="zaid-header workspace-context sticky top-0 z-20 bg-white print:hidden">
        <div className="workspace-context-inner">
          <button ref={menuButton} className={`workspace-menu-button ${fullWidth ? 'workspace-menu-always' : ''}`} aria-label={menuOpen ? 'Close workspace navigation' : 'Open workspace navigation'} aria-expanded={menuOpen} aria-controls="workspace-navigation" onClick={() => setMenuOpen(!menuOpen)}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg></button>
          <div className="workspace-context-label">{pageTitle ? <h1 className="workspace-page-title">{pageTitle}</h1> : <span>{currentPage}</span>}</div>
          <div className="zaid-header-tools ml-auto flex items-center gap-3">
            {inDemo && <span className="demo-tag">Demo<span className="sr-only">, made-up jobs only</span></span>}
            <SaveStatus />
            {version === 'full-on-phone' && <button type="button" className="index-secondary" onClick={() => setFullVersion(false)}>Phone version</button>}
            {/* Previewing a role is computer work, but never leave someone stuck in one. */}
            {phone && viewAs && <button type="button" className="index-secondary" onClick={() => setViewAs(null)}>Stop viewing as {viewAs}</button>}
            {realRole === 'admin' && !phone && (
              <label className="flex items-center gap-1.5" title="Preview the app as another role (screen only — you keep your admin powers)">
                <span className="hidden font-mono text-[10px] uppercase tracking-wider text-slate-400 sm:inline">view as</span>
                <select
                  value={viewAs ?? 'admin'}
                  onChange={(e) => setViewAs(e.target.value === 'admin' ? null : (e.target.value as Role))}
                  className={`rounded-md border px-1.5 py-1 text-xs ${
                    viewAs ? 'border-violet-500 bg-violet-50 text-violet-800 font-semibold' : 'border-slate-300 text-slate-600'
                  }`}
                >
                  <option value="admin">admin</option>
                  <option value="estimator">estimator</option>
                  <option value="pm">pm</option>
                  <option value="office">office</option>
                  <option value="viewer">viewer</option>
                  <option value="shop">shop</option>
                </select>
              </label>
            )}
          </div>
        </div>
      </header>
      <main ref={main} inert={menuOpen} className={`zaid-main workspace-main mx-auto px-4 py-6 ${wide ? 'max-w-none' : 'max-w-6xl'}`}>
        {place && place.item.pages.length > 1 && !(phone && (place.item.label === 'More' || !pageTitle)) && <nav className="workspace-section-tabs print:hidden" aria-label={`${place.item.label} pages`}>
          {place.item.pages.map(page => <Link key={page.to} to={page.to} aria-current={page === place.page ? 'page' : undefined}>{page.label}</Link>)}
        </nav>}
        {detour ? <Navigate to={detour} replace /> : computerOnly && !pathname.startsWith('/bids/') ? <ComputerOnly page={computerOnly} /> : <Outlet context={{ dark, toggleTheme } satisfies ShellContext} />}
        <SaveFailed />
      </main>
      {phone && <nav className="phone-bar print:hidden" aria-label="Main pages">
        {menu.map(item => <Link key={item.label} to={item.pages[0].to} aria-current={place?.item === item ? 'page' : undefined} onClick={event => playIcon(event.currentTarget)}>
          <UiIcon name={item.icon} /><span>{item.label}</span>{item.label === 'Dashboard' && <ReviewNotificationBadge />}
        </Link>)}
      </nav>}
    </div>
  )
}
