/* Stands in for src/components/pay/PayWallet.tsx in scripts/test-solana-cards.mjs: one press, one hash. Never part of the site's build. */
export default function PayWallet({ onSent, disabled }: { onSent: (hash: string) => void; disabled: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        window.asked++
        onSent('0x' + 'a'.repeat(64))
      }}
    >
      Pay by EVM wallet
    </button>
  )
}
