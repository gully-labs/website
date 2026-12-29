// Tendra (Gully Pay's new name, owner 2026-12-18) behind the TENDRA_BRAND switch (server, run time) and
// VITE_TENDRA_BRAND (React pages, build time). Default off.
//   off: the registry, names, sentences, server-drawn pages, /api/brands and the home board are exactly today's;
//   on:  Tendra name, Tendra kit files, the official Pay with Tendra button; links (gullypay.xyz) unchanged;
//   kit: every copied file is byte-identical to the frozen kit (its MANIFEST.sha256, copied beside them).
// No build, no network. npm run test:tendra-brand
import { tempDir } from './_temp-dir.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.env.DATA_DIR = tempDir('tendra-')
process.env.GULLY_CORE_STATIC = '1'
delete process.env.TENDRA_BRAND
const sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const B = await import('../src/data/productBrands.ts')
const T = await import('../server/tendra-brand.mjs')
const CONTENT = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/page-content.json'), 'utf8'))
const BOARD = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/labs-products.json'), 'utf8')).products

const MANIFEST_SHA = 'e19cd1c99fb65352cbbb9996ba0a369d6bcfee4514f52630da7aeff0387e2030'
const KIT = 'C:/Users/Admin/Desktop/PROJECTS/gully-protocol/design/tendra-rename-2026-12-18/direction-a/kit'
/** Folders holding copies of the kit (same kit-relative paths, MANIFEST.sha256 beside them). */
const COPIES = ['public/brand/tendra', 'public/corp/marks/tendra']

// Today's Gully Pay entry, pinned: the switch off must keep it exactly.
const GULLY_PAY_TODAY = {
  name: 'Gully Pay',
  icon: ['/brand/hub/icons/pay.png', '2920f2f95a4802703574d6c1b1c21248017f7f621282ef0d377a1c45e4ba971e'],
  logo: ['/brand/products/gullypay-logo-ondark.svg', '7a2b2e2d6fb99b039779c16b1e2a77461db6a69d30bcca4b4a3a99c536b40148'],
  mark: ['/brand/products/gullypay-mark.svg', '995f377bf942a05c2711ee097847bcb7f396ed5ceea5c52c25bfacff6e666961'],
}

test('switch values: on|1|true|yes is on, unset and anything else is off (React and server agree)', () => {
  for (const v of ['on', 'ON', '1', 'true', 'yes', ' on ']) assert.equal(B.tendraFlag(v), true, v), assert.equal(T.tendraFlag(v), true, v)
  for (const v of [undefined, null, '', 'off', '0', 'false', 'no', 'tendra']) assert.equal(B.tendraFlag(v), false, String(v)), assert.equal(T.tendraFlag(v), false, String(v))
  assert.equal(T.tendraOn({}), false)
  assert.equal(T.tendraOn({ TENDRA_BRAND: 'on' }), true)
})

test('off: the registry, the names and the sentences are exactly today\'s', async () => {
  assert.equal(B.TENDRA_BRAND_ON, false, 'Node has no import.meta.env: off')
  assert.equal(B.PRODUCT_BRANDS, B.GULLY_PRODUCT_BRANDS)
  assert.equal(B.brandsFor(false), B.GULLY_PRODUCT_BRANDS)
  const pay = B.PRODUCT_BRANDS.pay
  assert.equal(pay.name, GULLY_PAY_TODAY.name)
  assert.deepEqual([pay.icon.src, pay.icon.sha256], GULLY_PAY_TODAY.icon)
  assert.deepEqual([pay.logo.src, pay.logo.sha256], GULLY_PAY_TODAY.logo)
  assert.deepEqual([pay.extra.mark.src, pay.extra.mark.sha256], GULLY_PAY_TODAY.mark)
  assert.equal(pay.extra.markOnLight, undefined)
  assert.equal(B.PAY_NAME, 'Gully Pay')
  const s = 'Secured by Gully Pay · SECURED BY GULLY PAY · https://gullypay.xyz/checkout/abc'
  assert.equal(B.payText(s), s)
  assert.equal(B.payTextFor(false, s), s)
  // The pages that read the name.
  const N = await import('../src/content/nav.ts')
  assert.ok(N.FOOTER_COLUMNS.find((c) => c.id === 'products').links.some((l) => l.label === 'Gully Pay' && l.to === '/products/pay'))
  const C = await import('../src/terminal/catalog.ts')
  const cp = C.PRODUCTS.find((p) => p.slug === 'pay')
  assert.equal(cp.name, 'Gully Pay')
  assert.ok(cp.features.some((f) => f.d === 'Every Gully product bills through Gully Pay.'))
  assert.equal(cp.faq[0][0], 'How many payments has Gully Pay processed?')
  const H = await import('../src/pages/hub/hubData.ts')
  assert.equal(H.HUB_PRODUCTS.find((p) => p.key === 'pay').name, 'Gully Pay')
  assert.equal(H.LATEST.find((p) => p.key === 'pay').name, 'Gully Pay at 0.85%')
})

test('off: the server keeps page-content.json, /api/brands and the home board as they are', async () => {
  assert.equal(T.tendraContent(CONTENT, false), CONTENT, 'off returns the content itself')
  assert.equal(T.tendraBoardProducts(BOARD, false), BOARD)
  assert.deepEqual(CONTENT.brands, JSON.parse(JSON.stringify(B.GULLY_PRODUCT_BRANDS)), 'page-content.json brands = today\'s registry')
  assert.deepEqual(CONTENT.tendra.pay, JSON.parse(JSON.stringify(B.TENDRA_PAY_BRAND)), 'the Tendra entry the server swaps in is the registry\'s')
  const { brandsJson } = await import('../server/brand-registry.mjs')
  assert.equal(brandsJson().brands.pay.name, 'Gully Pay')
  const L = await import('../server/labs-stats.mjs')
  const row = L.PRODUCTS.find((p) => p.id === 'gullypay')
  // The home shelf names Tendra and draws the Tendra kit already (owner 2026-12-18, Shelf pick: the old Gully Pay cube was wrong there)
  // `was` went with the registry's rename entry: the registry itself says Tendra now
  assert.deepEqual([row.name, row.was, row.mark.dark, row.mark.light], ['Tendra', undefined, 'tendra/logo/mark-small-metal.svg', 'tendra/logo/mark-ink.svg'])
})

test('on: Tendra name, Tendra kit files and the Pay with Tendra button; links unchanged', () => {
  const on = B.brandsFor(true)
  assert.equal(on.pay, B.TENDRA_PAY_BRAND)
  for (const k of Object.keys(on)) if (k !== 'pay') assert.equal(on[k], B.GULLY_PRODUCT_BRANDS[k], `${k} unchanged`)
  assert.equal(on.pay.name, 'Tendra')
  assert.equal(on.pay.icon.src, '/brand/tendra/icon/app-icon.svg')
  assert.equal(on.pay.logo.src, '/brand/tendra/logo/lockup-horizontal-ivory.svg')
  assert.equal(on.pay.extra.mark.src, '/brand/tendra/logo/mark-metal.svg')
  assert.equal(on.pay.extra.markOnLight.src, '/brand/tendra/logo/mark-ink.svg')
  assert.equal(B.PAY_WITH_TENDRA.src, '/brand/tendra/buttons/pay-with-tendra-m-dark.svg')
  assert.deepEqual([B.PAY_WITH_TENDRA.w, B.PAY_WITH_TENDRA.h], [210, 44], '44 px tap target')
  assert.equal(on.pay.extra.payButton, B.PAY_WITH_TENDRA)
  assert.equal(B.payNameFor(true), 'Tendra')
  assert.equal(B.payTextFor(true, 'Secured by Gully Pay · SECURED BY GULLY PAY · https://gullypay.xyz/checkout/abc'), 'Secured by Tendra · SECURED BY TENDRA · https://gullypay.xyz/checkout/abc')
  assert.equal(T.tendraText('Pay with Gully Pay at https://gullypay.xyz/pay/l/x'), 'Pay with Tendra at https://gullypay.xyz/pay/l/x')
})

test('on: the server content names Tendra on the payment product only; links, legal pages and other products unchanged', () => {
  const c = T.tendraContent(CONTENT, true)
  assert.notEqual(c, CONTENT)
  assert.equal(CONTENT.brands.pay.name, 'Gully Pay', 'the input is not changed')
  assert.equal(c.brands.pay.name, 'Tendra')
  assert.equal(c.brands.pay.icon.src, '/brand/tendra/icon/app-icon.svg')
  assert.equal(c.product.pay.name, 'Tendra')
  assert.ok(!JSON.stringify(c.product.pay).includes('Gully Pay'))
  for (const k of ['url', 'urlLabel', 'docs']) assert.equal(c.product.pay[k], CONTENT.product.pay[k], `${k} unchanged`)
  assert.equal(c.product.pay.url, 'https://tendrahq.xyz')
  assert.equal(c.meta['/products/pay'][0], 'Tendra · Gully Labs')
  assert.deepEqual(c.meta['/legal/merchant-terms'], CONTENT.meta['/legal/merchant-terms'], 'legal pages are a counsel item')
  assert.deepEqual(c.product.studio, CONTENT.product.studio, 'other products\' sentences are not rewritten')
  assert.ok(c.hub.some(([n, u]) => n === 'Tendra' && u === 'https://tendrahq.xyz'))
  assert.ok(JSON.stringify(c.nav).includes('"Tendra"') && !JSON.stringify(c.nav).includes('"Gully Pay"'))
  const card = c.landing.products.find((p) => p.key === 'pay')
  assert.deepEqual([card.name, card.icon, card.href], ['Tendra', '/brand/tendra/icon/app-icon.svg', '/products/pay'])
  const latest = c.landing.latest.find((p) => p.key === 'pay')
  assert.deepEqual([latest.name, latest.href], ['Tendra at 0.85%', 'https://tendrahq.xyz/pricing'])
  const board = T.tendraBoardProducts(BOARD, true)
  const row = board.find((p) => p.id === 'gullypay')
  const before = BOARD.find((p) => p.id === 'gullypay')
  assert.deepEqual([row.name, row.href, row.registry, row.mark.dark, row.mark.light], ['Tendra', before.href, before.registry, 'tendra/logo/mark-small-metal.svg', 'tendra/logo/mark-ink.svg'])
  assert.equal(before.name, 'Tendra', 'the home list already names Tendra (Shelf, 2026-12-18)')
})

/** Renders in a fresh Node with the given TENDRA_BRAND (the server reads it when its modules load). */
function render(flag) {
  const env = { ...process.env, DATA_DIR: process.env.DATA_DIR, GULLY_CORE_STATIC: '1' }
  if (flag === undefined) delete env.TENDRA_BRAND
  else env.TENDRA_BRAND = flag
  const P = pathToFileURL(path.join(ROOT, 'server/product-pages.mjs')).href
  const R = pathToFileURL(path.join(ROOT, 'server/brand-registry.mjs')).href
  const S = pathToFileURL(path.join(ROOT, 'server/labs-stats.mjs')).href
  const code = `const P = await import(${JSON.stringify(P)}); const R = await import(${JSON.stringify(R)}); const S = await import(${JSON.stringify(S)});
const data = { hub: { chain: { head: 1 }, gateway: { ok: 5, total: 6, networks: [] }, services: [] }, products: { chain: { recent: [] }, activity: { hourly: [] }, holders: { daily: [] }, security: { total: 0 } }, live: { id: { totals: { users: 1 } }, pay: { services: { api: 'operational' } } }, stats: { venues: [] } };
const html = await P.renderProduct('', 'product', 'pay', data);
process.stdout.write(JSON.stringify({ html, brand: R.brandsJson().brands.pay, board: S.PRODUCTS.find((p) => p.id === 'gullypay') }))`
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, env, maxBuffer: 64 << 20 }).toString())
}

test('server-drawn product page, /api/brands and the board, switch off then on', () => {
  const off = render(undefined)
  const off2 = render('off')
  assert.equal(off.html, off2.html, 'unset and off draw the same page')
  assert.ok(off.html.includes('Gully Pay') && !off.html.slice(off.html.indexOf('<main')).includes('Tendra'), 'the page itself (the shared menu above it names products from the registry)')
  assert.ok(off.html.includes(GULLY_PAY_TODAY.icon[0]))
  assert.equal(off.brand.name, 'Gully Pay')
  assert.equal(off.board.name, 'Tendra', 'the home shelf names Tendra with the switch off too (Shelf, 2026-12-18)')
  const on = render('on')
  assert.ok(on.html.includes('Tendra'))
  assert.ok(on.html.includes('/brand/tendra/icon/app-icon.svg'))
  assert.ok(!on.html.includes(GULLY_PAY_TODAY.icon[0]), 'the Gully Pay icon is not drawn')
  assert.ok(on.html.includes('https://tendrahq.xyz'), 'links open tendrahq.xyz')
  assert.equal(on.brand.name, 'Tendra')
  assert.equal(on.brand.icon.url, 'https://gullylabs.xyz/brand/tendra/icon/app-icon.svg')
  assert.deepEqual([on.board.name, on.board.href], ['Tendra', off.board.href])
})

test('kit: every copied file is byte-identical to the frozen kit (its MANIFEST.sha256, copied beside them)', () => {
  const kitHere = fs.existsSync(`${KIT}/MANIFEST.sha256`)
  let n = 0
  for (const dir of COPIES) {
    const abs = path.join(ROOT, dir)
    const man = path.join(abs, 'MANIFEST.sha256')
    assert.equal(sha(man), MANIFEST_SHA, `${dir}/MANIFEST.sha256 is the kit's`)
    if (kitHere) assert.ok(fs.readFileSync(man).equals(fs.readFileSync(`${KIT}/MANIFEST.sha256`)), `${dir}/MANIFEST.sha256 = the kit's file`)
    const want = new Map(fs.readFileSync(man, 'utf8').trim().split('\n').map((l) => { const m = l.match(/^([0-9a-f]{64})\s+\*?(.+)$/); return [m[2].trim(), m[1]] }))
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
    for (const f of walk(abs)) {
      const rel = path.relative(abs, f).split(path.sep).join('/')
      if (rel === 'MANIFEST.sha256') continue
      assert.ok(want.has(rel), `${dir}/${rel} is not a kit file`)
      assert.equal(sha(f), want.get(rel), `${dir}/${rel} differs from the kit (redrawn, re-exported or minified?)`)
      if (kitHere) assert.ok(fs.readFileSync(f).equals(fs.readFileSync(`${KIT}/${rel}`)), `${dir}/${rel} = the kit file`)
      n++
    }
  }
  assert.equal(n, 8)
  // The registry's Tendra entries point at those copies, with the kit's hashes.
  const files = [B.TENDRA_PAY_BRAND.icon, B.TENDRA_PAY_BRAND.logo, ...Object.values(B.TENDRA_PAY_BRAND.extra)]
  for (const f of files) assert.equal(sha(path.join(ROOT, 'public', f.src)), f.sha256, f.src)
  // The board marks are listed in public/corp/SHA256SUMS like every other board mark.
  const sums = Object.fromEntries(fs.readFileSync(path.join(ROOT, 'public/corp/SHA256SUMS'), 'utf8').trim().split('\n').map((l) => { const [h, f] = l.split(/\s+\*?/); return [f, h] }))
  for (const f of Object.values(T.TENDRA_BOARD_MARK)) assert.equal(sha(path.join(ROOT, 'public/corp/marks', f)), sums[f], f)
})

test('whole pages and the React copy: every page but the legal texts says Tendra with the switch on', () => {
  const page = '<title>Gully Pay for merchants</title><a href="https://gullypay.xyz/docs">Gully Pay docs</a>'
  assert.equal(T.tendraPage(page, '/downloads', false), page)
  assert.equal(T.tendraPage(page, '/downloads', true), '<title>Tendra for merchants</title><a href="https://gullypay.xyz/docs">Tendra docs</a>')
  for (const p of ['/legal', '/legal/merchant-terms', '/terms', '/privacy']) assert.equal(T.tendraPage(page, p, true), page, p)
  const code = "const a = 'Gully Pay RPC: ' // /gully-pay gullypay.xyz"
  assert.equal(T.tendraSource(code, '/app/src/components/status/StatusBoard.tsx', true), "const a = 'Tendra RPC: ' // /gully-pay gullypay.xyz")
  assert.equal(T.tendraSource(code, '/app/src/components/status/StatusBoard.tsx', false), null)
  for (const f of ['/app/src/pages/legal/Terms.tsx', '/app/src/holdermaps/HmLegal.tsx', '/app/src/data/productBrands.ts', '/app/node_modules/x/index.ts', '/app/src/index.css']) assert.equal(T.tendraSource(code, f, true), null, f)
  assert.deepEqual([T.payName(false), T.payName(true)], ['Gully Pay', 'Tendra'])
  // The status page reads the chain out of the check's name: both sides change together.
  assert.match(fs.readFileSync(path.join(ROOT, 'server/status.mjs'), 'utf8'), /`\$\{payName\(\)\} RPC: \$\{c\.name\}`/)
})
