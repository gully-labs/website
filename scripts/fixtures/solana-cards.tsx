/* The real cards on a bare page for scripts/test-solana-cards.mjs, with a wallet that does what the test says. Never part of the site's build. */
import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import '../../src/index.css'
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
function Swap() {
  const [on, setOn] = useState(true)
  return (
    <>
      <button type="button" onClick={() => setOn((x) => !x)}>
        Leave or return
      </button>
      {on && <SolanaSwap row={row} />}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<Swap />)
