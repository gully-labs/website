/* The real cards on a bare page for scripts/test-solana-cards.mjs, with a wallet that does what the test says. Never part of the site's build. */
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { useEffect, useState, type ReactNode } from 'react'
import '../../src/index.css'
import { QuotePay } from '../../src/components/pay/QuotePay'
import { Checkout } from '../../src/pages/pay/Checkout'
import { api, SESSION_ENDED } from '../../src/pages/developers/api'
import { SOLANA_CHAIN_ID } from '../../src/components/solana/constants'
import { LinkPage } from '../../src/pages/pay/LinkPage'
import { PayPage } from '../../src/pages/pay/PayPage'
import { MerchantInvoicePage, MerchantLinkPage } from '../../src/pages/merchant-pay/MerchantPay'
import SolanaSwap from '../../src/components/swap/SolanaSwap'

type Does = { kind: 'sign' | 'send'; open?: boolean; fail?: { message: string; code?: number } }
declare global {
  interface Window {
    does: Does
    asked: number
    payer: string
    mint: string
    /** ends the open prompt the way `does` says now */
    answerNow: () => void
  }
}
window.asked = 0
const signed = Uint8Array.from({ length: 200 }, (_, i) => (i === 0 ? 1 : i))
const answer = <T,>(value: T) => {
  window.asked++
  const end = () => (window.does.fail ? Promise.reject(Object.assign(new Error(window.does.fail.message), { code: window.does.fail.code })) : Promise.resolve([value]))
  return window.does.open ? new Promise<T[]>((ok) => (window.answerNow = () => ok(end()))) : end() // open: the prompt stays open
}
const account = { address: window.payer, publicKey: new Uint8Array(32), chains: ['solana:mainnet'], features: [] }
const wallet = {
  name: 'Test wallet',
  icon: '',
  chains: ['solana:mainnet'],
  accounts: [account],
  features: {
    'standard:connect': { connect: () => Promise.resolve({ accounts: [account] }) },
    ...(window.does.kind === 'sign' ? { 'solana:signTransaction': { signTransaction: () => answer({ signedTransaction: signed }) } } : { 'solana:signAndSendTransaction': { signAndSendTransaction: () => answer({ signature: signed.slice(1, 65) }) } }),
  },
}
window.addEventListener('wallet-standard:app-ready', (e) => (e as CustomEvent).detail.register(wallet))

const row = { chain: 'solana', ticker: 'TEST', symbol: 'TESTx', name: 'Test', token: window.mint } as unknown as Parameters<typeof SolanaSwap>[0]['row']
function Page({ children }: { children: ReactNode }) {
  const [on, setOn] = useState(true)
  return (
    <>
      <button type="button" onClick={() => setOn((x) => !x)}>
        Leave or return
      </button>
      {on && children}
    </>
  )
}

/* One quote in SOL, on the two checkouts; /api/pay/* is answered by the test. */
const asset = { id: 'solana-sol', chainId: 0, chain: 'Solana', chainKey: 'solana', symbol: 'SOL', kind: 'native', address: null, decimals: 9, explorer: 'https://solscan.io', confirmations: 1, feed: null }
const quote = { id: 'q1', kind: 'invoice', plan: null, invoiceId: 'inv1', asset, usd: '1.00', amount: '0.01', amountRaw: '10000000', minAmount: '0.01', treasury: window.mint, chainId: SOLANA_CHAIN_ID, token: null, confirmations: 1, priceUsdc: null, price: null, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(), reference: window.mint, uri: 'solana:x' }
asset.chainId = SOLANA_CHAIN_ID
if (new URLSearchParams(location.search).has('evm')) {
  Object.assign(asset, { id: 'base-eth', chainId: 8453, chain: 'Base', chainKey: 'base', symbol: 'ETH', decimals: 18, explorer: 'https://basescan.org', confirmations: 10 })
  Object.assign(quote, { chainId: 8453, treasury: '0x1111111111111111111111111111111111111111', reference: null, confirmations: 10, uri: 'ethereum:x', expiresAt: new Date(Date.now() + 3 * 3_600_000).toISOString() })
}
Object.assign(window, { quote })
const call = (body: unknown) => fetch('/api/pay/inv1/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
/** The console as DevelopersPage.tsx does it: a 401 on a signed-in request takes everything away until the person signs in again. */
function Console() {
  const [inside, setInside] = useState(true)
  useEffect(() => {
    const ended = () => setInside(false)
    window.addEventListener(SESSION_ENDED, ended)
    return () => window.removeEventListener(SESSION_ENDED, ended)
  }, [])
  if (inside) return <Plan viaApi />
  return (
    <p>
      SIGNED OUT{' '}
      <button type="button" onClick={() => setInside(true)}>
        Sign in
      </button>
    </p>
  )
}
function Plan({ viaApi = false }) {
  const [paid, setPaid] = useState(false)
  if (paid) return <p>PAID IN FULL</p>
  return (
    <QuotePay
      holdKey={`pay:0xme:plan:${new URLSearchParams(location.search).get('plan') ?? 'pro'}`}
      assets={[asset] as never}
      label="Pro"
      match="wallet"
      initialAsset={asset.id}
      getQuote={() => Promise.resolve({ ok: true, status: 200, data: { quote } } as never)}
      verify={(_q, txHash) =>
        viaApi ? (api('/api/developer/checkout/verify', { method: 'POST', body: { txHash } }) as never) : call({ txHash }).then(
          async (r) => (r.ok ? { ok: true, status: r.status, data: await r.json() } : { ok: false, status: r.status, error: (await r.json()).error }) as never,
          () => ({ ok: false, status: 0, error: 'The server could not be reached.' }),
        )
      }
      onPaid={() => setPaid(true)}
    />
  )
}
function Invoice() {
  const [paid, setPaid] = useState(false)
  return paid ? <p>PAID IN FULL</p> : <Checkout invoice={{ id: 'inv1', assets: [asset], checkout: { enabled: true, treasury: null } } as never} initialAsset={asset.id} onPaid={() => setPaid(true)} />
}
/** The real pages; what /api/pay/* answers about the invoice or the link is the test's. */
const Site = ({ at }: { at: string }) => (
  <MemoryRouter initialEntries={[at]}>
    <Routes>
      <Route path="/pay/l/:id" element={<LinkPage />} />
      <Route path="/pay/m/l/:id" element={<MerchantLinkPage />} />
      <Route path="/pay/m/:id" element={<MerchantInvoicePage />} />
      <Route path="/pay/:id" element={<PayPage />} />
    </Routes>
  </MemoryRouter>
)
const card = new URLSearchParams(location.search).get('card')
createRoot(document.getElementById('root')!).render(<Page>{card?.startsWith('/') ? <Site at={card} /> : card === 'plan' ? <Plan /> : card === 'console' ? <Console /> : card === 'invoice' ? <Invoice /> : <SolanaSwap row={row} />}</Page>)
