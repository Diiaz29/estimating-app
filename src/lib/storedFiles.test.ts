import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls: string[] = []
const fail: Record<string, boolean> = {}
const answer = (name: string) => { calls.push(name); return Promise.resolve({ error: fail[name] ? { message: `${name} refused` } : null }) }
vi.mock('./supabase', () => ({
  supabase: {
    from: () => ({
      insert: () => answer('insert'),
      delete: () => ({ eq: () => ({ select: () => ({ single: () => answer('delete') }) }) }),
    }),
    storage: { from: () => ({ upload: () => answer('upload'), remove: () => answer('remove file') }) },
  },
}))
const { deleteStoredFile, uploadProblem, uploadStoredFiles } = await import('./storedFiles')
const file = (name: string) => new File(['x'], name)

beforeEach(() => { calls.length = 0; for (const key of Object.keys(fail)) delete fail[key] })

describe('stored files', () => {
  it('keeps the file when its record could not be deleted', async () => {
    fail.delete = true
    await expect(deleteStoredFile('field', 'field_photos', { id: '1', file_path: 'a' })).rejects.toThrow('delete refused')
    expect(calls).toEqual(['delete'])
  })
  it('deletes the record, then the file', async () => {
    await deleteStoredFile('field', 'field_photos', { id: '1', file_path: 'a' })
    expect(calls).toEqual(['delete', 'remove file'])
  })
  it('reports a file whose record did not save, and removes the file', async () => {
    fail.insert = true
    expect(await uploadStoredFiles('field', 'field_photos', 'bid', [file('a.jpg')], {})).toContain('a.jpg')
    expect(calls).toEqual(['upload', 'insert', 'remove file'])
  })
  it('says nothing when everything saved', async () => {
    expect(await uploadStoredFiles('field', 'field_photos', 'bid', [file('a.jpg'), file('b.jpg')], {})).toBeNull()
  })
  it('counts what is missing', () => {
    expect(uploadProblem(['a', 'b'], 5, 'offline')).toBe('2 of 5 files were not uploaded: a, b. Try again. (offline)')
  })
})
