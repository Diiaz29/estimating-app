type Page = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>
/** Reads every row, a page at a time, so a long list is never cut short. */
export async function readAll<T>(query: (from: number, to: number) => Page): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += 500) {
    const { data, error } = await query(from, from + 499)
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []) as T[])
    if ((data?.length ?? 0) < 500) return rows
  }
}
