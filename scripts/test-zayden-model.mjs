// The door to the Zayden model service (server/ai/zayden-model.mjs): what goes out, what comes back, and what a refusal
// for the day does.   node --test scripts/test-zayden-model.mjs
import { tempDir } from './_temp-dir.mjs'
import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { ZAYDEN_TEST_KEY, zaydenStub } from './_zayden-stub.mjs'

let answer = () => ({ json: { content: [{ type: 'text', text: 'hi' }], stop_reason: 'end_turn' } })
let calls = 0
const stub = await zaydenStub(() => (calls++, answer()))
Object.assign(process.env, { DATA_DIR: tempDir('zayden-model-'), CHAINKIT_INTEGRATIONS_DIR: tempDir('zayden-int-'), ZAYDEN_API_KEY: ZAYDEN_TEST_KEY, ZAYDEN_API_URL: stub.url, ASK_REMOTE: 'off', ASK_STARTUP_PROBE: '0', ASK_RETRY_BASE_MS: '1' })
const { toChat, fromChat, zaydenBase } = await import('../server/ai/zayden-model.mjs')
const ask = await import('../server/ask.mjs')
after(() => stub.close())

test('out: one system message, tools, the tool turn and its results, thinking off', () => {
  const o = toChat({
    model: 'zayden', max_tokens: 9, system: [{ type: 'text', text: 'A' }, { type: 'text', text: 'B' }], tool_choice: { type: 'none' },
    tools: [{ name: 't', description: 'd', input_schema: { type: 'object' } }],
    messages: [{ role: 'user', content: 'q' }, { role: 'assistant', content: [{ type: 'tool_use', id: 'c1', name: 't', input: { a: 1 } }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c1', content: '{"x":2}' }] }],
  })
  assert.deepEqual(o.messages, [
    { role: 'system', content: 'A\n\nB' }, { role: 'user', content: 'q' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 't', arguments: '{"a":1}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: '{"x":2}' },
  ])
  assert.deepEqual(o.tools, [{ type: 'function', function: { name: 't', description: 'd', parameters: { type: 'object' } } }])
  assert.equal(o.tool_choice, 'none')
  assert.deepEqual(o.chat_template_kwargs, { enable_thinking: false })
})

test('back: a tool call with broken arguments is an empty input, a cut-off reply is max_tokens, junk is null', () => {
  const tc = (finish_reason, a) => fromChat({ choices: [{ finish_reason, message: { content: null, tool_calls: [{ id: 'c1', function: { name: 't', arguments: a } }] } }] })
  assert.deepEqual(tc('tool_calls', '{"a":').content, [{ type: 'tool_use', id: 'c1', name: 't', input: {} }])
  assert.equal(tc('stop', '{}').stop_reason, 'tool_use')
  assert.equal(tc('length', '{}').stop_reason, 'max_tokens')
  assert.deepEqual(fromChat({ choices: [{ finish_reason: 'stop', message: { content: ' x ' } }], usage: { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 4 } } }).usage, { input_tokens: 6, output_tokens: 2, cache_read_input_tokens: 4 })
  assert.equal(fromChat({ error: {} }), null)
})

test('the budget for today is used up: said once, not tried again', async () => {
  answer = () => ({ status: 503, json: { error: { type: 'server_error', code: 'daily_budget_reached', message: 'The model is paused until 00:00 UTC (daily model budget).' } } })
  calls = 0
  await assert.rejects(ask.callModel({ model: 'zayden', max_tokens: 5, messages: [{ role: 'user', content: 'q' }] }))
  assert.equal(calls, 1)
  assert.equal(ask.askProviderHealth().ok, true)
})

test('the address: a bad one falls back to the public service', () => {
  const was = process.env.ZAYDEN_API_URL
  process.env.ZAYDEN_API_URL = 'not a url'
  assert.equal(zaydenBase(), 'https://api.askzayden.xyz')
  process.env.ZAYDEN_API_URL = was
})
