# Sources and licences of the sign-in icon kit

Every image here is the owner's official file, byte-identical (checked by `SHA256SUMS` and `test/kit.test.mjs`).
Never edit, recolour, crop or redraw one. A new sign-in method gets its official file here first.

| File | Source | Fetched | Rules followed |
|---|---|---|---|
| `google-light.png` | https://developers.google.com/static/identity/images/signin-assets.zip, `Android + Web/PNG @4x/Light/Theme=Light, Show text=No, Shape=Square, Platform=Android+Web@4x.png` (160x160 = the 40 px icon-only button at 4x) | 2026-11-28 | https://developers.google.com/identity/branding-guidelines : icon-only square button, unaltered, Light on light grounds |
| `google-dark.png` | same zip, `.../PNG @4x/Dark/Theme=Dark, Show text=No, Shape=Square, ...@4x.png` | 2026-11-28 | Dark theme on dark grounds |
| `apple-black.png` | https://appleid.cdn-apple.com/appleid/button/logo?height=40&color=black&border=false&scale=4 (Apple's own logo-only button service; answers 120x120 = 40 px at 3x) | 2026-11-28 | https://developer.apple.com/design/human-interface-guidelines/sign-in-with-apple : logo-only button, black style on light grounds, never recoloured |
| `apple-white.png` | same service, `color=white` | 2026-11-28 | white style on dark grounds |
| `x-black.png` | https://about.x.com/content/dam/about-twitter/x/brand-toolkit/logo-black.png.twimg.1920.png (copied byte-identical from gully-id `api/src/ui/static/brand/providers/x-logo-black.png`, fetched 2026-11-24; about.x.com answered 403 to scripts on 2026-11-28) | 2026-11-24 | X brand toolkit: black or white only, never a colour, clear space kept (20 px mark in a 40 px tile) |
| `x-white.png` | same toolkit, `logo-white.png.twimg.1920.png` (same copy note) | 2026-11-24 | |
| `facebook.png` | Meta brand resources, Facebook logo: https://www.meta.com/brand/resources/facebook/logo/ > Download ("Facebook-Brand-Asset-Pack.zip", zip sha256 5c51e2c9c2377b1656a3294b391ed4a42f88dd8c46fc05b98d3bc27affc97f3a), file `Facebook Brand Asset Pack/Logo/Primary Logo/Facebook_Logo_Primary.png` (2084x2084, the primary logo: Facebook Blue circle, white 'f') | 2026-11-28 | Meta's Facebook logo rules on that page: the primary logo unaltered (no recolouring, outline, 3D, shadow or effects, no extra words, never the 'f' alone), clear space X/4 kept (24 px logo in the 40 px tile), at least 16 px wide; the same primary file on light and dark tiles (the blue logo keeps its white 'f' on any ground) |
| `telegram.svg` | https://telegram.org/img/t_logo.svg (same bytes as gully-id's copy) | 2026-11-28 | Telegram's own logo file, unaltered |
| `discord.svg` | https://discord.com/branding : "Symbol, Blurple" download https://cdn.discordapp.com/assets/content/a736b95923ddbc155e828651c92471292e40727655d770a06cec89c48ba0b41f.zip, `Discord_Symbol_Color/Discord-Symbol-Blurple.svg` | 2026-11-28 | Discord brand guidelines: symbol unaltered, Blurple |
| `solana.svg` | https://solana.com/src/img/branding/solanaLogoMark.svg (copied byte-identical from website `public/chains/solana.svg`, fetched 2026-10-17, `public/chains/SOURCES.json`; solana.com answered 429 to scripts on 2026-11-28) | 2026-10-17 | https://solana.com/branding : artwork unaltered (no effects, outlines or recolouring) |
| `farcaster.png` | https://www.farcaster.xyz/512x512-v2.png, the 512x512 app icon named in Farcaster's own web app manifest (https://www.farcaster.xyz/manifest.json, `icons[0]`): purple rounded square, white arch | 2026-11-29 | Farcaster's own icon file, unaltered; the same file on light and dark tiles. farcaster.xyz/brand offers only a white arch (`/brand/farcaster-icon.svg`), which disappears on a light tile, so the app icon is used |
| `instagram-black.svg`, `instagram-white.svg` | Meta brand resources, Instagram: https://www.meta.com/brand/resources/instagram/instagram-brand/ > Logo pack (`IG_brand_asset_pack_2023.zip`, zip sha256 a9e5cbe63dc01279b3d12d536ea9d94ab5236521601bd5cc4b4caf7ba7060e82), files `01 Static Glyph/03 Black Glyph/Instagram_Glyph_Black.svg` and `01 Static Glyph/02 White Glyph/Instagram_Glyph_White.svg` | 2026-11-29 | Meta's Instagram rules on that page: only the logos from the Brand Resource Center, unaltered; the black or white glyph is allowed (the gradient glyph files are 2.6-10.9 MB); black on light, white on dark |
| `youtube.png` | https://www.gstatic.com/youtube/img/branding/favicon/favicon_144x144.png (YouTube's own branding asset path: the red play icon, 144x144) | 2026-11-29 | brand.youtube (YouTube brand resources): the icon unaltered, full-colour red with the white triangle; brand.youtube serves no downloadable file to scripts, so YouTube's own branding favicon file is used |
| `tiktok.png` | TikTok for Developers design guidelines https://developers.tiktok.com/doc/getting-started-design-guidelines > logo pack https://sf16-va.tiktokcdn.com/obj/eden-va2/uvzhqeh7nuhd/tt4d/logo-pack.zip (zip sha256 b3f31728ceb6ce6fc1a0ae8c635a0223e35ac2f7d203b2743e713541bf2085cd), `Dev Portal Logo Pack/TikTok Logo Pack/TikTok – Icons/TikTok_Icon_Black_Circle.png` (1200x1200) | 2026-11-29 | TikTok's developer design guidelines: the icon unaltered; the same file on light and dark tiles (the pack has only black icons) |
| `github-black.svg`, `github-white.svg` | https://github.com/logos > https://brand.github.com/GitHub_Logos.zip (zip sha256 e2a67d6cc51d990a52c46c1cf6bcab688db4830982174bca50e0be7a5c2f3194), `GitHub Logos/SVG/GitHub_Invertocat_Black.svg` and `GitHub_Invertocat_White.svg` | 2026-11-29 | GitHub logo rules (brand.github.com/foundations/logo): the Invertocat unaltered, black on light, white on dark |
| `oriden-on-dark.svg` | Oriden kit (frozen 2026-12-18) `signin/oriden-on-dark.svg`, same bytes as gully-id `api/src/ui/static/brand/oriden/signin/` | 2026-12-18 | Oriden kit: mark on dark grounds |
| `oriden-on-light.svg` | same kit, `signin/oriden-on-light.svg` | 2026-12-18 | mark on light grounds |
| `passkey-light.svg`, `passkey-dark.svg` | Lucide `fingerprint-pattern` (lucide-static 1.82.0, ISC); only the stroke colour is set (#1F1F1F light, #E3E3E3 dark = Google's button text colours) so it can be an `<img>`; geometry unchanged; licence line kept in the file | 2026-11-28 | ISC licence (below). The FIDO Alliance passkey mark was not used: its usage terms page could not be read on 2026-11-28 (fidoalliance.org design pages gave 403/404 to scripts). Swap to the FIDO mark only after its terms are read and recorded here |
| `email-light.svg`, `email-dark.svg` | Lucide `mail` (lucide-static 1.82.0, ISC), stroke colour set as above | 2026-11-28 | ISC |
| `wallet-light.svg`, `wallet-dark.svg` | Lucide `wallet` (lucide-static 1.82.0, ISC), stroke colour set as above | 2026-11-28 | ISC |

Not in the kit (add the official file before any product shows them): Phantom, MetaMask, Coinbase Wallet and other wallet
brands (the Wallet option is one generic wallet icon; wallet names appear as text).

## Lucide licence (ISC)

Copyright (c) 2026 Lucide Icons and Contributors. Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear
in all copies. THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE.
(Full text: https://github.com/lucide-icons/lucide/blob/main/LICENSE. Parts of Lucide derive from Feather, MIT, Copyright
(c) 2013-2023 Cole Bemis.)

Provider marks are trademarks of their owners, used only to name the sign-in method they stand for (nominative use).
