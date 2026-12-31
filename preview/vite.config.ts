import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const root = import.meta.dirname
export default defineConfig({
  root,
  base: './',
  publicDir: false,
  css: { postcss: path.join(root, '..') },
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://preview.invalid'),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('preview'),
  },
  plugins: [{
    name: 'preview-only', enforce: 'pre',
    transform(code, id) {
      // The page address belongs to the viewer, so the preview keeps its own.
      if (id.endsWith('/src/App.tsx')) return code
        .replace('{ BrowserRouter,', '{ MemoryRouter,')
        .replace('<BrowserRouter>', '<MemoryRouter initialEntries={[here.path]}><KeepPath />')
        .replace('</BrowserRouter>', '</MemoryRouter>')
        .concat("\nimport { here, KeepPath } from '../preview/place'\n")
      if (id.endsWith('/src/lib/branding.ts')) return "import logo from '../../preview/logo.png'\nexport const LOGO_URL = logo"
    },
  }, react()],
  build: { outDir: path.join(root, 'dist'), emptyOutDir: true, assetsInlineLimit: 0, chunkSizeWarningLimit: 4000 },
})
