import './fake'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../src/index.css'
import App from '../src/App'
import '../src/look.css'
import './control.css'

function Preview() {
  const [tone, setTone] = useState<'blue' | 'brown'>('brown')
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  useEffect(() => { document.documentElement.dataset.tone = tone }, [tone])
  const pick = (next: 'light' | 'dark') => { localStorage.setItem('theme', next); setTheme(next) }
  return <>
    <App key={theme} />
    <aside className="preview-control" aria-label="Preview choices">
      <span>Preview, made-up jobs</span>
      <div role="group" aria-label="Colors">
        <button aria-pressed={tone === 'brown'} onClick={() => setTone('brown')}>Brown</button>
        <button aria-pressed={tone === 'blue'} onClick={() => setTone('blue')}>Blue</button>
      </div>
      <div role="group" aria-label="Light or dark">
        <button aria-pressed={theme === 'light'} onClick={() => pick('light')}>Light</button>
        <button aria-pressed={theme === 'dark'} onClick={() => pick('dark')}>Dark</button>
      </div>
    </aside>
  </>
}

localStorage.setItem('theme', 'light')
createRoot(document.getElementById('root')!).render(<StrictMode><Preview /></StrictMode>)
