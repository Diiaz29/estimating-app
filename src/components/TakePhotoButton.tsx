import { useState } from 'react'
import { canTakePhoto, takePhoto } from '../lib/nativeApp'

/** Opens the camera straight away in the phone app. In a browser it shows nothing,
 * because the file button beside it already offers the camera there. */
export default function TakePhotoButton({ onPhoto, onError, disabled, className, children = 'Take photo' }: {
  onPhoto: (file: File) => void
  onError: (message: string) => void
  disabled?: boolean
  className?: string
  children?: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  if (!canTakePhoto) return null
  async function take() {
    setOpen(true)
    try {
      const file = await takePhoto()
      if (file) onPhoto(file)
    } catch (error) {
      onError(`The camera could not be used. ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setOpen(false)
    }
  }
  return <button type="button" className={className} disabled={disabled || open} onClick={() => void take()}>{children}</button>
}
