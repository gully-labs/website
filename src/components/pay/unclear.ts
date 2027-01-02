/* After a wallet sent, only a checked no opens Pay again: failed on chain or the wrong payment (422), or no transaction at all (400).
   Everything else keeps asking. A 422 that says to write to us means the money arrived but does not fit the quote: no second payment either. */
const WRITE = 'Write to team@gullylabs.xyz with this hash'
export const notYet = (hash: string) => `We could not confirm it yet. Do not pay again. ${WRITE}: ${hash}`
type Answer = { status: number; error?: string }
export const opensPay = (r: Answer) => r.status === 400 || (r.status === 422 && !/write to team@|contact the store/i.test(r.error ?? ''))
/** What to say while Pay stays shut. Signed out, or a quote or checkout the server calls closed or unknown: its answer "paid" may have got lost. */
export const waitText = (r: Answer, hash: string) => (r.status === 401 || r.status === 404 || (r.status === 409 && !/being checked/i.test(r.error ?? '')) ? `This may be paid already. Do not pay again. ${r.status === 401 ? 'Sign in again and this page goes on checking by itself.' : `Reload this page to see. ${WRITE}: ${hash}`}` : (r.error ?? 'Waiting for confirmations.'))
