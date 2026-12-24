/** What the Zayden docs page says about the helper on this server, from its own GET /api/ask/status. When the model behind it
    is unavailable the helper quotes the docs, and Zayden's own site is where questions are answered. */
export type AskNow = ['up' | 'warn' | 'off', string]
export function askNow(data: { configured: boolean; provider?: string | null } | null, failed: boolean): AskNow {
  if (!data) return ['off', failed ? 'could not be read just now' : 'checking…']
  if (!data.configured) return ['off', 'not switched on here; askzayden.xyz answers']
  if (data.provider === 'unavailable') return ['warn', 'quoting the docs only; askzayden.xyz answers']
  return ['up', 'answering']
}
