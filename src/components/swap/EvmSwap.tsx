import '@rainbow-me/rainbowkit/styles.css'
import { RainbowKitProvider, useConnectModal } from '@rainbow-me/rainbowkit'
import { QueryClientProvider } from '@tanstack/react-query'
import { ArrowDown, ArrowUpRight, CheckCircle2, Loader2, ShieldCheck, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { erc20Abi } from 'viem'
import { useAccount, useBalance, usePublicClient, useReadContract, useSendTransaction, useSwitchChain, WagmiProvider } from 'wagmi'
import { queryClient, wagmiConfig, walletTheme } from '../../pages/developers/walletConfig'
import { track } from '../../lib/track'
import { TokenLogo } from '../logos/TokenLogo'
import { checkEvmOrder, feeText, impactPct, NATIVE, routeText, rhOrder, rhQuote, type RhAnswer, type RhParams, type RhTx } from './routerhouse'
import { impactLevel, PCTS, pctAmount, swapCta, toInput, toRaw, type ImpactLevel } from './swapMath'

/* The swap card on a Robinhood Chain or BNB Chain stock page, routed by RouterHouse (owner 2026-12-20: RouterHouse
   only, LI.FI removed). Buy the stock token with the chain's coin (ETH / BNB) or sell it back. Quotes come from
   api.routerhouse.xyz/v1/quote; on Review the order (/v1/order with the wallet as taker) is built and simulated by
   RouterHouse, checked here (only the RouterHouse router, exact-amount approvals, the quoted value), and only then
   is the wallet asked. RouterHouse refuses a stock order outside its fair-price band. Its own lazy chunk. */

const EXPLORER: Record<number, string> = { 4663: 'https://robinhoodchain.blockscout.com', 56: 'https://bscscan.com' }
const GAS_RESERVE: Record<number, bigint> = { 4663: 200_000_000_000_000n, 56: 2_000_000_000_000_000n } // 0.0002 ETH, 0.002 BNB
const toneText: Record<ImpactLevel, string> = { unknown: '', low: '', warn: 'text-[#f5b942]', high: 'text-error', blocked: 'text-error' }
const fmtAmt = (s: string) => {
  const n = Number(s)
  return Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: n < 1 ? 6 : 4 }) : s
}

type Props = { chainId: number; token: string; chain: string; ticker: string; symbol: string; nativeSymbol: string }
type QState = { k: 'idle' } | { k: 'loading' } | { k: 'ok'; o: RhAnswer; params: RhParams } | { k: 'error'; message: string }
type Tx = { k: 'idle' } | { k: 'busy'; message: string; step?: string } | { k: 'done'; hash: string } | { k: 'error'; message: string; hash?: string }

function Card({ chainId, token, chain, ticker, symbol, nativeSymbol }: Props) {
  const { address, chainId: walletChain } = useAccount()
  const { openConnectModal } = useConnectModal()
  const { switchChainAsync } = useSwitchChain()
  const { sendTransactionAsync } = useSendTransaction()
  const client = usePublicClient({ chainId })
  const [side, setSide] = useState<'buy' | 'sell'>('buy')
  const [amount, setAmount] = useState('')
  const [qs, setQs] = useState<QState>({ k: 'idle' })
  const [tx, setTx] = useState<Tx>({ k: 'idle' })
  const [review, setReview] = useState(false)
  const reqId = useRef(0)
  const quoted = useRef(false)

  const native = useBalance({ address, chainId, query: { enabled: !!address } })
  const stockBal = useReadContract({ address: token as `0x${string}`, abi: erc20Abi, functionName: 'balanceOf', args: address ? [address] : undefined, chainId, query: { enabled: !!address } })
  const stockDec = useReadContract({ address: token as `0x${string}`, abi: erc20Abi, functionName: 'decimals', chainId })
  const dec = typeof stockDec.data === 'number' ? stockDec.data : null
  const inDec = side === 'buy' ? 18 : dec
  const outDec = side === 'buy' ? dec : 18
  const balIn = side === 'buy' ? (native.data?.value ?? null) : ((stockBal.data as bigint | undefined) ?? null)
  const balOut = side === 'buy' ? ((stockBal.data as bigint | undefined) ?? null) : (native.data?.value ?? null)
  const reserve = side === 'buy' ? (GAS_RESERVE[chainId] ?? 0n) : 0n
  const rawIn = inDec !== null ? toRaw(amount, inDec) : null

  useEffect(() => {
    const me = ++reqId.current
    if (rawIn === null || outDec === null) return
    const t = setTimeout(async () => {
      setQs({ k: 'loading' })
      const params: RhParams = { chainId, inputToken: side === 'buy' ? NATIVE : token, outputToken: side === 'buy' ? token : NATIVE, amount: rawIn.toString() }
      try {
        const o = await rhQuote(params)
        if (me !== reqId.current) return
        setQs({ k: 'ok', o, params })
        if (!quoted.current) {
          quoted.current = true
          track('swap-quoted', { venue: 'routerhouse', chain, ticker })
        }
      } catch (e) {
        if (me === reqId.current) setQs({ k: 'error', message: String((e as Error)?.message ?? 'The quote could not be read just now.') })
      }
    }, 450)
    return () => clearTimeout(t)
  }, [chainId, token, side, rawIn?.toString(), outDec, chain, ticker]) // eslint-disable-line react-hooks/exhaustive-deps

  const q = rawIn !== null && qs.k === 'ok' && qs.params.amount === rawIn.toString() ? qs : null
  const impact = q ? impactPct(q.o) : null
  const lvl = impactLevel(impact)
  const fairBad = q?.o.fairPrice?.verdict && q.o.fairPrice.verdict !== 'ok'
  const busy = tx.k === 'busy'
  const insufficient = rawIn !== null && balIn !== null && rawIn > balIn
  const cta = swapCta({ connected: !!address, hasAmount: rawIn !== null, insufficient, symbolIn: side === 'buy' ? nativeSymbol : symbol, quote: q ? 'ok' : qs.k === 'error' ? 'error' : 'loading', impactPct: impact, expert: false, busy, side })
  const outText = q && outDec !== null ? toInput(BigInt(q.o.outAmount), outDec) || '0' : ''
  const minText = q && outDec !== null ? toInput(BigInt(q.o.minOutAmount ?? q.o.outAmount), outDec) || '0' : ''
  const sym = (s: 'in' | 'out') => ((side === 'buy') === (s === 'in') ? nativeSymbol : symbol)
  const feeOf = (raw?: string) => (raw && /^\d+$/.test(raw) && inDec !== null ? `${fmtAmt(toInput(BigInt(raw), inDec) || '0')} ${sym('in')}` : null)

  const rows: { k: string; v: string; tone?: string }[] = q
    ? [
        { k: 'Fair price', v: q.o.fairPrice?.text ?? 'not checked', tone: fairBad ? 'text-[#f5b942]' : undefined },
        { k: 'Price impact', v: impact === null ? 'unknown' : `${impact < 0.01 ? '<0.01' : impact.toFixed(2)}%`, tone: toneText[lvl] },
        { k: 'Minimum received', v: `${fmtAmt(minText)} ${sym('out')}` },
        { k: 'Max slippage', v: `Auto · ${((q.o.slippageBps ?? 0) / 100).toFixed(2)}%` },
        { k: 'RouterHouse fee', v: q.o.routerFee?.bps ? `${(q.o.routerFee.bps / 100).toFixed(2)}% · ${feeOf(q.o.routerFee.amount) ?? ''}` : 'none' },
        { k: 'Gully Labs fee', v: q.o.platformFee?.supported && q.o.platformFee.bps ? `${(q.o.platformFee.bps / 100).toFixed(2)}% · ${feeOf(q.o.platformFee.amount) ?? ''}` : 'none' },
        { k: 'Route', v: routeText(q.o) },
        { k: 'Network fee', v: `paid in ${nativeSymbol}, shown by your wallet` },
      ]
    : []

  const send = async (t: RhTx) => {
    const hash = await sendTransactionAsync({ chainId, to: t.to as `0x${string}`, data: t.data as `0x${string}`, value: BigInt(t.value ?? '0') })
    const r = await client!.waitForTransactionReceipt({ hash, timeout: 120_000 })
    if (r.status !== 'success') throw Object.assign(new Error('The transaction failed on chain. Nothing was swapped; only the network fee was spent.'), { hash })
    return hash
  }

  const swap = async () => {
    if (!q || !address || !client) return
    try {
      if (walletChain !== chainId) {
        setTx({ k: 'busy', message: 'Switch the network in your wallet…' })
        await switchChainAsync({ chainId })
      }
      setTx({ k: 'busy', message: 'RouterHouse is building and simulating the order…' })
      const p = { ...q.params, taker: address }
      let o = await rhOrder(p)
      let bad = checkEvmOrder(o, p)
      if (bad) throw new Error(`Stopped before your wallet was asked: ${bad}`)
      for (const [i, a] of (o.approvals ?? []).entries()) {
        setTx({ k: 'busy', message: `Approve exactly ${fmtAmt(toInput(BigInt(a.amount), inDec ?? 18))} ${symbol} for this swap in your wallet…`, step: `Step ${i + 1} of ${(o.approvals ?? []).length + 1}` })
        await send(a.transaction)
      }
      if (o.approvals?.length) {
        setTx({ k: 'busy', message: 'Approved. Building the swap…' })
        o = await rhOrder(p)
        bad = checkEvmOrder(o, p)
        if (bad) throw new Error(`Stopped before your wallet was asked: ${bad}`)
      }
      const issue = o.issues && Object.values(o.issues).find((x) => x?.text)?.text
      if (!o.transaction || typeof o.transaction !== 'object') throw new Error(issue ?? 'RouterHouse could not build the swap just now.')
      setTx({ k: 'busy', message: 'Confirm the swap in your wallet…' })
      track('swap-submitted', { venue: 'routerhouse', chain, ticker })
      const hash = await send(o.transaction)
      setTx({ k: 'done', hash })
      setReview(false)
      void native.refetch()
      void stockBal.refetch()
    } catch (e) {
      const m = String((e as Error)?.message ?? e)
      const hash = (e as { hash?: string })?.hash
      setTx({ k: 'error', hash, message: /reject|denied|cancel|declined/i.test(m) ? 'The wallet request was declined. Nothing was sent.' : m.split('\n')[0].slice(0, 240) })
    }
  }

  const panel = 'flex flex-col gap-1.5 rounded-[16px] border border-line bg-surface-deep px-4 py-3 focus-within:border-line-strong'
  const amountCls = 'min-w-0 flex-1 border-0 bg-transparent p-0 font-display text-[32px] leading-tight font-semibold text-ink outline-none placeholder:text-faint'
  const chip = (s: string) => (
    <span className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-2.5 text-[15px] font-semibold text-ink">
      <TokenLogo symbol={s} chain={s === symbol ? chain : null} address={s === symbol ? token : null} size={24} decorative /> {s}
    </span>
  )

  return (
    <div className="flex flex-col gap-1">
      <div role="tablist" aria-label={`Buy or sell ${symbol}`} className="mb-2 flex w-max rounded-full bg-surface-deep p-[3px]">
        {(['buy', 'sell'] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={side === s}
            disabled={busy}
            onClick={() => {
              if (s === side) return
              setSide(s)
              setAmount('')
              setQs({ k: 'idle' })
              setTx({ k: 'idle' })
              setReview(false)
            }}
            className={`min-h-11 rounded-full px-5 text-[14px] font-semibold ${side === s ? (s === 'buy' ? 'bg-line-strong text-green' : 'bg-line-strong text-error') : 'text-muted hover:text-ink'}`}
          >
            {s === 'buy' ? 'Buy' : 'Sell'}
          </button>
        ))}
      </div>

      <div className={panel}>
        <label htmlFor={`rh-in-${ticker}`} className="text-[14px] font-medium text-muted">
          You pay
        </label>
        <div className="flex items-center gap-2">
          <input id={`rh-in-${ticker}`} inputMode="decimal" autoComplete="off" placeholder="0" value={amount} disabled={busy} onChange={(e) => setAmount(e.target.value.replace(',', '.'))} className={amountCls} />
          {chip(sym('in'))}
        </div>
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 font-mono text-[12px] text-muted">
          <span>{balIn !== null && inDec !== null ? <>Balance: <span className="text-ink">{fmtAmt(toInput(balIn, inDec) || '0')}</span></> : address ? 'Reading balance…' : ''}</span>
          {balIn !== null && inDec !== null && balIn > 0n && (
            <span className="flex gap-1">
              {PCTS.map((p) => (
                <button key={p} type="button" disabled={busy} onClick={() => setAmount(toInput(pctAmount(balIn, p, reserve), inDec))} className="min-h-9 min-w-11 rounded-full border border-line px-2 text-[12px] text-muted hover:border-gold hover:text-ink">
                  {p === 100 ? 'Max' : `${p}%`}
                </button>
              ))}
            </span>
          )}
        </div>
      </div>
      <div className="relative z-10 -my-3 grid place-items-center">
        <span aria-hidden className="grid size-9 place-items-center rounded-[12px] border-4 border-surface bg-surface-deep text-muted">
          <ArrowDown size={16} />
        </span>
      </div>
      <div className={panel} aria-live="polite">
        <span className="text-[14px] font-medium text-muted">You receive</span>
        <div className="flex items-center gap-2">
          <output className={`${amountCls} block truncate ${qs.k === 'loading' ? 'animate-pulse text-muted' : ''}`}>{q ? fmtAmt(outText) : <span className="text-faint">0</span>}</output>
          {chip(sym('out'))}
        </div>
        <div className="flex min-h-6 items-center justify-between gap-2 font-mono text-[12px] text-muted">
          <span>{qs.k === 'loading' ? 'Asking RouterHouse for the best route…' : ''}</span>
          {balOut !== null && outDec !== null && (
            <span>
              Balance: <span className="text-ink">{fmtAmt(toInput(balOut, outDec) || '0')}</span>
            </span>
          )}
        </div>
      </div>

      {qs.k === 'error' && rawIn !== null && (
        <p className="m-0 mt-2 flex items-start gap-2 text-[13px] text-[#f5b942]" role="status">
          <TriangleAlert aria-hidden size={16} className="mt-[2px] shrink-0" /> {qs.message}
        </p>
      )}
      {q && (
        <dl className="m-0 mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 font-mono text-[12px] text-muted">
          {rows.map((r) => (
            <div key={r.k} className="contents">
              <dt className="font-sans text-faint">{r.k}</dt>
              <dd className={`m-0 truncate text-right text-ink ${r.tone ?? ''}`} title={r.v}>
                {r.v}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {review && q && (
        <div className="mt-3 flex flex-col gap-2 rounded-[16px] border border-gold-line bg-surface-deep p-4" role="region" aria-label="Review the swap">
          <p className="m-0 flex items-center gap-2 text-[14px] font-semibold text-ink">
            <ShieldCheck aria-hidden size={18} className="text-gold" /> {side === 'buy' ? 'Buy' : 'Sell'}: {fmtAmt(amount)} {sym('in')} for at least {fmtAmt(minText)} {sym('out')}
          </p>
          <p className="m-0 text-[13px] leading-[1.5] text-muted">
            RouterHouse builds the order and simulates it from your wallet first. {side === 'sell' ? `Selling asks for one approval of exactly ${fmtAmt(amount)} ${symbol}, used by this swap only. ` : ''}Your wallet then shows the final transaction to the RouterHouse router.
          </p>
        </div>
      )}

      {tx.k === 'busy' && (
        <p className="m-0 mt-2 inline-flex items-center gap-2 text-[13px] text-ink" role="status">
          <Loader2 aria-hidden size={16} className="animate-spin text-gold" /> {tx.step ? `${tx.step}: ` : ''}
          {tx.message}
        </p>
      )}
      {tx.k === 'done' && (
        <p className="m-0 mt-2 inline-flex flex-wrap items-center gap-2 text-[13px] text-green" role="status">
          <CheckCircle2 aria-hidden size={16} /> Swap confirmed.
          <a href={`${EXPLORER[chainId]}/tx/${tx.hash}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-ink underline">
            View the transaction <ArrowUpRight aria-hidden size={14} />
          </a>
        </p>
      )}
      {tx.k === 'error' && (
        <p className="m-0 mt-2 text-[13px] text-error" role="alert">
          {tx.message}
          {tx.hash && (
            <>
              {' '}
              <a href={`${EXPLORER[chainId]}/tx/${tx.hash}`} target="_blank" rel="noopener noreferrer" className="underline">
                View it
              </a>
            </>
          )}
        </p>
      )}

      <button
        type="button"
        disabled={cta.disabled || (review && busy)}
        onClick={() => {
          if (cta.action === 'connect') return openConnectModal?.()
          if (!review) return setReview(true)
          void swap()
        }}
        className={`mt-3 inline-flex min-h-12 items-center justify-center gap-2 rounded-btn px-5 text-[15px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${cta.tone === 'danger' ? 'bg-error/15 text-error' : 'bg-gold text-[#06050d] hover:brightness-110'}`}
      >
        {busy && <Loader2 aria-hidden size={16} className="animate-spin" />}
        {review && cta.action !== 'connect' && !cta.disabled ? `Confirm ${side}` : cta.label}
      </button>
      {review && !busy && (
        <button type="button" onClick={() => setReview(false)} className="min-h-11 text-[13px] text-muted underline hover:text-ink">
          Back
        </button>
      )}
      <p className="m-0 mt-2 text-[12px] leading-[1.5] text-faint">
        Routed by RouterHouse across {chain === 'bsc' ? 'BNB Chain' : 'Robinhood Chain'} exchanges. {feeText(false)} Quotes last about 30 seconds; your wallet shows the final transaction before you sign.
      </p>
    </div>
  )
}

export default function EvmSwap(props: Props) {
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider theme={walletTheme} modalSize="compact">
          <Card key={`${props.chainId}:${props.token}`} {...props} />
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  )
}
