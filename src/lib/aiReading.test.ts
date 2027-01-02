import { beforeEach, expect, test, vi } from 'vitest'

const app = vi.hoisted(() => ({ inApp: true }))
vi.mock('./nativeApp', () => app)
import { answerQuestion, mayReadFiles, questionIsOpen, readingChoice } from './aiReading'

beforeEach(() => {
  const saved = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v) } })
  answerQuestion('closed')
  app.inApp = true
})

test('asks once, and files added together share the answer', async () => {
  const both = Promise.all([mayReadFiles('a'), mayReadFiles('a')])
  expect(questionIsOpen()).toBe(true)
  answerQuestion('on')
  expect(await both).toEqual([true, true])
  expect(await mayReadFiles('a')).toBe(true)
  expect(questionIsOpen()).toBe(false)
})

test('no is remembered, for that person only', async () => {
  const reply = mayReadFiles('a')
  answerQuestion('off')
  expect(await reply).toBe(false)
  expect(await mayReadFiles('a')).toBe(false)
  expect(readingChoice('b')).toBeNull()
})

test('closing it sends nothing and asks again next time', async () => {
  const reply = mayReadFiles('a')
  answerQuestion('closed')
  expect(await reply).toBe(false)
  void mayReadFiles('a')
  expect(questionIsOpen()).toBe(true)
})

test('a browser is not asked', async () => {
  app.inApp = false
  expect(await mayReadFiles('a')).toBe(true)
  expect(questionIsOpen()).toBe(false)
})
