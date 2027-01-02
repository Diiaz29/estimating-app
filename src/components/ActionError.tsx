/** Something the person just did was refused. The page stays as it is. */
export default function ActionError({ title, detail, onDismiss }: { title: string; detail: string; onDismiss: () => void }) {
  return <div className="save-feedback save-failed print:hidden" role="alert">
    <div><strong>{title}</strong><p>{detail}</p></div>
    <button type="button" className="index-secondary" onClick={onDismiss}>Dismiss</button>
  </div>
}
