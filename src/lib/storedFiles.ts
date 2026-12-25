import { supabase } from './supabase'
import { checkedWrite } from './saveQueue'

type FileTable = 'field_photos' | 'plans' | 'customer_documents'

/** Upload files and record each one. Returns a message when any of them did not save, otherwise null. */
export async function uploadStoredFiles(bucket: string, table: FileTable, folder: string, files: File[], fields: Record<string, unknown>): Promise<string | null> {
  const failed: string[] = []
  let reason = ''
  for (const file of files) {
    const path = `${folder}/${Date.now()}_${file.name.replace(/[^\w.-]/g, '_')}`
    try {
      await checkedWrite(supabase!.storage.from(bucket).upload(path, file))
      try {
        await checkedWrite(supabase!.from(table).insert({ ...fields, file_path: path }))
      } catch (e) {
        // Without its record the file would never show anywhere.
        await supabase!.storage.from(bucket).remove([path])
        throw e
      }
    } catch (e) {
      failed.push(file.name)
      reason = e instanceof Error ? e.message : String(e)
    }
  }
  return failed.length ? uploadProblem(failed, files.length, reason) : null
}

export function uploadProblem(failed: string[], total: number, reason: string): string {
  const names = failed.length > 3 ? `${failed.slice(0, 3).join(', ')} and ${failed.length - 3} more` : failed.join(', ')
  return `${total === 1 ? 'This file was' : `${failed.length} of ${total} files ${failed.length === 1 ? 'was' : 'were'}`} not uploaded: ${names}. Try again. (${reason})`
}

/** Delete the record first, so a refused delete never leaves a record whose file is gone. */
export async function deleteStoredFile(bucket: string, table: FileTable, row: { id: string; file_path: string }) {
  await checkedWrite(supabase!.from(table).delete().eq('id', row.id).select('id').single())
  await supabase!.storage.from(bucket).remove([row.file_path])
}
