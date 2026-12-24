/* The product brand registry: the one place the site takes a product's icon or logo from (owner rule: official kit
   files, byte-identical, never redrawn; products with their own kit keep it). Owner, 2026-11-10, on the landing showing
   the Gully Chain G for Gully Core: "thats not gullycore branding gullylabs not in sync?".

   Every file is a byte-exact copy of `source` (a path under the owner's home folder, C:\Users\Admin) in public/, and
   `sha256` is the source file's hash. scripts/test-product-brands.mjs fails when a served file differs from its hash
   (a redrawn, re-exported or swapped icon), when any page draws a product icon that is not from here, or when a
   product icon path is written anywhere outside this file.

   Readers: the React pages (this module), the server-drawn landing and product pages (server/data/page-content.json
   `brands`, written from this file by scripts/build-page-content.mjs), and any other site: GET /api/brands.

   `icon`     the square mark for discs, tiles and headings. `ground: true` when the file is drawn on its own ground
              (an app tile, it fills the disc); false when the mark is transparent (it sits inset on our dark disc).
   `logo`     the lockup or wordmark for a dark page, when the kit has one (w x h: the file's intrinsic size).
   `ownKit`   false when the product has no kit of its own and borrows its parent's mark (said here, not hidden).
   No imports: Node reads this file itself (type stripping) in scripts/build-page-content.mjs. */

export type BrandKey = 'labs' | 'core' | 'chain' | 'kre8' | 'multisig' | 'id' | 'pay' | 'rpc' | 'holdermaps' | 'security' | 'studio' | 'ai' | 'swoop' | 'cairn'

export interface BrandFile {
  src: string
  /** Where the kit file is, under C:\Users\Admin (null: no kit file, a derived web copy; said in `note`). */
  source: string | null
  sha256: string
  w?: number
  h?: number
}
export interface ProductBrand {
  name: string
  kit: string
  ownKit: boolean
  icon: BrandFile & { ground: boolean }
  logo?: BrandFile & { src2x?: BrandFile }
  /** The 1200x630 share image: the kit's own, or one composed from kit files only (`from`, by `generator`). */
  og?: BrandFile & { from?: { source: string; sha256: string }[]; generator?: string }
  /** Other kit files the site draws (Gully Pay's shield mark, Gully Security's light-ground logo). */
  extra?: Record<string, BrandFile>
  note?: string
}

const GCK = 'Downloads/Gully Core brand kit/Gully Core Graphics'
const GLG = 'Desktop/GULLY LABS GRAPHICS'
const RK = 'Desktop/PROJECTS/gully-rpc/branding/railhaus'

/** Every product as it is branded today (Gully Pay under its own name): PRODUCT_BRANDS with TENDRA_BRAND off. */
export const GULLY_PRODUCT_BRANDS: Record<BrandKey, ProductBrand> = {
  labs: {
    name: 'Gully Labs',
    kit: 'Gully Labs kit (2026-11-06)',
    ownKit: true,
    icon: { src: '/brand/kit/mark-reversed.svg', source: 'Desktop/GRAPHICS/Gully Labs branding kit (1)/kit/logo/mark-reversed.svg', sha256: 'fb8954c41543fc9eeb6e365e693ebe16a5baf57cd216ee692baac32fe0392ff3', w: 100, h: 96, ground: false },
  },
  core: {
    name: 'Gully Core',
    kit: 'Gully Core brand kit (2026-11-08): orange #FD7716, ink #0F0E0B, cream #FEF4E3',
    ownKit: true,
    icon: { src: '/brand/products/gully-core-icon-ink.svg', source: `${GCK}/02-icon/gully-core-icon-ink.svg`, sha256: '0b432a662bf3edc24b9ffc6c08c4b11ec96abf59ea7f9bcfa9bf8115ab7001dd', w: 1024, h: 1024, ground: true },
    logo: { src: '/brand/products/gully-core-logo-transparent-light.svg', source: `${GCK}/01-logo/gully-core-logo-transparent-light.svg`, sha256: 'b484ec8123382837c1ce826098bfc957fefc24df915a954d0fc81f230d06582f', w: 856, h: 210 },
    og: {
      src: '/brand/products/gully-core-og-1200x630.png', source: null, sha256: '5c13937e22c6eecc29f81a51ff70cb5a8725236aca23c764b38e6afa1524d2f7', w: 1200, h: 630,
      from: [{ source: `${GCK}/04-x/x-banner-1500x500.png`, sha256: 'fd681cbe6cd608c1f046c3d3f15ddc1f3da95f584f109cf102b31a248d0785c4' }],
      generator: 'scripts/gully-core-og.py',
    },
    note: 'The Gully Core kit ships no 1200x630 share image: og is its X banner scaled onto its own cream ground (scripts/gully-core-og.py), nothing redrawn.',
  },
  chain: {
    name: 'Morion',
    kit: 'Morion kit C "Shard" (owner 2026-12-16): the chain that replaces the retired test chain; not live yet',
    ownKit: true,
    icon: { src: '/brand/products/morion-mark-on-dark.svg', source: 'Desktop/PROJECTS/gully-ops/sites/_shared/family-strip/marks/morion-mark-on-dark.svg', sha256: 'fa1c3fd1b5c8a86e6030cadd9a7c0f6c0bd3d9ed64053f524d099f6b706a7e38', w: 100, h: 100, ground: false },
    logo: { src: '/brand/products/morion-lockup-horizontal-on-dark.svg', source: 'Desktop/PROJECTS/gully-protocol/design/morion-brand-2026-12-16/kit/logo/morion-lockup-horizontal-on-dark.svg', sha256: '7137d13a04c4d03d7c06ca0be67d0b083b0e4452ac63dbd31041d9ec9ca150f3', w: 508, h: 93 },
  },
  kre8: {
    name: 'kre8',
    kit: 'kre8 kit K2 (the recolored kit v3, owner 2026-11-19): electric blue #4C63FF on graphite #0D0F12',
    ownKit: true,
    icon: { src: '/brand/products/kre8-k2-icon-192.png', source: 'Desktop/PROJECTS/gully-street/public/brand/kre8-icon-192.png', sha256: '784a6b94d8b1805290ab356b47b44720962ca2b0ed30c5c125a8479004b68342', w: 192, h: 192, ground: false },
    logo: { src: '/brand/products/kre8-k2-wordmark-128h.png', source: 'Desktop/PROJECTS/gully-street/public/brand/kre8/kre8-wordmark-128h.png', sha256: 'c73fc7bead94c8cdbf2dd72a8640811d457d827a3727407faa10168ebd2a3168', w: 413, h: 128 },
    note: 'The files are the ones testnet.kre8.fun serves (gully-street public/brand, kit K2). The yellow 2026-10-30 icon and wordmark are retired: scripts/test-product-brands.mjs fails if either is served again.',
  },
  multisig: {
    name: 'Morion Safe',
    kit: 'Morion Shard kit: Morion Safe is part of Morion (ex Gully Multisig, 2026-12-18)',
    ownKit: false,
    icon: { src: '/brand/products/morion-mark-on-dark.svg', source: 'gully-protocol design/morion-brand-2026-12-16', sha256: 'fa1c3fd1b5c8a86e6030cadd9a7c0f6c0bd3d9ed64053f524d099f6b706a7e38', w: 64, h: 64, ground: false },
    note: 'Morion Safe is a part of Morion and wears the Morion mark, as safe.morionhq.xyz does.',
  },
  id: {
    name: 'Oriden',
    kit: 'Oriden kit (ex Gully ID, frozen 2026-12-18): ivory #F6F2EC, violet #D8A4F0 on dark, #7A2C8E on light',
    ownKit: true,
    icon: { src: '/brand/oriden/oriden-icon-square-light.svg', source: 'gully-protocol design/oriden-rename-2026-12-18/kit/icon/oriden-icon-square-light.svg', sha256: 'ee804b1ded9190808711030da8e3f732b4e6f4c7231550256039cbfd8d38df70', w: 64, h: 64, ground: true },
    logo: { src: '/brand/oriden/oriden-lockup-horizontal-on-dark.svg', source: 'gully-protocol design/oriden-rename-2026-12-18/kit/logo/oriden-lockup-horizontal-on-dark.svg', sha256: '98ec4ba14e68ea3c4872956d603a70d40058997c1c248c208ccd69d0a0706861', w: 375.75, h: 72.75 },
  },
  pay: {
    name: 'Gully Pay',
    kit: 'Gully Pay brand kit',
    ownKit: true,
    icon: { src: '/brand/hub/icons/pay.png', source: `${GLG}/Gully Pay/brand-kit/icon/png/gullypay-app-icon-192.png`, sha256: '2920f2f95a4802703574d6c1b1c21248017f7f621282ef0d377a1c45e4ba971e', w: 192, h: 192, ground: true },
    logo: { src: '/brand/products/gullypay-logo-ondark.svg', source: `${GLG}/Gully Pay/brand-kit/logo/gullypay-logo-ondark.svg`, sha256: '7a2b2e2d6fb99b039779c16b1e2a77461db6a69d30bcca4b4a3a99c536b40148', w: 895.23, h: 230.4 },
    extra: { mark: { src: '/brand/products/gullypay-mark.svg', source: `${GLG}/Gully Pay/brand-kit/logo/gullypay-mark.svg`, sha256: '995f377bf942a05c2711ee097847bcb7f396ed5ceea5c52c25bfacff6e666961' } },
  },
  rpc: {
    name: 'Railhaus',
    kit: 'Railhaus kit (gully-rpc branding/railhaus, frozen): app icon and horizontal lockup for dark pages',
    ownKit: true,
    icon: { src: '/brand/hub/icons/railhaus.svg', source: `${RK}/icon/app-icon.svg`, sha256: '291e84d928a443b9fab00133e87f0ffedda28694f826480b9b1d7d894abcd1cb', w: 1024, h: 1024, ground: true },
    logo: { src: '/brand/products/railhaus-lockup-on-dark.svg', source: `${RK}/logo/lockup-horizontal-on-dark.svg`, sha256: 'acffb10a4045476a96c90b730f4bfe4be059d75ea2d02be94c53bd3c984e31b1', w: 888, h: 192 },
  },
  holdermaps: {
    name: 'HolderMaps',
    kit: 'HolderMaps brand kit',
    ownKit: true,
    icon: { src: '/brand/hub/icons/holdermaps.png', source: `${GLG}/HolderMaps/brand-kit/icon/icon-192.png`, sha256: 'b0f40e690b909d6d3a4a41cc14148ec09b28e0fc1c5454ea74ac34d529536126', w: 192, h: 192, ground: true },
    logo: {
      src: '/brand/holdermaps/holdermaps-logo-on-dark-sm.png', source: `${GLG}/HolderMaps/brand-kit/logo/holdermaps-logo-on-dark-sm.png`, sha256: 'c16ab89fbb703964e5e850ac04252866f349ad1258fc5b5ef019c23ee267d23e', w: 744, h: 154,
      src2x: { src: '/brand/holdermaps/holdermaps-logo-on-dark.png', source: `${GLG}/HolderMaps/brand-kit/logo/holdermaps-logo-on-dark.png`, sha256: '1b60b5742b761cefad63b7b0123f920612e3a0ac2555bbcb1cd0a27243c012e7', w: 1486, h: 306 },
    },
  },
  security: {
    name: 'Gully Security',
    kit: 'Gully Security brand kit',
    ownKit: true,
    icon: { src: '/brand/hub/icons/security.png', source: `${GLG}/Gully Security/GullySecurity-Brand-Kit/icon/icon-gold-512.png`, sha256: '55539e3cea0b9ddb4ce636f374756b05f7a2c69234a4ef2efcdc345387f81f8b', w: 453, h: 512, ground: false },
    logo: { src: '/brand/products/gullysecurity-logo-primary.svg', source: `${GLG}/Gully Security/GullySecurity-Brand-Kit/logo/logo-primary.svg`, sha256: '7c57ab95e38cc12a43bf3778bbda01327651a1778cecc5a0243e2a76a03b3a50', w: 627, h: 104 },
    extra: { logoOnLight: { src: '/brand/products/gullysecurity-logo-on-light.svg', source: `${GLG}/Gully Security/GullySecurity-Brand-Kit/logo/logo-on-light.svg`, sha256: 'b32fceed37521c009d0f0a8ad6ba027c2b3e37dcce3748a85e753a8b9db37353' } },
  },
  // Key 'studio' kept: ICEKUT (icekut.xyz, Coming soon) replaced Gully Studio on 2026-12-18 (gullystudio.xyz 301s there).
  studio: {
    name: 'ICEKUT',
    kit: 'ICEKUT Cold Seal kit',
    ownKit: true,
    icon: { src: '/brand/products/icekut-cold-seal-emblem-small-dark.svg', source: `Desktop/ICEKUT/01 Brand Kit/Logo/SVG/icekut-cold-seal-emblem-small-dark.svg`, sha256: 'e45fbfea68250489e43e8044a38472817fff49d9bd6f549c57f769026873c823', w: 224, h: 224, ground: false },
    logo: { src: '/brand/products/icekut-cold-seal-lockup-dark.svg', source: `Desktop/ICEKUT/01 Brand Kit/Logo/SVG/icekut-cold-seal-lockup-dark.svg`, sha256: 'ca6279c38a86aa815a602545a80c30dfa2f03cddd94989f308cba514f3c22f1a', w: 921, h: 223 },
    extra: { iconOnLight: { src: '/brand/products/icekut-cold-seal-emblem-small-light.svg', source: `Desktop/ICEKUT/01 Brand Kit/Logo/SVG/icekut-cold-seal-emblem-small-light.svg`, sha256: '2f4d658775742e6165fa463a669489a1e5dd7822fd087f794bb4f4c161e93023', w: 224, h: 224 } },
  },
  ai: {
    name: 'Zayden',
    kit: 'Zayden kit 2.2.0 (the robot face, owner 2026-12-22)',
    ownKit: true,
    icon: { src: '/brand/zayden/icon-192.png', source: 'gully-protocol design/zayden-kit/favicon/icon-192.png', sha256: '504a8b4efd50ede0df428a05340d263ca7db2992bf479c8e9d06d435bbe95aeb', w: 192, h: 192, ground: true },
    logo: { src: '/brand/zayden/zayden-lockup-horizontal-on-dark@2x.png', source: 'gully-protocol design/zayden-kit/logo/png/zayden-lockup-horizontal-on-dark@2x.png', sha256: '67c106044593b9d4a3fc79c8c32373405c3e166be6897685d820098989a1c33c', w: 468, h: 128 },
    extra: { logo1x: { src: '/brand/zayden/zayden-lockup-horizontal-on-dark.png', source: 'gully-protocol design/zayden-kit/logo/png/zayden-lockup-horizontal-on-dark.png', sha256: '55e6ef837aaf78160f6589c2c7e160c5c6d29ab73dbeb05600973a78855e354a', w: 234, h: 64 } },
  },
  swoop: {
    name: 'Swoop Ads',
    kit: 'Swoop Ads kit',
    ownKit: true,
    icon: { src: '/brand/products/swoop-app-icon.svg', source: null, sha256: '7763d3a029d02bb62f5e917b292861b559283217b247d2f789035c14f1ce7329', w: 1024, h: 1024, ground: true },
    note: 'The Swoop kit app icon as swoopads.xyz serves it; the kit folder is not on the owner laptop path the other kits use.',
  },
  cairn: {
    name: 'Cairn',
    kit: 'Cairn kit, direction B (owner pick 2026-11-30)',
    ownKit: true,
    icon: { src: '/brand/products/cairn-app-icon.svg', source: 'Desktop/PROJECTS/gully-protocol/design/cairn-2026-11-30/kit/b/app-icon-1024.svg', sha256: 'ddd631b79409ada5dcbb7f65282613f98aa83e84f341454eb6cf797b4b2a8e8d', w: 1024, h: 1024, ground: true },
  },
}

/* Tendra: Gully Pay's new name (owner, 2026-12-18), behind a switch that is off by default. Off, every page draws
   exactly what it drew before (PRODUCT_BRANDS is GULLY_PRODUCT_BRANDS, PAY_NAME is "Gully Pay"). On, the `pay` entry is
   the Tendra kit and the product is called Tendra; links (gullypay.xyz checkout and pay links, API hosts) never change.
   - the React pages read VITE_TENDRA_BRAND at build time (on|1|true|yes = on);
   - the server-drawn pages read TENDRA_BRAND at run time (server/tendra-brand.mjs);
   - Node reading this file (scripts/build-page-content.mjs) has no import.meta.env, so page-content.json stays off.
   Kit files: byte-identical copies of the frozen kit (gully-protocol design/tendra-rename-2026-12-18/direction-a/kit)
   at public/brand/tendra/<kit path>, with the kit's MANIFEST.sha256 beside them (scripts/test-tendra-brand.mjs). */
const TK = 'Desktop/PROJECTS/gully-protocol/design/tendra-rename-2026-12-18/direction-a/kit'

/** The switch's value: on|1|true|yes (any case) is on, anything else (unset included) is off. */
export const tendraFlag = (v: unknown): boolean => /^(on|1|true|yes)$/i.test(String(v ?? '').trim())

/** VITE_TENDRA_BRAND as Vite inlines it at build time (the plain `import.meta.env.VITE_…` form Vite replaces). Node has
    no import.meta.env: the read throws there and the switch is off. */
function viteTendraBrand(): unknown {
  try {
    return import.meta.env.VITE_TENDRA_BRAND
  } catch {
    return undefined
  }
}
/** True when this build was made with VITE_TENDRA_BRAND=on. Always false when Node reads this file. */
export const TENDRA_BRAND_ON: boolean = tendraFlag(viteTendraBrand())

/** The official "Pay with Tendra" button (kit buttons/pay-with-tendra-m-dark.svg: for dark pages, 44 px tall). */
export const PAY_WITH_TENDRA: BrandFile = { src: '/brand/tendra/buttons/pay-with-tendra-m-dark.svg', source: `${TK}/buttons/pay-with-tendra-m-dark.svg`, sha256: 'b5cdd36007dca6d065b1c424bf2b2c24fde24385c9b701307d0f24c2f1679c34', w: 210, h: 44 }

/** Gully Pay as Tendra: the Tendra kit's app icon, ivory lockup (dark pages), metal mark and ink mark (light pages). */
export const TENDRA_PAY_BRAND: ProductBrand = {
  name: 'Tendra',
  kit: 'Tendra kit, direction A "Ivory & Gold" (frozen 2026-12-18): dark #0E0D0B, ink #F2EDE1, metal #C9AA6C',
  ownKit: true,
  icon: { src: '/brand/tendra/icon/app-icon.svg', source: `${TK}/icon/app-icon.svg`, sha256: '0546c0526721abac11d483dd9de447cb35008560cd2762d330b1d21ef13cd10e', w: 1024, h: 1024, ground: true },
  logo: { src: '/brand/tendra/logo/lockup-horizontal-ivory.svg', source: `${TK}/logo/lockup-horizontal-ivory.svg`, sha256: 'a5ca25a7a694114b3aeac330b60959b41f106b1a291b7c98513616899127e25e', w: 397, h: 100 },
  extra: {
    mark: { src: '/brand/tendra/logo/mark-metal.svg', source: `${TK}/logo/mark-metal.svg`, sha256: 'd692ce6e66b08b8c9e93a0c858670c54ec1883a5d11f168c1835ec6360aceb4b', w: 100, h: 100 },
    markOnLight: { src: '/brand/tendra/logo/mark-ink.svg', source: `${TK}/logo/mark-ink.svg`, sha256: 'bd7423ec6c2cb5a0f572c0fd016f67c9501f13fa71e213ffe746089fd8b06330', w: 100, h: 100 },
    payButton: PAY_WITH_TENDRA,
  },
  note: 'Gully Pay renamed Tendra (owner 2026-12-18); shown only with TENDRA_BRAND on. gullypay.xyz stays the checkout and API host.',
}

/** The registry with the switch off (today) or on (Gully Pay as Tendra). Off returns GULLY_PRODUCT_BRANDS itself. */
export const brandsFor = (tendra: boolean): Record<BrandKey, ProductBrand> => (tendra ? { ...GULLY_PRODUCT_BRANDS, pay: TENDRA_PAY_BRAND } : GULLY_PRODUCT_BRANDS)
export const PRODUCT_BRANDS: Record<BrandKey, ProductBrand> = brandsFor(TENDRA_BRAND_ON)

/** The payment product's name on this build: "Gully Pay" (off) or "Tendra" (on). */
export const payNameFor = (tendra: boolean) => (tendra ? 'Tendra' : 'Gully Pay')
export const PAY_NAME = payNameFor(TENDRA_BRAND_ON)
/** A user-facing sentence with the product name as this build shows it. Off returns the same string; on, every
    "Gully Pay" (and "GULLY PAY") becomes "Tendra" ("TENDRA"). URLs never contain "Gully Pay", so links are untouched. */
export const payTextFor = (tendra: boolean, s: string) => (tendra ? s.replaceAll('Gully Pay', 'Tendra').replaceAll('GULLY PAY', 'TENDRA') : s)
export const payText = (s: string) => payTextFor(TENDRA_BRAND_ON, s)

/** The icon of a product key, or of a Gully Chain feature (bridge, faucet, explorer, quests...: the chain's mark). */
export const brandIcon = (key: BrandKey) => PRODUCT_BRANDS[key].icon
