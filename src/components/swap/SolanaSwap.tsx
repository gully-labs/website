import { ArrowDown, ArrowUpRight, CheckCircle2, ChevronDown, Loader2, Settings2, TriangleAlert, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { TrackerRow } from '../../lib/tracker'
import { SOLSCAN } from '../solana/constants'
import { lamportsOf, solRpc, testRun, tokenBalance } from '../solana/rpc'
import { askOnce, openOrder, watchOrder, type Order } from '../solana/hold'
import { askWallet } from '../solana/send'
import { WalletChooser } from '../solana/SolanaWallet'
import { useSolanaWallet } from '../solana/useSolanaWallet'
import { fromBase64 } from '../solana/tx'
import { servable } from '../tracker/servable'
import { TokenLogo } from '../logos/TokenLogo'
import { feeText, impactPct, routeText, rhOrder, rhQuote, SOL_MINT, USDC_SOLANA, type FairPrice, type RhParams } from './routerhouse'
import { readSolanaOrder, refusedWords, SOLANA_DEXES, type SolanaOrderRead } from './solanaOrder'
import { fmtLeast, mintFacts, SAME, sameScale, shownPerToken, toRawAmount, toShown, type MintAccount, type Scale } from './shownAmount'
import { track } from '../../lib/track'
import { AUTO_SLIPPAGE_BPS, impactBlocks, impactLevel, parseSlippage, PCTS, pctAmount, SLIPPAGE_PRESETS, slippageWarning, SOL_RESERVE, swapCta, toInput, toRaw, type ImpactLevel } from './swapMath'

/* The swap card on a Solana stock page, routed by RouterHouse (owner 2026-12-20: RouterHouse only). Buy the xStock with SOL or USDC, or
   sell it back, in the same Uniswap-style layout as the Gully swap kits: Buy / Sell tabs, You pay / You receive
   panels with a flip button, 25 / 50 / 75 % / Max of the wallet's balance (Max keeps 0.01 SOL for fees), the rate
   line, price impact (amber from 1 %, red from 5 %, blocked from 15 % unless expert mode), minimum received, route,
   fee, network fee and account deposit, a settings popover (slippage Auto / 0.1 / 0.5 / 1 % / custom up to 5 %, expert mode) and a review step.
   The quote (GET /v1/quote) and the unsigned transaction (GET /v1/order with the wallet as taker) come straight from
   api.routerhouse.xyz (routerhouse.ts), which refuses a stock order outside the fair-price band; the visitor's own
   wallet signs and sends it. Its own lazy chunk, loaded after the region check and the "I understand" tick. */

type Quote = {
  /** what the card said when it was asked for: a quote for anything else is never used */
  key: string
  params: RhParams
  side: 'buy' | 'sell'
  inSymbol: string
  outSymbol: string
  inAmount: string
  outAmount: string
  minOut: string
  minOutRaw: string
  decimals: { input: number; output: number }
  /** the coin bought: raw -> what the wallet shows */
  outScale: Scale
  /** null: RouterHouse did not say */
  priceImpactPct: number | null
  route: string
  routerFee: string | null
  fair: FairPrice | null
  slippageBps: number
}
type QState = { k: 'idle' } | { k: 'loading' } | { k: 'ok'; q: Quote } | { k: 'error'; message: string }
type Tx = { k: 'idle' } | { k: 'busy'; message: string } | { k: 'sent'; sig: string; status: string } | { k: 'asking' } | { k: 'unknown' } | { k: 'done'; sig: string } | { k: 'error'; message: string; sig?: string }
type Coin = 'SOL' | 'USDC'
/** An order that pays less than the screen said: shown and agreed to before the wallet opens. */
type Held = { q: Quote; taker: string; at: number; order: SolanaOrderRead }
/** How long a built order is handed to the wallet; older ones are built again. */
const HELD_MS = 30_000

/** One swap at a time on this site: the key of the order kept by solana/hold.ts. */
const HOLD = 'swap'
type About = { what: string }
const txOf = (o: Order<About> | null, seen = false): Tx => (!o ? { k: 'idle' } : o.s === 'asking' ? { k: 'asking' } : o.sig ? { k: 'sent', sig: o.sig, status: seen ? 'seen on chain' : 'sent' } : { k: 'unknown' })

const USDC_MINT = USDC_SOLANA
const COIN_DEC: Record<Coin, number> = { SOL: 9, USDC: 6 }
const SET_KEY = 'gully-swap-settings-v1'

const fmtAmt = (s: string | number) => {
  const n = Number(s)
  return Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: n < 1 ? 6 : 4 }) : String(s)
}
/** The least an order pays, as the wallet will show it. */
const leastText = (raw: bigint, q: Quote) => `${fmtLeast(toInput(toShown(raw, q.outScale), q.decimals.output) || '0')} ${q.outSymbol}`
/** Rent of a token account: 0.00204 SOL for USDC, 0.00214 SOL for a stock (Token-2022). */
const ACCOUNT_DEPOSIT = 'about 0.0021 SOL'
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`
const pctText = (p: number) => `${p < 0.01 ? '<0.01' : p.toFixed(2)}%`
const toneText: Record<ImpactLevel, string> = { unknown: '', low: '', warn: 'text-[#f5b942]', high: 'text-error', blocked: 'text-error' }

function readSettings(): { auto: boolean; bps: number; expert: boolean } {
  try {
    const j = JSON.parse(localStorage.getItem(SET_KEY) ?? 'null') as { auto?: boolean; bps?: number; expert?: boolean } | null
    if (j) return { auto: j.auto !== false, bps: parseSlippage(String((j.bps ?? AUTO_SLIPPAGE_BPS) / 100)) ?? AUTO_SLIPPAGE_BPS, expert: j.expert === true }
  } catch {
    /* defaults */
  }
  return { auto: true, bps: AUTO_SLIPPAGE_BPS, expert: false }
}

/** The stock's decimals and scale, read from Solana. Thrown when they cannot be told: then nothing is traded. */
async function readMint(mint: string) {
  const f = mintFacts((await solRpc<{ value: MintAccount | null }>('getAccountInfo', [mint, { encoding: 'jsonParsed' }])).value)
  if (!f) throw new Error('Nothing was sent to your wallet. This token could not be read from Solana.')
  return f
}

/** The wallet's balance of SOL, USDC and the stock token (raw units), whether it has an account for each, and the stock's decimals and scale. */
function useBalances(owner: string | null, mint: string) {
  const [b, setB] = useState<{ SOL: bigint | null; USDC: bigint | null; stock: bigint | null; has: { USDC: boolean | null; stock: boolean | null } }>({ SOL: null, USDC: null, stock: null, has: { USDC: null, stock: null } })
  const [info, setInfo] = useState<{ mint: string; f: { dec: number; scale: Scale } | null } | null>(null)
  const [n, setN] = useState(0)
  useEffect(() => {
    let live = true
    void readMint(mint)
      .then((f) => live && setInfo({ mint, f }))
      .catch(() => live && setInfo({ mint, f: null }))
    return () => {
      live = false
    }
  }, [mint, n])
  useEffect(() => {
    let live = true
    if (!owner) {
      void Promise.resolve().then(() => live && setB({ SOL: null, USDC: null, stock: null, has: { USDC: null, stock: null } }))
      return () => {
        live = false
      }
    }
    void Promise.all([lamportsOf(owner).catch(() => null), tokenBalance(owner, USDC_MINT).catch(() => null), tokenBalance(owner, mint).catch(() => null)]).then(([s, u, t]) => live && setB({ SOL: s, USDC: u?.raw ?? null, stock: t?.raw ?? null, has: { USDC: u && u.account !== null, stock: t && t.account !== null } }))
    return () => {
      live = false
    }
  }, [owner, mint, n])
  const mine = info?.mint === mint ? info : null
  return { ...b, dec: mine?.f?.dec ?? null, scale: mine?.f?.scale ?? SAME, unread: !!mine && !mine.f, refresh: () => setN((x) => x + 1) }
}

function CoinToggle({ coin, onChange, disabled, label }: { coin: Coin; onChange: (c: Coin) => void; disabled?: boolean; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex shrink-0 rounded-full border border-line-strong bg-surface p-[3px]">
      {(['USDC', 'SOL'] as const).map((c) => (
        <button key={c} type="button" role="radio" aria-checked={coin === c} onClick={() => onChange(c)} disabled={disabled} className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 text-[14px] font-semibold ${coin === c ? 'bg-line-strong text-ink' : 'text-muted hover:text-ink'}`}>
          <TokenLogo symbol={c} size={20} decorative /> {c}
        </button>
      ))}
    </div>
  )
}

export default function SolanaSwap({ row }: { row: TrackerRow }) {
  const id = useId()
  const sym = row.symbol ?? row.ticker
  const [side, setSide] = useState<'buy' | 'sell'>('buy')
  const [coin, setCoin] = useState<Coin>('USDC')
  const [amount, setAmount] = useState('10')
  const [qs, setQs] = useState<QState>({ k: 'idle' })
  const [tx, setTx] = useState<Tx>(() => txOf(openOrder<About>(HOLD)))
  /** the order shown was asked for by another card, page or tab: what it was */
  const [earlier, setEarlier] = useState<string | null>(() => openOrder<About>(HOLD)?.about.what ?? null)
  const [set, setSet] = useState(readSettings)
  const [showSet, setShowSet] = useState(false)
  const [confirmExpert, setConfirmExpert] = useState(false)
  const [custom, setCustom] = useState('')
  const [inverted, setInverted] = useState(false)
  const [review, setReview] = useState(false)
  const [held, setHeld] = useState<Held | null>(null)
  const [again, setAgain] = useState(0)
  const w = useSolanaWallet()
  const owner = w.conn?.account.address ?? null
  const bal = useBalances(owner, row.token)
  const reqId = useRef(0)
  const quoted = useRef(false)
  const running = useRef(false)
  const watching = useRef(false)
  const alive = useRef(true)
  const popRef = useRef<HTMLDivElement>(null)
  const gearRef = useRef<HTMLButtonElement>(null)
  const slip = set.auto ? AUTO_SLIPPAGE_BPS : set.bps
  const saveSet = (next: typeof set) => {
    setSet(next)
    try {
      localStorage.setItem(SET_KEY, JSON.stringify(next))
    } catch {
      /* this page only */
    }
  }

  useEffect(() => {
    if (!showSet) return
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (popRef.current?.contains(t) || gearRef.current?.contains(t)) return
      setShowSet(false)
    }
    window.addEventListener('pointerdown', down)
    return () => window.removeEventListener('pointerdown', down)
  }, [showSet])

  // Every amount of the stock on this card is the one a wallet shows; raw is what the swap counts.
  const inDec = side === 'buy' ? COIN_DEC[coin] : bal.dec
  const outDec = side === 'buy' ? bal.dec : COIN_DEC[coin]
  const inScale = side === 'buy' ? SAME : bal.scale
  const outScale = side === 'buy' ? bal.scale : SAME
  const balIn = side === 'buy' ? bal[coin] : bal.stock
  const balOut = side === 'buy' ? bal.stock : bal[coin]
  const typed = inDec !== null ? toRaw(amount, inDec) : null
  const rawIn = typed !== null ? toRawAmount(typed, inScale, balIn) || null : null
  const rawKey = rawIn?.toString() ?? null
  const scaleN = bal.scale.n.toString()
  const scaleD = bal.scale.d.toString()
  // everything a quote depends on, as the card shows it now
  const cardKey = [row.token, side, coin, rawKey, set.auto ? 'auto' : slip, bal.dec, scaleN, scaleD].join('|')

  // Debounced quote on every change; the answer of a superseded request is dropped.
  useEffect(() => {
    const amt = amount.trim()
    const me = ++reqId.current
    if (!/^\d+(\.\d+)?$/.test(amt) || Number(amt) <= 0) return
    const t = setTimeout(async () => {
      const inD = side === 'buy' ? COIN_DEC[coin] : bal.dec
      const outD = side === 'buy' ? bal.dec : COIN_DEC[coin]
      const stock: Scale = { n: BigInt(scaleN), d: BigInt(scaleD) }
      const [inS, outS] = side === 'buy' ? [SAME, stock] : [stock, SAME]
      if (inD === null || outD === null) return setQs({ k: 'error', message: bal.unread ? 'This token could not be read from Solana, so it cannot be swapped here right now.' : 'Reading the token from Solana…' })
      if (rawKey === null) return setQs({ k: 'error', message: toRaw(amt, inD) === null ? `At most ${inD} decimals.` : 'This amount is too small.' })
      setQs({ k: 'loading' })
      const coinMint = coin === 'SOL' ? SOL_MINT : USDC_MINT
      const params: RhParams = { chainId: 'solana', inputToken: side === 'buy' ? coinMint : row.token, outputToken: side === 'buy' ? row.token : coinMint, amount: rawKey, slippageBps: set.auto ? null : slip, dexes: SOLANA_DEXES }
      try {
        const o = await rhQuote(params)
        if (me !== reqId.current) return
        const closed = refusedWords(o)
        if (closed) throw new Error(closed)
        if (String(o.inAmount) !== rawKey) throw new Error('The quote is for another amount. Try again in a moment.')
        const fee = o.gullyFee?.status === 'charged' ? o.gullyFee : null
        // the fee is in the coin sold, the coin bought, SOL or a coin in between: only a coin known here is shown as an amount
        const feeCoin = fee?.mint === SOL_MINT ? { s: 'SOL', d: 9, x: SAME } : fee?.mint === USDC_MINT ? { s: 'USDC', d: 6, x: SAME } : fee?.mint === row.token ? { s: sym, d: side === 'buy' ? outD : inD, x: stock } : null
        const minRaw = String(o.minOutAmount ?? o.otherAmountThreshold ?? '')
        if (!/^\d+$/.test(minRaw)) throw new Error('The quote has no minimum you are sure to get. Try again in a moment.')
        const quote: Quote = {
          key: cardKey,
          params,
          side,
          inSymbol: side === 'buy' ? coin : sym,
          outSymbol: side === 'buy' ? sym : coin,
          inAmount: toInput(toShown(BigInt(o.inAmount), inS), inD) || '0',
          outAmount: toInput(toShown(BigInt(o.outAmount), outS), outD) || '0',
          minOut: toInput(toShown(BigInt(minRaw), outS), outD) || '0',
          minOutRaw: minRaw,
          decimals: { input: inD, output: outD },
          outScale: outS,
          priceImpactPct: impactPct(o),
          route: routeText(o),
          routerFee: !fee ? null : feeCoin && /^\d+$/.test(fee.amount ?? '') ? `${toInput(toShown(BigInt(fee.amount!), feeCoin.x), feeCoin.d) || '0'} ${feeCoin.s}` : `${(fee.feeBps ?? 0) / 100}%`,
          fair: o.fairPrice ?? null,
          slippageBps: Number(o.slippageBps ?? slip),
        }
        setQs({ k: 'ok', q: quote })
        // The first quote this card shows (not each re-quote as the amount is typed).
        if (!quoted.current) {
          quoted.current = true
          track('swap-quoted', { venue: 'routerhouse', chain: row.chain, ticker: row.ticker })
        }
      } catch (e) {
        if (me === reqId.current) setQs({ k: 'error', message: String((e as Error)?.message ?? 'The quote could not be read just now.') })
      }
    }, 500)
    return () => clearTimeout(t)
  }, [row.ticker, row.chain, row.token, side, coin, amount, rawKey, slip, set.auto, bal.dec, bal.unread, scaleN, scaleD, sym, again, cardKey])

  const amountOk = /^\d+(\.\d+)?$/.test(amount.trim()) && Number(amount) > 0
  const q = amountOk && qs.k === 'ok' && qs.q.key === cardKey ? qs.q : null
  const busy = tx.k === 'busy' || tx.k === 'sent' || tx.k === 'asking' || tx.k === 'unknown'
  const ask = held && held.q === q ? held : null
  const reserve = side === 'buy' && coin === 'SOL' ? SOL_RESERVE : 0n
  const insufficient = rawIn !== null && balIn !== null && rawIn > balIn
  const impact = q ? q.priceImpactPct : null
  const lvl = impactLevel(impact)
  const blocked = impactBlocks(impact, set.expert)
  const cta = swapCta({ connected: !!w.conn, hasAmount: amountOk, insufficient, symbolIn: side === 'buy' ? coin : sym, quote: q ? 'ok' : qs.k === 'error' ? 'error' : 'loading', impactPct: impact, expert: set.expert, busy, side })
  const rate = q && Number(q.inAmount) > 0 && Number(q.outAmount) > 0 ? (inverted ? Number(q.inAmount) / Number(q.outAmount) : Number(q.outAmount) / Number(q.inAmount)) : null

  /** Nothing more to sign until the chain says what became of the order, or it has run out. `mine`: this card asked for it. */
  const watch = async (mine: boolean) => {
    const first = openOrder<About>(HOLD)
    if (!first || watching.current) return
    watching.current = true
    setEarlier(mine ? null : first.about.what)
    const o = await watchOrder<About>(HOLD, () => alive.current, (x, seen) => setTx(txOf(x, seen)))
    watching.current = false
    if (!o) return
    bal.refresh()
    if (o.s === 'landed' && o.sig) return setTx({ k: 'done', sig: o.sig })
    if (o.s === 'failed' && o.sig) return setTx({ k: 'error', sig: o.sig, message: 'The swap failed on chain (often the price moved past the slippage limit). Nothing was swapped; only the network fee was spent.' })
    setAgain((x) => x + 1)
    if (o.s === 'none') return setTx({ k: 'error', message: 'The wallet request was declined. Nothing was sent.' })
    setTx(o.sig ? { k: 'error', sig: o.sig, message: 'The swap never reached a block and has run out. Nothing was swapped. You can try again.' } : { k: 'error', message: 'This order has run out. Your wallet did not say whether it was sent: look at its activity and your balance before you swap again.' })
  }
  useEffect(() => {
    alive.current = true
    // an order left open by an earlier card or page, or opened in another tab
    const look = () => void (running.current || watch(false))
    void Promise.resolve().then(look)
    window.addEventListener('storage', look)
    return () => {
      alive.current = false
      window.removeEventListener('storage', look)
    }
    // once: it reads nothing of this render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const coinName = (m: string) => (m === row.token ? sym : m === USDC_MINT ? 'USDC' : m === SOL_MINT ? 'SOL' : `the token ${short(m)}`)

  const swap = async () => {
    if (!q || !w.conn || running.current) return
    if (openOrder(HOLD)) return watch(false)
    const tooMuch = (p: number | null) => impactBlocks(p, set.expert) && new Error(`Nothing was sent to your wallet. Price impact is ${p!.toFixed(2)}%, over the 15% limit. Trade a smaller amount, or turn on expert mode in settings.`)
    const stop = tooMuch(q.priceImpactPct)
    if (stop) return setTx({ k: 'error', message: stop.message })
    running.current = true
    setEarlier(null)
    setTx({ k: 'busy', message: 'Building the swap…' })
    let asked = false
    try {
      // an order the person just agreed to is used as it is; one that waited too long is built again, held to the same minimum
      let order = ask && ask.taker === w.conn.account.address && Date.now() - ask.at < HELD_MS ? ask.order : null
      if (!order) {
        const now = await readMint(row.token)
        if (now.dec !== bal.dec || !sameScale(now.scale, bal.scale)) {
          bal.refresh()
          throw new Error(`Nothing was sent to your wallet. The amount wallets show for ${sym} just changed: look at the new amounts.`)
        }
        const o = await rhOrder({ ...q.params, taker: w.conn.account.address })
        const issue = o.issues && Object.entries(o.issues).find(([, x]) => x?.text)
        // RouterHouse counts a stock in raw amounts, so its own sentence about it would not match this card
        if (issue && typeof o.transaction !== 'string') throw new Error(issue[0] === 'balance' && side === 'sell' ? `This wallet does not hold enough ${sym}.` : issue[1].text)
        const worse = tooMuch(impactPct(o))
        if (worse) throw worse
        // what the transaction itself does
        order = await readSolanaOrder(o, { taker: w.conn.account.address, inputMint: q.params.inputToken, outputMint: q.params.outputToken, amount: q.params.amount, shownMin: ask ? ask.order.minOut.toString() : q.minOutRaw, decimals: q.decimals })
        if (order.lower) {
          setHeld({ q, taker: w.conn.account.address, at: Date.now(), order })
          return setTx({ k: 'idle' })
        }
      }
      // a test run: only then the wallet
      setTx({ k: 'busy', message: 'Testing the swap…' })
      await testRun(order.transaction)
      const opens = order.opens.map(coinName)
      const deposit = opens.length ? `. Opens ${opens.length === 1 ? 'an account' : 'accounts'} for ${opens.join(' and ')}: deposit ${ACCOUNT_DEPOSIT}${opens.length === 1 ? '' : ' each'}` : ''
      setTx({ k: 'busy', message: `Confirm in your wallet: at least ${leastText(order.minOut, q)}. Network fee ${toInput(order.networkLamports, 9)} SOL${deposit}` })
      asked = true
      const { wallet, account } = w.conn
      const asking = await askOnce<About>(HOLD, { what: `${q.side} ${sym}` }, () => askWallet(wallet, account, fromBase64(order.transaction)))
      if (!asking) {
        // another card or tab was first: this wallet was not asked
        setTx(txOf(openOrder<About>(HOLD)))
        return await watch(false)
      }
      setHeld(null)
      track('swap-submitted', { venue: 'routerhouse', chain: row.chain, ticker: row.ticker })
      setTx(txOf(asking))
      await watch(true)
    } catch (e) {
      // from here on only errors that mean nothing was sent: see askOnce
      setTx({ k: 'error', message: String((e as Error)?.message ?? e).slice(0, 260) })
      // before the wallet was asked the price or the order was the reason: a new quote, really asked for
      if (!asked) {
        setHeld(null)
        setAgain((x) => x + 1)
      }
    } finally {
      running.current = false
    }
  }

  const tryAgain = () => {
    if (bal.unread) bal.refresh()
    setAgain((x) => x + 1)
  }

  const switchSide = (s: 'buy' | 'sell') => {
    if (s === side) return
    setSide(s)
    setAmount(q ? String(Number(q.outAmount)) : s === 'sell' ? '0.1' : '10')
    setTx({ k: 'idle' })
    setReview(false)
  }
  const stockLogo = <TokenLogo symbol={sym} chain={servable(row.chain, row.token) ? row.chain : null} address={servable(row.chain, row.token) ? row.token : null} size={24} decorative />
  const stockChip = (
    <span className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-2.5 text-[15px] font-semibold text-ink">
      {stockLogo} {sym}
    </span>
  )
  const panel = 'flex flex-col gap-1.5 rounded-[16px] border border-line bg-surface-deep px-4 py-3 focus-within:border-line-strong'
  const amountCls = 'min-w-0 flex-1 border-0 bg-transparent p-0 font-display text-[32px] leading-tight font-semibold text-ink outline-none placeholder:text-faint'
  // an account for the coin bought holds a deposit; the wallet gets it back when it closes the account
  const hasOut = q?.outSymbol === 'SOL' ? true : q?.side === 'buy' ? bal.has.stock : bal.has.USDC
  const deposits = ask
    ? ask.order.opens.map((m) => ({ k: `New ${coinName(m)} account`, v: `${ACCOUNT_DEPOSIT}, back when you close it` }))
    : q && !hasOut
      ? [{ k: `New ${q.outSymbol} account`, v: `${hasOut === false ? '' : 'if it is your first: '}${ACCOUNT_DEPOSIT}, back when you close it` }]
      : []
  const rows: { k: string; v: string; tone?: string }[] = q
    ? [
        { k: 'Price impact', v: q.priceImpactPct === null ? 'unknown' : pctText(q.priceImpactPct), tone: toneText[lvl] },
        { k: 'Minimum received', v: ask ? leastText(ask.order.minOut, q) : `${fmtLeast(q.minOut)} ${q.outSymbol}` },
        { k: 'Max slippage', v: `${set.auto ? 'Auto · ' : ''}${(q.slippageBps / 100).toFixed(2)}%` },
        { k: 'Fair price', v: q.fair?.text ?? 'not checked', tone: q.fair?.verdict && q.fair.verdict !== 'ok' ? 'text-[#f5b942]' : undefined },
        { k: 'RouterHouse fee', v: q.routerFee ?? 'none' },
        { k: 'Gully Labs fee', v: 'none' },
        { k: 'Route', v: q.route },
        { k: 'Network fee', v: ask ? `${toInput(ask.order.networkLamports, 9)} SOL` : 'at most 0.005005 SOL' },
        ...deposits,
      ]
    : []
  const perToken = shownPerToken(bal.scale)
  const banner =
    q && (lvl === 'warn' || lvl === 'high' || lvl === 'blocked')
      ? lvl === 'blocked'
        ? set.expert
          ? `Price impact is ${pctText(impact!)}. Expert mode is on, so you can still send it, but you lose a large part of the trade.`
          : `Price impact is ${pctText(impact!)}, over the 15% limit. Trade a smaller amount, or turn on expert mode in settings.`
        : lvl === 'high'
          ? `High price impact (${pctText(impact!)}). You get noticeably less than the market rate.`
          : `Price impact is ${pctText(impact!)}.`
      : null
  const detailRows = (
    <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 font-mono text-[12px] text-muted">
      {rows.map((r) => (
        <div key={r.k} className="contents">
          <dt className="font-sans text-faint">{r.k}</dt>
          <dd className={`m-0 min-w-0 break-words text-right text-ink ${r.tone ?? ''}`}>{r.v}</dd>
        </div>
      ))}
    </dl>
  )

  return (
    <div className="relative flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2 pb-2">
        <div role="tablist" aria-label={`Buy or sell ${sym}`} className="flex rounded-full bg-surface-deep p-[3px]">
          {(['buy', 'sell'] as const).map((s) => (
            <button key={s} type="button" role="tab" aria-selected={side === s} onClick={() => switchSide(s)} disabled={busy} className={`min-h-9 rounded-full px-4 text-[14px] font-semibold ${side === s ? (s === 'buy' ? 'bg-line-strong text-green' : 'bg-line-strong text-error') : 'text-muted hover:text-ink'}`}>
              {s === 'buy' ? 'Buy' : 'Sell'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          {!set.auto && <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[11px] text-muted">{(set.bps / 100).toFixed(2)}% slippage</span>}
          {set.expert && <span className="rounded-full border border-error/40 px-2 py-0.5 font-mono text-[11px] text-error">Expert</span>}
          <button ref={gearRef} type="button" aria-label="Swap settings" aria-expanded={showSet} aria-controls={`${id}-set`} onClick={() => setShowSet((v) => !v)} className="grid size-9 place-items-center rounded-[10px] text-muted hover:bg-surface-deep hover:text-ink">
            <Settings2 size={18} aria-hidden />
          </button>
        </div>
      </div>

      {showSet && (
        <div
          ref={popRef}
          id={`${id}-set`}
          role="dialog"
          aria-label="Swap settings"
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            setShowSet(false)
            gearRef.current?.focus()
          }}
          className="absolute top-12 right-0 z-20 flex w-[min(320px,100%)] flex-col gap-3 rounded-[16px] border border-line-strong bg-surface p-4 shadow-2xl"
        >
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-2 text-[13px] font-semibold text-muted">Max slippage{set.auto ? ' (Auto: set by RouterHouse per quote)' : ''}</legend>
            <div className="flex gap-1 rounded-[12px] bg-surface-deep p-[3px]">
              {[{ l: 'Auto', auto: true, b: AUTO_SLIPPAGE_BPS }, ...SLIPPAGE_PRESETS.map((b) => ({ l: `${b / 100}%`, auto: false, b }))].map((o) => {
                const on = o.auto ? set.auto : !set.auto && set.bps === o.b && !custom
                return (
                  <label key={o.l} className={`flex-1 cursor-pointer rounded-[9px] px-2 py-1.5 text-center text-[13px] font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-gold ${on ? 'bg-line-strong text-ink' : 'text-muted'}`}>
                    <input
                      type="radio"
                      name={`${id}-slip`}
                      className="sr-only"
                      checked={on}
                      onChange={() => {
                        setCustom('')
                        saveSet({ ...set, auto: o.auto, bps: o.b })
                      }}
                    />
                    {o.l}
                  </label>
                )
              })}
            </div>
            <label className={`flex min-h-10 items-center gap-2 rounded-[12px] border px-3 ${custom && parseSlippage(custom) === null ? 'border-error' : 'border-line-strong'} focus-within:border-gold`}>
              <span className="text-[13px] text-muted">Custom</span>
              <input
                inputMode="decimal"
                placeholder="0.50"
                value={custom}
                onChange={(e) => {
                  const v = e.target.value.replace(',', '.').replace(/[^\d.]/g, '')
                  setCustom(v)
                  const b = parseSlippage(v)
                  if (b !== null) saveSet({ ...set, auto: false, bps: b })
                }}
                className="min-w-0 flex-1 border-0 bg-transparent text-right font-mono text-[14px] text-ink outline-none"
              />
              <span className="text-[13px] text-muted">%</span>
            </label>
            <p className="m-0 text-[12px] text-faint" aria-live="polite">
              {custom && parseSlippage(custom) === null ? 'Enter a percentage between 0.01 and 5.' : slippageWarning(slip) === 'low' ? 'Very low slippage: the swap may fail if the price moves.' : slippageWarning(slip) === 'high' ? 'High slippage: you may get a much worse price.' : 'The swap fails on chain if the price moves against you by more than this.'}
            </p>
          </fieldset>
          <p className="m-0 text-[12px] text-faint">Deadline: a Solana transaction expires on its own about a minute after it is built; quotes last a minute.</p>
          <div className="flex items-center justify-between gap-3">
            <span id={`${id}-ex`}>
              <b className="block text-[14px] text-ink">Expert mode</b>
              <span className="text-[12px] text-faint">Skips the review step and allows trades with price impact over 15%.</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={set.expert}
              aria-labelledby={`${id}-ex`}
              onClick={() => (set.expert ? saveSet({ ...set, expert: false }) : setConfirmExpert(true))}
              className={`relative h-[26px] w-11 shrink-0 rounded-full after:absolute after:top-[3px] after:left-[3px] after:size-5 after:rounded-full after:bg-white after:transition-transform ${set.expert ? 'bg-error after:translate-x-[18px]' : 'bg-line-strong'}`}
            />
          </div>
          {confirmExpert && !set.expert && (
            <p className="m-0 rounded-[12px] border border-error/40 p-3 text-[12.5px] text-error" role="alert">
              Expert mode lets you send trades that can lose most of their value to price impact.{' '}
              <button
                type="button"
                className="font-semibold underline"
                onClick={() => {
                  saveSet({ ...set, expert: true })
                  setConfirmExpert(false)
                }}
              >
                Turn on expert mode
              </button>
            </p>
          )}
        </div>
      )}

      <div className={`${panel} ${insufficient ? '!border-error' : ''}`}>
        <label htmlFor={`${id}-in`} className="text-[14px] font-medium text-muted">
          {side === 'buy' ? 'You pay' : 'You sell'}
        </label>
        <div className="flex items-center gap-2">
          <input id={`${id}-in`} className={amountCls} value={amount} onChange={(e) => setAmount(e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))} inputMode="decimal" placeholder="0" autoComplete="off" disabled={busy} aria-invalid={insufficient} />
          {side === 'buy' ? <CoinToggle coin={coin} onChange={setCoin} disabled={busy} label="Pay with" /> : stockChip}
        </div>
        <div className="flex min-h-7 flex-wrap items-center justify-end gap-1.5 font-mono text-[12px] text-muted">
          {balIn !== null && inDec !== null && (
            <>
              <span>
                Balance: <span className="text-ink">{fmtAmt(toInput(toShown(balIn, inScale), inDec) || '0')}</span>
              </span>
              {balIn > 0n &&
                PCTS.map((p) => {
                  const v = pctAmount(balIn, p, reserve)
                  return (
                    <button
                      key={p}
                      type="button"
                      disabled={busy}
                      aria-pressed={rawIn !== null && toShown(rawIn, inScale) === toShown(v, inScale) && v > 0n}
                      aria-label={p === 100 ? `Max: use your whole ${side === 'buy' ? coin : sym} balance${reserve ? ', minus 0.01 SOL kept for fees' : ''}` : `Use ${p}% of your ${side === 'buy' ? coin : sym} balance`}
                      onClick={() => setAmount(toInput(toShown(v, inScale), inDec))}
                      className="min-h-7 min-w-10 rounded-full border border-line-strong px-2 font-sans text-[12px] font-semibold hover:border-gold hover:text-gold aria-pressed:border-gold aria-pressed:bg-gold aria-pressed:text-bg"
                    >
                      {p === 100 ? 'Max' : `${p}%`}
                    </button>
                  )
                })}
            </>
          )}
        </div>
        {insufficient && (
          <p className="m-0 text-[13px] font-medium text-error" role="alert">
            Insufficient {side === 'buy' ? coin : sym} balance
          </p>
        )}
      </div>

      <div className="relative z-10 flex h-1 justify-center">
        <button type="button" onClick={() => switchSide(side === 'buy' ? 'sell' : 'buy')} disabled={busy} aria-label={side === 'buy' ? `Switch to selling ${sym}` : `Switch to buying ${sym}`} className="absolute top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-[12px] border-4 border-bg bg-surface text-ink hover:text-gold">
          <ArrowDown size={16} aria-hidden />
        </button>
      </div>

      <div className={panel} aria-live="polite">
        <span className="text-[14px] font-medium text-muted">You receive</span>
        <div className="flex items-center gap-2">
          <output className={`${amountCls} block truncate ${qs.k === 'loading' ? 'animate-pulse text-muted' : ''}`}>{q ? fmtAmt(q.outAmount) : <span className="text-faint">0</span>}</output>
          {side === 'buy' ? stockChip : <CoinToggle coin={coin} onChange={setCoin} disabled={busy} label="Receive" />}
        </div>
        <div className="flex min-h-6 items-center justify-between gap-2 font-mono text-[12px] text-muted">
          <span>{qs.k === 'loading' ? 'Asking RouterHouse for the best route…' : ''}</span>
          {balOut !== null && outDec !== null && (
            <span>
              Balance: <span className="text-ink">{fmtAmt(toInput(toShown(balOut, outScale), outDec) || '0')}</span>
            </span>
          )}
        </div>
      </div>

      {qs.k === 'error' && amountOk && (
        <p className="m-0 mt-1 inline-flex items-start gap-2 rounded-[12px] border border-error/40 p-3 text-[13px] text-error" role="alert">
          <TriangleAlert size={14} className="mt-[2px] shrink-0" aria-hidden />
          <span>
            {qs.message}{' '}
            <button type="button" onClick={tryAgain} className="min-h-7 font-semibold underline">
              Try again
            </button>
          </span>
        </p>
      )}
      {q && (
        <div className="mt-1 rounded-[16px] border border-line px-3 text-[13px]">
          <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-2">
            <button type="button" onClick={() => setInverted((v) => !v)} className="min-w-0 truncate text-left font-mono text-[12.5px] text-ink" aria-label="Show the rate the other way round">
              {rate !== null ? `1 ${inverted ? q.outSymbol : q.inSymbol} = ${fmtAmt(rate)} ${inverted ? q.inSymbol : q.outSymbol}` : ''}
            </button>
            <DetailsToggle id={`${id}-dl`} impact={lvl === 'low' || lvl === 'unknown' ? null : `${pctText(impact!)} impact`} tone={toneText[lvl]}>
              <div className="border-t border-line py-2.5">{detailRows}</div>
            </DetailsToggle>
          </div>
        </div>
      )}
      {perToken !== null && (
        <p className="m-0 mt-1 rounded-[12px] border border-line p-3 text-[13px] text-muted">
          Wallets show one {sym} token as {perToken.toLocaleString('en-US', { maximumFractionDigits: 4 })}. Every amount on this card is the one your wallet shows; the price on this page is for one token.
        </p>
      )}
      {ask && !busy && tx.k !== 'done' && (
        <div className="mt-1 flex flex-col gap-2 rounded-[12px] border border-[#f5b942]/40 p-3 text-[13px] text-[#f5b942]" role="alert">
          <p className="m-0">
            The price moved. You now get at least {leastText(ask.order.minOut, ask.q)}, not {fmtLeast(ask.q.minOut)} {ask.q.outSymbol}. Nothing was sent to your wallet.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void swap()} className="min-h-11 rounded-[12px] bg-[#f5b942] px-4 font-semibold text-bg">
              Accept at least {leastText(ask.order.minOut, ask.q)}
            </button>
            <button
              type="button"
              onClick={() => {
                setHeld(null)
                setAgain((x) => x + 1)
              }}
              className="min-h-11 rounded-[12px] border border-line-strong px-4 font-semibold text-ink"
            >
              Get a new quote
            </button>
          </div>
        </div>
      )}
      {banner && (
        <p className={`m-0 mt-1 inline-flex items-start gap-2 rounded-[12px] border p-3 text-[13px] ${lvl === 'warn' ? 'border-[#f5b942]/40 text-[#f5b942]' : 'border-error/40 text-error'}`} role={lvl === 'warn' ? 'status' : 'alert'}>
          <TriangleAlert size={14} className="mt-[2px] shrink-0" aria-hidden /> {banner}
        </p>
      )}

      <div className="mt-2 flex flex-col gap-2">
        <WalletChooser state={w} compact />
      </div>
      {w.conn && !(ask && !busy) && (!review || set.expert) && (
        <button
          type="button"
          onClick={() => (cta.action === 'review' ? setReview(true) : cta.action === 'swap' ? void swap() : undefined)}
          disabled={cta.disabled}
          className={`mt-1 inline-flex min-h-14 items-center justify-center gap-2 rounded-[16px] px-5 text-[16px] font-semibold disabled:cursor-not-allowed ${cta.disabled ? (cta.tone === 'danger' ? 'bg-error/10 text-error' : 'bg-surface-deep text-muted') : cta.tone === 'danger' ? 'bg-error text-bg' : cta.tone === 'warn' ? 'bg-[#f5b942] text-bg' : 'bg-gold text-bg hover:bg-gold-hover'}`}
        >
          {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
          {tx.k === 'busy' ? tx.message : tx.k === 'sent' ? `Sent · ${tx.status}…` : tx.k === 'asking' ? 'Answer in your wallet…' : tx.k === 'unknown' ? 'Check your wallet first…' : cta.label}
        </button>
      )}
      {w.error && (
        <p className="m-0 text-[13px] text-error" role="alert">
          {w.error}
        </p>
      )}

      {review && q && !set.expert && (
        <section className="mt-2 flex flex-col gap-3 rounded-[16px] border border-gold-line bg-surface-deep p-4" aria-labelledby={`${id}-rv`}>
          <div className="flex items-center justify-between">
            <h3 id={`${id}-rv`} className="m-0 text-[15px] font-semibold text-ink">
              {tx.k === 'done' ? 'Swap confirmed' : `Review ${side}`}
            </h3>
            <button
              type="button"
              aria-label="Close the review"
              disabled={busy}
              onClick={() => {
                setReview(false)
                setTx({ k: 'idle' })
              }}
              className="grid size-8 place-items-center rounded-[8px] text-muted hover:text-ink"
            >
              <X size={16} aria-hidden />
            </button>
          </div>
          <p className="m-0 font-display text-[22px] font-semibold text-ink">
            {fmtAmt(q.inAmount)} {q.inSymbol} → ~{fmtAmt(q.outAmount)} {q.outSymbol}
          </p>
          {detailRows}
          <ol className="m-0 flex list-none gap-3 p-0 text-[12.5px]" aria-label="Progress">
            {['Build', 'Sign', 'Confirmed'].map((s, i) => {
              const at = tx.k === 'idle' || tx.k === 'error' ? -1 : tx.k === 'busy' ? (tx.message.startsWith('Confirm') ? 1 : 0) : tx.k === 'asking' ? 1 : tx.k === 'sent' || tx.k === 'unknown' ? 2 : 3
              const st = i < at ? 'done' : i === at ? 'active' : 'todo'
              return (
                <li key={s} aria-current={st === 'active' ? 'step' : undefined} className={`inline-flex items-center gap-1.5 ${st === 'done' ? 'text-green' : st === 'active' ? 'text-ink' : 'text-faint'}`}>
                  {st === 'done' ? <CheckCircle2 size={14} aria-hidden /> : st === 'active' ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <span aria-hidden>{i + 1}.</span>}
                  {s}
                </li>
              )
            })}
          </ol>
          {tx.k !== 'done' && !(ask && !busy) && (
            <button type="button" onClick={() => void swap()} disabled={busy || blocked} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[14px] bg-gold px-5 text-[15px] font-semibold text-bg hover:bg-gold-hover disabled:opacity-60">
              {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
              {tx.k === 'busy' ? tx.message : tx.k === 'sent' ? `Sent · ${tx.status}…` : tx.k === 'asking' ? 'Answer in your wallet…' : tx.k === 'unknown' ? 'Check your wallet first…' : blocked ? 'Price impact too high' : `Confirm ${side}`}
            </button>
          )}
        </section>
      )}

      {(tx.k === 'sent' || tx.k === 'done' || (tx.k === 'error' && tx.sig)) && 'sig' in tx && tx.sig && (
        <a href={`${SOLSCAN}/tx/${tx.sig}`} target="_blank" rel="noopener noreferrer" className={`mt-1 inline-flex items-center gap-2 text-[13px] ${tx.k === 'done' ? 'text-green' : 'text-muted'} hover:text-gold`}>
          {tx.k === 'done' ? <CheckCircle2 size={14} aria-hidden /> : <ArrowUpRight size={14} aria-hidden />}
          {tx.k === 'done' ? 'Swap confirmed · view on Solscan' : 'View the transaction on Solscan'}
        </a>
      )}
      {earlier && tx.k !== 'idle' && tx.k !== 'busy' && <p className="m-0 mt-1 text-[13px] leading-[1.55] text-ink-2">About your earlier order: {earlier}.</p>}
      {tx.k === 'asking' && (
        <p className="m-0 mt-1 flex items-start gap-2 text-[13px] leading-[1.55] text-ink-2" role="alert">
          <TriangleAlert size={14} className="mt-[3px] shrink-0 text-[#f5b942]" aria-hidden />
          <span>Your wallet is still asking about this order. Confirm or decline it there; until then nothing else can be swapped here. If your wallet shows no request, reload this page.</span>
        </p>
      )}
      {tx.k === 'unknown' && (
        <p className="m-0 mt-1 inline-flex items-start gap-2 rounded-[12px] border border-[#f5b942]/40 p-3 text-[13px] text-[#f5b942]" role="alert">
          <TriangleAlert size={14} className="mt-[2px] shrink-0" aria-hidden /> Your wallet gave no clear answer, so this swap may have been sent. Check your wallet first. You can swap here again once this order has run out, in about a minute and a half.
        </p>
      )}
      {tx.k === 'error' && (
        <p className="m-0 text-[13px] text-error" role="alert">
          {tx.message}
        </p>
      )}
      <p className="m-0 mt-2 text-[12px] leading-[1.5] text-faint">
        Routed by RouterHouse across Solana exchanges. {feeText(true)} Quotes are valid for a minute; your wallet shows the final transaction before you sign.
      </p>
    </div>
  )
}

/** The chevron that opens the trade details (rendered below the summary row through a portal-free sibling). */
function DetailsToggle({ id, impact, tone, children }: { id: string; impact: string | null; tone: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)} className="inline-flex shrink-0 items-center gap-1 text-muted hover:text-ink">
        {impact && <span className={tone}>{impact}</span>}
        <span className="sr-only">{open ? 'Hide' : 'Show'} trade details</span>
        <ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div id={id} className="basis-full">
          {children}
        </div>
      )}
    </>
  )
}
