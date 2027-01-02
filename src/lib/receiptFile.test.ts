import { expect, it } from 'vitest'
import { isReceiptFile, receiptPath } from './receiptFile'

it('takes photos and PDFs, going by the name when the type is missing', () => {
  expect([{ name: 'a.pdf', type: 'application/pdf' }, { name: 'photo', type: 'image/heic' }, { name: 'IMG.HEIC', type: '' }].every(isReceiptFile)).toBe(true)
  expect([{ name: 'a.docx', type: 'application/msword' }, { name: 'notes', type: '' }].some(isReceiptFile)).toBe(false)
})
it('names the stored file safely and knows its type', () => {
  expect(receiptPath('purchases', { name: 'my receipt #2.pdf', type: '' }, 5)).toEqual({ path: 'purchases/5_my_receipt__2.pdf', contentType: 'application/pdf' })
  expect(receiptPath('overhead', { name: 'photo', type: 'image/png' }, 5)).toEqual({ path: 'overhead/5_photo.jpg', contentType: 'image/png' })
})
