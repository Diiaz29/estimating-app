import { NavLink, Outlet } from 'react-router-dom'
import '../records.css'
import '../libraries.css'

const TABS = [
  { to: '/libraries', label: 'Materials' },
  { to: '/libraries/hardware', label: 'Hardware' },
  { to: '/libraries/finishes', label: 'Finishes' },
  { to: '/libraries/assemblies', label: 'Assemblies' },
]

export default function LibrariesLayout() {
  return <>
    <nav className="index-tabs library-tabs" aria-label="Libraries">
      {TABS.map(({ to, label }) => <NavLink key={to} to={to} end={to === '/libraries'}>{label}</NavLink>)}
    </nav>
    <Outlet />
  </>
}
