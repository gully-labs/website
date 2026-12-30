// The server starts in the image's own layout: server/*.mjs flat beside dist/, no public/ and no repo around it (2026-12-30: a file
// read from ../public at load worked in the checkout and would have stopped the container at start).
//   node --test scripts/test-image-start.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const version = JSON.parse(fs.readFileSync(path.join(root, 'public/gully-v3/shell.json'), 'utf8')).version
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)) }) })
const get = (port, host, p) => new Promise((ok, no) => {
  http.get({ host: '127.0.0.1', port, path: p, headers: { Host: host, 'X-Forwarded-Proto': 'https' } }, (r) => { let b = ''; r.setEncoding('utf8').on('data', (c) => (b += c)).on('end', () => ok({ status: r.statusCode, body: b })) }).on('error', no)
})

/** The final stage's own COPY lines, from the checkout: node_modules files (fonts, rasteriser) are read on use, not at start. */
function image(dir) {
  const last = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8').split(/^FROM .*$/m).at(-1)
  let n = 0
  for (const line of last.split(/\r?\n/)) {
    const m = line.match(/^COPY\s+(?:--from=\S+\s+)?(.+)$/)
    if (!m) continue
    const parts = m[1].trim().split(/\s+/), to = path.join(dir, parts.pop())
    for (const src of parts) {
      const rel = src.replace(/^\/app\//, '')
      if (rel.startsWith('node_modules/') || rel === 'dist') continue
      n++
      if (rel === 'server/*.mjs') { for (const f of fs.readdirSync(path.join(root, 'server'))) if (f.endsWith('.mjs')) fs.copyFileSync(path.join(root, 'server', f), path.join(dir, f)) }
      else { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.cpSync(path.join(root, rel), to, { recursive: true }) }
    }
  }
  assert.ok(n >= 7, `only ${n} COPY sources read from the Dockerfile`)
}

async function start(withKit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-image-'))
  image(dir)
  fs.mkdirSync(path.join(dir, 'dist/gully-v3'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'dist/index.html'), '<!doctype html><title>x</title>')
  if (withKit) fs.copyFileSync(path.join(root, 'public/gully-v3/shell.json'), path.join(dir, 'dist/gully-v3/shell.json'))
  const port = await freePort()
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, NODE_ENV: 'production', GULLY_STANDBY: '1', PORT: String(port), DIST_DIR: path.join(dir, 'dist'), DATA_DIR: path.join(dir, 'data-rw') }
  fs.mkdirSync(env.DATA_DIR)
  const p = spawn(process.execPath, ['server.mjs'], { cwd: dir, env })
  let log = '', code = null
  p.stdout.on('data', (d) => (log += d)); p.stderr.on('data', (d) => (log += d)); const gone = new Promise((ok) => p.on('exit', (c) => { code = c; ok() }))
  const stop = async () => { p.kill(); await gone; fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) }
  for (let i = 0; i < 150; i++) {
    if (code !== null) break
    const r = await get(port, 'gullylabs.xyz', '/healthz').catch(() => null)
    if (r?.status === 200) return { port, stop }
    await new Promise((r) => setTimeout(r, 200))
  }
  await stop()
  assert.fail(`the server did not start in the image layout (exit ${code}):\n${log.slice(-1500)}`)
}

test('starts in the image layout and the UI kit guide names the kit it hands out', async () => {
  const s = await start(true)
  try {
    const r = await get(s.port, 'docs.gullylabs.xyz', '/ui-kit')
    assert.equal(r.status, 200)
    assert.ok(r.body.includes(`Version ${version}<`), 'the version from dist/gully-v3/shell.json')
  } finally { await s.stop() }
})

test('without the kit file it still starts, and the guide leaves the version out', async () => {
  const s = await start(false)
  try {
    const r = await get(s.port, 'docs.gullylabs.xyz', '/ui-kit')
    assert.equal(r.status, 200)
    assert.doesNotMatch(r.body, /Version\s*(?:undefined|null)?</)
  } finally { await s.stop() }
})
