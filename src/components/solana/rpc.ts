/* Solana JSON-RPC through this site's narrow proxy (POST /api/solana/rpc, server/solana-routes.mjs), so
   the page talks only to its own origin. Only the methods the proxy allows are used here. */

import { b58encode, toBase64 } from './tx.ts'

export async function solRpc<T>(method: string, params: unknown[]): Promise<T> {
  let r: Response
  try {
    r = await fetch('/api/solana/rpc', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  } catch {
    throw new Error('Solana could not be reached through this site just now.')
  }
  const j = (await r.json().catch(() => null)) as { result?: T; error?: { message?: string } } | null
  if (!j || j.error || !r.ok) throw new Error(j?.error?.message ?? `Solana RPC answered ${r.status}.`)
  return j.result as T
}

export const latestBlockhash = () => solRpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>('getLatestBlockhash', [{ commitment: 'confirmed' }]).then((r) => r.value)

export async function signatureStatus(sig: string): Promise<{ confirmationStatus: string | null; err: unknown } | null> {
  const r = await solRpc<{ value: ({ confirmationStatus: string | null; err: unknown } | null)[] }>('getSignatureStatuses', [[sig], { searchTransactionHistory: false }])
  return r.value[0] ?? null
}

export const lamportsOf = (owner: string) => solRpc<{ value: number }>('getBalance', [owner, { commitment: 'confirmed' }]).then((r) => BigInt(r.value))

/** The owner's balance of one mint across its token accounts, in raw units, and its largest account with that account's balance. */
export async function tokenBalance(owner: string, mint: string): Promise<{ raw: bigint; account: string | null; best: bigint }> {
  const r = await solRpc<{ value: { pubkey: string; account: { data: { parsed: { info: { tokenAmount: { amount: string } } } } } }[] }>('getTokenAccountsByOwner', [owner, { mint }, { commitment: 'confirmed' }])
  let raw = 0n
  let best: { k: string; v: bigint } | null = null
  for (const a of r.value) {
    const v = BigInt(a.account.data.parsed.info.tokenAmount.amount)
    raw += v
    if (!best || v > best.v) best = { k: a.pubkey, v }
  }
  return { raw, account: best?.k ?? null, best: best?.v ?? 0n }
}

/** A test run on the chain's current state, signed by nobody. Resolves when it passes; throws in plain words when it fails or cannot run. */
export async function testRun(b64: string): Promise<void> {
  const r = await solRpc<{ value: { err: unknown } }>('simulateTransaction', [b64]).catch(() => null)
  if (!r?.value || !('err' in r.value)) throw new Error('Nothing was sent to your wallet. The test run of this swap gave no answer. Try again in a moment.')
  if (r.value.err) throw new Error(`Nothing was sent to your wallet. ${failedWords(r.value.err)}`)
}
/** Why a test run failed, from Solana's own error. */
export function failedWords(err: unknown): string {
  const t = JSON.stringify(err)
  const code = /"Custom":(\d+)/.exec(t)?.[1]
  if (code === '1' || /InsufficientFunds|AccountNotFound/.test(t)) return 'This wallet does not hold enough for the swap and about 0.01 SOL for fees.'
  if (code === '17') return 'The issuer of one of these tokens has frozen this wallet\u2019s account.'
  return 'In a test run this swap failed just now: the price may have moved. Get a new quote and try again.'
}

/** After a wallet signed: an answer that got lost says nothing about the payment, so it counts as sent and is looked for on chain.
    Only a clear no from Solana or this site means it was not sent. */
export const maybeSent = (e: unknown) => /could not be reached|RPC answered|already been processed/i.test(String((e as Error)?.message ?? e))
export const sendRaw = (b64: string) => solRpc<string>('sendTransaction', [b64, { encoding: 'base64' }])
/** Sends what a wallet only signed (one signature). A lost answer gives the transaction's own signature, so the caller looks for it. */
export const sendSigned = (signed: Uint8Array): Promise<string> =>
  sendRaw(toBase64(signed)).catch((e) => {
    if (maybeSent(e)) return b58encode(signed.slice(1, 65))
    throw e
  })
