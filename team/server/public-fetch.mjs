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

const PACKED = new Map([['gzip', zlib.createGunzip], ['x-gzip', zlib.createGunzip], ['br', zlib.createBrotliDecompress]])
/** The unpacker for a page, or null. Some sites send deflate without its header, told apart by the first byte. */
const unpacker = (enc, first) => (enc === 'deflate' ? ((first & 0x0f) === 8 ? zlib.createInflate() : zlib.createInflateRaw()) : PACKED.get(enc)?.() ?? null)

/** GET over a connection to `addresses` only. Follows nothing. Of the page the first `max` bytes are kept, unpacked. Always ends. */
export function publicFetch(url, { addresses, headers = {}, signal, max = 2_000_000 } = {}) {
  return new Promise((ok, fail) => {
    if (!addresses?.length) return fail(new Error('no checked address'))
    let req
    const no = (e) => {
      fail(e)
      req?.destroy()
    }
    if (signal?.aborted) return no(signal.reason)
    signal?.addEventListener('abort', () => no(signal.reason), { once: true })
    const list = addresses.map((a) => ({ address: a.address, family: net.isIP(a.address) }))
    const u = new URL(url)
    req = (u.protocol === 'https:' ? https : http).request(u, { headers: { ...headers, 'accept-encoding': 'identity' }, agent: false, lookup: (_h, o, cb) => (o?.all ? cb(null, list) : cb(null, list[0].address, list[0].family)) })
    req.on('response', (res) => {
      const enc = String(res.headers['content-encoding'] ?? '').trim().toLowerCase()
      const parts = []
      let size = 0
      let un = null
      let started = false
      const give = () => {
        const b = Buffer.concat(parts).subarray(0, max)
        const h = new Headers()
        for (const [k, v] of Object.entries(res.headers)) if (k !== 'set-cookie') h.set(k, String(v))
        ok({ status: res.statusCode, headers: h, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) })
        req.destroy()
        un?.destroy()
      }
      const end = () => {
        try {
          give()
        } catch (e) {
          no(e)
        }
      }
      const keep = (c) => {
        if (size >= max) return
        parts.push(c)
        size += c.length
        if (size >= max) end()
      }
      res.on('data', (c) => {
        if (!started) {
          started = true
          un = unpacker(enc, c[0])
          un?.on('data', keep).on('end', end).on('error', no)
        }
        if (!un) keep(c)
        else if (!un.destroyed && !un.write(c)) {
          res.pause()
          un.once('drain', () => res.resume())
        }
      })
      res.on('end', () => (un ? un.end() : end()))
      res.on('error', no)
    })
    req.on('upgrade', (_res, socket) => {
      socket.destroy()
      no(new Error('not a page'))
    })
    req.on('error', no)
    // the connection is gone: by now the page is read, or it never will be (an unpacker may still be finishing)
    req.on('close', () => setTimeout(no, 1000, new Error('the page broke off')).unref())
    req.end()
  })
}

/** The server's own fetch. `page` is what safeFetch uses for links from people. */
export const liveFetch = Object.assign((...a) => fetch(...a), { page: publicFetch })
