import migration from '../../supabase/migrations/20261128181139_automatic_assembly_product_numbers.sql?raw'

export interface AssemblyNumberSeries {
  prefix: string
  category: string
  subcategory: string | null
  last_number: number
  available_numbers?: number[]
}

export function nextAssemblyNumber(series: AssemblyNumberSeries) {
  const available = series.available_numbers ?? []
  const next = available.length ? Math.min(...available) : series.last_number + 1
  return next <= 999 ? series.prefix + '-' + String(next).padStart(3, '0') : null
}

export function previewAssemblyNumberSeries(categories: string[], productNumbers: (string | null)[]) {
  if (!import.meta.env.DEV) return []

  const maximums = new Map<string, number>()
  for (const value of productNumbers) {
    if (!value) continue
    const [prefix, suffix] = value.split('-')
    maximums.set(prefix, Math.max(maximums.get(prefix) ?? 0, Number(suffix)))
  }

  const series: AssemblyNumberSeries[] = Array.from(
    migration.matchAll(/\('([0-9]{2,3})', '([^']+)', (?:'([^']+)'|null)\)/g),
    ([, prefix, category, subcategory]) => ({
      prefix, category, subcategory: subcategory ?? null, last_number: maximums.get(prefix) ?? 0,
    }),
  )
  let prefix = 100
  for (const category of categories) {
    if (series.some(row => row.category === category)) continue
    const code = String(prefix++)
    series.push({ prefix: code, category, subcategory: null, last_number: maximums.get(code) ?? 0 })
  }
  return series
}
