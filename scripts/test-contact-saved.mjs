// The contact form never says "received" for a message that is neither on disk nor in the admin chat (server.mjs handleContact).
// The real server in this process with a temporary DATA_DIR; Telegram is a mock.
import { tempDir } from './_temp-dir.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { guardTestRun } from './test-helpers.mjs'

const PORT = Number(process.env.TEST_PORT) || 8819
await guardTestRun(PORT)
const tmp = tempDir('gully-contact-')
Object.assign(process.env, { PORT: String(PORT), DATA_DIR: tmp, TRACKER_DATA: path.join(tmp, 't.json'), DIST_DIR: path.join(tmp, 'none'), TRACKER_LOOP: 'off', TRACKER_SKIP_APIS: '1', DEEPCORE_LOOP: 'off', ASK_REMOTE: 'off', ASK_STARTUP_PROBE: '0', ASK_EMBED_URL: 'http://127.0.0.1:9' })
for (const k of ['TELEGRAM_BOT_TOKEN', 'ANTHROPIC_API_KEY', 'VOYAGE_API_KEY']) delete process.env[k]
await import('../server/server.mjs')
const { setIntakeNotifyForTest } = await import('../server/intake-notify.mjs')
let chat = true
setIntakeNotifyForTest({ retryMs: 0, send: { admin: async () => ({ ok: chat, error: 'down' }), chat: async () => ({ ok: false }) } })
await new Promise((r) => setTimeout(r, 300))
const write = () => fetch(`http://localhost:${PORT}/api/contact`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'a@example.com', types: ['Other'], message: 'hello' }) })
const FILE = path.join(tmp, 'enquiries.json')

test('saved on disk: received, also while the chat is down', async () => {
  chat = false
  const r = await write()
  assert.equal(r.status, 200)
  assert.equal(JSON.parse(fs.readFileSync(FILE, 'utf8')).length, 1)
})
test('not on disk: received only when the admin chat has it, else the person is told where to write', async () => {
  fs.rmSync(FILE)
  fs.mkdirSync(FILE) // a folder in its place: every write fails
  chat = true
  assert.equal((await write()).status, 200)
  chat = false
  const r = await write(), d = await r.json()
  assert.equal(r.status, 503)
  assert.equal(d.ok, false)
  assert.match(d.error, /team@gullylabs\.xyz/)
})
test('the unused serverless copy never claims a message was received', () => {
  assert.doesNotMatch(fs.readFileSync(new URL('../api/contact.ts', import.meta.url), 'utf8'), /ok: true/)
})
test('the admin header takes the theme colour (it was fixed dark: unreadable in light)', () => {
  const head = /<header className="sticky[^"]+"/.exec(fs.readFileSync(new URL('../src/pages/admin/AdminPage.tsx', import.meta.url), 'utf8'))?.[0]
  assert.match(head, /bg-bg\/90/)
  assert.doesNotMatch(head, /rgba\(/)
})
