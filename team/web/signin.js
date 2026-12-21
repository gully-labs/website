import { signInIcon } from '/vendor/signin-icons/signin-icons.js'

// the v2 theme toggle (Dark, Light, System; saved as gl-theme) and its icons
window.GL.boot()
for (const o of document.querySelectorAll('[data-signin-option]')) o.prepend(signInIcon(o.dataset.signinOption, { base: '/vendor/signin-icons/', theme: 'auto' }))
const WHY = {
  not_invited: 'This Oriden account is not on the team. Sign in with the email you were invited with, or ask the owner to add you.',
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
