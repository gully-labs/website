// The Zayden model service (gully-ai gateway): the model every written answer of this site comes from, /ask in Telegram,
// the site's Ask, the public API, admin drafts and Explain. OpenAI-compatible: POST <base>/v1/chat/completions with a
// `gai_` key (an internal key made on the gateway with bin/keyctl.js, name gullylabs-web).
//
//   ZAYDEN_API_KEY   the key (admin Integrations or the environment, ai-settings.mjs)
//   ZAYDEN_API_URL   the service's address (default https://api.askzayden.xyz)
//
// Inside this site a request and a reply keep the shape the tool loop in ask.mjs was written in: system blocks, content
// blocks, tool_use / tool_result, stop_reason. toChat() and fromChat() translate at the door, and nothing else knows.

import { aiSetting } from '../ai-settings.mjs'

const DEFAULT_URL = 'https://api.askzayden.xyz'
export const ZAYDEN_MODEL = 'zayden'

export const zaydenKey = () => {
  const k = aiSetting('ZAYDEN_API_KEY')
  return k.length >= 20 ? k : null
}

export function zaydenBase() {
  try {
    const u = new URL(String(process.env.ZAYDEN_API_URL ?? '').trim() || DEFAULT_URL)
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.origin + u.pathname.replace(/\/+$/, '')
  } catch {
    /* fall through */
  }
  return DEFAULT_URL
}

const blocks = (content) => (typeof content === 'string' ? [{ type: 'text', text: content }] : (content ?? []))
const textOf = (content) => blocks(content).filter((b) => b.type === 'text').map((b) => b.text).join('')

/** The site's request as a chat completion request. */
export function toChat(body) {
  const messages = []
  // One system message: the model's template takes only one, at the start.
  const system = blocks(body.system).map((b) => b.text).filter(Boolean).join('\n\n')
  if (system) messages.push({ role: 'system', content: system })
  for (const m of body.messages ?? []) {
    if (m.role === 'assistant') {
      const calls = blocks(m.content).filter((b) => b.type === 'tool_use')
      messages.push({ role: 'assistant', content: textOf(m.content) || (calls.length ? null : ''), ...(calls.length ? { tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) } })) } : {}) })
      continue
    }
    for (const b of blocks(m.content).filter((x) => x.type === 'tool_result')) messages.push({ role: 'tool', tool_call_id: b.tool_use_id, content: typeof b.content === 'string' ? b.content : textOf(b.content) })
    const text = textOf(m.content)
    if (text) messages.push({ role: m.role, content: text })
  }
  return {
    model: body.model,
    messages,
    max_tokens: body.max_tokens,
    ...(body.temperature != null ? { temperature: body.temperature } : {}),
    ...(body.tools?.length ? { tools: body.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } })) } : {}),
    ...(body.tool_choice ? { tool_choice: body.tool_choice.type } : {}),
    // The answer, not the model's notes to itself: those would use up max_tokens.
    chat_template_kwargs: { enable_thinking: false },
  }
}

const STOP = { stop: 'end_turn', tool_calls: 'tool_use', length: 'max_tokens', content_filter: 'refusal' }
const args = (s) => {
  try {
    const v = JSON.parse(s || '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {} // the tool then says which input is missing, and the model can ask again
  }
}

/** A chat completion as the reply the site reads; null when it is not one. */
export function fromChat(j) {
  const c = j?.choices?.[0]
  if (!c?.message) return null
  const text = typeof c.message.content === 'string' ? c.message.content.trim() : ''
  const calls = (c.message.tool_calls ?? []).filter((t) => t?.function?.name)
  const cached = j.usage?.prompt_tokens_details?.cached_tokens ?? 0 // counted inside prompt_tokens there, apart from it here
  return {
    content: [...(text ? [{ type: 'text', text }] : []), ...calls.map((t, i) => ({ type: 'tool_use', id: t.id || `call_${i + 1}`, name: t.function.name, input: args(t.function.arguments) }))],
    // Some servers end a tool turn with "stop": the calls decide, except where the reply was cut off.
    stop_reason: calls.length && c.finish_reason !== 'length' ? 'tool_use' : (STOP[c.finish_reason] ?? 'end_turn'),
    model: j.model ?? null,
    usage: { input_tokens: Math.max(0, (j.usage?.prompt_tokens ?? 0) - cached), output_tokens: j.usage?.completion_tokens ?? 0, cache_read_input_tokens: cached },
  }
}

/** One request to the service. Returns { r, j }: the fetch response, and the translated reply or the error body. */
export async function postChat(body, { key, timeoutMs }) {
  const r = await fetch(`${zaydenBase()}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify(toChat(body)),
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
  })
  const j = await r.json().catch(() => null)
  return { r, j: r.ok ? fromChat(j) : j }
}
