// A link a member pastes (task proof, listing) must never make the server read its own network.
import assert from 'node:assert/strict'
import http from 'node:http'
import { gzipSync } from 'node:zlib'
import { test } from 'node:test'
import { isPrivate, safeFetch } from '../server/listings.mjs'

test('addresses that are not public, in every spelling', () => {
  for (const a of ['127.0.0.1', '10.1.2.3', '172.17.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '192.0.0.1', '198.18.0.1', '::', '::1', '::ffff:172.17.0.1', '::ffff:ac11:1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '::7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::', 'fd00::2', 'fe80::1', 'febf::1', 'ff02::1', 'not an address', '']) assert.equal(isPrivate(a), true, a)
  for (const a of ['93.184.216.34', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '::ffff:1.1.1.1']) assert.equal(isPrivate(a), false, a)
})

const serve = async (handler) => {
  const s = http.createServer(handler)
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok))
  return { port: s.address().port, close: () => s.close() }
}

test('links to an inside address are refused before anything is sent', async () => {
  let hits = 0
  const s = await serve((_q, r) => (hits++, r.end('inside')))
  for (const u of [`http://127.0.0.1:${s.port}/`, `http://[::ffff:127.0.0.1]:${s.port}/`, `http://[::ffff:172.17.0.1]/`, `http://2130706433:${s.port}/`, `http://0x7f.1:${s.port}/`, 'ftp://example.org/', 'http://user:pw@example.org/', 'http://example.org:8545/']) await assert.rejects(safeFetch(u, { lookup: async () => [{ address: '93.184.216.34', family: 4 }] }), undefined, u)
  assert.equal(hits, 0)
  s.close()
})

test('the connection goes to the address that was checked, never to a second answer of the name', async () => {
  const { publicFetch } = await import('../server/public-fetch.mjs')
  const s = await serve((q, r) => r.end(`host ${q.headers.host}`))
  // the name does not exist: only the address handed over can have been used
  const r = await publicFetch(`http://changes.invalid:${s.port}/x`, { addresses: [{ address: '127.0.0.1', family: 4 }] })
  assert.equal(r.status, 200)
  assert.equal(Buffer.from(await r.arrayBuffer()).toString(), `host changes.invalid:${s.port}`)
  await assert.rejects(publicFetch(`http://changes.invalid:${s.port}/x`, {}), /address/)
  s.close()
})

test('safeFetch without a stand-in uses that connection and hands over the checked addresses', async () => {
  const { liveFetch } = await import('../server/public-fetch.mjs')
  const real = liveFetch.page
  const seen = []
  liveFetch.page = async (u, o) => (seen.push([u, o.addresses]), { status: 200, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(0) })
  try {
    let n = 0
    const lookup = async () => (n++, [{ address: '93.184.216.34', family: 4 }])
    await safeFetch('https://example.org/a', { lookup })
    await safeFetch('https://example.org/b', { lookup, fetchImpl: globalThis.fetch })
    assert.equal(n, 2, 'one name look-up a request')
    assert.deepEqual(seen.map((x) => x[1]), [[{ address: '93.184.216.34', family: 4 }], [{ address: '93.184.216.34', family: 4 }]])
  } finally {
    liveFetch.page = real
  }
})

test('packed pages are read, big ones are cut, slow ones end', async () => {
  const { publicFetch } = await import('../server/public-fetch.mjs')
  const s = await serve((q, r) => {
    if (q.url === '/gz') return r.writeHead(200, { 'content-encoding': 'gzip' }), r.end(gzipSync('<b>RouterHouse</b>'))
    if (q.url === '/big') return r.end(Buffer.alloc(3_000_000, 97))
    if (q.url === '/bomb') return r.writeHead(200, { 'content-encoding': 'gzip' }), r.end(gzipSync(Buffer.alloc(50_000_000)))
    r.writeHead(200); r.write('a') // never ends
  })
  const at = { addresses: [{ address: '127.0.0.1', family: 4 }], max: 100_000 }
  const read = async (p, o) => Buffer.from(await (await publicFetch(`http://a.invalid:${s.port}${p}`, { ...at, ...o })).arrayBuffer())
  assert.equal((await read('/gz')).toString(), '<b>RouterHouse</b>')
  assert.equal((await read('/big')).length, 100_000)
  assert.ok((await read('/bomb')).length <= 100_000)
  await assert.rejects(read('/slow', { signal: AbortSignal.timeout(300) }))
  s.close()
})
