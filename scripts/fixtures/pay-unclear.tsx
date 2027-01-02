/* The two real checkouts on a bare page for scripts/test-pay-unclear.mjs; /api/pay/* is answered by the test. Never part of the site's build. */
import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import '../../src/index.css'
import { QuotePay } from '../../src/components/pay/QuotePay'
import { Checkout } from '../../src/pages/pay/Checkout'

const asset = { id: 'base-eth', chainId: 8453, chain: 'Base', chainKey: 'base', symbol: 'ETH', kind: 'native', address: null, decimals: 18, explorer: 'https://basescan.org', confirmations: 10, feed: null }
const quote = { id: 'q1', kind: 'invoice', plan: null, invoiceId: 'inv1', asset, usd: '1.00', amount: '0.01', amountRaw: '10000000000000000', minAmount: '0.01', treasury: '0x1111111111111111111111111111111111111111', chainId: 8453, token: null, confirmations: 10, priceUsdc: null, price: null, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 3 * 3_600_000).toISOString(), reference: null, uri: 'ethereum:x' }
Object.assign(window, { quote })
function Page() {
  const [paid, setPaid] = useState(false)
  if (paid) return <p>PAID IN FULL</p>
  if (location.search.includes('invoice')) return <Checkout invoice={{ id: 'inv1', assets: [asset], checkout: { enabled: true, treasury: null } } as never} initialAsset={asset.id} onPaid={() => setPaid(true)} />
  return (
    <QuotePay
      assets={[asset] as never}
      label="Pro"
      match="wallet"
      initialAsset={asset.id}
      getQuote={() => Promise.resolve({ ok: true, status: 200, data: { quote } } as never)}
      verify={(_q, txHash) =>
        fetch('/api/pay/inv1/verify', { method: 'POST', body: JSON.stringify({ txHash }) }).then(
          async (r) => (r.ok ? { ok: true, status: r.status, data: await r.json() } : { ok: false, status: r.status, error: (await r.json()).error }) as never,
          () => ({ ok: false, status: 0, error: 'The server could not be reached.' }),
        )
      }
      onPaid={() => setPaid(true)}
    />
  )
}
createRoot(document.getElementById('root')!).render(<Page />)
