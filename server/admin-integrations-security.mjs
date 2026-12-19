// "GullySecurity: AI review" group of admin.gullylabs.xyz Integrations (admin-integrations.mjs STORAGE, passkey step-up,
// audit of names only). GullySecurity is its own app with its own container, so its key is its own: the file goes into
// the folder gully-security/ inside the integrations folder, and only that folder is mounted (read-only) into the
// gully-security container, which reads it at every use. A saved key needs no restart and no deploy.
//
// The check is one GET <api>/v1/models?limit=1 with the saved key: no text, no tokens, no cost. Its answer is a status
// word, never the key and never the provider's own text.

export const SECURITY_GROUPS = [
  {
    id: 'sec_ai',
    section: 'ai',
    title: 'GullySecurity: AI review',
    body: 'The key the AI review of a scan runs with on gullysecurity.xyz. Without a working key a scan still finishes with the static tools, and the site says the AI review is off.',
    usedIn: 'gullysecurity.xyz scans only. It is separate from the Zayden key above, so each product has its own bill.',
    guide: {
      steps: [
        'Open the Anthropic Console and sign in with the account that pays for GullySecurity.',
        'Set a spend limit first: Settings > Limits. One scan may use up to $3 of AI.',
        'Open API keys, choose Create key, name it gully-security and copy it: the Console shows it once.',
        'Confirm with your passkey on this page, paste the key below and save. It is checked once, at once.',
        'The engine page on gullysecurity.xyz shows the AI review as online within a minute.',
      ],
      links: [
        { label: 'Anthropic Console, API keys', url: 'https://console.anthropic.com/settings/keys' },
        { label: 'GullySecurity engine status', url: 'https://gullysecurity.xyz/engine' },
      ],
    },
    fields: [{ name: 'GULLYSECURITY_ANTHROPIC_API_KEY', label: 'Anthropic API key for GullySecurity', hint: 'starts with sk-ant-', format: /^sk-ant-[A-Za-z0-9_-]{40,250}$/, ownerOnly: true, file: 'gully-security/ANTHROPIC_API_KEY' }],
    test: 'anthropic',
  },
]
export const SECURITY_FIELD = SECURITY_GROUPS[0].fields[0].name

const DETAIL = {
  accepted: 'Accepted. Scans use this key from now on.',
  rejected: 'Rejected by the provider. Create a new key in the Console and save it here.',
  unreachable: 'Could not reach the provider just now. The key was not judged: press Check in a minute.',
  incomplete: 'No key is set yet.',
}

export async function runSecurityCheck(key, fetchImpl = fetch) {
  let result = 'incomplete'
  if (key) {
    result = 'unreachable'
    try {
      const base = String(process.env.ANTHROPIC_API_URL ?? '').trim().replace(/\/+$/, '') || 'https://api.anthropic.com'
      const r = await fetchImpl(`${base}/v1/models?limit=1`, { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, redirect: 'manual', signal: AbortSignal.timeout(10_000) })
      result = r.status === 200 ? 'accepted' : r.status === 401 || r.status === 403 ? 'rejected' : 'unreachable'
    } catch {
      /* unreachable */
    }
  }
  return { ok: result === 'accepted', status: 200, result, detail: DETAIL[result] }
}
