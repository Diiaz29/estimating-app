import { Link, Navigate, useOutletContext } from 'react-router-dom'
import type { ShellContext } from '../components/Layout'
import UiIcon from '../components/UiIcon'
import { signOut, useAuth } from '../lib/auth'
import { canUseChangeList } from '../lib/changeListAccess'
import { mainMenu, phoneMenu, shopPhoneMenu } from '../lib/navigation'
import { setFullVersion, usePhone } from '../lib/phone'

/** Everything on the phone that is not in the bottom bar. */
export default function More() {
  const phone = usePhone()
  const { session, isAdmin, isOffice, isShop } = useAuth()
  const { dark, toggleTheme } = useOutletContext<ShellContext>()
  if (!phone) return <Navigate to="/" replace />
  const changeList = canUseChangeList(session?.user.id)
  const pages = (isShop ? shopPhoneMenu() : phoneMenu({ changeList, isAdmin })).at(-1)!.pages.slice(1)
  const onPhone = new Set(phoneMenu({ changeList, isAdmin }).flatMap(item => item.pages.map(page => page.to)))
  const onComputer = mainMenu({ isAdmin, isOffice, changeList }).flatMap(item => item.pages).filter(page => !onPhone.has(page.to)).map(page => page.label)

  return <div className="phone-more">
    <ul>{pages.map(page => <li key={page.to}><Link to={page.to}>{page.label}<UiIcon name="right" /></Link></li>)}</ul>
    <ul>
      <li><button type="button" onClick={toggleTheme}>{dark ? 'Switch to light mode' : 'Switch to dark mode'}</button></li>
      <li><button type="button" onClick={() => void signOut()}>Sign out</button></li>
    </ul>
    {!isShop && <section>
      <h2>On the computer</h2>
      <p>Pricing, printing and setup are left to the computer: editing estimates, sending proposals{onComputer.length > 0 && `, ${onComputer.join(', ')}`}{isAdmin || isOffice ? ', and job costs' : ''}.</p>
      <button type="button" className="index-secondary" onClick={() => setFullVersion(true)}>Open full version</button>
    </section>}
  </div>
}
