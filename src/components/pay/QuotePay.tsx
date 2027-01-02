import { ArrowUpRight, Clock, CreditCard, Loader2, RefreshCw } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import type { PayAsset, Quote, Result } from '../../pages/developers/api'
import { CopyButton } from '../../pages/developers/Dialog'
import { ErrorLine, Skeleton } from '../../pages/developers/parts'
import { input } from '../../pages/developers/styles'
import { btnOutline } from '../ui'
import { toastError, toastInfo, toastSuccess } from '../ui/toast'
import { AssetMark, AssetPicker } from './AssetPicker'
import { feedExplorer, isSolanaChain, isSolanaSignature, priceSource } from '../solana/constants'
import { closeOrder, openOrder, orderTime, sentOrder } from '../solana/hold'
import { ASKING, arrived, awaitPayment, FAILED, LOOKING, NOT_FOUND, RAN_OUT, SLOW_MS, unknown, verdict } from '../solana/payWait'
import { follow } from '../solana/send'
import { SolanaReferenceWatch } from '../solana/SolanaReferenceWatch'
import { SlowPayment } from './SlowPayment'
import { track } from '../../lib/track'

/* Gully Pay checkout, shared by the dashboard's Plan & billing tab and the public /pay/<invoice> page:
   pick a chain and asset, get a 20-minute quote (exact amount, treasury, price source), pay with one
   click from a wallet or send by hand and paste the hash, then watch it confirm. Every figure comes
   from the server's quote; nothing is priced here. */

const PayWallet = lazy(() => import('./PayWallet'))
const SolanaPayWallet = lazy(() => import('../solana/SolanaPayWallet'))

type Check = { state: 'idle' } | { state: 'looking'; asking: boolean } | { state: 'checking'; hash: string } | { state: 'pending'; hash: string; message: string; slow?: boolean; /** no node has seen it */ lost?: boolean } | { state: 'done'; hash: string } | { state: 'error'; message: string; hash?: string; /** paying again would be a second payment */ closed?: boolean }

export function Field({ label, value, copy, what }: { label: string; value: string; copy?: string; what?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="font-mono text-[11px] tracking-[1px] text-faint">{label}</span>
      <div className="flex items-center gap-2 rounded-input border border-line bg-bg py-1 pr-1 pl-3">
        <span className="min-w-0 flex-1 font-mono text-[13px] break-all text-ink">{value}</span>
        {copy !== undefined && <CopyButton text={copy} what={what} />}
      </div>
    </div>
  )
}

function useNow(on: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [on])
  return now
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const minutesAgo = (iso: string, now: number) => {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000))
  return m < 1 ? 'under a minute ago' : m === 1 ? '1 minute ago' : `${m} minutes ago`
}
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

export interface QuotePayProps {
  assets: PayAsset[]
  /** What is being paid for, e.g. "Pro for 30 days" or an invoice title. */
  label: string
  getQuote: (assetId: string) => Promise<Result<{ quote: Quote }>>
  verify: (quote: Quote, txHash: string) => Promise<Result<unknown>>
  onPaid: (data: unknown, quote: Quote, txHash: string) => void
  /** 'wallet': a signed-in wallet may pay any amount of at least the price; 'exact': only the exact amount matches. */
  match: 'wallet' | 'exact'
  initialAsset?: string | null
  /** false: the caller picked the asset already (initialAsset) and shows its own picker. */
  showPicker?: boolean
  /** Analytics (checkout-started / checkout-paid): what is being bought. Never ids, wallets or hashes. */
  trackAs?: { kind: string; plan?: string }
  /** A payment may be under way: the caller must not offer another one. */
  onLocked?: (locked: boolean) => void
}

export function QuotePay({ onLocked, assets, label, getQuote, verify, onPaid, match, initialAsset = null, showPicker = true, trackAs }: QuotePayProps) {
  const holdKey = `pay:${trackAs?.kind ?? ''}:${label}`
  const [assetId, setAssetId] = useState<string | null>(initialAsset)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [quoteErr, setQuoteErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(!!initialAsset)
  const [hash, setHash] = useState('')
  const [walletErr, setWalletErr] = useState('')
  const [showWallet, setShowWallet] = useState(false)
  const [check, setCheck] = useState<Check>({ state: 'idle' })
  const now = useNow(!!quote)
  // Bumped on unmount, on a new quote and on every new check, so a superseded wait stops.
  const run = useRef(0)
  /** the run that follows an open order */
  const holding = useRef(-1)
  /** A replacement hash pasted while a payment is being waited for, and what ends the pause between two checks. */
  const other = useRef<string | null>(null)
  const hurry = useRef(() => {})
  const quoteRun = useRef(0)
  // Transactions already announced as detected, so polling does not toast again.
  const seen = useRef(new Set<string>())
  useEffect(() => {
    const r = run
    return () => void r.current++
  }, [])

  const asset = assets.find((a) => a.id === (quote?.asset.id ?? assetId)) ?? null
  const txLink = (h: string) => (asset ? `${asset.explorer}/tx/${h}` : null)

  const fetchQuote = (id: string, refresh = false) => {
    const me = ++quoteRun.current
    getQuote(id).then((r) => {
      if (me !== quoteRun.current) return
      setLoading(false)
      if (r.ok) {
        setQuote(r.data.quote)
        if (!refresh && trackAs) track('checkout-started', { ...trackAs, chain: r.data.quote.asset.chain, asset: r.data.quote.asset.symbol })
        if (refresh) toastSuccess('New quote ready', { id: 'pay:quote', detail: `${r.data.quote.amount} ${r.data.quote.asset.symbol}, valid for 20 minutes.` })
      } else setQuoteErr(r.error)
    })
  }

  const load = (id: string) => {
    // Asking again for the same asset (the quote ran out) is a refresh; a new asset is a first quote.
    const refresh = !!quote && quote.asset.id === id
    run.current++
    setAssetId(id)
    setQuote(null)
    setQuoteErr(null)
    setWalletErr('')
    setCheck({ state: 'idle' })
    setLoading(true)
    fetchQuote(id, refresh)
  }

  // Checks the hash and asks again every six seconds until it is known: paid, failed or not this payment. An answer that
  // says nothing (no connection, 429, 5xx) is not a no. On Solana the wait ends when the transaction can no longer get
  // into a block. The other chains have no such end: after ten minutes it asks once a minute, and Pay stays closed.
  const doVerify = async (q: Quote, txHash: string, orderId?: string) => {
    const me = ++run.current
    const over = (s: 'landed' | 'failed' | 'gone') => orderId && closeOrder(holdKey, orderId, s)
    setCheck({ state: 'checking', hash: txHash })
    const fate = isSolanaChain(q.chainId) ? follow(txHash) : null
    const since = orderId ? orderTime(orderId) : Date.now()
    other.current = null
    // One toast per transaction, replaced as it moves on: found, then confirmed (or not).
    const tid = `pay:tx:${txHash}`
    const end = (message: string, closed = false) => {
      over(closed ? 'landed' : message === RAN_OUT ? 'gone' : 'failed')
      setCheck({ state: 'error', hash: txHash, message, closed })
      toastError('Payment not confirmed', { id: tid, detail: message })
    }
    let note = ''
    const paid = (data: Parameters<typeof onPaid>[0], h: string) => {
      over('landed')
      setCheck({ state: 'done', hash: h })
      toastSuccess('Payment confirmed', { id: tid, detail: `${q.amount} ${q.asset.symbol} on ${q.asset.chain}.`, duration: 8000 })
      if (trackAs) track('checkout-paid', { ...trackAs, chain: q.asset.chain, asset: q.asset.symbol })
      onPaid(data, q, h)
    }
    for (;;) {
      const r = await verify(q, txHash)
      if (me !== run.current) return
      const v = verdict(r)
      if (r.ok && v === 'paid') return paid(r.data, txHash)
      const swap: string | null = other.current
      if (swap) {
        const r2 = await verify(q, swap)
        if (me !== run.current) return
        const v2 = verdict(r2)
        if (r2.ok && v2 === 'paid') return paid(r2.data, swap)
        note = `The hash you pasted: ${r2.ok ? ((r2.data as { error?: string } | null)?.error ?? 'waiting for confirmations.') : r2.error}`
        if (v2 !== 'wait' && other.current === swap) other.current = null
      }
      const said = r.ok ? ((r.data as { error?: string } | null)?.error ?? 'Waiting for confirmations.') : r.error
      if (v === 'already') return end(`${said} If this was your payment, it may be counted already: reload this page to see.`, true)
      // for an order the wallet was asked for, only a checked payment counts as over: "no such quote" does not
      if (v === 'ended') return end(said, arrived(said) || (!!orderId && r.status !== 422))
      const f = await fate?.()
      if (me !== run.current) return
      if (f?.k === 'gone') return end(RAN_OUT)
      if (f?.k === 'failed') return end(FAILED)
      const slow = !fate && Date.now() - since >= SLOW_MS
      // The chain knows the transaction (in the mempool or mined, awaiting confirmations).
      if (r.ok && !seen.current.has(txHash) && !unknown(said)) {
        seen.current.add(txHash)
        toastInfo('Transaction detected', { id: tid, detail: said })
      }
      setCheck({ state: 'pending', hash: txHash, message: `${r.ok ? said : 'The payment could not be checked just now.'} ${note}`.trim(), slow, lost: r.ok && unknown(said) })
      await new Promise<void>((ok) => {
        const t = setTimeout(ok, slow ? 60_000 : 6_000)
        hurry.current = () => (clearTimeout(t), ok())
      })
      if (me !== run.current) return
    }
  }

  /** An order the wallet was asked for, here, before a reload or in another tab: follow it to its end, and offer no second payment meanwhile. */
  const resume = async () => {
    const open = openOrder<Quote>(holdKey)
    if (!open || holding.current === run.current) return
    const me = ++run.current
    holding.current = me
    quoteRun.current++ // a quote still on its way would replace the one being paid
    const q = open.about
    setLoading(false)
    setQuoteErr(null)
    setWalletErr('')
    setAssetId(q.asset.id)
    setQuote((was) => (was?.id === q.id ? was : q))
    setShowWallet(true)
    if (!open.sig) setCheck({ state: 'looking', asking: open.s === 'asking' })
    const o = await awaitPayment<Quote>(holdKey, () => me === run.current, (asking) => setCheck({ state: 'looking', asking }))
    if (!o || me !== run.current) return
    if (o.sig) {
      setHash(o.sig)
      return doVerify(q, o.sig, o.id)
    }
    if (o.s === 'none') setWalletErr('The wallet request was declined. Nothing was sent.')
    setCheck(o.s === 'none' ? { state: 'idle' } : { state: 'error', message: NOT_FOUND })
    run.current++
  }
  useEffect(() => {
    const look = () => void resume()
    window.addEventListener('storage', look)
    return () => window.removeEventListener('storage', look)
  })

  useEffect(() => {
    if (openOrder(holdKey)) void Promise.resolve().then(resume)
    else if (initialAsset) fetchQuote(initialAsset)
    // Only on mount (loading starts true for it): later choices go through the picker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Sent from an EVM wallet: written down, so that a reload or a second tab does not offer Pay either. */
  const sent = (q: Quote, h: string) => {
    setHash(h)
    void (sentOrder(holdKey, q, h) ? resume() : doVerify(q, h))
  }

  /** The person says the wallet cancelled it, and no node knows it. */
  const cancelled = () => {
    const o = openOrder(holdKey)
    if (o) closeOrder(holdKey, o.id, 'gone')
    run.current++
    setCheck({ state: 'idle' })
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!quote) return
    if (/^0x[0-9a-fA-F]{64}$/.test(hash.trim()) || (isSolanaChain(quote.chainId) && isSolanaSignature(hash))) {
      if (check.state === 'pending') {
        if (hash.trim().toLowerCase() !== check.hash.toLowerCase()) other.current = hash.trim()
        hurry.current()
      } else doVerify(quote, hash.trim())
    }
    else setCheck({ state: 'error', message: isSolanaChain(quote.chainId) ? 'A Solana transaction signature is 87 or 88 base58 characters.' : 'A transaction hash is 0x followed by 64 hexadecimal characters.' })
  }

  const busy = check.state === 'looking' || check.state === 'checking' || check.state === 'pending'
  const locked = busy || (check.state === 'error' && !!check.closed)
  useEffect(() => onLocked?.(locked), [locked, onLocked])
  const left = quote ? Date.parse(quote.expiresAt) - now : 0
  const expired = !!quote && left <= 0

  // Say once when a quote runs out (the timer chip turns into the "get a new one" button).
  const expiredId = expired && check.state !== 'done' ? quote.id : null
  useEffect(() => {
    if (expiredId) toastInfo('Quote expired', { id: 'pay:quote', detail: 'Get a new quote to pay. A payment already sent in time can still be checked.' })
  }, [expiredId])

  return (
    <div className="flex flex-col gap-5">
      {showPicker && (
        <div className="flex flex-col gap-3">
          <span className="font-mono text-[11px] tracking-[1px] text-faint">PAY WITH</span>
          <AssetPicker assets={assets} value={assetId} onChange={load} disabled={locked} />
        </div>
      )}

      {loading && (
        <div className="flex flex-col gap-3" aria-busy>
          <span className="inline-flex items-center gap-2 font-mono text-[12px] text-muted" role="status">
            <Loader2 size={14} className="animate-spin" aria-hidden /> Getting a quote{asset?.kind === 'native' ? ` from the ${priceSource(asset.chainId)} ${asset.feed?.description} price on ${asset.chain}` : ''}…
          </span>
          <Skeleton h={58} />
        </div>
      )}
      {quoteErr && assetId && <ErrorLine onRetry={() => load(assetId)}>{quoteErr}</ErrorLine>}
      {!assetId && !loading && <p className="m-0 text-[14px] text-muted">Choose a chain and an asset to get the exact amount to send.</p>}

      {quote && asset && (
        <div className={`flex flex-col gap-4 ${showPicker ? 'border-t border-line pt-5' : ''}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-[15px] text-ink">
              <AssetMark asset={asset} />
              {quote.asset.symbol} on {quote.asset.chain}
              <span className="font-mono text-[12px] text-faint">
                · {label} · {quote.usd} USD
              </span>
            </span>
            {expired ? (
              <button type="button" onClick={() => load(asset.id)} disabled={locked} className="inline-flex min-h-10 items-center gap-2 rounded-btn border border-gold-line px-3 font-mono text-[12px] text-gold hover:border-gold disabled:opacity-50">
                <RefreshCw size={13} aria-hidden /> Quote ran out · get a new one
              </button>
            ) : (
              <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-[5px] font-mono text-[12px] ${left < 120_000 ? 'border-[#5a2a24] text-error' : 'border-line-strong text-muted'}`} role="timer" aria-label={`Quote valid for ${mmss(left)}`}>
                <Clock size={13} aria-hidden /> valid {mmss(left)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4 max-[760px]:grid-cols-1">
            <Field label="SEND EXACTLY" value={`${quote.amount} ${quote.asset.symbol}`} copy={quote.amount} what="Amount" />
            <Field label={`TO THE TREASURY ON ${quote.asset.chain.toUpperCase()}`} value={quote.treasury} copy={quote.treasury} what="Address" />
          </div>

          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px] leading-[1.6] text-faint">
            <li>
              Network: {quote.asset.chain}{isSolanaChain(quote.chainId) ? '' : ` (chain id ${quote.chainId})`}.{' '}
              {quote.asset.kind === 'token' ? (
                <>
                  Token:{' '}
                  <a href={`${asset.explorer}/token/${quote.asset.address}`} target="_blank" rel="noopener noreferrer" className="font-mono text-ink-2 underline-offset-4 hover:underline">
                    {quote.asset.symbol} {short(quote.asset.address ?? '')}
                  <span aria-hidden> ↗</span><span className="sr-only"> (opens in a new tab)</span></a>{' '}
                  ({quote.asset.decimals} decimals).
                </>
              ) : (
                <>A plain transfer of the chain’s own coin, not a token.</>
              )}{' '}
              {isSolanaChain(quote.chainId) ? 'Counts once finalized (about 15 s).' : `Counts after ${quote.confirmations} confirmations.`}
            </li>
            {quote.price && (
              <li>
                Priced at 1 {quote.asset.symbol} = {Number(quote.price.answer).toLocaleString('en-US', { maximumFractionDigits: 2 })} USD by the{' '}
                <a href={`${feedExplorer(quote.chainId, asset.explorer)}/address/${quote.price.feed}`} target="_blank" rel="noopener noreferrer" className="text-ink-2 underline-offset-4 hover:underline">
                  {priceSource(quote.chainId)} {quote.price.description} feed
                <span aria-hidden> ↗</span><span className="sr-only"> (opens in a new tab)</span></a>{' '}
                (round {quote.price.roundId.length > 12 ? `…${quote.price.roundId.slice(-8)}` : quote.price.roundId}, updated {minutesAgo(quote.price.updatedAt, now)}), rounded up.
              </li>
            )}
            <li>
              {match === 'wallet'
                ? quote.asset.kind === 'native'
                  ? `The last digits tag this quote as yours. From the wallet you signed in with, at least ${quote.amount} ${quote.asset.symbol} counts; from any other wallet or an exchange, send exactly this amount.`
                  : `The last digits tag this quote as yours, so you can pay from any wallet or exchange. From the wallet you signed in with, any amount of at least ${quote.minAmount} ${quote.asset.symbol} also counts.`
                : 'Send exactly this amount: its last digits tie the payment to this invoice, from any wallet or exchange. A different amount cannot be matched.'}
            </li>
          </ul>

          <div className="grid grid-cols-2 gap-5 border-t border-line pt-5 max-[760px]:grid-cols-1">
            <div className="flex flex-col gap-3">
              <span className="font-mono text-[11px] tracking-[1px] text-faint">ONE CLICK</span>
              {showWallet ? (
                <Suspense fallback={<Skeleton h={44} />}>
                  {isSolanaChain(quote.chainId) ? (
                    <SolanaPayWallet
                      quote={quote}
                      disabled={expired || locked}
                      onError={setWalletErr}
                      holdKey={holdKey}
              onAsked={() => void resume()}
                    />
                  ) : (
                    <PayWallet
                      quote={quote}
                      disabled={expired || locked}
                      onError={setWalletErr}
                      onSent={(h) => sent(quote, h)}
                    />
                  )}
                </Suspense>
              ) : (
                <button type="button" disabled={expired} onClick={() => setShowWallet(true)} className={`${btnOutline} inline-flex min-h-11 items-center justify-center gap-2 border-gold-line px-5 text-[15px] text-gold hover:border-gold disabled:cursor-not-allowed disabled:opacity-50`}>
                  <CreditCard size={16} aria-hidden /> Pay with a wallet
                </button>
              )}
              {expired && <span className="text-[13px] text-faint">Get a new quote to pay from a wallet. A payment you already sent in time can still be checked on the right.</span>}
              {walletErr && <ErrorLine>{walletErr}</ErrorLine>}
              {isSolanaChain(quote.chainId) && (
                <SolanaReferenceWatch
                  quoteId={quote.id}
                  reference={(quote as { reference?: string | null }).reference}
                  active={!locked && check.state !== 'done'}
                  onFound={(h) => {
                    setHash(h)
                    doVerify(quote, h)
                  }}
                />
              )}
            </div>
            <form className="flex flex-col gap-3" onSubmit={submit}>
              <label className="flex flex-col gap-2">
                <span className="font-mono text-[11px] tracking-[1px] text-faint">OR PASTE THE TRANSACTION {isSolanaChain(quote.chainId) ? 'SIGNATURE' : 'HASH'}</span>
                <input className={`${input} font-mono text-[13px]`} value={hash} onChange={(e) => setHash(e.target.value)} placeholder={isSolanaChain(quote.chainId) ? '5h3…' : '0x…'} spellCheck={false} autoComplete="off" />
              </label>
              <button type="submit" disabled={(busy && !(check.state === 'pending' && check.slow)) || !hash.trim()} className={`${btnOutline} inline-flex min-h-11 items-center justify-center gap-2 px-5 text-[15px] disabled:opacity-50`}>
                {busy && <Loader2 size={15} className="animate-spin" aria-hidden />}
                Check payment
              </button>
            </form>
          </div>

          {check.state === 'looking' && (
            <p className="m-0 inline-flex items-start gap-2 text-[13px] leading-[1.6] text-ink-2" role="alert">
              <Loader2 size={14} className="mt-[3px] shrink-0 animate-spin" aria-hidden /> {check.asking ? ASKING : LOOKING}
            </p>
          )}
          {check.state === 'checking' && (
            <p className="m-0 inline-flex items-center gap-2 font-mono text-[12px] text-muted" role="status">
              <Loader2 size={14} className="animate-spin" aria-hidden /> Reading the transaction on {quote.asset.chain}…
            </p>
          )}
          {check.state === 'pending' && (
            <p className="m-0 inline-flex flex-wrap items-center gap-2 font-mono text-[12px] text-muted" role="status">
              <Loader2 size={14} className="animate-spin" aria-hidden /> Pending: {check.message} Checking every {check.slow ? 'minute' : 'few seconds'}.{' '}
              {txLink(check.hash) && (
                <a href={txLink(check.hash)!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-ink-2 underline-offset-4 hover:underline">
                  View on explorer <ArrowUpRight size={11} aria-hidden />
                <span className="sr-only"> (opens in a new tab)</span></a>
              )}
            </p>
          )}
          {check.state === 'pending' && check.slow && <SlowPayment lost={check.lost} onCancelled={cancelled} />}
          {check.state === 'done' && (
            <p className="m-0 font-mono text-[12px] text-green" role="status">
              Confirmed.
            </p>
          )}
          {check.state === 'error' && <ErrorLine>{check.message}</ErrorLine>}
        </div>
      )}
    </div>
  )
}
