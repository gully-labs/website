// Builds the brand library for the team portal (owner 2026-12-21): one entry per product with its official kit files
// (byte-identical copies, sha256 and source recorded), promo videos, ad banners and social images, plus the kit's
// colours, type names and usage rules quoted from the kit's own docs (library-kits.json, kept in the private notes repo).
//
//   node team/scripts/build-library.mjs --chains <chains.json> --words <words.json> --stage <dir>   write <dir>/manifest.json and hard links to every listed file
//   ... --dry                                                                                       print counts and sizes only
//   chains.json = the answer of https://api.routerhouse.xyz/v1/chains, saved today; words.json = { sha256: words on the file }
//   (team/scripts/read-library-words.mjs writes it). A file whose words are no longer true is left out: library-truth.mjs.
//
// The stage folder holds hard links (no copy, no extra disk), laid out as <product>/<kind>/<name>. It is then sent to the
// box with tar over ssh into /srv/gullylabs-team/library (see team/ops/upload-library.sh), where the zips are built.
// Never listed: anything under ARCHIVE, OWNER*, keys, env or token files, notes (.md/.txt/.json/.html), fonts, retired
// names, kit parts marked "needs owner approval". Approval: only what the owner's own files record as approved is
// "approved"; the kit itself is "official"; everything else is "draft" (shown, never to be posted).
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { zipBytes } from '../server/library.mjs'
import { loadFacts, refusals } from './library-truth.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const arg = (k) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null)
const STAGE = arg('--stage')
const DRY = process.argv.includes('--dry')
// The source list (kit folders on the build laptop, approval notes) is kept out of this public repo, in the private
// notes repo: gully-protocol design/team-library-2026-12-29/library-kits.json. Pass --conf <file> to use another.
const CONF = JSON.parse(fs.readFileSync(arg('--conf') ?? path.join(here, '../../../gully-protocol/design/team-library-2026-12-29/library-kits.json'), 'utf8'))
const ROOT = CONF.roots
const must = (k) => arg(k) ?? (() => { throw new Error(`${k} <file> is needed: without it nobody knows what is still true`) })()
const FACTS = loadFacts(JSON.parse(fs.readFileSync(must('--chains'), 'utf8')))
const WORDS = JSON.parse(fs.readFileSync(must('--words'), 'utf8'))

const EXT = { svg: 1, png: 1, jpg: 1, jpeg: 1, webp: 1, gif: 1, mp4: 1, pdf: 1, css: 1 }
const NEVER = /(^|[\\/])(ARCHIVE|_superseded[^\\/]*|FALLBACKS-NEED-OWNER-APPROVAL|contact-sheets|reference|fonts?|src|mascot|email|scratch|capture|raw|shots|store)([\\/]|$)|OWNER|\.env|secret|token(?!s\.css)|key/i
const RETIRED = /gully[-_ ]?(chain|id|pay|rpc|ai|studio|multisig)(?![a-z])|gullychain|gullyid|gullypay|gullyrpc|gullystudio|holdermaps/i
const expand = (p) => p.replace(/^([A-Z]+):/, (_, k) => ROOT[k] ?? `${k}:`)

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (NEVER.test(e.name)) continue
    if (e.isDirectory()) walk(full, out)
    else if (EXT[path.extname(e.name).slice(1).toLowerCase()]) out.push(full)
  }
  return out
}
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
// CRC-32 for the zip the portal streams on demand (store mode needs it before the bytes)
const crcOf = (f) => zlib.crc32(fs.readFileSync(f)) >>> 0
/** sha256 lists that sit in a kit (SHA256SUMS, MANIFEST.sha256, SOURCES.txt): basename -> sha, to cross-check copies. */
function kitSums(dir) {
  const map = new Map()
  for (const f of walkAll(dir)) {
    if (!/^(SHA256SUMS|MANIFEST\.sha256|SOURCES\.txt)$/i.test(path.basename(f))) continue
    for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
      const m = /\b([a-f0-9]{64})\b[\s*]+(.+?)\s*$/i.exec(line) || /^(.+?)\s+([a-f0-9]{64})\b/i.exec(line)
      if (!m) continue
      const [h, p] = /^[a-f0-9]{64}$/i.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]]
      map.set(path.basename(p.replace(/\\/g, '/')).toLowerCase(), h.toLowerCase())
    }
  }
  return map
}
function walkAll(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (/ARCHIVE/i.test(e.name)) continue
    const full = path.join(dir, e.name)
    e.isDirectory() ? walkAll(full, out) : out.push(full)
  }
  return out
}
const bgOf = (name) => (/on-light|on-cream|-light\b|light\.|color|black|navy|ink\b|transparent-dark|-ivory-?on-light/i.test(name) ? 'light' : /on-dark|on-ink|-dark\b|dark\.|reversed|white|metal-on-dark|transparent-light|ivory/i.test(name) ? 'dark' : null)
const sizeOf = (name) => /(\d{2,4})x(\d{2,4})/.exec(name)?.slice(1).map(Number) ?? null
function kindOf(rel, src) {
  const r = rel.toLowerCase().replace(/\\/g, '/')
  if (src.kind) return src.kind
  if (/\.mp4$/.test(r)) return /social|banner|avatar|animated|motion/.test(r) ? 'social' : 'video'
  if (/(^|\/)(social|og|profiles?|x|telegram|discord|youtube|facebook|linkedin|github)(\/|$)|avatar|banner-x|header|og-/.test(r)) return 'social'
  if (/(^|\/)(logo|logos|lockup|mark|marks|icons?|kit-icons|favicon|badges?)(\/|$)|logo|lockup|mark|icon|wordmark|emblem/.test(r) && /\.(svg|png)$/.test(r)) return 'logo'
  return 'kit'
}
const titleOf = (f) => path.basename(f).replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()

const now = new Date().toISOString()
const manifest = { schema: 'team.library/1', builtAt: now, checkedAt: now, rules: CONF.rules, products: [] }
const links = []
const refused = []
let problems = 0
let pictures = 0
let wordless = 0
for (const p of CONF.products) {
  const items = []
  const seen = new Set()
  const sums = new Map()
  for (const src of p.sources) {
    const dir = expand(src.dir)
    if (!fs.existsSync(dir)) {
      console.log(`  ${p.id}: missing source ${dir}`)
      problems++
      continue
    }
    if (src.kind === undefined || src.kind === 'logo' || src.kind === 'kit') for (const [k, v] of kitSums(dir)) sums.set(k, v)
    let files = fs.statSync(dir).isFile() ? [dir] : walk(dir)
    if (src.only) files = files.filter((f) => new RegExp(src.only, 'i').test(f.slice(dir.length)))
    if (src.skip) files = files.filter((f) => !new RegExp(src.skip, 'i').test(f.slice(dir.length)))
    if (!files.length) {
      console.log(`  ${p.id}: no file comes from ${dir}`)
      problems++
    }
    for (const f of files) {
      const rel = f.slice(dir.length).replace(/^[\\/]/, '') || path.basename(f)
      if (RETIRED.test(rel)) continue
      const h = sha(f)
      if (seen.has(h)) continue // the same bytes once per product
      seen.add(h)
      const kind = kindOf(rel, src)
      const ext = path.extname(f).slice(1).toLowerCase()
      const flat = rel.replace(/[\\/]+/g, '__').replace(/[^\w.-]+/g, '-')
      const file = `${p.id}/${kind}/${flat}`
      const want = sums.get(path.basename(f).toLowerCase())
      if (want && want !== h) {
        console.log(`  ${p.id}: ${rel} does not match its kit checksum, left out`)
        problems++
        continue
      }
      const no = refusals({ product: p.id, kind, name: rel, words: WORDS[h] ?? null, sha256: h }, FACTS)
      if (kind === 'social' || kind === 'video') {
        pictures++
        if (!(WORDS[h] ?? '').replace(/[\s|]/g, '')) wordless++
      }
      if (no.length) {
        refused.push(`${p.id}/${kind}: ${rel}: ${no.join('; ')}`)
        continue
      }
      const wh = sizeOf(path.basename(f))
      items.push({ file, kind, title: titleOf(f), ext, bytes: fs.statSync(f).size, sha256: h, crc32: crcOf(f), kitChecked: !!want, bg: kind === 'logo' ? bgOf(rel) : null, w: wh?.[0] ?? null, h: wh?.[1] ?? null, status: src.status ?? 'draft', note: src.note ?? null, source: f.replace(/\\/g, '/').replace(/^C:\/Users\/Admin\//i, '~/') })
      links.push([f, file])
    }
  }
  const order = { logo: 0, kit: 1, social: 2, banner: 3, video: 4 }
  items.sort((a, b) => order[a.kind] - order[b.kind] || (a.bg === 'light') - (b.bg === 'light') || a.title.localeCompare(b.title))
  manifest.products.push({ id: p.id, name: p.name, kitSource: p.kitSource, colours: p.colours ?? [], fonts: p.fonts ?? [], usage: p.usageExtra ?? [], coloursSource: p.coloursSource ?? null, notes: p.notes ?? [], less: p.less ?? null, items, zip: { file: `zips/${p.id}.zip`, bytes: zipBytes(items) } })
  const by = (k) => items.filter((i) => i.kind === k)
  console.log(`${p.id.padEnd(14)} logo ${String(by('logo').length).padStart(3)}  kit ${String(by('kit').length).padStart(3)}  social ${String(by('social').length).padStart(3)}  banner ${String(by('banner').length).padStart(3)}  video ${String(by('video').length).padStart(3)}  ${(items.reduce((a, i) => a + i.bytes, 0) / 1e6).toFixed(1)} MB`)
}
const total = manifest.products.reduce((a, p) => a + p.items.reduce((x, i) => x + i.bytes, 0), 0)
console.log(`total ${(total / 1e6).toFixed(1)} MB, ${links.length} files, ${problems} left out or missing, ${refused.length} refused because they are no longer true or were not read`)
for (const r of refused) console.log(`  refused ${r}`)
// a folder that is gone, or a file that is not the kit's own, would leave a library with holes in it: nothing is staged
if (problems) {
  console.error(`STOPPED: ${problems} missing or wrong (listed above). Nothing was staged.`)
  process.exit(1)
}
if (wordless * 2 > pictures) {
  console.error(`STOPPED: ${wordless} of ${pictures} pictures and clips have no words in ${arg('--words')}. Read them first.`)
  process.exit(1)
}
if (DRY || !STAGE) process.exit(0)
fs.rmSync(STAGE, { recursive: true, force: true })
for (const [from, to] of links) {
  const dst = path.join(STAGE, to)
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  try { fs.linkSync(from, dst) } catch (e) {
    if (e.code !== 'EXDEV') throw e
    fs.copyFileSync(from, dst) // the stage is on another drive: a copy instead of a link
  }
}
fs.writeFileSync(path.join(STAGE, 'manifest.json'), JSON.stringify(manifest, null, 1))
console.log(`staged in ${STAGE}`)
