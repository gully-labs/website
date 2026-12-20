/*! Gully sign-in icon kit 1.3.0 (gully-ops sites/_shared/signin-icons). Copy every kit file byte-identical. */
// One icon per sign-in option, on every Gully product (owner 2026-11-28: "pixel perfect icons and logos for all sign ins,
// never any demo logos or icons"). Official provider files only (SOURCES.md), served from the product's own copy of this
// folder (`base`). An unknown id THROWS: there is no letter or box fallback, ever.
//
//   import { signInIcon, signInIconHTML, SIGNIN_ICON_IDS } from './signin-icons.js'
//   el.append(signInIcon('google', { base: '/assets/signin-icons/', theme: 'auto' }))      // DOM, no innerHTML (Trusted Types safe)
//   html += signInIconHTML('passkey', { base: '/assets/signin-icons/', theme: 'dark' })    // server-rendered pages
// theme: 'light' | 'dark' | 'auto' (auto = both files, signin-icons.css shows the one for the page theme:
// [data-theme=dark], .dark, or prefers-color-scheme when the page sets neither).
// The tile is 40x40 CSS px; mark images sit in a whole-pixel box (`size`). Link signin-icons.css once per page.

export const SIGNIN_ICONS_VERSION = '1.3.0';
export const TILE = 40;
export const ICONS = {
  google: { label: 'Google', kind: 'button', light: 'google-light.png', dark: 'google-dark.png', size: [40, 40] },
  apple: { label: 'Apple', kind: 'button', light: 'apple-black.png', dark: 'apple-white.png', size: [40, 40] },
  x: { label: 'X', kind: 'mark', light: 'x-black.png', dark: 'x-white.png', size: [20, 20] },
  facebook: { label: 'Facebook', kind: 'mark', light: 'facebook.png', dark: 'facebook.png', size: [24, 24] },
  telegram: { label: 'Telegram', kind: 'mark', light: 'telegram.svg', dark: 'telegram.svg', size: [24, 24] },
  discord: { label: 'Discord', kind: 'mark', light: 'discord.svg', dark: 'discord.svg', size: [24, 24] },
  solana: { label: 'Solana', kind: 'mark', light: 'solana.svg', dark: 'solana.svg', size: [24, 24] },
  gullyid: { label: 'Oriden', kind: 'mark', light: 'oriden-on-light.svg', dark: 'oriden-on-dark.svg', size: [24, 24] },
  passkey: { label: 'Passkey', kind: 'mark', light: 'passkey-light.svg', dark: 'passkey-dark.svg', size: [24, 24] },
  email: { label: 'Email', kind: 'mark', light: 'email-light.svg', dark: 'email-dark.svg', size: [24, 24] },
  wallet: { label: 'Wallet', kind: 'mark', light: 'wallet-light.svg', dark: 'wallet-dark.svg', size: [24, 24] },
  farcaster: { label: 'Farcaster', kind: 'mark', light: 'farcaster.png', dark: 'farcaster.png', size: [24, 24] },
  instagram: { label: 'Instagram', kind: 'mark', light: 'instagram-black.svg', dark: 'instagram-white.svg', size: [24, 24] },
  youtube: { label: 'YouTube', kind: 'mark', light: 'youtube.png', dark: 'youtube.png', size: [24, 24] },
  tiktok: { label: 'TikTok', kind: 'mark', light: 'tiktok.png', dark: 'tiktok.png', size: [24, 24] },
  github: { label: 'GitHub', kind: 'mark', light: 'github-black.svg', dark: 'github-white.svg', size: [24, 24] },
};
export const SIGNIN_ICON_IDS = Object.freeze(Object.keys(ICONS));
/** every image file of the kit (what a product must serve from `base`) */
export const SIGNIN_ICON_FILES = Object.freeze([...new Set(Object.values(ICONS).flatMap((i) => [i.light, i.dark]))].sort());

/** the icon's entry, or throws (never a fallback) */
export function signInIconSpec(id) {
  const spec = Object.prototype.hasOwnProperty.call(ICONS, id) ? ICONS[id] : null;
  if (!spec) throw new Error(`signin-icons: no kit icon "${id}" (known: ${SIGNIN_ICON_IDS.join(', ')}). Add the official file to the kit; never draw letters.`);
  return spec;
}

const join = (base, f) => (base ? (base.endsWith('/') ? base : base + '/') : '') + f;
/** URL of one kit file for a theme ('light' | 'dark') */
export function signInIconSrc(id, theme, base = '') {
  const s = signInIconSpec(id);
  return join(base, theme === 'dark' ? s.dark : s.light);
}

function plan(id, opts) {
  const o = opts || {};
  const s = signInIconSpec(id);
  const theme = o.theme === 'light' || o.theme === 'dark' ? o.theme : 'auto';
  const imgs = theme === 'auto'
    ? (s.light === s.dark ? [{ f: s.light, cls: '' }] : [{ f: s.light, cls: 'si-l' }, { f: s.dark, cls: 'si-d' }])
    : [{ f: theme === 'dark' ? s.dark : s.light, cls: '' }];
  return { s, theme, imgs, base: o.base || '', label: o.label };
}

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** HTML string of the tile (server-rendered pages). Decorative: the option's own text names the provider. */
export function signInIconHTML(id, opts) {
  const p = plan(id, opts);
  const [w, h] = p.s.size;
  const imgs = p.imgs.map((i) => `<img class="si-img${i.cls ? ' ' + i.cls : ''}" src="${esc(join(p.base, i.f))}" width="${w}" height="${h}" alt="" decoding="async" draggable="false" data-signin-file="${esc(i.f)}">`).join('');
  return `<span class="si-tile" data-signin-icon="${esc(id)}" data-si-kind="${p.s.kind}" data-si-theme="${p.theme}" aria-hidden="true">${imgs}</span>`;
}

/** DOM element of the tile (no innerHTML, so it works under Trusted Types) */
export function signInIcon(id, opts) {
  const p = plan(id, opts);
  const d = (opts && opts.document) || document;
  const [w, h] = p.s.size;
  const tile = d.createElement('span');
  tile.className = 'si-tile';
  tile.setAttribute('data-signin-icon', id);
  tile.setAttribute('data-si-kind', p.s.kind);
  tile.setAttribute('data-si-theme', p.theme);
  tile.setAttribute('aria-hidden', 'true');
  for (const i of p.imgs) {
    const img = d.createElement('img');
    img.className = 'si-img' + (i.cls ? ' ' + i.cls : '');
    img.src = join(p.base, i.f);
    img.width = w; img.height = h;
    img.alt = ''; img.decoding = 'async'; img.draggable = false;
    img.setAttribute('data-signin-file', i.f);
    tile.appendChild(img);
  }
  return tile;
}
