// Test helper: the other side of server/ai/zayden-model.mjs. A stub of the Zayden model service reads the chat request
// back into the shape ask.mjs builds (so a test asserts on what really went over the wire) and answers with a chat
// completion made from a reply in that same shape.
import http from 'node:http'

export function fromChatRequest(b) {
  const system = b.messages?.[0]?.role === 'system' ? [{ type: 'text', text: b.messages[0].content }] : []
  const messages = []
  for (const m of (b.messages ?? []).slice(system.length)) {
    if (m.role === 'tool') {
      const block = { type: 'tool_result', tool_use_id: m.tool_call_id, content: m.content }
      if (Array.isArray(messages.at(-1)?.content) && messages.at(-1).role === 'user') messages.at(-1).content.push(block)
      else messages.push({ role: 'user', content: [block] })
    } else if (m.tool_calls) messages.push({ role: m.role, content: [...(m.content ? [{ type: 'text', text: m.content }] : []), ...m.tool_calls.map((t) => ({ type: 'tool_use', id: t.id, name: t.function.name, input: JSON.parse(t.function.arguments) }))] })
    else messages.push({ role: m.role, content: m.content })
  }
  return { ...b, system, messages, ...(b.tools ? { tools: b.tools.map((t) => ({ name: t.function.name, description: t.function.description, input_schema: t.function.parameters })) } : {}), ...(b.tool_choice ? { tool_choice: { type: b.tool_choice } } : {}) }
}

const FINISH = { end_turn: 'stop', tool_use: 'tool_calls', max_tokens: 'length', refusal: 'content_filter' }
/** { content, stop_reason, usage } as a chat completion; an error body stays as it is. */
export function toChatReply(j) {
  if (!Array.isArray(j?.content)) return j
  const calls = j.content.filter((b) => b.type === 'tool_use')
  const text = j.content.filter((b) => b.type === 'text').map((b) => b.text).join('')
  return {
    id: 'chatcmpl-x', object: 'chat.completion', model: 'zayden',
    choices: [{ index: 0, finish_reason: FINISH[j.stop_reason] ?? 'stop', message: { role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) } })) } : {}) } }],
    usage: { prompt_tokens: (j.usage?.input_tokens ?? 0) + (j.usage?.cache_read_input_tokens ?? 0), completion_tokens: j.usage?.output_tokens ?? 0, prompt_tokens_details: { cached_tokens: j.usage?.cache_read_input_tokens ?? 0 } },
  }
}

export const ZAYDEN_TEST_KEY = `gai_${'0f1e2d3c'.repeat(6)}`

/** Starts the stub: reply(body, req) -> { status, json } or a promise of it. Returns { url, close }. */
export async function zaydenStub(reply) {
  const srv = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', async () => {
      const r = await reply(raw ? fromChatRequest(JSON.parse(raw)) : {}, req)
      res.writeHead(r.status ?? 200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(toChatReply(r.json)))
    })
  })
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok))
  return { url: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() }
}
