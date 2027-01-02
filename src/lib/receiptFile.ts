/** Getting a receipt's photo or PDF ready to store. */

/** Phone cameras sometimes hand over a file with no type at all, so the name counts then. */
export const isReceiptFile = (f: Pick<File, 'type' | 'name'>) =>
  /^image\//.test(f.type) || f.type === 'application/pdf' || (!f.type && /\.(jpe?g|png|heic|heif|webp|pdf)$/i.test(f.name))

/** Phone photos run 4–8 MB; shrink big images to ≤2000px JPEG before upload so
 *  they store small and the reader (5 MB image cap) can take them. Anything that
 *  can't be decoded (HEIC on non-Safari, etc.) goes up untouched. */
export async function shrinkImage(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) || file.size < 1_200_000) return file
  try {
    const bmp = await createImageBitmap(file)
    const max = 2000
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale)
    canvas.height = Math.round(bmp.height * scale)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    bmp.close()
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85))
    if (!blob || blob.size >= file.size) return file
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}

/** Where a receipt's file is kept, and its type, which the browser may not have known. */
export function receiptPath(folder: string, file: Pick<File, 'type' | 'name'>, now: number) {
  const ext = file.name.includes('.') ? '' : file.type === 'application/pdf' ? '.pdf' : '.jpg'
  const name = `${file.name.replace(/[^\w.-]/g, '_')}${ext}`
  return { path: `${folder}/${now}_${name}`, contentType: file.type || (/\.pdf$/i.test(name) ? 'application/pdf' : 'image/jpeg') }
}
