// The browser side of golink.mjs: /go/<token> (the page the bot's button opens), /go (back from the sign-in) and their
// small API. The page asks, a person presses; nothing is linked by opening a link. Which account it is comes from the
// portal's own cookies (Oriden sign-in, app.mjs), never from the page.
import * as apply from './apply.mjs'
import * as go from './golink.mjs'
import { audit } from './core.mjs'
import { one } from './db.mjs'

export const GO_COOKIE = '__Host-team_go'
const PAGE = /^\/go(?:\/[A-Za-z0-9_-]{43})?\/?$/
const API = /^\/api\/go(?:\/([A-Za-z0-9_-]{43}|confirm))?$/

/** `ck(name, value, maxAge)` writes a cookie, `read(req)` reads the pass: both know the test sign-in's plain names. */
export function createGo({ db, base, json, page, limited, readBody, ck, read, notices }) {
  const pass = (req, t) => go.byPass(db, t, read(req))
  /** Who is signed in here, in this browser. An approved applicant is a member by now. */
  const account = (sess, app) => {
    if (sess) return { kind: 'member', id: sess.member.id, name: sess.member.name || null, email: sess.member.email }
    const m = app?.status === 'approved' && app.member_id ? one(db, "select * from members where id = ? and status = 'active'", app.member_id) : null
    if (m) return { kind: 'member', id: m.id, name: m.name || null, email: m.email }
    return app ? { kind: 'applicant', id: app.id, name: app.name || null, email: app.email || null } : null
  }
  /** Where "Continue" leads. The sign-in is skipped when this browser is signed in already; the page still asks. */
  const nextOf = (t, g, who) => {
    if (g.step === 'wallet') return apply.signLink(db, t, one(db, 'select * from applications where id = ?', g.application_id), base).url
    if (g.step === 'x' && who?.kind === 'applicant' && who.id === g.application_id) return '/apply/x/start'
    if (who && g.step !== 'x') return '/go'
    return `/auth/start?next=/go${g.step === 'team' ? '&as=team' : ''}`
  }

  return {
    pass,
    /** Answers the request when it is one of ours. `sess`: member session or null; `app`: the applicant's own row or null. */
    async handle(req, res, p, t, { sess, app }) {
      const isGet = req.method === 'GET' || req.method === 'HEAD'
      if (PAGE.test(p)) {
        if (!isGet) return json(res, 405, { code: 'method', message: 'Not allowed.' }), true
        return page(res), true
      }
      const m = API.exec(p)
      if (!m) return false
      if (limited(req, 60, 'go')) return json(res, 429, { code: 'slow_down', message: 'Too many requests. Wait a minute.' }), true
      const who = account(sess, app)
      const dead = () => json(res, 410, { code: 'link_dead', message: 'This link was used or is older than 15 minutes. Open a new one from the bot.', bot: go.botLink('portal') })
      if (isGet) {
        if (m[1] && m[1] !== 'confirm') {
          const g = go.peek(db, t, m[1])
          return g ? json(res, 200, { step: g.step, telegram: go.who(g), signedIn: !!who }) : dead(), true
        }
        const g = pass(req, t)
        const notice = app ? notices.get(app.id) ?? null : null
        if (notice) notices.delete(app.id)
        if (!g) return dead(), true
        const linked = who?.kind === 'member' ? one(db, 'select tg_user_id, tg_username from members where id = ?', who.id) : null
        return json(res, 200, {
          step: g.step,
          link: go.nameOf(g),
          telegram: go.who(g),
          account: who && { kind: who.kind, name: who.name, email: who.email },
          mismatch: g.step === 'x' && !!who && !(who.kind === 'applicant' && who.id === g.application_id),
          already: !!linked?.tg_user_id && String(linked.tg_user_id) === g.tg_user_id,
          replaces: linked?.tg_user_id && String(linked.tg_user_id) !== g.tg_user_id ? linked.tg_username || 'another Telegram account' : null,
          notice: notice?.message ?? null,
        }), true
      }
      // A header no other site can send without our leave (no CORS here) keeps a foreign page from pressing for somebody.
      if (req.method !== 'POST' || req.headers['x-go'] !== '1') return json(res, 403, { code: 'csrf', message: 'Reload this page and try again.' }), true
      const body = await readBody(req, 1000)
      if (m[1] === 'confirm') {
        const g = pass(req, t)
        if (!g) return dead(), true
        if (!who || g.step === 'x' || g.step === 'wallet') return json(res, 409, { code: 'not_signed_in', message: 'Sign in with Oriden first.' }), true
        // Two tabs: the later link holds the pass. A yes counts only for the names that page showed.
        if (body?.link !== go.nameOf(g)) {
          audit(db, t, who.kind === 'member' ? who.id : null, 'tg.link_failed', null, { why: 'other_page', step: g.step })
          return json(res, 409, { code: 'link_changed', message: 'You opened another link in the meantime. Look at the names again.' }), true
        }
        return json(res, 200, { url: go.confirm(db, t, g, `${who.kind === 'member' ? 'member' : 'application'}:${who.id}`) }), true
      }
      if (!m[1]) return json(res, 404, { code: 'not_found', message: 'Not found.' }), true
      const g = go.peek(db, t, m[1])
      if (!g) return dead(), true
      const next = nextOf(t, g, who) // may refuse (a sent application takes no wallet): then the link stays unused
      const o = go.open(db, t, m[1])
      if (!o) return dead(), true
      res.setHeader('Set-Cookie', ck(GO_COOKIE, o.pass, go.PASS_MS / 1000))
      return json(res, 200, { next }), true
    },
  }
}
