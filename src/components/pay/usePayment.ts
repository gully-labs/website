import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { Quote, Result } from '../../pages/developers/api'
import { isSolanaChain } from '../solana/constants'
import { closeOrder, openOrder, orderTime, readOrder, signOrder, type Order } from '../solana/hold'
import { awaitPayment, FAILED, heldWords, NOT_FOUND, pauseMs, RAN_OUT, saysPaid, SLOW_MS, unknown, verdict } from '../solana/payWait'
import { follow } from '../solana/send'
import { toastError, toastInfo, toastSuccess } from '../ui/toast'

/* One payment from the wallet's prompt to the server's answer, for both checkouts (QuotePay.tsx and pages/pay/Checkout.tsx).
   Once a wallet was asked, `locked` stays true until the payment is proven paid, failed or run out, also after a reload and in
   a second tab (solana/hold.ts keeps the order), or until the person says it was not paid (`notPaid`). */

export type Check =
  | { state: 'idle' }
  /** no hash yet. unsure: nothing ends this by itself */
  | { state: 'looking'; asking: boolean; unsure: boolean; note: string }
  | { state: 'checking'; hash: string }
  /** every: how often it is asked about now. slow: ten minutes without an answer. typed: the person gave this hash and no wallet was asked here. lost: no node has seen it. held: may be paid already, or the money arrived and does not fit */
  | { state: 'pending'; hash: string; message: string; confirmations: number; needed: number; every: string; slow: boolean; typed: boolean; lost: boolean; held: boolean; signedOut: boolean }
  | { state: 'done'; hash: string }
  | { state: 'error'; message: string; hash?: string }

type Waiting = { error?: string; confirmations?: number; needed?: number } | null

export function usePayment<Q extends Quote, D>({ holdKey, ask: askServer, paidNow, onPaid, onFollow }: {
  /** What is being paid, the same on every page that sells it: one order at a time for it. */
  holdKey: string
  ask: (q: Q, hash: string) => Promise<Result<D>>
  /** Whether what is being paid for is paid by now, where the page can ask that. */
  paidNow?: () => Promise<D | null>
  onPaid: (data: D, q: Q, hash: string) => void
  /** An order made earlier, or in another tab, is followed now: show its quote. */
  onFollow: (q: Q) => void
}) {
  const [check, setCheck] = useState<Check>({ state: 'idle' })
  const [hash, setHash] = useState('')
  const [walletErr, setWalletErr] = useState('')
  // Bumped on unmount, on a new quote and on every new check, so a superseded wait stops.
  const run = useRef(0)
  /** the run that follows an open order */
  const holding = useRef(-1)
  /** A replacement hash given while a payment is waited for, and what ends the pause between two checks. */
  const other = useRef<string | null>(null)
  const hurry = useRef(() => {})
  /** What came of a hash the person gave. */
  const note = useRef('')
  // Transactions already announced as detected, so polling does not toast again.
  const seen = useRef(new Set<string>())
  useEffect(() => {
    const r = run
    return () => void r.current++
  }, [])

  /** An "OK" without the payment in it (cut off on the way, a stand-in page) says nothing: as if there was no answer. */
  const ask = async (q: Q, h: string): Promise<Result<D>> => {
    const r = await askServer(q, h)
    return r.ok && (r.status === 202 ? r.data == null : !saysPaid(r.data)) ? { ok: false, status: 0, error: 'The answer could not be read.' } : r
  }

  const wordsOf = (r: Result<D>) => (r.ok ? ((r.data as Waiting)?.error ?? 'Waiting for confirmations.') : r.error)

  const settle = (data: D, q: Q, h: string, orderId?: string) => {
    if (orderId) closeOrder(holdKey, orderId, 'landed')
    setCheck({ state: 'done', hash: h })
    toastSuccess('Payment confirmed', { id: `pay:tx:${h}`, detail: `${q.amount} ${q.asset.symbol} on ${q.asset.chain}.`, duration: 8000 })
    onPaid(data, q, h)
  }

  // Asks about the hash, less often as time goes by (pauseMs), until it is known: paid, failed or not this payment. An answer that says nothing
  // (no connection, 429, 5xx) is not a no. On Solana the wait ends when the transaction can no longer get into a block.
  // The other chains have no such end: Pay stays closed.
  const verify = async (q: Q, txHash: string, order?: Order<Q>): Promise<void> => {
    const me = ++run.current
    if (order) holding.current = me
    setHash(txHash)
    setCheck({ state: 'checking', hash: txHash })
    const fate = isSolanaChain(q.chainId) ? follow(txHash) : null
    const since = order ? orderTime(order.id) : Date.now()
    other.current = null
    // One toast per transaction, replaced as it moves on: found, then confirmed (or not).
    const tid = `pay:tx:${txHash}`
    const end = (message: string): void => {
      if (order?.typed) {
        // the person gave this hash: it was the wrong one, and the payment itself is as unknown as before
        note.current = `The hash you gave is not this payment: ${message}`
        signOrder(holdKey, order.id, null)
        holding.current = -1
        return void resume()
      }
      if (order) closeOrder(holdKey, order.id, message === RAN_OUT ? 'gone' : 'failed')
      setCheck({ state: 'error', hash: txHash, message })
      toastError('Payment not confirmed', { id: tid, detail: message })
    }
    let about = ''
    for (;;) {
      const r = await ask(q, txHash)
      if (me !== run.current) return
      const v = verdict(r)
      if (r.ok && v === 'paid') return settle(r.data, q, txHash, order?.id)
      const swap: string | null = other.current
      if (swap) {
        const r2 = await ask(q, swap)
        if (me !== run.current) return
        const v2 = verdict(r2)
        if (r2.ok && v2 === 'paid') return settle(r2.data, q, swap, order?.id)
        about = `The hash you pasted: ${v2 === 'held' ? heldWords({ ...r2, error: wordsOf(r2) }) : wordsOf(r2)}`
        if (v2 !== 'wait' && other.current === swap) other.current = null
      }
      const said = wordsOf(r)
      if (v === 'held') {
        // the answer that said "paid" may have been lost on the way
        const now = await paidNow?.()
        if (me !== run.current) return
        if (now) return settle(now, q, txHash, order?.id)
      }
      if (v === 'ended') return end(said)
      const f = v === 'held' ? null : await fate?.()
      if (me !== run.current) return
      if (f?.k === 'gone') return end(RAN_OUT)
      if (f?.k === 'failed') return end(FAILED)
      const held = v === 'held'
      const signedOut = !r.ok && r.status === 401
      const waited = Date.now() - since
      const slow = (held && !signedOut) || (!fate && waited >= SLOW_MS)
      const pause = pauseMs(waited, slow, !!fate)
      // The chain knows the transaction (in the mempool or mined, awaiting confirmations).
      if (r.ok && !seen.current.has(txHash) && !unknown(said)) {
        seen.current.add(txHash)
        toastInfo('Transaction detected', { id: tid, detail: said })
      }
      const d = r.ok ? (r.data as Waiting) : null
      const words = r.ok ? said : held ? heldWords({ ...r, error: said }) : 'The payment could not be checked just now.'
      setCheck({ state: 'pending', hash: txHash, message: `${words} ${about}`.trim(), confirmations: d?.confirmations ?? 0, needed: d?.needed ?? q.confirmations, every: pause > 60_000 ? 'two minutes' : pause > 6_000 ? 'half minute' : 'few seconds', slow, typed: !order && waited >= 60_000, lost: r.ok && unknown(said), held, signedOut })
      await new Promise<void>((ok) => {
        const t = setTimeout(ok, pause)
        hurry.current = () => (clearTimeout(t), ok())
      })
      if (me !== run.current) return
    }
  }

  /** An order the wallet was asked for, here, before a reload or in another tab: follow it to its end, and offer no second payment meanwhile. */
  const resume = async (): Promise<void> => {
    const open = openOrder<Q>(holdKey)
    if (!open) {
      // said "not paid" in another tab
      if (holding.current === run.current && readOrder(holdKey)?.s === 'waived') {
        run.current++
        setCheck({ state: 'idle' })
      }
      return
    }
    if (holding.current === run.current) return
    const me = ++run.current
    holding.current = me
    const q = open.about
    setWalletErr('')
    onFollow(q)
    const look = (asking: boolean, unsure: boolean) => setCheck({ state: 'looking', asking, unsure, note: note.current })
    if (!open.sig) look(open.s === 'asking', !isSolanaChain(q.chainId))
    const o = await awaitPayment<Q>(holdKey, () => me === run.current, look)
    if (!o || me !== run.current) return
    note.current = ''
    if (o.sig && (o.s === 'open' || o.s === 'asking')) return verify(q, o.sig, o)
    run.current++
    if (o.s === 'none') setWalletErr('The wallet request was declined. Nothing was sent.')
    setCheck(o.s === 'gone' ? { state: 'error', message: NOT_FOUND } : o.s === 'landed' ? { state: 'error', message: 'This was paid in another tab. Reload this page to see it.' } : { state: 'idle' })
  }
  const onStorage = useEffectEvent(() => void resume())
  useEffect(() => {
    const look = () => onStorage()
    window.addEventListener('storage', look)
    return () => window.removeEventListener('storage', look)
  }, [])

  /** A hash the person gives. While a payment is waited for it is an addition, never the end of that payment. */
  const give = async (q: Q, h: string) => {
    if (check.state === 'pending') {
      if (h.toLowerCase() !== check.hash.toLowerCase()) other.current = h
      return hurry.current()
    }
    const o = check.state === 'looking' ? openOrder<Q>(holdKey) : null
    if (!o) return verify(q, h)
    const me = run.current
    const r = await ask(o.about, h)
    if (me !== run.current) return
    const v = verdict(r)
    if (r.ok && v === 'paid') {
      run.current++
      return settle(r.data, o.about, h, o.id)
    }
    if (v !== 'ended') return signOrder(holdKey, o.id, h, true) // the wait for the order hears of it
    note.current = `The hash you gave is not this payment: ${wordsOf(r)}`
    setCheck({ state: 'looking', asking: false, unsure: true, note: note.current })
  }

  /** The person says it was not paid: the only way out of a payment nobody can confirm. */
  const notPaid = () => {
    const o = openOrder(holdKey)
    if (o) closeOrder(holdKey, o.id, 'waived')
    run.current++
    note.current = ''
    setHash('')
    setCheck({ state: 'idle' })
  }

  /** A new quote: what was checked before no longer counts. */
  const reset = () => {
    run.current++
    setWalletErr('')
    setCheck({ state: 'idle' })
  }

  const locked = check.state === 'looking' || check.state === 'checking' || check.state === 'pending'
  const mayGive = !locked || (check.state === 'looking' && !check.asking && check.unsure) || (check.state === 'pending' && (check.slow || (check.typed && check.lost)))
  return { check, locked, mayGive, hash, setHash, walletErr, setWalletErr, fail: (message: string) => setCheck({ state: 'error', message }), verify, resume, give, notPaid, reset }
}
