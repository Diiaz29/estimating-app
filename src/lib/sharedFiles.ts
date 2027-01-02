import { Capacitor, registerPlugin } from '@capacitor/core'
import { inApp } from './nativeApp'

/** Photos and PDFs sent here with the phone's Share button. The app keeps them until they are
 * added. ios/App/App/SharedFilesPlugin.swift and SharedFilesPlugin.java are the other half. */
export interface SharedFile { id: string; name: string; type: string }
interface SharedFilesPlugin {
  list(): Promise<{ files: SharedFile[] }>
  read(options: { id: string }): Promise<{ data: string }>
  remove(options: { id: string }): Promise<void>
}
const SharedFiles = registerPlugin<SharedFilesPlugin>('SharedFiles')
export const canShareIn = inApp && Capacitor.isPluginAvailable('SharedFiles')

export function toFile({ name, type }: Pick<SharedFile, 'name' | 'type'>, base64: string): File {
  return new File([Uint8Array.from(atob(base64), char => char.charCodeAt(0))], name, { type })
}

export const waitingFiles = async () => canShareIn ? (await SharedFiles.list()).files : []
export const openSharedFile = async (file: SharedFile) => toFile(file, (await SharedFiles.read({ id: file.id })).data)
export const removeSharedFile = (file: SharedFile) => SharedFiles.remove({ id: file.id })

// Files on their way to the Receipts page, which may not be open yet.
let coming: readonly SharedFile[] = []
const listeners = new Set<() => void>()
const tellAll = () => listeners.forEach(tell => tell())
export function addToReceipts(files: SharedFile[]) { coming = [...coming, ...files]; tellAll() }
/** Hands over the files once. Each one stays on the phone until it is removed, so a failed upload can be tried again. */
export function takeComing(): readonly SharedFile[] { const taken = coming; coming = []; if (taken.length) tellAll(); return taken }
export const peekComing = () => coming
export function watchComing(tell: () => void) { listeners.add(tell); return () => { listeners.delete(tell) } }
