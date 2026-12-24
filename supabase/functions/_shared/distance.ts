// Driving miles from the shop to a job site. Only the two addresses leave the
// app: the US Census geocoder finds them on the map, and the OpenStreetMap
// routing server measures the road between them.

/** The geocoder matches street addresses and trips over suites and floors. */
export function streetAddress(address: string): string {
  return address
    .replace(/\b(suites?|ste|units?|rooms?|rm|bldg|building|floors?|fl)\b\.?\s*#?\s*([\w-]*\d[\w-]*|[a-z]\b)(\s*(&|and|,)\s*#?\d[\w-]*(?=\s*(&|and|,|$|[a-z])))*/gi, ' ')
    .replace(/\b\d+(st|nd|rd|th)\s+floor\b/gi, ' ')
    .replace(/#\s*[\w-]+/g, ' ')
    .replace(/\bunited states\b|\bUSA\b/gi, ' ')
    .replace(/\s+/g, ' ').replace(/(\s*,)+/g, ',').replace(/^[\s,]+|[\s,]+$/g, '')
}

export type DistanceResult =
  | { ok: true; miles: number; matched: string }
  | { ok: false; reason: string }

type Point = { x: number; y: number; matched: string }
type Get = (url: string) => Promise<unknown>

const getJson: Get = async url => {
  const response = await fetch(url, { headers: { 'User-Agent': 'millwork-estimating-app/1.0' }, signal: AbortSignal.timeout(12_000) })
  if (!response.ok) throw new Error(`${response.status}`)
  return response.json()
}

async function locate(address: string, get: Get): Promise<Point | null> {
  const query = new URLSearchParams({ address: streetAddress(address), benchmark: 'Public_AR_Current', format: 'json' })
  const data = await get(`https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?${query}`) as
    { result?: { addressMatches?: { matchedAddress: string; coordinates: { x: number; y: number } }[] } }
  const matches = data.result?.addressMatches ?? []
  // Two different cities for one address means we can't tell which is the job.
  const places = new Set(matches.map(m => `${m.coordinates.x.toFixed(1)},${m.coordinates.y.toFixed(1)}`))
  if (places.size !== 1) return null
  return { ...matches[0].coordinates, matched: matches[0].matchedAddress }
}

export async function drivingMiles(shop: string, site: string, get: Get = getJson): Promise<DistanceResult> {
  try {
    const [from, to] = await Promise.all([locate(shop, get), locate(site, get)])
    if (!from) return { ok: false, reason: "Couldn't find the shop on the map. Check the company address in Settings." }
    if (!to) return { ok: false, reason: "Couldn't find that address on the map. Type the miles in." }
    const route = await get(`https://router.project-osrm.org/route/v1/driving/${from.x},${from.y};${to.x},${to.y}?overview=false`) as
      { code?: string; routes?: { distance: number }[] }
    const meters = route.code === 'Ok' ? route.routes?.[0]?.distance : undefined
    if (typeof meters !== 'number' || !Number.isFinite(meters)) return { ok: false, reason: "Couldn't work out the drive. Type the miles in." }
    return { ok: true, miles: Math.round(meters / 1609.344 * 10) / 10, matched: to.matched }
  } catch {
    return { ok: false, reason: "The map service didn't answer. Type the miles in." }
  }
}
