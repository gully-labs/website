import { useState } from 'react'
import { CopyButton } from '../../pages/developers/Dialog'
import { btnOutline } from '../ui'
import type { Check } from './usePayment'

const TEAM = 'team@gullylabs.xyz'
const button = `${btnOutline} inline-flex min-h-11 items-center justify-center px-4 text-[14px]`

/** A payment that may have been made and that nobody can confirm. Pay stays closed; the way out is a deliberate one. */
export function PendingNotice({ check, onNotPaid }: { check: Check; onNotPaid: () => void }) {
  const [sure, setSure] = useState(false)
  const looking = check.state === 'looking' && !check.asking && check.unsure
  const pending = check.state === 'pending' && (check.slow || check.held || (check.typed && check.lost)) ? check : null
  if (!looking && !pending) return null
  const settled = !!pending?.held && !/cannot tell/.test(pending.message) && /write to team@|contact the store/i.test(pending.message)
  // a payment the chain has seen is not ended by saying it was not made
  const out = looking || !!pending?.lost || !!pending?.held
  return (
    <div className="flex flex-col items-start gap-3 rounded-input border border-gold-line bg-bg px-4 py-3" role="alert">
      <p className="m-0 text-[14px] leading-[1.6] text-ink">
        {settled ? (
          'Your payment arrived but does not fit this quote. Do not pay again: we settle it with you.'
        ) : (
          <>
            We are still checking. Do not pay again. {pending?.typed && pending.lost && 'Nobody on the chain has seen this hash yet: compare it with your wallet, and paste it again if a character is wrong. '}
            {pending && !pending.held && !pending.typed && 'If your wallet replaced the transaction, paste the new hash here. '}If this does not clear up, write to{' '}
            <a href={`mailto:${TEAM}`} className="text-gold underline underline-offset-4">
              {TEAM}
            </a>
            {pending ? ' with this hash:' : ' with your wallet address and the time of the payment.'}
          </>
        )}
      </p>
      {pending && (
        <span className="flex w-full items-center gap-2 font-mono text-[12px] break-all text-ink-2">
          {pending.hash}
          <CopyButton text={pending.hash} what="Hash" />
        </span>
      )}
      {pending?.signedOut && (
        <a href="/developers" target="_blank" rel="noopener" className={button}>
          Sign in<span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
      {out &&
        (sure ? (
          <div className="flex flex-col gap-3">
            <p className="m-0 text-[14px] leading-[1.6] text-ink-2">{settled ? 'Only go on when our answer says so. A new payment is a second payment.' : 'Look at the activity in your wallet first. If the payment is there, waiting or done, a new one would be a second payment.'}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={onNotPaid} className={button}>
                {settled ? 'Yes, pay again' : 'Yes, nothing was paid'}
              </button>
              <button type="button" onClick={() => setSure(false)} className={button}>
                Keep checking
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setSure(true)} className={button}>
            {settled ? 'I was told to pay again' : 'I did not pay'}
          </button>
        ))}
    </div>
  )
}
