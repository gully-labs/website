/* Zayden client. Questions go from the browser to Zayden's own service (api.askzayden.xyz, POST /v1/ask, no key). When it
   refuses or is down, this site's server gives the closest docs passages (POST /api/ask with docsOnly: no outside model). */

export interface AskStatus {
  configured: boolean
  model: string
  indexSize: number
  updatedAt: string | null
  /** 'hybrid' when semantic search is on, 'bm25' for keyword search with expansion. */
  retrieval?: 'hybrid' | 'bm25'
  /** 'unavailable' while the AI provider refuses our account (billing or key): answers fail until it is fixed. */
  provider?: 'ok' | 'degraded' | 'unavailable'
  since?: string | null
  /** False when Zayden's service could not be reached at all (no reply): the chat says "not connected". */
  connected?: boolean
  /** The service's own free limits, read from its status, never typed here: answers without an account, and per day with one. */
  free?: { noAccount: number; accountPerDay: number } | null
}

/** A live read the answer cites as [L1], [L2]…: the endpoint (or app page) and when it was read. */
export interface LiveCite {
  n: string
  tool: string
  label: string
  url: string
  asOf: string | null
}

export interface CardStat {
  label: string
  value: string
  tone?: 'up' | 'down' | 'ok' | 'warn'
}

/** A compact live card built by the server from a tool result (never from the model's words). */
export interface AskCard {
  tool: string
  cite: string
  kind: string
  title: string
  subtitle?: string | null
  asOf: string | null
  source: { label: string; url: string } | null
  stats: CardStat[]
  chart: { type: 'spark'; points: number[]; unit: string; label: string } | { type: 'bars'; bars: { label: string; value: number | null }[]; unit: string; label: string } | null
  link?: { label: string; url: string } | null
  note?: string
}

/** A one-tap follow-up: a link, or a link to a pre-filled form the user still has to confirm. */
export interface AskAction {
  kind: 'link' | 'prefill'
  label: string
  url: string
  note?: string
}

export interface Citation {
  n: number
  title: string
  url: string
  source: string
}

export interface AskAnswer {
  id?: string
  answer: string
  citations: Citation[]
  live?: LiveCite[]
  cards?: AskCard[]
  actions?: AskAction[]
  usedTools: string[]
  model: string
  signedIn?: boolean
  /** Set when the answer is the closest docs passages, not written text: the answer service is down or busy, or today's cap is used up. */
  degraded?: NoAnswer | 'cap' | 'docs'
  /** Free answers left in this browser without an account, as the service counted them. Absent when it did not say. */
  freeLeft?: number
}

export interface Turn {
  role: 'user' | 'assistant'
  content: string
}

/** Zayden's own service. The visitor's browser asks it directly; it lets gullylabs.xyz and app.gullylabs.xyz call /v1/ask. */
const ZAYDEN = 'https://api.askzayden.xyz'

let statusPromise: Promise<AskStatus | null> | null = null
let statusValue: AskStatus | null | undefined

interface ServiceStatus { state?: string; ask?: { ready?: boolean; chunks?: number; builtAt?: string | null }; free?: { noAccountTotal?: number; accountPerDay?: number } }

const whole = (n: unknown) => (Number.isInteger(n) && (n as number) > 0 ? (n as number) : null)

/** The service's status, read once per page load. When it cannot be read the chat stays, says so, and shows docs passages. */
export function askStatus(): Promise<AskStatus | null> {
  statusPromise ??= fetch(`${ZAYDEN}/v1/status`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6000) })
    .then((r) => (r.ok ? (r.json() as Promise<ServiceStatus>) : null))
    .catch(() => null)
    .then((s) => (statusValue = {
      configured: true,
      model: 'zayden',
      indexSize: Number(s?.ask?.chunks) || 0,
      updatedAt: s?.ask?.builtAt ?? null,
      provider: s && s.ask?.ready !== false && (s.state === 'up' || s.state === 'waking') ? 'ok' : 'unavailable',
      connected: !!s,
      free: whole(s?.free?.noAccountTotal) && whole(s?.free?.accountPerDay) ? { noAccount: s!.free!.noAccountTotal!, accountPerDay: s!.free!.accountPerDay! } : null,
    } satisfies AskStatus))
  return statusPromise
}

/** The status if it has been read already, else 'loading': a component's first render uses it, so the page draws once. */
export function askStatusNow(): AskStatus | null | 'loading' {
  return statusValue === undefined ? 'loading' : statusValue
}

/** Resolves once the status is read or after `ms`: the /ask route waits for it before it draws (no jump when it lands). */
export function askStatusSettled(ms = 2500): Promise<unknown> {
  return Promise.race([askStatus(), new Promise((r) => setTimeout(r, ms))])
}

export class AskFailure extends Error {
  status: number
  /** 'provider-unavailable' when Zayden as a whole is down (not this question): no retry helps. */
  code: string | null
  constructor(message: string, status: number, code: string | null = null) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** Why a question got docs passages instead of an answer. 'signin': the free answers are used up. 'offline': the service
    could not be reached at all. */
export type NoAnswer = 'provider' | 'busy' | 'signin' | 'offline'

/** A random id kept in this browser, so the free answers are counted per browser and not per shared network. */
function deviceId(): string | null {
  try {
    let id = localStorage.getItem('gl-zayden-device')
    if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) localStorage.setItem('gl-zayden-device', (id = crypto.randomUUID()))
    return id
  } catch {
    return null
  }
}

interface ServiceAnswer { mode?: string; state?: string; answer?: string; quota?: { kind?: string; left?: number | null } | null; citations?: { n?: number; title?: string; section?: string; url?: string; product?: string }[] }

/** One question to Zayden's service. A reason instead of an answer when it refuses or is down; never throws except on abort. */
async function askService(question: string, history: Turn[], signal?: AbortSignal): Promise<AskAnswer | NoAnswer> {
  const id = deviceId()
  const limit = AbortSignal.timeout(45_000)
  let r: Response
  let d: ServiceAnswer | null
  try {
    r = await fetch(`${ZAYDEN}/v1/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(id ? { 'x-zayden-device': id } : {}) },
      body: JSON.stringify({ question, history, stream: false }),
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    })
    d = (await r.json().catch(() => null)) as ServiceAnswer | null
  } catch (e) {
    if (signal?.aborted) throw e
    // No reply at all (offline, blocked, DNS): "not connected". A reply that took too long is the service's trouble.
    return limit.aborted ? 'provider' : 'offline'
  }
  if (r.status === 429) return 'busy'
  if (!r.ok || !d || typeof d.answer !== 'string' || !d.answer.trim()) return 'provider'
  if (d.mode === 'retrieval_only') return d.state === 'signin_required' ? 'signin' : d.state === 'busy' ? 'busy' : 'provider'
  const citations = (d.citations ?? [])
    .filter((c) => Number.isInteger(c.n) && typeof c.url === 'string' && c.url.startsWith('https://'))
    .map((c) => ({ n: c.n!, title: String(c.section || c.title || c.url), url: c.url!, source: String(c.product || c.title || 'Docs') }))
  const left = d.quota?.kind === 'signed_out' && Number.isInteger(d.quota.left) && d.quota.left! >= 0 ? d.quota.left! : undefined
  return { answer: d.answer, citations, usedTools: [], model: 'zayden', ...(left === undefined ? {} : { freeLeft: left }) }
}

/** The closest passages of our docs from this site's own server: keyword search only, no outside model. */
async function docsPassages(question: string, signal?: AbortSignal): Promise<AskAnswer> {
  const r = await fetch('/api/ask', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'gully' },
    body: JSON.stringify({ question, docsOnly: true }),
    signal,
  }).catch((e) => {
    if (signal?.aborted) throw e
    return null
  })
  if (!r) throw new AskFailure('The server could not be reached. Check your connection and try again.', 0)
  const d = await r.json().catch(() => null)
  if (!r.ok) throw new AskFailure(d?.error ?? `Something went wrong (${r.status}).`, r.status, r.status >= 500 ? 'provider-unavailable' : null)
  return d as AskAnswer
}

/** Asks one question: Zayden's service first; when it refuses or is down, the closest passages of our docs. */
export async function postAsk(question: string, history: Turn[], onStage: (stage: string) => void, signal?: AbortSignal): Promise<AskAnswer> {
  // Keys, recovery phrases, emails and phone numbers never leave the browser (the same rules the server uses).
  const { scrubForModel } = await import('../../../server/redact.mjs')
  const q = scrubForModel(question)
  if (q.blocked) throw new AskFailure('That looks like a private key or recovery phrase. Never share one with anyone, including Zayden. Remove it and ask again.', 400)
  onStage('thinking')
  const a = await askService(q.text, history.map((t) => ({ role: t.role, content: scrubForModel(t.content).text })), signal)
  if (typeof a !== 'string') return a
  onStage('searching')
  return { ...(await docsPassages(q.text, signal)), degraded: a }
}

/** Rates one answer (thumbs up or down). Resolves true when the server stored it. */
export async function postFeedback(id: string, rating: 'up' | 'down'): Promise<boolean> {
  const r = await fetch('/api/ask/feedback', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'gully' },
    body: JSON.stringify({ id, rating }),
  }).catch(() => null)
  return !!r?.ok
}
