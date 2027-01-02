/* PROOF ONLY: what the PayWallet.tsx of this commit does with a wallet's answer (onSent, or onError with its own words). */
export default function PayWallet({ onSent, onError, disabled }: { onSent: (hash: string) => void; onError: (m: string) => void; disabled: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        window.asked++
        const f = window.does.fail
        if (!f) return onSent('0x' + 'a'.repeat(64))
        onError(/reject|denied|cancel/i.test(f.message) ? 'The wallet request was declined. Nothing was sent.' : f.message)
      }}
    >
      Pay by EVM wallet
    </button>
  )
}
