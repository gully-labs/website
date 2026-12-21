// Task checks (owner 2026-12-21: "all task needs to be verifiable, including posting on X"). A task is done only when a
// check proves it; what cannot be checked is labelled "reviewed by hand" and is never paid without a person's yes.
//
//   x         x.com / twitter.com post, read through X's public oEmbed endpoint (publish.twitter.com/oembed, no key).
//             The author must be the member's own linked X handle, the text must carry the task's required link or
//             handle, and the post must be newer than the task. Points wait 7 days; then the post is read again and
//             only a post that is still up is approved and paid.
//   telegram  a public channel post (t.me/<channel>/<id>), read through Telegram's public embed page: the text must name
//             the product or carry the required text, and the post must be newer than the task.
//   web       a forum or article page: it must name the product and link the product's domain (or carry the required
//             text). A site that refuses scripts (403/429) goes to a reviewer.
//   chain     Gully Core launches and pools, RouterHouse swaps, kre8 launches: the transaction is read on chain
//             (onchain.mjs); a lead approves only what the chain check proved.
//   hand      Discord, private groups and work with nothing public to read: "needs a reviewer", one-click approve.
//
// Anti-cheat: one X handle per member (unique), a post id counts once ever (used_posts), a task whose verified post was
// deleted is closed for good (a deleted-then-reposted post is never counted twice), and members are rate limited.
import { all, one, run, tx } from './db.mjs'
import { checkPage, safeFetch } from './listings.mjs'
import { productById } from './products.mjs'
import { checkChain, isChainTemplate } from './onchain.mjs'

const DAY = 86_400_000
export const RECHECK_MS = 7 * DAY
export const LIMITS = Object.freeze({ submitsPerHour: 20, xPerDay: 15 })
const TWITTER_EPOCH = 1288834974657n
const lc = (s) => String(s ?? '').trim().toLowerCase()

/** What kind of check a task gets, from its type and the proof link. */
export function kindFor(template, url) {
  if (isChainTemplate(template)) return 'chain'
  let host = ''
  try {
    host = new URL(url).hostname.replace(/^www\.|^mobile\./, '').toLowerCase()
  } catch {
    return 'hand'
  }
  if (template === 'listing' || template === 'submission') return 'listing'
  if (template !== 'social_share' && template !== 'forum_post') return 'hand'
  if (host === 'x.com' || host === 'twitter.com') return 'x'
  if (host === 't.me' || host === 'telegram.me') return 'telegram'
  if (host === 'discord.com' || host === 'discord.gg' || host.endsWith('.discord.com')) return 'hand'
  return 'web'
}

/** The post id of an X link, or null. Handles x.com/<user>/status/<id>, twitter.com/i/web/status/<id> and ?s= tails. */
export function xPostId(url) {
  const m = /\/status(?:es)?\/(\d{6,25})/.exec(String(url ?? ''))
  return m ? m[1] : null
}
/** When an X post was made, read from its id (X ids carry their own time). */
export const xPostTime = (id) => Number((BigInt(id) >> 22n) + TWITTER_EPOCH)

/** A handle as people type it: "@Name", "x.com/Name", "https://twitter.com/Name" -> "name". Null if it is not one. */
export function normHandle(v) {
  let s = String(v ?? '').trim()
  s = s.replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, '').replace(/^(x|twitter)\.com\//i, '').replace(/^@/, '').split(/[/?#]/)[0]
  return /^[A-Za-z0-9_]{1,15}$/.test(s) ? s.toLowerCase() : null
}

const decode = (s) => String(s).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&mdash;/g, '—')
const visible = (html) => decode(String(html).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
const bare = (u) => lc(u).replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '')

/**
 * Does the post carry what the task asks for? `need` is a link (example.com/path), a handle (@name) or plain words.
 * X shortens links (t.co) and shows them as "example.com/pa…", so a link matches when its visible form is in the text,
 * or a shown link is a prefix of it that reaches past the host.
 */
export function carries(html, need) {
  const want = String(need ?? '').trim()
  if (!want) return true
  const text = lc(visible(html))
  if (want.startsWith('@')) return new RegExp(`(^|[^a-z0-9_])${lc(want).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9_])`).test(text)
  const looksLink = /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(want)
  if (!looksLink) return text.includes(lc(want))
  const b = bare(want)
  if (text.includes(b)) return true
  const host = b.split('/')[0]
  const shown = [...String(html).matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => bare(visible(m[1]).replace(/…$|\.\.\.$/, '')))
  const hrefs = [...String(html).matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((m) => bare(decode(m[1])))
  return [...shown, ...hrefs].some((s) => s && s.length > host.length && (s === b || b.startsWith(s) || s.startsWith(b)))
}

/** Reads one X post through oEmbed. -> { up: bool, author, html, status, why } */
export async function readX(url, { fetchImpl = fetch } = {}) {
  const id = xPostId(url)
  if (!id) return { up: false, status: 0, why: 'That is not a link to an X post (it needs /status/ and a number).' }
  const q = `https://publish.twitter.com/oembed?omit_script=1&dnt=1&url=${encodeURIComponent(`https://twitter.com/i/status/${id}`)}`
  let r
  try {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 10_000)
    try {
      r = await fetchImpl(q, { signal: ctl.signal, headers: { accept: 'application/json', 'user-agent': 'GullyLabsTeamCheck/1.0 (+https://team.gullylabs.xyz)' } })
    } finally {
      clearTimeout(timer)
    }
  } catch (e) {
    return { up: null, status: 0, why: `X did not answer (${e.name === 'AbortError' ? 'timeout' : 'network'}).` }
  }
  if (r.status === 404 || r.status === 403) return { up: false, status: r.status, why: 'X says this post does not exist or is not public.' }
  if (!r.ok) return { up: null, status: r.status, why: `X answered ${r.status}. It is read again later.` }
  let j
  try {
    j = await r.json()
  } catch {
    return { up: null, status: r.status, why: 'X sent something that is not a post.' }
  }
  const author = normHandle(j.author_url)
  return { up: true, status: 200, id, author, html: String(j.html ?? ''), at: xPostTime(id) }
}

/** Reads a public Telegram channel post through its embed page. -> { up, channel, html, at, why } */
export async function readTelegram(url, { fetchImpl = fetch, lookup } = {}) {
  const m = /^https?:\/\/(?:t|telegram)\.me\/(?:s\/)?([A-Za-z0-9_]{4,64})\/(\d{1,12})/i.exec(String(url ?? ''))
  if (!m) return { up: false, why: 'Send the public link of the message (t.me/<channel>/<number>). Private chats need a reviewer.', private: true }
  let r
  try {
    r = await safeFetch(`https://t.me/${m[1]}/${m[2]}?embed=1&mode=tme`, { fetchImpl, lookup, max: 600_000 })
  } catch (e) {
    return { up: null, why: `Telegram did not answer (${e.message}).` }
  }
  if (r.status !== 200) return { up: null, why: `Telegram answered ${r.status}.` }
  const html = r.body.toString('utf8')
  if (!/tgme_widget_message_text|tgme_widget_message_photo|tgme_widget_message_video/.test(html)) return { up: false, why: 'Telegram shows no public message at that link.' }
  const at = Date.parse(/<time[^>]+datetime="([^"]+)"/.exec(html)?.[1] ?? '')
  return { up: true, channel: m[1].toLowerCase(), html: /<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? html, at: Number.isFinite(at) ? at : null }
}

/**
 * The check itself, for one task row and its proof link. Pure apart from the reads. ->
 *   { state: 'holding'|'verified'|'failed'|'error'|'needs_review'|'gone', note, postId?, postAt?, recheckAt? }
 */
export async function checkTask(t, member, { fetchImpl, lookup, env, now = Date.now() } = {}) {
  const kind = kindFor(t.template, t.proof_url)
  if (kind === 'chain') {
    const c = await checkChain(t, member, t.proof_url, { fetchImpl, env, now })
    return { kind, state: c.state, note: c.note, chain: c, postId: c.state === 'verified' ? `tx:${c.chainId}:${c.txHash}` : null, postAt: c.blockAt ?? null }
  }
  const p = productById(t.product)
  if (kind === 'hand') return { kind, state: 'needs_review', note: /discord/i.test(t.proof_url ?? '') ? 'Discord has no public link to read. A reviewer checks it.' : 'Nothing public to read for this kind of task. A reviewer checks it.' }
  if (kind === 'x') {
    if (!member.x_handle) return { kind, state: 'failed', note: 'Link your X handle on Me first. Only posts from your own handle count.' }
    const x = await readX(t.proof_url, { fetchImpl })
    if (x.up === null) return { kind, state: 'error', note: x.why }
    if (!x.up) return { kind, state: 'failed', note: x.why }
    if (x.author !== lc(member.x_handle)) return { kind, state: 'failed', note: `The post is by @${x.author ?? '?'}, not your linked handle @${member.x_handle}.`, postId: x.id }
    if (x.at < t.created_at) return { kind, state: 'failed', note: 'The post is older than the task. Make a new post for this task.', postId: x.id }
    const need = t.require_text || defaultNeed(p)
    if (!carries(x.html, need)) return { kind, state: 'failed', note: `The post does not carry ${need}.`, postId: x.id }
    return { kind, state: 'holding', note: `Posted by @${x.author} and carries ${need}. Read again in 7 days; points are paid if it is still up.`, postId: x.id, postAt: x.at, recheckAt: now + RECHECK_MS }
  }
  if (kind === 'telegram') {
    const g = await readTelegram(t.proof_url, { fetchImpl, lookup })
    if (g.private) return { kind, state: 'needs_review', note: g.why }
    if (g.up === null) return { kind, state: 'error', note: g.why }
    if (!g.up) return { kind, state: 'failed', note: g.why }
    if (g.at && g.at < t.created_at) return { kind, state: 'failed', note: 'The message is older than the task.' }
    const need = t.require_text || p?.name
    if (need && !carries(g.html, need) && !(p && carries(g.html, p.name))) return { kind, state: 'failed', note: `The message does not carry ${need}.` }
    return { kind, state: 'verified', note: `Public message in t.me/${g.channel} names ${p?.name ?? 'the product'}.`, postId: `tg:${g.channel}/${/\/(\d+)(?:$|\?)/.exec(t.proof_url)?.[1] ?? ''}`, postAt: g.at }
  }
  // web: a forum post or article
  if (!p) return { kind, state: 'needs_review', note: 'Unknown product. A reviewer checks it.' }
  const c = await checkPage(t.proof_url, p, { fetchImpl, lookup })
  if (c.state === 'error') return { kind, state: 'needs_review', note: c.note }
  if (c.state !== 'live') return { kind, state: 'failed', note: c.note }
  if (t.require_text) {
    try {
      const r = await safeFetch(t.proof_url, { fetchImpl, lookup })
      if (!carries(r.body.toString('utf8'), t.require_text)) return { kind, state: 'failed', note: `The page does not carry ${t.require_text}.` }
    } catch {
      return { kind, state: 'error', note: 'Could not read the page again.' }
    }
  }
  return { kind, state: 'verified', note: c.note, postId: `web:${t.proof_url.replace(/[#?].*$/, '').toLowerCase()}` }
}
/** What a post must carry when the task names nothing: the product's own site. */
const defaultNeed = (p) => (p?.url ? new URL(p.url).hostname.replace(/^www\./, '') : '')

/**
 * Runs the check for one submitted task and writes the outcome. award(db, now, memberId, kind, ref) pays points;
 * audit(db, now, actorId, action, target, detail) logs. Returns the outcome.
 */
export async function verifySubmitted(db, now, taskId, { award, audit, fetchImpl, lookup, env } = {}) {
  const t = one(db, 'select * from tasks where id = ?', Number(taskId))
  if (!t || t.status !== 'submitted' || !t.proof_url) return null
  if (kindFor(t.template, t.proof_url) === 'listing') return null // the listing check owns these
  const m = one(db, 'select * from members where id = ?', t.assignee_id)
  if (!m) return null
  const out = await checkTask(t, m, { fetchImpl, lookup, env, now })
  return tx(db, () => {
    const fresh = one(db, 'select * from tasks where id = ?', t.id)
    if (fresh.status !== 'submitted' || fresh.proof_url !== t.proof_url) return null
    if (out.postId) {
      // counted once: a used_posts row, or another task already holding this post (rows made before used_posts)
      const used = one(db, 'select * from used_posts where post_id = ?', out.postId) ?? one(db, 'select id as task_id from tasks where post_id = ? and id != ?', out.postId, t.id)
      if (used && used.task_id !== t.id) {
        out.state = 'failed'
        out.note = out.kind === 'chain' ? 'This transaction was already sent in for another task. One transaction counts once.' : 'This post was already sent in for another task. One post counts once.'
        if (out.chain) out.chain = { ...out.chain, result: 'used' }
        out.postId = null
      }
    }
    if (out.postId && (out.state === 'holding' || out.state === 'verified')) run(db, 'insert or ignore into used_posts (post_id, member_id, task_id, at, state) values (?,?,?,?,?)', out.postId, t.assignee_id, t.id, now, out.state)
    run(db, 'update tasks set verify_kind = ?, verify_state = ?, verify_note = ?, verify_at = ?, recheck_at = ?, post_id = coalesce(?, post_id), post_at = coalesce(?, post_at) where id = ?', out.kind, out.state, out.note, now, out.recheckAt ?? null, out.state === 'holding' || out.state === 'verified' ? out.postId ?? null : null, out.postAt ?? null, t.id)
    if (out.kind === 'chain') {
      const c = out.chain ?? {}
      run(db, 'update tasks set chain_id = coalesce(?, chain_id), tx_hash = coalesce(?, tx_hash), chain_result = ?, explorer_url = ?, token = coalesce(?, token), verified_at = ? where id = ?', c.chainId ?? null, c.txHash ?? null, c.result ?? null, c.explorer ?? null, c.token ?? null, out.state === 'verified' ? now : null, t.id)
    }
    // An on-chain task waits for a lead's one-click approve once the chain proved it (the lead sees the explorer link).
    if (out.state === 'verified' && out.kind !== 'chain') approveVerified(db, now, t, { award, audit })
    else if (out.state === 'failed') {
      // sent back with the check's own reason: the member fixes it and sends again
      run(db, "update tasks set status = 'rejected', decided_by = null, decided_at = ?, reject_reason = ? where id = ?", now, out.note, t.id)
      if (t.text_id) run(db, 'delete from text_uses where task_id = ?', t.id)
      audit?.(db, now, null, 'task.reject', t.id, { by: `${out.kind} check`, reason: out.note.slice(0, 200) })
    } else audit?.(db, now, null, `verify.${out.state}`, t.id, { kind: out.kind })
    return out
  })
}
function approveVerified(db, now, t, { award, audit }) {
  run(db, "update tasks set status = 'approved', decided_by = null, decided_at = ?, verified_at = ?, reject_reason = null where id = ?", now, now, t.id)
  const kind = t.template === 'forum_post' || t.template === 'social_share' ? 'post' : null
  if (kind && t.assignee_id) award?.(db, now, t.assignee_id, kind, `task:${t.id}`)
  audit?.(db, now, null, 'task.approve', t.id, { by: 'automatic check' })
}

/**
 * The 7-day read of held X posts (and a retry of checks X or a site could not answer). A post still up is approved and
 * paid; a post that is gone closes the task for good.
 */
export async function runDueChecks(db, now, { award, audit, fetchImpl, lookup, env, limit = 30 } = {}) {
  const out = []
  const held = all(db, "select * from tasks where status = 'submitted' and verify_state = 'holding' and recheck_at <= ? order by recheck_at limit ?", now, limit)
  for (const t of held) {
    const x = await readX(t.proof_url, { fetchImpl })
    if (x.up === null) {
      out.push({ id: t.id, state: 'error' })
      continue
    }
    tx(db, () => {
      if (x.up && x.author === lc(one(db, 'select x_handle from members where id = ?', t.assignee_id)?.x_handle)) {
        run(db, "update tasks set verify_state = 'verified', verify_note = ?, verify_at = ? where id = ?", 'Still up after 7 days.', now, t.id)
        run(db, "update used_posts set state = 'verified' where post_id = ?", t.post_id)
        approveVerified(db, now, t, { award, audit })
        out.push({ id: t.id, state: 'verified' })
      } else {
        run(db, "update tasks set status = 'rejected', verify_state = 'gone', verify_note = ?, verify_at = ?, decided_at = ?, reject_reason = ? where id = ?", 'The post was deleted before the 7-day check. This task is closed; a new post does not count for it.', now, now, 'The post was deleted before the 7-day check.', t.id)
        run(db, "update used_posts set state = 'gone' where post_id = ?", t.post_id)
        audit?.(db, now, null, 'verify.gone', t.id, { post: t.post_id })
        out.push({ id: t.id, state: 'gone' })
      }
    })
  }
  // checks that could not read their source: tried again for a day, then a reviewer takes them
  const retry = all(db, "select id, verify_at, submitted_at from tasks where status = 'submitted' and verify_state = 'error' and verify_at < ? limit ?", now - 30 * 60_000, limit)
  for (const r of retry) {
    if (now - r.submitted_at > DAY) {
      run(db, "update tasks set verify_state = 'needs_review', verify_note = coalesce(verify_note, '') || ' Tried for a day; a reviewer checks it.' where id = ?", r.id)
      continue
    }
    out.push({ id: r.id, ...(await verifySubmitted(db, now, r.id, { award, audit, fetchImpl, lookup, env })) })
  }
  return out
}

/** Rate limits for proof sending. Throws a plain sentence when over. */
export function rateCheck(db, now, memberId, url, fail) {
  const hour = Number(one(db, "select count(*) n from audit where actor_id = ? and action = 'task.submit' and ts > ?", memberId, now - 3_600_000).n)
  if (hour >= LIMITS.submitsPerHour) fail(429, 'slow_down', `That is ${LIMITS.submitsPerHour} proofs in an hour. Try again later.`)
  if (kindFor('social_share', url) === 'x') {
    const day = Number(one(db, "select count(*) n from tasks where assignee_id = ? and verify_kind = 'x' and verify_at > ?", memberId, now - DAY).n)
    if (day >= LIMITS.xPerDay) fail(429, 'slow_down', `${LIMITS.xPerDay} X posts a day count at most. Send the rest tomorrow.`)
  }
}
