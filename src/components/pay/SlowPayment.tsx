import { SLOW } from '../solana/payWait'
import { btnOutline } from '../ui'

/** A payment nobody can confirm yet, after ten minutes. Pay stays closed; the only way out is the person saying the wallet cancelled it. */
export function SlowPayment({ lost, onCancelled }: { lost?: boolean; onCancelled: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-input border border-gold-line bg-bg px-4 py-3" role="alert">
      <p className="m-0 text-[14px] leading-[1.6] text-ink">{SLOW}</p>
      {lost && (
        <button type="button" onClick={onCancelled} className={`${btnOutline} min-h-11 px-4 text-[14px]`}>
          My wallet shows it was cancelled
        </button>
      )}
    </div>
  )
}
