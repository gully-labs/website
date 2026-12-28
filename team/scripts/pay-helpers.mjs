// Shared by the pay tests: the paying wallet of the tests (a public anvil key, never funded on a real chain) and how
// a test registers it, the way the owner does on the pay run page (one signature).
import * as payrun from '../server/payrun.mjs'
import { addressOfKeyForTest, signPersonalForTest } from '../server/vendor/evm-sig.mjs'

export const PAYER_KEY = '0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a'
export const PAYER = addressOfKeyForTest(PAYER_KEY)
export function registerPayer(db, now, owner, key = PAYER_KEY) {
  const ch = payrun.payerChallenge(db, now, owner, addressOfKeyForTest(key))
  return payrun.setPayer(db, now, owner, { nonce: ch.nonce, signature: signPersonalForTest(ch.message, key) })
}
