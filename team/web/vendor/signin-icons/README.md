# Gully sign-in icon kit 1.3.0

Owner 2026-11-28: "pixel perfect icons and logos for all sign ins, never any demo logos or icons". Every sign-in option on
every Gully product (Oriden login page + SDK modal, kre8 web + native, Swoop, Gully Pay, Gully Core app, Gully Chain
Portal) draws its icon from this folder. No letters, no grey boxes, no hand-drawn marks, ever.

1.3.0 (2026-12-18): Gully ID is called Oriden. The icon id stays `gullyid` (products and saved settings use it); its label
and files are Oriden's (`oriden-on-dark.svg`, `oriden-on-light.svg`). The old `gullyid-on-*.svg` files are gone.

## Rules

1. **Byte-identical.** Copy every file of this folder into the product (flat, e.g. `public/assets/signin-icons/`) and
   serve them as they are. The stack check (`{"type": "kit", "kit": "signin-icons", "dir": "<dir>"}` in `.stack/checks.json`,
   the product listed as a consumer in `stack/registry/kits.json`) fails on any changed byte.
2. **Official files only.** `SOURCES.md` names the source page, date and rules of every file. A new method (Discord,
   Farcaster, a wallet brand) gets its official file here first; `signInIcon('<unknown>')` throws, it never falls back.
3. **One tile.** 40x40 CSS px. Google and Apple are their own icon-only buttons (the whole tile). Every other mark sits in
   a whole-pixel box inside the kit frame (Google's square-button colours, so a list of options matches). Themes: `light`,
   `dark` or `auto` (follows `[data-theme]`, `.dark`, else the device setting; link `signin-icons.css`).
4. **Contract for the gate.** Each option element carries `data-signin-option="<id>"` and contains the kit tile; the list
   carries `data-signin-options` (used for the recorded group screenshot).

## Use

```js
import { signInIcon, signInIconHTML } from '/assets/signin-icons/signin-icons.js'
button.prepend(signInIcon('google', { base: '/assets/signin-icons/', theme: 'auto' }))   // DOM, Trusted Types safe
html = signInIconHTML('passkey', { base: '/assets/signin-icons/', theme: 'dark' }) + label // server-rendered
```

React: `import { SignInIcon } from './signin-icons/react.js'` then `<SignInIcon id="apple" base="/assets/signin-icons/" />`.
Native (React Native) apps copy the image files and draw them at the same sizes from `signin-icons.json`.

## Gate (blocking in every product deploy)

```
node sites/_shared/signin-icons/tools/signin-gate.mjs --url https://<host>/<sign-in screen> [--open "<button selector>"] \
  --expect google,apple,x,facebook,telegram,email,wallet,solana,passkey [--route https://<host>/<other route> ...] \
  [--storage-state signed-in.json] [--ref-dir refs [--record]]
```

At 390 and 1440, light and dark: every option has exactly one kit tile (40x40), its image is the kit file for that id,
drawn at the kit size, loaded, served byte-identical (sha256 of the bytes the browser received), and its pixels match the
kit's own rendering of the tile (under 8 %); no letter placeholder or empty box; on every page (also `--route`s): no broken
`<img>` (naturalWidth 0), no CSP img-src violation, no image request answered 4xx/5xx. Exit 0 pass, 2 fail, 3 error.
`PLAYWRIGHT_MODULE=<path/to/playwright-core/index.mjs>` and `CHROME_PATH` select a private Playwright and browser.

Tests: `node --test sites/_shared/signin-icons/test/*.test.mjs` (the browser test runs when Playwright is available).
