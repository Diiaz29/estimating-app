import { setFullVersion } from '../lib/phone'

/** Shown on a phone when a link leads to a page that is left to the computer. */
export default function ComputerOnly({ page }: { page: string }) {
  return <section className="phone-note-page">
    <h2>{page} {page.endsWith('s') && !page.startsWith('The ') ? 'are' : 'is'} easier on a computer</h2>
    <p>The phone version leaves this page out. Open it on a computer, or switch to the full version here.</p>
    <button type="button" className="index-primary" onClick={() => setFullVersion(true)}>Open full version</button>
  </section>
}
