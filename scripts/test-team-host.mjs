// team.gullylabs.xyz goes to the team portal container and nowhere else; the portal's files ship in its own image.
//   node --test scripts/test-team-host.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')

test('only the exact host is the team portal', async () => {
  const { isTeamHost } = await import('../server/team.mjs')
  assert.ok(isTeamHost('team.gullylabs.xyz') && isTeamHost('TEAM.gullylabs.xyz:2053'))
  for (const h of ['gullylabs.xyz', 'team.gullylabs.xyz.evil.example', 'xteam.gullylabs.xyz', 'team.example.com', '', undefined]) assert.ok(!isTeamHost(h), String(h))
})

test('the proxy forwards the request, drops a client-sent forwarded address and answers 502 noindex when the portal is down', async () => {
  const seen = []
  const up = http.createServer((req, res) => { seen.push(req.headers); res.writeHead(200, { 'x-robots-tag': 'noindex, nofollow' }); res.end('ok ' + req.url) })
  await new Promise((r) => up.listen(0, '127.0.0.1', r))
  process.env.TEAM_UPSTREAM = `http://127.0.0.1:${up.address().port}`
  const { handleTeam } = await import('../server/team.mjs?proxy')
  const front = http.createServer((req, res) => handleTeam(req, res))
  await new Promise((r) => front.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${front.address().port}`
  const r = await fetch(base + '/tasks?x=1', { headers: { 'x-forwarded-for': '6.6.6.6', 'cf-connecting-ip': '7.7.7.7' } })
  assert.equal(await r.text(), 'ok /tasks?x=1')
  assert.equal(seen[0]['x-forwarded-for'], '7.7.7.7')
  assert.equal(seen[0]['x-forwarded-proto'], 'https')
  await new Promise((r2) => up.close(r2))
  const down = await fetch(base + '/')
  assert.equal(down.status, 502)
  assert.match(down.headers.get('x-robots-tag'), /noindex/)
  await new Promise((r2) => front.close(r2))
})

test('server.mjs routes the host before anything else answers; compose and the image carry the portal', () => {
  const s = read('server/server.mjs')
  assert.ok(s.indexOf('if (isTeamHost(host)) return handleTeam(req, res)') > 0)
  assert.ok(s.indexOf('isTeamHost(host)') < s.indexOf('Security headers for everything this server answers itself'))
  const c = read('compose.yaml')
  assert.match(c, /container_name: gully-team\n/)
  const svc = c.slice(c.indexOf('  team:\n'), c.indexOf('  blog-db:\n'))
  assert.ok(!/\n    ports:/.test(svc), 'the portal publishes no host port')
  assert.ok(!svc.includes('TEAM_DEV_LOGIN'), 'the test sign-in is never configured')
  assert.match(c, /gully-team-data:\/src\/team:ro/)
  const d = read('team/Dockerfile')
  for (const dir of ['team/server', 'team/web', 'team/data', 'public/corp/marks', 'public/corp/fonts', 'public/brand/oriden']) assert.ok(d.includes(`COPY ${dir} ./${dir}`), dir)
  assert.ok(!/COPY team\/scripts/.test(d), 'the sample-data seed is not in the image')
})
