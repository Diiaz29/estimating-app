import type { ContractRow } from '../lib/contractBreakdown'
import { fmtMoney } from '../lib/format'

export default function ContractBreakdown({ rows, facts }: { rows: ContractRow[]; facts: string }) {
  return <>
    <table className="w-full text-sm">
      <tbody>{rows.map((row, i) => <tr key={i} className={`border-t ${row.style === 'total' ? 'border-slate-900 font-semibold' : 'border-slate-100'} ${row.style === 'outside' ? 'text-slate-500' : ''}`}>
        <td className="px-4 py-1.5 print:px-0">{row.label}</td>
        <td className="px-4 py-1.5 text-right tabular-nums print:px-0">{fmtMoney(row.value)}</td>
      </tr>)}</tbody>
    </table>
    <p className="mt-2 text-xs text-slate-500">{facts}</p>
  </>
}
