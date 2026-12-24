import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { supabase } from './supabase'
import { choosePlanSheets, type PlanPage } from './planSheets'
import type { PlanDetails } from '../../supabase/functions/_shared/plan-details'
import type { DistanceResult } from '../../supabase/functions/_shared/distance'

const PICTURE_SIZE = 2000
const MAX_PAGES = 400
export const isReadable = (file: File) => /\.(pdf|png|jpe?g|webp)$/i.test(file.name)

function toJpeg(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL('image/jpeg', 0.8).split(',')[1]
}
function whiteCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width)
  canvas.height = Math.round(height)
  const context = canvas.getContext('2d')!
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  return { canvas, context }
}

/** Reads plan files on this computer, sends the useful sheets to be read, and
 * returns the details found. Throws with a message a person can act on. */
export async function readPlans(files: File[], progress: (text: string) => void, signal: AbortSignal): Promise<{ details: PlanDetails; skipped: number }> {
  const readable = files.filter(isReadable)
  if (!readable.length) throw new Error('Only PDFs and pictures can be read. Unzip the plans first.')
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

  const pages: PlanPage[] = []
  const draw = new Map<string, () => Promise<string>>()
  const open: { destroy: () => Promise<void> }[] = []
  let skipped = 0
  try {
    for (const [index, file] of readable.entries()) {
      signal.throwIfAborted()
      // Two files can share a name, so each one is known by its place in the list too.
      const name = readable.some((f, i) => i !== index && f.name === file.name) ? `${file.name} (${index + 1})` : file.name
      if (!/\.pdf$/i.test(file.name)) {
        pages.push({ file: name, page: 1, pages: 1, text: '' })
        draw.set(`${name}#1`, async () => {
          const bitmap = await createImageBitmap(file)
          const scale = Math.min(1, PICTURE_SIZE / Math.max(bitmap.width, bitmap.height))
          const { canvas, context } = whiteCanvas(bitmap.width * scale, bitmap.height * scale)
          context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
          bitmap.close()
          return toJpeg(canvas)
        })
        continue
      }
      progress(`Opening ${file.name}`)
      const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
      open.push(task)
      const doc = await task.promise.catch(() => { throw new Error(`${file.name} could not be opened. It may be damaged or need a password.`) })
      const count = Math.min(doc.numPages, MAX_PAGES - pages.length)
      skipped += doc.numPages - Math.max(count, 0)
      for (let number = 1; number <= count; number++) {
        signal.throwIfAborted()
        progress(`Looking at sheet ${number} of ${count}`)
        const page = await doc.getPage(number)
        const text = (await page.getTextContent()).items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('')
          .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
        page.cleanup()
        pages.push({ file: name, page: number, pages: doc.numPages, text })
        draw.set(`${name}#${number}`, async () => {
          const sheet = await doc.getPage(number)
          const base = sheet.getViewport({ scale: 1 })
          const viewport = sheet.getViewport({ scale: PICTURE_SIZE / Math.max(base.width, base.height) })
          const { canvas, context } = whiteCanvas(viewport.width, viewport.height)
          await sheet.render({ canvas, canvasContext: context, viewport }).promise
          sheet.cleanup()
          return toJpeg(canvas)
        })
      }
    }

    const sheets = []
    const chosen = choosePlanSheets(pages)
    progress('Getting the key sheets ready')
    for (const { picture, ...sheet } of chosen) {
      signal.throwIfAborted()
      sheets.push({ ...sheet, image: picture ? await draw.get(`${sheet.file}#${sheet.page}`)!() : null })
    }
    progress('Reading the details. This can take a minute or two')
    const { data, error } = await supabase!.functions.invoke('read-plans', { body: { sheets }, signal })
    signal.throwIfAborted()
    const result = data as { ok: true; details: PlanDetails } | { ok: false; reason: string } | null
    if (error || !result) throw new Error('The plan reader did not answer')
    if (!result.ok) throw new Error(result.reason)
    return { details: result.details, skipped }
  } finally {
    for (const task of open) void task.destroy()
  }
}

export async function distanceFromShop(address: string): Promise<DistanceResult> {
  const { data, error } = await supabase!.functions.invoke('read-plans', { body: { action: 'distance', address } })
  return error || !data ? { ok: false, reason: "Couldn't work out the drive. Type the miles in." } : data as DistanceResult
}
