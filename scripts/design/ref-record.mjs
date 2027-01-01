// The reference pictures travel in the pull request that changes their screen (2026-12-30: the V3 home went live with the pictures
// of Dec 24, and the next release was rolled back by its own picture check).
//   design/reference/sources.json holds, per screen, a checksum of the files that draw it and one of its pictures.
//   node scripts/design/ref-record.mjs <screen...>                      after replacing the pictures (looked at first)
//   node scripts/design/ref-record.mjs <screen...> --same "<reason>"    the change does not alter the screen, and why
// scripts/test-reference-pictures.mjs fails when a source moved and this record did not. Shared pieces (the kit, the header)
// count for every screen that draws them.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const DIR = path.join(ROOT, 'design/reference')
export const RECORD = path.join(DIR, 'sources.json')
const KIT = ['public/gully-v3/tokens.css', 'public/gully-v3/gl.css', 'public/gully-v3/gl.js']
const FRAME = [...KIT, 'public/gully-v3/site.css', 'public/corp/gnav.css', 'public/corp/home-v2.css', 'server/home-v2.mjs', 'server/site-nav.mjs']
const INNER = [...FRAME, 'server/pages-v3.mjs', 'public/corp/pages-v3.css', 'public/corp/pages-v3.js']
const DOCS = [...KIT, 'server/docs-v2.mjs', 'public/docs-v2/docs-v2.css', 'public/docs-v2/docs-v2.js']
/** Screen (scripts/design/gl-gate.mjs SCREENS key) -> the files that draw it. */
export const SOURCES = {
  home: [...FRAME, 'public/corp/home-v2.js', 'server/stat-tiles.mjs'],
  projects: INNER, downloads: INNER, 'ai-tools': INNER,
  'docs-home': DOCS, 'docs-ui-kit': DOCS,
  about: ['src/pages/About.tsx'], ask: ['src/pages/ask/AskPage.tsx'], ecosystem: ['src/pages/Ecosystem.tsx'], 'gully-id': ['src/pages/GullyId.tsx'],
  pricing: ['src/pages/Pricing.tsx'], services: ['src/pages/Services.tsx'], status: ['src/pages/Status.tsx'], terms: ['src/pages/legal/Terms.tsx'], tracker: ['src/pages/Tracker.tsx'],
}
export const SHOTS = ['390', '768', '1440', '1920'].flatMap((w) => ['dark', 'light'].map((t) => `${w}-${t}.png`))
const sum = (parts) => { const h = createHash('sha256'); for (const p of parts) h.update(p); return h.digest('hex').slice(0, 16) }
/** Line endings do not count: a Windows checkout holds the same page. */
export const sourceSum = (screen, read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')) => sum(SOURCES[screen].flatMap((f) => [f, read(f).replace(/\r\n/g, '\n')]))
export const pictureSum = (screen, dir = DIR) => sum(SHOTS.map((s) => fs.readFileSync(path.join(dir, `${screen}-${s}`))))

/** The new record entry, or an Error that says what is missing. */
export function entry(old, sources, pictures, same) {
  if (old && old.sources !== sources && old.pictures === pictures && !same) throw new Error('the page changed and its pictures did not: replace them, or say why the screen is the same with --same "<reason>"')
  return { sources, pictures, ...(same ? { same } : {}) }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), i = a.indexOf('--same')
  const same = i < 0 ? null : String(a[i + 1] ?? '').trim()
  if (i >= 0 && !(same.length >= 12)) throw new Error('--same needs the reason in words')
  const screens = i < 0 ? a : a.slice(0, i)
  if (!screens.length || screens.some((s) => !SOURCES[s])) throw new Error(`name the screens: ${Object.keys(SOURCES).join(' ')}`)
  const rec = fs.existsSync(RECORD) ? JSON.parse(fs.readFileSync(RECORD, 'utf8')) : {}
  for (const s of screens) rec[s] = entry(rec[s], sourceSum(s), pictureSum(s), same)
  fs.writeFileSync(RECORD, JSON.stringify(Object.fromEntries(Object.keys(SOURCES).filter((k) => rec[k]).map((k) => [k, rec[k]])), null, 1) + '\n')
  console.log(`recorded: ${screens.join(', ')}`)
}
