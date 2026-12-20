/*! Gully sign-in icon kit 1.0.0 React adapter (gully-ops sites/_shared/signin-icons). Copy byte-identical. */
// <SignInIcon id="google" base="/assets/signin-icons/" theme="auto" />  (link signin-icons.css once)
// An unknown id throws while rendering (tests catch it); there is no letter or box fallback.
import { createElement } from 'react';
import { signInIconSpec } from './signin-icons.js';

const join = (base, f) => (base ? (base.endsWith('/') ? base : base + '/') : '') + f;

export function SignInIcon({ id, base = '', theme = 'auto', className }) {
  const s = signInIconSpec(id);
  const t = theme === 'light' || theme === 'dark' ? theme : 'auto';
  const files = t === 'auto'
    ? (s.light === s.dark ? [[s.light, '']] : [[s.light, 'si-l'], [s.dark, 'si-d']])
    : [[t === 'dark' ? s.dark : s.light, '']];
  const [w, h] = s.size;
  return createElement('span', {
    className: 'si-tile' + (className ? ' ' + className : ''),
    'data-signin-icon': id, 'data-si-kind': s.kind, 'data-si-theme': t, 'aria-hidden': 'true',
  }, files.map(([f, cls]) => createElement('img', {
    key: f, className: 'si-img' + (cls ? ' ' + cls : ''), src: join(base, f), width: w, height: h, alt: '',
    decoding: 'async', draggable: false, 'data-signin-file': f,
  })));
}
export { SIGNIN_ICON_IDS, ICONS, signInIconSpec, signInIconSrc } from './signin-icons.js';
