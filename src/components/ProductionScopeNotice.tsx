import type { ProductionScope } from '../lib/productionScope'
import { Link } from 'react-router-dom'
export default function ProductionScopeNotice({ scope,bidId,awarded }: {scope:ProductionScope;bidId:string;awarded:boolean}) {
  return <div className="text-xs text-slate-500">
    {awarded && <p>{scope.confirmed ? `Production scope: ${scope.acceptedCount} accepted option room${scope.acceptedCount===1?'':'s'} · ${scope.approvedCount} approved CO${scope.approvedCount===1?'':'s'}. Unaccepted options and draft COs excluded.` : 'Award not recorded. Production includes base rooms and approved change orders only.'} {!scope.confirmed && <Link to={`/bids/${bidId}#awarded-contract`} className="underline print:hidden">Review accepted options</Link>}</p>}
    {scope.issues.length>0 && <div role="alert" className="rounded-lg border border-amber-500 bg-amber-50 p-3 text-amber-900"><strong>Production scope is incomplete — verify before ordering or scheduling.</strong>{scope.issues.map(issue=><p key={issue}>{issue}</p>)}<Link to={`/bids/${bidId}/estimate`} className="underline print:hidden">Review working estimate</Link></div>}
  </div>
}
