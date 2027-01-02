// "Email" group of admin.gullylabs.xyz Integrations: the Resend key of the "Build with us" emails and the key Gully Command Center
// reads the counts with. Write-only like every other key (admin-integrations.mjs). Shown only while BUILD_WITH_US is on.
export const MAIL_GROUPS = [
  {
    id: 'mail_resend',
    title: 'Email: Build with us',
    body: 'Sends the booking, its calendar file and the reminder to people who ask us to build something. Without a key nothing is emailed, and the page says so.',
    guide: {
      steps: ['Open Resend and sign in with the account that has gullylabs.xyz as a verified domain.', 'API Keys, Create API key, permission "Sending access", domain gullylabs.xyz. Name it gully-web.', 'Copy it: Resend shows it once.', 'Confirm with your passkey on this page, paste the key, save, then press Check.'],
      links: [{ label: 'Resend, API keys', url: 'https://resend.com/api-keys' }],
    },
    fields: [
      { name: 'RESEND_API_KEY', label: 'Resend API key', hint: 'starts with re_', format: /^re_[A-Za-z0-9_-]{16,128}$/, ownerOnly: true },
      { name: 'MAIL_FROM', label: 'Sender', hint: 'Gully Labs <team@gullylabs.xyz>', optional: true, plain: true, dflt: 'Gully Labs <team@gullylabs.xyz>', format: /^[A-Za-z0-9 ]{1,40} <[a-z0-9._-]{1,40}@(?:[a-z0-9-]+\.)?gullylabs\.xyz>$/, ownerOnly: true },
    ],
    test: 'resend',
  },
  {
    id: 'mail_cc',
    title: 'Gully Command Center: project requests',
    body: 'The key Gully Command Center sends to read how many new requests and calls there are. Counts only, never a name or an address. Save the same key in Gully Command Center.',
    fields: [{ name: 'BUILD_CC_TOKEN', label: 'Read key', hint: '40 to 128 letters, numbers, - or _', format: /^[A-Za-z0-9_-]{40,128}$/, ownerOnly: true }],
  },
]
const DETAIL = { accepted: 'Accepted. Emails are sent with this key.', rejected: 'Resend refused the key. Create a new one and save it here.', unreachable: 'Resend did not answer. The key was not judged: press Check in a minute.', incomplete: 'No key is set yet.' }
/** One read with the key: no email is sent. A key with sending access only is answered 401 "restricted_api_key", which is a good key. */
export async function runMailCheck(key, fetchImpl = fetch) {
  let result = 'incomplete'
  if (key) {
    result = 'unreachable'
    try {
      const r = await fetchImpl('https://api.resend.com/domains', { headers: { authorization: `Bearer ${key}` }, redirect: 'manual', signal: AbortSignal.timeout(10_000) })
      const name = r.status === 401 ? (await r.json().catch(() => null))?.name : null
      result = r.status === 200 || name === 'restricted_api_key' ? 'accepted' : r.status === 401 || r.status === 403 || r.status === 400 ? 'rejected' : 'unreachable'
    } catch { /* unreachable */ }
  }
  return { ok: result === 'accepted', status: 200, result, detail: DETAIL[result] }
}
