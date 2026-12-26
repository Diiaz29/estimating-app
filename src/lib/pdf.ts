import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type * as Pdfjs from 'pdfjs-dist'

export type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'

/** The PDF reader, with the parts it needs for scans, odd fonts and print colors (see vite.config.ts).
 * The "legacy" build is the one that also runs in browsers more than a few months old. */
export async function loadPdfjs() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs') as typeof Pdfjs
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const base = new URL(`${import.meta.env.BASE_URL}pdfjs/`, window.location.href).href
  const support = { wasmUrl: `${base}wasm/`, cMapUrl: `${base}cmaps/`, cMapPacked: true, standardFontDataUrl: `${base}standard_fonts/`, iccUrl: `${base}iccs/` }
  return { pdfjs, support }
}

const CHUNK = 512 * 1024
/** Below this a file is quicker to fetch whole. */
const WORTH_SPLITTING = 3 * 1024 * 1024

async function fetchPart(link: () => Promise<string>, begin: number, end: number, signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(await link(), { headers: { Range: `bytes=${begin}-${end - 1}` }, signal })
      if (response.status !== 206) throw new Error(`The file could not be read (${response.status}).`)
      return new Uint8Array(await response.arrayBuffer())
    } catch (error) {
      if (signal.aborted || attempt >= 3) throw error
      await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt))
    }
  }
}

/** Opens a stored PDF. A big set is read in pieces as sheets are looked at, instead of
 * downloading all of it first. File storage allows that but doesn't tell the browser so,
 * which is why the pieces are asked for here and not left to the PDF reader. */
export async function openStoredPdf(link: () => Promise<string>, { signal, progress, lost }: {
  signal: AbortSignal
  progress: (percent: number) => void
  /** A later piece could not be fetched, so some sheets won't draw. */
  lost: (error: unknown) => void
}) {
  const [{ pdfjs, support }, url] = await Promise.all([loadPdfjs(), link()])
  const head = await fetch(url, { method: 'HEAD', signal }).catch(() => null)
  signal.throwIfAborted()
  const size = head?.ok ? Number(head.headers.get('content-length')) : 0
  let task: Pdfjs.PDFDocumentLoadingTask
  if (size > WORTH_SPLITTING) {
    const first = await fetchPart(link, 0, CHUNK, signal)
    const range = new pdfjs.PDFDataRangeTransport(size, first)
    task = pdfjs.getDocument({ ...support, range, rangeChunkSize: CHUNK, disableStream: true, disableAutoFetch: true })
    range.requestDataRange = (begin: number, end: number) => {
      fetchPart(link, begin, end, signal).then(part => range.onDataRange(begin, part), error => {
        if (signal.aborted) return
        lost(error)
        void task.destroy()
      })
    }
  } else {
    task = pdfjs.getDocument({ ...support, url })
    task.onProgress = ({ loaded, total }: { loaded: number; total: number }) => { if (total) progress(Math.min(99, Math.round(loaded / total * 100))) }
  }
  signal.addEventListener('abort', () => void task.destroy())
  return task.promise
}
