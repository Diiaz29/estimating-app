import { inApp } from './nativeApp'

// Receipts and plans are read by an outside AI service. Apple asks that people agree to that first,
// so the phone app asks each person once. It can be changed later under My profile.

const key = (userId: string) => `ai-reading:${userId}`
/** null means this person has not been asked on this phone. */
export function readingChoice(userId: string): 'on' | 'off' | null {
  const saved = localStorage.getItem(key(userId))
  return saved === 'on' || saved === 'off' ? saved : null
}
export const saveReadingChoice = (userId: string, choice: 'on' | 'off') => localStorage.setItem(key(userId), choice)

let question: { userId: string; reply: Promise<boolean>; settle: (yes: boolean) => void } | null = null
const watchers = new Set<() => void>()
const tell = () => watchers.forEach(watcher => watcher())
export const watchQuestion = (watcher: () => void) => { watchers.add(watcher); return () => { watchers.delete(watcher) } }
export const questionIsOpen = () => question !== null

/** Whether files may be sent to be read. Asks the first time and waits for the answer; files added meanwhile share it. */
export function mayReadFiles(userId: string): Promise<boolean> {
  if (!inApp) return Promise.resolve(true)
  const choice = readingChoice(userId)
  if (choice) return Promise.resolve(choice === 'on')
  if (question?.userId === userId) return question.reply
  question?.settle(false)
  let settle!: (yes: boolean) => void
  const reply = new Promise<boolean>(resolve => { settle = resolve })
  question = { userId, reply, settle }
  tell()
  return reply
}

/** Closing the question without choosing means not this time, so it is asked again next time. */
export function answerQuestion(answer: 'on' | 'off' | 'closed') {
  if (!question) return
  const { userId, settle } = question
  if (answer !== 'closed') saveReadingChoice(userId, answer)
  question = null
  tell()
  settle(answer === 'on')
}
