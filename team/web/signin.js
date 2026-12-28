// The sign-in page: icons, theme, the Oriden tile, why a sign-in did not work, and the board of open jobs kept current.
// The page is drawn by the server (server/join.mjs renderSignin) and reads without this file.
import { signInIcon } from '/vendor/signin-icons/signin-icons.js'
import { $, fmtTime, header, icons } from '/pub.js'
import { lit } from '/kit.js'
import { signinBoardHtml } from '/board.js'

for (const o of document.querySelectorAll('[data-signin-option]')) o.prepend(signInIcon(o.dataset.signinOption, { base: '/vendor/signin-icons/', theme: 'auto' }))
header()

const WHY = {
  no_invite: 'That Oriden account has no invite. Ask for the invite to go to its email address, or press the button again to apply as an ambassador.',
  not_invited: 'Applications are closed right now, and this Oriden account is not on the team. If you were invited, sign in with the email your invite was sent to.',
  removed: 'This account was removed from the team. Write to team@gullylabs.xyz if that is a mistake.',
  off: 'Sign-in is switched off right now.',
  bad_state: 'That sign-in link was stale. Start again.',
  idp_error: 'Oriden did not complete the sign-in. Try again.',
  oriden_unavailable: 'Oriden is unreachable right now. Try again in a minute.',
}
const e = new URLSearchParams(location.search).get('e')
if (e) {
  const el = $('#err')
  el.textContent = WHY[e] ?? 'The sign-in did not work. Start again.'
  el.hidden = false
}

/* the board: the server's own drawing first, then read again every minute while the page is open and seen */
const board = $('[data-board]')
let D = null
try { D = JSON.parse($('#join-data').textContent) } catch { /* drawn as not connected */ }
const readLine = () => { const r = $('[data-read]', board); if (r && D?.at) r.textContent = `Read ${fmtTime(D.at)}` }
readLine()
async function refresh() {
  if (document.hidden) return
  const j = await fetch('/api/public/join').then((r) => (r.ok ? r.json() : null)).catch(() => null)
  // a failed read keeps the last real answer and its time; with no answer at all the board says "Not connected"
  if (!j?.jobs) return
  const was = D
  D = j
  if (!was || JSON.stringify(j.jobs) !== JSON.stringify(was.jobs)) {
    board.innerHTML = signinBoardHtml(j)
    icons(board)
    if (was) {
      lit($('.j-count', board))
      const before = new Map(was.jobs.products.map((p) => [p.id, p.count]))
      for (const p of j.jobs.products) if (p.count !== before.get(p.id)) lit($(`[data-p="${p.id}"] .j-n`, board))
    }
  }
  readLine()
  if (was && j.open !== was.open) location.reload()
}
setInterval(refresh, 60_000)
document.addEventListener('visibilitychange', () => document.hidden || (D && Date.now() - D.at < 60_000) || refresh())
if (!D) refresh()
