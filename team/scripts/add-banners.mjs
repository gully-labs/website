// Puts the checked product banners into the brand library without sending the whole library again.
//   node team/scripts/add-banners.mjs --library <copy of library/current> --banners <folder: library.json + <folder>/<file>> --chains <chains.json>
// chains.json = the answer of https://api.routerhouse.xyz/v1/chains, saved today. A message that is no longer true
// (library-truth.mjs) does not go in, and its files that are already in the library go out.
// library.json is the one banner manifest (gully-ops sites/_shared/banner-library): its status decides approved or draft and
// its reasons are shown on a draft. Each file is checked against its recorded sha256; one mismatch stops the run and nothing
// is written. The same file name replaces the older banner, every other library entry stays as it is.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { loadFacts, refusals } from './library-truth.mjs'

/** registry id -> library product id */
export const IDS = { 'gully-labs': 'gullylabs', routerhouse: 'routerhouse', 'gully-core': 'gullycore', peddleswap: 'peddleswap', peddles: 'peddles', 'gully-pay': 'tendra', 'gully-id': 'oriden', 'gully-ai': 'zayden', morion: 'morion', multisig: 'morionsafe', 'gully-rpc': 'railhaus', cairn: 'cairn', 'gully-security': 'gullysecurity', kre8: 'kre8', swoop: 'swoop', icekut: 'icekut' }
const crc = (b) => zlib.crc32(b) >>> 0
const zipBytes = (items) => items.reduce((a, i) => a + 76 + 2 * Buffer.byteLength(i.file.split('/').slice(1).join('/')) + i.bytes, 22)

/** Every word a reader sees on the banners of one message, or beside them. */
export const wordsOf = (m) => [m.headline, m.shortHeadline, m.sub, m.cta, m.ctaShort, ...(m.steps ?? []), m.adTitle, m.adText, m.alt].filter(Boolean).join(' | ')

export function plan(manifest, lib, bannersDir, facts) {
  const put = []
  const refused = []
  const next = structuredClone(manifest)
  for (const m of lib.messages) {
    const p = next.products.find((x) => x.id === IDS[m.productId])
    if (!p) throw new Error(`${m.id}: no library product for ${m.productId}`)
    const no = refusals({ product: p.id, kind: 'banner', name: m.id, words: wordsOf(m) }, facts)
    if (no.length) {
      p.items = p.items.filter((i) => i.message !== m.id)
      refused.push(`${m.id}: ${no.join('; ')}`)
      continue
    }
    for (const f of m.files.filter((x) => x.use.includes('team') || x.riskLine)) for (const v of [f.animated, f.static]) {
      const from = path.join(bannersDir, m.folder, v.file)
      const b = fs.readFileSync(from)
      const sha256 = crypto.createHash('sha256').update(b).digest('hex')
      if (sha256 !== v.sha256) throw new Error(`${v.file}: sha256 is not the one in library.json`)
      const file = `${p.id}/banner/${v.file}`
      const ok = m.approved && f.status === 'pass'
      p.items = p.items.filter((i) => i.file !== file)
      p.items.push({ file, kind: 'banner', title: `${m.headline.replace(/\.$/, '')} ${f.size}${f.theme === 'light' ? ' light' : ''}`, ext: path.extname(v.file).slice(1), bytes: b.length, sha256, crc32: crc(b), kitChecked: true, bg: null, w: f.width, h: f.height, status: ok ? 'approved' : 'draft', note: ok ? (m.comingSoon ? 'Coming soon: do not say it is open' : null) : [...m.reasons, ...f.reasons].join('; '), link: m.link, message: m.id, animated: v === f.animated, source: `banner-library/${m.folder}/${v.file}` })
      put.push([from, file])
    }
  }
  for (const p of next.products) {
    // approved first, moving before still, common sizes first: the first card is one a member can post
    const first = (i) => ['300x250', '728x90', '1200x400'].indexOf(`${i.w}x${i.h}`)
    const rank = (i) => (i.status === 'approved' ? 0 : 100) + (i.ext === 'gif' ? 0 : 10) + (first(i) < 0 ? 5 : first(i))
    const banners = p.items.filter((i) => i.kind === 'banner').sort((a, b) => rank(a) - rank(b) || a.file.localeCompare(b.file))
    p.items = [...p.items.filter((i) => !['banner', 'video'].includes(i.kind)), ...banners, ...p.items.filter((i) => i.kind === 'video')]
    if (p.zip) p.zip = { ...p.zip, bytes: zipBytes(p.items) }
  }
  next.bannersAt = lib.generated
  return { next, put, refused }
}

/** The library copy is made of hard links: a file is written next to its place and renamed, never written through a link. */
function replace(dst, body) {
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  fs.writeFileSync(`${dst}.new`, body)
  fs.renameSync(`${dst}.new`, dst)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (k) => process.argv[process.argv.indexOf(k) + 1]
  const dir = arg('--library')
  const src = arg('--banners')
  const { next, put, refused } = plan(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')), JSON.parse(fs.readFileSync(path.join(src, 'library.json'), 'utf8')), src, loadFacts(JSON.parse(fs.readFileSync(arg('--chains'), 'utf8'))))
  for (const r of refused) console.log(`refused ${r}`)
  for (const [from, to] of put) replace(path.join(dir, to), fs.readFileSync(from))
  replace(path.join(dir, 'manifest.json'), JSON.stringify(next, null, 1))
  for (const p of next.products) console.log(p.id.padEnd(14), 'approved', p.items.filter((i) => i.kind === 'banner' && i.status === 'approved').length, 'draft', p.items.filter((i) => i.kind === 'banner' && i.status !== 'approved').length)
}
