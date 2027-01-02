/** The payment check gave no yes or no (no connection, too many checks, the chain or this site could not answer): keep asking, never offer Pay. */
export const unclear = (r: { status: number; error?: string }) => r.status === 0 || r.status === 429 || r.status >= 500 || (r.status === 409 && /being checked/i.test(r.error ?? ''))
export const DO_NOT_PAY_AGAIN = 'We could not confirm it yet. Do not pay again. Write to team@gullylabs.xyz with this hash.'
