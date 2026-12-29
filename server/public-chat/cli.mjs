// Inside the container, for gully-ops l3/routerhouse-bot/chat-guard.sh:  node public-chat/cli.mjs ready | take | release | status
// take reads the records of the other bot from stdin; release prints ours on stdout. The token signs the call and is never shown.
import fs from 'node:fs'
import { botSetting } from '../bot-settings.mjs'
import { signGuard } from './own.mjs'

const what = process.argv[2]
if (!['ready', 'take', 'release', 'status'].includes(what)) {
  console.error('ready | take | release | status')
  process.exit(2)
}
const url = `http://127.0.0.1:${process.env.PORT || 8080}/api/telegram/chat-guard`
const raw = JSON.stringify({ do: what, ...(what === 'take' ? { records: JSON.parse(fs.readFileSync(0, 'utf8')) } : {}) })
const ts = String(Date.now())
const r = what === 'status' ? await fetch(url) : await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gully-ts': ts, 'x-gully-sig': signGuard(botSetting('TELEGRAM_BOT_TOKEN'), ts, raw) }, body: raw, signal: AbortSignal.timeout(170_000) })
;(r.ok ? process.stdout : process.stderr).write(`${await r.text()}\n`)
process.exitCode = r.ok ? 0 : 1
