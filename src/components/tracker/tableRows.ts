/** How many stocks the list shows before "Show all" (page rule: a table is at most 12 rows). */
export const FIRST_ROWS = 12
/** The rows to draw: all of them, or the first 12 plus the picked stock when it sits further down. */
export function firstRows<T extends { chain: string; ticker: string }>(rows: T[], all: boolean, selected: string | null): T[] {
  if (all || rows.length <= FIRST_ROWS) return rows
  const first = rows.slice(0, FIRST_ROWS)
  const picked = selected ? rows.slice(FIRST_ROWS).find((r) => `${r.chain}:${r.ticker}` === selected) : undefined
  return picked ? [...first, picked] : first
}
