// Reads pages at links other people gave us. The address is looked up and checked once (listings.mjs safeFetch) and the
// connection is made to exactly that address, so a name that answers differently a second later cannot lead inside.
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import zlib from 'node:zlib'

const inside = new net.BlockList()
for (const [a, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) inside.addSubnet(a, bits, 'ipv4')
// v4-mapped addresses (::ffff:a.b.c.d, any spelling) are matched by the IPv4 rules above; of the rest only 2000::/3 is public.
const publicV6 = new net.BlockList()
publicV6.addSubnet('2000::', 3, 'ipv6')
for (const [a, bits] of [['2001:db8::', 32], ['2002::', 16], ['2001::', 32]]) inside.addSubnet(a, bits, 'ipv6') // documentation, 6to4, Teredo
const mapped = new net.BlockList()
mapped.addSubnet('::ffff:0:0', 96, 'ipv6')

/** True for anything that is not a public address, also for text that is no address. */
export function isPrivate(ip) {
  const v = net.isIP(ip)
  if (v === 4) return inside.check(ip, 'ipv4')
  if (v !== 6) return true
  if (inside.check(ip, 'ipv6')) return true
  return !(mapped.check(ip, 'ipv6') || publicV6.check(ip, 'ipv6'))
}

const unpack = { gzip: zlib.gunzip, 'x-gzip': zlib.gunzip, br: zlib.brotliDecompress, deflate: zlib.inflate }

/** GET over a connection to `addresses` only. Follows nothing. At most `max` bytes of the page are kept. */
export function publicFetch(url, { addresses, headers = {}, signal, max = 2_000_000 } = {}) {
  return new Promise((ok, no) => {
    if (!addresses?.length) return no(new Error('no checked address'))
    const u = new URL(url)
    const list = addresses.map((a) => ({ address: a.address, family: net.isIP(a.address) }))
    const req = (u.protocol === 'https:' ? https : http).request(
      u,
      { headers: { ...headers, 'accept-encoding': 'identity' }, signal, agent: false, lookup: (_h, o, cb) => (o?.all ? cb(null, list) : cb(null, list[0].address, list[0].family)) },
      (res) => {
        const parts = []
        let size = 0
        let done = false
        const end = () => {
          if (done) return
          done = true
          const raw = Buffer.concat(parts).subarray(0, max)
          const give = (body) => ok({ status: res.statusCode, headers: new Headers(Object.entries(res.headers).filter(([k]) => k !== 'set-cookie').map(([k, v]) => [k, String(v)])), arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) })
          const un = unpack[String(res.headers['content-encoding'] ?? '').toLowerCase()]
          if (!un) return give(raw)
          un(raw, { maxOutputLength: max }, (e, out) => give(e ? Buffer.alloc(0) : out)) // too big unpacked or broken: no text
        }
        res.on('data', (c) => {
          parts.push(c)
          size += c.length
          if (size >= max) {
            end()
            res.destroy()
          }
        })
        res.on('end', end)
        res.on('error', (e) => done || no(e))
        res.on('close', () => done || no(new Error('the page broke off')))
      },
    )
    req.on('error', no)
    req.end()
  })
}

/** The server's own fetch. `page` is what safeFetch uses for links from people. */
export const liveFetch = Object.assign((...a) => fetch(...a), { page: publicFetch })
