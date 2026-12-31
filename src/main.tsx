import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
// After every page's own styles, so the shared look has the last word.
import './look.css'
import { setUpNativeApp } from './lib/nativeApp'

setUpNativeApp()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
