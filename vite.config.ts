import { createReadStream } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Serves the files pdf.js fetches while it reads a PDF: decoders for scanned sheets, fonts,
 * character maps and print colors. Without them a scanned plan opens as a blank page. */
function pdfjsFiles(): Plugin {
  const root = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
  const folders = ['wasm', 'cmaps', 'standard_fonts', 'iccs']
  return {
    name: 'pdfjs-files',
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const [folder, file] = (req.url ?? '').split('?')[0].slice(1).split('/')
        if (!folders.includes(folder) || !/^[\w.-]+$/.test(file ?? '')) return next()
        res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
        createReadStream(path.join(root, folder, file)).on('error', () => { res.statusCode = 404; res.end() }).pipe(res)
      })
    },
    async generateBundle() {
      for (const folder of folders) {
        for (const file of await readdir(path.join(root, folder))) {
          if (file.startsWith('quickjs')) continue // runs scripts inside PDFs, which the app never does
          this.emitFile({ type: 'asset', fileName: `pdfjs/${folder}/${file}`, source: await readFile(path.join(root, folder, file)) })
        }
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), pdfjsFiles()],
})
