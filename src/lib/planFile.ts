import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { openStoredPdf, type PDFDocumentProxy, type PDFPageProxy } from './pdf'
import { countMatches, joinText, sheetNumber, type Size, type TextPiece } from './planView'

export type PlanSource =
  | { kind: 'pdf'; id: string; doc: PDFDocumentProxy; pages: number }
  | { kind: 'image'; id: string; url: string; size: Size; pages: 1 }
export type PlanFileState =
  | { status: 'opening'; percent: number }
  | { status: 'ready'; source: PlanSource }
  | { status: 'failed'; reason: string }

const LINK_LIFE = 3600
async function signedLink(path: string) {
  const { data, error } = await supabase!.storage.from('plans').createSignedUrl(path, LINK_LIFE)
  if (error || !data) throw new Error(error?.message ?? 'The file is not there.')
  return data.signedUrl
}
/** A link that is renewed before it runs out, for a plan set left open all day. */
function lastingLink(path: string) {
  let link: Promise<string> | null = null, made = 0
  return () => {
    if (!link || Date.now() - made > (LINK_LIFE - 300) * 1000) {
      made = Date.now()
      link = signedLink(path)
      link.catch(() => { link = null })
    }
    return link
  }
}

function openImage(url: string) {
  return new Promise<Size>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight })
    image.onerror = () => reject(new Error('The picture could not be read.'))
    image.src = url
  })
}

function whyNot(error: unknown): string {
  const { name, message } = error instanceof Error ? error : { name: '', message: String(error) }
  if (name === 'PasswordException') return 'It needs a password. Download it to open it.'
  if (name === 'InvalidPDFException') return 'It looks damaged. Try uploading it again.'
  if (name === 'ResponseException' || name === 'TypeError') return 'It could not be downloaded. Check the connection, or upload the file again if this keeps happening.'
  return message
}

/** Opens one stored plan file. Change `attempt` to try again. */
export function usePlanFile(plan: { id: string; file_path: string } | null, attempt: number): PlanFileState {
  const [opened, setOpened] = useState<{ key: string; state: PlanFileState } | null>(null)
  const id = plan?.id, path = plan?.file_path
  const key = `${id}:${attempt}`
  useEffect(() => {
    if (!id || !path) return
    const stop = new AbortController()
    const set = (state: PlanFileState) => { if (!stop.signal.aborted) setOpened({ key, state }) }
    const fail = (error: unknown) => set({ status: 'failed', reason: whyNot(error) })
    const link = lastingLink(path)
    ;(async () => {
      if (/\.(png|jpe?g|gif|webp)$/i.test(path)) {
        const url = await link()
        set({ status: 'ready', source: { kind: 'image', id, url, size: await openImage(url), pages: 1 } })
      } else if (/\.pdf$/i.test(path)) {
        const doc = await openStoredPdf(link, { signal: stop.signal, progress: percent => set({ status: 'opening', percent }), lost: fail })
        set({ status: 'ready', source: { kind: 'pdf', id, doc, pages: doc.numPages } })
      } else throw new Error('Only PDFs and pictures can be shown here. Download the file to open it.')
    })().catch(fail)
    return () => stop.abort()
  }, [id, path, key])
  // Never show the last file's sheets under the next file's name.
  return opened?.key === key ? opened.state : { status: 'opening', percent: 0 }
}

export interface PlacedText extends TextPiece { width: number; angle: number }
/** The lettering on a sheet and where it sits, in the same units as measurements. */
export async function readSheetText(page: PDFPageProxy): Promise<PlacedText[]> {
  const [a, b, c, d, e, f] = page.getViewport({ scale: 1 }).transform
  const { items } = await page.getTextContent()
  return items.flatMap(item => {
    if (!('str' in item)) return []
    const [ta, tb, tc, td, te, tf] = item.transform as number[]
    return [{
      str: item.str, hasEOL: item.hasEOL, width: item.width,
      x: a * te + c * tf + e, y: b * te + d * tf + f,
      height: Math.hypot(a * tc + c * td, b * tc + d * td),
      angle: Math.atan2(b * ta + d * tb, a * ta + c * tb) * 180 / Math.PI,
    }]
  })
}

type Outline = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>
/** Sheet names from the file's own bookmarks or page labels, which most drawing software writes. */
async function savedNames(doc: PDFDocumentProxy): Promise<Map<number, string>> {
  const names = new Map<number, string>()
  const labels = await doc.getPageLabels().catch(() => null)
  labels?.forEach((label, i) => { if (/[A-Z].*\d|\d.*[A-Z]/i.test(label)) names.set(i + 1, label.trim()) })
  const walk = async (items: Outline | null) => {
    for (const item of items ?? []) {
      try {
        const dest = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest
        const target = dest?.[0]
        const number = typeof target === 'number' ? target + 1 : target ? await doc.getPageIndex(target) + 1 : 0
        const known = names.get(number)
        if (number && item.title.trim() && (!known || !known.includes(' ') && item.title.includes(known))) names.set(number, item.title.trim())
      } catch { /* a bookmark that goes nowhere */ }
      await walk(item.items)
    }
  }
  await walk(await doc.getOutline().catch(() => null))
  return names
}

export interface PlanIndex { names: Map<number, string>; texts: string[]; read: number }
const EMPTY: PlanIndex = { names: new Map(), texts: [], read: 0 }

/** Reads every sheet's name and lettering in the background, so the list has names and can be searched. */
export function usePlanIndex(source: PlanSource | null, enabled: boolean): PlanIndex {
  const [index, setIndex] = useState<{ doc: PDFDocumentProxy; value: PlanIndex } | null>(null)
  const doc = source?.kind === 'pdf' ? source.doc : null
  useEffect(() => {
    if (!doc || !enabled) return
    let stopped = false
    ;(async () => {
      // The sheet on screen comes first.
      await new Promise(resolve => setTimeout(resolve, 600))
      if (stopped) return
      const saved = await savedNames(doc)
      const names = new Map(saved), texts: string[] = []
      let shown = 0
      for (let number = 1; number <= doc.numPages && !stopped; number++) {
        try {
          const page = await doc.getPage(number)
          const pieces = await readSheetText(page)
          const { width, height } = page.getViewport({ scale: 1 })
          const name = names.get(number) || sheetNumber(pieces, { width, height })
          if (name) names.set(number, name)
          texts.push(joinText(pieces).replace(/\s+/g, ' '))
        } catch { texts.push('') }
        if (stopped) return
        if (number === doc.numPages || performance.now() - shown > 400) {
          shown = performance.now()
          setIndex({ doc, value: { names: new Map(names), texts: [...texts], read: number } })
        }
      }
    })().catch(() => { /* the list still works by sheet count */ })
    return () => { stopped = true }
  }, [doc, enabled])
  return doc && index?.doc === doc ? index.value : EMPTY
}

/** Sheets whose name or lettering has the words, with how many times. */
export function searchSheets(index: PlanIndex, pages: number, query: string): { page: number; hits: number }[] {
  const find = query.trim().replace(/\s+/g, ' ')
  return Array.from({ length: pages }, (_, i) => ({
    page: i + 1, hits: countMatches(index.texts[i] ?? '', find), named: countMatches(index.names.get(i + 1) ?? '', find) > 0,
  })).filter(s => !find || s.hits || s.named)
}

/** Small pictures of the sheets, drawn one at a time as they scroll into view. */
export class SheetThumbs {
  private made = new Map<number, string>()
  private waiting: { page: number; done: (url: string) => void }[] = []
  private busy = false
  private closed = false
  private doc: PDFDocumentProxy
  private showing: () => number
  constructor(doc: PDFDocumentProxy, showing: () => number) {
    this.doc = doc
    this.showing = showing
  }

  want(page: number, done: (url: string) => void) {
    const url = this.made.get(page)
    if (url) { done(url); return () => {} }
    const ask = { page, done }
    this.waiting.push(ask)
    void this.run()
    return () => { this.waiting = this.waiting.filter(w => w !== ask) }
  }
  get(page: number) { return this.made.get(page) }
  close() {
    this.closed = true
    this.waiting = []
    this.made.forEach(url => URL.revokeObjectURL(url))
    this.made.clear()
  }
  private async run() {
    if (this.busy) return
    this.busy = true
    for (let ask = this.waiting.shift(); ask && !this.closed; ask = this.waiting.shift()) {
      try {
        const url = this.made.get(ask.page) ?? await this.draw(ask.page)
        if (url) { this.made.set(ask.page, url); ask.done(url) }
      } catch { /* that sheet keeps its blank card */ }
    }
    this.busy = false
  }
  private async draw(number: number) {
    const page = await this.doc.getPage(number)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: 360 / Math.max(base.width, base.height) })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    await page.render({ canvas, viewport }).promise
    if (this.showing() !== number) page.cleanup()
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8))
    return blob && !this.closed ? URL.createObjectURL(blob) : null
  }
}
