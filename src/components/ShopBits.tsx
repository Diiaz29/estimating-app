import { dateLine } from '../lib/shopJobs'
import type { JobDate } from '../lib/projectProgress'

/** A job's coming dates on the shop's phone. */
export function ShopDates({ dates, today }: { dates: JobDate[]; today: string }) {
  if (!dates.length) return <p className="shop-muted">No dates coming up</p>
  return <dl className="shop-dates">{dates.map((date, index) => {
    const { what, when, now } = dateLine(date, today)
    return <div key={index} className={now ? 'is-now' : undefined}><dt>{what}</dt><dd>{when}</dd></div>
  })}</dl>
}

/** "2 deliveries on the way, 1 late" */
export function ShopDeliveries({ coming, late }: { coming: number; late: number }) {
  if (!coming) return <>Nothing on the way</>
  return <>{coming} {coming === 1 ? 'delivery' : 'deliveries'} on the way{late > 0 && <>, <b className="shop-late">{late === coming && coming === 1 ? 'late' : `${late} late`}</b></>}</>
}
