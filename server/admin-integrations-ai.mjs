// "Zayden: model service" group of admin.gullylabs.xyz Integrations (owner rule: keys are entered on this page, never
// in chat or by hand in a server file). Same write-only pattern as the other groups in admin-integrations.mjs (files in
// the integrations folder, passkey step-up, audit of names only); this file holds the field list, the on-page guide,
// the status line and the "Check" read.
//
// Zayden reads these through ai-settings.mjs: the saved file first, then the server's environment value. A save is
// in use on the next request, with no restart (admin-integrations.mjs calls aiSettingsChanged; ask.mjs then clears the
// stored 'unavailable' state and probes the new key once).
//
// The key files are this process's only (mode 0400, never the Chain Kit runner's group): nothing else reads them.
// The Check is one GET <service>/v1/models?limit=1 with the key in use: it writes no text and uses no tokens. Its answer
// is a status word, never the key and never the provider's own text.

import fs from 'node:fs'
import path from 'node:path'
import { aiSettingSource } from './ai-settings.mjs'
import { KEY_ERROR } from './ask-health.mjs'
import { DATA_DIR } from './http.mjs'

const f = (name, label, hint, format, extra = {}) => ({ name, label, hint, format, ...extra })

export const AI_GROUPS = [
  {
    id: 'ai_provider',
    section: 'ai',
    title: 'Zayden: model service',
    body: 'The key this site uses on our own Zayden service, the optional search key, and the daily cap and cost settings. A key saved here is used at once: no restart and no deploy.',
    usedIn: 'Zayden on the site, the docs, the app and the Telegram bot, and the team\'s content drafts. GullySecurity has its own key below. Without a working key Zayden answers from the docs only.',
    guide: {
      steps: [
        'Nothing to do in normal use: the key was made on our Zayden service and is in the server settings.',
        'The model spend limit is set on the Zayden service. The daily cap below limits this site only.',
        'To change the key: make a new one on the Zayden service (keyctl create gullylabs-web). It is shown once.',
        'Paste it below as the Zayden service key and save. Then press Check: it should say accepted.',
        'Then revoke the old key on the Zayden service.',
        'Optional: a Voyage key turns on semantic search. Without it Zayden searches by keywords.',
      ],
      links: [
        { label: 'Zayden status', url: 'https://askzayden.xyz/status' },
        { label: 'DeepInfra pricing', url: 'https://deepinfra.com/pricing' },
        { label: 'Voyage AI dashboard', url: 'https://dashboard.voyageai.com' },
      ],
      note: 'DeepInfra runs the model behind our service. Prices are its own: copy them from its pricing page, they are not known here.',
    },
    fields: [
      f('ZAYDEN_API_KEY', 'Zayden service key', 'starts with gai_', /^gai_[0-9a-f]{48}$/, { ownerOnly: true }),
      f('VOYAGE_API_KEY', 'Voyage API key', 'from the Voyage dashboard', /^[A-Za-z0-9_-]{20,200}$/, { optional: true, ownerOnly: true }),
      f('ASK_DAILY_CAP', 'Daily cap (answers a day, all users)', 'a whole number, e.g. 2000', /^[1-9][0-9]{0,6}$/, { plain: true, optional: true, dflt: '2000', ownerOnly: true }),
      f('ASK_PRICE_INPUT_PER_MTOK', 'Input price (USD per million tokens)', 'a number from the provider\'s pricing page', /^(?:[1-9][0-9]{0,3}(?:\.[0-9]{1,4})?|0\.[0-9]{1,4})$/, { plain: true, optional: true, ownerOnly: true }),
      f('ASK_PRICE_OUTPUT_PER_MTOK', 'Output price (USD per million tokens)', 'a number from the provider\'s pricing page', /^(?:[1-9][0-9]{0,3}(?:\.[0-9]{1,4})?|0\.[0-9]{1,4})$/, { plain: true, optional: true, ownerOnly: true }),
    ],
    test: 'anthropic',
  },
]

export const AI_FIELD_NAMES = new Set(AI_GROUPS.flatMap((g) => g.fields.map((x) => x.name)))

const checkFile = () => path.join(process.env.DATA_DIR ?? DATA_DIR, 'admin-ai-provider-check.json')

/** The last check: { at, result } or null. Holds no key and no provider text. */
export function lastAiCheck() {
  try {
    const d = JSON.parse(fs.readFileSync(checkFile(), 'utf8'))
    return typeof d?.at === 'string' && typeof d?.result === 'string' ? { at: d.at, result: d.result.slice(0, 20) } : null
  } catch {
    return null
  }
}

function noteAiCheck(result, now = new Date().toISOString()) {
  try {
    fs.mkdirSync(path.dirname(checkFile()), { recursive: true })
    fs.writeFileSync(checkFile() + '.tmp', JSON.stringify({ at: now, result }), { mode: 0o600 })
    fs.renameSync(checkFile() + '.tmp', checkFile())
  } catch {
    /* the status line then shows no last check */
  }
}

/** A key was saved or removed: the last check was about the old one. */
export function forgetAiCheck() {
  fs.rmSync(checkFile(), { force: true })
}

const WORDS = { ok: 'accepted', unavailable: 'rejected', unknown: 'unreachable', none: 'incomplete' }
const DETAIL = {
  accepted: 'Accepted. The Zayden service answered for this key.',
  rejected: 'Rejected by the Zayden service. Make a new key there and save it here.',
  unreachable: 'Could not reach the Zayden service just now. The key was not judged: try again in a minute.',
  incomplete: 'No Zayden service key is set yet.',
}

/**
 * The Check button and the check after a save. `probe` is ask.mjs checkProvider (or the promise a save started): it
 * answers { result: 'ok' | 'unavailable' | 'unknown' | 'none', status }. Returns the page's words only.
 */
export async function runAiCheck(probe) {
  let p = null
  try {
    p = await probe()
  } catch {
    /* unknown */
  }
  const result = WORDS[p?.result] ?? 'unreachable'
  if (result !== 'incomplete') noteAiCheck(result)
  const detail = result === 'unreachable' && Number.isInteger(p?.status) ? `The Zayden service answered ${p.status}, which says nothing about the key. Try again in a minute.` : DETAIL[result]
  return { ok: result === 'accepted', status: 200, result, detail }
}

/**
 * The status line: configured / not configured / rejected (+ where the key in use comes from, the search key, the last
 * check). `health` is ask.mjs askProviderHealth(); its provider text never leaves the server.
 */
export function aiProviderStatus(health) {
  const source = aiSettingSource('ZAYDEN_API_KEY')
  const last = lastAiCheck()
  let state = 'not_configured'
  let label = 'Not configured. Zayden answers from the docs only.'
  if (source) {
    const from = source === 'saved' ? 'saved on this page' : 'from the server settings (a key saved here replaces it)'
    if (!health?.ok && KEY_ERROR.test(health?.lastError ?? '')) {
      state = 'rejected'
      label = `Rejected by the Zayden service. The key in use is ${from}. Zayden answers from the docs only until a working key is saved.`
    } else if (!health?.ok) {
      state = 'account_problem'
      label = `Configured, key ${from}, but the Zayden service reports a problem with this key.`
    } else {
      state = 'configured'
      label = `Configured. The key in use is ${from}.`
    }
  }
  return { state, label, source: source ?? null, search: aiSettingSource('VOYAGE_API_KEY') ? 'on' : 'off', since: !health?.ok ? (health?.since ?? null) : null, lastCheck: last }
}
