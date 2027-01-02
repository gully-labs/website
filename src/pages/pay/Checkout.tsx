import { ArrowUpRight, ChevronDown, Clock, Copy, CreditCard, Download, ExternalLink, FileText, Loader2, QrCode as QrIcon, RefreshCw, TriangleAlert } from 'lucide-react'
import { createPortal } from 'react-dom'
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { GhostChart } from '../../components/charts/GhostChart'
import { AssetPicker } from '../../components/pay/AssetPicker'
import { SlowPayment } from '../../components/pay/SlowPayment'
import { SecuredBy } from '../../components/pay/SecuredBy'
import { TokenLogo } from '../../components/logos/TokenLogo'
import { btnOutline } from '../../components/ui'
import { payApi, type Quote } from './api'
import { fmtTime, type Invoice } from './invoice'
import { QrCode } from './QrCode'
import { copyWithToast, toastError, toastInfo, toastSuccess } from '../../components/ui/toast'
import { feedExplorer, isSolanaChain, isSolanaSignature, priceSource } from '../../components/solana/constants'
import { closeOrder, openOrder, orderTime, sentOrder } from '../../components/solana/hold'
import { ASKING, arrived, awaitPayment, FAILED, LOOKING, NOT_FOUND, RAN_OUT, SLOW_MS, unknown, verdict } from '../../components/solana/payWait'
import { follow } from '../../components/solana/send'
import { SolanaReferenceWatch } from '../../components/solana/SolanaReferenceWatch'
import { accentOf, GULLY_BRAND, storeName, type Brand } from './brand'
import { MobilePayBar } from './CheckoutFrame'
import { track } from '../../lib/track'

/* The payment panel of one open invoice (/pay/<id>, /pay/m/<id>; also where a pay link lands), in the
   standalone checkout: 1) network and token, 2) the exact amount with copy buttons and the quote's
   countdown, 3) Pay with wallet (wagmi + RainbowKit, loaded only when asked for) or Scan QR (EIP-681 /
   Solana Pay, built by the server) with a pasted-hash fallback, 4) the live status: waiting, seen,
   confirmations, paid. The paid state shows the receipt with a download and a way back to the store.
   Every figure is the server's. The wallet components' transaction logic is theirs alone (PayWallet.tsx,
   SolanaPayWallet.tsx): this file only places them. */

const PayWallet = lazy(() => import('../../components/pay/PayWallet'))
const SolanaPayWallet = lazy(() => import('../../components/solana/SolanaPayWallet'))
// The live block track, the network fee and the native-coin price chart (ECharts loads with them, on demand).
const BlockTrack = lazy(() => import('./PayCharts').then((m) => ({ default: m.BlockTrack })))
const NetworkFee = lazy(() => import('./PayCharts').then((m) => ({ default: m.NetworkFee })))
const PriceChart = lazy(() => import('./PayCharts').then((m) => ({ default: m.PriceChart })))
const chartWait = <span className="block h-[88px] animate-pulse rounded-input bg-surface-deep" />

type Check = { s: 'idle' } | { s: 'looking'; asking: boolean } | { s: 'checking'; hash: string } | { s: 'pending'; hash: string; confirmations: number; needed: number; message: string; slow?: boolean; /** no node has seen it */ lost?: boolean } | { s: 'error'; message: string; hash?: string; /** paying again would be a second payment */ closed?: boolean } | { s: 'done'; hash: string }

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`
const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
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

/** The left column's slot (#pay-aside in the order summary) on desktop, where the live chart and the QR sit beside the panel. Null on a phone or where the page has no slot. */
function useAside() {
  const [node, setNode] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const sync = () => setNode(mq.matches ? document.getElementById('pay-aside') : null)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])
  return node
}

export function CopyChip({ text, label, size = 'sm' }: { text: string; label: string; size?: 'sm' | 'md' }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      onClick={() =>
        copyWithToast(text, label === 'Copy' ? 'Text' : label).then((ok) => {
          if (!ok) return
          setDone(true)
          setTimeout(() => setDone(false), 1600)
        })
      }
      className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-btn border px-3 font-mono transition-colors ${size === 'md' ? 'text-[13px]' : 'text-[12px]'} ${done ? 'border-success-line text-green' : 'border-line-strong text-ink-2 hover:border-gold hover:text-ink'}`}
      aria-label={done ? `${label} copied` : `Copy ${label}`}
    >
      <Copy size={13} aria-hidden /> {done ? 'Copied' : label}
    </button>
  )
}

function Row({ k, v, copy, copyLabel }: { k: string; v: string; copy?: string; copyLabel?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="font-mono text-[11px] tracking-[1px] text-faint">{k}</span>
      <div className="flex min-w-0 items-center gap-2 rounded-input border border-line bg-bg py-1 pr-1 pl-3">
        <span className="min-w-0 flex-1 font-mono text-[13px] break-all text-ink">{v}</span>
        {copy !== undefined && <CopyChip text={copy} label={copyLabel ?? 'Copy'} />}
      </div>
    </div>
  )
}

/** A numbered step of the payment panel. */
function Step({ n, title, aside, children }: { n: number; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2" aria-label={`${n}. ${title}`}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-[14px] font-semibold text-ink">
          <span aria-hidden className="grid size-6 place-items-center rounded-full border border-line-strong font-mono text-[11px] text-dim">
            {n}
          </span>
          {title}
        </span>
        {aside}
      </header>
      {children}
    </section>
  )
}

export type Phase = 'choose' | 'send' | 'confirming' | 'paid'

/** Where the payment stands: waiting for it, seen on chain, confirming (with progress), paid. Animated: the live step pulses, the track fills. */
export function StatusTrack({ check, hasQuote, needed }: { check: Check; hasQuote: boolean; needed: number }) {
  const idx = check.s === 'done' ? 3 : check.s === 'pending' ? 2 : check.s === 'checking' ? 1 : 0
  const have = check.s === 'pending' ? check.confirmations : check.s === 'done' ? needed : 0
  const steps = ['Waiting', 'Seen on chain', check.s === 'pending' ? `Confirming ${have}/${check.needed}` : 'Confirming', 'Paid']
  const text = check.s === 'done' ? 'Paid.' : check.s === 'pending' ? `${check.message} Checking every few seconds.` : check.s === 'checking' ? 'Reading the transaction on chain…' : check.s === 'looking' ? 'Looking for your payment on Solana…' : hasQuote ? 'Send the amount from your wallet; this page notices on its own.' : 'Pick a network and token to get the exact amount.'
  return (
    <div className="flex flex-col gap-2" role="status" aria-live="polite" data-testid="status-track" data-step={idx}>
      <ol className="m-0 grid list-none grid-cols-4 gap-[6px] p-0 max-[420px]:gap-[4px]" aria-label="Payment status">
        {steps.map((l, i) => {
          const on = i <= idx && (hasQuote || i === 0)
          const live = i === idx && check.s !== 'done'
          return (
            <li key={i} className="flex min-w-0 flex-col gap-[6px]" aria-current={i === idx ? 'step' : undefined}>
              <span className={`relative h-1 overflow-hidden rounded-full ${i < idx || check.s === 'done' ? 'bg-green' : 'bg-grid'}`}>
                {live && hasQuote && <span className="absolute inset-y-0 left-0 rounded-full bg-gold transition-[width] duration-500" style={{ width: i === 2 && check.s === 'pending' ? `${Math.min(100, Math.round((have / Math.max(1, check.needed)) * 100))}%` : '50%' }} />}
              </span>
              <span className={`inline-flex min-w-0 items-start gap-1 text-[11.5px] leading-tight max-[420px]:text-[11px] ${on ? 'text-ink' : 'text-faint'}`}>
                {live && hasQuote && <i aria-hidden className="size-[6px] shrink-0 animate-blink rounded-full bg-gold max-[420px]:mt-[3px]" />}
                <span className="min-w-0 break-words [overflow-wrap:anywhere]">{l}</span>
              </span>
            </li>
          )
        })}
      </ol>
      <span className="text-[12.5px] leading-[1.5] text-muted">{text}</span>
    </div>
  )
}

export function ConfirmBar({ n, needed, done = false }: { n: number; needed: number; done?: boolean }) {
  const pct = needed ? Math.min(100, Math.round((n / needed) * 100)) : 0
  return (
    <div className="flex flex-col gap-2">
      <span className="flex justify-between font-mono text-[11px] text-dim">
        <span>Confirmations</span>
        <span>
          {n} / {needed}
        </span>
      </span>
      <span className="h-2 overflow-hidden rounded-full bg-grid" role="progressbar" aria-valuemin={0} aria-valuemax={needed} aria-valuenow={n} aria-label="Confirmations">
        <span className={`block h-full rounded-full transition-[width] duration-300 ${done ? 'bg-green' : 'bg-gold'}`} style={{ width: `${pct}%` }} />
      </span>
    </div>
  )
}

/** A check mark that draws itself (a plain fade under reduced motion: gl-draw is redefined there). */
export function AnimatedCheck({ size = 56 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 56 56" fill="none" aria-hidden className="shrink-0">
      <circle cx="28" cy="28" r="25" stroke="#1f6b4f" strokeWidth="2" pathLength={1} strokeDasharray={1} style={{ animation: 'gl-draw .6s ease both' }} />
      <circle cx="28" cy="28" r="25" fill="rgba(61,220,151,.10)" style={{ animation: 'gl-fade .4s ease both' }} />
      <path d="M17 29l7.5 7.5L39.5 21" stroke="#3ddc97" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} style={{ animation: 'gl-draw .5s .35s ease both' }} />
    </svg>
  )
}

/** The success panel of a paid invoice: the receipt (amount, tx, time, store), a download and the way back. */
export function PaidPanel({ invoice, brand = GULLY_BRAND, receiptPath = `/pay/${invoice.id}/receipt` }: { invoice: Invoice; brand?: Brand; receiptPath?: string }) {
  const p = invoice.payment
  const paidAsset = p ? invoice.assets.find((a) => a.id === p.asset) : undefined
  const who = brand.gully ? 'Gully Labs' : storeName(brand)
  const accent = accentOf(brand)
  return (
    <div className="flex flex-col gap-5" data-testid="state-paid">
      <div className="flex items-start gap-4">
        <AnimatedCheck />
        <div className="flex min-w-0 flex-col gap-1 pt-1">
          <span className="text-[22px] leading-none font-semibold text-ink">Payment received</span>
          <span className="text-[14px] leading-[1.5] text-muted">{p ? `${p.amount} ${p.symbol} on ${p.chain} to ${who}, confirmed ${fmtTime(invoice.paidAt)}.` : `Paid ${fmtTime(invoice.paidAt)}.`}</span>
        </div>
      </div>
      {p && (
        <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-input border border-line bg-bg px-4 py-3 font-mono text-[12px]" data-testid="receipt">
          <dt className="text-faint">AMOUNT</dt>
          <dd className="m-0 break-all text-ink">
            {paidAsset && <TokenLogo symbol={p.symbol} chain={paidAsset.chainKey} address={paidAsset.address} size={16} decorative className="mr-1.5 -mt-0.5 align-middle" />}
            {p.amount} {p.symbol}
            {p.usd ? <span className="text-faint"> · {p.usd} USD</span> : null}
          </dd>
          <dt className="text-faint">TO</dt>
          <dd className="m-0 break-all text-ink-2">
            {who}
            {p.to ? <span className="text-faint"> · {short(p.to)}</span> : null}
          </dd>
          <dt className="text-faint">FROM</dt>
          <dd className="m-0 break-all text-ink-2">{p.from}</dd>
          <dt className="text-faint">TX</dt>
          <dd className="m-0 break-all">
            {p.txUrl ? (
              <a href={p.txUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-ink-2 underline-offset-4 hover:text-gold hover:underline">
                {short(p.txHash)} <ArrowUpRight size={12} aria-hidden />
              <span className="sr-only"> (opens in a new tab)</span></a>
            ) : (
              short(p.txHash)
            )}
          </dd>
          <dt className="text-faint">TIME</dt>
          <dd className="m-0 text-ink-2">{fmtTime(invoice.paidAt)}</dd>
          <dt className="text-faint">BLOCK</dt>
          <dd className="m-0 text-ink-2">{p.blockNumber}</dd>
        </dl>
      )}
      {p && paidAsset && (
        <div className="grid grid-cols-1 gap-4 rounded-input border border-line bg-bg p-3">
          <Suspense fallback={chartWait}>
            <BlockTrack chainId={paidAsset.chainId} chain={p.chain} needed={paidAsset.confirmations} have={paidAsset.confirmations} state="done" solana={isSolanaChain(paidAsset.chainId)} />
            {paidAsset.kind === 'native' && p.price && <PriceChart asset={paidAsset} quoted={{ answer: p.price.answer, updatedAt: p.price.updatedAt, label: 'paid at' }} />}
          </Suspense>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <Link to={`${receiptPath}?print=1`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-btn px-5 text-[15px] font-semibold transition-colors hover:brightness-110" style={{ background: accent.fill, color: accent.onFill }} data-testid="download-receipt">
          <Download size={16} aria-hidden /> Download receipt
        <span aria-hidden> ↗</span><span className="sr-only"> (opens in a new tab)</span></Link>
        <Link to={receiptPath} className={`${btnOutline} inline-flex min-h-11 items-center gap-2 px-5 text-[15px]`}>
          <FileText size={16} aria-hidden /> View receipt
        </Link>
        {p?.txUrl && (
          <a href={p.txUrl} target="_blank" rel="noopener noreferrer" className={`${btnOutline} inline-flex min-h-11 items-center gap-2 px-5 text-[15px]`}>
            Explorer <ArrowUpRight size={15} aria-hidden />
          <span className="sr-only"> (opens in a new tab)</span></a>
        )}
        {brand.website && !brand.gully && (
          <a href={brand.website} rel="noopener noreferrer nofollow" className={`${btnOutline} inline-flex min-h-11 items-center gap-2 px-5 text-[15px]`} data-testid="return-to-store">
            Return to {storeName(brand)} <ExternalLink size={14} aria-hidden />
          </a>
        )}
      </div>
    </div>
  )
}

/** Base units as a decimal string, BigInt only (no float rounding). */
function units(raw: string, decimals: number): string {
  const v = BigInt(raw)
  const d = 10n ** BigInt(decimals)
  const frac = (v % d).toString().padStart(decimals, '0').replace(/0+$/, '')
  return frac ? `${v / d}.${frac}` : `${v / d}`
}

export interface CheckoutProps {
  invoice: Invoice
  initialAsset: string | null
  onPaid: (i: Invoice) => void
  onPhase?: (p: Phase) => void
  /** Merchant stores (src/pages/merchant-pay): their own API base and the store paid, instead of the Gully Labs treasury. */
  api?: string
  payee?: string
  brand?: Brand
}

/** The live part of an open invoice's checkout. */
export function Checkout({ invoice, initialAsset, onPaid, onPhase, api = `/api/pay/${invoice.id}`, payee, brand = GULLY_BRAND }: CheckoutProps) {
  const assets = invoice.assets
  const start = initialAsset && assets.some((a) => a.id === initialAsset) ? initialAsset : assets.length === 1 ? assets[0].id : null
  const [assetId, setAssetId] = useState<string | null>(start)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [quoteErr, setQuoteErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(!!start)
  const [hash, setHash] = useState('')
  const [walletErr, setWalletErr] = useState('')
  const [showWallet, setShowWallet] = useState(false)
  const [tab, setTab] = useState<'wallet' | 'qr'>('wallet')
  const [check, setCheck] = useState<Check>({ s: 'idle' })
  const holdKey = `pay:${api}`
  const now = useNow(!!quote)
  const asideNode = useAside()
  const run = useRef(0)
  /** the run that follows an open order */
  const holding = useRef(-1)
  /** A replacement hash pasted while a payment is being waited for, and what ends the pause between two checks. */
  const other = useRef<string | null>(null)
  const hurry = useRef(() => {})
  const quoteRun = useRef(0)
  const walletSlot = useRef<HTMLDivElement>(null)
  const pickerSlot = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const r = run
    return () => void r.current++
  }, [])

  const asset = assets.find((a) => a.id === (quote?.asset.id ?? assetId)) ?? null
  const busy = check.s === 'looking' || check.s === 'checking' || check.s === 'pending'
  const locked = busy || (check.s === 'error' && !!check.closed)
  const left = quote ? Date.parse(quote.expiresAt) - now : 0
  const expired = !!quote && left <= 0
  const phase: Phase = check.s === 'done' ? 'paid' : busy ? 'confirming' : quote ? 'send' : 'choose'
  useEffect(() => onPhase?.(phase), [phase, onPhase])
  const who = payee ?? (brand.gully ? 'the Gully Labs treasury' : storeName(brand))
  const accent = accentOf(brand)
  // Analytics kind: a merchant store's invoice, or one of ours (plans paid by invoice, scans, admin invoices, pay links).
  const kind = api.startsWith('/api/pay/m/') ? 'store' : 'invoice'

  const fetchQuote = (id: string, refresh = false) => {
    const me = ++quoteRun.current
    payApi<{ quote: Quote }>(`${api}/quote`, { method: 'POST', body: { asset: id } }).then((r) => {
      if (me !== quoteRun.current) return
      setLoading(false)
      if (r.ok) {
        setQuote(r.data.quote)
        if (!refresh) track('checkout-started', { kind, chain: r.data.quote.asset.chain, asset: r.data.quote.asset.symbol })
        if (refresh) toastSuccess('New quote ready', { id: 'pay:quote', detail: `${r.data.quote.amount} ${r.data.quote.asset.symbol}, valid for 20 minutes.` })
      } else setQuoteErr(r.error)
    })
  }

  // Say once when a quote runs out (the timer turns into "get a new one").
  const expiredId = expired && check.s !== 'done' ? quote.id : null
  useEffect(() => {
    if (expiredId) toastInfo('Quote expired', { id: 'pay:quote', detail: 'Get a new quote to pay. A payment already sent in time can still be checked.' })
  }, [expiredId])
  // Transactions already announced as detected, so polling does not toast again.
  const seen = useRef(new Set<string>())

  const load = (id: string) => {
    // Asking again for the same asset (the quote ran out) is a refresh; a new asset is a first quote.
    const refresh = !!quote && quote.asset.id === id
    run.current++
    setAssetId(id)
    setQuote(null)
    setQuoteErr(null)
    setWalletErr('')
    setCheck({ s: 'idle' })
    setLoading(true)
    fetchQuote(id, refresh)
  }

  // Checks the hash and asks again every six seconds until it is known: paid, failed or not this payment. An answer that
  // says nothing (no connection, 429, 5xx) is not a no. On Solana the wait ends when the transaction can no longer get
  // into a block. The other chains have no such end: after ten minutes it asks once a minute, and Pay stays closed.
  const verify = async (q: Quote, txHash: string, orderId?: string) => {
    const me = ++run.current
    const over = (s: 'landed' | 'failed' | 'gone') => orderId && closeOrder(holdKey, orderId, s)
    setCheck({ s: 'checking', hash: txHash })
    const fate = isSolanaChain(q.chainId) ? follow(txHash) : null
    const since = orderId ? orderTime(orderId) : Date.now()
    other.current = null
    // One toast per transaction, replaced as it moves on: detected, then confirmed (or not).
    const tid = `pay:tx:${txHash}`
    const paid = (i: Invoice, h = txHash) => {
      over('landed')
      setCheck({ s: 'done', hash: h })
      toastSuccess('Payment confirmed', { id: tid, detail: `${q.amount} ${q.asset.symbol} on ${q.asset.chain}.`, duration: 8000 })
      track('checkout-paid', { kind, chain: q.asset.chain, asset: q.asset.symbol })
      onPaid(i)
    }
    const end = (message: string, closed = false) => {
      over(closed ? 'landed' : message === RAN_OUT ? 'gone' : 'failed')
      setCheck({ s: 'error', hash: txHash, message, closed })
      toastError('Payment not confirmed', { id: tid, detail: message })
    }
    const ask = (h: string) => payApi<{ invoice?: Invoice; error?: string; confirmations?: number; needed?: number }>(`${api}/verify`, { method: 'POST', body: { quoteId: q.id, txHash: h } })
    let note = ''
    for (;;) {
      const r = await ask(txHash)
      if (me !== run.current) return
      const v = verdict(r)
      if (r.ok && v === 'paid' && r.data?.invoice) return paid(r.data.invoice)
      const swap: string | null = other.current
      if (swap) {
        const r2 = await ask(swap)
        if (me !== run.current) return
        const v2 = verdict(r2)
        if (r2.ok && v2 === 'paid' && r2.data?.invoice) return paid(r2.data.invoice, swap)
        note = `The hash you pasted: ${r2.ok ? (r2.data?.error ?? 'waiting for confirmations.') : r2.error}`
        if (v2 !== 'wait' && other.current === swap) other.current = null
      }
      const said = r.ok ? (r.data?.error ?? 'Waiting for confirmations.') : r.error
      if (v === 'already') {
        // the answer that said "paid" may have been lost on the way: the invoice itself knows
        const now = await payApi<{ invoice?: Invoice }>(api)
        if (me !== run.current) return
        if (now.ok && now.data?.invoice?.status === 'paid') return paid(now.data.invoice)
        return end(said, true)
      }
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
      setCheck({ s: 'pending', hash: txHash, confirmations: r.ok ? (r.data?.confirmations ?? 0) : 0, needed: r.ok ? (r.data?.needed ?? q.confirmations) : q.confirmations, message: `${r.ok ? said : 'The payment could not be checked just now.'} ${note}`.trim(), slow, lost: r.ok && unknown(said) })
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
    if (!open.sig) setCheck({ s: 'looking', asking: open.s === 'asking' })
    const o = await awaitPayment<Quote>(holdKey, () => me === run.current, (asking) => setCheck({ s: 'looking', asking }))
    if (!o || me !== run.current) return
    if (o.sig) {
      setHash(o.sig)
      return verify(q, o.sig, o.id)
    }
    if (o.s === 'none') setWalletErr('The wallet request was declined. Nothing was sent.')
    setCheck(o.s === 'none' ? { s: 'idle' } : { s: 'error', message: NOT_FOUND })
    run.current++
  }
  useEffect(() => {
    const look = () => void resume()
    window.addEventListener('storage', look)
    return () => window.removeEventListener('storage', look)
  })

  useEffect(() => {
    if (openOrder(holdKey)) void Promise.resolve().then(resume)
    else if (start) fetchQuote(start)
    // Only on mount (loading starts true for it): later choices go through the picker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Sent from an EVM wallet: written down, so that a reload or a second tab does not offer Pay either. */
  const sent = (q: Quote, h: string) => {
    setHash(h)
    void (sentOrder(holdKey, q, h) ? resume() : verify(q, h))
  }

  /** The person says the wallet cancelled it, and no node knows it. */
  const cancelled = () => {
    const o = openOrder(holdKey)
    if (o) closeOrder(holdKey, o.id, 'gone')
    run.current++
    setCheck({ s: 'idle' })
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!quote) return
    const h = hash.trim()
    if (/^0x[0-9a-fA-F]{64}$/.test(h) || (isSolanaChain(quote.chainId) && isSolanaSignature(h))) {
      if (check.s === 'pending') {
        if (h.toLowerCase() !== check.hash.toLowerCase()) other.current = h
        hurry.current()
      } else verify(quote, h)
    }
    else setCheck({ s: 'error', message: isSolanaChain(quote.chainId) ? 'A Solana transaction signature is 87 or 88 base58 characters.' : 'A transaction hash is 0x followed by 64 hexadecimal characters.' })
  }

  const txLink = (h: string) => (asset ? `${asset.explorer}/tx/${h}` : null)

  /** The sticky bar's button: shows the wallet button (first time) or presses it, and brings it into view. */
  const payNow = () => {
    if (!quote) return pickerSlot.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    const btn = walletSlot.current?.querySelector('button')
    if (tab !== 'wallet') setTab('wallet')
    if (showWallet && btn && !btn.disabled) btn.click()
    else setShowWallet(true)
    walletSlot.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const wallet = quote && (
    <div ref={walletSlot} className="flex flex-col gap-2">
      {showWallet ? (
        <Suspense fallback={<span className="block h-11 animate-pulse rounded-btn bg-surface-deep" />}>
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
        <button type="button" disabled={expired || locked} onClick={() => setShowWallet(true)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-btn px-5 text-[15px] font-semibold transition-[filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50" style={{ background: accent.fill, color: accent.onFill }} data-testid="pay-with-wallet">
          <CreditCard size={16} aria-hidden /> Pay with wallet
        </button>
      )}
    </div>
  )

  const qrBlock = quote && asset && (
    <div id="pay-qr" className="flex flex-col gap-3 rounded-input border border-line bg-bg p-3" style={{ animation: 'gl-fade .25s ease both' }}>
      <div className="flex flex-wrap items-start gap-4">
        <div className="relative mx-auto shrink-0 sm:mx-0">
          <div className={expired ? 'opacity-15 blur-[2px]' : ''} aria-hidden={expired}>
            <QrCode value={quote.uri} size={144} label={`Wallet payment request: ${quote.amount} ${quote.asset.symbol} on ${quote.asset.chain} to ${who}`} />
          </div>
          {expired && (
            <div className="absolute inset-0 flex items-center justify-center p-3">
              <button type="button" onClick={() => load(asset.id)} disabled={locked} className="inline-flex min-h-11 items-center gap-2 rounded-btn bg-gold px-4 text-[14px] font-semibold text-bg hover:bg-gold-hover disabled:opacity-60">
                <RefreshCw size={15} aria-hidden /> New quote
              </button>
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-3">
          <span className="text-[13px] leading-[1.55] text-ink-2">Scan this with your wallet app, or copy the details in by hand.</span>
          <Row k={`${brand.gully ? 'TREASURY' : 'WALLET'} ON ${quote.asset.chain.toUpperCase()}`} v={quote.treasury} copy={quote.treasury} copyLabel="Address" />
          {quote.asset.kind === 'token' && quote.asset.address ? <Row k={`${quote.asset.symbol} CONTRACT · ${quote.asset.decimals} DECIMALS`} v={quote.asset.address} copy={quote.asset.address} copyLabel="Contract" /> : <Row k="ASSET" v={`${quote.asset.chain}’s own coin (a plain transfer, not a token)`} />}
        </div>
      </div>
      <p className="m-0 flex items-start gap-2 text-[12.5px] leading-[1.55] text-muted">
        <TriangleAlert size={14} className="mt-[2px] shrink-0 text-gold" aria-hidden />
        <span>Check the amount, the network and the address in your wallet before sending. Not every wallet reads the QR’s amount; if yours does not, copy it in. Send exactly this amount: its last digits tie the payment to this invoice.</span>
      </p>
    </div>
  )

  // The seal: Gully Labs' invoices link the treasury the quote (or the checkout config) gives, on this chain's explorer.
  const treasuryAddr = brand.gully ? (quote?.treasury ?? (invoice.checkout.enabled ? invoice.checkout.treasury : null)) : null
  const sealAsset = asset ?? assets[0]
  const sealSolana = isSolanaChain(sealAsset?.chainId)
  const seal = <SecuredBy merchant={brand.gully ? null : storeName(brand)} treasury={treasuryAddr} treasuryHref={treasuryAddr && sealAsset ? `${sealAsset.explorer}/${sealSolana ? 'account' : 'address'}/${treasuryAddr}` : null} safe={!sealSolana} />

  const tabBtn = (id: 'wallet' | 'qr', label: string, icon: ReactNode, testId: string) => (
    <button
      type="button"
      role="tab"
      id={`pay-tab-${id}`}
      aria-selected={tab === id}
      aria-controls={`pay-panel-${id}`}
      tabIndex={tab === id ? 0 : -1}
      onClick={() => setTab(id)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          const next = id === 'wallet' ? 'qr' : 'wallet'
          setTab(next)
          document.getElementById(`pay-tab-${next}`)?.focus()
        }
      }}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-[8px] px-3 text-[14px] font-medium transition-colors ${tab === id ? 'bg-surface text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong)]' : 'text-muted hover:text-ink'}`}
      data-testid={testId}
    >
      {icon} {label}
    </button>
  )

  // The live charts: the chain's block track (ticks, the confirmations filling, the target), the payment's network fee
  // (tokens) and the coin's price (native). Beside the panel on a wide screen, inside Status on a phone.
  const liveCharts =
    quote && asset ? (
      <div className="flex flex-col gap-4">
        <Suspense fallback={chartWait}>
          <BlockTrack
            chainId={quote.chainId}
            chain={quote.asset.chain}
            needed={check.s === 'pending' ? check.needed : quote.confirmations}
            have={check.s === 'pending' ? check.confirmations : 0}
            state={check.s === 'done' ? 'done' : check.s === 'pending' ? 'pending' : check.s === 'checking' ? 'checking' : 'waiting'}
            solana={isSolanaChain(quote.chainId)}
          />
          {quote.asset.kind === 'token' && !isSolanaChain(quote.chainId) && <NetworkFee chainId={quote.chainId} chain={quote.asset.chain} split={!!quote.split} />}
          {quote.asset.kind === 'native' && <PriceChart asset={quote.asset} quoted={quote.price ? { answer: quote.price.answer, updatedAt: quote.price.updatedAt } : null} />}
        </Suspense>
      </div>
    ) : null

  return (
    <div className="flex flex-col gap-4">
      <StatusTrack check={check} hasQuote={!!quote} needed={quote?.confirmations ?? 0} />

      <Step n={1} title="Network and token">
        <div ref={pickerSlot}>
          <AssetPicker assets={assets} value={assetId} onChange={load} disabled={locked} />
        </div>
        {!assetId && !loading && <p className="m-0 text-[12.5px] text-muted">Choose a token to get the exact amount to send.</p>}
      </Step>

      {loading && (
        <div className="flex flex-col gap-3" aria-busy>
          <span className="inline-flex items-center gap-2 font-mono text-[12px] text-muted" role="status">
            <Loader2 size={14} className="animate-spin" aria-hidden /> Getting a quote{asset?.kind === 'native' ? ` from the ${priceSource(asset.chainId)} ${asset.feed?.description} price on ${asset.chain}` : ''}…
          </span>
          <span className="block h-[140px] animate-pulse rounded-card bg-surface-deep" />
        </div>
      )}
      {quoteErr && assetId && (
        <div className="flex flex-wrap items-center gap-3 rounded-input border border-[#5a2a24] bg-[rgba(255,138,122,.06)] px-4 py-3 text-[14px] text-error" role="alert">
          <TriangleAlert size={16} aria-hidden /> <span className="min-w-0 flex-1">{quoteErr}</span>
          <button type="button" onClick={() => load(assetId)} className={`${btnOutline} min-h-11 px-4 text-[14px]`}>
            Try again
          </button>
        </div>
      )}

      {quote && asset && (
        <>
          <Step
            n={2}
            title="Amount to send"
            aside={
              expired ? (
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-2 rounded-full border border-[#5a2a24] px-3 py-[3px] font-mono text-[12px] text-error">
                    <Clock size={13} aria-hidden /> quote ran out
                  </span>
                  <button type="button" onClick={() => load(asset.id)} disabled={locked} className="inline-flex min-h-11 items-center gap-2 rounded-btn bg-gold px-4 text-[14px] font-semibold text-bg hover:bg-gold-hover disabled:opacity-60">
                    <RefreshCw size={15} aria-hidden /> New quote
                  </button>
                </span>
              ) : (
                <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-[3px] font-mono text-[12px] ${left < 120_000 ? 'border-[#5a2a24] text-error' : 'border-line-strong text-muted'}`} role="timer" aria-label={`Quote valid for ${mmss(left)}`}>
                  <Clock size={13} aria-hidden /> valid {mmss(left)}
                </span>
              )
            }
          >
            <div className="flex flex-col gap-2 rounded-input border border-line bg-bg p-3">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <span className={`inline-flex min-w-0 items-center gap-3 font-display text-[clamp(26px,6vw,34px)] leading-none font-extrabold break-all ${expired ? 'text-faint line-through' : 'text-ink'}`} data-testid="quote-amount">
                  <TokenLogo symbol={quote.asset.symbol} chain={asset.chainKey} address={quote.asset.address} size={24} decorative />
                  <span>
                    {quote.amount} <span className={expired ? '' : 'text-gold'}>{quote.asset.symbol}</span>
                  </span>
                </span>
                {!expired && <CopyChip text={quote.amount} label="Copy amount" size="md" />}
              </div>
              <span className="font-mono text-[12px] leading-[1.5] text-dim">
                = {quote.usd} USD on {quote.asset.chain} · {quote.asset.kind === 'native' && quote.price ? `1 ${quote.asset.symbol} = ${Number(quote.price.answer).toLocaleString('en-US', { maximumFractionDigits: 2 })} USD (${priceSource(quote.chainId)}), rounded up` : 'stablecoin, 1:1, plus a tag in the last digits'}
              </span>
            </div>
          </Step>

          <Step n={3} title="Pay">
            <div role="tablist" aria-label="How to pay" className="grid grid-cols-2 gap-1 rounded-btn border border-line bg-bg p-1">
              {tabBtn('wallet', 'Wallet', <CreditCard size={15} aria-hidden />, 'tab-wallet')}
              {tabBtn('qr', 'QR & manual', <QrIcon size={15} aria-hidden />, 'scan-qr')}
            </div>

            <div id="pay-panel-wallet" role="tabpanel" aria-labelledby="pay-tab-wallet" hidden={tab !== 'wallet'} className="flex flex-col gap-3">
              {wallet}
              {tab === 'wallet' && seal}
              <span className="text-[12px] leading-[1.5] text-faint">
                {quote.split
                  ? `Sends exactly ${quote.amount} ${quote.asset.symbol} in one transaction through Request Network's fee contract: ${units(quote.split.merchantRaw, quote.asset.decimals)} to the merchant and ${units(quote.split.feeRaw, quote.asset.decimals)} Gully Pay fee. Your wallet first asks to allow exactly that amount if it has not already.`
                  : `Sends exactly ${quote.amount} ${quote.asset.symbol} from the wallet you connect, after switching it to ${quote.asset.chain}.`}
              </span>
            </div>
            {tab === 'qr' && (
              <div id="pay-panel-qr" role="tabpanel" aria-labelledby="pay-tab-qr" className="flex flex-col gap-3">
                {qrBlock}
                {seal}
              </div>
            )}

            {isSolanaChain(quote.chainId) && (
              <SolanaReferenceWatch
                quoteId={quote.id}
                reference={(quote as { reference?: string | null }).reference}
                active={!locked && check.s !== 'done'}
                onFound={(h) => {
                  setHash(h)
                  verify(quote, h)
                }}
              />
            )}
            {walletErr && (
              <p className="m-0 text-[13px] text-error" role="alert">
                {walletErr}
              </p>
            )}

            <details className="group rounded-input border border-line bg-bg">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 text-[13px] text-ink-2 [&::-webkit-details-marker]:hidden">
                Paid from another wallet? Paste the transaction {isSolanaChain(quote.chainId) ? 'signature' : 'hash'}
                <ChevronDown size={15} className="shrink-0 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <form className="flex flex-col gap-3 px-4 pb-4" onSubmit={submit}>
                <label className="flex flex-col gap-2">
                  <span className="sr-only">Transaction {isSolanaChain(quote.chainId) ? 'signature' : 'hash'}</span>
                  <input className="h-11 w-full rounded-input border border-line-strong bg-surface px-3 font-mono text-[13px] text-ink outline-none transition-colors focus:border-gold" value={hash} onChange={(e) => setHash(e.target.value)} placeholder={isSolanaChain(quote.chainId) ? '5h3…' : '0x…'} spellCheck={false} autoComplete="off" inputMode="text" />
                </label>
                <button type="submit" disabled={(busy && !(check.s === 'pending' && check.slow)) || !hash.trim()} className={`${btnOutline} inline-flex min-h-11 items-center justify-center gap-2 px-5 text-[14px] disabled:opacity-50`}>
                  {busy && <Loader2 size={15} className="animate-spin" aria-hidden />}
                  Check payment
                </button>
                {expired && <span className="text-[12px] text-faint">A payment you sent before the quote ran out can still be checked here.</span>}
              </form>
            </details>
          </Step>

          <Step n={4} title="Status">
            {!asideNode && <div className="rounded-input border border-line bg-bg p-3">{liveCharts}</div>}
            {check.s === 'looking' && (
              <p className="m-0 inline-flex items-start gap-2 rounded-input border border-line bg-bg px-4 py-3 text-[13px] leading-[1.6] text-ink-2" role="alert">
                <Loader2 size={14} className="mt-[3px] shrink-0 animate-spin" aria-hidden /> {check.asking ? ASKING : LOOKING}
              </p>
            )}
            {(check.s === 'checking' || check.s === 'pending') && (
              <div className="flex flex-col gap-3 rounded-input border border-line bg-bg px-4 py-3" role="status" aria-live="polite">
                <span className="inline-flex flex-wrap items-center gap-2 font-mono text-[12px] text-muted">
                  <Loader2 size={14} className="animate-spin" aria-hidden />
                  {check.s === 'checking' ? `Reading the transaction on ${quote.asset.chain}…` : `${check.message} Checking every ${check.slow ? 'minute' : 'few seconds'}.`}
                  {txLink(check.hash) && (
                    <a href={txLink(check.hash)!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-ink-2 underline-offset-4 hover:underline">
                      View on explorer <ArrowUpRight size={11} aria-hidden />
                    <span className="sr-only"> (opens in a new tab)</span></a>
                  )}
                </span>
              </div>
            )}
            {check.s === 'pending' && check.slow && <SlowPayment lost={check.lost} onCancelled={cancelled} />}
            {check.s === 'error' && (
              <p className="m-0 rounded-input border border-[#5a2a24] bg-[rgba(255,138,122,.06)] px-4 py-3 text-[14px] text-error" role="alert">
                {check.message}
              </p>
            )}
            <span className="font-mono text-[11px] leading-[1.6] text-faint">
              {isSolanaChain(quote.chainId) ? 'Solana mainnet · counts once finalized (about 15 s)' : `Chain id ${quote.chainId} · counts after ${quote.confirmations} confirmations`}
              {quote.price && (
                <>
                  {' '}
                  · price from the{' '}
                  <a href={`${feedExplorer(quote.chainId, asset.explorer)}/address/${quote.price.feed}`} target="_blank" rel="noopener noreferrer" className="text-dim underline-offset-4 hover:underline">
                    {priceSource(quote.chainId)} {quote.price.description} feed
                  <span aria-hidden> ↗</span><span className="sr-only"> (opens in a new tab)</span></a>
                  , round {quote.price.roundId.length > 12 ? `…${quote.price.roundId.slice(-8)}` : quote.price.roundId}
                </>
              )}
            </span>
          </Step>
        </>
      )}

      {!quote && !loading && seal}

      {asideNode &&
        createPortal(
          <div className="flex flex-col gap-4 rounded-card border border-line bg-card-token p-card" data-testid="pay-aside-content">
            {liveCharts ?? (
              <Suspense fallback={chartWait}>
                <GhostChart variant="line" height={150} label="The live blocks and price draw here once you pick a token" />
              </Suspense>
            )}
          </div>,
          asideNode,
        )}

      {check.s !== 'done' && (
        <MobilePayBar total={quote ? `${quote.amount} ${quote.asset.symbol}` : `${invoice.usd} USD`}>
          <button type="button" onClick={payNow} disabled={!!quote && (expired || locked)} className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-btn px-5 text-[15px] font-semibold transition-[filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50" style={{ background: accent.fill, color: accent.onFill }} data-testid="mobile-pay">
            <CreditCard size={16} aria-hidden /> {quote ? (expired ? 'Quote ran out' : 'Pay with wallet') : 'Choose a token'}
          </button>
        </MobilePayBar>
      )}
    </div>
  )
}
