import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import AdminPage from './AdminPage'

const auth = vi.hoisted(() => ({ isAdmin: false }))
vi.mock('../lib/auth', () => ({ useAuth: () => auth }))

describe('AdminPage', () => {
  it('never mounts the page for anyone who is not an admin', () => {
    auth.isAdmin = false
    const Secret = () => { throw new Error('Profit page mounted') }
    expect(renderToStaticMarkup(<AdminPage><Secret /></AdminPage>)).toContain('Admins only')
  })
  it('shows the page to admins', () => {
    auth.isAdmin = true
    expect(renderToStaticMarkup(<AdminPage><p>Projected profit</p></AdminPage>)).toBe('<p>Projected profit</p>')
  })
})
