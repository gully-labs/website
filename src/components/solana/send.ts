/* From the wallet's prompt to the chain's answer, in one place for swaps and payments. Once a wallet was asked, the order
   may have been sent, whatever came back: a wallet that sends by itself, one node that took it and a second that says
   "Blockhash not found", a lost answer. So only two answers mean "not sent": the person declined, or this site refused to
   pass it on (HTTP 429). After anything else the page looks on chain and offers nothing to sign again until the order has
   run out. No React here: tested by scripts/test-solana-send.mjs. */

import { solRpc } from './rpc.ts'
import { b58encode, toBase64 } from './tx.ts'
import { signAndSend, type StandardWallet, type WalletAccount } from './walletStandard.ts'

/** Thrown only when nothing was sent, with words for the person. */
export class NotSent extends Error {}

/** The person said no. Words of a node ("Transaction rejected") are not enough. */
export function declined(e: unknown): boolean {
  const x = e as { code?: unknown; message?: unknown } | null
  const m = String(x?.message ?? e)
  return x?.code === 4001 || /\buser (has )?(rejected|declined|denied|cancell?ed)\b|\b(rejected|declined|denied|cancell?ed) by (the )?user\b|^approval denied\.?$/i.test(m)
}

const isSig = (s: unknown): s is string => typeof s === 'string' && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(s)

/** Passes on what a wallet only signed. Its own signature is known, so every answer but this site's 429 is looked up on chain. */
async function passOn(signed: Uint8Array): Promise<string> {
  const own = b58encode(signed.slice(1, 65)) // the first signature is the payer's and names the transaction
  try {
    await solRpc('sendTransaction', [toBase64(signed), { encoding: 'base64' }])
  } catch (e) {
    if ((e as { status?: number }).status === 429) throw new NotSent('Too many requests from this address, so nothing was sent. Wait a minute and try again.')
  }
  return own
}

/** Asks the wallet to sign and send. The transaction's signature, or null when it may have been sent and no signature came back. */
export async function askWallet(wallet: StandardWallet, account: WalletAccount, tx: Uint8Array): Promise<string | null> {
  if (!('solana:signAndSendTransaction' in wallet.features) && !('solana:signTransaction' in wallet.features)) throw new NotSent('This wallet cannot sign Solana transactions.')
  try {
    const out = await signAndSend(wallet, account, tx, passOn)
    const sig = typeof out === 'string' ? out : b58encode(out)
    return isSig(sig) ? sig : null
  } catch (e) {
    if (e instanceof NotSent) throw e
    if (declined(e)) throw new NotSent('The wallet request was declined. Nothing was sent.')
    return null
  }
}

/** waiting: not known yet. gone: the chain is past the last block it could be in, and it is in none (or no signature is known). */
export type Fate = { k: 'waiting'; seen: boolean } | { k: 'landed' } | { k: 'failed' } | { k: 'gone' }

type Latest = { context: { slot: number }; value: { lastValidBlockHeight: number } }
type Statuses = { context: { slot: number }; value: ({ confirmationStatus: string | null; err: unknown } | null)[] }
/** A transaction is valid for 150 blocks after the block it names. */
const LIFE = 150
/** A wallet may name a block that our node has not confirmed yet. */
const AHEAD = 32

/** Follows one order. Call it after the wallet answered: nothing made before now can be valid longer than the newest block allows. */
export function follow(sig: string | null): () => Promise<Fate> {
  let last: number | null = null
  const status = async () => {
    const r = await solRpc<Statuses>('getSignatureStatuses', [[sig], { searchTransactionHistory: true }])
    return { slot: r.context.slot, s: r.value[0] ?? null }
  }
  const settled = (s: Statuses['value'][number]): Fate | null =>
    !s ? null : s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized' ? { k: s.err ? 'failed' : 'landed' } : { k: 'waiting', seen: true }
  return async () => {
    try {
      const now = sig ? settled((await status()).s) : null
      if (now) return now
      if (last === null) {
        last = (await solRpc<Latest>('getLatestBlockhash', [{ commitment: 'confirmed' }])).value.lastValidBlockHeight + AHEAD
        return { k: 'waiting', seen: false }
      }
      const fin = await solRpc<Latest>('getLatestBlockhash', [{ commitment: 'finalized' }])
      if (!(fin.value.lastValidBlockHeight - LIFE > last)) return { k: 'waiting', seen: false }
      if (!sig) return { k: 'gone' }
      // one more look, by a node that has seen at least the block that says it is over
      const end = await status()
      return settled(end.s) ?? (end.slot >= fin.context.slot ? { k: 'gone' } : { k: 'waiting', seen: false })
    } catch {
      return { k: 'waiting', seen: false } // a node that does not answer says nothing about the order
    }
  }
}
