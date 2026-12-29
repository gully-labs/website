// Tendra: Gully Pay's new name (owner, 2026-12-18), on the server-drawn pages, behind TENDRA_BRAND (run time; default
// off). The React pages read the same switch at build time as VITE_TENDRA_BRAND (src/data/productBrands.ts).
//   off: every function here returns its input itself, so every page, /api/brands and the home board are exactly
//        what they were.
//   on:  Gully Pay is called Tendra and drawn with the Tendra kit (public/brand/tendra, public/corp/marks/tendra:
//        byte-identical copies of the frozen kit, checked by scripts/test-tendra-brand.mjs). Only names, marks and the
//        sentences of the payment product's own entries change: links (gullypay.xyz checkout, pay links, API hosts),
//        ids and the legal pages never do.
// Set at deploy: TENDRA_BRAND=on in the server env, VITE_TENDRA_BRAND=on as a build arg (both, or the server-drawn
// first paint and the React page would name the product differently).

/** on|1|true|yes (any case) is on; unset or anything else is off. */
export const tendraFlag = (v) => /^(on|1|true|yes)$/i.test(String(v ?? '').trim())
export const tendraOn = (env = process.env) => tendraFlag(env.TENDRA_BRAND)

/** One sentence with the new name. URLs never hold "Gully Pay" (they say gullypay.xyz), so links stay as they are. */
export const tendraText = (s) => s.replaceAll('Gully Pay', 'Tendra').replaceAll('GULLY PAY', 'TENDRA')
const deep = (v, f) => (typeof v === 'string' ? f(v) : Array.isArray(v) ? v.map((x) => deep(x, f)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x, f)])) : v)
/** Only a string that IS the product name (a nav label, a list entry) changes; sentences about other products do not. */
const exactName = (v) => deep(v, (s) => (s === 'Gully Pay' ? 'Tendra' : s))

/** server/data/page-content.json as the switch wants it. `content.tendra.pay` is the Tendra entry of the brand
    registry (src/data/productBrands.ts TENDRA_PAY_BRAND, written there by scripts/build-page-content.mjs). */
export function tendraContent(content, on = tendraOn()) {
  if (!on) return content
  const pay = content.tendra?.pay
  if (!pay) throw new Error('page-content.json has no tendra.pay: run node scripts/build-page-content.mjs')
  const c = structuredClone(content)
  c.brands = { ...c.brands, pay }
  if (c.product?.pay) c.product.pay = deep(c.product.pay, tendraText)
  if (c.meta?.['/products/pay']) c.meta['/products/pay'] = deep(c.meta['/products/pay'], tendraText)
  c.nav = exactName(c.nav)
  c.hub = exactName(c.hub)
  for (const list of [c.landing?.products, c.landing?.latest]) for (const row of list ?? []) {
    if (row.key !== 'pay') continue
    row.name = tendraText(row.name)
    if (row.icon) row.icon = pay.icon.src
  }
  return c
}

/** The Tendra marks of the home board (public/corp/marks/tendra/<kit path>, listed in public/corp/SHA256SUMS). */
export const TENDRA_BOARD_MARK = { dark: 'tendra/logo/mark-small-metal.svg', light: 'tendra/logo/mark-ink.svg' }

/** server/data/labs-products.json `products` (the home board) as the switch wants it: the gullypay row named Tendra. */
export function tendraBoardProducts(products, on = tendraOn()) {
  if (!on) return products
  return products.map((p) => (p.id === 'gullypay' ? { ...p, name: 'Tendra', mark: { ...TENDRA_BOARD_MARK } } : p))
}

/** The payment product's name as the switch wants it, for names the server itself writes (status checks, the hub, the bot). */
export const payName = (on = tendraOn()) => (on ? 'Tendra' : 'Gully Pay')

/** Legal texts keep the name they were agreed under until counsel renames them (design/tendra-rename RENAME.md). */
export const isLegalPath = (p) => /^\/(legal|terms|privacy)(\/|$)/.test(p)

/** A finished page or text file (head tags, JSON-LD, sentences) as the switch wants it. Legal pages are never touched. Not
    for the home page: its Tendra tile says "was Gully Pay" on purpose. */
export const tendraPage = (text, pathname, on = tendraOn()) => (on && !isLegalPath(pathname) ? tendraText(text) : text)

/** Source files whose copy the React build leaves alone: legal texts, and the brand registry, which holds both names. */
const KEEP_SOURCE = /\/src\/(pages\/legal\/|holdermaps\/HmLegal\.tsx|data\/productBrands\.ts)/
/** vite.config.ts: with VITE_TENDRA_BRAND on, every other src file's copy says Tendra. Null = leave the file as it is. */
export function tendraSource(code, id, on = tendraFlag(process.env.VITE_TENDRA_BRAND)) {
  const file = id.replaceAll('\\', '/').split('?')[0]
  if (!on || !/\/src\/.+\.tsx?$/.test(file) || KEEP_SOURCE.test(file) || !/Gully Pay/i.test(code)) return null
  return tendraText(code)
}
