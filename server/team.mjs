// team.gullylabs.xyz: a reverse proxy to the team portal container (gully-team on the gully_default network; code in
// team/). Cloudflare sends every request on the zone to this server, so the portal is reached through here and has no
// host port of its own. The portal does its own sign-in (Oriden), sessions, headers and noindex.
import http from 'node:http'

const UPSTREAM = new URL(process.env.TEAM_UPSTREAM ?? 'http://gully-team:8080')

export const isTeamHost = (host) => String(host ?? '').toLowerCase().split(':')[0] === 'team.gullylabs.xyz'

export function handleTeam(req, res) {
  // The visitor's address comes from Cloudflare's header only; anything the client sent as x-forwarded-* is dropped.
  const headers = { ...req.headers, 'x-forwarded-proto': 'https', 'x-forwarded-host': req.headers.host ?? '', 'x-forwarded-for': String(req.headers['cf-connecting-ip'] ?? req.socket.remoteAddress ?? '') }
  const upstream = http.request({ hostname: UPSTREAM.hostname, port: UPSTREAM.port || 80, path: req.url, method: req.method, headers, timeout: 30_000 }, (up) => {
    res.writeHead(up.statusCode ?? 502, up.headers)
    up.pipe(res)
  })
  upstream.on('timeout', () => upstream.destroy(new Error('timeout')))
  upstream.on('error', () => {
    if (res.headersSent) return res.destroy()
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '30', 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' })
    res.end('The team portal is not answering right now. Try again in a minute.')
  })
  req.pipe(upstream)
}
