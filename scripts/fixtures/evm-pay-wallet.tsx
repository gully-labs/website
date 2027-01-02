/* Stands in for src/components/pay/PayWallet.tsx in scripts/test-solana-cards.mjs: the real order book and the real reading of a
   wallet's answer, with a wallet that does what the test says. Never part of the site's build. */
import type { Quote } from '../../src/pages/developers/api'
import { askEvm } from '../../src/components/pay/sendEvm'
import { askOnce } from '../../src/components/solana/hold'

export default function PayWallet({ quote, holdKey, onAsked, onError, disabled }: { quote: Quote; holdKey: string; onAsked: () => void; onError: (m: string) => void; disabled: boolean }) {
  const pay = async () => {
    onError('')
    try {
      const asked = await askOnce(holdKey, quote, () => {
        onAsked()
        return askEvm(() => {
          window.asked++
          const end = () => (window.does.fail ? Promise.reject(Object.assign(new Error(window.does.fail.message), { code: window.does.fail.code })) : Promise.resolve('0x' + 'a'.repeat(64)))
          return window.does.open ? new Promise<string>((ok) => (window.answerNow = () => ok(end()))) : end()
        })
      })
      if (!asked) onAsked()
    } catch (e) {
      onError((e as Error).message)
    }
  }
  return (
    <button type="button" disabled={disabled} onClick={() => void pay()}>
      Pay by EVM wallet
    </button>
  )
}
