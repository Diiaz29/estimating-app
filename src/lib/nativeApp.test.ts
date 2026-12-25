import { describe, expect, it } from 'vitest'
import { cameraWasClosed, inApp, photoFile } from './nativeApp'

describe('phone app features', () => {
  it('stay off in a browser', () => expect(inApp).toBe(false))

  it('turn a camera picture into a file the receipt upload accepts', async () => {
    const file = photoFile(btoa('picture'), 'jpeg', new Date('2026-12-25T10:20:30Z'))
    expect([file.name, file.type, await file.text()]).toEqual(['photo-2026-12-25-10-20-30.jpg', 'image/jpeg', 'picture'])
    expect(photoFile(btoa('x'), 'png').type).toBe('image/png')
  })

  it('tell closing the camera apart from a camera problem', () => {
    expect(cameraWasClosed(new Error('User cancelled photos app'))).toBe(true)
    expect(cameraWasClosed(new Error('User denied access to camera'))).toBe(false)
  })
})
