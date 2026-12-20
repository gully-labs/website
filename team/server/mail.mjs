// Email through Resend (the Gully Labs provider): invites and payout receipts. Plain text only. Never throws: a mail
// that cannot be sent returns false and the page says "email is not connected" instead of pretending.
//   TEAM_MAIL_API_KEY   the Resend key (box .env only)
//   TEAM_MAIL_FROM      for example "Gully Labs <team@gullylabs.xyz>"
let fetchImpl = (...a) => fetch(...a)
export const setMailFetchForTest = (f) => (fetchImpl = f)
export const mailConfigured = () => !!(process.env.TEAM_MAIL_API_KEY && process.env.TEAM_MAIL_FROM)

export async function sendMail(to, subject, text) {
  if (!mailConfigured()) return false
  try {
    const r = await fetchImpl(process.env.TEAM_MAIL_URL || 'https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.TEAM_MAIL_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: process.env.TEAM_MAIL_FROM, to: [to], subject, text }),
      signal: AbortSignal.timeout(8000),
    })
    return r.ok
  } catch {
    return false
  }
}

const ROLE = { lead: 'Lead', staff: 'Staff', seo: 'SEO', ambassador: 'Ambassador' }
export const inviteMail = (m, base) => [
  m.email,
  'You were added to the Gully Labs team portal',
  `Hi${m.name ? ` ${m.name}` : ''},\n\nYou were added to the Gully Labs team portal as ${ROLE[m.role] ?? m.role}.\n\nSign in here: ${base}/\nUse "Sign in with Oriden" with this email address (${m.email}). There is no password to remember.\n\nQuestions: team@gullylabs.xyz\n\nGully Labs`,
]
export const receiptMail = (p, base) => [
  p.email,
  `Payout receipt: $${(p.cents / 100).toFixed(2)} USDC`,
  `Your Gully Labs ambassador payout was paid.\n\nAmount: ${(p.cents / 100).toFixed(2)} USDC on Base\nPoints used: ${p.points}\nTo wallet: ${p.wallet}\nTransaction: https://basescan.org/tx/${p.txHash}\nPaid: ${new Date(p.paidAt).toISOString().slice(0, 10)}\nPayout number: ${p.id}\n\nYour payout history: ${base}/points\n\nKeep this email for your records. Questions: team@gullylabs.xyz\n\nGully Labs`,
]
