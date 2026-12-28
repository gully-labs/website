// Email through Resend (the Gully Labs provider): invites and payout receipts. Plain text only. Never throws: a mail
// that cannot be sent returns false and the page says "email is not connected" instead of pretending.
//   TEAM_MAIL_API_KEY   the Resend key (box .env), or the owner pastes it in Settings: it is written to
//                       DATA_DIR/secrets/resend.key (mode 600) and never shown or sent back again. The file wins.
//   TEAM_MAIL_FROM      default "Gully Labs <team@gullylabs.xyz>" (the gullylabs.xyz sender verified in Resend)
import fs from 'node:fs'
import path from 'node:path'
let fetchImpl = (...a) => fetch(...a)
export const setMailFetchForTest = (f) => (fetchImpl = f)
export const MAIL_KEY_RE = /^re_[A-Za-z0-9_-]{16,128}$/
let dataDir = null
export const setMailDataDir = (d) => (dataDir = d)
const keyFile = () => path.join(dataDir ?? process.env.DATA_DIR ?? '.data', 'secrets', 'resend.key')
const mailKey = () => {
  try {
    const k = fs.readFileSync(keyFile(), 'utf8').trim()
    if (k) return k
  } catch {
    /* no file: the env value */
  }
  return process.env.TEAM_MAIL_API_KEY || ''
}
const mailFrom = () => process.env.TEAM_MAIL_FROM || 'Gully Labs <team@gullylabs.xyz>'
export const mailConfigured = () => !!mailKey()
/** Write-only: store or clear the key. Returns whether a key is set afterwards. Never returns the key. */
export function saveMailKey(key) {
  const f = keyFile()
  if (!key) {
    fs.rmSync(f, { force: true })
    return mailConfigured()
  }
  if (!MAIL_KEY_RE.test(key)) throw Object.assign(new Error('bad key'), { code: 'bad_key' })
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  const tmp = `${f}.new`
  fs.writeFileSync(tmp, key, { mode: 0o600 })
  fs.renameSync(tmp, f)
  return true
}

export async function sendMail(to, subject, text) {
  const key = mailKey()
  if (!key) return false
  try {
    const r = await fetchImpl(process.env.TEAM_MAIL_URL || 'https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: mailFrom(), to: [to], subject, text }),
      signal: AbortSignal.timeout(8000),
    })
    return r.ok
  } catch {
    return false
  }
}

const ROLE = { lead: 'Admin', staff: 'Employee', seo: 'SEO', ambassador: 'Ambassador' }
export const inviteMail = (m, base) => [
  m.email,
  'You were added to the Gully Labs team portal',
  `Hi${m.name ? ` ${m.name}` : ''},\n\nYou were added to the Gully Labs team portal as ${ROLE[m.role] ?? m.role}.\n\nSign in here: ${base}/\nUse "Continue with Oriden" with this email address (${m.email}). There is no password to remember.\n\nQuestions: team@gullylabs.xyz\n\nGully Labs`,
]
export const receiptMail = (p, base) => {
  // p.symbol/p.amount for lines paid in ETH or a listed token (the dollar value with the price used); USDC as before
  const sym = p.symbol ?? 'USDC'
  const amount = sym === 'USDC' ? `${(p.cents / 100).toFixed(2)} USDC on Base` : `${p.amount} ${sym} on Base, worth $${(p.cents / 100).toFixed(2)} at $${(Number(p.priceE8) / 1e8).toFixed(2)} (${p.priceSource}, ${new Date(p.priceAt).toISOString().slice(0, 16).replace('T', ' ')} UTC)`
  return [
    p.email,
    sym === 'USDC' ? `Payout receipt: $${(p.cents / 100).toFixed(2)} USDC` : `Payout receipt: ${p.amount} ${sym} ($${(p.cents / 100).toFixed(2)})`,
    `Your Gully Labs team payout was paid.\n\nAmount: ${amount}\nPoints used: ${p.points}\nTo wallet: ${p.wallet}\nTransaction: https://basescan.org/tx/${p.txHash}\nPaid: ${new Date(p.paidAt).toISOString().slice(0, 10)}\nPayout number: ${p.id}\n\nYour payout history: ${base}/points\n\nKeep this email for your records. Questions: team@gullylabs.xyz\n\nGully Labs`,
  ]
}
