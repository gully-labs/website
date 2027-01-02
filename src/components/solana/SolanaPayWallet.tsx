import { Loader2, Wallet } from 'lucide-react'
import { useState } from 'react'
import type { Quote } from '../../pages/developers/api'
import { btnGold } from '../ui'
import { latestBlockhash, lamportsOf, tokenBalance } from './rpc'
import { askOnce } from './hold'
import { askWallet, NotSent } from './send'
import { WalletChooser } from './SolanaWallet'
import { shortKey, useSolanaWallet } from './useSolanaWallet'
import { associatedTokenAddress, buildLegacyTx, createAtaIdempotentIx, solTransferIx, transferCheckedIx } from './tx'

/* One-click payment of a Gully Pay quote on Solana, the Solana twin of pay/PayWallet.tsx (same props):
   connect a Wallet Standard wallet, then sign one transaction that pays the treasury exactly the quoted
   amount and carries the quote's Solana Pay reference key, so the server finds it by itself. For USDC and
   USDT the transaction first makes the treasury's token account if it is missing (CreateIdempotent; the
   payer covers its rent once, about 0.002 SOL). Loaded only when "Pay with wallet" is pressed. */

type SolQuote = Quote & { reference?: string | null }
/** A little SOL is left for the network fee (5000 lamports a signature, plus priority). */
const FEE_RESERVE = 50_000n

/** Why nothing was sent: an error from before the wallet was asked, or a clear no. */
function friendly(e: unknown, q: Quote): string {
  if (e instanceof NotSent) return e.message
  const m = String((e as Error)?.message ?? e)
  if (/insufficient|0x1\b|debit an account/i.test(m)) return `This wallet does not hold enough ${q.asset.symbol} on Solana${q.asset.kind === 'token' ? ' (or SOL for the network fee)' : ' for the amount plus the network fee'}.`
  return m.slice(0, 220)
}

export default function SolanaPayWallet({ quote, holdKey, onAsked, onError, disabled }: { quote: SolQuote; /** what is being paid: one order at a time for it (hold.ts) */ holdKey: string; /** the wallet is asked now, or an order is open already: the page follows it and holds Pay */ onAsked: () => void; onError: (message: string) => void; disabled: boolean }) {
  const w = useSolanaWallet()
  const [busy, setBusy] = useState<string | null>(null)

  const pay = async () => {
    onError('')
    if (!w.conn) return
    const payer = w.conn.account.address
    const amount = BigInt(quote.amountRaw)
    try {
      setBusy('Preparing the transaction…')
      const ixs = []
      if (quote.asset.kind === 'native') {
        const have = await lamportsOf(payer)
        if (have < amount + FEE_RESERVE) throw new Error('insufficient')
        ixs.push(solTransferIx(payer, quote.treasury, amount, quote.reference))
      } else {
        const mint = quote.asset.address!
        // Paid from the payer's largest account in that mint (normally its associated account).
        const { best, account } = await tokenBalance(payer, mint)
        if (!account || best < amount) throw new Error('insufficient')
        const dest = await associatedTokenAddress(quote.treasury, mint)
        ixs.push(createAtaIdempotentIx(payer, dest, quote.treasury, mint))
        ixs.push(transferCheckedIx(account, mint, dest, payer, amount, quote.asset.decimals, quote.reference))
      }
      const { blockhash } = await latestBlockhash()
      const tx = buildLegacyTx(payer, blockhash, ixs)
      setBusy('Confirm in your wallet…')
      const { wallet, account: from } = w.conn
      const asked = await askOnce(holdKey, quote, () => {
        onAsked()
        return askWallet(wallet, from, tx)
      })
      if (!asked) onAsked()
    } catch (e) {
      onError(friendly(e, quote))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <WalletChooser state={w} compact />
      {w.error && (
        <p className="m-0 text-[13px] text-error" role="alert">
          {w.error}
        </p>
      )}
      {w.conn && (
        <>
          <button type="button" onClick={pay} disabled={!!busy || disabled} className={`${btnGold} inline-flex min-h-11 items-center justify-center gap-2 px-5 text-[15px] disabled:cursor-not-allowed disabled:opacity-60`}>
            {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Wallet size={16} aria-hidden />}
            {busy ?? `Pay ${quote.amount} ${quote.asset.symbol}`}
          </button>
          <span className="font-mono text-[11px] text-faint">from {shortKey(w.conn.account.address)} on Solana · reference {quote.reference ? shortKey(quote.reference) : 'none'}</span>
        </>
      )}
    </div>
  )
}
