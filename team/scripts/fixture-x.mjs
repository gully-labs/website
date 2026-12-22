// A stand-in for X, for tests and the gate candidates only (the server loads it only with TEAM_DEV_LOGIN, which
// createApp refuses in production; this folder is not in the production image). It answers the four calls the apply
// flow makes: the token exchange, GET /2/users/me, GET /2/users/:id/tweets and the public oEmbed read.
//
// The "authorization code" names the account: `ok-alice` (400 days old, 1,500 followers), `new-bob` (10 days old),
// `small-carol` (12 followers). Posts are added with post(handle, text).
const EPOCH = 1288834974657n
const DAY = 86_400_000

export function createFakeX({ now = Date.now } = {}) {
  const posts = new Map() // handle -> [{ id, text }]
  const tokens = new Map() // access token -> handle
  const calls = { token: 0, me: 0, timeline: 0, oembed: 0, revoke: 0 }
  let seq = 0
  const idOf = (h) => String(1_000_000 + [...h].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 9_000_000)
  const profile = (kind, h) => ({ id: idOf(h), username: h[0].toUpperCase() + h.slice(1), name: `${h} test`, created_at: new Date(now() - (kind === 'new' ? 10 : 400) * DAY).toISOString(), public_metrics: { followers_count: kind === 'small' ? 12 : 1500 } })
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const kinds = new Map()
  function post(handle, text) {
    const h = handle.toLowerCase()
    const id = String(((BigInt(now()) - EPOCH) << 22n) + BigInt(++seq))
    posts.set(h, [{ id, text }, ...(posts.get(h) ?? [])])
    return { id, url: `https://x.com/${h}/status/${id}` }
  }
  async function fetchImpl(url, init = {}) {
    const u = new URL(String(url))
    if (u.pathname === '/2/oauth2/token') {
      calls.token++
      const b = new URLSearchParams(String(init.body ?? ''))
      const m = /^(ok|new|small)-([a-z0-9_]{1,15})$/.exec(b.get('code') ?? '')
      if (!m || !b.get('code_verifier') || !String(init.headers?.authorization ?? '').startsWith('Basic ')) return json(400, { error: 'invalid_request' })
      const t = `tok-${m[2]}-${++seq}`
      tokens.set(t, m[2])
      kinds.set(m[2], m[1])
      return json(200, { token_type: 'bearer', expires_in: 7200, access_token: t, scope: 'tweet.read users.read' })
    }
    if (u.pathname === '/2/oauth2/revoke') {
      calls.revoke++
      tokens.delete(new URLSearchParams(String(init.body ?? '')).get('token'))
      return json(200, { revoked: true })
    }
    const h = tokens.get(String(init.headers?.authorization ?? '').replace(/^Bearer /, ''))
    if (u.pathname === '/2/users/me') {
      calls.me++
      return h ? json(200, { data: profile(kinds.get(h), h) }) : json(401, { title: 'Unauthorized' })
    }
    if (/^\/2\/users\/\d+\/tweets$/.test(u.pathname)) {
      calls.timeline++
      return h ? json(200, { data: (posts.get(h) ?? []).slice(0, 5) }) : json(401, { title: 'Unauthorized' })
    }
    if (u.hostname === 'publish.twitter.com') {
      calls.oembed++
      const id = /status\/(\d+)/.exec(u.searchParams.get('url') ?? '')?.[1]
      for (const [handle, list] of posts) {
        const p = list.find((x) => x.id === id)
        if (p) return json(200, { author_url: `https://twitter.com/${handle}`, html: `<blockquote><p>${p.text.replace(/</g, '&lt;')}</p></blockquote>` })
      }
      return json(404, {})
    }
    return json(404, {})
  }
  return { fetchImpl, post, calls, tokens }
}
