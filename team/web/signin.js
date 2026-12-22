import { signInIcon } from '/vendor/signin-icons/signin-icons.js'

for (const o of document.querySelectorAll('[data-signin-option]')) o.prepend(signInIcon(o.dataset.signinOption, { base: '/vendor/signin-icons/', theme: 'auto' }))
for (const o of document.querySelectorAll('[data-join]')) o.prepend(signInIcon('gullyid', { base: '/vendor/signin-icons/', theme: 'auto' }))
// What is open right now, from the server: a person learns it here, not after making an account.
fetch('/api/open').then((r) => (r.ok ? r.json() : null)).then((j) => {
  if (!j) return
  const gate = document.getElementById('gate')
  gate.textContent = j.open ? '' : 'Ambassador applications are closed right now. Invites still work.'
  gate.hidden = !gate.textContent
  if (j.mail) document.getElementById('answer').textContent = 'By email, and here when you sign in. Approved: the portal opens with three small first tasks.'
}, () => {})
const WHY = {
  no_invite: 'That Oriden account has no invite. Ask for the invite to go to its email address, or become an ambassador instead.',
  not_invited: 'Applications are closed right now, and this Oriden account is not on the team. If you were invited, sign in with the email your invite was sent to.',
  removed: 'This account was removed from the team. Write to team@gullylabs.xyz if that is a mistake.',
  off: 'Sign-in is switched off right now.',
  bad_state: 'That sign-in link was stale. Start again.',
  idp_error: 'Oriden did not complete the sign-in. Try again.',
  oriden_unavailable: 'Oriden is unreachable right now. Try again in a minute.',
}
const e = new URLSearchParams(location.search).get('e')
if (e) {
  const el = document.getElementById('err')
  el.textContent = WHY[e] ?? 'The sign-in did not work. Start again.'
  el.hidden = false
}
const cur = localStorage.getItem('team-theme') || 'dark'
for (const b of document.querySelectorAll('.seg button')) {
  b.setAttribute('aria-pressed', String(b.dataset.t === cur))
  b.onclick = () => {
    localStorage.setItem('team-theme', b.dataset.t)
    const t = b.dataset.t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : b.dataset.t
    document.documentElement.dataset.theme = t
    document.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)))
  }
}
