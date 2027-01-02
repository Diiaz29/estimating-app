import { useEffect, useState, type ReactNode } from 'react'
import { LOGO_URL } from '../lib/branding'
import ShopScene from './ShopScene'
import '../front-door.css'

const ROOMY = '(min-width: 1000px) and (min-height: 600px)'

/** The page behind signing in: one card with the logo, with the shop at work beside it where there is room.
 * It sits outside the page layout, so it carries the light and dark setting itself. */
export default function FrontDoor({ title, children }: { title: string; children: ReactNode }) {
  const [logoOk, setLogoOk] = useState(true)
  const [dark] = useState(() => localStorage.getItem('theme') === 'dark')
  const [roomy, setRoomy] = useState(() => matchMedia(ROOMY).matches)
  useEffect(() => {
    const room = matchMedia(ROOMY), change = () => setRoomy(room.matches)
    room.addEventListener('change', change)
    return () => room.removeEventListener('change', change)
  }, [])
  return <div className={`zaid-login zaid-app ${dark ? 'dark' : ''}`}>
    <main className="login-content">
      <div className="login-card">
        <div className="login-brand">
          {logoOk && LOGO_URL ? <img src={LOGO_URL} alt="ZAID Millwork" onError={() => setLogoOk(false)} /> : <span>ZAID Millwork</span>}
        </div>
        <h1>{title}</h1>
        {children}
        <p className="login-policy"><a href="/privacy.html" target="_blank" rel="noopener">Privacy policy</a></p>
      </div>
    </main>
    {roomy && <ShopScene act="won" />}
  </div>
}
