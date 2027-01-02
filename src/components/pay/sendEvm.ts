/* From an EVM wallet's prompt to a hash. Once the wallet was asked, the payment may have been sent, whatever came back: a wallet
   that sends and then loses its connection, a node's error after another node took it. So only a clear "no" of the person, or an
   error from before the wallet was asked, means "not sent". No React here: tested by scripts/test-solana-send.mjs. */

import { declined, NotSent } from '../solana/send.ts'

/** Errors wagmi and viem throw before the wallet's prompt. */
const BEFORE = new Set(['ChainMismatchError', 'ConnectorChainMismatchError', 'ConnectorNotConnectedError', 'ConnectorAccountNotFoundError', 'ConnectorUnavailableReconnectingError'])

/** The error and what caused it, outermost first. */
function causes(e: unknown): unknown[] {
  const out: unknown[] = []
  for (let x = e; x && out.length < 10 && !out.includes(x); x = (x as { cause?: unknown }).cause) out.push(x)
  return out
}

/** The person said no, as wallets and viem say it. Words of a node ("transaction rejected") are not enough. */
export const saidNo = (e: unknown) => causes(e).some((x) => (x as Error).name === 'UserRejectedRequestError' || declined(x))

/** An address with code of its own. An ordinary wallet that only lends itself code (EIP-7702) is not one. */
export const contractWallet = (code: string | null | undefined) => !!code && code.length > 2 && !/^0xef0100/i.test(code)

/** The payment's hash, or null when it may have been sent and no hash came back. Throws NotSent when it was not. */
export async function askEvm(send: () => Promise<string>): Promise<string | null> {
  try {
    const hash = await send()
    return /^0x[0-9a-fA-F]{64}$/.test(hash) ? hash : null
  } catch (e) {
    if (e instanceof NotSent) throw e
    if (saidNo(e)) throw new NotSent('The wallet request was declined. Nothing was sent.')
    if (causes(e).some((x) => BEFORE.has((x as Error).name))) throw new NotSent('Your wallet is not connected, or is on another network. Nothing was sent. Connect it and try again.')
    return null
  }
}
